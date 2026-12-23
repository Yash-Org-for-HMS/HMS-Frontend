/** Names compared loosely: case, spaces and punctuation do not matter. */
export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Charges by name and by code, for a pasted card. A name or code shared by two
 * charges maps to null and matches neither: guessing one would put the price
 * on the wrong charge.
 */
export function chargeIndex<R extends { chargeItemId: string; itemName: string; itemCode: string | null }>(rows: R[]): Map<string, R | null> {
  const m = new Map<string, R | null>();
  const put = (k: string, r: R) => {
    if (!k) return;
    const had = m.get(k);
    m.set(k, had === undefined || had?.chargeItemId === r.chargeItemId ? r : null);
  };
  for (const r of rows) { put(norm(r.itemName), r); if (r.itemCode) put(norm(r.itemCode), r); }
  return m;
}
