/**
 * Radiology reports are written in the formatted editor (HTML) since Nov 2026;
 * reports and templates from before are plain text. These helpers let both
 * live side by side: an old report opens in the editor as paragraphs, an
 * emptied editor counts as nothing written, and a list can show a short line.
 */

const TAG = /<\/?[a-z][^>]*>/i;

/** True when the text came from the formatted editor (has HTML tags). */
export const isHtml = (s: string | null | undefined): boolean => !!s && TAG.test(s);

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Plain text as editor paragraphs, one per line (an empty line stays an empty paragraph). */
export function plainToHtml(s: string): string {
  return s.split(/\r?\n/).map((line) => `<p>${escape(line)}</p>`).join("");
}

/** What to load into the editor: formatted text as is, plain text as paragraphs. */
export const toEditorHtml = (s: string | null | undefined): string => (!s ? "" : isHtml(s) ? s : plainToHtml(s));

/** The words in it, without tags - for "is anything written?" and one-line previews. */
export function textOf(s: string | null | undefined): string {
  if (!s) return "";
  if (!isHtml(s)) return s;
  return s
    .replace(/<\/(p|h[1-6]|li|div)>/gi, " ")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/** An editor value ready to save: "" when nothing is written (the editor leaves "<p></p>"). */
export const editorValue = (s: string): string => (textOf(s) ? s : "");
