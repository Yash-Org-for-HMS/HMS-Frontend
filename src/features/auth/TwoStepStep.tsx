import { useEffect, useState } from "react";
import { Box, Button, Checkbox, FormControlLabel, InputAdornment, Link, TextField, Typography } from "@mui/material";
import { PhonelinkLockOutlined, ContentCopyRounded, DownloadRounded } from "@mui/icons-material";
import { QRCodeSVG } from "qrcode.react";
import { axiosInstance } from "@/api/axios";
import { getApiErrorMessage } from "@/utils/apiError";
import { useToast } from "@/providers/ToastContext";
import { LoginSubmitButton } from "@/features/auth/LoginShell";
import { loginFieldSx, LOGIN_ACCENT } from "@/features/auth/loginDesign";

/** What the login answered when the password was right but a code is still owed. */
export interface TwoStepPending {
  twoStepToken: string;
  twoStepSetup: boolean;
}

/** The sign-in data the code step ends with (tokens, user, ...), as the login would have given it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SignedIn = Record<string, any> & { recoveryCodes?: string[]; backupLeft?: number };

interface Props {
  /** "/hospital-auth" or "/auth". */
  base: string;
  pending: TwoStepPending;
  onDone: (data: SignedIn) => void;
  onCancel: () => void;
}

const smallLink = { fontSize: "0.75rem", color: LOGIN_ACCENT, fontWeight: 600 } as const;

/**
 * The second step of an admin's sign-in (backend lib/twoStep): a 6-digit code
 * from an authenticator app. The first time, the app is set up here from a QR
 * code, and ten backup codes are shown once.
 */
