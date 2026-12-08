/** "Son hareketler" — plain-language money feed, no DB terms. Money in
 *  (a payment received, a market sale) reads "+" in green; money out (an
 *  expense) reads "−", so the direction is clear without reading the text. */
import { ArrowDownLeft, History, Receipt, Store } from "lucide-react";

import { cn } from "@/lib/utils";
import { SectionCard, SectionEmpty } from "@/components/admin/section-card";
import { formatDateTime } from "@/shared/utils/date";
import { formatTRY } from "@/shared/utils/money";

import type { FinancialActivityItem } from "@/features/finance/domain/financial-activity";

const KIND: Record<
  FinancialActivityItem["kind"],
  { icon: typeof Receipt; incoming: boolean; label: string }
> = {
  order_payment: { icon: ArrowDownLeft, incoming: true, label: "Gelen ödeme" },
  market_sale: { icon: Store, incoming: true, label: "Pazar satışı" },
  expense: { icon: Receipt, incoming: false, label: "Gider" },
};

export function RecentActivityList({ items }: { items: readonly FinancialActivityItem[] }) {
  return (
    <SectionCard
      title="Son hareketler"
      icon={History}
      description="Dönemden bağımsız, en son kayıtlar"
    >
      {items.length === 0 ? (
        <SectionEmpty>Henüz bir hareket yok.</SectionEmpty>
      ) : (
        <ul className="-my-1 divide-y">
          {items.map((item) => {
            const kind = KIND[item.kind];
            const Icon = kind.icon;
            return (
              <li key={item.id} className="flex items-center gap-3 py-2.5">
                <span
                  className={cn(
                    "flex size-9 shrink-0 items-center justify-center rounded-full",
                    kind.incoming
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      : "bg-muted text-muted-foreground",
                  )}
                  title={kind.label}
                >
                  <Icon className="size-4" aria-hidden />
                  <span className="sr-only">{kind.label}</span>
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{item.description}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {formatDateTime(item.occurredAt)}
                  </p>
                </div>
                <span
                  className={cn(
                    "shrink-0 text-sm font-semibold whitespace-nowrap tabular-nums",
                    kind.incoming && "text-emerald-700 dark:text-emerald-300",
                  )}
                >
                  {kind.incoming ? "+" : "−"} {formatTRY(item.amountMinor)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </SectionCard>
  );
}
