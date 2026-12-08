/**
 * "Satış kanalları" — where the period's ciro came from. Tailwind bars, Server
 * Component, no charting library (none is installed; per owner decision,
 * adding one for a five-category breakdown wasn't worth the client-bundle
 * cost). Largest channel first; each row says its share of the whole and how
 * many orders (or market sales) it was.
 */
import { Store } from "lucide-react";

import { formatShare } from "@/features/finance/domain/share";
import { SectionCard, SectionEmpty, MeterBar } from "@/components/admin/section-card";
import { formatTRY } from "@/shared/utils/money";

import type { FinanceChannelRevenue } from "@/features/finance/domain/finance-summary";

export function ChannelRevenueBars({ rows }: { rows: readonly FinanceChannelRevenue[] }) {
  const totalMinor = rows.reduce((acc, r) => acc + Math.max(0, r.revenueMinor), 0);
  const maxMinor = Math.max(1, ...rows.map((r) => r.revenueMinor));
  const sorted = [...rows].sort((a, b) => b.revenueMinor - a.revenueMinor);

  return (
    <SectionCard
      title="Satış kanalları"
      icon={Store}
      description="Ciro hangi kanaldan geldi"
    >
      {totalMinor === 0 ? (
        <SectionEmpty>Bu dönemde kayıtlı ciro yok.</SectionEmpty>
      ) : (
        <ul className="space-y-4">
          {sorted.map((row) => (
            <li key={row.channel} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 text-sm font-medium">{row.label}</span>
                <span className="shrink-0 text-sm font-semibold whitespace-nowrap tabular-nums">
                  {formatTRY(row.revenueMinor)}
                </span>
              </div>
              <MeterBar fraction={row.revenueMinor / maxMinor} />
              <div className="flex items-baseline justify-between gap-3 text-xs text-muted-foreground tabular-nums">
                <span>
                  {row.orderCount} {row.channel === "market" ? "satış" : "sipariş"}
                </span>
                <span>{formatShare(row.revenueMinor, totalMinor)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}
