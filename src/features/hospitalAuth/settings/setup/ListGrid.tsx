import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Alert, Box, Button, Collapse, LinearProgress, Stack, Typography } from "@mui/material";
import { PlaylistAddCheckRounded, AddRounded, ExpandMoreRounded, ExpandLessRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { useToast } from "@/providers/ToastContext";
import { useConfirm } from "@/providers/ConfirmContext";
import { getApiErrorMessage } from "@/utils/apiError";
import SheetGrid, { type SheetChange, type SheetColumn } from "@/components/table/SheetGrid";
import type { NewLogin } from "./NewLogins";

/**
 * One set-up list as a grid: type rows in, or paste them from Excel. "Check"
 * asks the server what each row would do (add, already there, or what to fix);
 * "Add" saves the rows that pass - the same importer as the workbook upload, so
 * the rules are the server's, never a copy here. Rows that were added leave the
 * grid; the rest stay with their reason, to fix and add again.
 */

type RowStatus = "add" | "skip" | "error" | "pending";
type RowResult = { row: number; label: string; status: RowStatus; messages: string[]; details?: string };
type ImportResult = { counts: Record<RowStatus, number>; rows: RowResult[]; logins: NewLogin[] };
type Row = Record<string, string>;

const START_ROWS = 20;
const RESULT = "__result";
const blankRows = (n: number) => Array.from({ length: n }, () => ({} as Row));
const filled = (r: Row) => Object.entries(r).some(([k, v]) => k !== RESULT && v.trim() !== "");
const SAID: Record<RowStatus, string> = { add: "Will add", skip: "Already there", error: "Fix", pending: "Next round" };

export default function ListGrid({ sheetKey, title, notes, onAdded, onLogins }: {
  sheetKey: string; title: string; notes: string[]; onAdded: () => void; onLogins: (l: NewLogin[]) => void;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const { data: cols = [], isLoading } = useQuery<{ key: string; header: string; required?: boolean }[]>({
    queryKey: ["setup-grid-columns", sheetKey],
    queryFn: async () => (await axiosInstance.get(`/hospital/setup-import/${sheetKey}/columns`)).data.data,
  });
  const [rows, setRows] = useState<Row[]>(() => blankRows(START_ROWS));
  // What the server said about each row, by grid index; cleared when the row changes.
  const [results, setResults] = useState<Record<number, RowResult>>({});
  const [busy, setBusy] = useState<"" | "check" | "add">("");
  const [showNotes, setShowNotes] = useState(false);

  const used = rows.reduce((last, r, i) => (filled(r) ? i + 1 : last), 0);
  const sent = rows.slice(0, used);
  const counts = Object.values(results).reduce((c, r) => ({ ...c, [r.status]: (c[r.status] ?? 0) + 1 }), {} as Partial<Record<RowStatus, number>>);
  const withNotes = Object.values(results).filter((r) => r.status === "add" && r.messages.length > 0).length;

  const columns: SheetColumn[] = [
    { key: RESULT, label: "Check", width: 260 },
    ...cols.map((c) => ({ key: c.key, label: c.required ? `${c.header} *` : c.header, width: Math.min(240, Math.max(110, c.header.length * 8 + 24)), editable: true })),
  ];
  const resultText = (i: number) => {
    const r = results[i];
    if (!r) return "";
    // A row that will be added can still carry notes (a manager not found, no bed category):
    // they were dropped here, so they went unseen.
    if (r.status === "add") return `${SAID.add}${r.details ? `: ${r.details}` : ""}${r.messages.length ? ` - Note: ${r.messages.join("; ")}` : ""}`;
    return `${SAID[r.status]}: ${r.messages.join("; ")}`;
  };

  const onChange = (changes: SheetChange[]) => {
    // A pasted header row (the column titles) is not a row to add.
    const byRow = new Map<number, SheetChange[]>();
    for (const c of changes) byRow.set(c.row, [...(byRow.get(c.row) ?? []), c]);
    const titles = new Set(cols.map((c) => c.header.trim().toLowerCase()));
    const first = Math.min(...byRow.keys());
    const head = byRow.get(first) ?? [];
    const isHeader = changes.length > 1 && head.length > 1 && head.filter((c) => titles.has(c.value.trim().toLowerCase().replace(/\s*\*$/, ""))).length >= Math.ceil(head.length / 2);
    const use = isHeader ? changes.filter((c) => c.row !== first).map((c) => ({ ...c, row: c.row - 1 })) : changes;
    setRows((all) => {
      const next = all.map((r) => ({ ...r }));
      const need = Math.max(...use.map((c) => c.row), -1) + 1;
      while (next.length < need + 5) next.push({});
      for (const c of use) if (c.col !== RESULT) next[c.row][c.col] = c.value;
      return next;
    });
    setResults((all) => {
      const next = { ...all };
      for (const c of use) delete next[c.row];
      return next;
    });
  };

  const run = async (apply: boolean): Promise<ImportResult> =>
    (await axiosInstance.post(`/hospital/setup-import/${sheetKey}/grid`, { rows: sent }, { params: { apply: apply ? 1 : 0 } })).data.data;
  const toResults = (res: ImportResult) => Object.fromEntries(res.rows.map((r) => [r.row - 2, r]));

  const check = async () => {
    setBusy("check");
    try {
      const res = await run(false);
      setResults(toResults(res));
      if (!res.rows.length) toast.info("Nothing to check - type or paste some rows first");
    } catch (e) { toast.error(getApiErrorMessage(e, "Could not check the rows")); } finally { setBusy(""); }
  };

  const add = async () => {
    setBusy("check");
    let res: ImportResult;
    try { res = await run(false); } catch (e) { toast.error(getApiErrorMessage(e, "Could not check the rows")); setBusy(""); return; }
    setResults(toResults(res));
    const n = res.counts.add;
    if (!n) { setBusy(""); toast.info(res.counts.error ? "Fix the rows marked Fix first - nothing can be added yet" : "Nothing new to add"); return; }
    const ok = await confirm({
      title: `Add ${n} to ${title}?`,
      message: `${n} row${n === 1 ? "" : "s"} will be added.${res.counts.error ? ` ${res.counts.error} with problems stay in the grid to fix.` : ""}${res.counts.skip ? ` ${res.counts.skip} already there are left as they are.` : ""}`,
      confirmText: "Add",
    });
    if (!ok) { setBusy(""); return; }
    setBusy("add");
    try {
      // Lists saved in rounds (staff) are asked again until none are left.
      let addedRows = new Set<number>();
      let last: ImportResult;
      for (let round = 0; ; round++) {
        last = await run(true);
        if (last.logins?.length) onLogins(last.logins);
        if (!last.counts.pending || round > 400) break;
      }
      // Asked once more: a row now "already there" was added by this save.
      const after = toResults(await run(false));
      addedRows = new Set(Object.entries(after).filter(([i, r]) => r.status === "skip" && res.rows.some((x) => x.row - 2 === Number(i) && x.status === "add")).map(([i]) => Number(i)));
      setRows((all) => {
        const kept = all.filter((_, i) => !addedRows.has(i));
        return kept.length < START_ROWS ? [...kept, ...blankRows(START_ROWS - kept.length)] : kept;
      });
      // Results follow their rows to their new places.
      const shift = (i: number) => i - [...addedRows].filter((a) => a < i).length;
      setResults(Object.fromEntries(Object.entries(after).filter(([i, r]) => !addedRows.has(Number(i)) && r.status !== "skip").map(([i, r]) => [shift(Number(i)), r])));
      toast.success(`${addedRows.size} added to ${title}`);
      onAdded();
    } catch (e) { toast.error(getApiErrorMessage(e, "Could not add the rows")); } finally { setBusy(""); }
  };

  return (
    <Box>
      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mb: 1 }}>
        <Typography variant="body2" sx={{ color: "text.secondary", flex: "1 1 280px" }}>
          Type in the grid, or copy rows from Excel and paste them on a cell. A header row pasted with them is left out. * = needed.
        </Typography>
        {counts.error ? <Typography variant="body2" sx={{ color: "error.main", fontWeight: 600 }}>{counts.error} to fix</Typography> : null}
        {withNotes ? <Typography variant="body2" sx={{ color: "warning.dark", fontWeight: 600 }} title="Rows that will be added but carry a note - read the Check column">{withNotes} with a note</Typography> : null}
        <Button size="small" onClick={() => { setRows(blankRows(START_ROWS)); setResults({}); }} disabled={!!busy || !used} sx={{ textTransform: "none" }} color="inherit">Clear</Button>
        <Button size="small" variant="outlined" startIcon={<PlaylistAddCheckRounded />} onClick={check} disabled={!!busy || !used} sx={{ textTransform: "none" }}>Check</Button>
        <Button size="small" variant="contained" startIcon={<AddRounded />} onClick={add} disabled={!!busy || !used} sx={{ textTransform: "none" }}>
          {busy === "add" ? "Adding..." : `Add to ${title}`}
        </Button>
      </Stack>
      {busy && <LinearProgress sx={{ mb: 1 }} />}
      <Box sx={{ border: "1px solid", borderColor: "divider", borderRadius: 2, overflow: "hidden" }}>
        {isLoading ? <LinearProgress /> : (
          <SheetGrid columns={columns} rows={rows} grow height={420}
            value={(r, col, i) => (col === RESULT ? resultText(i) : r[col] ?? "")}
            invalid={(_r, col, i) => col === RESULT && results[i]?.status === "error"}
            changed={(_r, col, i) => col === RESULT && results[i]?.status === "add"}
            onChange={onChange} />
        )}
      </Box>
      <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
        <Button size="small" onClick={() => setRows((r) => [...r, ...blankRows(20)])} sx={{ textTransform: "none" }} color="inherit">20 more rows</Button>
        {notes.length > 0 && (
          <Button size="small" onClick={() => setShowNotes((v) => !v)} endIcon={showNotes ? <ExpandLessRounded /> : <ExpandMoreRounded />} sx={{ textTransform: "none" }} color="inherit">
            How this list is read
          </Button>
        )}
      </Stack>
      <Collapse in={showNotes}>
        <Alert severity="info" sx={{ mt: 1 }}>
          <Box component="ul" sx={{ m: 0, pl: 2 }}>{notes.map((n) => <li key={n}><Typography variant="body2">{n}</Typography></li>)}</Box>
        </Alert>
      </Collapse>
    </Box>
  );
}
