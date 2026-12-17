import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Alert, Box, Button, ButtonBase, Chip, Link, Paper, Stack, Tooltip, Typography } from "@mui/material";
import { AddCardRounded, QrCodeScannerRounded, VerifiedUserRounded, CloseRounded, CheckCircleRounded, EditRounded } from "@mui/icons-material";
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

export default function AbhaPanel({ mobile, value, onChange, onOpenExisting, stacked = false }: {
  mobile: string;
  /** Tiles one under another (narrow side panel). */
  stacked?: boolean;
  value: AbhaChoice;
  onChange: (c: AbhaChoice) => void;
  onOpenExisting: (patientId: string, uhidNumber: string) => void;
}) {
  const { data: status } = useQuery({ queryKey: ["abha-status"], queryFn: abhaApi.status, staleTime: 30_000 });
  const [mode, setMode] = useState<AbhaMode | null>(null);
  const [typing, setTyping] = useState(false);
  const live = !!status?.enabled;

  const shown = value?.kind === "flow" ? value.done.abha : value?.kind === "typed" ? value.typed : null;

  const name = value?.kind === "flow" ? [value.done.abha.firstName, value.done.abha.lastName].filter(Boolean).join(" ") : "";

  return (
    <Box>
      <Stack direction="row" sx={{ alignItems: "center", gap: 1, mb: 1.25 }}>
        <Typography variant="body2" sx={{ fontWeight: 700 }}>
          ABHA health ID <Box component="span" sx={{ color: "text.secondary", fontWeight: 400 }}>(optional)</Box>
        </Typography>
        <Box sx={{ flex: 1 }} />
        {status && !live && (
          <Tooltip title={status.reason ?? ""}>
            <Chip size="small" label="ABDM off here" />
          </Tooltip>
        )}
        {live && status?.env === "sandbox" && <Chip size="small" color="warning" variant="outlined" label="Sandbox" />}
      </Stack>
      {!shown && !stacked && (
        <Typography variant="caption" sx={{ display: "block", color: "text.secondary", mt: -0.75, mb: 1.25 }}>
          Start here if the patient has Aadhaar or an ABHA: it fills name, date of birth, gender, mobile and address.
        </Typography>
      )}

      {shown ? (
        <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 2, borderColor: value?.kind === "flow" ? "success.light" : "divider", bgcolor: value?.kind === "flow" ? "rgba(22,163,74,0.04)" : "background.paper" }}>
          <Stack direction="row" sx={{ alignItems: "center", gap: 1.5, flexWrap: "wrap" }}>
            <Box sx={{ width: 36, height: 36, borderRadius: "50%", display: "grid", placeItems: "center", bgcolor: value?.kind === "flow" ? "success.main" : "action.selected", color: value?.kind === "flow" ? "#fff" : "text.secondary" }}>
              {value?.kind === "flow" ? <CheckCircleRounded fontSize="small" /> : <EditRounded fontSize="small" />}
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="body2" sx={{ fontWeight: 700 }}>
                {name || shown.abhaNumber || shown.abhaAddress}
                {name && shown.abhaNumber && <Box component="span" sx={{ fontWeight: 600, color: "text.secondary", ml: 1.5 }}>{shown.abhaNumber}</Box>}
              </Typography>
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                {shown.abhaAddress && (name || shown.abhaNumber) ? `${shown.abhaAddress} - ` : ""}Saved on the patient when you register.
              </Typography>
            </Box>
            {value?.kind === "flow"
              ? <Chip size="small" color="success" label="Verified" sx={{ fontWeight: 700 }} />
              : <Chip size="small" label="Not verified" />}
            <Box sx={{ flex: 1 }} />
            <Button size="small" onClick={() => (value?.kind === "typed" ? setTyping(true) : setMode("verify"))} disabled={value?.kind === "flow" && !live}>Change</Button>
            <Button size="small" color="inherit" startIcon={<CloseRounded />} onClick={() => onChange(null)}>Remove</Button>
          </Stack>
        </Paper>
      ) : (
        <>
          <Box sx={{ display: "grid", gridTemplateColumns: stacked ? "1fr" : { xs: "1fr", sm: "repeat(3, minmax(0,1fr))" }, gap: stacked ? 1 : 1.25 }}>
            <Tile icon={<AddCardRounded />} title="Create ABHA" sub="New ABHA with Aadhaar OTP" disabled={!live} onClick={() => setMode("create")} />
            <Tile icon={<VerifiedUserRounded />} title="Verify existing" sub="By ABHA number, address, Aadhaar or mobile" disabled={!live} onClick={() => setMode("verify")} />
            <Tile icon={<QrCodeScannerRounded />} title="Scan ABHA card" sub="Read the card's QR with the scanner" disabled={!live} onClick={() => setMode("scan")} />
          </Box>
          <Typography variant="caption" sx={{ display: "block", mt: 1, color: "text.secondary" }}>
            Have the number but cannot verify now?{" "}
            <Link component="button" type="button" variant="caption" onClick={() => setTyping(true)} sx={{ fontWeight: 600, verticalAlign: "baseline" }}>Type it</Link>
          </Typography>
        </>
      )}
      {value?.kind === "flow" && value.done.existingPatient && (
        <Alert severity="warning" sx={{ mt: 1, py: 0 }}>This ABHA is already on {value.done.existingPatient.name} (UHID {value.done.existingPatient.uhidNumber}).</Alert>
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
    </Box>
  );
}

/** One way to get the ABHA: a white tile with an icon, a title and one line on what it does. */
function Tile({ icon, title, sub, disabled, onClick }: { icon: ReactNode; title: string; sub: string; disabled: boolean; onClick: () => void }) {
  return (
    <ButtonBase
      onClick={onClick}
      disabled={disabled}
      sx={{
        display: "flex", alignItems: "flex-start", justifyContent: "flex-start", gap: 1.25, p: 1.5, borderRadius: 2, textAlign: "left", width: "100%",
        border: "1px solid", borderColor: "divider", bgcolor: "background.paper",
        transition: "border-color .15s, box-shadow .15s",
        "&:hover": { borderColor: "primary.main", boxShadow: "0 2px 8px rgba(6,182,212,0.12)" },
        "&:focus-visible": { borderColor: "primary.main", boxShadow: "0 0 0 3px rgba(6,182,212,0.18)" },
        "&.Mui-disabled": { opacity: 0.55 },
      }}
    >
      <Box sx={{ width: 36, height: 36, flex: "none", borderRadius: 1.5, display: "grid", placeItems: "center", bgcolor: "rgba(6,182,212,0.1)", color: "primary.main" }}>
        {icon}
      </Box>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 700, color: "text.primary" }}>{title}</Typography>
        <Typography variant="caption" sx={{ color: "text.secondary", lineHeight: 1.35, display: "block" }}>{sub}</Typography>
      </Box>
    </ButtonBase>
  );
}
