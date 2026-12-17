import { useState } from "react";
import { Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField } from "@mui/material";
import type { AbhaTyped } from "./abhaApi";

/**
 * An ABHA typed by hand (ABDM down, or the patient only shows the card).
 * Saved as "Not verified"; it can be verified by OTP later.
 */
interface Props {
  open: boolean;
  onClose: () => void;
  onSave: (t: AbhaTyped) => void;
  error?: string | null;
  busy?: boolean;
}

/** Mounted fresh on every opening, so nothing typed earlier carries over. */
export default function AbhaTypeDialog(props: Props) {
  return (
    <Dialog open={props.open} onClose={props.busy ? undefined : props.onClose} fullWidth maxWidth="xs">
      {props.open && <AbhaTypeBody {...props} />}
    </Dialog>
  );
}

function AbhaTypeBody({ onClose, onSave, error, busy = false }: Props) {
  const [num, setNum] = useState("");
  const [addr, setAddr] = useState("");

  const digits = num.replace(/\D/g, "");
  const numOk = !num.trim() || digits.length === 14;
  const addrOk = !addr.trim() || /^[a-z0-9][a-z0-9._]{2,49}@[a-z]{2,20}$/i.test(addr.trim());
  const ok = (num.trim() || addr.trim()) && numOk && addrOk;

  return (
    <>
      <DialogTitle sx={{ fontWeight: 800, fontSize: 18, py: 1.5 }}>Type ABHA</DialogTitle>
      <DialogContent dividers sx={{ py: 2, "& .MuiFormHelperText-root": { fontSize: 12, mx: 0.5 } }}>
        <Stack spacing={1.75}>
          <Alert severity="info">Saved as Not verified. Verify it by OTP when ABDM is available.</Alert>
          {error && <Alert severity="error">{error}</Alert>}
          <TextField size="small" label="ABHA number" value={num} autoFocus fullWidth onChange={(e) => setNum(e.target.value.replace(/[^\d\s-]/g, "").slice(0, 17))}
            error={!numOk} helperText={numOk ? "14 digits, like 91-1234-5678-9012" : "An ABHA number has 14 digits"} slotProps={{ htmlInput: { inputMode: "numeric" } }} />
          <TextField size="small" label="ABHA address (optional)" value={addr} fullWidth onChange={(e) => setAddr(e.target.value.trim())}
            error={!addrOk} helperText={addrOk ? "Like name@abdm" : "An ABHA address looks like name@abdm"} />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 1.5 }}>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="contained" disabled={!ok || busy} onClick={() => onSave({ abhaNumber: num.trim(), abhaAddress: addr.trim().toLowerCase() })}
          startIcon={busy ? <CircularProgress size={16} color="inherit" /> : undefined}>Save</Button>
      </DialogActions>
    </>
  );
}
