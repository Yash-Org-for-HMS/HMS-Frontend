import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Box, Typography, Button, Dialog, DialogTitle, DialogContent, DialogActions, TextField, Alert, Table, TableHead,
  TableRow, TableCell, TableBody, TableContainer,
} from "@mui/material";
import { DownloadRounded, UploadFileRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { getApiErrorMessage } from "@/utils/apiError";
import { HEAD } from "./types";

/**
 * Prices in Excel: download the whole list, change prices in Excel, upload it.
 * The upload first shows every change (old -> new) and every row with a mistake;
 * nothing is saved until "Save" with a reason. Group prices only - room rent,
 * special prices and branch prices stay on the page.
 */
type Change = { sheet: string; id: string; name: string; what: string; from: string; to: string };
type RowError = { sheet: string; row: number; name: string; message: string };
type Preview = { changes: Change[]; errors: RowError[] };
type Result = { saved: number; failed?: { name: string; message: string }; errors: RowError[] };

export default function ExcelDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const download = async () => {
    setBusy(true); setError("");
    try {
      const res = await axiosInstance.get("/hospital/soc/price-book/export", { responseType: "blob" });
      const url = URL.createObjectURL(res.data as Blob);
      const a = document.createElement("a");
      a.href = url; a.download = `price-book-${new Date().toISOString().slice(0, 10)}.xlsx`; a.click();
      URL.revokeObjectURL(url);
    } catch (e) { setError(getApiErrorMessage(e, "Couldn't download the prices")); } finally { setBusy(false); }
  };
  const send = async (f: File, apply: boolean) => {
    const fd = new FormData();
    fd.append("file", f);
    if (apply) { fd.append("apply", "1"); fd.append("reason", reason.trim()); }
    return (await axiosInstance.post(`/hospital/soc/price-book/import${apply ? "?apply=1" : ""}`, fd, { headers: { "Content-Type": "multipart/form-data" } })).data.data;
  };
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setFile(f); setPreview(null); setResult(null); setError(""); setBusy(true);
    try { setPreview(await send(f, false)); } catch (e) { setError(getApiErrorMessage(e, "Couldn't read this file")); } finally { setBusy(false); }
  };
  const apply = async () => {
    if (!file) return;
    if (reason.trim().length < 3) { setError("Write why the prices are changing"); return; }
    setBusy(true); setError("");
    try {
      setResult(await send(file, true));
      for (const k of ["price-book-items", "price-book-doctors", "price-book-medicines", "price-book-vaccines"]) qc.invalidateQueries({ queryKey: [k] });
    } catch (e) { setError(getApiErrorMessage(e, "Couldn't save the prices")); } finally { setBusy(false); }
  };

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="md" fullWidth>
      <DialogTitle>Prices in Excel</DialogTitle>
      <DialogContent dividers>
        {!preview && !result && (
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 2 }}>
            <Box sx={{ border: "1px solid", borderColor: "divider", borderRadius: 2, p: 2 }}>
              <Typography sx={{ fontWeight: 700 }}>1. Download</Typography>
              <Typography variant="body2" sx={{ color: "text.secondary", my: 1 }}>Services, doctor fees, medicines and vaccines - one sheet each. Change prices in the coloured columns.</Typography>
              <Button variant="outlined" startIcon={<DownloadRounded />} onClick={download} disabled={busy} sx={{ textTransform: "none" }}>Download prices</Button>
            </Box>
            <Box sx={{ border: "1px solid", borderColor: "divider", borderRadius: 2, p: 2 }}>
              <Typography sx={{ fontWeight: 700 }}>2. Upload it back</Typography>
              <Typography variant="body2" sx={{ color: "text.secondary", my: 1 }}>You will see every change before anything is saved.</Typography>
              <Button variant="contained" component="label" startIcon={<UploadFileRounded />} disabled={busy} sx={{ textTransform: "none" }}>
                {busy ? "Reading..." : "Upload file"}
                <input hidden type="file" accept=".xlsx" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
              </Button>
            </Box>
            <Alert severity="info" sx={{ gridColumn: "1 / -1" }}>Room rent, special prices (room class, insurer / TPA) and branch prices are changed on the page, not in Excel.</Alert>
          </Box>
        )}

        {preview && !result && (
          <>
            <Typography sx={{ fontWeight: 700, mb: 1 }}>
              {preview.changes.length ? `${preview.changes.length} price${preview.changes.length === 1 ? "" : "s"} will change` : "Nothing to change - every price in the file is already the same."}
              <Typography component="span" variant="body2" sx={{ color: "text.secondary", ml: 1 }}>{file?.name}</Typography>
            </Typography>
            {preview.changes.length > 0 && (
              <TableContainer sx={{ maxHeight: 320, border: "1px solid", borderColor: "divider", borderRadius: 2 }}>
                <Table size="small" stickyHeader>
                  <TableHead><TableRow>
                    <TableCell sx={HEAD}>List</TableCell><TableCell sx={HEAD}>Name</TableCell><TableCell sx={HEAD}>What</TableCell>
                    <TableCell align="right" sx={HEAD}>Now</TableCell><TableCell align="right" sx={HEAD}>New</TableCell>
                  </TableRow></TableHead>
                  <TableBody>
                    {preview.changes.map((c) => (
                      <TableRow key={`${c.id}${c.what}`}>
                        <TableCell sx={{ color: "text.secondary" }}>{c.sheet}</TableCell><TableCell>{c.name}</TableCell><TableCell>{c.what}</TableCell>
                        <TableCell align="right" sx={{ color: "text.secondary" }}>{c.from}</TableCell><TableCell align="right" sx={{ fontWeight: 700 }}>{c.to}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
            <Errors errors={preview.errors} />
            {preview.changes.length > 0 && (
              <TextField label="Why are the prices changing?" value={reason} onChange={(e) => setReason(e.target.value)} fullWidth sx={{ mt: 2 }} placeholder="e.g. Annual price revision"
                helperText="Kept with every change. New prices apply to bills made from now on; bills already made never change." />
            )}
          </>
        )}

        {result && (
          <>
            <Alert severity={result.failed ? "warning" : "success"}>
              {result.saved} row{result.saved === 1 ? "" : "s"} saved.{result.failed ? ` Stopped at ${result.failed.name}: ${result.failed.message}. Upload the same file again to finish - rows already saved are skipped.` : ""}
            </Alert>
            <Errors errors={result.errors} />
          </>
        )}
        {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      </DialogContent>
      <DialogActions>
        {preview && !result && <Button onClick={() => { setPreview(null); setFile(null); }} disabled={busy} color="inherit">Choose another file</Button>}
        <Box sx={{ flex: 1 }} />
        <Button onClick={onClose} disabled={busy} color="inherit">{result ? "Done" : "Cancel"}</Button>
        {preview && !result && preview.changes.length > 0 && (
          <Button variant="contained" onClick={apply} disabled={busy}>{busy ? "Saving..." : `Save ${preview.changes.length} change${preview.changes.length === 1 ? "" : "s"}`}</Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

function Errors({ errors }: { errors: RowError[] }) {
  if (!errors.length) return null;
  return (
    <Alert severity="warning" sx={{ mt: 2 }}>
      <b>{errors.length} row{errors.length === 1 ? "" : "s"} left out</b> (fix them in the file and upload again):
      <Box component="ul" sx={{ m: 0, pl: 2.5, maxHeight: 140, overflow: "auto" }}>
        {errors.map((e) => <li key={`${e.sheet}${e.row}`}>{e.sheet}, row {e.row}{e.name ? ` (${e.name})` : ""}: {e.message}</li>)}
      </Box>
    </Alert>
  );
}
