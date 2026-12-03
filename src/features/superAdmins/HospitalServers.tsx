import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Box, Typography, Chip, Button, Dialog, DialogTitle, DialogContent, DialogActions, Alert, TextField,
  Table, TableHead, TableRow, TableCell, TableBody,
} from "@mui/material";
import { AddRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { useToast } from "@/providers/ToastContext";
import { getApiErrorMessage } from "@/utils/apiError";

type Server = {
  hospitalServerId: string;
  name: string;
  keyHint: string;
  status: "ACTIVE" | "REVOKED";
  createdAt: string;
  lastSeenAt: string | null;
  version: string | null;
  lastBackupAt: string | null;
  lastBackupOk: boolean | null;
  diskFreeBytes: number | null;
  diskTotalBytes: number | null;
  mirrorState: "healthy" | "degraded" | "rebuilding" | null;
  licenceValidUntil: string | null;
  certificateValidUntil: string | null;
  isTest: boolean;
  holdUpdates: boolean;
  updateState: string | null;
  updateMessage: string | null;
  alerts: { level: "critical" | "warning"; code: string; message: string }[];
};

const ONLINE_MS = 15 * 60_000;
const ago = (iso: string, now: number) => {
  const m = Math.round((now - new Date(iso).getTime()) / 60_000);
  if (m < 2) return "just now";
  if (m < 120) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
};
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "-");

/**
 * The hospital's own servers as the cloud sees them (hospital server mode):
 * each signs in with a key made here, and reports every few minutes. A server
 * not heard from for 15 minutes is shown as such - usually its internet.
 */
