import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Box, Grid, Typography, IconButton, Menu, MenuItem, ListItemText, Dialog, DialogTitle, DialogContent,
  DialogActions, Button, TextField, Table, TableHead, TableRow, TableCell, TableBody, Tooltip,
  RadioGroup, FormControlLabel, Radio,
} from "@mui/material";
import {
  DnsRounded, WifiRounded, ReportProblemRounded, ErrorRounded, SystemUpdateAltRounded, MoreVertRounded,
  ScienceRounded, PauseCircleRounded, SyncAltRounded, WifiOffRounded, CloudDownloadRounded, TaskAltRounded,
} from "@mui/icons-material";
import StatCard from "@/components/StatCard";
import { SEMANTIC, BRAND } from "@/styles/accents";
import { axiosInstance } from "@/api/axios";
import { useToast } from "@/providers/ToastContext";
import { getApiErrorMessage } from "@/utils/apiError";
import ErrorState from "@/components/ErrorState";
import ServerAlertsCard from "../ServerAlertsCard";
import { ago, day, when, releaseInfo, shownUpdateState, headSx, bodySx, ONLINE_MS, UPDATE_LABEL, UPDATE_TONE, type ServerRow } from "./types";
import { SectionCard, StatusPill, DotValue, FlagIcon, TwoLine, type Tone } from "./parts";

/** One download of the hospital's data is allowed and not used yet. */
const downloadOpen = (s: ServerRow, now: number) =>
  !!s.dataDownloadAllowedUntil && !s.dataDownloadedAt && new Date(s.dataDownloadAllowedUntil).getTime() > now;

