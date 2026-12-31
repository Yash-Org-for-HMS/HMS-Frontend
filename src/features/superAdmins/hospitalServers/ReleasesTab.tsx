import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Box, Typography, Button, Dialog, DialogTitle, DialogContent, DialogActions, Alert, Tooltip,
  Table, TableHead, TableRow, TableCell, TableBody, RadioGroup, FormControlLabel, Radio, FormLabel,
} from "@mui/material";
import { PublishRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { useToast } from "@/providers/ToastContext";
import { getApiErrorMessage } from "@/utils/apiError";
import ErrorState from "@/components/ErrorState";
import { releaseInfo, shownUpdateState, headSx, bodySx, UPDATE_TONE } from "./types";
import { IntroStrip, SectionCard, StatusPill, TwoLine } from "./parts";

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
  targetRelease: { serverReleaseId: string; name: string } | null;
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
      <IntroStrip>
        Nothing reaches a hospital until you publish. Each server checks the release is ours, prepares it during the day,
        installs it at 03:00 (or now), and goes back to its old version by itself if anything fails. Windows releases
        come from the office PC (its hourly Auto Setup, or <b>publish-windows-release.ps1</b>); each server only gets
        releases for its own platform.
      </IntroStrip>

      <SectionCard title="Releases" sub="Newest first. Publish sends one to test servers first, then to all.">
        {releases.isError ? (
          <ErrorState title="Couldn't load the releases" message={getApiErrorMessage(releases.error, "The list did not load. Check you are still signed in, then try again.")} onRetry={() => releases.refetch()} />
        ) : !releases.data?.length ? (
          <Typography variant="body2" sx={{ color: "text.secondary" }}>None yet. The first one appears after a deploy that sends to hospital servers.</Typography>
        ) : (
          <Box sx={{ overflowX: "auto" }}>
            <Table size="small">
              <TableHead sx={headSx}>
                <TableRow><TableCell>Release</TableCell><TableCell>Platform</TableCell><TableCell>On servers</TableCell><TableCell>Size</TableCell><TableCell>Stored</TableCell><TableCell>Notes</TableCell><TableCell /></TableRow>
              </TableHead>
              <TableBody sx={bodySx}>
                {releases.data.map((r, i) => {
                  const info = releaseInfo(r.name);
                  // From the server list: who runs it now, and who has it published but not installed yet.
                  const runningOn = rows.filter((s) => s.version === r.name);
                  const sentTo = rows.filter((s) => s.targetRelease?.serverReleaseId === r.serverReleaseId && s.version !== r.name);
                  const names = (list: ServerRow[]) => list.map((s) => `${s.hospital.hospitalCode} · ${s.name}`).join(", ");
                  return (
                    <TableRow key={r.serverReleaseId} hover>
                      <TableCell sx={{ minWidth: 260 }}>
                        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                          <Typography variant="body2" sx={{ fontWeight: 600 }}>{info.built ? `Build ${info.built}` : r.name}</Typography>
                          {i === 0 && <StatusPill tone="ok" label="Latest" />}
                          {r.testOnly && <StatusPill tone="warn" label="Test servers only" />}
                        </Box>
                        <Tooltip title={r.name}>
                          <Typography variant="caption" sx={{ display: "block", color: "text.secondary", fontFamily: "monospace" }}>{info.commits ?? r.name}</Typography>
                        </Tooltip>
                      </TableCell>
                      <TableCell><StatusPill tone="none" label={info.platform} /></TableCell>
                      <TableCell>
                        <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 0.5 }}>
                          {runningOn.length > 0 && <StatusPill tone="ok" label={`Running on ${runningOn.length}`} title={names(runningOn)} />}
                          {sentTo.length > 0 && <StatusPill tone="info" label={`Sent to ${sentTo.length}, not installed yet`} title={names(sentTo)} />}
                          {!runningOn.length && !sentTo.length && <StatusPill tone="none" label="Not sent" />}
                        </Box>
                      </TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>{mb(r.sizeBytes)}</TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>{when(r.createdAt)}</TableCell>
                      <TableCell sx={{ color: "text.secondary" }}>{r.notes ?? "-"}</TableCell>
                      <TableCell align="right">
                        <Button size="small" startIcon={<PublishRounded />} onClick={() => { setPublishing(r); setScope("TEST"); setMode("NIGHT"); }} sx={{ textTransform: "none", fontWeight: 600, borderRadius: 2 }}>
                          Publish
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Box>
        )}
      </SectionCard>

      <SectionCard title="Where each server's update stands">
        {servers.isError ? (
          <ErrorState title="Couldn't load the servers" message={getApiErrorMessage(servers.error, "The list did not load. Check you are still signed in, then try again.")} onRetry={() => servers.refetch()} />
        ) : !rows.length ? (
          <Typography variant="body2" sx={{ color: "text.secondary" }}>No hospital server is connected yet (see the "Add a server" tab).</Typography>
        ) : (
          <Box sx={{ overflowX: "auto" }}>
            <Table size="small">
              <TableHead sx={headSx}>
                <TableRow><TableCell>Hospital and server</TableCell><TableCell>Running</TableCell><TableCell>Update</TableCell><TableCell>Last word</TableCell></TableRow>
              </TableHead>
              <TableBody sx={bodySx}>
                {rows.map((s) => {
                  const shown = shownUpdateState(s);
                  const st = shown ? STATE_LABEL[shown] : null;
                  const running = s.version ? releaseInfo(s.version) : null;
                  const target = s.targetRelease ? releaseInfo(s.targetRelease.name) : null;
                  return (
                    <TableRow key={s.hospitalServerId} hover>
                      <TableCell sx={{ minWidth: 200 }}>
                        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                          <TwoLine main={s.hospital.hospitalName} sub={`${s.hospital.hospitalCode} · ${s.name}`} />
                          {s.isTest && <StatusPill tone="info" label="Test" />}
                          {s.holdUpdates && <StatusPill tone="warn" label="On hold" />}
                        </Box>
                      </TableCell>
                      <TableCell>
                        {s.version ? (
                          <Tooltip title={s.version}><Typography variant="body2">{running?.built ? `Build ${running.built}` : s.version.slice(0, 28)}</Typography></Tooltip>
                        ) : "-"}
                      </TableCell>
                      <TableCell>
                        {st ? <StatusPill tone={UPDATE_TONE[st.color]} label={st.label} /> : <StatusPill tone="none" label="Nothing waiting" />}
                        {s.targetRelease && s.updateState !== "UPDATED" && (
                          <Typography variant="caption" sx={{ display: "block", color: "text.secondary", mt: 0.5 }}>
                            {target?.built ? `Build ${target.built}` : s.targetRelease.name} · {s.installMode === "NOW" ? "now" : "at 03:00"}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell sx={{ color: s.updateState === "FAILED" || s.updateState === "ROLLED_BACK" ? "error.main" : undefined }}>
                        <Typography variant="body2">{s.updateMessage ?? "-"}</Typography>
                        {s.updateAt && <Typography variant="caption" sx={{ display: "block", color: "text.secondary" }}>{when(s.updateAt)}</Typography>}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Box>
        )}
      </SectionCard>

      {publishing && (
        <Dialog open onClose={() => setPublishing(null)} maxWidth="sm" fullWidth>
          <DialogTitle sx={{ fontWeight: 700 }}>
            Publish {releaseInfo(publishing.name).platform} build {releaseInfo(publishing.name).built ?? ""}
            <Typography variant="caption" sx={{ display: "block", color: "text.secondary", fontFamily: "monospace", fontWeight: 400 }}>{publishing.name}</Typography>
          </DialogTitle>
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
