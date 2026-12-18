import axios, { AxiosError, type AxiosRequestConfig, type InternalAxiosRequestConfig } from "axios";
import { noteFailedRequestId } from "@/utils/errorReporting";
import { getOfflineState, isNetworkFailure, setOfflineState } from "@/offline/offlineState";
import { keepRead, savedRead } from "@/offline/readCache";
import { queueSave, sendWaiting, setSender } from "@/offline/outbox";

// Access Vite env variable - the single source of truth for the backend's
// base URL. Other modules that need it (asset URLs, the socket connection,
// the AI summary stream) should import this rather than hardcoding their own
// fallback, which can silently drift from this one.
export const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

export const axiosInstance = axios.create({
  baseURL: API_URL,
  // Lets the sign-in answers set the /uploads file pass cookie when the API is
  // on another origin (a developer's machine); same-origin everywhere else.
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
});

// The app has two independent auth realms (platform super-admin vs hospital
// users), each with its own token storage, refresh endpoint, and login page.
type Realm = "hospital" | "admin";

const REALMS: Record<Realm, { access: string; refresh: string; refreshUrl: string; loginPath: string }> = {
  hospital: {
    access: "hospitalAccessToken",
    refresh: "hospitalRefreshToken",
    refreshUrl: "/hospital-auth/refresh",
    loginPath: "/hospital/login",
  },
  admin: {
    access: "accessToken",
    refresh: "refreshToken",
    refreshUrl: "/auth/refresh",
    loginPath: "/login",
  },
};

// Hospital-portal API prefixes use the hospital token; everything else uses the
// super-admin token. (Same rule the request interceptor has always used.)
//
// The trailing \b is required: without it, "/hospital" as a bare PREFIX match
// also matches the super-admin's own "/hospitals" (list/CRUD) endpoint - "l"
// and "s" are both word characters, so there's no boundary between them and
// the match slips through. That misclassified every /hospitals call as the
// hospital-PORTAL realm, which sent the wrong (nonexistent) token, 401'd, and
// bounced the super-admin to the hospital-staff login page instead of their
// own. \b forces a real path-segment boundary, so "/hospital/..." still
// matches (boundary before "/") but "/hospitals" no longer does.
//
// ADD NEW HOSPITAL-PORTAL PREFIXES HERE. The fallback is the super-admin realm,
// and it fails silently in the worst way: a hospital user has no super-admin
// token, so no Authorization header is sent at all and the call 401s with
// "Missing or malformed Authorization header" - which reads like a broken route
// or an expired session rather than a missing word in this regex. A new mount
// can pass every API check (those set the header themselves) and still be dead
// in the browser. "clinical" was exactly that.
export function realmForUrl(url?: string): Realm {
  if (url && /^\/(hospital|reception|doctor|nurse|lab|pharmacy|billing|ipd|clinical|vaccination|claims|role-home|ward-round|roster|ward-indents|mrd|store-room|store-requests|certificates)\b/.test(url)) {
    return "hospital";
  }
  return "admin";
}

// Interceptor to attach access token
axiosInstance.interceptors.request.use(
  (config) => {
    const realm = realmForUrl(config.url);
    const token = sessionStorage.getItem(REALMS[realm].access);
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    // For hospital-portal requests, tell the backend which branch this request
    // targets. The backend validates it against the user's allowed branches.
    // A request that names its own branch keeps it (asking about another
    // branch the user also works at).
    if (realm === "hospital" && config.headers && !config.headers["X-Branch-Id"]) {
      const activeBranchId = sessionStorage.getItem("activeBranchId");
      if (activeBranchId) {
        config.headers["X-Branch-Id"] = activeBranchId;
      }
    }
    // Every hospital save carries its own key, kept across retries: the server
    // runs the same key once (middleware/idempotency.ts), so a resend after a
    // dropped network - or a save queued offline - can never be made twice.
    const method = (config.method ?? "get").toLowerCase();
    if (realm === "hospital" && method !== "get" && config.headers && !config.headers["Idempotency-Key"]) {
      config.headers["Idempotency-Key"] = newRequestKey();
    }
    // No timeout used to mean a hung request spun for ever. A caller that sets
    // its own keeps it; 0 is axios's "none set".
    if (!config.timeout) config.timeout = timeoutFor(config.url, config.data, config.responseType);
    return config;
  },
  (error) => Promise.reject(error)
);

/**
 * How long a request may take. Most answer in well under a second: 45 s means
 * the server or the network is gone. File uploads, imports, exports and file
 * downloads move real data and get 10 minutes; reports, which add up a period,
 * get 2. A save that times out is treated like a network failure (no answer):
 * an offline-capable one is queued under the SAME Idempotency-Key, so if it did
 * get through, the resend is answered from the kept result, not run twice.
 */
export const REQUEST_TIMEOUT_MS = 45_000;
export function timeoutFor(url: string | undefined, data: unknown, responseType: string | undefined): number {
  const isForm = typeof FormData !== "undefined" && data instanceof FormData;
  if (isForm || responseType === "blob" || responseType === "arraybuffer" || /\/(import|export|setup-import|backup|download)\b/.test(url ?? "")) return 10 * 60_000;
  // "/reports/...", "/gst-report" and the finance analytics all add up a period.
  if (/[/-]reports?\b|\/analytics\b/.test(url ?? "")) return 2 * 60_000;
  return REQUEST_TIMEOUT_MS;
}

