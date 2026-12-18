import { formulaSafe, noteExport } from "@/utils/exportAudit";
import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Alert, Box, Button, Chip, Collapse, LinearProgress, Paper, Stack, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, ToggleButton, ToggleButtonGroup, Typography,
} from "@mui/material";
import {
  DownloadRounded, UploadFileRounded, PlaylistAddCheckRounded, RefreshRounded, ExpandMoreRounded, ExpandLessRounded,
  ErrorOutlineRounded,
} from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import PageHeader from "@/components/layout/PageHeader";
import ErrorState from "@/components/ErrorState";
import DetailSkeleton from "@/components/skeletons/DetailSkeleton";
import { useToast } from "@/providers/ToastContext";
import { useConfirm } from "@/providers/ConfirmContext";
import { getApiErrorMessage, apiErrorText } from "@/utils/apiError";

interface SheetInfo {
  key: string;
  title: string;
  sheetName: string;
  notes: string[];
  after: string[];
  afterKeys: string[];
  allowed: boolean;
  module: string | null;
}

type RowStatus = "add" | "skip" | "error" | "pending";
interface RowResult { row: number; label: string; status: RowStatus; messages: string[]; details?: string }
interface NewLogin { name: string; email: string | null; loginId?: string | null; temporaryPassword: string }
interface ImportResult { sheet: string; applied: boolean; counts: Record<RowStatus, number>; rows: RowResult[]; logins: NewLogin[] }
/** One sheet of the uploaded workbook, as the server judged it (nothing saved). */
interface SheetCheck {
  key: string;
  title: string;
  present: boolean;
  allowed: boolean;
  problem: string | null;
  counts: Record<RowStatus, number>;
  rows: RowResult[];
}

const TEMPLATE_URL = `${import.meta.env.BASE_URL}templates/Dolphin_Hospital_Data_Template.xlsx`;

/** What each sheet is for, in a line, for the guide and the checklist. */
const PURPOSE: Record<string, string> = {
  departments: "Departments (Cardiology, Pharmacy, Accounts...)",
  floors: "Buildings and floors of each branch",
  wards: "Wards, ICUs, OTs and other units, each on its floor",
  beds: "Every room and bed in each ward",
  roomRent: "Room rent and nursing charge per bed category",
  rateListRent: "Room rent on each insurer / TPA price list",
  staff: "Everyone who works here - makes logins for those who need one",
  doctorFees: "Each doctor's consultation and follow-up fees",
  rateCard: "All services and charges (procedures, visits, consumables...)",
  labTests: "Lab tests with units, normal ranges and prices",
  radiology: "Scans and X-rays with prices",
  suppliers: "Medicine suppliers",
  medicines: "Medicines with price, GST and pack size",
  openingStock: "Stock on the shelf today, batch by batch",
  packages: "What each package includes",
  payers: "Insurance companies and TPAs",
};

const STATUS: Record<RowStatus, { label: string; color: "success" | "default" | "error" | "warning" }> = {
  add: { label: "Will add", color: "success" },
  skip: { label: "Already there", color: "default" },
  error: { label: "Fix in sheet", color: "error" },
  pending: { label: "Waiting", color: "warning" },
};

/** The logins as a CSV file the admin keeps: the passwords are never shown again. */
function downloadLogins(logins: NewLogin[]) {
  const cell = (s: string) => `"${formulaSafe(s).replace(/"/g, '""')}"`;
  const csv = ["Name,Login ID,Login email,Temporary password", ...logins.map((l) => [l.name, l.loginId ?? "", l.email ?? "", l.temporaryPassword].map(cell).join(","))].join("\r\n");
  saveBlob(new Blob([csv], { type: "text/csv" }), "dolphin-new-logins.csv");
  noteExport("New logins with temporary passwords", "csv", logins.length);
}

