"use client";

/**
 * "Siparişi tekrarla" on a past order in Siparişlerim.
 *
 * Owner decision (2026-12-08): it ONLY puts the same products back in the
 * basket — no checkout, no redirect, nothing written server-side. Prices,
 * delivery and payment are decided fresh at /odeme like any other basket.
 * Lines are added on top of whatever is already in the basket.
 */
import { RotateCcwIcon } from "lucide-react";
import { toast } from "sonner";

import {
  planReorder,
  type ReorderItem,
  type ReorderProductRule,
} from "@/features/storefront/domain/cart";
import { useCart } from "@/features/storefront/ui/cart-provider";
import { ShopButton } from "@/features/storefront/ui/kit/shop-button";

export function ReorderButton({
  items,
  catalog,
}: {
  items: readonly ReorderItem[];
  /** Live catalog rules keyed by product key — only these can be re-added. */
  catalog: Readonly<Record<string, ReorderProductRule>>;
}) {
  const { addItem } = useCart();

  function handleClick() {
    const plan = planReorder(items, new Map(Object.entries(catalog)));
    for (const line of plan.lines) addItem(line.product_key, line.quantity);

    const skippedNote =
      plan.skipped.length > 0
        ? `Satışta olmadığı için eklenmedi: ${plan.skipped.join(", ")}`
        : undefined;
    if (plan.lines.length === 0) {
      toast.error("Bu siparişteki ürünler şu an satışta değil", {
        ...(skippedNote ? { description: skippedNote } : {}),
      });
      return;
    }
    toast.success("Ürünler sepete eklendi", {
      ...(skippedNote ? { description: skippedNote } : {}),
    });
  }

  return (
    <ShopButton type="button" variant="secondary" onClick={handleClick}>
      <RotateCcwIcon className="size-5" aria-hidden />
      Siparişi tekrarla
    </ShopButton>
  );
}
