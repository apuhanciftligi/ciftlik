/**
 * Ürün Çetelesi — sold vs. gifted product quantities for a date range.
 * Backed by the product_tally() RPC (supabase/migrations/20260912120000),
 * which returns one row per (product, kind, unit_label). This module folds
 * that flat list into one row per product for the report table.
 *
 * A product can have more than one gift line (e.g. gifted in both "gr" and
 * "adet" within the same period) — never silently summed together, since
 * they're different units. Sold quantities don't have this problem: a
 * product's sold unit is always its own canonical unit_label.
 */
export interface ProductTallyUnitQuantity {
  readonly unit_label: string;
  readonly quantity: number;
}

export interface ProductTallyRow {
  readonly product_key: string;
  readonly display_name: string;
  readonly sold: ProductTallyUnitQuantity | null;
  readonly gifted: ReadonlyArray<ProductTallyUnitQuantity>;
}

/** Raw shape of one product_tally() RPC row. */
export interface ProductTallyRpcRow {
  readonly product_key: string;
  readonly display_name: string;
  readonly kind: "sold" | "gift";
  readonly unit_label: string;
  readonly quantity: number;
}

/**
 * Extracts a per-package piece count from a unit label written like
 * "paket (15 adet)" — whoever set up that product's unit_label already
 * annotated how many discrete pieces one sold unit bundles; this just
 * automates the multiplication a reader would otherwise do by hand.
 *
 * Deliberately NOT products.package_size: that column means something
 * different depending on the product (for cheese/yogurt, package_size=0.5
 * is a kg ordering increment, not a piece count — multiplying by it would
 * be wrong). The "(N adet)" text is the actual, unambiguous signal, and it
 * naturally only matches products that were labeled this way (today just
 * "eggs" — "paket (15 adet)"), so this never misfires on kg/litre/kavanoz
 * labels.
 */
