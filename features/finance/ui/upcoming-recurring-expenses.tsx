/** "Rutin giderler" — Finans Özeti's short version of the Panel's list (spec
 *  §20): the same overview, so the two never disagree. Overdue bills are
 *  called out first and in red (an unpaid bill from two months ago is not
 *  "upcoming"); then the next few by due day. `~` marks a variable/estimated
 *  amount, never a firm figure. */
import { CalendarClock, TriangleAlert } from "lucide-react";
import Link from "next/link";

import { cn } from "@/lib/utils";
import { dueLabel } from "@/features/finance/domain/recurring-expense-overview";
import { SectionCard, SectionCardLink, SectionEmpty } from "@/components/admin/section-card";
import { formatDate } from "@/shared/utils/date";
import { formatTRY } from "@/shared/utils/money";

import type { RecurringExpenseOverview } from "@/features/finance/domain/recurring-expense-overview";

const SHOWN = 5;

export function UpcomingRecurringExpenses({ overview }: { overview: RecurringExpenseOverview }) {
  const items = overview.items.slice(0, SHOWN);
  const more = overview.items.length - items.length;

  return (
    <SectionCard
      title="Rutin giderler"
      icon={CalendarClock}
      description="Ödenmemiş ve yaklaşan"
      action={<SectionCardLink href="/finans/rutin-giderler">Tümü</SectionCardLink>}
    >
      {overview.overdue.count > 0 ? (
        <Link
          href="/finans/giderler?payment_status=pending"
          className="mb-3 flex items-center gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
        >
          <TriangleAlert className="size-4 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="font-semibold">{overview.overdue.count} gider gecikti</span>
            <span className="text-destructive/80"> · ödenmeyi bekliyor</span>
          </span>
          <span className="shrink-0 font-semibold whitespace-nowrap tabular-nums">
            {formatTRY(overview.overdue.totalMinor)}
          </span>
        </Link>
      ) : null}

      {items.length === 0 ? (
        <SectionEmpty>Bekleyen veya yaklaşan rutin gider yok.</SectionEmpty>
      ) : (
        <ul className="-my-1 divide-y">
          {items.map((item) => {
            const overdue = item.urgency === "overdue";
            return (
              <li key={item.key} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{item.name}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {formatDate(`${item.dueDate}T12:00:00+03:00`)} ·{" "}
                    <span
                      className={cn(
                        overdue && "font-semibold text-destructive",
                        item.urgency === "today" && "font-semibold text-amber-700 dark:text-amber-400",
                      )}
                    >
                      {dueLabel(item.daysUntil)}
                    </span>
                    {item.kind === "planned" ? " · planlı" : null}
                  </p>
                </div>
                <span className="shrink-0 text-sm font-semibold whitespace-nowrap tabular-nums">
                  {item.isEstimate ? "~ " : ""}
                  {formatTRY(item.amountMinor)}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {more > 0 ? (
        <p className="mt-3 text-xs text-muted-foreground">
          {`${more} kalem daha var — tamamı Panel'de ve Rutin Giderler'de.`}
        </p>
      ) : null}
    </SectionCard>
  );
}
