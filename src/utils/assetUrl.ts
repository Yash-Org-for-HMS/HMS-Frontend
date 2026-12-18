import { API_URL } from "@/api/axios";

// Base URL for server-hosted assets (uploaded logos, documents, reports).
// Derived from the API URL by stripping the trailing "/api" so it works in any
// deployment instead of a hardcoded localhost host.
const ASSET_BASE = API_URL.replace(/\/api\/?$/, "");

/**
 * Build an absolute URL for a server-stored asset path (e.g. "/uploads/x.png" or
 * an already-absolute "http://host/uploads/documents/x.pdf"). Returns "" for
 * empty input.
 *
 * Access control: the server serves hospital branding (top-level /uploads/logo-*
 * / favicon-*) publicly so it renders on the login page, but every other
 * /uploads file is PHI. <img>/download/window.open cannot send an Authorization
 * header, so the browser carries an httpOnly "file pass" cookie that is sent only
 * to /uploads (backend lib/filePass). The access token is never put in the
 * address (security pre-audit, Dec 18 2026): addresses land in history and logs.
 */
export function assetUrl(path?: string | null): string {
  if (!path) return "";
  return /^https?:\/\//i.test(path)
    ? path
    : `${ASSET_BASE}${path.startsWith("/") ? "" : "/"}${path}`;
}
