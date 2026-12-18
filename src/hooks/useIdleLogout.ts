import { useEffect, useRef } from "react";
import { useToast } from "@/providers/ToastContext";

/** Signed out after this long with no mouse, keyboard or touch (security pre-audit, Dec 18 2026). */
export const IDLE_LOGOUT_MS = 15 * 60_000;
const WARN_BEFORE_MS = 60_000;
const CHECK_EVERY_MS = 15_000;
const SHARE_EVERY_MS = 5_000;
const SHARED_PREFIX = "dolphin:active:";
const EVENTS = ["mousemove", "mousedown", "keydown", "wheel", "touchstart", "scroll"] as const;

function sharedLast(key: string | null | undefined): number {
  if (!key) return 0;
  try {
    return Number(localStorage.getItem(SHARED_PREFIX + key)) || 0;
  } catch {
    return 0;
  }
}

/**
 * Sign out a screen left unattended: a shared desk must not stay open on a
 * patient's record. Only the person's own input counts - live panels refreshing
 * themselves do not. Time is read from the clock, so a computer that slept
 * past the limit signs out as soon as it wakes. Saves waiting to be sent while
 * offline are kept by logout, so nothing typed and saved is lost.
 *
 * `shareKey` (the sign-in's session) joins tabs of the same sign-in: a
 * duplicated tab in the background must not sign out the one being worked in,
 * so the last input in ANY of them counts.
 */
export function useIdleLogout(signedIn: boolean, logout: () => void | Promise<void>, shareKey?: string | null): void {
  const toast = useToast();
  const last = useRef(0);
  const warned = useRef(false);
  const logoutRef = useRef(logout);
  useEffect(() => {
    logoutRef.current = logout;
  }, [logout]);

  useEffect(() => {
    if (!signedIn) return;
    last.current = Date.now();
    warned.current = false;
    let signingOut = false;
    let sharedAt = 0;
    const seen = () => {
      const now = Date.now();
      last.current = now;
      warned.current = false;
      if (shareKey && now - sharedAt >= SHARE_EVERY_MS) {
        sharedAt = now;
        try {
          localStorage.setItem(SHARED_PREFIX + shareKey, String(now));
        } catch {
          // Storage blocked: this tab counts on its own.
        }
      }
    };
    const check = () => {
      const idle = Date.now() - Math.max(last.current, sharedLast(shareKey));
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
    seen();
    EVENTS.forEach((e) => window.addEventListener(e, seen, { passive: true }));
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    // Back from sleep or a hidden tab: check at once rather than at the next tick.
    document.addEventListener("visibilitychange", check);
    return () => {
      EVENTS.forEach((e) => window.removeEventListener(e, seen));
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [signedIn, toast, shareKey]);
}
