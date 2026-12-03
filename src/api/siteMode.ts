import { API_URL } from "@/api/axios";

export type SiteMode = "cloud" | "server";

let asked: Promise<SiteMode | null> | null = null;

/**
 * Is this Dolphin the cloud or a hospital's own server (backend lib/site.ts)?
 * Asked once per page load from the public /health/site. Null when the server
 * does not answer within 3 seconds - callers then behave as in the cloud.
 */
export function getSiteMode(): Promise<SiteMode | null> {
  if (!asked) {
    asked = fetch(`${API_URL}/health/site`, { cache: "no-store", signal: AbortSignal.timeout(3000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j?.mode === "server" ? "server" : j?.mode === "cloud" ? "cloud" : null))
      .catch(() => null);
  }
  return asked;
}
