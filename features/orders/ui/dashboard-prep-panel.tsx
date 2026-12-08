/**
 * "Bugün hazırlanacaklar" — the Panel's answer to "kaç paket yumurta / ne
 * kadar kayısı hazırlamalıyım": today's route orders' product list combined
 * with the cargo backlog's, into one packing list — physically both go out
 * today regardless of which bucket they're counted in.
 *
 * The per-scope order counts / money / order lists live next to this panel in
 * DashboardOrderListPanel ("Bugünkü rota" / "Bekleyen kargo"), kept apart from
 * this combined product list because the cargo backlog has no date scope (a
 * days-old unshipped order sits in it every day until it ships) — folding its
 * numbers into this one would make a "today" figure that isn't.
 */
import { ClipboardListIcon, PackageIcon, TruckIcon } from "lucide-react";

import { SectionCard, SectionEmpty } from "@/components/admin/section-card";

import type { DashboardManifest } from "@/features/orders/domain/dashboard-manifest";

function formatQty(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(".", ",");
}

/** Drop a trailing size annotation from a unit label so the list reads
 *  "Yumurta 61 paket", not "Yumurta 61 paket (15 adet)" — the "(15 adet)"
 *  repeated down every line looked like a hardcoded number. Keeps the base
 *  unit ("paket", "kg", "litre", "Kavanoz"). */
function baseUnit(unitLabel: string): string {
  return unitLabel.replace(/\s*\([^)]*\)\s*$/, "").trim();
}

export function DashboardPrepPanel({ manifest }: { manifest: DashboardManifest }) {
  return (
    <SectionCard
      title="Bugün hazırlanacaklar"
      icon={ClipboardListIcon}
      description="Rota ve kargo birlikte"
    >
      {manifest.lines.length === 0 ? (
        <SectionEmpty>Bugün hazırlanacak sipariş yok.</SectionEmpty>
      ) : (
        <ul className="-my-1 divide-y">
          {manifest.lines.map((l) => {
            const unit = baseUnit(l.unit_label);
            return (
              <li key={`${l.label} ${l.unit_label}`} className="py-2.5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">
                    {l.label}
                  </span>
                  <span className="shrink-0 whitespace-nowrap tabular-nums">
                    <span className="text-lg leading-none font-semibold">{formatQty(l.quantity)}</span>
                    {unit ? (
                      <span className="ml-1 text-sm text-muted-foreground">{unit}</span>
                    ) : null}
                  </span>
                </div>
                {/* Always shown, for every product: how much of that total
                    goes out by hand on today's route vs. by cargo. */}
                <div className="mt-1 flex gap-3 text-xs text-muted-foreground tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    <TruckIcon className="size-3.5" aria-hidden />
                    {formatQty(l.routeQuantity)} elden
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <PackageIcon className="size-3.5" aria-hidden />
                    {formatQty(l.cargoQuantity)} kargo
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </SectionCard>
  );
}
