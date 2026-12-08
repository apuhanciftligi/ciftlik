/**
 * "Yaklaşan rutin giderler" — the admin Panel's detailed view of what is due.
 * Server Component. Unpaid rows (this month's bills are generated as soon as
 * the month starts) are what can be overdue; "Planlı" rows are a template's
 * next occurrence that has not been generated yet. `~` marks an estimated
 * (variable) amount, never a firm figure.
 *
 * A list, not a table: five columns did not fit a phone (the amounts were cut
 * off). Every overdue bill is always shown; past the first few rows the rest
 * open under "N gider daha" (native <details>, no JS).
 */
import { CalendarClock, ChevronDown } from "lucide-react";
import Link from "next/link";

import { SectionCard, SectionEmpty } from "@/components/admin/section-card";
import { cn } from "@/lib/utils";
import { MANUAL_PAYMENT_METHOD_LABELS } from "@/features/finance/domain/expense";
import {
  dueLabel,
  type RecurringExpenseDueItem,
  type RecurringExpenseOverview,
} from "@/features/finance/domain/recurring-expense-overview";
import { formatDate, formatShortMonth } from "@/shared/utils/date";
import { formatTRY } from "@/shared/utils/money";

/** Rows shown before "N gider daha" (overdue rows are always all shown). */
const SHOWN_AT_FIRST = 6;

function Summary({
  label,
  count,
  totalMinor,
  tone,
}: {
  label: string;
  count: number;
  totalMinor: number;
  tone?: "danger" | undefined;
}) {
  const danger = tone === "danger" && count > 0;
  return (
    <div
      className={cn(
        "flex items-baseline justify-between gap-3 rounded-xl border bg-background/60 px-3 py-2.5 sm:block",
        danger && "border-destructive/40 bg-destructive/10",
      )}
    >
      <dt className={cn("text-xs text-muted-foreground", danger && "font-medium text-destructive")}>
        {label}
      </dt>
      <dd className="text-right sm:mt-1 sm:text-left">
        <span
          className={cn(
            "block text-base font-semibold whitespace-nowrap tabular-nums sm:text-lg",
            danger && "text-destructive",
          )}
        >
          {formatTRY(totalMinor)}
        </span>
        <span className="block text-xs text-muted-foreground tabular-nums">{count} kalem</span>
      </dd>
    </div>
  );
}

const URGENCY_TILE: Record<RecurringExpenseDueItem["urgency"], string> = {
  overdue: "bg-destructive/12 text-destructive",
  today: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  soon: "bg-amber-500/10 text-amber-800 dark:text-amber-300",
  later: "bg-muted text-foreground",
};

function DueRow({ item }: { item: RecurringExpenseDueItem }) {
  const dueAt = `${item.dueDate}T12:00:00+03:00`;
  const overdue = item.urgency === "overdue";
  const meta = [
    item.categoryLabel,
    item.vendor,
    item.paymentMethod ? MANUAL_PAYMENT_METHOD_LABELS[item.paymentMethod] : null,
  ].filter((part): part is string => !!part && part !== "—");

  return (
    <li className="flex items-center gap-3 py-2.5">
      <span
        className={cn(
          "flex size-11 shrink-0 flex-col items-center justify-center rounded-xl leading-none",
          URGENCY_TILE[item.urgency],
        )}
        title={formatDate(dueAt)}
        aria-hidden
      >
        <span className="text-base font-semibold tabular-nums">{Number(item.dueDate.slice(8, 10))}</span>
        <span className="mt-0.5 text-[0.625rem] font-medium uppercase">{formatShortMonth(dueAt)}</span>
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-medium">{item.name}</span>
          {item.kind === "planned" ? (
            <span className="shrink-0 rounded-full border px-1.5 py-px text-[0.6875rem] text-muted-foreground">
              Planlı
            </span>
          ) : null}
        </p>
        {meta.length > 0 ? (
          <p className="truncate text-xs text-muted-foreground">{meta.join(" · ")}</p>
        ) : null}
      </div>
      <div className="shrink-0 text-right">
        <p className="text-sm font-semibold whitespace-nowrap tabular-nums">
          {item.isEstimate ? "~ " : ""}
          {formatTRY(item.amountMinor)}
        </p>
        <p
          className={cn(
            "text-xs whitespace-nowrap",
            overdue
              ? "font-semibold text-destructive"
              : item.urgency === "today"
                ? "font-semibold text-amber-800 dark:text-amber-300"
                : "text-muted-foreground",
          )}
        >
          <span className="sr-only">{formatDate(dueAt)}, </span>
          {dueLabel(item.daysUntil)}
        </p>
      </div>
    </li>
  );
}

export function RecurringExpenseOverviewPanel({
  overview,
}: {
  overview: RecurringExpenseOverview;
}) {
  const shownCount = Math.max(SHOWN_AT_FIRST, overview.overdue.count);
  const first = overview.items.slice(0, shownCount);
  const rest = overview.items.slice(shownCount);

  return (
    <SectionCard
      title="Yaklaşan rutin giderler"
      icon={CalendarClock}
      description="Ödenmemiş faturalar ve sıradaki ödemeler"
      action={
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <Link
            href="/finans/giderler?payment_status=pending"
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            Ödeme bekleyenler
          </Link>
          <Link
            href="/finans/rutin-giderler"
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            Rutin giderleri yönet →
          </Link>
        </div>
      }
    >
      <dl className="grid gap-2 sm:grid-cols-3 sm:gap-3">
        <Summary
          label="Gecikmiş"
          count={overview.overdue.count}
          totalMinor={overview.overdue.totalMinor}
          tone="danger"
        />
        <Summary
          label="Bu ay ödenecek (bugünden itibaren)"
          count={overview.restOfMonth.count}
          totalMinor={overview.restOfMonth.totalMinor}
        />
        <Summary
          label="Toplam bekleyen"
          count={overview.overdue.count + overview.restOfMonth.count}
          totalMinor={overview.pendingTotalMinor}
        />
      </dl>

      <div className="mt-3">
        {overview.items.length === 0 ? (
          <SectionEmpty>Bekleyen veya yaklaşan rutin gider yok.</SectionEmpty>
        ) : (
          <>
            <ul className="divide-y">
              {first.map((item) => (
                <DueRow key={item.key} item={item} />
              ))}
            </ul>
            {rest.length > 0 ? (
              <details className="group border-t">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-center gap-1.5 rounded-xl text-sm font-medium text-primary select-none [&::-webkit-details-marker]:hidden">
                  <span className="group-open:hidden">{rest.length} gider daha göster</span>
                  <span className="hidden group-open:inline">Daha az göster</span>
                  <ChevronDown
                    className="size-4 transition-transform duration-200 ease-(--admin-ease-out) group-open:rotate-180"
                    aria-hidden
                  />
                </summary>
                <ul className="divide-y border-t">
                  {rest.map((item) => (
                    <DueRow key={item.key} item={item} />
                  ))}
                </ul>
              </details>
            ) : null}
          </>
        )}
      </div>
    </SectionCard>
  );
}
