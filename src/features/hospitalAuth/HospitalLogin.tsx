import { useState } from "react";
import { getApiErrorMessage } from "@/utils/apiError";
import {
  Box, TextField, InputAdornment, IconButton, Link,
} from "@mui/material";
import {
  Visibility, VisibilityOff, KeyboardCapslockRounded,
  PersonOutlineRounded, LockOutlined,
} from "@mui/icons-material";
import { useHospitalAuth } from "@/providers/HospitalAuthContext";
import { axiosInstance } from "@/api/axios";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { homeForUser } from "@/constants/roles";
import { useToast } from "@/providers/ToastContext";
import { LoginShell, LoginSubmitButton } from "@/features/auth/LoginShell";
import { loginFieldSx, LOGIN_ACCENT, isValidEmail } from "@/features/auth/loginDesign";
import TwoStepStep, { type TwoStepPending } from "@/features/auth/TwoStepStep";

/** Staff sign in with an email or the login ID the hospital gave them; an @ says which. */
const isValidLogin = (v: string) => (v.includes("@") ? isValidEmail(v) : /^[a-z0-9][a-z0-9._-]{2,49}$/i.test(v.trim()));

export default function HospitalLogin() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsOn, setCapsOn] = useState(false);
  const [touched, setTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const toast = useToast();
  const { login, user, loading } = useHospitalAuth();
  const navigate = useNavigate();
  // Admins owe a code after the password (backend lib/twoStep). The first-login
  // password page sends them back here with it.
  const location = useLocation();
  const [twoStep, setTwoStep] = useState<TwoStepPending | null>(() => (location.state as { twoStep?: TwoStepPending } | null)?.twoStep ?? null);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const signIn = (data: any) => login(data.tokens.accessToken, data.tokens.refreshToken, data.user, data.hospital, data.branch, data.sessionId);

  // Blur only flags what has been typed and is wrong; submit flags anything
  // missing. `touched` fires when the EMAIL blurs, so keying the password
  // message off it would nag about a field the user is on their way to.
  const emailError = (touched && email.length > 0 && !isValidLogin(email)) || (submitted && !isValidLogin(email));
  const passwordError = submitted && password.length === 0;
  // Deliberately NOT gated on the fields being valid. Gating it made the
  // button flip grey→solid mid-word as the email became parseable, which
  // reads as a fault; and a disabled button never explains itself. The
  // submit handler already refuses bad input, and now says why.
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setSubmitted(true);
    if (!isValidLogin(email) || !password) return;
    setIsLoading(true);
    try {
      const response = await axiosInstance.post("/hospital-auth/login", { login: email.trim(), password });
      const data = response.data.data;
      if (data.requiresPasswordChange) {
        sessionStorage.setItem("hospitalTempToken", data.tempToken);
        navigate("/hospital/change-password");
        return;
      }
      if (data.requiresTwoStep) {
        setTwoStep({ twoStepToken: data.twoStepToken, twoStepSetup: data.twoStepSetup });
        return;
      }
      signIn(data);
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Failed to login. Please check your credentials."));
    } finally {
      setIsLoading(false);
    }
  };

  // Already signed in (a bookmark of the bare address): straight to their home.
  if (!loading && user) return <Navigate to={homeForUser(user)} replace />;

  if (twoStep) {
    return (
      <LoginShell title="Hospital Staff Portal">
        <TwoStepStep
          base="/hospital-auth"
          pending={twoStep}
          onDone={signIn}
          onCancel={() => { setTwoStep(null); setPassword(""); navigate(location.pathname, { replace: true, state: null }); }}
        />
      </LoginShell>
    );
  }

  return (
    <LoginShell title="Hospital Staff Portal">
      <form onSubmit={handleLogin} noValidate>
        <TextField
          fullWidth variant="outlined" type="text" margin="dense"
          value={email} onChange={(e) => setEmail(e.target.value)} onBlur={() => setTouched(true)}
          error={emailError} helperText={emailError ? (email.length === 0 ? "Enter your email or login ID" : email.includes("@") ? "Enter a valid email address" : "Enter a valid login ID") : " "}
          disabled={isLoading} required sx={loginFieldSx} inputProps={{ autoComplete: "username", autoCapitalize: "none", "aria-label": "Email or login ID" }}
          placeholder="Email or login ID"
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <PersonOutlineRounded fontSize="small" className="field-lead-icon" sx={{ color: "text.secondary" }} />
              </InputAdornment>
            ),
          }}
        />
        <TextField
          fullWidth variant="outlined" type={showPassword ? "text" : "password"} margin="dense"
          value={password} onChange={(e) => setPassword(e.target.value)}
          onKeyUp={(e) => setCapsOn(e.getModifierState?.("CapsLock") ?? false)}
          disabled={isLoading} required sx={loginFieldSx} inputProps={{ autoComplete: "current-password", "aria-label": "Password" }}
          placeholder="Enter your password"
          error={passwordError}
          helperText={passwordError ? "Enter your password" : capsOn ? "Caps Lock is on" : " "}
          FormHelperTextProps={{ sx: { color: !passwordError && capsOn ? "warning.main" : undefined } }}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <LockOutlined fontSize="small" className="field-lead-icon" sx={{ color: "text.secondary" }} />
              </InputAdornment>
            ),
            endAdornment: (
              <InputAdornment position="end">
                {capsOn && <KeyboardCapslockRounded fontSize="small" sx={{ color: "warning.main", mr: 0.5 }} />}
                <IconButton onClick={() => setShowPassword(!showPassword)} edge="end" size="small">
                  {showPassword ? <VisibilityOff /> : <Visibility />}
                </IconButton>
              </InputAdornment>
            ),
          }}
        />


        <LoginSubmitButton busy={isLoading} />

        {/* Below the button, not above it. This does not reset anything - it
            tells you to ask your administrator - so it is help text, and
            sitting it between the password field and the primary action put
            advice in the action zone and broke the page's centred axis. */}
        <Box sx={{ display: "flex", justifyContent: "center", mt: 2.5 }}>
          <Link
            component="button" type="button" underline="hover"
            onClick={() => toast.info("Please contact your hospital administrator to reset your password.")}
            sx={{ fontSize: "0.75rem", color: LOGIN_ACCENT, fontWeight: 600 }}
          >
            Forgot password?
          </Link>
        </Box>
      </form>
    </LoginShell>
  );
}
