import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Box, Paper, Typography, Button, Chip, Dialog, DialogTitle, DialogContent, DialogActions, Alert,
  Table, TableHead, TableRow, TableCell, TableBody, RadioGroup, FormControlLabel, Radio, FormLabel,
} from "@mui/material";
import { PublishRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { useToast } from "@/providers/ToastContext";
import { getApiErrorMessage } from "@/utils/apiError";

type Release = { serverReleaseId: string; name: string; sizeBytes: number; notes: string | null; testOnly: boolean; createdAt: string };
type ServerRow = {
  hospitalServerId: string;
  name: string;
  isTest: boolean;
  holdUpdates: boolean;
  lastSeenAt: string | null;
  version: string | null;
  installMode: "NIGHT" | "NOW" | null;
  updateState: string | null;
  updateMessage: string | null;
  updateAt: string | null;
  hospital: { hospitalName: string; hospitalCode: string };
  targetRelease: { name: string } | null;
};

const STATE_LABEL: Record<string, { label: string; color: "default" | "info" | "success" | "warning" | "error" }> = {
  PUBLISHED: { label: "Published - waiting for the server", color: "info" },
  DOWNLOADING: { label: "Downloading", color: "info" },
  DOWNLOADED: { label: "Downloaded", color: "info" },
  READY: { label: "Prepared - waiting for its time", color: "info" },
  INSTALLING: { label: "Installing", color: "warning" },
  UPDATED: { label: "Updated", color: "success" },
  FAILED: { label: "Failed", color: "error" },
  ROLLED_BACK: { label: "Failed - went back to the old version", color: "error" },
};
const mb = (b: number) => `${(b / 1024 ** 2).toFixed(1)} MB`;
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "-");

/**
 * Releases for hospital servers (hospital server mode, Phase 4). Linux ones are
 * built on the cloud box by dolphin-deploy; Windows ones on the office PC by
 * publish-windows-release.ps1, then stored and signed by the cloud (no upload
 * here). This page lists them and can publish one again - to test servers
 * first, then to every server not on hold; each server gets only releases for
 * its own platform. Each server downloads it, checks it, prepares it by day
 * and installs at 03:00 (or now), going back by itself if it fails.
 */
