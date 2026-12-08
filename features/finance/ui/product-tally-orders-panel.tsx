/**
 * Ürün Çetelesi drill-down: the orders one product was sold (or gifted) in.
 * Server Component — everything (selected product, sold/gift tab, page) lives
 * in the URL, so a selection survives a reload and can be shared, and the
 * period filter above keeps applying.
 *
 * Rows, not a table: the panel sits beside the product list on a wide screen
 * and under it on a phone, and a two-line row reads well at both widths. Each
 * row opens its order.
 */
import { ChevronLeft, ChevronRight, ReceiptText, X } from "lucide-react";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  ORDER_STATUS_LABEL,
  type ProductOrderRow,
  type ProductOrdersKind,
  type ProductOrdersPage,
} from "@/features/finance/domain/product-tally-orders";
import { formatTallyQuantity } from "@/features/finance/domain/product-tally";
import { SectionEmpty } from "@/components/admin/section-card";
import { formatDate } from "@/shared/utils/date";
import { formatTRY } from "@/shared/utils/money";

/** Anchor the links jump to, so a tap low in a long list lands on the panel
 *  instead of leaving it off screen. */
export const PRODUCT_ORDERS_ANCHOR = "urun-siparisleri";

const STATUS_TONE: Readonly<Record<string, string>> = {
  delivered: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
  shipped: "bg-(--admin-green-soft) text-primary",
  confirmed: "bg-secondary text-secondary-foreground",
  pending: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
};

interface Props {
  productName: string;
  /** The product's own unit label (sold rows are quantities of this). */
  soldUnitLabel: string | null;
  kind: ProductOrdersKind;
  /** Which tabs have anything to show for this product in the period. */
  hasSold: boolean;
  hasGift: boolean;
  page: ProductOrdersPage;
  /** Builds a link to this same view with query overrides; `null` deletes a key. */
  hrefFor: (overrides: Record<string, string | null>) => string;
}

function quantityText(row: ProductOrderRow, kind: ProductOrdersKind, soldUnit: string | null) {
  const unit = kind === "sold" ? soldUnit : row.gift_unit_label;
  return `${formatTallyQuantity(row.quantity)}${unit ? ` ${unit}` : ""}`;
}

export function ProductTallyOrdersPanel({
  productName,
  soldUnitLabel,
  kind,
  hasSold,
  hasGift,
  page,
  hrefFor,
}: Props) {
  const tabs: Array<{ kind: ProductOrdersKind; label: string; enabled: boolean }> = [
    { kind: "sold", label: "Satılan", enabled: hasSold },
    { kind: "gift", label: "Hediye edilen", enabled: hasGift },
  ];

  return (
    <section
      id={PRODUCT_ORDERS_ANCHOR}
      aria-label={`${productName} siparişleri`}
      className="flex min-w-0 scroll-mt-16 flex-col rounded-2xl border bg-card text-card-foreground shadow-(--admin-shadow-sm)"
    >
      <header className="flex items-start gap-3 px-4 pt-4">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-(--admin-green-soft) text-primary">
          <ReceiptText className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-base leading-tight font-semibold tracking-tight [overflow-wrap:anywhere]">
            {productName}
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {page.total} sipariş · iptal edilenler hariç
          </p>
        </div>
        <Link
          href={hrefFor({ product: null, kind: null, orders_page: null })}
          aria-label="Siparişleri kapat"
          className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), "-mt-1 -mr-1")}
        >
          <X aria-hidden />
        </Link>
      </header>

      <div className="px-4 pt-3">
        <div className="flex gap-1 rounded-xl bg-muted p-1" role="tablist" aria-label="Sipariş türü">
          {tabs.map((tab) => {
            const active = tab.kind === kind;
            return tab.enabled ? (
              <Link
                key={tab.kind}
                role="tab"
                aria-selected={active}
                href={hrefFor({ kind: tab.kind, orders_page: null })}
                className={cn(
                  "flex min-h-9 flex-1 items-center justify-center rounded-lg px-3 text-sm font-medium transition-[background-color,color] duration-150 ease-(--admin-ease-out)",
                  active
                    ? "bg-card text-foreground shadow-(--admin-shadow-sm)"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
              </Link>
            ) : (
              <span
                key={tab.kind}
                role="tab"
                aria-selected={false}
                aria-disabled
                className="flex min-h-9 flex-1 items-center justify-center rounded-lg px-3 text-sm font-medium text-muted-foreground/50"
              >
                {tab.label}
              </span>
            );
          })}
        </div>
      </div>

      <div className="px-4 pt-3 pb-4">
        {page.rows.length === 0 ? (
          <SectionEmpty>
            Bu dönemde bu ürünün {kind === "sold" ? "satıldığı" : "hediye edildiği"} sipariş yok.
          </SectionEmpty>
        ) : (
          <ul className="-my-1 divide-y">
            {page.rows.map((row) => (
              <li key={row.order_id}>
                <Link
                  href={`/orders/${row.order_id}`}
                  className="admin-menu-row -mx-2 flex items-center gap-3 rounded-xl px-2 py-2.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <div className="min-w-0 flex-1">
                    <p className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-sm font-medium">{row.customer_name}</span>
                      <span
                        className={cn(
                          "shrink-0 rounded-full px-2 py-0.5 text-[0.6875rem] font-medium",
                          STATUS_TONE[row.status] ?? "bg-muted text-muted-foreground",
                        )}
                      >
                        {ORDER_STATUS_LABEL[row.status] ?? row.status}
                      </span>
                    </p>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground tabular-nums">
                      <span className="font-mono">{row.order_number}</span> · teslimat{" "}
                      {formatDate(row.scheduled_for)}
                    </p>
                    {kind === "gift" && row.note ? (
                      <p className="mt-0.5 text-xs text-muted-foreground italic [overflow-wrap:anywhere]">
                        “{row.note}”
                      </p>
                    ) : null}
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-semibold whitespace-nowrap tabular-nums">
                      {quantityText(row, kind, soldUnitLabel)}
                    </p>
                    {kind === "sold" && row.line_total_minor !== null ? (
                      <p className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                        {formatTRY(row.line_total_minor)}
                      </p>
                    ) : null}
                  </div>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}

        {page.pageCount > 1 ? (
          <nav
            aria-label="Sayfalama"
            className="mt-3 flex items-center justify-between gap-2 border-t pt-3 text-sm"
          >
            {page.page > 1 ? (
              <Link
                href={hrefFor({ orders_page: String(page.page - 1) })}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <ChevronLeft aria-hidden />
                Önceki
              </Link>
            ) : (
              <span />
            )}
            <span className="text-muted-foreground tabular-nums">
              Sayfa {page.page} / {page.pageCount}
            </span>
            {page.page < page.pageCount ? (
              <Link
                href={hrefFor({ orders_page: String(page.page + 1) })}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Sonraki
                <ChevronRight aria-hidden />
              </Link>
            ) : (
              <span />
            )}
          </nav>
        ) : null}
      </div>
    </section>
  );
}
