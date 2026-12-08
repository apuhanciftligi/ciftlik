/**
 * "What part of the whole is this?" for the Finans breakdowns (sales channels,
 * expense categories). Pure; the bars and their "%23" labels both read it, so
 * a bar and its label can never disagree.
 */

/** `part` as a fraction (0..1) of `total`; 0 when there is no positive total. */
export function shareOf(part: number, total: number): number {
  if (!(total > 0) || !(part > 0)) return 0;
  return Math.min(1, part / total);
}

const PERCENT = new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 0 });

/** Turkish percent label: "%23". A non-zero sliver that would round to "%0"
 *  reads "<%1" instead, so a real (small) amount never looks like nothing. */
export function formatShare(part: number, total: number): string {
  const share = shareOf(part, total);
  if (share > 0 && share < 0.005) return "<%1";
  return PERCENT.format(share);
}
