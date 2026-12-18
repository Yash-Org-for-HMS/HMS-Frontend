import { axiosInstance, realmForUrl } from "@/api/axios";

/**
 * Tell the server an export was made here in the browser, so it goes in the
 * audit trail like any other data taken out (backend middleware/recordAccess).
 * Fire and forget: it never holds up or fails the download.
 */
export function noteExport(what: string, format: "excel" | "pdf" | "csv", rows: number): void {
  // Sent with the sign-in of the page it came from (a hospital page's address
  // gets the hospital sign-in, see api/axios realmForUrl).
  const url = realmForUrl(window.location.pathname) === "hospital" ? "/hospital/audit/export" : "/audit/export";
  void axiosInstance
    .post(url, { what: what.slice(0, 150), format, rows, page: window.location.pathname })
    .catch(() => undefined);
}

/**
 * A text cell Excel would run as a formula (=, +, -, @, tab, carriage return
 * first) gets a leading apostrophe, which Excel shows as plain text. A patient
 * name or note typed as "=HYPERLINK(...)" must never become a live formula.
 * Callers keep real numbers as numbers before this.
 */
export function formulaSafe(s: string): string {
  // A lone "-" (the empty-cell dash) cannot be a formula: left as it is.
  return s.length > 1 && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}