function newRequestKey(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`;
  }
}

function clearRealm(realm: Realm) {
  const keys =
    realm === "hospital"
      ? ["hospitalAccessToken", "hospitalRefreshToken", "hospitalUser", "hospitalInfo", "hospitalBranch", "hospitalSessionId"]
      : ["accessToken", "refreshToken", "user"];
  keys.forEach((k) => sessionStorage.removeItem(k));
}

function redirectToLogin(realm: Realm) {
  const path = REALMS[realm].loginPath;
  if (window.location.pathname !== path) {
    window.location.assign(path);
  }
}

// One in-flight refresh per realm - concurrent 401s share the same attempt.
const refreshing: Partial<Record<Realm, Promise<string | null>>> = {};

async function doRefresh(realm: Realm): Promise<string | null> {
  const r = REALMS[realm];
  const refreshToken = sessionStorage.getItem(r.refresh);
  if (!refreshToken) return null;
  try {
    // Use a bare axios call (not axiosInstance) so this request doesn't recurse
    // back through these interceptors.
    const resp = await axios.post(`${API_URL}${r.refreshUrl}`, { refreshToken }, { withCredentials: true });
    const tokens = resp.data?.data?.tokens;
    if (!tokens?.accessToken) return null;
    sessionStorage.setItem(r.access, tokens.accessToken);
    if (tokens.refreshToken) sessionStorage.setItem(r.refresh, tokens.refreshToken);
    return tokens.accessToken;
  } catch {
    return null;
  }
}

/**
 * A fresh hospital access token, through the same single refresh the 401 retry
 * uses (so a burst of callers still makes one request). Null when the session
 * can't be refreshed. For the live connection, which is refused on an expired
 * token and is not an axios call, so the interceptor never sees it.
 */
export function refreshHospitalToken(): Promise<string | null> {
  if (!refreshing.hospital) {
    refreshing.hospital = doRefresh("hospital").finally(() => {
      refreshing.hospital = undefined;
    });
  }
  return refreshing.hospital;
}

// Response interceptor: on 401, try a token refresh + retry once; if that fails,
// clear the session and redirect to the correct login (instead of leaving the
// page silently broken).
axiosInstance.interceptors.response.use(
  (response) => {
    // An answer: the network is there. Keep what a "works offline" page read,
    // and send anything that waited for the network.
    if (!getOfflineState().online) {
      setOfflineState({ online: true });
      void sendWaiting();
    }
    if ((response.config.method ?? "get").toLowerCase() === "get") void keepRead(response);
    return response;
  },
  async (error: AxiosError) => {
    const status = error.response?.status;
    // The join between a browser error report and the server log line for the
    // same request - recorded here because this is the one place every failed
    // call passes through.
    noteFailedRequestId(error.response?.headers?.["x-request-id"] as string | undefined);
    const original = error.config as (InternalAxiosRequestConfig & { _retry?: boolean; _offlineReplay?: boolean }) | undefined;
    const url = original?.url || "";

    // No network: a "works offline" page reads what it last loaded, and its
    // saves wait on this computer (offline/). A queued save being sent again
    // just fails - the queue tries later.
    if (original && !original._offlineReplay && isNetworkFailure(error)) {
      setOfflineState({ online: false });
      const fallback = (original.method ?? "get").toLowerCase() === "get" ? await savedRead(original) : await queueSave(original);
      if (fallback) return fallback;
    }

    // Don't intervene on a failed login/refresh itself (e.g. a 401 for wrong
    // credentials must surface to the login form, not trigger a redirect loop).
    const isAuthEndpoint = /(-?auth)\/(login|refresh)/.test(url);

    if (status !== 401 || !original || original._retry || isAuthEndpoint) {
      return Promise.reject(error);
    }

    const realm = realmForUrl(url);
    original._retry = true;

    if (!refreshing[realm]) {
      refreshing[realm] = doRefresh(realm).finally(() => {
        refreshing[realm] = undefined;
      });
    }
    const newToken = await refreshing[realm];

    if (!newToken) {
      clearRealm(realm);
      // Only bounce to a realm's login if the user is actually viewing a page in
      // that realm. A background call from the OTHER realm (e.g. the globally-
      // mounted command palette probing /hospital/module-access while you're on
      // the super-admin portal) must not hijack navigation.
      if (realmForUrl(window.location.pathname) === realm) {
        redirectToLogin(realm);
      }
      return Promise.reject(error);
    }

    original.headers = original.headers ?? {};
    (original.headers as Record<string, string>).Authorization = `Bearer ${newToken}`;
    return axiosInstance(original);
  }
);

// How the offline queue sends a save: as made, with its key, branch and the
// time it was queued, through this instance (so a token refresh still works).
setSender((s) => axiosInstance.request({
  method: s.method, url: s.url, data: s.data ?? undefined,
  headers: { "Idempotency-Key": s.id, "X-Offline-Queued-At": new Date(s.queuedAt).toISOString(), ...(s.branchId ? { "X-Branch-Id": s.branchId } : {}) },
  _offlineReplay: true,
} as AxiosRequestConfig & { _offlineReplay: boolean }));
