/**
 * Ürün Çetelesi — sold vs. gifted quantities per product for the page's
 * period, as one ranked list per sold unit (see groupTallyBySoldUnit: bars
 * only share a scale within one unit). Each row is a link that opens the
 * product's orders beside/below the list; gifts ride on their product's row.
 * Server Component — the period filter is FinancePeriodFilter.
 */
import { ChevronRight, Gift, PackageCheck } from "lucide-react";
import Link from "next/link";

import { cn } from "@/lib/utils";
import {
  formatTallyQuantity,
  groupTallyBySoldUnit,
  piecesFor,
  sumGiftedByUnit,
  type ProductTallyRow,
  type ProductTallyUnitQuantity,
} from "@/features/finance/domain/product-tally";
import { SectionCard, SectionEmpty, MeterBar } from "@/components/admin/section-card";

function GiftChip({ gift }: { gift: ProductTallyUnitQuantity }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-800 tabular-nums dark:text-amber-300">
      <Gift className="size-3" aria-hidden />
      {formatTallyQuantity(gift.quantity)} {gift.unit_label} hediye
    </span>
  );
}

/** "Satılan 10 çeşit" / "Hediye 5 çeşit · 6 kg · 930 gr" — the period at a glance. */
export function ProductTallySummary({ rows }: { rows: readonly ProductTallyRow[] }) {
  const soldCount = rows.filter((r) => r.sold).length;
  const giftedCount = rows.filter((r) => r.gifted.length > 0).length;
  const giftTotals = sumGiftedByUnit(rows);

  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4">
      <div className="rounded-2xl border bg-card p-4 shadow-(--admin-shadow-sm)">
        <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <span className="flex size-7 items-center justify-center rounded-lg bg-(--admin-green-soft) text-primary">
            <PackageCheck className="size-4" aria-hidden />
          </span>
          Satılan
        </p>
        <p className="mt-3 text-3xl leading-none font-semibold tabular-nums">
          {soldCount}{" "}
          <span className="text-base font-medium text-muted-foreground">çeşit ürün</span>
        </p>
      </div>
      <div className="rounded-2xl border bg-card p-4 shadow-(--admin-shadow-sm)">
        <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <span className="flex size-7 items-center justify-center rounded-lg bg-amber-500/15 text-amber-800 dark:text-amber-300">
            <Gift className="size-4" aria-hidden />
          </span>
          Hediye edilen
        </p>
        <p className="mt-3 text-3xl leading-none font-semibold tabular-nums">
          {giftedCount}{" "}
          <span className="text-base font-medium text-muted-foreground">çeşit ürün</span>
        </p>
        {giftTotals.length > 0 ? (
          <p className="mt-2 text-xs text-muted-foreground tabular-nums">
            Toplam {giftTotals.map((g) => `${formatTallyQuantity(g.quantity)} ${g.unit_label}`).join(" · ")}
          </p>
        ) : null}
      </div>
    </div>
  );
}

interface ProductTallyListProps {
  rows: readonly ProductTallyRow[];
  /** Product whose orders are open, if any. */
  selectedKey?: string | undefined;
  /** Link that opens a product's order list (keeps the period in the URL). */
  hrefForProduct: (row: ProductTallyRow) => string;
}

export function ProductTallyList({ rows, selectedKey, hrefForProduct }: ProductTallyListProps) {
  const groups = groupTallyBySoldUnit(rows);

  return (
    <SectionCard
      title="Ürünler"
      icon={PackageCheck}
      description="Bir ürüne dokunun, satıldığı siparişleri görün"
      // Nothing to select in an empty period: take the whole row.
      className={groups.length === 0 ? "lg:col-span-2" : undefined}
    >
      {groups.length === 0 ? (
        <SectionEmpty>Bu dönemde satış veya hediye kaydı yok.</SectionEmpty>
      ) : (
        <div className="space-y-5">
          {groups.map((group) => (
            <section key={group.unit_label ?? "__gifted_only__"} aria-label={group.unit_label ?? "Yalnızca hediye edilenler"}>
              <h4 className="mb-1 flex items-baseline justify-between gap-2 border-b pb-1.5 text-xs font-medium text-muted-foreground">
                <span>
                  {group.unit_label === null ? (
                    "Yalnızca hediye edilenler"
                  ) : (
                    <>
                      Birim: <span className="text-foreground">{group.unit_label}</span>
                    </>
                  )}
                </span>
                <span className="tabular-nums">{group.rows.length} ürün</span>
              </h4>
              <ul>
                {group.rows.map((row) => {
                  const selected = row.product_key === selectedKey;
                  const pieces = row.sold ? piecesFor(row.sold) : null;
                  return (
                    <li key={row.product_key}>
                      <Link
                        href={hrefForProduct(row)}
                        aria-label={`${row.display_name} siparişlerini göster`}
                        aria-current={selected ? "true" : undefined}
                        className={cn(
                          "admin-menu-row -mx-2 flex items-center gap-2 rounded-xl px-2 py-2.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                          selected && "bg-(--admin-green-soft) ring-1 ring-primary/25",
                        )}
                      >
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex items-baseline justify-between gap-3">
                            <span
                              className={cn(
                                "min-w-0 text-sm font-medium [overflow-wrap:anywhere]",
                                selected && "font-semibold text-primary",
                              )}
                            >
                              {row.display_name}
                            </span>
                            {row.sold ? (
                              <span className="shrink-0 text-sm whitespace-nowrap tabular-nums">
                                <span className="font-semibold">
                                  {formatTallyQuantity(row.sold.quantity)}
                                </span>{" "}
                                <span className="text-muted-foreground">{row.sold.unit_label}</span>
                              </span>
                            ) : null}
                          </div>
                          {/* A ranking bar needs something to rank against: a unit
                              with a single product would only ever show a full bar. */}
                          {row.sold && group.rows.length > 1 ? (
                            <MeterBar fraction={row.sold.quantity / group.maxQuantity} />
                          ) : null}
                          {pieces !== null || row.gifted.length > 0 ? (
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              {pieces !== null ? (
                                <span className="text-xs text-muted-foreground tabular-nums">
                                  = {formatTallyQuantity(pieces)} adet
                                </span>
                              ) : null}
                              {row.gifted.map((g) => (
                                <GiftChip key={g.unit_label} gift={g} />
                              ))}
                            </div>
                          ) : null}
                        </div>
                        <ChevronRight
                          className={cn(
                            "size-4 shrink-0 text-muted-foreground",
                            selected && "text-primary",
                          )}
                          aria-hidden
                        />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </SectionCard>
  );
}
