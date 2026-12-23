import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Alert, Box, Button, ButtonBase, Checkbox, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControlLabel, IconButton, InputAdornment, Paper, Radio, RadioGroup, Stack, Step, StepLabel, Stepper, TextField, Typography,
} from "@mui/material";
import {
  AddCardRounded, AlternateEmailRounded, BadgeRounded, CheckCircleRounded, CloseRounded, DownloadRounded, FingerprintRounded,
  NumbersRounded, PhoneAndroidRounded, PrintRounded, QrCodeScannerRounded, VerifiedUserRounded, VisibilityOffRounded, VisibilityRounded,
} from "@mui/icons-material";
import { getApiErrorMessage } from "@/utils/apiError";
import { abhaApi, abhaNumberFromScan, printAbhaCard, type AbhaDetails, type AbhaDone, type AbhaFindBy, type AbhaStep } from "./abhaApi";

/**
 * One dialog for the three ways to get a patient's ABHA:
 *   create  - Aadhaar OTP (consent first), then mobile and address as ABDM asks
 *   verify  - find by ABHA number, ABHA address, Aadhaar or mobile, confirm by OTP
 * A verified ABHA's mobile can be changed here too (ABDM test PROF_ABHA_601).
 *   scan    - read the ABHA card QR with the desk scanner, then verify by OTP
 * It ends with the ABHA's details; the caller saves it on a patient.
 */

export type AbhaMode = "create" | "verify" | "scan";

type Stage =
  | "consent" | "aadhaarOtp" | "mobileOtp" | "address"
  | "find" | "otp" | "choose"
  | "scan" | "done" | "newMobile" | "newMobileOtp";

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

/** ABDM's ABHA address rules (CRT_ABHA_112), on the part before the @. */
// Verhoeff check digit, as UIDAI uses for Aadhaar (the server checks the same).
const VH_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7], [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3], [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const VH_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4], [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7], [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];
function aadhaarLooksValid(a: string): boolean {
  if (!/^[2-9]\d{11}$/.test(a)) return false;
  let c = 0;
  [...a].reverse().forEach((ch, i) => { c = VH_D[c][VH_P[i % 8][Number(ch)]]; });
  return c === 0;
}

const ABHA_ADDRESS_RULES = "8 to 18 letters or digits. At most one dot (.) and one underscore (_), not at the start or end.";
function abhaAddressOk(name: string): boolean {
  return /^[a-z0-9][a-z0-9._]*[a-z0-9]$/.test(name) && name.length >= 8 && name.length <= 18
    && (name.match(/\./g) ?? []).length <= 1 && (name.match(/_/g) ?? []).length <= 1;
}

/**
 * Resend OTP (ABDM test CRT_ABHA_106): usable 60 seconds after an OTP went out,
 * at most twice, with the count shown. Mounted fresh for each OTP step.
 */
