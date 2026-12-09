import { Box, Button, Typography } from "@mui/material";
import type { ReactNode } from "react";
import { BRAND, alpha } from "@/styles/accents";
import { loginSubmitSx, loginSubmitBusySx } from "./loginDesign";

/**
 * Page frame for both login screens. Split from loginDesign.ts because a file
 * that exports a component alongside plain constants breaks fast refresh.
 */

interface LoginShellProps {
  /** The portal's name - the one thing that says which door you are at. */
  title: string;
  children: ReactNode;
}

/**
 * Three dots that breathe, in the button's own white.
 *
 * Not the app's HeartbeatLoader, which is the right indicator nearly
 * everywhere else: it is a fixed-colour .lottie asset drawn for a light
 * surface, so on a saturated blue button it cannot be tinted and does not
 * read. Motion that has to be seen against the brand fill has to be made of
 * the brand fill's foreground.
 */
function BusyDots() {
  return (
    <Box component="span" aria-hidden sx={{ display: "inline-flex", gap: "4px", ml: 1 }}>
      {[0, 1, 2].map((i) => (
        <Box
          key={i}
          component="span"
          sx={{
            width: 5, height: 5, borderRadius: "50%", bgcolor: "#fff",
            animation: "loginDots 1.1s ease-in-out infinite",
            animationDelay: `${i * 0.16}s`,
            "@keyframes loginDots": {
              "0%, 80%, 100%": { opacity: 0.3, transform: "translateY(0)" },
              "40%": { opacity: 1, transform: "translateY(-3px)" },
            },
            // A login can be the slowest thing on the screen; nobody should
            // have to watch it bounce to know it is working.
            "@media (prefers-reduced-motion: reduce)": { animation: "none", opacity: 0.75 },
          }}
        />
      ))}
    </Box>
  );
}

/**
 * The submit button for both login screens, including what it looks like while
 * it is working. Shared rather than copied: these two pages were built as hand
 * copies of one design and drifted until one of them lost its background
 * entirely, which is the whole reason this file exists.
 */
export function LoginSubmitButton({ busy, label = "Login" }: { busy: boolean; label?: string }) {
  return (
    <Button
      fullWidth
      type="submit"
      disableElevation
      disabled={busy}
      aria-busy={busy}
      sx={[loginSubmitSx, busy && loginSubmitBusySx]}
    >
      {busy ? (
        <>
          Dolphin in action
          <BusyDots />
        </>
      ) : (
        label
      )}
    </Button>
  );
}

/** The green of the logo's heartbeat line. */
const LOGO_GREEN = "#8ECF9E";

/**
 * The heartbeat line that runs through the logo's dolphin, traced from the
 * logo onto the screen (viewBox 0 0 1000 1000). It enters the left edge three
 * quarters of the way down and leaves the top edge two thirds across, which on
 * a usual desktop screen keeps the logo's own proportions - spanning the full
 * height stretched the beat into a hill.
 */
const WAVE = "M0,750 L175,461 C225,368 255,250 292,237 C323,229 348,355 385,361 C403,366 416,342 424,321 L521,79 C551,8 607,-13 650,0";

/**
 * How long the line takes to draw itself, and how long it waits first: at
 * 0.9s with no wait it was over before the page had settled and nobody saw it.
 */
const DRAW_MS = 3600;
const DRAW_DELAY_MS = 400;

/**
 * Desktop: the screen is split along the logo's heartbeat line - brand blue
 * with the white mark above it, the form on the light side below. On load the
 * line traces itself left to right like a monitor, once.
 */
function WaveSplit() {
  return (
    <Box aria-hidden sx={{
      display: { xs: "none", md: "block" }, position: "absolute", inset: 0, pointerEvents: "none",
      "@keyframes loginTrace": { from: { transform: "scaleX(0)" }, to: { transform: "scaleX(1)" } },
      // Nobody should have to sit through it: shown finished, straight away.
      "@media (prefers-reduced-motion: reduce)": { "& .login-trace": { animation: "none !important" } },
    }}>
      <Box component="svg" viewBox="0 0 1000 1000" preserveAspectRatio="none" sx={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
        <defs>
          {/* A shade deeper at the top-left, the brand blue by the line: depth without adding anything. */}
          <linearGradient id="loginBlue" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={BRAND.actionDark} />
            <stop offset="0.6" stopColor={BRAND.action} />
          </linearGradient>
          {/* The line only moves left to right, so a widening clip draws it. */}
          <clipPath id="loginTraceClip">
            <rect className="login-trace" width="1000" height="1000"
              style={{ transformOrigin: "0 0", animation: `loginTrace ${DRAW_MS}ms ease-in-out ${DRAW_DELAY_MS}ms both` }} />
          </clipPath>
        </defs>
        <path d={`${WAVE} L0,0 Z`} fill="url(#loginBlue)" />
        <path d={WAVE} clipPath="url(#loginTraceClip)" fill="none" stroke={LOGO_GREEN} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </Box>
      <Box
        component="img"
        src="/Dolphin_logo_white.png"
        alt=""
        sx={{ position: "absolute", top: "9%", left: "5%", width: "clamp(220px, 19vw, 320px)", height: "auto" }}
      />
    </Box>
  );
}

// Stamped at build time (vite.config.ts `define`); tests and tools that skip
// that config see "dev".
const APP_VERSION = typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "dev";
const APP_BUILT_AT = typeof __APP_BUILT_AT__ !== "undefined" && __APP_BUILT_AT__
  ? new Date(__APP_BUILT_AT__).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })
  : "";

