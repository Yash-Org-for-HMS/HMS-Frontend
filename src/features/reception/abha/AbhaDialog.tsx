import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Alert, Box, Button, Checkbox, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControlLabel, Paper, Radio, RadioGroup, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from "@mui/material";
import { CheckCircleRounded, PrintRounded } from "@mui/icons-material";
import { getApiErrorMessage } from "@/utils/apiError";
import { abhaApi, abhaNumberFromScan, printAbhaCard, type AbhaDetails, type AbhaDone, type AbhaStep } from "./abhaApi";

/**
 * One dialog for the three ways to get a patient's ABHA:
 *   create  - Aadhaar OTP (consent first), then mobile and address as ABDM asks
 *   verify  - find by ABHA number or mobile, confirm by OTP
 *   scan    - read the ABHA card QR with the desk scanner, then verify by OTP
 * It ends with the ABHA's details; the caller saves it on a patient.
 */

export type AbhaMode = "create" | "verify" | "scan";

type Stage =
  | "consent" | "aadhaarOtp" | "mobileOtp" | "address"
  | "find" | "otp" | "choose"
  | "scan" | "done";

interface Props {
  open: boolean;
  mode: AbhaMode;
  /** Mobile already typed on the form, offered for the ABHA. */
  mobile?: string;
  /** ABHA number to verify (patient record with a typed ABHA). */
  abhaNumber?: string;
  onClose: () => void;
  onDone: (d: AbhaDone) => void;
  /** When the ABHA is already on a patient: open that record instead. */
  onOpenExisting?: (patientId: string, uhidNumber: string) => void;
  /** Opened from this patient's record: the ABHA being on this patient is not a clash. */
  forPatientId?: string;
}

const otpOk = (s: string) => /^\d{6}$/.test(s);

function Details({ a }: { a: AbhaDetails }) {
  const g = a.gender === "M" ? "Male" : a.gender === "F" ? "Female" : a.gender === "O" ? "Other" : null;
  const rows: Array<[string, string | null]> = [
    ["Name", [a.firstName, a.lastName].filter(Boolean).join(" ") || null],
    ["Gender", g],
    ["Date of birth", a.dateOfBirth ? a.dateOfBirth.split("-").reverse().join("/") : a.yearOfBirth ? String(a.yearOfBirth) : null],
    ["ABHA number", a.abhaNumber],
    ["ABHA address", a.abhaAddress],
    ["Mobile", a.mobile],
    ["Address", [a.address, a.district, a.state, a.pincode].filter(Boolean).join(", ") || null],
  ];
  return (
    <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 1, color: "success.main" }}>
        <CheckCircleRounded fontSize="small" />
        <Typography sx={{ fontWeight: 700 }}>Verified with ABDM</Typography>
      </Stack>
      {rows.filter(([, v]) => v).map(([k, v]) => (
        <Box key={k} sx={{ display: "grid", gridTemplateColumns: "120px minmax(0,1fr)", gap: 1, py: 0.25 }}>
          <Typography variant="body2" sx={{ color: "text.secondary" }}>{k}</Typography>
          <Typography variant="body2" sx={{ fontWeight: 600, wordBreak: "break-word" }}>{v}</Typography>
        </Box>
      ))}
    </Paper>
  );
}

/** Mounted fresh on every opening, so nothing from an earlier patient carries over. */
export default function AbhaDialog(props: Props) {
  return (
    <Dialog open={props.open} onClose={props.onClose} fullWidth maxWidth="sm">
      {props.open && <AbhaDialogBody {...props} />}
    </Dialog>
  );
}

