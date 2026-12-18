import { useEffect, useRef } from "react";
import { useToast } from "@/providers/ToastContext";

/** Signed out after this long with no mouse, keyboard or touch (security pre-audit, Dec 18 2026). */
export const IDLE_LOGOUT_MS = 15 * 60_000;
const WARN_BEFORE_MS = 60_000;
const CHECK_EVERY_MS = 15_000;
const EVENTS = ["mousemove", "mousedown", "keydown", "wheel", "touchstart", "scroll"] as const;

/**
 * Sign out a screen left unattended: a shared desk must not stay open on a
 * patient's record. Only the person's own input counts - live panels refreshing
 * themselves do not. Time is read from the clock, so a computer that slept
 * past the limit signs out as soon as it wakes. Saves waiting to be sent while
 * offline are kept by logout, so nothing typed and saved is lost.
 */
export function useIdleLogout(signedIn: boolean, logout: () => void | Promise<void>): void {
  const toast = useToast();
  const last = useRef(Date.now());
  const warned = useRef(false);
  const logoutRef = useRef(logout);
  logoutRef.current = logout;

  useEffect(() => {
    if (!signedIn) return;
    last.current = Date.now();
    warned.current = false;
    let signingOut = false;
    const seen = () => {
      last.current = Date.now();
      warned.current = false;
    };
    const check = () => {
      const idle = Date.now() - last.current;
      if (signingOut) return;
      if (idle >= IDLE_LOGOUT_MS) {
        // Once: logout is still talking to the server on the next tick.
        signingOut = true;
        void logoutRef.current();
      } else if (idle >= IDLE_LOGOUT_MS - WARN_BEFORE_MS && !warned.current) {
        warned.current = true;
        toast.warning("No activity for a while - you will be signed out in 1 minute. Move the mouse or press a key to stay signed in.");
      }
    };
    EVENTS.forEach((e) => window.addEventListener(e, seen, { passive: true }));
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    // Back from sleep or a hidden tab: check at once rather than at the next tick.
    document.addEventListener("visibilitychange", check);
    return () => {
      EVENTS.forEach((e) => window.removeEventListener(e, seen));
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [signedIn, toast]);
}