/**
 * Page frame: the soft background, the mark and the portal badge. On a desktop
 * the screen splits along the logo's heartbeat line and the form sits on the
 * light side; on a narrow screen it is the centred column. The form sits
 * directly on the background - no card.
 */
export function LoginShell({ title, children }: LoginShellProps) {
  return (
    <Box sx={{
      position: "relative", overflow: "hidden",
      minHeight: "100dvh", display: "flex", alignItems: "center", justifyContent: { xs: "center", md: "flex-end" },
      // The form's centre at about two thirds across: the middle of the light side.
      px: 3, py: 6, pr: { md: "18vw" },
      bgcolor: "#f4f6f9",
      // The illustrated background only for the narrow, centred layout; beside
      // the split its dolphin repeated the logo's.
      backgroundImage: { xs: "url('/login.png')", md: "none" }, backgroundSize: "cover", backgroundPosition: "center", backgroundRepeat: "no-repeat",
    }}>
      <WaveSplit />
      <Box sx={{ position: "relative", width: "100%", maxWidth: { xs: 400, md: 440 }, mt: { md: "8vh" } }}>
        {/* The one screen every user meets before they are anyone, so it is the
            one that has to say whose software this is. Above the portal name,
            not beside it: the product is the constant, the portal is the door.

            mb is 3.5 against the badge's 3 so the two GAPS match, not the two
            numbers: the field below carries 8px of dense-margin of its own, and
            this PNG carries about 3px of transparent canvas under the mark. */}
        <Box
          component="img"
          src="/Dolphin_logo_blue.png"
          alt="Dolphin Hospital Management System"
          sx={{ width: 248, height: "auto", display: { xs: "block", md: "none" }, mx: "auto", mb: 3.5 }}
        />

        {/* The portal name is a LABEL, not a headline: its whole job is to say
            which of two doors you are at, and it was set as a 1.7rem/800 title
            competing with the wordmark for the same job. A pill states it in
            one glance and echoes the rounded fields and button below, so the
            column reads as one designed set rather than a heading stack. */}
        <Box sx={{ display: "flex", justifyContent: "center", mb: 3 }}>
          <Box
            component="span"
            sx={{
              px: 1.75, py: 0.65, borderRadius: 999,
              bgcolor: alpha(BRAND.action, 0.09),
              border: "1px solid", borderColor: alpha(BRAND.action, 0.18),
              color: BRAND.action,
              fontSize: { xs: "0.75rem", md: "0.8rem" }, fontWeight: 700, letterSpacing: "1.1px",
              textTransform: "uppercase", lineHeight: 1.4, whiteSpace: "nowrap",
            }}
          >
            {title}
          </Box>
        </Box>

        {children}

      </Box>
      <Typography variant="caption" sx={{
        display: { xs: "none", md: "block" }, position: "absolute", bottom: 20, right: "18vw", width: 440,
        textAlign: "center", color: "text.secondary",
      }}>
        © {new Date().getFullYear()} UserEx Consulting Pvt Ltd
      </Typography>
      {/* Which build is this? Commit + build time, stamped by vite.config.ts.
          Every deploy rebuilds the screens, so the time moves on each deploy. */}
      <Typography component="div" title="Screens version and build time" sx={{
        position: "absolute", bottom: 6, right: 10, fontSize: 10, lineHeight: 1.2,
        color: "text.disabled", fontVariantNumeric: "tabular-nums", userSelect: "all",
      }}>
        v {APP_VERSION}{APP_BUILT_AT && ` · ${APP_BUILT_AT}`}
      </Typography>
    </Box>
  );
}
