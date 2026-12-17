import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Menu, MenuItem, Typography } from "@mui/material";
import { VerifiedUserRounded, AddCardRounded, BadgeRounded } from "@mui/icons-material";
import { useToast } from "@/providers/ToastContext";
import { getApiErrorMessage } from "@/utils/apiError";
import AbhaDialog, { type AbhaMode } from "./AbhaDialog";
import AbhaTypeDialog from "./AbhaTypeDialog";
import { abhaApi } from "./abhaApi";

/**
 * The patient's ABHA on their record: shown with Verified / Not verified, and
 * (for reception and admins) Add, Verify and Remove.
 */
export default function AbhaProfileRow({ patient, canEdit, onChanged }: {
  patient: { patientId: string; phone?: string | null; abhaNumber?: string | null; abhaAddress?: string | null; abhaVerifiedAt?: string | null };
  canEdit: boolean;
  onChanged: () => void;
}) {
  const toast = useToast();
  const navigate = useNavigate();
  const { data: status } = useQuery({ queryKey: ["abha-status"], queryFn: abhaApi.status, staleTime: 5 * 60_000, enabled: canEdit });
  const live = !!status?.enabled;
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [mode, setMode] = useState<AbhaMode | null>(null);
  const [typing, setTyping] = useState(false);
  const [typeError, setTypeError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const has = !!(patient.abhaNumber || patient.abhaAddress);
  const verified = !!patient.abhaVerifiedAt;

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      onChanged();
      return true;
    } catch (e) {
      toast.error(getApiErrorMessage(e, "The ABHA could not be saved."));
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!has && !canEdit) return null;

  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap", mb: 1.25 }}>
      {has ? (
        <>
          <Typography variant="body2" sx={{ fontWeight: 700 }}>ABHA</Typography>
          <Typography variant="body2" sx={{ fontFamily: "monospace", fontWeight: 600 }}>{patient.abhaNumber}</Typography>
          {patient.abhaAddress && <Typography variant="body2" sx={{ color: "text.secondary" }}>{patient.abhaAddress}</Typography>}
          {verified
            ? <Chip size="small" color="success" icon={<VerifiedUserRounded />} label="Verified" />
            : <Chip size="small" label="Not verified" />}
          {canEdit && !verified && patient.abhaNumber && (
            <Button size="small" disabled={!live || busy} onClick={() => setMode("verify")}>Verify by OTP</Button>
          )}
          {/* ABDM's card needs the patient's OTP each time: the verify step ends with "Print ABHA card". */}
          {canEdit && verified && patient.abhaNumber && (
            <Button size="small" startIcon={<BadgeRounded />} disabled={!live || busy} onClick={() => setMode("verify")}>ABHA card</Button>
          )}
          {canEdit && <Button size="small" color="inherit" disabled={busy} onClick={() => setConfirmRemove(true)}>Remove</Button>}
        </>
      ) : (
        <>
          <Button size="small" variant="outlined" startIcon={<AddCardRounded />} disabled={busy} onClick={(e) => setMenu(e.currentTarget)}>Add ABHA</Button>
          <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)}>
            <MenuItem disabled={!live} onClick={() => { setMenu(null); setMode("create"); }}>Create ABHA (Aadhaar OTP)</MenuItem>
            <MenuItem disabled={!live} onClick={() => { setMenu(null); setMode("verify"); }}>Verify existing ABHA</MenuItem>
            <MenuItem disabled={!live} onClick={() => { setMenu(null); setMode("scan"); }}>Scan ABHA card</MenuItem>
            <MenuItem onClick={() => { setMenu(null); setTypeError(null); setTyping(true); }}>Type ABHA (not verified)</MenuItem>
          </Menu>
        </>
      )}

      <AbhaDialog
        open={!!mode}
        mode={mode ?? "verify"}
        mobile={patient.phone ?? ""}
        abhaNumber={patient.abhaNumber ?? ""}
        forPatientId={patient.patientId}
        onClose={() => setMode(null)}
        onOpenExisting={(id) => { setMode(null); navigate(`/reception/patients/${id}`); }}
        onDone={async (d) => {
          setMode(null);
          await act(() => abhaApi.link(d.flowId, patient.patientId), "ABHA saved and verified.");
        }}
      />
      <AbhaTypeDialog
        open={typing}
        busy={busy}
        error={typeError}
        onClose={() => setTyping(false)}
        onSave={async (t) => {
          setBusy(true);
          setTypeError(null);
          try {
            await abhaApi.saveTyped(patient.patientId, t);
            setTyping(false);
            toast.success("ABHA saved as Not verified.");
            onChanged();
          } catch (e) {
            setTypeError(getApiErrorMessage(e, "The ABHA could not be saved."));
          } finally {
            setBusy(false);
          }
        }}
      />
      <Dialog open={confirmRemove} onClose={() => setConfirmRemove(false)}>
        <DialogTitle sx={{ fontWeight: 800 }}>Remove ABHA?</DialogTitle>
        <DialogContent>
          <Typography>The ABHA comes off this patient's record. The patient's ABHA itself is not affected. This is written to the audit log.</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmRemove(false)}>Cancel</Button>
          <Button color="error" variant="contained" disabled={busy}
            onClick={async () => { if (await act(() => abhaApi.remove(patient.patientId), "ABHA removed.")) setConfirmRemove(false); }}>Remove</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