export default function OverviewTab() {
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const [menu, setMenu] = useState<{ el: HTMLElement; s: ServerRow } | null>(null);
  const [revoking, setRevoking] = useState<ServerRow | null>(null);
  const [resetting, setResetting] = useState<ServerRow | null>(null);
  const [allowing, setAllowing] = useState<ServerRow | null>(null);
  const [licence, setLicence] = useState<{ hospital: string; licence: string; validUntil: string } | null>(null);
  const [offline, setOffline] = useState<ServerRow | null>(null);
  const [pcCode, setPcCode] = useState("");
  const [offlineDays, setOfflineDays] = useState<30 | 365>(365);
  const [updater, setUpdater] = useState<ServerRow | null>(null);
  const [updaterKey, setUpdaterKey] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ["server-releases", "servers"],
    queryFn: async () => (await axiosInstance.get("/server-releases/servers")).data.data as ServerRow[],
    refetchInterval: 30_000,
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["server-releases"] });
    qc.invalidateQueries({ queryKey: ["hospital-servers"] });
  };

  const flags = useMutation({
    mutationFn: async (v: { s: ServerRow; isTest?: boolean; holdUpdates?: boolean }) =>
      (await axiosInstance.put(`/hospitals/${v.s.hospital.hospitalId}/servers/${v.s.hospitalServerId}`, { isTest: v.isTest, holdUpdates: v.holdUpdates })).data.data,
    onSuccess: () => refresh(),
    onError: (e: unknown) => toast.error(getApiErrorMessage(e, "Couldn't change the server")),
  });
  const revoke = useMutation({
    mutationFn: async (s: ServerRow) => (await axiosInstance.delete(`/hospitals/${s.hospital.hospitalId}/servers/${s.hospitalServerId}`)).data.data,
    onSuccess: () => {
      toast.success("Key revoked - that server can no longer report or renew its licence");
      setRevoking(null);
      refresh();
    },
    onError: (e: unknown) => toast.error(getApiErrorMessage(e, "Couldn't revoke the key")),
  });
  const resetMachine = useMutation({
    mutationFn: async (s: ServerRow) =>
      (await axiosInstance.put(`/hospitals/${s.hospital.hospitalId}/servers/${s.hospitalServerId}`, { resetMachine: true })).data.data,
    onSuccess: () => {
      toast.success("Machine reset - the next licence goes to whichever machine asks with this key");
      setResetting(null);
      refresh();
    },
    onError: (e: unknown) => toast.error(getApiErrorMessage(e, "Couldn't reset the machine")),
  });
  const dataDownload = useMutation({
    mutationFn: async (v: { s: ServerRow; allow: boolean }) =>
      (await axiosInstance.put(`/hospitals/${v.s.hospital.hospitalId}/servers/${v.s.hospitalServerId}`, { allowDataDownload: v.allow })).data.data,
    onSuccess: (_d, v) => {
      toast.success(v.allow ? "Allowed - that server can download the hospital's data once, within 24 hours" : "Data download cancelled");
      setAllowing(null);
      refresh();
    },
    onError: (e: unknown) => toast.error(getApiErrorMessage(e, "Couldn't change the data download")),
  });
  const issue = useMutation({
    mutationFn: async (s: ServerRow) => ({ hospital: s.hospital.hospitalName, ...((await axiosInstance.post(`/hospitals/${s.hospital.hospitalId}/licence`)).data.data as { licence: string; validUntil: string }) }),
    onSuccess: (d) => setLicence(d),
    onError: (e: unknown) => toast.error(getApiErrorMessage(e, "Couldn't issue a licence")),
  });
  const offlineLicence = useMutation({
    mutationFn: async (v: { s: ServerRow; machineCode: string; validDays: 30 | 365 }) =>
      (await axiosInstance.post(`/hospitals/${v.s.hospital.hospitalId}/servers/${v.s.hospitalServerId}/offline-licence`, { machineCode: v.machineCode, validDays: v.validDays }))
        .data.data as { fileName: string; licence: string; validUntil: string },
    onSuccess: (d) => {
      const url = URL.createObjectURL(new Blob([d.licence + "\n"], { type: "text/plain" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = d.fileName;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Licence file downloaded - valid until ${day(d.validUntil)}. Copy it to a USB stick for the hospital.`);
      setOffline(null);
      refresh();
    },
    onError: (e: unknown) => toast.error(getApiErrorMessage(e, "Couldn't make the licence file")),
  });
  const makeUpdaterKey = useMutation({
    mutationFn: async (s: ServerRow) =>
      (await axiosInstance.post(`/hospitals/${s.hospital.hospitalId}/servers/${s.hospitalServerId}/updater-key`)).data.data as { key: string },
    onSuccess: (d) => { setUpdaterKey(d.key); refresh(); },
    onError: (e: unknown) => toast.error(getApiErrorMessage(e, "Couldn't make the updater key")),
  });
  const cancelUpdaterKey = useMutation({
    mutationFn: async (s: ServerRow) =>
      (await axiosInstance.delete(`/hospitals/${s.hospital.hospitalId}/servers/${s.hospitalServerId}/updater-key`)).data.data,
    onSuccess: () => {
      toast.success("Updater key cancelled - that desk can no longer carry anything for the server");
      setUpdater(null);
      refresh();
    },
    onError: (e: unknown) => toast.error(getApiErrorMessage(e, "Couldn't cancel the updater key")),
  });
  const closeUpdater = () => { setUpdater(null); setUpdaterKey(null); };
  const codeOk = /^[0-9A-F]{16}$/.test(pcCode.replace(/[\s-]/g, "").toUpperCase());

  const rows = q.data ?? [];
  const now = q.dataUpdatedAt;
  const online = rows.filter((s) => s.lastSeenAt && now - new Date(s.lastSeenAt).getTime() < ONLINE_MS).length;
  const flagged = rows.filter((s) => s.alerts.length).length;
  const urgent = rows.filter((s) => s.alerts.some((a) => a.level === "critical")).length;
  const waiting = rows.filter((s) => s.targetRelease && s.updateState !== "UPDATED").length;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(licence?.licence ?? "");
      toast.success("Licence copied");
    } catch {
      toast.error("Couldn't copy - select the text and copy it by hand");
    }
  };

  return (
    <Box sx={{ display: "grid", gap: 2.5 }}>
      <Grid container spacing={2}>
        <Grid size={{ xs: 6, md: 2.4 }}><StatCard icon={<DnsRounded />} label="Servers" value={rows.length} color={BRAND.action}
          info="Hospital servers with an active key. A server is a hospital (or branch) that runs Dolphin on its own machine." /></Grid>
        <Grid size={{ xs: 6, md: 2.4 }}><StatCard icon={<WifiRounded />} label="Online" value={online} color={SEMANTIC.success}
          info="Reported in the last 15 minutes. Each server reports every 5 minutes while its internet works; inside the hospital it keeps working either way." /></Grid>
        <Grid size={{ xs: 6, md: 2.4 }}><StatCard icon={<ReportProblemRounded />} label="Need attention" value={flagged} color={flagged ? SEMANTIC.warning : SEMANTIC.success}
          info="Servers with any problem from their last report: silent, a backup failed or is old, a disk failed or is filling up, licence or certificate not renewing, or an update that failed." /></Grid>
        <Grid size={{ xs: 6, md: 2.4 }}><StatCard icon={<ErrorRounded />} label="Urgent" value={urgent} color={urgent ? SEMANTIC.danger : SEMANTIC.success}
          info="Servers with a red problem: silent 6 hours or more, a backup failed or none for 36 hours, a mirror disk failed, disk under 10% free, licence ended, or certificate ending within 3 days." /></Grid>
        <Grid size={{ xs: 12, md: 2.4 }}><StatCard icon={<SystemUpdateAltRounded />} label="Updates waiting" value={waiting} color={SEMANTIC.info}
          info="Servers with a published release not installed yet: downloading, prepared and waiting for 03:00, or failed. See the Releases tab." /></Grid>
      </Grid>

      <ServerAlertsCard />

      <SectionCard title="All servers" sub={rows.length ? `${rows.length} server${rows.length === 1 ? "" : "s"} · refreshes every 30 seconds` : undefined}>
        {q.isError ? (
          <ErrorState title="Couldn't load the servers" message={getApiErrorMessage(q.error, "The list did not load. Check you are still signed in, then try again.")} onRetry={() => q.refetch()} />
        ) : !rows.length ? (
          <Box sx={{ py: 4, textAlign: "center" }}>
            <DnsRounded sx={{ fontSize: 36, color: "text.disabled" }} />
            <Typography sx={{ fontWeight: 600, mt: 1 }}>No hospital runs on its own server yet</Typography>
            <Typography variant="body2" sx={{ color: "text.secondary", mt: 0.5 }}>Connect one from the "Add a server" tab.</Typography>
          </Box>
        ) : (
          <Box sx={{ overflowX: "auto" }}>
            <Table size="small">
              <TableHead sx={headSx}>
                <TableRow>
                  <TableCell>Hospital and server</TableCell><TableCell>Status</TableCell><TableCell>Backup</TableCell><TableCell>Disks</TableCell>
                  <TableCell>Licence</TableCell><TableCell>Update</TableCell><TableCell>Notes</TableCell><TableCell />
                </TableRow>
              </TableHead>
              <TableBody sx={bodySx}>
                {rows.map((s) => {
                  const live = !!s.lastSeenAt && now - new Date(s.lastSeenAt).getTime() < ONLINE_MS;
                  const free = s.diskFreeBytes != null && s.diskTotalBytes ? Math.round((100 * s.diskFreeBytes) / s.diskTotalBytes) : null;
                  const shown = shownUpdateState(s);
                  const up = shown ? UPDATE_LABEL[shown] : null;
                  const red = (code: string) => s.alerts.some((a) => a.code === code && a.level === "critical");
                  const amber = (code: string) => s.alerts.some((a) => a.code === code);
                  const critical = s.alerts.filter((a) => a.level === "critical").length;
                  const status: { tone: Tone; label: string } = !s.lastSeenAt
                    ? { tone: "none", label: "Never reported" }
                    : critical ? { tone: "bad", label: `${critical} urgent` }
                    : s.alerts.length ? { tone: "warn", label: `${s.alerts.length} to check` }
                    : live ? { tone: "ok", label: "Online" }
                    : { tone: "warn", label: "Silent" };
                  const backupBad = red("BACKUP_FAILED") || red("BACKUP_OLD") || red("NO_BACKUP");
                  const licenceTone: Tone = amber("LICENCE_ENDED") ? "bad" : amber("LICENCE_SOON") ? "warn" : s.licenceValidUntil ? "ok" : "none";
                  const certTone = amber("CERT_SOON") || amber("CERT_ENDING");
                  const ver = s.version ? releaseInfo(s.version) : null;
                  return (
                    <TableRow key={s.hospitalServerId} hover>
                      <TableCell sx={{ minWidth: 200 }}>
                        <TwoLine main={s.hospital.hospitalName} sub={`${s.hospital.hospitalCode} · ${s.name}`} />
                      </TableCell>
                      <TableCell>
                        <StatusPill tone={status.tone} label={status.label} title={s.alerts.map((a) => a.message).join(" · ") || undefined} />
                        <Typography variant="caption" sx={{ display: "block", color: "text.secondary", mt: 0.5, whiteSpace: "nowrap" }}>
                          {s.lastSeenAt ? `Heard ${ago(s.lastSeenAt, now)}` : "Not heard yet"}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <DotValue
                          tone={!s.lastBackupAt ? "none" : backupBad ? "bad" : s.lastBackupOk === false ? "bad" : "ok"}
                          value={s.lastBackupAt ? (s.lastBackupOk === false ? "Failed" : ago(s.lastBackupAt, now)) : "None yet"}
                          sub={s.lastBackupAt && s.lastBackupOk === false ? ago(s.lastBackupAt, now) : undefined}
                        />
                      </TableCell>
                      <TableCell>
                        <DotValue
                          tone={s.mirrorState === "degraded" || red("DISK_FULL") ? "bad" : amber("DISK_LOW") || s.mirrorState === "rebuilding" ? "warn" : free != null ? "ok" : "none"}
                          value={free != null ? `${free}% free` : "-"}
                          sub={s.mirrorState === "healthy" ? "Both disks fine" : s.mirrorState === "degraded" ? "One disk failed" : s.mirrorState === "rebuilding" ? "Rebuilding" : undefined}
                        />
                      </TableCell>
                      <TableCell>
                        <DotValue tone={licenceTone} value={day(s.licenceValidUntil)}
                          sub={s.certificateValidUntil ? <Box component="span" sx={{ color: certTone ? "warning.main" : undefined }}>Certificate {day(s.certificateValidUntil)}</Box> : undefined} />
                      </TableCell>
                      <TableCell>
                        {up ? <StatusPill tone={UPDATE_TONE[up.color]} label={up.label} title={s.updateMessage ?? undefined} /> : s.version ? <StatusPill tone="none" label="Up to date" /> : <Typography variant="body2" sx={{ color: "text.disabled" }}>-</Typography>}
                        {s.version && (
                          <Tooltip title={s.version}>
                            <Typography variant="caption" sx={{ display: "block", color: "text.secondary", mt: 0.5, whiteSpace: "nowrap" }}>
                              {ver?.built ? `Build ${ver.built}` : s.version.slice(0, 28)}
                            </Typography>
                          </Tooltip>
                        )}
                      </TableCell>
                      <TableCell>
                        <Box sx={{ display: "flex", gap: 0.5, flexWrap: "wrap", maxWidth: 150 }}>
                          {s.isTest && <FlagIcon icon={<ScienceRounded />} tone="info" title="Test server - gets releases first" />}
                          {s.holdUpdates && <FlagIcon icon={<PauseCircleRounded />} tone="warn" title="Updates on hold - skipped when a release goes to all servers" />}
                          {s.updaterKeyHint && (
                            <FlagIcon icon={<SyncAltRounded />} tone="info"
                              title={`Updater desk: no internet on the server, one desk carries its updates, licence and reports. Desk last seen: ${s.updaterSeenAt ? ago(s.updaterSeenAt, now) : "never"}`} />
                          )}
                          {s.offlineLicenceUntil && (
                            <FlagIcon icon={<WifiOffRounded />} tone="info"
                              title={`Offline licence until ${day(s.offlineLicenceUntil)} (PC code ${s.offlineMachineCode ?? "-"})`} />
                          )}
                          {downloadOpen(s, now) && (
                            <FlagIcon icon={<CloudDownloadRounded />} tone="warn" title={`Data download allowed once, until ${when(s.dataDownloadAllowedUntil)}`} />
                          )}
                          {s.dataDownloadedAt && <FlagIcon icon={<TaskAltRounded />} tone="ok" title={`Hospital data downloaded ${when(s.dataDownloadedAt)}`} />}
                          {!s.isTest && !s.holdUpdates && !s.updaterKeyHint && !s.offlineLicenceUntil && !downloadOpen(s, now) && !s.dataDownloadedAt && (
                            <Typography variant="caption" sx={{ color: "text.disabled" }}>-</Typography>
                          )}
                        </Box>
                      </TableCell>
                      <TableCell align="right">
                        <IconButton size="small" aria-label={`Actions for ${s.name}`} onClick={(e) => setMenu({ el: e.currentTarget, s })}><MoreVertRounded fontSize="small" /></IconButton>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Box>
        )}
      </SectionCard>

      <Menu anchorEl={menu?.el} open={!!menu} onClose={() => setMenu(null)}>
        {menu && [
          <MenuItem key="test" onClick={() => { flags.mutate({ s: menu.s, isTest: !menu.s.isTest }); setMenu(null); }}>
            <ListItemText primary={menu.s.isTest ? "Not a test server" : "Mark as test server"} secondary="Test servers get releases first" />
          </MenuItem>,
          <MenuItem key="hold" onClick={() => { flags.mutate({ s: menu.s, holdUpdates: !menu.s.holdUpdates }); setMenu(null); }}>
            <ListItemText primary={menu.s.holdUpdates ? "Resume updates" : "Hold updates"} secondary={menu.s.holdUpdates ? "Gets the next release again" : "Skipped by \"publish to all\""} />
          </MenuItem>,
          <MenuItem key="lic" onClick={() => { issue.mutate(menu.s); setMenu(null); }}>
            <ListItemText primary="Issue licence by hand" secondary="Normally it renews itself every day" />
          </MenuItem>,
          <MenuItem key="machine" onClick={() => { setResetting(menu.s); setMenu(null); }}>
            <ListItemText primary="Reset machine" secondary="After new hardware: tie the licence to the new machine" />
          </MenuItem>,
          !menu.s.branchId && (
            <MenuItem key="offline" onClick={() => { setOffline(menu.s); setPcCode(menu.s.offlineMachineCode ?? ""); setOfflineDays(menu.s.updaterKeyHint ? 30 : 365); setMenu(null); }}>
              <ListItemText primary="Offline licence..." secondary="A server with no internet: a licence file for its PC code" />
            </MenuItem>
          ),
          !menu.s.branchId && (
            <MenuItem key="updater" onClick={() => { setUpdater(menu.s); setUpdaterKey(null); setMenu(null); }}>
              <ListItemText primary="Updater key..." secondary="A server with no internet: one desk carries its updates and licence" />
            </MenuItem>
          ),
          !menu.s.branchId && (downloadOpen(menu.s, now) ? (
            <MenuItem key="data" onClick={() => { dataDownload.mutate({ s: menu.s, allow: false }); setMenu(null); }}>
              <ListItemText primary="Cancel data download" secondary="Its setup page can no longer download the hospital's data" />
            </MenuItem>
          ) : (
            <MenuItem key="data" onClick={() => { setAllowing(menu.s); setMenu(null); }}>
              <ListItemText primary="Allow data download" secondary="Setting up the server: once, within 24 hours" />
            </MenuItem>
          )),
          <MenuItem key="open" onClick={() => { navigate(`/hospitals/${menu.s.hospital.hospitalId}`); setMenu(null); }}>
            <ListItemText primary="Open hospital" secondary="Move to or from its own server is there" />
          </MenuItem>,
          <MenuItem key="revoke" onClick={() => { setRevoking(menu.s); setMenu(null); }} sx={{ color: "error.main" }}>
            <ListItemText primary="Revoke key" secondary="Stops it reporting and renewing its licence" />
          </MenuItem>,
        ]}
      </Menu>

      {resetting && (
        <Dialog open onClose={() => setResetting(null)} maxWidth="xs" fullWidth>
          <DialogTitle sx={{ fontWeight: 700 }}>Reset the machine for {resetting.hospital.hospitalName} - {resetting.name}?</DialogTitle>
          <DialogContent>
            <Typography variant="body2">
              Only when the hospital's server hardware was replaced or reinstalled by us. The next machine that asks for a
              licence with this key gets it, and its licences are tied to that machine from then on. If nobody changed the
              hardware, the server may have been copied: revoke the key instead.
            </Typography>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setResetting(null)} sx={{ textTransform: "none" }}>Cancel</Button>
            <Button variant="contained" disabled={resetMachine.isPending} onClick={() => resetMachine.mutate(resetting)} sx={{ textTransform: "none", fontWeight: 600 }}>Reset machine</Button>
          </DialogActions>
        </Dialog>
      )}

      {offline && (
        <Dialog open onClose={() => setOffline(null)} maxWidth="xs" fullWidth>
          <DialogTitle sx={{ fontWeight: 700 }}>Offline licence for {offline.hospital.hospitalName} - {offline.name}</DialogTitle>
          <DialogContent sx={{ display: "grid", gap: 1.5, pt: "8px !important" }}>
            <Typography variant="body2">
              For a server with no internet. Type the PC code its setup page shows (16 letters and numbers). The licence
              file works on that PC only. Put it on a USB stick: the setup page loads it.
            </Typography>
            <RadioGroup value={offlineDays} onChange={(e) => setOfflineDays(Number(e.target.value) === 30 ? 30 : 365)}>
              <FormControlLabel value={365} control={<Radio size="small" />} label="1 year - renewed by USB stick" />
              <FormControlLabel value={30} control={<Radio size="small" />} label="30 days - an updater desk renews it every day" />
            </RadioGroup>
            {offline.offlineMachineCode && (
              <Typography variant="body2" sx={{ color: "text.secondary" }}>
                This server is tied to PC code {offline.offlineMachineCode}. Another PC needs "Reset machine" first.
              </Typography>
            )}
            <TextField label="PC code" value={pcCode} onChange={(e) => setPcCode(e.target.value)} placeholder="A1B2-C3D4-E5F6-7788"
              autoFocus fullWidth size="small" error={!!pcCode && !codeOk} helperText={pcCode && !codeOk ? "16 letters (A-F) and numbers" : " "}
              slotProps={{ htmlInput: { maxLength: 24, style: { fontFamily: "monospace", textTransform: "uppercase" } } }} />
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setOffline(null)} sx={{ textTransform: "none" }}>Cancel</Button>
            <Button variant="contained" disabled={!codeOk || offlineLicence.isPending} onClick={() => offlineLicence.mutate({ s: offline, machineCode: pcCode, validDays: offlineDays })}
              sx={{ textTransform: "none", fontWeight: 600 }}>Download licence file</Button>
          </DialogActions>
        </Dialog>
      )}

      {updater && (
        <Dialog open onClose={closeUpdater} maxWidth="xs" fullWidth>
          <DialogTitle sx={{ fontWeight: 700 }}>Updater key for {updater.hospital.hospitalName} - {updater.name}</DialogTitle>
          <DialogContent sx={{ display: "grid", gap: 1.5, pt: "8px !important" }}>
            {updaterKey ? (
              <>
                <Typography variant="body2">
                  Copy this key now: it is shown only once. Paste it into the Dolphin updater on the hospital's desk.
                </Typography>
                <TextField value={updaterKey} fullWidth size="small" slotProps={{ htmlInput: { readOnly: true, style: { fontFamily: "monospace" } } }}
                  onFocus={(e) => e.target.select()} />
                <Button variant="outlined" onClick={() => navigator.clipboard.writeText(updaterKey).then(() => toast.success("Key copied"), () => toast.error("Copy it by hand"))}
                  sx={{ textTransform: "none", justifySelf: "start" }}>Copy key</Button>
              </>
            ) : (
              <>
                <Typography variant="body2">
                  For a server with no internet. One desk on the hospital network fetches its updates and licence from us,
                  hands them to the server, and passes its status report back. The key can do nothing else: no hospital
                  data, and no licence for any other PC.
                </Typography>
                <Typography variant="body2" sx={{ color: "text.secondary" }}>
                  {updater.updaterKeyHint
                    ? `Current key starts ${updater.updaterKeyHint}... Desk last seen: ${updater.updaterSeenAt ? ago(updater.updaterSeenAt, now) : "never"}. A new key stops the old one at once.`
                    : "This server has no updater key yet."}
                </Typography>
              </>
            )}
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            {updaterKey ? (
              <Button variant="contained" onClick={closeUpdater} sx={{ textTransform: "none", fontWeight: 600 }}>Done</Button>
            ) : (
              <>
                {updater.updaterKeyHint && (
                  <Button color="error" disabled={cancelUpdaterKey.isPending} onClick={() => cancelUpdaterKey.mutate(updater)} sx={{ textTransform: "none", mr: "auto" }}>Cancel key</Button>
                )}
                <Button onClick={closeUpdater} sx={{ textTransform: "none" }}>Close</Button>
                <Button variant="contained" disabled={makeUpdaterKey.isPending} onClick={() => makeUpdaterKey.mutate(updater)} sx={{ textTransform: "none", fontWeight: 600 }}>
                  {updater.updaterKeyHint ? "Make a new key" : "Make key"}
                </Button>
              </>
            )}
          </DialogActions>
        </Dialog>
      )}

      {allowing && (
        <Dialog open onClose={() => setAllowing(null)} maxWidth="xs" fullWidth>
          <DialogTitle sx={{ fontWeight: 700 }}>Allow {allowing.hospital.hospitalName} - {allowing.name} to download the hospital's data?</DialogTitle>
          <DialogContent>
            <Typography variant="body2">
              Only while that server is being set up, with the hospital. Its setup page can then download all of the
              hospital's data - patients, bills and staff logins - once, within the next 24 hours. After that, or if
              you cancel, it is refused again.
            </Typography>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setAllowing(null)} sx={{ textTransform: "none" }}>Cancel</Button>
            <Button variant="contained" color="warning" disabled={dataDownload.isPending} onClick={() => dataDownload.mutate({ s: allowing, allow: true })} sx={{ textTransform: "none", fontWeight: 600 }}>Allow for 24 hours</Button>
          </DialogActions>
        </Dialog>
      )}

      {revoking && (
        <Dialog open onClose={() => setRevoking(null)} maxWidth="xs" fullWidth>
          <DialogTitle sx={{ fontWeight: 700 }}>Revoke {revoking.hospital.hospitalName} - {revoking.name}?</DialogTitle>
          <DialogContent>
            <Typography variant="body2">
              The server keeps working inside the hospital, but can no longer report here, get updates or renew its
              licence. Its current licence runs out on {day(revoking.licenceValidUntil)}.
            </Typography>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setRevoking(null)} sx={{ textTransform: "none" }}>Cancel</Button>
            <Button variant="contained" color="error" disabled={revoke.isPending} onClick={() => revoke.mutate(revoking)} sx={{ textTransform: "none", fontWeight: 600 }}>Revoke</Button>
          </DialogActions>
        </Dialog>
      )}

      {licence && (
        <Dialog open onClose={() => setLicence(null)} maxWidth="sm" fullWidth>
          <DialogTitle sx={{ fontWeight: 700 }}>Licence for {licence.hospital}</DialogTitle>
          <DialogContent sx={{ display: "grid", gap: 1.5, pt: "8px !important" }}>
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
              Valid until {day(licence.validUntil)}. Only needed when a server cannot renew by itself: put this text in its
              licence file (/var/lib/dolphin/licence.txt).
            </Typography>
            <TextField id="licence-text" value={licence.licence} multiline minRows={4} fullWidth size="small"
              slotProps={{ input: { readOnly: true, sx: { fontFamily: "monospace", fontSize: 13, wordBreak: "break-all" } } }} />
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setLicence(null)} sx={{ textTransform: "none" }}>Close</Button>
            <Button variant="contained" onClick={copy} sx={{ textTransform: "none", fontWeight: 600 }}>Copy</Button>
          </DialogActions>
        </Dialog>
      )}
    </Box>
  );
}
