export type ServerAlert = { level: "critical" | "warning"; code: string; message: string };

/** One hospital server as /server-releases/servers returns it (serverReleases.service listAllServers). */
export type ServerRow = {
  hospitalServerId: string;
  name: string;
  keyHint: string;
  createdAt: string;
  isTest: boolean;
  holdUpdates: boolean;
  lastSeenAt: string | null;
  version: string | null;
  lastBackupAt: string | null;
  lastBackupOk: boolean | null;
  diskFreeBytes: number | null;
  diskTotalBytes: number | null;
  mirrorState: "healthy" | "degraded" | "rebuilding" | null;
  licenceValidUntil: string | null;
  certificateValidUntil: string | null;
  installMode: "NIGHT" | "NOW" | null;
  publishedAt: string | null;
  updateState: string | null;
  updateMessage: string | null;
  updateAt: string | null;
  /** The branch this server serves; null = the whole hospital. */
  branchId: string | null;
  /** Setup page "from Dolphin cloud": one download of the hospital's data allowed until then. */
  dataDownloadAllowedUntil: string | null;
  dataDownloadedAt: string | null;
  /** Offline server: the PC code its licence files are tied to, and the last file's end date. */
  offlineMachineCode: string | null;
  offlineLicenceUntil: string | null;
  /** Updater desk: the key's first characters (null = none), when it was made, the desk's last relay. */
  updaterKeyHint: string | null;
  updaterKeyAt: string | null;
  updaterSeenAt: string | null;
  /** False when the last report came through the updater desk (the server has no internet). */
  internet: boolean | null;
  hospital: { hospitalId: string; hospitalName: string; hospitalCode: string };
  targetRelease: { serverReleaseId: string; name: string } | null;
  alerts: ServerAlert[];
};

/** A server counts as online if it reported within this long (its heartbeat runs every 5 minutes). */
export const ONLINE_MS = 15 * 60_000;

export const UPDATE_LABEL: Record<string, { label: string; color: "default" | "info" | "success" | "warning" | "error" }> = {
  PUBLISHED: { label: "Published - waiting for the server", color: "info" },
  DOWNLOADING: { label: "Downloading", color: "info" },
  DOWNLOADED: { label: "Downloaded", color: "info" },
  READY: { label: "Prepared - waiting for its time", color: "info" },
  INSTALLING: { label: "Installing", color: "warning" },
  UPDATED: { label: "Updated", color: "success" },
  FAILED: { label: "Failed", color: "error" },
  ROLLED_BACK: { label: "Failed - went back to the old version", color: "error" },
};

/**
 * The update state worth showing: a "waiting" state with no release left to install
 * (its release row was deleted) means nothing is waiting, so it shows as nothing.
 */
const WAITING = new Set(["PUBLISHED", "DOWNLOADING", "DOWNLOADED", "READY"]);
export const shownUpdateState = (s: { updateState: string | null; targetRelease: unknown }) =>
  s.updateState && WAITING.has(s.updateState) && !s.targetRelease ? null : s.updateState;

/** UPDATE_LABEL colours as StatusPill tones (parts.tsx). */
export const UPDATE_TONE = { default: "none", info: "info", success: "ok", warning: "warn", error: "bad" } as const;

export function ago(iso: string, now: number): string {
  const m = Math.round((now - new Date(iso).getTime()) / 60_000);
  if (m < 2) return "just now";
  if (m < 120) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

/**
 * A release name (dolphin-20261230-1847-be4512c55-fe58c09cc[-win-x64]) as people read it:
 * when it was built, for which platform, and the two commits. Unknown shapes come back as-is.
 */
export function releaseInfo(name: string): { built: string | null; platform: "Windows" | "Linux"; commits: string | null } {
  const m = /^dolphin-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})-be([0-9a-f]+)(-dirty)?-fe([0-9a-f]+)(-dirty)?/.exec(name);
  const platform = name.endsWith("-win-x64") ? "Windows" : "Linux";
  if (!m) return { built: null, platform, commits: null };
  const [, y, mo, d, h, mi, beSha, beDirty, feSha, feDirty] = m;
  const be = beDirty ? `${beSha} + changes` : beSha;
  const fe = feDirty ? `${feSha} + changes` : feSha;
  const date = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi));
  return {
    built: date.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }),
    platform,
    commits: `backend ${be} · screens ${fe}`,
  };
}

export const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "-");
export const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "-");

/** Table header and body styles shared by the Hospital servers tabs (with parts.tsx). */
export const headSx = {
  "& th": { fontSize: 11, fontWeight: 700, letterSpacing: 0.4, textTransform: "uppercase", color: "text.secondary", bgcolor: "action.hover", borderBottom: "none", py: 1 },
  "& th:first-of-type": { borderTopLeftRadius: 8, borderBottomLeftRadius: 8 },
  "& th:last-of-type": { borderTopRightRadius: 8, borderBottomRightRadius: 8 },
} as const;
export const bodySx = { "& td": { py: 1.5, verticalAlign: "middle" }, "& tr:last-of-type td": { borderBottom: "none" } } as const;