function saveBlob(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

/**
 * Fills the hospital in from the Dolphin data collection workbook. Upload it
 * once: every sheet is checked (nothing saved) and listed in the order it is
 * imported, each with what it would add and what needs fixing. "Import all"
 * adds every sheet in that order; one sheet can also be imported on its own
 * once the sheets it depends on are in. Rows already in the hospital are
 * skipped, so a fixed file can simply be uploaded again. Problems come back as
 * the same workbook with the bad rows marked.
 */
export default function SetupImport() {
  const toast = useToast();
  const confirm = useConfirm();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [checks, setChecks] = useState<SheetCheck[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [viewKey, setViewKey] = useState<string | null>(null);
  const [show, setShow] = useState<"all" | RowStatus>("all");
  const [running, setRunning] = useState<{ title: string; step: number; steps: number; done: number; of: number } | null>(null);
  const [added, setAdded] = useState<Record<string, number>>({});
  const [logins, setLogins] = useState<NewLogin[]>([]);
  const [marking, setMarking] = useState(false);
  const [guideOpen, setGuideOpen] = useState(true);

  const { data: sheets, isLoading, isError, error, refetch } = useQuery<SheetInfo[]>({
    queryKey: ["setup-import-sheets"],
    queryFn: async () => (await axiosInstance.get("/hospital/setup-import/sheets")).data.data,
  });

  const form = (f: File) => { const fd = new FormData(); fd.append("file", f); return fd; };
  const multipart = { headers: { "Content-Type": "multipart/form-data" } };

  const checkAll = async (f: File | null = file) => {
    if (!f) return;
    setChecking(true);
    try {
      const res = (await axiosInstance.post("/hospital/setup-import/check-all", form(f), multipart)).data.data as SheetCheck[];
      setChecks(res);
      // Open the first sheet with something to look at.
      setViewKey((k) => (k && res.some((c) => c.key === k && c.present) ? k : res.find((c) => c.present && c.allowed && c.rows.length)?.key ?? null));
    } catch (err: unknown) {
      setChecks(null);
      toast.error(getApiErrorMessage(err, "Couldn't read the workbook"));
    } finally {
      setChecking(false);
    }
  };

  const pickFile = (f: File | null) => {
    setFile(f); setChecks(null); setAdded({}); setViewKey(null); setShow("all");
    if (f) void checkAll(f);
  };

  const byKey = useMemo(() => new Map((checks ?? []).map((c) => [c.key, c])), [checks]);
  const infoOf = (key: string) => sheets?.find((s) => s.key === key);
  /** The sheets this one depends on that are in the file and still have rows to add. */
  const waitingOn = (key: string) => (infoOf(key)?.afterKeys ?? [])
    .map((k) => byKey.get(k))
    .filter((c): c is SheetCheck => !!c && c.present && c.allowed && !c.problem && c.counts.add > 0);
  const importable = (c: SheetCheck) => c.present && c.allowed && !c.problem && c.rows.length > 0;

  // One sheet, in rounds until nothing is left waiting (a sheet saved person by person goes 25 at a time).
  const applySheet = async (key: string, f: File, step: number, steps: number, title: string) => {
    let total = 0;
    let addedHere = 0;
    for (let round = 0; round < 500; round++) {
      const res = (await axiosInstance.post(`/hospital/setup-import/${key}/apply`, form(f), multipart)).data.data as ImportResult;
      const now = res.counts.add;
      if (round === 0) total = now + res.counts.pending;
      addedHere += now;
      if (res.logins.length) setLogins((l) => [...l, ...res.logins]);
      setRunning({ title, step, steps, done: addedHere, of: total });
      if (!res.counts.pending || !now) break;
    }
    return addedHere;
  };

  const run = async (keys: string[]) => {
    if (!file || !keys.length) return;
    const summary: string[] = [];
    try {
      for (let i = 0; i < keys.length; i++) {
        const c = byKey.get(keys[i])!;
        setRunning({ title: c.title, step: i + 1, steps: keys.length, done: 0, of: c.counts.add });
        const n = await applySheet(c.key, file, i + 1, keys.length, c.title);
        setAdded((a) => ({ ...a, [c.key]: (a[c.key] ?? 0) + n }));
        if (n) summary.push(`${c.title}: ${n}`);
      }
      toast.success(summary.length ? `Added - ${summary.join(", ")}` : "Nothing new to add");
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Importing stopped part-way. What was added stays; upload the file again to carry on."));
    } finally {
      setRunning(null);
      await checkAll();
    }
  };

  const importAll = async () => {
    const list = (checks ?? []).filter((c) => importable(c) && (c.counts.add > 0 || c.counts.error > 0));
    if (!list.length) return;
    const toAdd = list.reduce((s, c) => s + c.counts.add, 0);
    const toFix = list.reduce((s, c) => s + c.counts.error, 0);
    const ok = await confirm({
      title: "Import all sheets?",
      message: `The sheets are added in order: ${list.map((c) => c.title).join(", ")}. About ${toAdd} rows are added now`
        + `${toFix ? `; ${toFix} rows need fixing - some of them may go in once the sheets before them are added, the rest are left out` : ""}.`
        + " Rows already in the hospital are skipped.",
      confirmText: "Import all",
    });
    if (ok) await run(list.map((c) => c.key));
  };

  const importOne = async (c: SheetCheck) => {
    const ok = await confirm({
      title: `Import ${c.title}?`,
      message: `${c.counts.add} rows are added now.${c.counts.error ? ` ${c.counts.error} rows that need fixing are left out - fix them in the workbook and upload it again.` : ""}`,
      confirmText: "Import",
    });
    if (ok) await run([c.key]);
  };

  const downloadMarked = async () => {
    if (!file) return;
    setMarking(true);
    try {
      const res = await axiosInstance.post("/hospital/setup-import/marked-workbook", form(file), { ...multipart, responseType: "blob" });
      saveBlob(res.data as Blob, file.name.replace(/\.xlsx$/i, "") + " - problems marked.xlsx");
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Couldn't make the marked workbook"));
    } finally {
      setMarking(false);
    }
  };

  const view = viewKey ? byKey.get(viewKey) ?? null : null;
  const rows = useMemo(() => (view?.rows ?? []).filter((r) => show === "all" || r.status === show), [view, show]);

  if (isLoading) return <DetailSkeleton />;
  if (isError) return <ErrorState title="Couldn't load the import screen" message={apiErrorText(error)} onRetry={() => refetch()} />;

  const busy = checking || !!running || marking;
  const present = (checks ?? []).filter((c) => c.present);
  const totalAdd = present.reduce((s, c) => s + (c.allowed && !c.problem ? c.counts.add : 0), 0);
  const totalFix = present.reduce((s, c) => s + (c.allowed ? c.counts.error + (c.problem ? 1 : 0) : 0), 0);
  const allReady = (checks ?? []).some((c) => importable(c) && (c.counts.add > 0 || c.counts.error > 0));

  return (
    <Box sx={{ maxWidth: 1200, mx: "auto", width: "100%" }}>
      <PageHeader
        title="Import from workbook"
        subtitle="Fill the Dolphin workbook, upload it once, and add every sheet in one go. Nothing is saved until you press Import."
      />

      {/* The guide: what to do, and what each sheet is for. */}
      <Paper sx={{ p: 2.5, mb: 3, borderRadius: 2, border: "1px solid", borderColor: "divider", backgroundImage: "none" }}>
        <Stack direction="row" alignItems="center" sx={{ cursor: "pointer" }} onClick={() => setGuideOpen((o) => !o)}>
          <Typography sx={{ fontWeight: 700, flex: 1 }}>How it works</Typography>
          {guideOpen ? <ExpandLessRounded /> : <ExpandMoreRounded />}
        </Stack>
        <Collapse in={guideOpen}>
          <Box component="ol" sx={{ mt: 1.5, mb: 2, pl: 2.5, "& li": { mb: 0.5 } }}>
            <Typography component="li" variant="body2"><b>Download the template</b> and fill in the sheets you need - each sheet has an example row and help at the top. Sheets you leave empty are skipped.</Typography>
            <Typography component="li" variant="body2"><b>Upload the filled file.</b> Every sheet is checked at once; nothing is saved yet.</Typography>
            <Typography component="li" variant="body2"><b>Import all.</b> Sheets go in order (departments and wards before beds, suppliers before medicines). Rows already in the hospital are skipped, so you can upload the same file again any time.</Typography>
            <Typography component="li" variant="body2"><b>Fix what is marked.</b> Download the workbook with its problems marked, correct those rows, and upload it again.</Typography>
          </Box>
          <TableContainer>
            <Table size="small">
              <TableBody>
                {(sheets ?? []).map((s, i) => (
                  <TableRow key={s.key}>
                    <TableCell sx={{ width: 32, color: "text.secondary" }}>{i + 1}</TableCell>
                    <TableCell sx={{ fontWeight: 600, width: 220 }}>{s.title}</TableCell>
                    <TableCell sx={{ color: "text.secondary" }}>
                      {PURPOSE[s.key] ?? s.sheetName}
                      {s.after.length > 0 && <Box component="span" sx={{ display: "block", fontSize: "0.75rem" }}>After: {s.after.join(", ")}</Box>}
                    </TableCell>
                    <TableCell sx={{ width: 180 }}>
                      {!s.allowed && <Chip size="small" label={s.module ? `Needs ${s.module}` : "Not for your role"} />}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          <Typography variant="caption" sx={{ display: "block", mt: 1.5, color: "text.secondary" }}>
            Not imported from the workbook: the hospital profile (Hospital settings), branches (added by the Dolphin team), and the workflow questions (for the Dolphin team).
          </Typography>
        </Collapse>
      </Paper>

      {logins.length > 0 && (
        <Paper sx={{ p: 3, mb: 3, borderRadius: 2, border: "1px solid", borderColor: "warning.main", backgroundImage: "none" }}>
          <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mb: 1.5 }}>
            <Typography sx={{ fontWeight: 700 }}>{logins.length} new logins</Typography>
            <Box sx={{ flex: 1 }} />
            <Button variant="contained" startIcon={<DownloadRounded />} onClick={() => downloadLogins(logins)} sx={{ textTransform: "none" }}>Download as CSV</Button>
          </Stack>
          <Alert severity="warning" sx={{ mb: 2 }}>These temporary passwords are shown only now. Download them before leaving this page; each person sets their own password at first sign-in.</Alert>
          <TableContainer sx={{ maxHeight: 320 }}>
            <Table size="small" stickyHeader>
              <TableHead><TableRow><TableCell>Name</TableCell><TableCell>Signs in with</TableCell><TableCell>Temporary password</TableCell></TableRow></TableHead>
              <TableBody>
                {logins.map((l) => (
                  <TableRow key={l.loginId || l.email || l.name}><TableCell>{l.name}</TableCell><TableCell>{l.loginId || l.email}</TableCell><TableCell sx={{ fontFamily: "monospace" }}>{l.temporaryPassword}</TableCell></TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>
      )}

      {/* Template, upload, and the actions on the whole file. */}
      <Paper sx={{ p: 3, mb: 3, borderRadius: 2, border: "1px solid", borderColor: "divider", backgroundImage: "none" }}>
        <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" useFlexGap>
          <Button variant="outlined" component="a" href={TEMPLATE_URL} download startIcon={<DownloadRounded />} sx={{ textTransform: "none", height: 40 }}>
            Download template
          </Button>
          <input ref={inputRef} type="file" accept=".xlsx" hidden onChange={(e) => { pickFile(e.target.files?.[0] ?? null); e.target.value = ""; }} />
          <Button variant={file ? "outlined" : "contained"} startIcon={<UploadFileRounded />} disabled={busy} onClick={() => inputRef.current?.click()} sx={{ textTransform: "none", height: 40 }}>
            {file ? "Upload another file" : "Upload filled workbook (.xlsx)"}
          </Button>
          {file && (
            <Button startIcon={<RefreshRounded />} disabled={busy} onClick={() => checkAll()} sx={{ textTransform: "none", height: 40 }}>
              Check again
            </Button>
          )}
          <Box sx={{ flex: 1 }} />
          {checks && totalFix > 0 && (
            <Button variant="outlined" color="error" startIcon={<ErrorOutlineRounded />} disabled={busy} onClick={downloadMarked} sx={{ textTransform: "none", height: 40 }}>
              {marking ? "Preparing..." : "Download problems (Excel)"}
            </Button>
          )}
          {checks && (
            <Button variant="contained" color="success" startIcon={<PlaylistAddCheckRounded />} disabled={busy || !allReady} onClick={importAll} sx={{ textTransform: "none", height: 40 }}>
              Import all sheets
            </Button>
          )}
        </Stack>
        {file && <Typography variant="caption" sx={{ display: "block", mt: 1, color: "text.secondary" }}>{file.name}</Typography>}
        {checking && <Box sx={{ mt: 2 }}><LinearProgress /><Typography variant="caption" color="text.secondary">Checking every sheet...</Typography></Box>}
        {running && (
          <Box sx={{ mt: 2 }}>
            <LinearProgress variant={running.of ? "determinate" : "indeterminate"} value={running.of ? Math.min(100, (running.done / running.of) * 100) : undefined} />
            <Typography variant="body2" sx={{ mt: 0.5, fontWeight: 600 }}>
              Importing {running.title} ({running.step} of {running.steps}){running.of ? ` - ${running.done} of ${running.of}` : ""}
            </Typography>
          </Box>
        )}
        {checks && !busy && (
          <Alert severity={totalFix ? "warning" : present.length ? "success" : "info"} sx={{ mt: 2 }}>
            {!present.length
              ? "This file has none of the template's sheets. Download the template above and fill it in."
              : `${present.length} sheets found: ${totalAdd} rows ready to add${totalFix ? `, ${totalFix} need fixing (download the marked workbook to see them in place)` : ""}.`}
          </Alert>
        )}
      </Paper>

      {/* The checklist: every sheet in import order. */}
      {checks && (
        <Paper sx={{ mb: 3, borderRadius: 2, border: "1px solid", borderColor: "divider", backgroundImage: "none", overflow: "hidden" }}>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell sx={{ width: 32 }}>#</TableCell>
                  <TableCell>Sheet</TableCell>
                  <TableCell>In this file</TableCell>
                  <TableCell align="right" sx={{ width: 230 }} />
                </TableRow>
              </TableHead>
              <TableBody>
                {checks.map((c, i) => {
                  const info = infoOf(c.key);
                  const waits = waitingOn(c.key);
                  const selected = viewKey === c.key;
                  return (
                    <TableRow key={c.key} hover selected={selected} sx={{ opacity: c.present ? 1 : 0.55 }}>
                      <TableCell sx={{ color: "text.secondary" }}>{i + 1}</TableCell>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>{c.title}</Typography>
                        <Typography variant="caption" color="text.secondary">{PURPOSE[c.key] ?? ""}</Typography>
                      </TableCell>
                      <TableCell>
                        <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap alignItems="center">
                          {!c.present && <Chip size="small" label="Not in this file" />}
                          {c.present && !c.allowed && <Chip size="small" label={info?.module ? `Needs ${info.module}` : "Not for your role"} />}
                          {c.present && c.allowed && c.problem && <Chip size="small" color="error" label="Can't read this sheet" />}
                          {importable(c) && c.counts.add > 0 && <Chip size="small" color="success" label={`${c.counts.add} to add`} />}
                          {importable(c) && c.counts.error > 0 && <Chip size="small" color="error" variant="outlined" label={`${c.counts.error} to fix`} />}
                          {importable(c) && c.counts.skip > 0 && <Chip size="small" variant="outlined" label={`${c.counts.skip} already there`} />}
                          {c.present && c.allowed && !c.problem && !c.rows.length && <Chip size="small" variant="outlined" label="Empty" />}
                          {importable(c) && !c.counts.add && !c.counts.error && <Chip size="small" label="All in" />}
                          {added[c.key] ? <Chip size="small" color="success" variant="outlined" label={`${added[c.key]} added just now`} /> : null}
                        </Stack>
                        {c.problem && <Typography variant="caption" sx={{ display: "block", color: "error.main", mt: 0.5 }}>{c.problem}</Typography>}
                        {importable(c) && waits.length > 0 && (
                          <Typography variant="caption" sx={{ display: "block", color: "text.secondary", mt: 0.5 }}>
                            Import {waits.map((w) => w.title).join(" and ")} first{c.counts.error ? " - some rows to fix may clear once they are in" : ""}.
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell align="right">
                        {importable(c) && (
                          <Stack direction="row" spacing={1} justifyContent="flex-end">
                            <Button size="small" onClick={() => { setViewKey(c.key); setShow(c.counts.error ? "error" : "all"); }} sx={{ textTransform: "none" }}>
                              {selected ? "Showing" : "View rows"}
                            </Button>
                            <Button size="small" variant="outlined" disabled={busy || !c.counts.add || waits.length > 0} onClick={() => importOne(c)} sx={{ textTransform: "none" }}>
                              Import
                            </Button>
                          </Stack>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>
      )}

      {/* The rows of one sheet. */}
      {view && importable(view) && (
        <Paper sx={{ p: 3, borderRadius: 2, border: "1px solid", borderColor: "divider", backgroundImage: "none" }}>
          <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mb: 2 }}>
            <Typography sx={{ fontWeight: 700 }}>{view.title}: {view.rows.length} rows</Typography>
            <ToggleButtonGroup size="small" exclusive value={show} onChange={(_e, v) => v && setShow(v)}>
              <ToggleButton value="all" sx={{ textTransform: "none" }}>All</ToggleButton>
              {(["add", "skip", "error", "pending"] as const).filter((s) => s !== "pending" || view.counts.pending > 0).map((s) => (
                <ToggleButton key={s} value={s} sx={{ textTransform: "none" }}>{STATUS[s].label} ({view.counts[s]})</ToggleButton>
              ))}
            </ToggleButtonGroup>
          </Stack>
          {(infoOf(view.key)?.notes.length ?? 0) > 0 && (
            <Box component="ul" sx={{ mt: 0, mb: 2, pl: 2.5, color: "text.secondary" }}>
              {infoOf(view.key)!.notes.map((n) => <Typography component="li" variant="body2" key={n}>{n}</Typography>)}
            </Box>
          )}
          <TableContainer sx={{ maxHeight: 560 }}>
            <Table size="small" stickyHeader>
              <TableHead>
                <TableRow>
                  <TableCell sx={{ width: 70 }}>Row</TableCell>
                  <TableCell>Item</TableCell>
                  <TableCell sx={{ width: 140 }}>Result</TableCell>
                  <TableCell>Details</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.row} hover>
                    <TableCell sx={{ color: "text.secondary" }}>{r.row}</TableCell>
                    <TableCell sx={{ fontWeight: 600 }}>{r.label}</TableCell>
                    <TableCell><Chip size="small" color={STATUS[r.status].color} label={STATUS[r.status].label} /></TableCell>
                    <TableCell>
                      {r.details && <Typography variant="body2">{r.details}</Typography>}
                      {r.messages.map((m) => (
                        <Typography key={m} variant="body2" sx={{ color: r.status === "error" ? "error.main" : r.status === "add" ? "warning.main" : "text.secondary" }}>{m}</Typography>
                      ))}
                    </TableCell>
                  </TableRow>
                ))}
                {!rows.length && (
                  <TableRow><TableCell colSpan={4} sx={{ color: "text.secondary" }}>No rows here.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>
      )}
    </Box>
  );
}
