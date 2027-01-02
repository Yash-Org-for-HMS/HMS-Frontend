import { useState } from "react";
import { Box, Typography, Button, Dialog, DialogTitle, DialogContent, DialogActions, TextField, MenuItem, Alert, FormControlLabel, Checkbox } from "@mui/material";
import { axiosInstance } from "@/api/axios";
import { getApiErrorMessage } from "@/utils/apiError";
import { type Item, num } from "./types";

/**
 * A list's own GST rate. New charges added to the list start at it; "also
 * change" moves every charge already in the list to it now (room rent is left
 * alone - it is priced in the bed tariffs). Bills keep each charge's own rate.
 */
const RATES = [0, 5, 12, 18, 28];

export default function CategoryGstDialog({ categoryId, categoryName, current, items, onClose, onSaved }: {
  categoryId: string; categoryName: string; current: number | null; items: Pick<Item, "isActive" | "itemType" | "taxPercent">[]; onClose: () => void; onSaved: (msg: string) => void;
}) {
  const [rate, setRate] = useState(current == null ? "" : String(current));
  const [apply, setApply] = useState(true);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const priced = items.filter((i) => i.isActive && i.itemType !== "BED");
  const differ = rate === "" ? 0 : priced.filter((i) => num(i.taxPercent) !== Number(rate)).length;

  const save = async () => {
    if (reason.trim().length < 3) { setError("Write why the GST is changing"); return; }
    setBusy(true); setError("");
    try {
      const r = await axiosInstance.put(`/hospital/soc/categories/${categoryId}/gst`, { taxPercent: rate === "" ? null : Number(rate), applyToItems: apply && rate !== "", reason: reason.trim() });
      const n = r.data.data?.itemsChanged ?? 0;
      onSaved(rate === "" ? `${categoryName}: GST rate cleared` : `${categoryName}: GST ${rate}%${n ? `, ${n} charge${n === 1 ? "" : "s"} changed` : ""}`);
    } catch (e) { setError(getApiErrorMessage(e, "Couldn't save the GST rate")); } finally { setBusy(false); }
  };

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>GST for {categoryName}</DialogTitle>
      <DialogContent dividers>
        <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>New charges added to this list start at this rate. GST is added on top of the price.</Typography>
        <TextField select fullWidth label="GST rate" value={rate} onChange={(e) => setRate(e.target.value)}>
          <MenuItem value="">Not set (new charges start at 0%)</MenuItem>
          {[...new Set([...RATES, ...(current != null ? [current] : [])])].sort((a, b) => a - b).map((g) => <MenuItem key={g} value={String(g)}>{g}%</MenuItem>)}
        </TextField>
        {rate !== "" && (
          <Box sx={{ mt: 1.5 }}>
            <FormControlLabel control={<Checkbox checked={apply} onChange={(e) => setApply(e.target.checked)} />}
              label={differ ? `Also change the ${differ} charge${differ === 1 ? "" : "s"} in this list that are not at ${rate}%` : `Every charge in this list is already at ${rate}%`} disabled={!differ} />
            {apply && differ > 0 && <Typography variant="caption" sx={{ display: "block", color: "text.secondary", ml: 4 }}>Room rent is left alone. You can still set a different rate on one charge afterwards.</Typography>}
          </Box>
        )}
        <TextField label="Why is the GST changing?" value={reason} onChange={(e) => setReason(e.target.value)} fullWidth sx={{ mt: 2 }} placeholder="e.g. GST notification" />
        {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
        <Alert severity="info" sx={{ mt: 2 }}>Applies to bills made from now on. Bills already made never change.</Alert>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy} color="inherit">Cancel</Button>
        <Button variant="contained" onClick={save} disabled={busy}>{busy ? "Saving..." : "Save"}</Button>
      </DialogActions>
    </Dialog>
  );
}
