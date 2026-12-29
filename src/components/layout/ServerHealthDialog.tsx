import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogTitle, DialogContent, DialogActions, Button, Box, Typography, Alert, CircularProgress } from "@mui/material";
import { axiosInstance } from "@/api/axios";
import { getApiErrorMessage } from "@/utils/apiError";

type Health = {
  release: { name?: string; built?: string } | null;
  internet: boolean;
  licence: { ok: boolean; validUntil?: string | null; daysLeft?: number; reason?: string };
  backup: {
    last?: { at: string; ok: boolean; reason?: string; bytes?: number; message?: string };
    usb?: { at: string; ok: boolean; message?: string };
  } | null;
  disk: { totalBytes: number; freeBytes: number } | null;
  certificate: { notAfter: string; daysLeft: number; selfSigned: boolean } | null;
  mirror: { state: "healthy" | "degraded" | "rebuilding"; disks: string } | null;
  databaseBytes: number | null;
  serverUpSeconds: number;
  updaterDesk?: { available: boolean; lastSeenAt: string | null; ip: string | null };
  /** Servers taking time from an updater desk only (engine no-internet.ps1). */
  clock?: { state?: string; movedLast24hSeconds?: number; heldSince?: string | null } | null;
};

const gb = (b: number) => `${(b / 1024 ** 3).toFixed(1)} GB`;
const mb = (b: number) => `${(b / 1024 ** 2).toFixed(1)} MB`;
const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "-");
const ago = (iso: string, now: number) => {
  const h = (now - new Date(iso).getTime()) / 3_600_000;
  return h < 1 ? "less than an hour ago" : h < 48 ? `${Math.floor(h)} hours ago` : `${Math.floor(h / 24)} days ago`;
};
const days = (s: number) => (s < 86_400 ? `${Math.floor(s / 3600)} hours` : `${Math.floor(s / 86_400)} days`);

function Row({ label, value, tone }: { label: string; value: string; tone?: "ok" | "warn" | "bad" }) {
  const color = tone === "bad" ? "error.main" : tone === "warn" ? "warning.main" : tone === "ok" ? "success.main" : "text.primary";
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0, 150px) minmax(0, 1fr)", gap: 2, py: 1, borderBottom: 1, borderColor: "divider" }}>
      <Typography variant="body2" sx={{ color: "text.secondary" }}>{label}</Typography>
      <Typography variant="body2" sx={{ color, fontWeight: tone ? 600 : 400 }}>{value}</Typography>
    </Box>
  );
}

/**
 * The hospital admin's view of their own server, opened from the "Hospital
 * server" chip (server mode only). Each line says plainly whether it needs a
 * person to act.
 */
