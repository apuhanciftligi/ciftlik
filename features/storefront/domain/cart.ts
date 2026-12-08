/**
 * Pure cart quantity math for the storefront.
 *
 * The cart holds only { product_key, quantity } — pricing is resolved in the
 * UI from the products catalog (single source of truth: the products feature's
 * pricing engine), and re-validated + re-priced server-side at checkout. This
 * module is pure and client-safe: no pricing, no product catalog, no I/O.
 *
 * Quantities honour each product's `step` (cheese/yogurt sell in 0.5 kg
 * increments, SPEC.md §3.2) and `min_qty`. Scaled-integer math (×100) avoids
 * float drift when adding 0.5 repeatedly.
 */

export interface CartLine {
  readonly product_key: string;
  readonly quantity: number;
}

const SCALE = 100;

const round2 = (n: number): number => Math.round(n * SCALE) / SCALE;

/** True when `quantity` is an exact integer multiple of `step`. */
export function isMultipleOfStep(quantity: number, step: number): boolean {
  if (step <= 0) return false;
  return Math.round(quantity * SCALE) % Math.round(step * SCALE) === 0;
}

/** True when a quantity is a legal order amount for a product. */
export function isValidQuantity(
  quantity: number,
  min: number,
  step: number,
): boolean {
  if (!Number.isFinite(quantity) || quantity <= 0) return false;
  if (quantity < min) return false;
  return isMultipleOfStep(quantity, step);
}

/** Snap an arbitrary quantity up to the nearest valid step at/above `min`. */
export function clampQuantity(
  quantity: number,
  min: number,
  step: number,
): number {
  if (!Number.isFinite(quantity) || quantity < min) return round2(min);
  const steps = Math.round((quantity - min) / step);
  return round2(min + steps * step);
}

/**
 * Upper bound for one cart line. Only reachable by typing (the −/+ buttons
 * stop here too): a slipped extra zero should not become a 10 000-egg order.
 */
export const MAX_LINE_QUANTITY = 999;

/**
 * What the shopper typed into the quantity box → a legal quantity, or null
 * when the text isn't a number (the box then falls back to the old value).
 * Accepts the Turkish decimal comma ("1,5") as well as a dot, snaps to the
 * product's step at/above `min`, and caps at MAX_LINE_QUANTITY.
 */
export function quantityFromInput(
  raw: string,
  min: number,
  step: number,
): number | null {
  const text = raw.trim().replace(",", ".");
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(text)) return null;
  let quantity = clampQuantity(Math.min(Number(text), MAX_LINE_QUANTITY), min, step);
  while (quantity > MAX_LINE_QUANTITY) quantity = round2(quantity - step);
  return quantity;
}

/** One step up. */
export function incrementQuantity(quantity: number, step: number): number {
  return round2(quantity + step);
}

/** One step down, floored at `min`. */
export function decrementQuantity(
  quantity: number,
  min: number,
  step: number,
): number {
  return round2(Math.max(min, quantity - step));
}

/** Total distinct line count (for the cart badge). */
export function cartLineCount(lines: readonly CartLine[]): number {
  return lines.length;
}

/** Sum of pre-resolved line totals (kuruş). Pricing is computed by the caller
 *  from the catalog; this just adds without float drift. */
export function cartSubtotalMinor(lineTotalsMinor: readonly number[]): number {
  return lineTotalsMinor.reduce((acc, n) => acc + n, 0);
}

/** One line of a past order, as "Siparişi tekrarla" needs it. */
export interface ReorderItem {
  readonly product_key: string;
  readonly quantity: number;
  readonly display_name: string;
}

/** The live catalog's quantity rules for a product the shop still sells. */
export interface ReorderProductRule {
  readonly min_qty: number;
  readonly step: number;
}

export interface ReorderPlan {
  /** Lines to add to the basket, quantities legal under today's rules. */
  readonly lines: readonly CartLine[];
  /** Names of past lines the shop no longer sells — told to the customer
   *  instead of silently dropping them. */
  readonly skipped: readonly string[];
}

/**
 * Turn a past order's lines into basket lines. Only products still in the
 * live catalog are re-added (the cart prunes anything else on the next
 * render, so adding it would be a phantom line). A product whose step or
 * minimum changed since the order is snapped to the nearest legal amount.
 * Repeated product keys are merged.
 */
export function planReorder(
  items: readonly ReorderItem[],
  catalog: ReadonlyMap<string, ReorderProductRule>,
): ReorderPlan {
  const totals = new Map<string, { quantity: number; rule: ReorderProductRule }>();
  const skipped: string[] = [];
  for (const item of items) {
    const rule = catalog.get(item.product_key);
    if (!rule) {
      if (!skipped.includes(item.display_name)) skipped.push(item.display_name);
      continue;
    }
    const prior = totals.get(item.product_key)?.quantity ?? 0;
    totals.set(item.product_key, { quantity: prior + item.quantity, rule });
  }
  const lines = [...totals].map(([product_key, { quantity, rule }]) => {
    let snapped = clampQuantity(Math.min(quantity, MAX_LINE_QUANTITY), rule.min_qty, rule.step);
    while (snapped > MAX_LINE_QUANTITY) snapped = round2(snapped - rule.step);
    return { product_key, quantity: snapped };
  });
  return { lines, skipped };
}