function ResendOtp({ flowId, onSent, onError }: { flowId: string; onSent: (msg: string) => void; onError: (msg: string) => void }) {
  const [sentAt, setSentAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [left, setLeft] = useState(2);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const wait = Math.max(0, Math.ceil((sentAt + 60_000 - now) / 1000));
  const resend = async () => {
    setBusy(true);
    try {
      const r = await abhaApi.resendOtp(flowId);
      setLeft(r.resendsLeft);
      setSentAt(Date.now());
      setNow(Date.now());
      onSent(r.message ?? "A new OTP was sent.");
    } catch (e) {
      const msg = getApiErrorMessage(e, "Could not resend the OTP. Please try again.");
      if (/Maximum OTP resend/.test(msg)) setLeft(0);
      onError(msg);
    } finally {
      setBusy(false);
    }
  };
  if (left <= 0) {
    return <Typography variant="body2" sx={{ color: "error.main" }}>Maximum OTP resend attempts reached. Please try again after 30 mins.</Typography>;
  }
  return (
    <Stack direction="row" sx={{ alignItems: "center", gap: 1.5 }}>
      <Button size="small" variant="outlined" disabled={wait > 0 || busy} onClick={resend}>
        {wait > 0 ? `Resend OTP in ${wait}s` : "Resend OTP"}
      </Button>
      <Typography variant="caption" sx={{ color: "text.secondary" }}>Resends left: {left} of 2</Typography>
    </Stack>
  );
}

/** The 6-digit OTP as six boxes: typing moves on, Backspace moves back, a pasted OTP fills them all. */
export function OtpBoxes({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const focus = (i: number) => refs.current[Math.max(0, Math.min(5, i))]?.focus();
  // Move on only once the new value is on screen: focusing the next box at
  // once ran its onFocus with the old value, which sent the cursor back to the
  // first box, so the next digit replaced the first.
  const nextFocus = useRef<number | null>(null);
  useEffect(() => { focus(0); }, []);
  useEffect(() => {
    if (nextFocus.current === null) return;
    focus(nextFocus.current);
    nextFocus.current = null;
  }, [value]);
  const moveTo = (next: string, i: number) => {
    if (next === value) focus(i);
    else { nextFocus.current = i; onChange(next); }
  };
  const put = (i: number, digits: string) => {
    const at = Math.min(i, value.length);
    const next = (value.slice(0, at) + digits + value.slice(at + digits.length)).replace(/\D/g, "").slice(0, 6);
    moveTo(next, at + digits.length);
  };
  return (
    <Box>
      <Typography variant="body2" sx={{ color: "text.secondary", mb: 1 }}>{label}</Typography>
      <Box sx={{ display: "flex", gap: 1 }} role="group" aria-label="OTP">
        {Array.from({ length: 6 }, (_, i) => (
          <Box
            key={i}
            component="input"
            ref={(el: HTMLInputElement | null) => { refs.current[i] = el; }}
            value={value[i] ?? ""}
            inputMode="numeric"
            autoComplete={i === 0 ? "one-time-code" : "off"}
            aria-label={`OTP digit ${i + 1}`}
            onFocus={() => { if (i > value.length) focus(value.length); }}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
              const d = e.target.value.replace(/\D/g, "");
              if (d) put(i, d.slice(-1));
            }}
            onPaste={(e: React.ClipboardEvent<HTMLInputElement>) => {
              const d = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
              if (d) { e.preventDefault(); moveTo(d, d.length); }
            }}
            onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
              if (e.key === "Backspace") {
                e.preventDefault();
                const at = value[i] ? i : i - 1;
                if (at >= 0) moveTo(value.slice(0, at) + value.slice(at + 1), at);
              } else if (e.key === "ArrowLeft") focus(i - 1);
              else if (e.key === "ArrowRight") focus(i + 1);
            }}
            sx={{
              width: 46, height: 52, textAlign: "center", fontSize: 22, fontWeight: 700, fontFamily: "inherit",
              border: "1px solid", borderColor: value[i] ? "primary.main" : "divider", borderRadius: 2, outline: "none",
              bgcolor: "background.paper", color: "text.primary",
              "&:focus": { borderColor: "primary.main", boxShadow: "0 0 0 3px rgba(6,182,212,0.18)" },
            }}
          />
        ))}
      </Box>
    </Box>
  );
}

/** A choice shown as a card (ways to find an ABHA, ABHAs to pick from). */
function ChoiceCard({ selected, onClick, icon, title, sub }: { selected: boolean; onClick: () => void; icon?: ReactNode; title: string; sub?: string | null }) {
  return (
    <ButtonBase
      onClick={onClick}
      aria-pressed={selected}
      sx={{
        display: "flex", flexDirection: icon ? "column" : "row", alignItems: icon ? "center" : "flex-start", justifyContent: icon ? "center" : "flex-start",
        gap: icon ? 0.75 : 1.25, p: icon ? 1.25 : 1.5, borderRadius: 2, textAlign: icon ? "center" : "left", width: "100%",
        border: "1.5px solid", borderColor: selected ? "primary.main" : "divider",
        bgcolor: selected ? "rgba(6,182,212,0.07)" : "background.paper",
        transition: "border-color .15s, background-color .15s",
        "&:hover": { borderColor: "primary.main" },
      }}
    >
      {icon && <Box sx={{ color: selected ? "primary.main" : "text.secondary", display: "flex" }}>{icon}</Box>}
      {!icon && <Radio checked={selected} size="small" sx={{ p: 0, mt: 0.25 }} tabIndex={-1} />}
      <Box>
        <Typography variant="body2" sx={{ fontWeight: 700, color: selected ? "primary.main" : "text.primary", lineHeight: 1.3 }}>{title}</Typography>
        {sub && <Typography variant="caption" sx={{ color: "text.secondary" }}>{sub}</Typography>}
      </Box>
    </ButtonBase>
  );
}

