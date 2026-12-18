import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import type { ReactNode } from "react";
import { ToastProvider } from "@/providers/ToastContext";
import { useIdleLogout, IDLE_LOGOUT_MS } from "./useIdleLogout";

const wrapper = ({ children }: { children: ReactNode }) => <ToastProvider>{children}</ToastProvider>;

describe("useIdleLogout", () => {
  afterEach(() => vi.useRealTimers());

  it("signs out after 15 idle minutes, and activity restarts the count", () => {
    vi.useFakeTimers();
    const logout = vi.fn();
    renderHook(() => useIdleLogout(true, logout), { wrapper });

    act(() => { vi.advanceTimersByTime(IDLE_LOGOUT_MS - 60_000); });
    act(() => { window.dispatchEvent(new Event("keydown")); });
    act(() => { vi.advanceTimersByTime(IDLE_LOGOUT_MS - 60_000); });
    expect(logout).not.toHaveBeenCalled();

    act(() => { vi.advanceTimersByTime(75_000); });
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it("does nothing while signed out", () => {
    vi.useFakeTimers();
    const logout = vi.fn();
    renderHook(() => useIdleLogout(false, logout), { wrapper });
    act(() => { vi.advanceTimersByTime(IDLE_LOGOUT_MS * 2); });
    expect(logout).not.toHaveBeenCalled();
  });
});
