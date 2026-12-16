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

export function ago(iso: string, now: number): string {
  const m = Math.round((now - new Date(iso).getTime()) / 60_000);
  if (m < 2) return "just now";
  if (m < 120) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

export const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "-");
export const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "-");
