import { createContext, useContext, useState, useEffect, useCallback, useMemo, type ReactNode } from "react";
import { currentUserId, forgetReads, forgetUnclaimedReads } from "@/offline/readCache";
import { getApiErrorMessage } from "@/utils/apiError";
import { axiosInstance } from "@/api/axios";
import { useNavigate } from "react-router-dom";
import { useToast } from "./ToastContext";
import { useIdleLogout } from "@/hooks/useIdleLogout";
import { homeForUser, type HeldRole, type RoleFeatures } from "@/constants/roles";

export interface HospitalUser {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  /** What they sign in with when they have no email (absent on older sessions). */
  loginId?: string | null;
  employeeCode: string | null;
  role: string;
  roleName: string;
  /** Every role held, primary first (several per person, per facility). Absent on older sessions. */
  roles?: HeldRole[];
  /** Each held role's pages, home and actions, as the server sent them on load. */
  features?: Record<string, RoleFeatures>;
}

export interface HospitalInfo {
  id: string;
  name: string;
  code: string;
  logoUrl: string | null;
}

export interface BranchInfo {
  id: string;
  name: string;
  code: string;
}

export interface AllowedBranch {
  branchId: string;
  branchName: string;
  branchCode: string;
}

interface HospitalAuthContextType {
  user: HospitalUser | null;
  hospital: HospitalInfo | null;
  branch: BranchInfo | null;
  isAuthenticated: boolean;
  loading: boolean;
  sessionId: string | null;
  // Multi-branch access
  availableBranches: AllowedBranch[];
  activeBranchId: string | null;
  isOrgAdmin: boolean;
  setActiveBranch: (branchId: string | null) => void;
  login: (
    token: string,
    refresh: string,
    userData: HospitalUser,
    hospitalData: HospitalInfo,
    branchData: BranchInfo | null,
    sessionId: string,
  ) => void;
  updateHospital: (hospitalData: Partial<HospitalInfo>) => void;
  logout: () => void;
}

const HospitalAuthContext = createContext<HospitalAuthContextType | undefined>(undefined);