const isWindows = (name: string) => name.endsWith("-win-x64");
export default function ReleasesTab() {
  const toast = useToast();
  const qc = useQueryClient();
  const [publishing, setPublishing] = useState<Release | null>(null);
  const [scope, setScope] = useState<"TEST" | "ALL">("TEST");
  const [mode, setMode] = useState<"NIGHT" | "NOW">("NIGHT");

  const releases = useQuery({ queryKey: ["server-releases"], queryFn: async () => (await axiosInstance.get("/server-releases")).data.data as Release[] });
  const servers = useQuery({
    queryKey: ["server-releases", "servers"],
    queryFn: async () => (await axiosInstance.get("/server-releases/servers")).data.data as ServerRow[],
    refetchInterval: 30_000,
  });

  const publish = useMutation({
    mutationFn: async () => (await axiosInstance.post(`/server-releases/${publishing!.serverReleaseId}/publish`, { scope, installMode: mode })).data.data as { servers: number; otherPlatform?: number },
    onSuccess: (d) => {
      const other = d.otherPlatform ? ` (${d.otherPlatform} on the other platform left as they are)` : "";
      toast.success(`Published to ${d.servers} server${d.servers === 1 ? "" : "s"}${other}`);
      setPublishing(null);
      qc.invalidateQueries({ queryKey: ["server-releases", "servers"] });
    },
    onError: (e: unknown) => toast.error(getApiErrorMessage(e, "Couldn't publish")),
  });

  const rows = servers.data ?? [];
  const testCount = rows.filter((s) => s.isTest).length;
  const allCount = rows.filter((s) => !s.holdUpdates).length;

  return (
    <Box sx={{ display: "grid", gap: 2.5 }}>
      <Typography variant="body2" sx={{ color: "text.secondary", maxWidth: 780 }}>
        Nothing reaches a hospital until you publish. Each server checks the release is ours, prepares it during the day,
        installs it at 03:00 (or now), and goes back to its old version by itself if anything fails.
      </Typography>


      <Alert severity="info" sx={{ borderRadius: 3 }}>
        After <b>dolphin-deploy</b> updates the cloud, send the same version to Windows hospital servers from the office PC:
        <b> publish-windows-release.ps1 -Scope test</b>, then <b>-Scope all</b>. It builds the Windows release there and the
        cloud signs it. Each server only gets releases for its own platform (Windows or Linux).
      </Alert>

      <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3, border: "1px solid", borderColor: "divider" }}>
        <Typography sx={{ fontWeight: 600, mb: 1 }}>Releases</Typography>
        {!releases.data?.length ? (
          <Typography variant="body2" sx={{ color: "text.secondary" }}>None yet. The first one appears after a deploy that sends to hospital servers.</Typography>
        ) : (
          <Box sx={{ overflowX: "auto" }}>
            <Table size="small">
              <TableHead>
                <TableRow><TableCell>Release</TableCell><TableCell>Size</TableCell><TableCell>Made</TableCell><TableCell>Notes</TableCell><TableCell /></TableRow>
              </TableHead>
              <TableBody>
                {releases.data.map((r) => (
                  <TableRow key={r.serverReleaseId}>
                    <TableCell sx={{ fontFamily: "monospace", fontSize: 12, overflowWrap: "anywhere" }}>
                      {r.name} <Chip size="small" variant="outlined" label={isWindows(r.name) ? "Windows" : "Linux"} sx={{ ml: 1 }} />
                      {r.testOnly && <Chip size="small" label="Test servers only" sx={{ ml: 1 }} />}
                    </TableCell>
                    <TableCell sx={{ whiteSpace: "nowrap" }}>{mb(r.sizeBytes)}</TableCell>
                    <TableCell sx={{ whiteSpace: "nowrap" }}>{when(r.createdAt)}</TableCell>
                    <TableCell>{r.notes ?? "-"}</TableCell>
                    <TableCell align="right">
                      <Button size="small" startIcon={<PublishRounded />} onClick={() => { setPublishing(r); setScope("TEST"); setMode("NIGHT"); }} sx={{ textTransform: "none" }}>
                        Publish
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Box>
        )}
      </Paper>

      <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3, border: "1px solid", borderColor: "divider" }}>
        <Typography sx={{ fontWeight: 600, mb: 1 }}>Where each server's update stands</Typography>
        {!rows.length ? (
          <Typography variant="body2" sx={{ color: "text.secondary" }}>No hospital server is connected yet (see the "Add a server" tab).</Typography>
        ) : (
          <Box sx={{ overflowX: "auto" }}>
            <Table size="small">
              <TableHead>
                <TableRow><TableCell>Hospital</TableCell><TableCell>Server</TableCell><TableCell>Running</TableCell><TableCell>Update</TableCell><TableCell>Last word</TableCell></TableRow>
              </TableHead>
              <TableBody>
                {rows.map((s) => {
                  const st = s.updateState ? STATE_LABEL[s.updateState] : null;
                  return (
                    <TableRow key={s.hospitalServerId}>
                      <TableCell>{s.hospital.hospitalName} <Typography component="span" variant="caption" sx={{ color: "text.secondary" }}>{s.hospital.hospitalCode}</Typography></TableCell>
                      <TableCell>
                        {s.name}
                        {s.isTest && <Chip size="small" label="Test" sx={{ ml: 1 }} />}
                        {s.holdUpdates && <Chip size="small" label="On hold" color="warning" variant="outlined" sx={{ ml: 1 }} />}
                      </TableCell>
                      <TableCell sx={{ fontFamily: "monospace", fontSize: 12, overflowWrap: "anywhere", maxWidth: 260 }}>{s.version ?? "-"}</TableCell>
                      <TableCell>
                        {st ? <Chip size="small" color={st.color} variant="outlined" label={st.label} /> : "-"}
                        {s.targetRelease && s.updateState !== "UPDATED" && (
                          <Typography variant="caption" sx={{ display: "block", color: "text.secondary", mt: 0.5 }}>
                            {s.targetRelease.name} - {s.installMode === "NOW" ? "now" : "at 03:00"}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell sx={{ color: s.updateState === "FAILED" || s.updateState === "ROLLED_BACK" ? "error.main" : undefined }}>
                        {s.updateMessage ?? "-"}
                        {s.updateAt && <Typography variant="caption" sx={{ display: "block", color: "text.secondary" }}>{when(s.updateAt)}</Typography>}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Box>
        )}
      </Paper>

      {publishing && (
        <Dialog open onClose={() => setPublishing(null)} maxWidth="sm" fullWidth>
          <DialogTitle sx={{ fontWeight: 700 }}>Publish {publishing.name}</DialogTitle>
          <DialogContent sx={{ display: "grid", gap: 2 }}>
            <Box>
              <FormLabel sx={{ fontWeight: 600, color: "text.primary" }}>Who gets it</FormLabel>
              <RadioGroup value={scope} onChange={(e) => setScope(e.target.value as "TEST" | "ALL")}>
                <FormControlLabel value="TEST" control={<Radio />} label={`Test servers only (${testCount})`} />
                <FormControlLabel value="ALL" disabled={publishing.testOnly} control={<Radio />} label={`All hospital servers not on hold (${allCount})`} />
              </RadioGroup>
              {publishing.testOnly && <Alert severity="info" sx={{ borderRadius: 2 }}>Built from uncommitted code: test servers only.</Alert>}
            </Box>
            <Box>
              <FormLabel sx={{ fontWeight: 600, color: "text.primary" }}>When</FormLabel>
              <RadioGroup value={mode} onChange={(e) => setMode(e.target.value as "NIGHT" | "NOW")}>
                <FormControlLabel value="NIGHT" control={<Radio />} label="Tonight at 03:00 (recommended)" />
                <FormControlLabel value="NOW" control={<Radio />} label="Now - Dolphin pauses about a minute at each hospital" />
              </RadioGroup>
            </Box>
            {scope === "ALL" && mode === "NOW" && (
              <Alert severity="warning" sx={{ borderRadius: 2 }}>Every hospital pauses for about a minute during working hours. Use for urgent fixes only.</Alert>
            )}
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setPublishing(null)} sx={{ textTransform: "none" }}>Cancel</Button>
            <Button variant="contained" disabled={publish.isPending} onClick={() => publish.mutate()} sx={{ textTransform: "none", fontWeight: 600 }}>Publish</Button>
          </DialogActions>
        </Dialog>
      )}
    </Box>
  );
}