function AbhaDialogBody({ mode, mobile = "", abhaNumber = "", onClose, onDone, onOpenExisting, forPatientId }: Props) {
  const [stage, setStage] = useState<Stage>(mode === "create" ? "consent" : mode === "scan" ? "scan" : "find");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [flow, setFlow] = useState<AbhaStep | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [aadhaar, setAadhaar] = useState("");
  const [otp, setOtp] = useState("");
  const [mob, setMob] = useState(mobile.replace(/\D/g, "").slice(-10));
  const [address, setAddress] = useState("");
  const [by, setBy] = useState<"abha-number" | "mobile">("abha-number");
  const [value, setValue] = useState(abhaNumber);
  const [otpVia, setOtpVia] = useState<"mobile" | "aadhaar">("mobile");
  const [picked, setPicked] = useState("");
  const [scanText, setScanText] = useState("");

  const { data: consent } = useQuery({ queryKey: ["abha-consent"], queryFn: abhaApi.consent, enabled: mode === "create", staleTime: Infinity });


  const run = async (fn: () => Promise<AbhaStep>) => {
    setBusy(true);
    setError(null);
    try {
      const s = await fn();
      setFlow(s);
      setOtp("");
      setInfo(s.message ?? null);
      const next: Record<AbhaStep["step"], Stage> = {
        AADHAAR_OTP: "aadhaarOtp", MOBILE_OTP: mode === "create" ? "mobileOtp" : "otp", ADDRESS: "address",
        NUMBER_OTP: "otp", NUMBER_OTP_AADHAAR: "otp", CHOOSE: "choose", DONE: "done",
      };
      setStage(next[s.step]);
      if (s.step === "ADDRESS" && s.suggestions?.[0]) setAddress(s.suggestions[0]);
    } catch (e) {
      setError(getApiErrorMessage(e, "ABDM could not complete this step. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  const kind: "create" | "verify" = mode === "create" ? "create" : "verify";
  const flowId = flow?.flowId ?? "";
  // Another patient already holds this ABHA (this patient holding it is fine).
  const clash = flow?.existingPatient && flow.existingPatient.patientId !== forPatientId ? flow.existingPatient : null;
  const [printing, setPrinting] = useState(false);

  const printCard = async () => {
    setPrinting(true);
    setError(null);
    try {
      if (!printAbhaCard(await abhaApi.card(flowId))) setError("ABDM sent the card in a form we cannot print.");
    } catch (e) {
      setError(getApiErrorMessage(e, "Could not get the ABHA card from ABDM. Please try again."));
    } finally {
      setPrinting(false);
    }
  };

  const startVerify = (byWhat: "abha-number" | "mobile", v: string) => run(() => abhaApi.verifyStart(byWhat, v, otpVia));

  const primary: Record<Stage, { label: string; ok: boolean; go: () => void }> = {
    consent: { label: "Send OTP", ok: agreed && /^\d{12}$/.test(aadhaar.replace(/\s/g, "")) && !!consent, go: () => run(() => abhaApi.createStart(aadhaar.replace(/\s/g, ""), consent!.version)) },
    aadhaarOtp: { label: "Create ABHA", ok: otpOk(otp) && /^\d{10}$/.test(mob), go: () => run(() => abhaApi.createOtp(flowId, otp, mob)) },
    mobileOtp: { label: "Confirm mobile", ok: otpOk(otp), go: () => run(() => abhaApi.createMobileOtp(flowId, otp)) },
    address: { label: "Save ABHA address", ok: /^[a-z0-9][a-z0-9._]{3,31}$/i.test(address.replace(/@.*$/, "")), go: () => run(() => abhaApi.createAddress(flowId, address)) },
    find: { label: "Send OTP", ok: by === "mobile" ? /^\d{10}$/.test(value.replace(/\D/g, "").slice(-10)) : /^\d{14}$/.test(value.replace(/\D/g, "")), go: () => startVerify(by, value) },
    otp: { label: "Verify", ok: otpOk(otp), go: () => run(() => abhaApi.verifyOtp(flowId, otp)) },
    choose: { label: "Use this ABHA", ok: !!picked, go: () => run(() => abhaApi.verifyChoose(flowId, picked)) },
    scan: { label: "Send OTP", ok: !!abhaNumberFromScan(scanText), go: () => startVerify("abha-number", abhaNumberFromScan(scanText)!) },
    done: clash && onOpenExisting
      ? { label: "Open that patient", ok: true, go: () => onOpenExisting(clash.patientId, clash.uhidNumber) }
      : {
          label: forPatientId ? "Save on this patient" : "Use these details", ok: !!flow?.abha,
          go: () => onDone({ flowId, kind, isNew: flow?.isNew ?? null, abha: flow!.abha!, existingPatient: flow?.existingPatient ?? null }),
        },
  };
  const p = primary[stage];
  const otpField = (label: string) => (
    <TextField label={label} value={otp} autoFocus fullWidth onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
      slotProps={{ htmlInput: { inputMode: "numeric", autoComplete: "one-time-code" } }} />
  );

  const title = mode === "create" ? "Create ABHA" : mode === "scan" ? "Scan ABHA card" : "Verify existing ABHA";

  return (
    <>
      <DialogTitle sx={{ fontWeight: 800 }}>{title}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {error && <Alert severity="error">{error}</Alert>}
          {info && !error && stage !== "done" && <Alert severity="info">{info}</Alert>}

          {stage === "consent" && (
            <>
              <Typography variant="body2" sx={{ color: "text.secondary" }}>
                Read this to the patient, or let them read it. Aadhaar is used only for the OTP and is never saved.
              </Typography>
              <Paper variant="outlined" sx={{ p: 1.5, maxHeight: 220, overflowY: "auto", fontSize: 14, lineHeight: 1.55, bgcolor: "action.hover" }}>
                {consent ? consent.text : <CircularProgress size={18} />}
              </Paper>
              <FormControlLabel control={<Checkbox checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />}
                label="The patient has read this and agrees" />
              <TextField label="Patient's Aadhaar number" value={aadhaar} disabled={!agreed} fullWidth autoComplete="off"
                onChange={(e) => setAadhaar(e.target.value.replace(/[^\d\s]/g, "").slice(0, 14))}
                helperText="12 digits. An OTP goes to the mobile linked with this Aadhaar."
                slotProps={{ htmlInput: { inputMode: "numeric" } }} />
            </>
          )}

          {stage === "aadhaarOtp" && (
            <>
              {otpField("OTP from the Aadhaar mobile")}
              <TextField label="Mobile number for the ABHA" value={mob} fullWidth onChange={(e) => setMob(e.target.value.replace(/\D/g, "").slice(0, 10))}
                helperText="If this is not the Aadhaar mobile, ABDM sends one more OTP to it." slotProps={{ htmlInput: { inputMode: "numeric" } }} />
            </>
          )}

          {stage === "mobileOtp" && otpField(`OTP sent to ${mob}`)}

          {stage === "address" && (
            <>
              <Typography variant="body2">The ABHA number is made. Now pick the patient's ABHA address (a short name for the ABHA).</Typography>
              {!!flow?.suggestions?.length && (
                <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
                  {flow.suggestions.map((s) => (
                    <Chip key={s} label={s} clickable color={address === s ? "primary" : "default"} onClick={() => setAddress(s)} />
                  ))}
                </Box>
              )}
              <TextField label="ABHA address" value={address} fullWidth onChange={(e) => setAddress(e.target.value.trim().toLowerCase())}
                helperText="4 to 32 letters, numbers, dots or underscores." />
            </>
          )}

          {stage === "find" && (
            <>
              <ToggleButtonGroup exclusive value={by} size="small" onChange={(_, v) => v && (setBy(v), setValue(v === "mobile" ? mob : abhaNumber))}>
                <ToggleButton value="abha-number">By ABHA number</ToggleButton>
                <ToggleButton value="mobile">By mobile</ToggleButton>
              </ToggleButtonGroup>
              <TextField label={by === "mobile" ? "Mobile number" : "ABHA number"} value={value} autoFocus fullWidth
                onChange={(e) => setValue(e.target.value.replace(/[^\d\s-]/g, "").slice(0, 17))}
                helperText={by === "mobile" ? "ABDM lists the ABHAs on this mobile; the patient picks theirs." : "14 digits, like 91-1234-5678-9012."}
                slotProps={{ htmlInput: { inputMode: "numeric" } }} />
              {by === "abha-number" && (
                <RadioGroup row value={otpVia} onChange={(e) => setOtpVia(e.target.value as "mobile" | "aadhaar")}>
                  <FormControlLabel value="mobile" control={<Radio size="small" />} label="OTP to the ABHA mobile" />
                  <FormControlLabel value="aadhaar" control={<Radio size="small" />} label="OTP to the Aadhaar mobile" />
                </RadioGroup>
              )}
            </>
          )}

          {stage === "scan" && (
            <>
              <Typography variant="body2">Click the box below, then scan the QR on the patient's ABHA card with the desk scanner.</Typography>
              <TextField label="Scanned card" value={scanText} autoFocus fullWidth multiline minRows={2}
                onChange={(e) => setScanText(e.target.value)}
                helperText={scanText ? (abhaNumberFromScan(scanText) ? `ABHA number found: ${abhaNumberFromScan(scanText)}` : "No ABHA number found in this scan.") : " "} />
              <RadioGroup row value={otpVia} onChange={(e) => setOtpVia(e.target.value as "mobile" | "aadhaar")}>
                <FormControlLabel value="mobile" control={<Radio size="small" />} label="OTP to the ABHA mobile" />
                <FormControlLabel value="aadhaar" control={<Radio size="small" />} label="OTP to the Aadhaar mobile" />
              </RadioGroup>
            </>
          )}

          {stage === "otp" && otpField("OTP sent to the patient")}

          {stage === "choose" && (
            <RadioGroup value={picked} onChange={(e) => setPicked(e.target.value)}>
              {(flow?.accounts ?? []).map((a) => (
                <FormControlLabel key={a.abhaNumber} value={a.abhaNumber} control={<Radio />}
                  label={<Box><Typography sx={{ fontWeight: 600 }}>{a.name || "No name"}</Typography><Typography variant="body2" sx={{ color: "text.secondary" }}>{a.abhaNumber}{a.abhaAddress ? ` - ${a.abhaAddress}` : ""}</Typography></Box>} />
              ))}
            </RadioGroup>
          )}

          {stage === "done" && flow?.abha && (
            <>
              {flow.isNew === false && mode === "create" && <Alert severity="info">This Aadhaar already had an ABHA. ABDM returned it, so no new one was made.</Alert>}
              {clash && (
                <Alert severity="warning">
                  This ABHA is already on {clash.name} (UHID {clash.uhidNumber}). Open that record instead of making a new one.
                </Alert>
              )}
              <Details a={flow.abha} />
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 1.5 }}>
        {stage === "done" && flow?.abha && (
          <Button startIcon={printing ? <CircularProgress size={16} color="inherit" /> : <PrintRounded />} disabled={busy || printing} onClick={printCard} sx={{ mr: "auto" }}>
            Print ABHA card
          </Button>
        )}
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="contained" onClick={p.go} disabled={!p.ok || busy} startIcon={busy ? <CircularProgress size={16} color="inherit" /> : undefined}>
          {p.label}
        </Button>
      </DialogActions>
    </>
  );
}
