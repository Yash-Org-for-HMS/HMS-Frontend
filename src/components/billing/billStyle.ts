import type { CSSProperties } from "react";

/**
 * The standard bill's look (Dec 2026 bill format), shared by every printed
 * bill and receipt: black and white only, Arial, thin black rules. Inline
 * styles, because printing copies the document's HTML into a bare frame.
 */

export const INK = "#000";
export const RULE = "1px solid #000";
export const FONT = "Arial, Helvetica, sans-serif";

/** An amount as the reference bill prints it: 1,234.50; a negative in brackets. */
export function billAmount(v: number | string | null | undefined): string {
  const x = Number(v ?? 0) || 0;
  const s = Math.abs(x).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return x < -0.004 ? `(${s})` : s;
}

/* The line-item table, the same everywhere. */
export const billTable: CSSProperties = { width: "100%", borderCollapse: "collapse", fontFamily: FONT, color: INK };
export const billTh: CSSProperties = {
  padding: "4px 5px", fontSize: 10, fontWeight: 700, textAlign: "left", verticalAlign: "bottom",
  borderTop: RULE, borderBottom: RULE, whiteSpace: "nowrap",
};
export const billTd: CSSProperties = { padding: "3px 5px", fontSize: 10.5, verticalAlign: "top" };
export const billNum: CSSProperties = { textAlign: "right", whiteSpace: "nowrap" };
/** A sub-total row: a rule above and below, bold figures. */
export const billSubTd: CSSProperties = { ...billTd, fontWeight: 700, borderTop: RULE, borderBottom: RULE, paddingTop: 4, paddingBottom: 4 };
