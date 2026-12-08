/**
 * Finans Özeti — the financial control center's summary dashboard. Resolves
 * the period filter (preset or custom), fetches the composed FinanceSummary
 * in one call, and renders the headline cards + breakdown sections.
 * Operational visibility only — no accounting engine (CLAUDE.md §13 / the
 * Finans plan's explicit scope boundary).
 */
import {
  getFinanceDateRangeBounds,
  isFinanceDateRangePreset,
} from "@/features/finance/application/date-range-presets";
import { getExpenseCategoryBreakdown } from "@/features/finance/application/get-expense-category-breakdown";
import { getFinanceSummary } from "@/features/finance/application/get-finance-summary";
import { getRecentFinancialActivity } from "@/features/finance/application/get-recent-financial-activity";
import { getRecurringExpenseOverview } from "@/features/finance/application/get-recurring-expense-overview";
import { materializeDueRecurringExpenses } from "@/features/finance/application/materialize-due-recurring-expenses";
import { ChannelRevenueBars } from "@/features/finance/ui/channel-revenue-bars";
import { ExpenseBreakdownBars } from "@/features/finance/ui/expense-breakdown-bars";
import { SectionError } from "@/components/admin/section-card";
import { FinanceKpis } from "@/features/finance/ui/finance-kpis";
import { FinancePeriodFilter } from "@/features/finance/ui/finance-period-filter";
import { RecentActivityList } from "@/features/finance/ui/recent-activity-list";
import { UpcomingRecurringExpenses } from "@/features/finance/ui/upcoming-recurring-expenses";
import { todayInIstanbul } from "@/shared/utils/date";

interface FinansPageProps {
  searchParams: Promise<{
    range?: string;
    date_basis?: string;
    date_from?: string;
    date_to?: string;
  }>;
}

export default async function FinansPage({ searchParams }: FinansPageProps) {
  // Lazy materialization: viewing Finance is what drives generation, no
  // external cron (spec §14) — see Rutin Giderler's page for the same call.
  // It must finish before the recurring-expense overview below is read.
  const today = todayInIstanbul();
  await materializeDueRecurringExpenses(today);

  const params = await searchParams;
  const preset = isFinanceDateRangePreset(params.range) ? params.range : "this_month";
  const dateBasis = params.date_basis === "created_at" ? "created_at" : "scheduled_for";
  const bounds =
    preset === "custom" && params.date_from && params.date_to
      ? { from: params.date_from, to: params.date_to }
      : getFinanceDateRangeBounds(preset);

  const [summaryResult, activityResult, categoryBreakdownResult, recurringResult] = await Promise.all([
    getFinanceSummary({ from: bounds.from, to: bounds.to, dateBasis }),
    getRecentFinancialActivity(),
    getExpenseCategoryBreakdown(bounds.from, bounds.to),
    getRecurringExpenseOverview(today),
  ]);

  const activity = activityResult.ok ? activityResult.value : [];
  const categoryBreakdown = categoryBreakdownResult.ok
    ? categoryBreakdownResult.value
    : { byParent: [], byCategory: [] };

  return (
    <div className="space-y-4 sm:space-y-5">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Finans Özeti</h2>
        <p className="text-sm text-muted-foreground">
          Seçili dönemde ne kazandık, ne harcadık, kasada ne kaldı.
        </p>
      </div>

      <FinancePeriodFilter from={bounds.from} to={bounds.to} />

      {summaryResult.ok ? (
        <>
          <FinanceKpis summary={summaryResult.value} />

          <div className="grid items-start gap-3 sm:gap-4 lg:grid-cols-2">
            <ChannelRevenueBars rows={summaryResult.value.channelBreakdown} />
            <ExpenseBreakdownBars
              byParent={categoryBreakdown.byParent}
              byCategory={categoryBreakdown.byCategory}
            />
          </div>
        </>
      ) : (
        <SectionError>Finans özeti yüklenemedi: {summaryResult.error.message}</SectionError>
      )}

      <div className="grid items-start gap-3 sm:gap-4 lg:grid-cols-2">
        {recurringResult.ok ? (
          <UpcomingRecurringExpenses overview={recurringResult.value} />
        ) : (
          <SectionError>Rutin giderler yüklenemedi: {recurringResult.error.message}</SectionError>
        )}
        <RecentActivityList items={activity} />
      </div>
    </div>
  );
}