export default function ServerHealthDialog({ onClose }: { onClose: () => void }) {
  const q = useQuery({
    queryKey: ["server-health"],
    queryFn: async () => (await axiosInstance.get("/hospital/server-health")).data.data as Health,
    refetchInterval: 60_000,
  });
  const h = q.data;
  const [kitBusy, setKitBusy] = useState(false);
  const [kitError, setKitError] = useState<string | null>(null);
  // The updater desk's setup file holds the server's inbox code: fetched only on click, never kept.
  const downloadKit = async () => {
    setKitBusy(true);
    setKitError(null);
    try {
      const r = await axiosInstance.get("/hospital/server-health/updater-desk-kit", { responseType: "blob" });
      const url = URL.createObjectURL(r.data as Blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "Dolphin-Updater-Desk-Setup.cmd";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      setKitError(getApiErrorMessage(e, "Couldn't get the updater desk setup"));
    } finally {
      setKitBusy(false);
    }
  };
  const status = (q.error as { response?: { status?: number } } | null)?.response?.status;

  let body;
  if (q.isLoading) body = <Box sx={{ py: 4, textAlign: "center" }}><CircularProgress size={28} /></Box>;
  else if (status === 403) body = <Alert severity="info">Only the hospital admin can see the server's details.</Alert>;
  else if (q.isError || !h) body = <Alert severity="error">{getApiErrorMessage(q.error, "Couldn't read the server's details")}</Alert>;
  else {
    const last = h.backup?.last;
    const now = q.dataUpdatedAt;
    const backupAge = last ? (now - new Date(last.at).getTime()) / 3_600_000 : null;
    const usedPct = h.disk ? Math.round(100 * (1 - h.disk.freeBytes / h.disk.totalBytes)) : null;
    body = (
      <Box>
        <Row label="Internet" value={h.internet ? "Connected" : "Off - everything inside the hospital still works"} tone={h.internet ? "ok" : "warn"} />
        <Row
          label="Licence"
          value={h.licence.ok ? `Valid until ${when(h.licence.validUntil)} (${h.licence.daysLeft} days)` : "Not valid - contact Dolphin support"}
          tone={!h.licence.ok ? "bad" : (h.licence.daysLeft ?? 99) <= 7 ? "warn" : "ok"}
        />
        <Row
          label="Last backup"
          value={!last ? "None yet" : last.ok ? `${ago(last.at, now)} (${when(last.at)}${last.bytes ? `, ${mb(last.bytes)}` : ""})` : `FAILED ${ago(last.at, now)}: ${last.message ?? "see the server log"}`}
          tone={!last || !last.ok || (backupAge ?? 0) > 36 ? "bad" : "ok"}
        />
        <Row
          label="USB copy"
          value={!h.backup?.usb ? "None yet - plug in the DOLPHIN-USB drive" : h.backup.usb.ok ? `${ago(h.backup.usb.at, now)} (${when(h.backup.usb.at)})` : `FAILED: ${h.backup.usb.message ?? ""}`}
          tone={!h.backup?.usb ? "warn" : h.backup.usb.ok ? "ok" : "bad"}
        />
        {h.clock?.state && (
          <Row
            label="Clock"
            value={h.clock.state === "HELD"
              ? `Held since ${when(h.clock.heldSince)}: it moved ${Math.round(Math.abs(h.clock.movedLast24hSeconds ?? 0) / 60)} minutes in a day. Check the updater desk PC's clock`
              : "Taking time from the updater desk"}
            tone={h.clock.state === "HELD" ? "warn" : "ok"}
          />
        )}
        <Row
          label="Disk mirror"
          value={!h.mirror ? "Not used on this server" : h.mirror.state === "healthy" ? "Both disks working" : h.mirror.state === "rebuilding" ? "Copying onto the new disk" : "ONE DISK HAS FAILED - replace it soon"}
          tone={!h.mirror ? undefined : h.mirror.state === "healthy" ? "ok" : h.mirror.state === "rebuilding" ? "warn" : "bad"}
        />
        <Row
          label="Disk space"
          value={h.disk ? `${gb(h.disk.freeBytes)} free of ${gb(h.disk.totalBytes)} (${usedPct}% used)` : "-"}
          tone={usedPct == null ? undefined : usedPct >= 90 ? "bad" : usedPct >= 75 ? "warn" : "ok"}
        />
        <Row
          label="Certificate"
          value={!h.certificate ? "-" : h.certificate.selfSigned ? "Test certificate (browsers warn)" : `Valid until ${when(h.certificate.notAfter)} (${h.certificate.daysLeft} days) - renews by itself`}
          tone={!h.certificate ? undefined : h.certificate.selfSigned || h.certificate.daysLeft < 14 ? "warn" : "ok"}
        />
        <Row label="Database size" value={h.databaseBytes != null ? mb(h.databaseBytes) : "-"} />
        <Row label="Server running for" value={days(h.serverUpSeconds)} />
        <Row label="Dolphin version" value={h.release?.name ?? "-"} />
        {h.updaterDesk?.available && (
          <>
            <Row
              label="Updater desk"
              value={h.updaterDesk.lastSeenAt ? `Last came by ${ago(h.updaterDesk.lastSeenAt, now)}${h.updaterDesk.ip ? ` (${h.updaterDesk.ip})` : ""}` : "Not set up yet - updates and licence renewals wait for it"}
              tone={!h.updaterDesk.lastSeenAt || (now - new Date(h.updaterDesk.lastSeenAt).getTime()) / 3_600_000 > 48 ? "warn" : "ok"}
            />
            <Box sx={{ mt: 2 }}>
              <Typography variant="body2" sx={{ color: "text.secondary", mb: 1 }}>
                The updater desk is one PC here that has internet. It brings Dolphin's updates and licence to this server.
                Run the setup on that PC as administrator; it asks for the updater key from Dolphin support. Delete the file after use.
              </Typography>
              <Button variant="outlined" size="small" onClick={downloadKit} disabled={kitBusy} sx={{ textTransform: "none" }}>
                {kitBusy ? "Getting it..." : "Download updater desk setup"}
              </Button>
              {kitError && <Alert severity="error" sx={{ mt: 1 }}>{kitError}</Alert>}
            </Box>
          </>
        )}
      </Box>
    );
  }

  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ fontWeight: 700 }}>Hospital server</DialogTitle>
      <DialogContent>{body}</DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} sx={{ textTransform: "none" }}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}