export function HospitalAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<HospitalUser | null>(null);
  const [hospital, setHospital] = useState<HospitalInfo | null>(null);
  const [branch, setBranch] = useState<BranchInfo | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [availableBranches, setAvailableBranches] = useState<AllowedBranch[]>([]);
  const [activeBranchId, setActiveBranchIdState] = useState<string | null>(
    () => sessionStorage.getItem("activeBranchId"),
  );
  const [isOrgAdmin, setIsOrgAdmin] = useState(false);
  const navigate = useNavigate();
  const toast = useToast();

  // Persist the active branch to sessionStorage so the axios interceptor sends
  // it as the X-Branch-Id header on every hospital-portal request. "No branch"
  // is remembered too (activeBranchAll): for an org admin it is the "All
  // branches" view they chose, and a refresh must not quietly swap it for their
  // home branch.
  const setActiveBranch = useCallback((branchId: string | null) => {
    if (branchId) {
      sessionStorage.setItem("activeBranchId", branchId);
      sessionStorage.removeItem("activeBranchAll");
    } else {
      sessionStorage.removeItem("activeBranchId");
      sessionStorage.setItem("activeBranchAll", "1");
    }
    setActiveBranchIdState(branchId);
  }, []);

  // Load the branches this user may access (org admin → all; others → assigned).
  const loadBranches = useCallback(async () => {
    try {
      const res = await axiosInstance.get("/hospital-auth/my-branches");
      const data = res.data?.data;
      const branches: AllowedBranch[] = data?.branches ?? [];
      setAvailableBranches(branches);
      setIsOrgAdmin(Boolean(data?.isOrgAdmin));
      // What each role this login holds may open (backend lib/roleCatalog.ts),
      // fresh on every load - so a session saved before a role's pages changed
      // follows the change without signing in again.
      if (data?.roleFeatures) {
        setUser((prev) => {
          if (!prev) return prev;
          const next = { ...prev, features: data.roleFeatures as Record<string, RoleFeatures> };
          sessionStorage.setItem("hospitalUser", JSON.stringify(next));
          return next;
        });
      }

      // Default the active branch if none stored yet (or the stored one vanished).
      // An org admin who chose "All branches" stays there across a refresh.
      const stored = sessionStorage.getItem("activeBranchId");
      const storedValid = stored && branches.some((b) => b.branchId === stored);
      const choseAll = !stored && Boolean(data?.isOrgAdmin) && sessionStorage.getItem("activeBranchAll") === "1";
      if (!storedValid && !choseAll) {
        const fallback = data?.activeBranchId ?? (branches[0]?.branchId ?? null);
        setActiveBranch(fallback);
      }
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Failed to load your accessible branches"));
    }
  }, [setActiveBranch, toast]);

  useEffect(() => {
    // Check if token and user data exist on mount
    const token = sessionStorage.getItem("hospitalAccessToken");
    const storedUser = sessionStorage.getItem("hospitalUser");
    const storedHospital = sessionStorage.getItem("hospitalInfo");
    const storedBranch = sessionStorage.getItem("hospitalBranch");
    const storedSession = sessionStorage.getItem("hospitalSessionId");

    if (token && storedUser && storedHospital) {
      try {
        setUser(JSON.parse(storedUser));
        setHospital(JSON.parse(storedHospital));
        if (storedBranch) setBranch(JSON.parse(storedBranch));
        if (storedSession) setSessionId(storedSession);
        void loadBranches();
      } catch (err) {
        console.error("Failed to parse hospital user from local storage", err);
        logout();
      }
    } else {
      // Nobody signed in here: clear what a closed tab left behind.
      void forgetUnclaimedReads().catch(() => undefined);
    }
    setLoading(false);
    // Mount-only: reads sessionStorage once. loadBranches/logout are stable
    // (useCallback), so omitting them here doesn't risk a stale closure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const login = useCallback((
    token: string,
    refresh: string,
    userData: HospitalUser,
    hospitalData: HospitalInfo,
    branchData: BranchInfo | null,
    sessId: string,
  ) => {
    sessionStorage.setItem("hospitalAccessToken", token);
    sessionStorage.setItem("hospitalRefreshToken", refresh);
    sessionStorage.setItem("hospitalUser", JSON.stringify(userData));
    sessionStorage.setItem("hospitalInfo", JSON.stringify(hospitalData));
    if (branchData) {
      sessionStorage.setItem("hospitalBranch", JSON.stringify(branchData));
    }
    sessionStorage.setItem("hospitalSessionId", sessId);

    setUser(userData);
    setHospital(hospitalData);
    setBranch(branchData);
    setSessionId(sessId);

    // Seed the active branch with the user's home branch, then refine from the
    // server's allowed-branch list.
    setActiveBranch(branchData?.id ?? null);
    // A fresh sign-in starts as it always did - "All branches" is a choice made after it.
    sessionStorage.removeItem("activeBranchAll");
    void loadBranches();

    // Role-based redirect: the primary role's panel (constants/roles.ts).
    navigate(homeForUser(userData));
  }, [navigate, setActiveBranch, loadBranches]);

  const updateHospital = useCallback((hospitalData: Partial<HospitalInfo>) => {
    setHospital((prev) => {
      if (!prev) return prev;
      const updated = { ...prev, ...hospitalData };
      sessionStorage.setItem("hospitalInfo", JSON.stringify(updated));
      return updated;
    });
  }, []);

  const logout = useCallback(async () => {
    try {
      if (sessionId) {
        await axiosInstance.post(
          "/hospital-auth/logout",
          { sessionId },
          {
            headers: {
              Authorization: `Bearer ${sessionStorage.getItem("hospitalAccessToken")}`,
            },
          }
        );
      }
    } catch (err) {
      console.error("Error logging out from server", err);
    } finally {
      // What "works offline" pages kept for this user leaves the computer with them
      // (saves still waiting stay, to be sent when they next sign in here).
      void forgetReads(currentUserId());
      sessionStorage.removeItem("hospitalAccessToken");
      sessionStorage.removeItem("hospitalRefreshToken");
      sessionStorage.removeItem("hospitalUser");
      sessionStorage.removeItem("hospitalInfo");
      sessionStorage.removeItem("hospitalBranch");
      sessionStorage.removeItem("hospitalSessionId");
      sessionStorage.removeItem("activeBranchId");
      sessionStorage.removeItem("activeBranchAll");

      setUser(null);
      setHospital(null);
      setBranch(null);
      setSessionId(null);
      setAvailableBranches([]);
      setActiveBranchIdState(null);
      setIsOrgAdmin(false);

      navigate("/hospital/login");
    }
  }, [sessionId, navigate]);

  // A desk left unattended signs out (security pre-audit, Dec 18 2026).
  useIdleLogout(!!user, logout, sessionId);

  // The file cookie is one per browser, sign-ins one per tab: ask for this
  // tab's when it opens and whenever it comes back to the front, so files open
  // as the person looking at them (backend /hospital-auth/file-pass).
  useEffect(() => {
    if (!user) return;
    let askedAt = 0;
    const ask = () => {
      if (document.visibilityState !== "visible" || Date.now() - askedAt < 10_000) return;
      askedAt = Date.now();
      void axiosInstance.post("/hospital-auth/file-pass").catch(() => undefined);
    };
    ask();
    document.addEventListener("visibilitychange", ask);
    return () => document.removeEventListener("visibilitychange", ask);
  }, [user]);

  // Without this, every one of this provider's 23 consumers re-rendered on any
  // provider re-render (branch switch, loading flip, etc.), since a fresh
  // object literal was passed as the context value every time.
  const value = useMemo(
    () => ({
      user,
      hospital,
      branch,
      isAuthenticated: !!user,
      loading,
      sessionId,
      availableBranches,
      activeBranchId,
      isOrgAdmin,
      setActiveBranch,
      login,
      updateHospital,
      logout,
    }),
    [user, hospital, branch, loading, sessionId, availableBranches, activeBranchId, isOrgAdmin, setActiveBranch, login, updateHospital, logout]
  );

  return (
    <HospitalAuthContext.Provider value={value}>
      {children}
    </HospitalAuthContext.Provider>
  );
}

export function useHospitalAuth() {
  const context = useContext(HospitalAuthContext);
  if (context === undefined) {
    throw new Error("useHospitalAuth must be used within a HospitalAuthProvider");
  }
  return context;
}

/** The hospital login, or undefined outside the hospital panels (the super
 *  admin's pages) - for shared pieces such as a bill's "Printed By" line. */
export function useOptionalHospitalAuth() {
  return useContext(HospitalAuthContext);
}