/** The verified ABHA, laid out like the ABHA card. */
function AbhaCardView({ a }: { a: AbhaDetails }) {
  const g = a.gender === "M" ? "Male" : a.gender === "F" ? "Female" : a.gender === "O" ? "Other" : null;
  const rows: Array<[string, string | null, boolean?]> = [
    ["Name", [a.firstName, a.lastName].filter(Boolean).join(" ") || null],
    ["Gender", g],
    ["Date of birth", a.dateOfBirth ? a.dateOfBirth.split("-").reverse().join("/") : a.yearOfBirth ? String(a.yearOfBirth) : null],
    ["Mobile", a.mobile],
    ["Address", [a.address, a.district, a.state, a.pincode].filter(Boolean).join(", ") || null, true],
  ];
  return (
    <Paper variant="outlined" sx={{ borderRadius: 2.5, overflow: "hidden" }}>
      <Box sx={{ px: 2, py: 1.5, color: "#fff", background: "linear-gradient(135deg, #0e7490 0%, #06b6d4 100%)" }}>
        <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", gap: 1 }}>
          <Typography variant="caption" sx={{ fontWeight: 700, letterSpacing: 1, opacity: 0.9 }}>ABHA NUMBER</Typography>
          <Chip size="small" icon={<CheckCircleRounded sx={{ color: "#15803d !important" }} />} label="Verified with ABDM"
            sx={{ bgcolor: "#fff", color: "#15803d", fontWeight: 700, height: 24 }} />
        </Stack>
        <Typography sx={{ fontSize: 22, fontWeight: 800, letterSpacing: 1.5, mt: 0.25 }}>{a.abhaNumber ?? "No ABHA number"}</Typography>
        {a.abhaAddress && <Typography variant="body2" sx={{ opacity: 0.95 }}>{a.abhaAddress}</Typography>}
      </Box>
      <Box sx={{ px: 2, py: 1.5, display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", columnGap: 2, rowGap: 1 }}>
        {rows.filter(([, v]) => v).map(([k, v, wide]) => (
          <Box key={k} sx={{ gridColumn: wide ? "1 / -1" : undefined }}>
            <Typography variant="caption" sx={{ color: "text.secondary", display: "block" }}>{k}</Typography>
            <Typography variant="body2" sx={{ fontWeight: 600, wordBreak: "break-word" }}>{v}</Typography>
          </Box>
        ))}
      </Box>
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
  const [showAadhaar, setShowAadhaar] = useState(false);
  const [aadhaarTouched, setAadhaarTouched] = useState(false);
  const [refusedAadhaar, setRefusedAadhaar] = useState("");
  const [card, setCard] = useState<{ contentType: string; imageBase64: string } | null>(null);
  const [otp, setOtp] = useState("");
  const [mob, setMob] = useState(mobile.replace(/\D/g, "").slice(-10));
  const [address, setAddress] = useState("");
  const [by, setBy] = useState<AbhaFindBy>("abha-number");
  /** ABHA address: the OTP types ABDM allows for the address typed (null until asked). */
  const [addrMethods, setAddrMethods] = useState<Array<"mobile" | "aadhaar"> | null>(null);
  const [newMobile, setNewMobile] = useState("");
  const [mobileChanged, setMobileChanged] = useState(false);
  const [value, setValue] = useState(abhaNumber);
  const [otpVia, setOtpVia] = useState<"mobile" | "aadhaar">("mobile");
  const [picked, setPicked] = useState("");
  const [scanText, setScanText] = useState("");

  const { data: consent } = useQuery({ queryKey: ["abha-consent"], queryFn: abhaApi.consent, enabled: mode === "create", staleTime: Infinity });
  const { data: status } = useQuery({ queryKey: ["abha-status"], queryFn: abhaApi.status, staleTime: 30_000 });


  const run = async (fn: () => Promise<AbhaStep>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      const s = await fn();
      setFlow(s);
      setOtp("");
      setInfo(s.message ?? null);
      const next: Record<AbhaStep["step"], Stage> = {
        AADHAAR_OTP: "aadhaarOtp", MOBILE_OTP: mode === "create" ? "mobileOtp" : "otp", ADDRESS: "address",
        NUMBER_OTP: "otp", NUMBER_OTP_AADHAAR: "otp", ADDRESS_OTP: "otp", ADDRESS_OTP_AADHAAR: "otp", AADHAAR_LOGIN_OTP: "otp",
        UPDATE_MOBILE_OTP: "newMobileOtp", CHOOSE: "choose", DONE: "done",
      };
      setStage(next[s.step]);
      if (s.step === "ADDRESS" && s.suggestions?.[0]) setAddress(s.suggestions[0]);
      return true;
    } catch (e) {
      setError(getApiErrorMessage(e, "ABDM could not complete this step. Please try again."));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const kind: "create" | "verify" = mode === "create" ? "create" : "verify";
  // CRT_ABHA_104: 12 digits only; anything else says so.
  const aadhaarDigits = aadhaar.replace(/\s/g, "");
  const aadhaarValid = aadhaarLooksValid(aadhaarDigits);
  const aadhaarError = aadhaar.length > 0 && (/[^\d\s]/.test(aadhaar) || aadhaarDigits.length >= 12 || aadhaarTouched) && !aadhaarValid;
  // ABDM refused this exact number: no more sends until it is changed.
  const aadhaarRefused = aadhaarValid && aadhaarDigits === refusedAadhaar;
  const flowId = flow?.flowId ?? "";
  // Another patient already holds this ABHA (this patient holding it is fine).
  const clash = flow?.existingPatient && flow.existingPatient.patientId !== forPatientId ? flow.existingPatient : null;
  const [printing, setPrinting] = useState(false);

  /** CRT_ABHA_114: ABDM's card shown here, to download or print. */
  const viewCard = async () => {
    setPrinting(true);
    setError(null);
    try {
      const c = await abhaApi.card(flowId);
      if (!/^image\/(png|jpeg)$/.test(c.contentType) || !/^[A-Za-z0-9+/]+={0,2}$/.test(c.imageBase64)) setError("ABDM sent the card in a form we cannot show.");
      else setCard(c);
    } catch (e) {
      setError(getApiErrorMessage(e, "Could not get the ABHA card from ABDM. Please try again."));
    } finally {
      setPrinting(false);
    }
  };

  const startVerify = (byWhat: AbhaFindBy, v: string) => run(() => abhaApi.verifyStart(byWhat, v, otpVia));

  // Find: what each way needs before Send OTP.
  const findDigits = value.replace(/\D/g, "");
  const findOk =
    by === "mobile" ? /^\d{10}$/.test(findDigits.slice(-10))
      : by === "aadhaar" ? aadhaarLooksValid(findDigits)
        : by === "abha-address" ? /^[a-z0-9][a-z0-9._]{2,49}(@[a-z]{2,20})?$/.test(value.trim().toLowerCase())
          : /^\d{14}$/.test(findDigits);
  const loginAadhaarError = by === "aadhaar" && findDigits.length >= 12 && !aadhaarLooksValid(findDigits);
  const loginAadhaarRefused = by === "aadhaar" && !!findDigits && findDigits === refusedAadhaar;
  /** ABHA address: ask ABDM which OTP types it allows, then offer only those (VRFY_ABHA_102). */
  const checkAddress = async () => {
    setBusy(true);
    setError(null);
    try {
      const m = await abhaApi.addressMethods(value.trim().toLowerCase());
      setAddrMethods(m.methods);
      setOtpVia(m.methods[0] ?? "mobile");
      setInfo(m.mobile ? `ABHA mobile: ${m.mobile}` : null);
    } catch (e) {
      setError(getApiErrorMessage(e, "ABDM could not find this ABHA address. Please check it."));
    } finally {
      setBusy(false);
    }
  };
  const backToAbha = async () => {
    try {
      await run(() => abhaApi.mobileCancel(flowId));
    } finally {
      setNewMobile("");
    }
  };

  const primary: Record<Stage, { label: string; ok: boolean; go: () => void }> = {
    consent: {
      label: "Send OTP",
      ok: agreed && aadhaarValid && !aadhaarRefused && !!consent,
      go: async () => {
        const sent = await run(() => abhaApi.createStart(aadhaarDigits, consent!.version));
        if (!sent) setRefusedAadhaar(aadhaarDigits);
      },
    },
    aadhaarOtp: { label: "Create ABHA", ok: otpOk(otp) && /^\d{10}$/.test(mob), go: () => run(() => abhaApi.createOtp(flowId, otp, mob)) },
    mobileOtp: { label: "Confirm mobile", ok: otpOk(otp), go: () => run(() => abhaApi.createMobileOtp(flowId, otp)) },
    address: { label: "Save ABHA address", ok: abhaAddressOk(address.replace(/@.*$/, "")), go: () => run(() => abhaApi.createAddress(flowId, address)) },
    find: by === "abha-address" && !addrMethods
      ? { label: "Next", ok: findOk, go: checkAddress }
      : by === "aadhaar"
        ? {
            label: "Send OTP",
            ok: findOk && !loginAadhaarRefused,
            go: async () => {
              if (!(await startVerify("aadhaar", findDigits))) setRefusedAadhaar(findDigits);
            },
          }
        : { label: "Send OTP", ok: findOk, go: () => startVerify(by, by === "abha-address" ? value.trim().toLowerCase() : value) },
    otp: { label: "Verify", ok: otpOk(otp), go: () => run(() => abhaApi.verifyOtp(flowId, otp)) },
    choose: { label: "Use this ABHA", ok: !!picked, go: () => run(() => abhaApi.verifyChoose(flowId, picked)) },
    newMobile: { label: "Send OTP", ok: /^[6-9]\d{9}$/.test(newMobile), go: () => run(() => abhaApi.mobileStart(flowId, newMobile)) },
    newMobileOtp: {
      label: "Confirm new mobile",
      ok: otpOk(otp),
      go: async () => {
        if (await run(() => abhaApi.mobileOtp(flowId, otp))) {
          setMobileChanged(true);
          setCard(null); // the old card may show the old mobile
        }
      },
    },
    scan: { label: "Send OTP", ok: !!abhaNumberFromScan(scanText), go: () => startVerify("abha-number", abhaNumberFromScan(scanText)!) },
    done: clash && onOpenExisting
      ? { label: "Open that patient", ok: true, go: () => onOpenExisting(clash.patientId, clash.uhidNumber) }
      : {
          label: forPatientId ? "Save on this patient" : "Use these details", ok: !!flow?.abha,
          go: () => onDone({ flowId, kind, isNew: flow?.isNew ?? null, abha: flow!.abha!, existingPatient: flow?.existingPatient ?? null }),
        },
  };
  const p = primary[stage];
  const resend = (
    <ResendOtp key={`${flowId}-${stage}`} flowId={flowId} onSent={(m) => { setError(null); setInfo(m); }} onError={setError} />
  );
  const otpField = (label: string) => <OtpBoxes key={`${flowId}-${stage}`} label={label} value={otp} onChange={setOtp} />;

  const title = mode === "create" ? "Create ABHA" : mode === "scan" ? "Scan ABHA card" : "Verify existing ABHA";
  const headIcon = mode === "create" ? <AddCardRounded /> : mode === "scan" ? <QrCodeScannerRounded /> : <VerifiedUserRounded />;
  const steps = mode === "create" ? ["Consent", "OTP", "ABHA address", "Done"] : [mode === "scan" ? "Scan" : "Find", "OTP", "Done"];
  const stepOf: Record<Stage, number> = mode === "create"
    ? { consent: 0, aadhaarOtp: 1, mobileOtp: 1, address: 2, done: 3, newMobile: 3, newMobileOtp: 3, find: 0, scan: 0, otp: 1, choose: 1 }
    : { find: 0, scan: 0, otp: 1, choose: 1, done: 2, newMobile: 2, newMobileOtp: 2, consent: 0, aadhaarOtp: 1, mobileOtp: 1, address: 1 };
  const hint: Record<Stage, string> = {
    consent: "Read the consent with the patient, then enter their Aadhaar.",
    aadhaarOtp: "Enter the OTP sent to the Aadhaar mobile.",
    mobileOtp: "Enter the OTP sent to the ABHA mobile.",
    address: "Pick a short ABHA address for the patient.",
    find: "Choose how to find the patient's ABHA.",
    scan: "Scan the QR on the patient's ABHA card.",
    otp: "Enter the OTP the patient received.",
    choose: "Pick the patient's ABHA.",
    done: mode === "create" ? "The ABHA is ready." : "The ABHA is verified.",
    newMobile: "Enter the new mobile number for this ABHA.",
    newMobileOtp: "Enter the OTP sent to the new number.",
  };
  const ways: Array<{ v: AbhaFindBy; label: string; icon: ReactNode }> = [
    { v: "abha-number", label: "ABHA number", icon: <NumbersRounded /> },
    { v: "abha-address", label: "ABHA address", icon: <AlternateEmailRounded /> },
    { v: "aadhaar", label: "Aadhaar", icon: <FingerprintRounded /> },
    { v: "mobile", label: "Mobile", icon: <PhoneAndroidRounded /> },
  ];
  const pickWay = (v: AbhaFindBy) => {
    if (v === by) return;
    setBy(v);
    setValue(v === "mobile" ? mob : v === "abha-number" ? abhaNumber : "");
    setAddrMethods(null);
    setOtpVia(v === "aadhaar" ? "aadhaar" : "mobile");
    setError(null);
    setInfo(null);
  };

  return (
    <>
      <DialogTitle sx={{ pb: 1.5, pt: 2 }}>
        <Stack direction="row" sx={{ alignItems: "center", gap: 1.5 }}>
          <Box sx={{ width: 40, height: 40, borderRadius: 2, display: "grid", placeItems: "center", bgcolor: "rgba(6,182,212,0.12)", color: "primary.main" }}>
            {headIcon}
          </Box>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography sx={{ fontWeight: 800, fontSize: 18, lineHeight: 1.2 }}>{title}</Typography>
            <Typography variant="body2" sx={{ color: "text.secondary" }}>{hint[stage]}</Typography>
          </Box>
          <IconButton aria-label="Close" onClick={onClose} disabled={busy} size="small"><CloseRounded /></IconButton>
        </Stack>
        <Stepper activeStep={stepOf[stage]} alternativeLabel sx={{ mt: 2, "& .MuiStepLabel-label": { fontSize: 12, mt: "4px !important" }, "& .MuiStepIcon-root": { fontSize: 22 } }}>
          {steps.map((l) => <Step key={l} completed={stepOf[stage] > steps.indexOf(l) || (stage === "done" && l === "Done")}><StepLabel>{l}</StepLabel></Step>)}
        </Stepper>
      </DialogTitle>
      <DialogContent dividers sx={{
        py: 2,
        // One text size for every choice and hint in this window.
        "& .MuiFormControlLabel-label": { fontSize: 14 },
        "& .MuiFormHelperText-root": { fontSize: 12, mx: 0.5 },
        "& .MuiRadio-root": { p: 0.75 },
      }}>
        <Stack spacing={1.75}>
          {error && <Alert severity="error">{error}</Alert>}
          {info && !error && (stage !== "done" || mobileChanged) && <Alert severity={stage === "done" ? "success" : "info"}>{info}</Alert>}

          {stage === "consent" && (
            <>
              <Typography variant="body2" sx={{ color: "text.secondary" }}>
                Read this to the patient, or let them read it. Aadhaar is used only for the OTP and is never saved.
              </Typography>
              <Paper variant="outlined" sx={{ p: 1.5, maxHeight: 200, overflowY: "auto", fontSize: 13, lineHeight: 1.5, bgcolor: "action.hover" }}>
                {consent ? consent.text : <CircularProgress size={18} />}
              </Paper>
              <FormControlLabel control={<Checkbox checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />}
                label="The patient has read this and agrees" />
              <TextField size="small" label="Patient's Aadhaar number" value={aadhaar} disabled={!agreed} fullWidth autoComplete="off"
                type={showAadhaar ? "text" : "password"}
                onChange={(e) => setAadhaar(e.target.value.slice(0, 16))}
                onBlur={() => setAadhaarTouched(true)}
                error={aadhaarError || aadhaarRefused}
                helperText={
                  aadhaarError ? "Aadhaar Number is not valid"
                    : aadhaarRefused ? "ABDM did not accept this Aadhaar. Check the number and change it to try again."
                      : "12 digits. An OTP goes to the mobile linked with this Aadhaar."
                }
                slotProps={{
                  htmlInput: { inputMode: "numeric" },
                  input: {
                    endAdornment: (
                      <InputAdornment position="end">
                        <IconButton size="small" aria-label={showAadhaar ? "Hide Aadhaar number" : "Show Aadhaar number"} onClick={() => setShowAadhaar((v) => !v)}>
                          {showAadhaar ? <VisibilityOffRounded fontSize="small" /> : <VisibilityRounded fontSize="small" />}
                        </IconButton>
                      </InputAdornment>
                    ),
                  },
                }} />
            </>
          )}

          {stage === "aadhaarOtp" && (
            <>
              {otpField("OTP from the Aadhaar mobile")}
              {resend}
              <TextField size="small" label="Mobile number for the ABHA" value={mob} fullWidth onChange={(e) => setMob(e.target.value.replace(/\D/g, "").slice(0, 10))}
                helperText="If this is not the Aadhaar mobile, ABDM sends one more OTP to it." slotProps={{ htmlInput: { inputMode: "numeric" } }} />
            </>
          )}

          {stage === "mobileOtp" && <>{otpField(`OTP sent to ${mob}`)}{resend}</>}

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
              <TextField size="small" label="ABHA address" value={address} fullWidth onChange={(e) => setAddress(e.target.value.trim().toLowerCase())}
                error={!!address && !abhaAddressOk(address.replace(/@.*$/, ""))}
                helperText={`Rules: ${ABHA_ADDRESS_RULES}`}
                slotProps={{ input: { endAdornment: <InputAdornment position="end">@{status?.env === "production" ? "abdm" : "sbx"}</InputAdornment> } }} />
            </>
          )}

          {stage === "find" && (
            <>
              <Box sx={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0,1fr))", gap: 1 }}>
                {ways.map((w) => <ChoiceCard key={w.v} selected={by === w.v} onClick={() => pickWay(w.v)} icon={w.icon} title={w.label} />)}
              </Box>
              {by === "abha-address" ? (
                <TextField size="small" label="ABHA address" value={value} autoFocus fullWidth autoComplete="off"
                  onChange={(e) => { setValue(e.target.value.trim().toLowerCase()); setAddrMethods(null); setInfo(null); }}
                  helperText="Like sunita.rao@sbx. ABDM says which OTP the patient can use."
                  slotProps={{ input: { endAdornment: value && !value.includes("@") ? <InputAdornment position="end">@{status?.env === "production" ? "abdm" : "sbx"}</InputAdornment> : undefined } }} />
              ) : by === "aadhaar" ? (
                <TextField size="small" label="Patient's Aadhaar number" value={value} autoFocus fullWidth autoComplete="off"
                  type={showAadhaar ? "text" : "password"}
                  onChange={(e) => setValue(e.target.value.replace(/[^\d\s]/g, "").slice(0, 14))}
                  error={loginAadhaarError || loginAadhaarRefused}
                  helperText={
                    loginAadhaarError ? "Aadhaar Number is not valid"
                      : loginAadhaarRefused ? "ABDM did not accept this Aadhaar. Check the number and change it to try again."
                        : "An OTP goes to the mobile linked with this Aadhaar. The number is not saved."
                  }
                  slotProps={{
                    htmlInput: { inputMode: "numeric" },
                    input: {
                      endAdornment: (
                        <InputAdornment position="end">
                          <IconButton size="small" aria-label={showAadhaar ? "Hide Aadhaar number" : "Show Aadhaar number"} onClick={() => setShowAadhaar((v) => !v)}>
                            {showAadhaar ? <VisibilityOffRounded fontSize="small" /> : <VisibilityRounded fontSize="small" />}
                          </IconButton>
                        </InputAdornment>
                      ),
                    },
                  }} />
              ) : (
                <TextField size="small" label={by === "mobile" ? "Mobile number" : "ABHA number"} value={value} autoFocus fullWidth
                  onChange={(e) => setValue(e.target.value.replace(/[^\d\s-]/g, "").slice(0, 17))}
                  helperText={by === "mobile" ? "ABDM lists the ABHAs on this mobile; the patient picks theirs." : "14 digits, like 91-1234-5678-9012."}
                  slotProps={{ htmlInput: { inputMode: "numeric" } }} />
              )}
              {by === "abha-address" && addrMethods && (
                <RadioGroup row value={otpVia} onChange={(e) => setOtpVia(e.target.value as "mobile" | "aadhaar")}>
                  {addrMethods.includes("mobile") && <FormControlLabel value="mobile" control={<Radio size="small" />} label="OTP to the ABHA mobile" />}
                  {addrMethods.includes("aadhaar") && <FormControlLabel value="aadhaar" control={<Radio size="small" />} label="OTP to the Aadhaar mobile" />}
                </RadioGroup>
              )}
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
              <TextField size="small" label="Scanned card" value={scanText} autoFocus fullWidth multiline minRows={2}
                onChange={(e) => setScanText(e.target.value)}
                helperText={scanText ? (abhaNumberFromScan(scanText) ? `ABHA number found: ${abhaNumberFromScan(scanText)}` : "No ABHA number found in this scan.") : " "} />
              <RadioGroup row value={otpVia} onChange={(e) => setOtpVia(e.target.value as "mobile" | "aadhaar")}>
                <FormControlLabel value="mobile" control={<Radio size="small" />} label="OTP to the ABHA mobile" />
                <FormControlLabel value="aadhaar" control={<Radio size="small" />} label="OTP to the Aadhaar mobile" />
              </RadioGroup>
            </>
          )}

          {stage === "otp" && <>{otpField("OTP sent to the patient")}{resend}</>}

          {stage === "choose" && (
            <Stack spacing={1}>
              {(flow?.accounts ?? []).map((a) => (
                <ChoiceCard key={a.abhaNumber} selected={picked === a.abhaNumber} onClick={() => setPicked(a.abhaNumber)}
                  title={a.name || "No name"} sub={`${a.abhaNumber}${a.abhaAddress ? ` - ${a.abhaAddress}` : ""}`} />
              ))}
            </Stack>
          )}

          {stage === "newMobile" && (
            <TextField size="small" label="New mobile number for the ABHA" value={newMobile} autoFocus fullWidth
              onChange={(e) => setNewMobile(e.target.value.replace(/\D/g, "").slice(0, 10))}
              helperText="ABDM sends an OTP to this new number. The patient tells you the OTP."
              slotProps={{ htmlInput: { inputMode: "numeric" } }} />
          )}

          {stage === "newMobileOtp" && <>{otpField(`OTP sent to ${newMobile}`)}{resend}</>}

          {stage === "done" && flow?.abha && (
            <>
              {flow.isNew === false && mode === "create" && <Alert severity="info">This Aadhaar already had an ABHA. ABDM returned it, so no new one was made.</Alert>}
              {clash && (
                <Alert severity="warning">
                  This ABHA is already on {clash.name} (UHID {clash.uhidNumber}). Open that record instead of making a new one.
                </Alert>
              )}
              <AbhaCardView a={flow.abha} />
              {card && (
                <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 2 }}>
                  <Box component="img" alt="ABHA card" src={`data:${card.contentType};base64,${card.imageBase64}`} sx={{ width: "100%", height: "auto", display: "block" }} />
                  <Stack direction="row" sx={{ gap: 1, mt: 1.25, justifyContent: "flex-end" }}>
                    <Button size="small" startIcon={<DownloadRounded />} component="a" download={`ABHA-card-${(flow.abha.abhaNumber ?? "patient").replace(/\D/g, "")}.${card.contentType === "image/png" ? "png" : "jpg"}`}
                      href={`data:${card.contentType};base64,${card.imageBase64}`}>Download</Button>
                    <Button size="small" startIcon={<PrintRounded />} onClick={() => printAbhaCard(card)}>Print</Button>
                  </Stack>
                </Paper>
              )}
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 1.25 }}>
        {stage === "done" && flow?.abha && (
          <Stack direction="row" sx={{ mr: "auto", gap: 1 }}>
            <Button startIcon={printing ? <CircularProgress size={16} color="inherit" /> : <BadgeRounded />} disabled={busy || printing || !!card} onClick={viewCard}>
              ABHA card
            </Button>
            {flow.canChangeMobile && (
              <Button startIcon={<PhoneAndroidRounded />} disabled={busy} onClick={() => { setError(null); setInfo(null); setMobileChanged(false); setStage("newMobile"); }}>
                Change ABHA mobile
              </Button>
            )}
          </Stack>
        )}
        {(stage === "newMobile" || stage === "newMobileOtp") && (
          <Button onClick={backToAbha} disabled={busy} sx={{ mr: "auto" }}>Back</Button>
        )}
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="contained" onClick={p.go} disabled={!p.ok || busy} startIcon={busy ? <CircularProgress size={16} color="inherit" /> : undefined}>
          {p.label}
        </Button>
      </DialogActions>
    </>
  );
}