export function parsePiecesPerUnit(unitLabel: string): number | null {
  const match = /\((\d+(?:[.,]\d+)?)\s*adet\)/i.exec(unitLabel);
  if (!match) return null;
  const n = Number(match[1]!.replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Fold the RPC's flat (product, kind, unit_label) rows into one row per
 *  product, sorted by display_name. Pure — the repository does the I/O. */
export function buildProductTallyRows(
  rpcRows: ReadonlyArray<ProductTallyRpcRow>,
): ProductTallyRow[] {
  const byProduct = new Map<string, ProductTallyRow>();

  for (const row of rpcRows) {
    const existing = byProduct.get(row.product_key) ?? {
      product_key: row.product_key,
      display_name: row.display_name,
      sold: null,
      gifted: [],
    };

    if (row.kind === "sold") {
      byProduct.set(row.product_key, {
        ...existing,
        sold: { unit_label: row.unit_label, quantity: row.quantity },
      });
    } else {
      byProduct.set(row.product_key, {
        ...existing,
        gifted: [...existing.gifted, { unit_label: row.unit_label, quantity: row.quantity }],
      });
    }
  }

  return [...byProduct.values()].sort((a, b) => a.display_name.localeCompare(b.display_name, "tr"));
}

// ---- Month by month ----------------------------------------------------------
//
// product_tally_by_month() (supabase/migrations/20261028203212) returns the
// same rows as product_tally() plus the month they fall in. Each month folds
// exactly like a single-range tally, so a month here always equals the tally
// for that month's dates.

/** Raw shape of one product_tally_by_month() RPC row. */
export interface ProductTallyByMonthRpcRow extends ProductTallyRpcRow {
  /** First day of the month, YYYY-MM-DD. */
  readonly month: string;
}

export interface ProductMonthTally {
  /** YYYY-MM */
  readonly month: string;
  readonly products: ProductTallyRow[];
}

/** First and last day (YYYY-MM-DD) of a whole-month range. */
export function monthRangeDays(fromMonth: string, toMonth: string): { from: string; to: string } {
  const [y, m] = toMonth.split("-").map(Number) as [number, number];
  // Day 0 of the next month is the last day of this one (UTC, no DST games).
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${fromMonth}-01`, to: `${toMonth}-${String(lastDay).padStart(2, "0")}` };
}

/** Every month from..to inclusive, each with its products (empty = no sales).
 *  Pure — the repository does the I/O. */
export function buildMonthlyProductTally(
  fromMonth: string,
  toMonth: string,
  rpcRows: ReadonlyArray<ProductTallyByMonthRpcRow>,
): ProductMonthTally[] {
  const byMonth = new Map<string, ProductTallyByMonthRpcRow[]>();
  for (const row of rpcRows) {
    const month = row.month.slice(0, 7);
    byMonth.set(month, [...(byMonth.get(month) ?? []), row]);
  }

  const months: ProductMonthTally[] = [];
  let [y, m] = fromMonth.split("-").map(Number) as [number, number];
  for (;;) {
    const month = `${y}-${String(m).padStart(2, "0")}`;
    if (month > toMonth) break;
    months.push({ month, products: buildProductTallyRows(byMonth.get(month) ?? []) });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return months;
}

// ---- Display -----------------------------------------------------------------

/** A tally quantity the Turkish way: "177,5", "5.512", "0,33" (≤ 2 decimals). */
export function formatTallyQuantity(quantity: number): string {
  return quantity.toLocaleString("tr-TR", { maximumFractionDigits: 2 });
}

/** "359 paket (15 adet)" → 5.385 pieces when the unit names its piece count. */
export function piecesFor(q: ProductTallyUnitQuantity): number | null {
  const pieces = parsePiecesPerUnit(q.unit_label);
  return pieces === null ? null : q.quantity * pieces;
}

// ---- Report list ---------------------------------------------------------------
//
// The report shows one ranked list per sold unit — a bar's length only means
// something when every bar beside it shares one unit, and this report's
// products span kg, adet, litre, kavanoz, paket… "12 kg" and "20 adet" never
// share a scale. Gifts ride along on their product's row (a product's gift can
// be in another unit than its sale, e.g. sold by the jar, gifted in grams), and
// products that were only ever gifted get their own group at the end.

export interface ProductTallyGroup {
  /** The sold unit every row's bar is measured in; null = gifted-only rows. */
  readonly unit_label: string | null;
  /** Largest sold quantity in the group — the full-length bar (1 if none). */
  readonly maxQuantity: number;
  /** Sold groups: largest sale first. Gifted-only: by name. */
  readonly rows: ReadonlyArray<ProductTallyRow>;
}

export function groupTallyBySoldUnit(rows: ReadonlyArray<ProductTallyRow>): ProductTallyGroup[] {
  const bySoldUnit = new Map<string, ProductTallyRow[]>();
  const giftedOnly: ProductTallyRow[] = [];
  for (const row of rows) {
    if (row.sold) {
      const list = bySoldUnit.get(row.sold.unit_label) ?? [];
      list.push(row);
      bySoldUnit.set(row.sold.unit_label, list);
    } else if (row.gifted.length > 0) {
      giftedOnly.push(row);
    }
  }

  const soldGroups = [...bySoldUnit.entries()]
    .map(([unit_label, list]) => ({
      unit_label,
      maxQuantity: Math.max(1, ...list.map((r) => r.sold?.quantity ?? 0)),
      rows: [...list].sort(
        (a, b) =>
          (b.sold?.quantity ?? 0) - (a.sold?.quantity ?? 0) ||
          a.display_name.localeCompare(b.display_name, "tr"),
      ),
    }))
    .sort(
      (a, b) =>
        b.rows.length - a.rows.length || a.unit_label.localeCompare(b.unit_label, "tr"),
    );

  if (giftedOnly.length === 0) return soldGroups;
  return [
    ...soldGroups,
    {
      unit_label: null,
      maxQuantity: 1,
      rows: [...giftedOnly].sort((a, b) => a.display_name.localeCompare(b.display_name, "tr")),
    },
  ];
}

/** Everything given away in the period, summed per unit (units never mix):
 *  "6,5 kg · 1 adet · 930 gr". Largest first within the unit's own scale is
 *  meaningless across units, so ordered by unit name. */
export function sumGiftedByUnit(
  rows: ReadonlyArray<ProductTallyRow>,
): ProductTallyUnitQuantity[] {
  const byUnit = new Map<string, number>();
  for (const row of rows) {
    for (const g of row.gifted) {
      byUnit.set(g.unit_label, (byUnit.get(g.unit_label) ?? 0) + g.quantity);
    }
  }
  return [...byUnit.entries()]
    .map(([unit_label, quantity]) => ({ unit_label, quantity }))
    .sort((a, b) => a.unit_label.localeCompare(b.unit_label, "tr"));
}
