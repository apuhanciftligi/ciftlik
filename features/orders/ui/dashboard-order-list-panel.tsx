/**
 * One scope of the Panel's prep manifest ("Bugünkü rota" / "Bekleyen kargo")
 * as its own card: the individual orders behind the number — customer, order
 * no, amount, what's in each one and what is still to be collected — not just
 * a total. Each row opens its order. Takes the wide column of the Panel;
 * DashboardPrepPanel's combined product list is the narrow sidebar beside it.
 */
import { ChevronRight } from "lucide-react";
import Link from "next/link";

import { SectionCard, SectionCardLink, SectionEmpty } from "@/components/admin/section-card";
import { formatTRY } from "@/shared/utils/money";

import type { ComponentType } from "react";
import type {
  DashboardManifestItem,
  DashboardManifestOrder,
  DashboardManifestTotals,
} from "@/features/orders/domain/dashboard-manifest";

function formatQty(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(".", ",");
}

/** "2 × Yumurta · 1 × Kuru Kayısı" — just the count and the product name. The
 *  unit label is dropped here: for Yumurta it's "paket (15 adet)", which
 *  repeated on every line read like a hardcoded "15". */
function itemLine(items: readonly DashboardManifestItem[]): string {
  return items.map((i) => `${formatQty(i.quantity)} × ${i.label}`).join(" · ");
}

export function DashboardOrderListPanel({
  title,
  icon,
  orders,
  totals,
  emptyLabel,
  href,
}: {
  title: string;
  icon: ComponentType<{ className?: string }>;
  orders: readonly DashboardManifestOrder[];
  totals: DashboardManifestTotals;
  emptyLabel: string;
  /** The screen where this list is worked (the route, the cargo queue). */
  href: string;
}) {
  return (
    <SectionCard
      title={title}
      icon={icon}
      description={
        totals.orderCount > 0 ? (
          <span className="tabular-nums">
            {totals.orderCount} sipariş · {formatTRY(totals.totalValueMinor)}
          </span>
        ) : undefined
      }
      action={<SectionCardLink href={href}>Aç</SectionCardLink>}
    >
      {orders.length === 0 ? (
        <SectionEmpty>{emptyLabel}</SectionEmpty>
      ) : (
        <>
          <ul className="-my-1 divide-y lg:max-h-[28rem] lg:overflow-y-auto">
            {orders.map((order) => {
              const toCollect = Math.max(0, order.total_minor - order.amount_paid_minor);
              const items = itemLine(order.items);
              return (
                <li key={order.order_id}>
                  <Link
                    href={`/orders/${order.order_id}`}
                    className="admin-menu-row -mx-2 flex items-center gap-3 rounded-xl px-2 py-2.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 truncate text-sm font-semibold">
                          {order.customer_name}
                        </span>
                        <span className="shrink-0 text-sm font-semibold whitespace-nowrap tabular-nums">
                          {formatTRY(order.total_minor)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-baseline justify-between gap-3 text-xs text-muted-foreground">
                        <span className="min-w-0 truncate font-mono">{order.order_number}</span>
                        {toCollect > 0 ? (
                          <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 font-medium whitespace-nowrap text-amber-800 tabular-nums dark:text-amber-300">
                            {formatTRY(toCollect)} tahsil edilecek
                          </span>
                        ) : (
                          <span className="shrink-0 text-emerald-700 dark:text-emerald-400">Ödendi</span>
                        )}
                      </div>
                      {items ? (
                        <p className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">
                          {items}
                        </p>
                      ) : null}
                    </div>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
          {totals.toCollectMinor > 0 ? (
            <p className="mt-3 flex items-baseline justify-between gap-3 rounded-xl bg-amber-500/10 px-3 py-2 text-sm">
              <span className="text-muted-foreground">Toplam tahsil edilecek</span>
              <span className="font-semibold whitespace-nowrap text-amber-800 tabular-nums dark:text-amber-300">
                {formatTRY(totals.toCollectMinor)}
              </span>
            </p>
          ) : null}
        </>
      )}
    </SectionCard>
  );
}