export default function HospitalServers({ hospitalId }: { hospitalId: string }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("Main server");
  const [newKey, setNewKey] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<Server | null>(null);

  const q = useQuery({
    queryKey: ["hospital-servers", hospitalId],
    queryFn: async () => (await axiosInstance.get(`/hospitals/${hospitalId}/servers`)).data.data as Server[],
    refetchInterval: 60_000,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["hospital-servers", hospitalId] });

  const add = useMutation({
    mutationFn: async () => (await axiosInstance.post(`/hospitals/${hospitalId}/servers`, { name })).data.data as { key: string },
    onSuccess: (d) => {
      setAdding(false);
      setNewKey(d.key);
      refresh();
    },
    onError: (e: unknown) => toast.error(getApiErrorMessage(e, "Couldn't make a server key")),
  });
  const revoke = useMutation({
    mutationFn: async (id: string) => (await axiosInstance.delete(`/hospitals/${hospitalId}/servers/${id}`)).data.data,
    onSuccess: () => {
      toast.success("Key revoked - that server can no longer report or renew its licence");
      setRevoking(null);
      refresh();
    },
    onError: (e: unknown) => toast.error(getApiErrorMessage(e, "Couldn't revoke the key")),
  });

  const flags = useMutation({
    mutationFn: async (v: { id: string; isTest?: boolean; holdUpdates?: boolean }) =>
      (await axiosInstance.put(`/hospitals/${hospitalId}/servers/${v.id}`, { isTest: v.isTest, holdUpdates: v.holdUpdates })).data.data,
    onSuccess: () => refresh(),
    onError: (e: unknown) => toast.error(getApiErrorMessage(e, "Couldn't change the server")),
  });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(newKey ?? "");
      toast.success("Key copied");
    } catch {
      toast.error("Couldn't copy - select the key and copy it by hand");
    }
  };

  const now = q.dataUpdatedAt;
  const rows = q.data ?? [];

  return (
    <Box sx={{ mt: 2.5 }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, flexWrap: "wrap", mb: 1 }}>
        <Typography sx={{ fontWeight: 600, fontSize: 15 }}>Hospital servers</Typography>
        <Button size="small" startIcon={<AddRounded />} onClick={() => setAdding(true)} sx={{ textTransform: "none" }}>
          Add server key
        </Button>
      </Box>
      {rows.length === 0 ? (
        <Typography variant="body2" sx={{ color: "text.secondary" }}>
          No server keys yet. A hospital server needs one to report here and renew its licence by itself.
        </Typography>
      ) : (
        <Box sx={{ overflowX: "auto" }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Server</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Last backup</TableCell>
                <TableCell>Disk free</TableCell>
                <TableCell>Mirror</TableCell>
                <TableCell>Licence until</TableCell>
                <TableCell>Certificate until</TableCell>
                <TableCell>Version</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((s) => {
                const online = s.lastSeenAt && now - new Date(s.lastSeenAt).getTime() < ONLINE_MS;
                const freePct = s.diskFreeBytes != null && s.diskTotalBytes ? Math.round((100 * s.diskFreeBytes) / s.diskTotalBytes) : null;
                return (
                  <TableRow key={s.hospitalServerId}>
                    <TableCell>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>{s.name}</Typography>
                      <Typography variant="caption" sx={{ color: "text.secondary", fontFamily: "monospace" }}>{s.keyHint}...</Typography>
                      {s.status === "ACTIVE" && (
                        <Box sx={{ display: "flex", gap: 0.5, mt: 0.5, flexWrap: "wrap" }}>
                          <Chip size="small" clickable disabled={flags.isPending} variant={s.isTest ? "filled" : "outlined"}
                            label={s.isTest ? "Test server" : "Not a test server"} onClick={() => flags.mutate({ id: s.hospitalServerId, isTest: !s.isTest })} />
                          <Chip size="small" clickable disabled={flags.isPending} color={s.holdUpdates ? "warning" : "default"} variant={s.holdUpdates ? "filled" : "outlined"}
                            label={s.holdUpdates ? "Updates on hold" : "Gets updates"} onClick={() => flags.mutate({ id: s.hospitalServerId, holdUpdates: !s.holdUpdates })} />
                        </Box>
                      )}
                      {s.alerts?.map((a) => (
                        <Typography key={a.code} variant="caption" sx={{ display: "block", mt: 0.5, fontWeight: 600, color: a.level === "critical" ? "error.main" : "warning.main" }}>
                          {a.message}
                        </Typography>
                      ))}
                      {s.updateState && (
                        <Typography variant="caption" sx={{ display: "block", mt: 0.5, color: s.updateState === "FAILED" || s.updateState === "ROLLED_BACK" ? "error.main" : "text.secondary" }}>
                          Update: {s.updateMessage ?? s.updateState}
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell>
                      {s.status === "REVOKED" ? (
                        <Chip size="small" label="Revoked" />
                      ) : !s.lastSeenAt ? (
                        <Chip size="small" label="Never connected" variant="outlined" />
                      ) : (
                        <Chip size="small" color={online ? "success" : "warning"} variant="outlined" label={online ? `Online - ${ago(s.lastSeenAt, now)}` : `Not heard since ${ago(s.lastSeenAt, now)}`} />
                      )}
                    </TableCell>
                    <TableCell sx={{ whiteSpace: "nowrap", color: s.lastBackupOk === false ? "error.main" : undefined }}>
                      {s.lastBackupAt ? `${s.lastBackupOk === false ? "FAILED " : ""}${ago(s.lastBackupAt, now)}` : "-"}
                    </TableCell>
                    <TableCell sx={{ color: freePct != null && freePct < 10 ? "error.main" : undefined }}>{freePct != null ? `${freePct}%` : "-"}</TableCell>
                    <TableCell sx={{ color: s.mirrorState === "degraded" ? "error.main" : undefined }}>
                      {s.mirrorState === "healthy" ? "Both disks" : s.mirrorState === "degraded" ? "ONE DISK FAILED" : s.mirrorState === "rebuilding" ? "Rebuilding" : "-"}
                    </TableCell>
                    <TableCell sx={{ whiteSpace: "nowrap" }}>{day(s.licenceValidUntil)}</TableCell>
                    <TableCell sx={{ whiteSpace: "nowrap", color: s.certificateValidUntil && new Date(s.certificateValidUntil).getTime() - now < 14 * 86_400_000 ? "warning.main" : undefined }}>{day(s.certificateValidUntil)}</TableCell>
                    <TableCell sx={{ fontFamily: "monospace", fontSize: 12, maxWidth: 220, overflowWrap: "anywhere" }}>{s.version ?? "-"}</TableCell>
                    <TableCell align="right">
                      {s.status === "ACTIVE" && (
                        <Button size="small" color="error" onClick={() => setRevoking(s)} sx={{ textTransform: "none" }}>Revoke</Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Box>
      )}

      {adding && (
        <Dialog open onClose={() => setAdding(false)} maxWidth="xs" fullWidth>
          <DialogTitle sx={{ fontWeight: 700 }}>Add server key</DialogTitle>
          <DialogContent sx={{ pt: "8px !important" }}>
            <TextField id="server-name" label="Server name" value={name} onChange={(e) => setName(e.target.value)} fullWidth size="small" inputProps={{ maxLength: 60 }} />
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setAdding(false)} sx={{ textTransform: "none" }}>Cancel</Button>
            <Button variant="contained" disabled={add.isPending || !name.trim()} onClick={() => add.mutate()} sx={{ textTransform: "none", fontWeight: 600 }}>Make key</Button>
          </DialogActions>
        </Dialog>
      )}

      {newKey && (
        <Dialog open onClose={() => setNewKey(null)} maxWidth="sm" fullWidth>
          <DialogTitle sx={{ fontWeight: 700 }}>Server key</DialogTitle>
          <DialogContent sx={{ display: "grid", gap: 1.5 }}>
            <Alert severity="warning" sx={{ borderRadius: 2 }}>
              Shown once only. Put it in the hospital server's installer (--link-key). If it is lost, make a new key and revoke this one.
            </Alert>
            <TextField id="server-key" value={newKey} fullWidth size="small"
              slotProps={{ input: { readOnly: true, sx: { fontFamily: "monospace", fontSize: 13 } } }} />
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setNewKey(null)} sx={{ textTransform: "none" }}>Done</Button>
            <Button variant="contained" onClick={copy} sx={{ textTransform: "none", fontWeight: 600 }}>Copy</Button>
          </DialogActions>
        </Dialog>
      )}

      {revoking && (
        <Dialog open onClose={() => setRevoking(null)} maxWidth="xs" fullWidth>
          <DialogTitle sx={{ fontWeight: 700 }}>Revoke {revoking.name}'s key?</DialogTitle>
          <DialogContent>
            <Typography variant="body2">
              The server keeps working inside the hospital, but can no longer report here or renew its licence. Its current licence runs out on {day(revoking.licenceValidUntil)}.
            </Typography>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setRevoking(null)} sx={{ textTransform: "none" }}>Cancel</Button>
            <Button variant="contained" color="error" disabled={revoke.isPending} onClick={() => revoke.mutate(revoking.hospitalServerId)} sx={{ textTransform: "none", fontWeight: 600 }}>Revoke</Button>
          </DialogActions>
        </Dialog>
      )}
    </Box>
  );
}
