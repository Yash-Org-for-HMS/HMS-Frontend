import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Alert, Box, Button, Chip, Paper, Stack, Tooltip, Typography } from "@mui/material";
import { AddCardRounded, QrCodeScannerRounded, VerifiedUserRounded, KeyboardRounded, CloseRounded } from "@mui/icons-material";
import AbhaDialog, { type AbhaMode } from "./AbhaDialog";
import AbhaTypeDialog from "./AbhaTypeDialog";
import { abhaApi, type AbhaDone, type AbhaTyped } from "./abhaApi";

/**
 * The ABHA box on the new-patient form (ABDM step 3).
 * A finished ABDM flow fills the form and is saved on the patient right after
 * registration; a typed ABHA is saved the same way, as Not verified. With no
 * ABHA chosen, registration is exactly as before.
 */

export type AbhaChoice = { kind: "flow"; done: AbhaDone } | { kind: "typed"; typed: AbhaTyped } | null;

export default function AbhaPanel({ mobile, value, onChange, onOpenExisting }: {
  mobile: string;
  value: AbhaChoice;
  onChange: (c: AbhaChoice) => void;
  onOpenExisting: (patientId: string, uhidNumber: string) => void;
}) {
  const { data: status } = useQuery({ queryKey: ["abha-status"], queryFn: abhaApi.status, staleTime: 30_000 });
  const [mode, setMode] = useState<AbhaMode | null>(null);
  const [typing, setTyping] = useState(false);
  const live = !!status?.enabled;

  const shown = value?.kind === "flow" ? value.done.abha : value?.kind === "typed" ? value.typed : null;

  return (
    <Paper variant="outlined" sx={{ p: 2, borderRadius: 2, borderColor: "primary.main", borderWidth: 1.5 }}>
      <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", gap: 1, flexWrap: "wrap", mb: 1.25 }}>
        <Typography sx={{ fontWeight: 700 }}>ABHA health ID (optional)</Typography>
        {status && !live && (
          <Tooltip title={status.reason ?? ""}>
            <Chip size="small" label="ABDM off here" />
          </Tooltip>
        )}
        {live && status?.env === "sandbox" && <Chip size="small" color="warning" label="ABDM sandbox (test)" />}
      </Stack>

      {shown ? (
        <Stack direction="row" sx={{ alignItems: "center", gap: 1, flexWrap: "wrap" }}>
          <Typography sx={{ fontWeight: 600 }}>{shown.abhaNumber || shown.abhaAddress}</Typography>
          {shown.abhaNumber && shown.abhaAddress && <Typography sx={{ color: "text.secondary" }}>{shown.abhaAddress}</Typography>}
          {value?.kind === "flow"
            ? <Chip size="small" color="success" icon={<VerifiedUserRounded />} label="Verified" />
            : <Chip size="small" label="Not verified" />}
          <Button size="small" startIcon={<CloseRounded />} onClick={() => onChange(null)}>Remove</Button>
          <Box sx={{ width: "100%" }}>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>It is saved on the patient when you register.</Typography>
          </Box>
        </Stack>
      ) : (
        <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
          <Button variant="contained" size="small" startIcon={<AddCardRounded />} disabled={!live} onClick={() => setMode("create")}>Create ABHA</Button>
          <Button variant="outlined" size="small" startIcon={<VerifiedUserRounded />} disabled={!live} onClick={() => setMode("verify")}>Verify existing ABHA</Button>
          <Button variant="outlined" size="small" startIcon={<QrCodeScannerRounded />} disabled={!live} onClick={() => setMode("scan")}>Scan ABHA card</Button>
          <Button size="small" startIcon={<KeyboardRounded />} onClick={() => setTyping(true)}>Type ABHA</Button>
        </Box>
      )}
      {value?.kind === "flow" && value.done.existingPatient && (
        <Alert severity="warning" sx={{ mt: 1.5 }}>This ABHA is already on {value.done.existingPatient.name} (UHID {value.done.existingPatient.uhidNumber}).</Alert>
      )}

      <AbhaDialog
        open={!!mode}
        mode={mode ?? "create"}
        mobile={mobile}
        onClose={() => setMode(null)}
        onOpenExisting={(id, uhid) => { setMode(null); onOpenExisting(id, uhid); }}
        onDone={(done) => { setMode(null); onChange({ kind: "flow", done }); }}
      />
      <AbhaTypeDialog open={typing} onClose={() => setTyping(false)} onSave={(typed) => { setTyping(false); onChange({ kind: "typed", typed }); }} />
    </Paper>
  );
}
