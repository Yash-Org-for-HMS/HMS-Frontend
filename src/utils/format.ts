// Shared formatting helpers. Previously these were re-implemented per file
// (₹ currency ~8×, HTML stripping ×2, name initials ×3); centralised here so
// the formatting rules live in one place.

/**
 * Format a number as Indian Rupees. `decimals` fixes both the minimum and
 * maximum fraction digits (default 2). Null/undefined is treated as 0.
 */
export function formatINR(amount: number | string | null | undefined, decimals = 2): string {
  return `₹${Number(amount || 0).toLocaleString("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

/**
 * ₹ for money where trailing ".00" on whole amounts is noise: whole rupees
 * show no decimals (₹60,425), anything with paise shows exactly two
 * (₹60,425.10) - never one or three. Use {@link formatINR} when you need
 * fixed 2dp on every amount.
 */
export function formatINRAuto(amount: number | string | null | undefined): string {
  // toPrecision first so 12.345 (stored as 12.34499...) still rounds to 12.35.
  const v = Math.round(Number((Number(amount || 0) * 100).toPrecision(12))) / 100;
  const decimals = Number.isInteger(v) ? 0 : 2;
  return `₹${(Object.is(v, -0) ? 0 : v).toLocaleString("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

/**
 * ₹ short enough for a chart axis, in the units an Indian reader expects:
 * thousands as k, lakh as L, crore as Cr.
 *
 * An axis gutter is 44–60px wide. A full "₹1,00,000" does not fit, and what
 * the reader gets instead is the RIGHT-hand end of it: the Revenue Trend axis
 * read "₹8000 · ₹8500 · ₹9000 · ₹9500 · ₹0", which is not even ascending -
 * those were ₹38,000, ₹28,500, ₹19,000 and ₹9,500 with their leading digits
 * cut off. A clipped number is worse than a rounded one, because it looks like
 * a number.
 *
 * Axes only. The tooltip and every table still show the exact figure -
 * shortening is for the label that has no room, not for the value.
 */
export function axisINR(value: number | string | null | undefined): string {
  const v = Number(value || 0);
  const n = Math.abs(v);
  if (n >= 1_00_00_000) return `₹${trim(v / 1_00_00_000)}Cr`;
  if (n >= 1_00_000) return `₹${trim(v / 1_00_000)}L`;
  if (n >= 1_000) return `₹${trim(v / 1_000)}k`;
  return `₹${Math.round(v)}`;
}

/** One decimal, but only when it says something: 1.5k stays, 2.0k becomes 2k. */
function trim(n: number): string {
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/**
 * Age in whole years from a date of birth. Returns null for a missing/invalid
 * value. Uses 365.25 days/year (the formula previously inlined at the patient
 * headers). Accepts a Date, timestamp, or date string.
 */
export function calculateAge(dob?: string | number | Date | null): number | null {
  if (!dob) return null;
  const t = new Date(dob).getTime();
  if (Number.isNaN(t)) return null;
  return Math.floor((Date.now() - t) / (1000 * 60 * 60 * 24 * 365.25));
}

const DATE_FMT: Intl.DateTimeFormatOptions = { day: "2-digit", month: "short", year: "numeric" };

/**
 * Format a date as "16 Jul 2026" - the one date format in the app.
 *
 * Named month rather than a numeric one, and the locale pinned rather than left
 * to the browser. Both matter: a bare `toLocaleDateString()` follows whatever
 * locale the user's browser reports, so the same medicine expiry rendered
 * `21/2/2027` for a receptionist on en-IN and `2/21/2027` for one on en-US -
 * with `02/03/2027` meaning two different days on two screens. A month name
 * cannot be misread whichever way the reader is used to.
 *
 * Accepts a Date, timestamp, or date string.
 */
/**
 * Today as YYYY-MM-DD on this computer's calendar. Not toISOString, which is
 * UTC: from midnight to 05:30 IST it gave yesterday.
 */
export function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function formatDate(value: string | number | Date | null | undefined): string {
  if (value == null || value === "") return "-";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "-" : d.toLocaleDateString("en-IN", DATE_FMT);
}

/**
 * "Thursday, 22 August 2026" - the spelled-out form for a dashboard's date
 * line. Pinned to en-IN like the rest; this one had been hardcoded to en-US,
 * which put the month before the day on an Indian hospital's screen.
 */
export function formatLongDate(value: string | number | Date): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

/** The same date with a time beside it - "16 Jul 2026, 02:05 pm". */
export function formatDateTime(value: string | number | Date | null | undefined): string {
  if (value == null || value === "") return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("en-IN", { ...DATE_FMT, hour: "2-digit", minute: "2-digit", hour12: true });
}

/**
 * Strip HTML tags, decode the common named/numeric entities, and collapse
 * whitespace to a single-line plain string. Used to render rich-text SOAP notes
 * and template previews as plain text.
 */
export function stripHtml(html?: string | null): string {
  if (!html) return "";
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Two-letter initials from a first/last name, uppercased. Falls back to
 * `fallback` (default "P") when no name is available.
 */
export function getInitials(firstName?: string | null, lastName?: string | null, fallback = "P"): string {
  const f = firstName?.charAt(0) || "";
  const l = lastName?.charAt(0) || "";
  return (f + l).toUpperCase() || fallback;
}

/**
 * Initials from a doctor's display name - "Dr. Prakash Patel" → "PP".
 *
 * Distinct from {@link getInitials}, which takes first/last name fields; this
 * one takes the single rendered string the queue endpoints return, so it has to
 * strip the honorific itself. Was declared identically in the doctor, nurse and
 * reception queue screens.
 */
export function getDoctorInitials(doctorName?: string): string {
  if (!doctorName || doctorName === "Unknown") return "";
  const parts = doctorName.replace(/^Dr\.\s*/i, "").split(" ").filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}
