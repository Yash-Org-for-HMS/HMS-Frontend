import { useState } from "react";
import { Box, Typography, Button, Dialog, DialogTitle, DialogContent, DialogActions, TextField, Alert } from "@mui/material";

/** The bar under a list with unsaved changes. */
export function SaveBar({ count, onUndo, onSave }: { count: number; onUndo: () => void; onSave: () => void }) {
  if (!count) return null;
  return (
    <Box sx={{ position: "sticky", bottom: 0, display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center", px: 2, py: 1.25, bgcolor: "rgba(245, 158, 11, 0.14)", borderTop: "1px solid", borderColor: "divider" }}>
      <Typography sx={{ fontWeight: 700, flex: "1 1 200px" }}>{count} change{count === 1 ? "" : "s"} not saved yet</Typography>
      <Button onClick={onUndo} sx={{ textTransform: "none" }} color="inherit">Undo all</Button>
      <Button variant="contained" onClick={onSave} sx={{ textTransform: "none" }}>Save changes</Button>
    </Box>
  );
}

/** Lists what will change and asks one reason for all of it. `onSave` throws to keep the dialog open. */
export function ReasonDialog({ title, lines, note, onClose, onSave }: {
  title: string; lines: string[]; note?: string; onClose: () => void; onSave: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    if (reason.trim().length < 3) { setError("Write why the prices are changing"); return; }
    setBusy(true); setError("");
    try { await onSave(reason.trim()); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent dividers>
        <Box component="ul" sx={{ m: 0, pl: 2.5, mb: 2, maxHeight: 220, overflow: "auto" }}>
          {lines.map((l) => <li key={l}><Typography variant="body2">{l}</Typography></li>)}
        </Box>
        <TextField label="Why are the prices changing?" value={reason} onChange={(e) => setReason(e.target.value)} fullWidth autoFocus placeholder="e.g. Annual price revision" />
        {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
        <Alert severity="info" sx={{ mt: 2 }}>{note ?? "New prices apply to bills made from now on. Bills already made never change."}</Alert>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy} color="inherit">Cancel</Button>
        <Button variant="contained" onClick={save} disabled={busy}>{busy ? "Saving..." : "Save"}</Button>
      </DialogActions>
    </Dialog>
  );
}
