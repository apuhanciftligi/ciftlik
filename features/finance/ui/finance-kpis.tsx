/**
 * Finans Özeti's headline: three cards that answer, in order, "how are we
 * doing?" (Net durum), "what came in?" (Ciro + tahsilat) and "what went out?"
 * (Gider). Every figure is one FinanceSummary field — nothing is re-derived
 * here except the split bars' proportions.
 *
 * Toplam Ciro is NOT tahsil edilen + beklenen: collections are counted by the
 * day the money arrived, ciro and expected payments by the order's date. So
 * the Gelir card shows the two as their own rows beside ciro, never as its
 * parts.
 */
import { ArrowDownLeft, ArrowUpRight, Wallet } from "lucide-react";

import { cn } from "@/lib/utils";
import { formatTRY } from "@/shared/utils/money";

import type { FinanceSummary } from "@/features/finance/domain/finance-summary";
import { SectionCardLink, SplitBar } from "@/components/admin/section-card";

import type { ComponentType, ReactNode } from "react";

/** The big figure: sized by its card (a container), so an amount shrinks
 *  instead of wrapping or being cut — a seven-figure total still fits. */
function BigAmount({ children, className }: { children: ReactNode; className?: string | undefined }) {
  return (
    <p
      className={cn(
        "text-[clamp(1.375rem,calc(100cqw/8),2.25rem)] leading-none font-semibold tracking-tight whitespace-nowrap tabular-nums",
        className,
      )}
    >
      {children}
    </p>
  );
}

function CardShell({
  title,
  icon: Icon,
  iconClassName,
  className,
  children,
}: {
  title: string;
  icon: ComponentType<{ className?: string }>;
  iconClassName: string;
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className={cn(
        "@container flex min-w-0 flex-col rounded-2xl border bg-card p-4 text-card-foreground shadow-(--admin-shadow-sm) sm:p-5",
        className,
      )}
    >
      <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
        <span className={cn("flex size-7 items-center justify-center rounded-lg", iconClassName)}>
          <Icon className="size-4" aria-hidden />
        </span>
        {title}
      </p>
      {children}
    </section>
  );
}

function LegendRow({
  dotClassName,
  label,
  value,
  valueClassName,
}: {
  dotClassName: string;
  label: string;
  value: string;
  valueClassName?: string | undefined;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <dt className="flex items-center gap-2 text-muted-foreground">
        <span className={cn("size-2 shrink-0 rounded-full", dotClassName)} aria-hidden />
        {label}
      </dt>
      <dd className={cn("font-semibold whitespace-nowrap tabular-nums", valueClassName)}>{value}</dd>
    </div>
  );
}

export function FinanceKpis({ summary }: { summary: FinanceSummary }) {
  const net = summary.netDurumMinor;
  const netPositive = net >= 0;

  return (
    <div className="grid gap-3 sm:gap-4 lg:grid-cols-3">
      <CardShell
        title="Net durum"
        icon={Wallet}
        iconClassName={
          netPositive
            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
            : "bg-destructive/15 text-destructive"
        }
        className={cn(
          netPositive
            ? "border-emerald-600/25 bg-linear-to-br from-emerald-500/10 to-card dark:border-emerald-400/20"
            : "border-destructive/30 bg-linear-to-br from-destructive/10 to-card",
        )}
      >
        <BigAmount
          className={cn(
            "mt-4",
            netPositive ? "text-emerald-700 dark:text-emerald-300" : "text-destructive",
          )}
        >
          {formatTRY(net)}
        </BigAmount>
        <p className="mt-2 mb-4 text-sm text-muted-foreground">
          Kasaya giren paradan, ödenmiş giderler düşülünce kalan.
        </p>
        <dl className="mt-auto grid grid-cols-2 gap-3 border-t pt-3">
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">Tahsil edilen</dt>
            <dd className="mt-0.5 text-sm font-semibold whitespace-nowrap text-emerald-700 tabular-nums dark:text-emerald-300">
              + {formatTRY(summary.collectedMinor)}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">Ödenen gider</dt>
            <dd className="mt-0.5 text-sm font-semibold whitespace-nowrap tabular-nums">
              − {formatTRY(summary.paidExpensesMinor)}
            </dd>
          </div>
        </dl>
      </CardShell>

      <CardShell
        title="Gelir"
        icon={ArrowDownLeft}
        iconClassName="bg-(--admin-green-soft) text-primary"
      >
        <BigAmount className="mt-4">{formatTRY(summary.totalRevenueMinor)}</BigAmount>
        <p className="mt-2 mb-4 text-sm text-muted-foreground">Toplam ciro (bütün satış kanalları)</p>
        <div className="mt-auto space-y-2.5 border-t pt-3">
          <p className="text-xs font-medium text-muted-foreground">Ödeme durumu</p>
          <SplitBar
            first={summary.collectedMinor}
            second={summary.expectedPaymentsMinor}
            firstTone="positive"
            secondTone="pending"
          />
          <dl className="space-y-1.5">
            <LegendRow
              dotClassName="bg-emerald-500"
              label="Tahsil edildi"
              value={formatTRY(summary.collectedMinor)}
            />
            <LegendRow
              dotClassName="bg-amber-500"
              label="Ödeme bekleniyor"
              value={formatTRY(summary.expectedPaymentsMinor)}
            />
          </dl>
        </div>
      </CardShell>

      <CardShell title="Gider" icon={ArrowUpRight} iconClassName="bg-muted text-foreground">
        <BigAmount className="mt-4">{formatTRY(summary.totalExpensesMinor)}</BigAmount>
        <p className="mt-2 mb-4 flex flex-wrap items-center justify-between gap-x-2 text-sm text-muted-foreground">
          <span>Toplam gider</span>
          <SectionCardLink href="/finans/giderler">Giderler</SectionCardLink>
        </p>
        <div className="mt-auto space-y-2.5 border-t pt-3">
          <p className="text-xs font-medium text-muted-foreground">Ödeme durumu</p>
          <SplitBar
            first={summary.paidExpensesMinor}
            second={summary.pendingExpensesMinor}
            firstTone="primary"
            secondTone="pending"
          />
          <dl className="space-y-1.5">
            <LegendRow
              dotClassName="bg-primary"
              label="Ödendi"
              value={formatTRY(summary.paidExpensesMinor)}
            />
            <LegendRow
              dotClassName="bg-amber-500"
              label="Ödenecek"
              value={formatTRY(summary.pendingExpensesMinor)}
              valueClassName={summary.pendingExpensesMinor > 0 ? "text-amber-700 dark:text-amber-400" : undefined}
            />
          </dl>
        </div>
      </CardShell>
    </div>
  );
}