export default function TwoStepStep({ base, pending, onDone, onCancel }: Props) {
  const toast = useToast();
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [code, setCode] = useState("");
  const [useBackup, setUseBackup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [signedIn, setSignedIn] = useState<SignedIn | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!pending.twoStepSetup) return;
    let alive = true;
    axiosInstance
      .post(`${base}/two-step/setup`, { twoStepToken: pending.twoStepToken })
      .then((r) => alive && setSetup(r.data.data))
      .catch((err) => {
        if (!alive) return;
        toast.error(getApiErrorMessage(err, "Could not start the two-step setup. Please sign in again."));
        onCancel();
      });
    return () => {
      alive = false;
    };
    // Once per sign-in: a new key each time would undo a scan already made.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending.twoStepToken]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const typed = code.trim();
    if (!typed) return;
    setBusy(true);
    try {
      const r = await axiosInstance.post(`${base}/two-step/verify`, { twoStepToken: pending.twoStepToken, code: typed });
      const data: SignedIn = r.data.data;
      if (data.recoveryCodes?.length) {
        setSignedIn(data);
        return;
      }
      if (typeof data.backupLeft === "number") {
        toast.warning(`Backup code used. ${data.backupLeft} left.${data.backupLeft <= 3 ? " Ask your administrator to reset two-step login to get new ones." : ""}`);
      }
      onDone(data);
    } catch (err: unknown) {
      setCode("");
      toast.error(getApiErrorMessage(err, "Wrong code. Please try again."));
      const status = (err as { response?: { status?: number } })?.response?.status;
      // The 5-minute pass ran out, or the login was locked: back to the password.
      if (status === 401 && /timed out/i.test(getApiErrorMessage(err, ""))) onCancel();
      if (status === 429) onCancel();
    } finally {
      setBusy(false);
    }
  };

  // Just set up: the backup codes, once, before going in.
  if (signedIn?.recoveryCodes) {
    const text = signedIn.recoveryCodes.join("\n");
    const copy = () => {
      void navigator.clipboard?.writeText(text).then(
        () => toast.success("Backup codes copied"),
        () => toast.error("Could not copy. Please write them down."),
      );
    };
    const download = () => {
      const url = URL.createObjectURL(new Blob([`Dolphin HMS backup codes\nEach code works once.\n\n${text}\n`], { type: "text/plain" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "dolphin-backup-codes.txt";
      a.click();
      URL.revokeObjectURL(url);
    };
    return (
      <Box>
        <Typography sx={{ fontWeight: 700, mb: 0.5 }}>Two-step login is on</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          Keep these backup codes safe. If your phone is not with you, each code lets you sign in once. They are shown only now.
        </Typography>
        <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 0.75, p: 1.5, mb: 1, borderRadius: 2, bgcolor: "rgba(255,255,255,0.85)", border: "1px solid rgba(15,23,42,0.12)", fontFamily: "monospace", fontSize: "0.95rem", textAlign: "center" }}>
          {signedIn.recoveryCodes.map((c) => <span key={c}>{c}</span>)}
        </Box>
        <Box sx={{ display: "flex", gap: 1, justifyContent: "center", mb: 1 }}>
          <Button size="small" startIcon={<ContentCopyRounded />} onClick={copy}>Copy</Button>
          <Button size="small" startIcon={<DownloadRounded />} onClick={download}>Download</Button>
        </Box>
        <FormControlLabel
          control={<Checkbox size="small" checked={saved} onChange={(e) => setSaved(e.target.checked)} />}
          label={<Typography variant="body2">I have saved these codes</Typography>}
        />
        <Button fullWidth variant="contained" disabled={!saved} onClick={() => onDone(signedIn)} sx={{ mt: 1, borderRadius: "14px", py: 1.4, bgcolor: LOGIN_ACCENT }}>
          Continue
        </Button>
      </Box>
    );
  }

  const waitingForKey = pending.twoStepSetup && !setup;
  return (
    <form onSubmit={submit} noValidate>
      {pending.twoStepSetup ? (
        <Box sx={{ mb: 1.5 }}>
          <Typography sx={{ fontWeight: 700, mb: 0.5 }}>Set up two-step login</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
            Admin logins need a code from an authenticator app (Google or Microsoft Authenticator). Open the app, add an account, and scan this code.
          </Typography>
          {setup && (
            <>
              <Box sx={{ display: "flex", justifyContent: "center", mb: 1 }}>
                <Box sx={{ p: 1.25, bgcolor: "#fff", borderRadius: 2, lineHeight: 0 }}>
                  <QRCodeSVG value={setup.otpauthUrl} size={168} level="M" />
                </Box>
              </Box>
              <Typography variant="caption" color="text.secondary" component="div" sx={{ textAlign: "center" }}>
                Cannot scan? Type this key in the app:
              </Typography>
              <Typography sx={{ fontFamily: "monospace", textAlign: "center", fontSize: "0.85rem", wordBreak: "break-all", mb: 1 }}>
                {setup.secret.match(/.{1,4}/g)?.join(" ")}
              </Typography>
            </>
          )}
          <Typography variant="body2" color="text.secondary">Then type the 6-digit code the app shows.</Typography>
        </Box>
      ) : (
        <Box sx={{ mb: 1.5 }}>
          <Typography sx={{ fontWeight: 700, mb: 0.5 }}>Two-step login</Typography>
          <Typography variant="body2" color="text.secondary">
            {useBackup ? "Type one of your backup codes. Each works once." : "Type the 6-digit code from your authenticator app."}
          </Typography>
        </Box>
      )}
      <TextField
        fullWidth variant="outlined" margin="dense" autoFocus
        value={code}
        onChange={(e) => setCode(useBackup ? e.target.value.toUpperCase().slice(0, 11) : e.target.value.replace(/\D/g, "").slice(0, 6))}
        disabled={busy || waitingForKey} sx={loginFieldSx}
        placeholder={useBackup ? "XXXXX-XXXXX" : "6-digit code"}
        inputProps={{ inputMode: useBackup ? "text" : "numeric", autoComplete: "one-time-code", "aria-label": useBackup ? "Backup code" : "Authenticator code" }}
        helperText=" "
        InputProps={{
          startAdornment: (
            <InputAdornment position="start">
              <PhonelinkLockOutlined fontSize="small" className="field-lead-icon" sx={{ color: "text.secondary" }} />
            </InputAdornment>
          ),
        }}
      />
      <LoginSubmitButton busy={busy || waitingForKey} label="Verify" />
      <Box sx={{ display: "flex", justifyContent: "center", gap: 2.5, mt: 2.5 }}>
        {!pending.twoStepSetup && (
          <Link component="button" type="button" underline="hover" sx={smallLink} onClick={() => { setUseBackup(!useBackup); setCode(""); }}>
            {useBackup ? "Use the app code" : "Use a backup code"}
          </Link>
        )}
        <Link component="button" type="button" underline="hover" sx={smallLink} onClick={onCancel}>
          Back to sign in
        </Link>
      </Box>
    </form>
  );
}
