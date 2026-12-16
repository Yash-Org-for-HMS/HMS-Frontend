import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Box, Grid, Paper, Typography, Chip, IconButton, Menu, MenuItem, ListItemText, Dialog, DialogTitle, DialogContent,
  DialogActions, Button, TextField, Table, TableHead, TableRow, TableCell, TableBody, Tooltip,
  RadioGroup, FormControlLabel, Radio,
} from "@mui/material";
import {
  DnsRounded, WifiRounded, ReportProblemRounded, ErrorRounded, SystemUpdateAltRounded, MoreVertRounded,
} from "@mui/icons-material";
import StatCard from "@/components/StatCard";
import { SEMANTIC, BRAND } from "@/styles/accents";
import { axiosInstance } from "@/api/axios";
import { useToast } from "@/providers/ToastContext";
import { getApiErrorMessage } from "@/utils/apiError";
import ServerAlertsCard from "../ServerAlertsCard";
import { ago, day, when, ONLINE_MS, UPDATE_LABEL, type ServerRow } from "./types";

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
        <Grid size={{ xs: 6, md: 2.4 }}><StatCard layout="horizontal" icon={<DnsRounded />} label="Servers" value={rows.length} color={BRAND.action}
          info="Hospital servers with an active key. A server is a hospital (or branch) that runs Dolphin on its own machine." /></Grid>
        <Grid size={{ xs: 6, md: 2.4 }}><StatCard layout="horizontal" icon={<WifiRounded />} label="Online" value={online} color={SEMANTIC.success}
          info="Reported in the last 15 minutes. Each server reports every 5 minutes while its internet works; inside the hospital it keeps working either way." /></Grid>
        <Grid size={{ xs: 6, md: 2.4 }}><StatCard layout="horizontal" icon={<ReportProblemRounded />} label="Need attention" value={flagged} color={flagged ? SEMANTIC.warning : SEMANTIC.success}
          info="Servers with any problem from their last report: silent, a backup failed or is old, a disk failed or is filling up, licence or certificate not renewing, or an update that failed." /></Grid>
        <Grid size={{ xs: 6, md: 2.4 }}><StatCard layout="horizontal" icon={<ErrorRounded />} label="Urgent" value={urgent} color={urgent ? SEMANTIC.danger : SEMANTIC.success}
          info="Servers with a red problem: silent 6 hours or more, a backup failed or none for 36 hours, a mirror disk failed, disk under 10% free, licence ended, or certificate ending within 3 days." /></Grid>
        <Grid size={{ xs: 12, md: 2.4 }}><StatCard layout="horizontal" icon={<SystemUpdateAltRounded />} label="Updates waiting" value={waiting} color={SEMANTIC.info}
          info="Servers with a published release not installed yet: downloading, prepared and waiting for 03:00, or failed. See the Releases tab." /></Grid>
      </Grid>

      <ServerAlertsCard />

      <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3, border: "1px solid", borderColor: "divider" }}>
        <Typography sx={{ fontWeight: 600, mb: 1 }}>All servers</Typography>
        {!rows.length ? (
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            No hospital runs on its own server yet. Connect one from the "Add a server" tab.
          </Typography>
        ) : (
          <Box sx={{ overflowX: "auto" }}>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Hospital</TableCell><TableCell>Server</TableCell><TableCell>Last heard</TableCell><TableCell>Backup</TableCell>
                  <TableCell>Disk free</TableCell><TableCell>Mirror</TableCell><TableCell>Licence</TableCell><TableCell>Certificate</TableCell>
                  <TableCell>Version</TableCell><TableCell>Update</TableCell><TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((s) => {
                  const live = s.lastSeenAt && now - new Date(s.lastSeenAt).getTime() < ONLINE_MS;
                  const free = s.diskFreeBytes != null && s.diskTotalBytes ? Math.round((100 * s.diskFreeBytes) / s.diskTotalBytes) : null;
                  const up = s.updateState ? UPDATE_LABEL[s.updateState] : null;
                  const red = (code: string) => s.alerts.some((a) => a.code === code && a.level === "critical");
                  const amber = (code: string) => s.alerts.some((a) => a.code === code);
                  return (
                    <TableRow key={s.hospitalServerId} hover>
                      <TableCell>
                        {s.hospital.hospitalName}
                        <Typography component="span" variant="caption" sx={{ color: "text.secondary", ml: 0.5 }}>{s.hospital.hospitalCode}</Typography>
                      </TableCell>
                      <TableCell>
                        {s.name}
                        {s.isTest && <Chip size="small" label="Test" sx={{ ml: 1 }} />}
                        {s.holdUpdates && <Chip size="small" label="On hold" color="warning" variant="outlined" sx={{ ml: 1 }} />}
                        {downloadOpen(s, now) && (
                          <Tooltip title={`Its setup page may download the hospital's data once, until ${when(s.dataDownloadAllowedUntil)}`}>
                            <Chip size="small" label="Data download allowed" color="warning" sx={{ ml: 1 }} />
                          </Tooltip>
                        )}
                        {s.offlineLicenceUntil && (
                          <Tooltip title={`Offline server, PC code ${s.offlineMachineCode ?? "-"}. Its licence file runs until ${day(s.offlineLicenceUntil)}`}>
                            <Chip size="small" variant="outlined" color="info" label={`Offline licence until ${day(s.offlineLicenceUntil)}`} sx={{ ml: 1 }} />
                          </Tooltip>
                        )}
                        {s.updaterKeyHint && (
                          <Tooltip title={`No internet on the server: an updater desk carries its updates, licence and reports. Desk last seen: ${s.updaterSeenAt ? ago(s.updaterSeenAt, now) : "never"}`}>
                            <Chip size="small" variant="outlined" color="info" label="Updater desk" sx={{ ml: 1 }} />
                          </Tooltip>
                        )}
                        {s.dataDownloadedAt && <Tooltip title={`Hospital data downloaded ${when(s.dataDownloadedAt)}`}><Chip size="small" variant="outlined" label="Data downloaded" sx={{ ml: 1 }} /></Tooltip>}
                      </TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>
                        <Chip size="small" variant="outlined" color={!s.lastSeenAt ? "default" : live ? "success" : "warning"} label={s.lastSeenAt ? ago(s.lastSeenAt, now) : "never"} />
                      </TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap", color: red("BACKUP_FAILED") || red("BACKUP_OLD") || red("NO_BACKUP") ? "error.main" : undefined }}>
                        {s.lastBackupAt ? `${s.lastBackupOk === false ? "FAILED " : ""}${ago(s.lastBackupAt, now)}` : "-"}
                      </TableCell>
                      <TableCell sx={{ color: red("DISK_FULL") ? "error.main" : amber("DISK_LOW") ? "warning.main" : undefined }}>{free != null ? `${free}%` : "-"}</TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap", color: s.mirrorState === "degraded" ? "error.main" : undefined }}>
                        {s.mirrorState === "healthy" ? "Both disks" : s.mirrorState === "degraded" ? "ONE FAILED" : s.mirrorState === "rebuilding" ? "Rebuilding" : "-"}
                      </TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap", color: amber("LICENCE_SOON") || amber("LICENCE_ENDED") ? "warning.main" : undefined }}>{day(s.licenceValidUntil)}</TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap", color: amber("CERT_SOON") || amber("CERT_ENDING") ? "warning.main" : undefined }}>{day(s.certificateValidUntil)}</TableCell>
                      <TableCell sx={{ fontFamily: "monospace", fontSize: 12, maxWidth: 200, overflowWrap: "anywhere" }}>{s.version ?? "-"}</TableCell>
                      <TableCell>{up ? <Tooltip title={s.updateMessage ?? ""}><Chip size="small" variant="outlined" color={up.color} label={up.label} /></Tooltip> : "-"}</TableCell>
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
      </Paper>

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
