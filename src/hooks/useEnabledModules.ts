import { useQuery } from "@tanstack/react-query";
import { axiosInstance } from "@/api/axios";

/**
 * The modules enabled for the logged-in hospital user, used to hide nav items
 * for modules the hospital doesn't have. The backend is the real gate (it 403s
 * disabled-module routes); this is purely UX so users don't see dead links.
 *
 * Fail-open: while loading, or if the call errors, items are NOT hidden - we
 * never hide a working feature on a transient fetch issue; the API still
 * enforces. Only once we know a module is disabled do we hide it.
 */
export function useEnabledModules() {
  // Only probe module access when there's a hospital session. A component that
  // renders on the super-admin portal too would otherwise fire a hospital-realm
  // request with no hospital token, 401s, and the axios interceptor hard-
  // redirects the whole window to /hospital/login (bouncing you off the
  // super-admin portal).
  const hasHospitalSession =
    typeof window !== "undefined" && !!sessionStorage.getItem("hospitalAccessToken");

  const { data, isPending, isError, fetchStatus } = useQuery({
    queryKey: ["enabled-modules"],
    queryFn: async () =>
      (await axiosInstance.get("/hospital/module-access")).data.data as {
        enabledModules: string[];
        planModules: string[];
        smsEnabled?: boolean;
      },
    enabled: hasHospitalSession,
    // A minute, not five: the SMS switch rides on this answer, and a doctor
    // should not see "Send visit SMS" for long after the admin turned SMS off.
    // Refetched only on mount / window focus when stale - never polled.
    staleTime: 60 * 1000,
  });

  const enabled = new Set(data?.enabledModules ?? []);

  // Whether the answer is still outstanding - as opposed to known, or given
  // up on. Callers that must not act before the answer arrives wait on this
  // rather than on `loaded`, which stays false forever when the request
  // fails and would strand them. An errored or idle query is NOT deciding:
  // fail-open is the deliberate posture here, and the API is the real gate.
  const deciding = hasHospitalSession && isPending && !isError && fetchStatus !== "idle";

  return {
    loaded: !!data,
    deciding,
    enabledModules: enabled,
    /** True if the item should be shown. No module tag → always shown. */
    isModuleEnabled: (moduleKey?: string) => !moduleKey || !data || enabled.has(moduleKey),
    /**
     * SMS switched on in Hospital settings. Unlike modules this is NOT
     * fail-open: until it is known to be on, SMS buttons and tick boxes stay
     * hidden (the outbox refuses to send when it is off anyway).
     */
    smsEnabled: data?.smsEnabled === true,
  };
}
