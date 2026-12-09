import { useState } from "react";
import { useRoleTitle } from "@/hooks/useRoleTitle";
import SidebarNav from "@/components/layout/SidebarNav";
import { Outlet, Navigate, useNavigate, useLocation } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { catchUpEventOnlyScreens } from "@/utils/liveRefresh";
import { BRAND } from "@/styles/accents";
import { ThemeProvider } from "@mui/material/styles";
import { createPanelTheme } from "@/theme";
const hospitalTheme = createPanelTheme(BRAND.action, BRAND.actionDark);
import {
  Box, Drawer, Divider, useTheme, useMediaQuery,
} from "@mui/material";
import {
  DashboardRounded, LocalHospitalRounded, PeopleRounded, CalendarTodayRounded, ApartmentRounded, DomainRounded, BadgeRounded, CardMembershipRounded, AccountTreeRounded, SchemaRounded, MedicalServicesRounded, DatasetRounded, EventNoteRounded, DynamicFormRounded, SecurityRounded, AccountBalanceRounded, AssessmentRounded, HotelRounded, MonitorHeartRounded, VaccinesRounded, MedicationRounded, LocalHotelRounded, ReceiptLongRounded, PriceChangeRounded, FormatListNumberedRounded, UploadFileRounded, HealthAndSafetyRounded,
  Inventory2Rounded,
} from "@mui/icons-material";
import { useHospitalAuth } from "@/providers/HospitalAuthContext";
import { isAdminUser, menuPathsFor, hasRole } from "@/constants/roles";
import { useEnabledModules } from "@/hooks/useEnabledModules";
import SidebarProductHeader from "@/components/layout/SidebarProductHeader";
import TopBar, { TopBarSpacer } from "@/components/layout/TopBar";
import { floatingSidebarPaper } from "@/components/layout/floatingShell";
import TrialBanner from "@/components/layout/TrialBanner";
import { axiosInstance } from "@/api/axios";
import { useAnnouncementBadge } from "@/features/announcements/useAnnouncementBadge";
import { useSocket } from "@/hooks/useSocket";

const drawerWidth = 260;

export default function HospitalLayout() {
  useRoleTitle("Hospital Admin");

  const { user } = useHospitalAuth();
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("lg"));
  const navigate = useNavigate();
  const location = useLocation();

  // Sidebar items; `adminOnly` tabs are hidden from non-admin roles.
  const { unread: announcementsUnread, onAnnouncement, onConnect } = useAnnouncementBadge();
  const queryClient = useQueryClient();
  useSocket({ ANNOUNCEMENT_PUBLISHED: onAnnouncement, connect: () => { onConnect(); catchUpEventOnlyScreens(queryClient); } });
  // In the order a hospital is set up - each step needs the ones above it:
  // profile, settings and modules first; departments before the wards, doctors
  // and staff that belong to them; wards, room classes and beds, then theatres;
  // the charges list after them (a charge can be priced by room class); doctors
  // once there are departments; then the Price Book,
  // which prices all of those (charges, room rent, doctor fees) but adds none of
  // them; staff once there are departments and wards to put them in (postings,
  // reporting lines); logins last. Then the catalogs a
  // hospital fills as it goes, the day-to-day windows, and the reports.
  // Items keep their own adminOnly / module gates.
  const menuItems = [
    { text: "Dashboard", icon: <DashboardRounded />, path: "/hospital/dashboard", section: "Overview" },

    // ── Set up, in this order ──
    // Profile, settings, branches and modules: one page, a tab each (HospitalSetup).
    { text: "Hospital", icon: <LocalHospitalRounded />, path: "/hospital/profile", alsoActiveFor: ["/hospital/settings", "/hospital/branches", "/hospital/module-access"], adminOnly: true, needs: ["H_ADMIN"], section: "Set up - in this order" },
    { text: "Branch settings", icon: <ApartmentRounded />, path: "/hospital/branch-settings", adminOnly: true, needs: ["B_ADMIN"], section: "Set up - in this order" },
    { text: "Departments", icon: <DomainRounded />, path: "/hospital/departments", adminOnly: true, section: "Set up - in this order" },
    // Backend restricts these strictly to H_ADMIN/B_ADMIN (requireRole, no
    // permission-code bypass) - adminOnly here matches that exactly so a
    // custom role never sees a link that would just 403.
    { text: "Ward & Bed Setup", icon: <HotelRounded />, path: "/hospital/facility-setup", adminOnly: true, module: "IPD", section: "Set up - in this order" },
    { text: "Operating Theatres", icon: <MedicalServicesRounded />, path: "/hospital/theatres", adminOnly: true, module: "IPD", section: "Set up - in this order" },
    // After the wards: a charge can be priced by room class, and room classes are set up with the wards.
    { text: "Schedule of Charges", icon: <ReceiptLongRounded />, path: "/hospital/soc", adminOnly: true, section: "Set up - in this order" },
    { text: "Doctors", icon: <MedicalServicesRounded />, path: "/hospital/doctors", adminOnly: true, section: "Set up - in this order" },
    // Prices of everything above: it prices what exists, it does not add it.
    { text: "Price Book", icon: <PriceChangeRounded />, path: "/hospital/price-book", adminOnly: true, section: "Set up - in this order" },
    // People (with or without a login) and who they report to - the one place a
    // person is added. Logins & roles below manages the logins themselves.
    { text: "Staff Directory", icon: <AccountTreeRounded />, path: "/hospital/staff", adminOnly: true, needs: ["H_ADMIN", "HR_ADMIN"], section: "Set up - in this order" },
    // Who reports to whom, and the departments under those who oversee them.
    { text: "Organisation chart", icon: <SchemaRounded />, path: "/hospital/organogram", adminOnly: true, needs: ["H_ADMIN", "HR_ADMIN", "B_ADMIN"], section: "Set up - in this order" },
    { text: "Logins & roles", icon: <BadgeRounded />, path: "/hospital/users", adminOnly: true, needs: ["H_ADMIN"], section: "Set up - in this order" },

    // ── Catalogs and forms, as the hospital needs them ──
    // The data collection workbook, sheet by sheet (backend: H_ADMIN/B_ADMIN).
    { text: "Import from workbook", icon: <UploadFileRounded />, path: "/hospital/setup-import", adminOnly: true, needs: ["H_ADMIN", "B_ADMIN"], section: "Catalogs & forms" },
    { text: "Medicine Catalog", icon: <MedicationRounded />, path: "/hospital/medicines", adminOnly: true, module: "Pharmacy", section: "Catalogs & forms" },
    { text: "Vaccine Catalog", icon: <VaccinesRounded />, path: "/hospital/vaccines", adminOnly: true, section: "Catalogs & forms" },
    // Insurers, TPAs and schemes, and the rate list each bills by (backend: hospital admin only).
    { text: "Insurance & TPA", icon: <HealthAndSafetyRounded />, path: "/hospital/insurance", adminOnly: true, needs: ["H_ADMIN"], section: "Catalogs & forms" },
    { text: "Ward Chart Settings", icon: <MonitorHeartRounded />, path: "/hospital/ward-chart", adminOnly: true, module: "IPD", section: "Catalogs & forms" },
    { text: "Form Builder", icon: <DynamicFormRounded />, path: "/hospital/form-builder", adminOnly: true, section: "Catalogs & forms" },
    // Role Management and the Permission Matrix used to live here, commented
    // out. Both are gone now: every hospital uses the fixed standard role set,
    // and role authoring is removed rather than hidden - see the note in
    // rbac.controller.ts for why.
    { text: "Dropdown lists", icon: <DatasetRounded />, path: "/hospital/lookups", adminOnly: true, section: "Catalogs & forms" },

    // ── Day to day ──
    // Operations: hospital-wide, read-oriented windows into day-to-day activity.
    // Admin-only (mirrors the backend org-wide data view for H_ADMIN); these
    // reuse the existing reception/IPD pages, mounted under the admin shell.
    { text: "All Patients", icon: <PeopleRounded />, path: "/hospital/patients", adminOnly: true, section: "Daily operations" },
    { text: "Appointments", icon: <CalendarTodayRounded />, path: "/hospital/appointments", adminOnly: true, section: "Daily operations" },
    { text: "Patient Queue", icon: <FormatListNumberedRounded />, path: "/hospital/queue", adminOnly: true, section: "Daily operations" },
    { text: "Admissions", icon: <LocalHotelRounded />, path: "/hospital/ipd/admissions", adminOnly: true, module: "IPD", section: "Daily operations" },
    { text: "Bed Board", icon: <HotelRounded />, path: "/hospital/ipd/beds", adminOnly: true, module: "IPD", section: "Daily operations" },
    { text: "Operating List", icon: <EventNoteRounded />, path: "/hospital/ipd/ot-schedule", adminOnly: true, module: "IPD", section: "Daily operations" },
    { text: "Billing Overview", icon: <ReceiptLongRounded />, path: "/hospital/billing", adminOnly: true, module: "Billing", section: "Daily operations" },
    { text: "Store room", icon: <Inventory2Rounded />, path: "/hospital/store-room", adminOnly: true, section: "Daily operations" },
    // Admin-only by design: raising a refund and approving it have to be
    // different people, so this never appears for the desk that raises them.
    { text: "Refund Approvals", icon: <AccountBalanceRounded />, path: "/hospital/refund-approvals", adminOnly: true, module: "Billing", section: "Daily operations" },

    // ── Reports ──
    { text: "Reports", icon: <AssessmentRounded />, path: "/hospital/reports", section: "Reports & finance" },
    // Admin-only: its endpoint (/billing/analytics) is admin-gated, so don't show
    // a tab non-admins can't actually open.
    { text: "Financial Analytics", icon: <AccountBalanceRounded />, path: "/hospital/financials", adminOnly: true, module: "Billing", section: "Reports & finance" },
    { text: "GST Report", icon: <AssessmentRounded />, path: "/hospital/gst-report", adminOnly: true, module: "Billing", section: "Reports & finance" },

    { text: "Audit Logs", icon: <SecurityRounded />, path: "/hospital/audit-logs", adminOnly: true, section: "System" },
  ];

  // Org AND branch admins see everything (mirrors the backend ADMIN_ROLE_CODES
  // bypass). B_ADMIN was previously omitted, which hid every permission-gated
  // tab for branch admins - leaving only the two ungated items (the "2 tabs" bug).
  const isAdmin = isAdminUser(user);
  // An Auditor or HR Admin (15_System_Roles) sees only their part of this panel.
  const onlyPaths = menuPathsFor(user, "hospital");
  const { isModuleEnabled } = useEnabledModules();
  // Module-gated items are NOT hidden - they render with a lock badge so tenants
  // can discover the feature and upgrade (the page itself shows the upsell).
  // adminOnly / permission still gate visibility as before.
  const visibleMenuItems = menuItems.filter(item => {
    if (onlyPaths) return onlyPaths.has(item.path);
    // The server lets only these roles in (a branch admin got four pages that
    // said "Access denied"): don't offer what will refuse.
    const needs = (item as { needs?: string[] }).needs;
    if (needs && !hasRole(user, ...needs)) return false;
    if ((item as any).adminOnly) return isAdmin;   // admin-only tab (e.g. Financial, Operations)
    return true;
  });
  const isLocked = (item: any) => item.module && !isModuleEnabled(item.module);

  // First-run gate: the hospital admin must fill a few required profile details
  // before using the rest of the panel. Completeness is derived from the fields
  // (no flag needed); the gate releases as soon as they're filled + saved.
  const { data: hospitalProfile } = useQuery({
    queryKey: ["hospital-profile"],
    queryFn: async () => (await axiosInstance.get("/hospital/profile")).data.data,
  });
  const profileComplete = !!(
    hospitalProfile &&
    hospitalProfile.officialPhone &&
    hospitalProfile.addressLine1 &&
    hospitalProfile.registrationNumber
  );
  const mustCompleteProfile =
    isAdmin && !!hospitalProfile && !profileComplete && location.pathname !== "/hospital/profile";

  const [mobileOpen, setMobileOpen] = useState(false);

  const handleDrawerToggle = () => {
    setMobileOpen(!mobileOpen);
  };

  const drawerContent = (
    <Box
      sx={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        bgcolor: "background.paper",
        color: "text.primary",
      }}
    >
      <SidebarProductHeader compact />
      
      <SidebarNav
        items={visibleMenuItems}
        currentPath={location.pathname}
        onNavigate={(path) => { navigate(path); if (isMobile) setMobileOpen(false); }}
        isLocked={isLocked}
      />
      
      <Divider sx={{ borderColor: "divider" }} />

      {/* User card at bottom */}
    </Box>
  );

  // Until the required profile details are filled, keep the admin on the profile page.
  if (mustCompleteProfile) {
    return <Navigate to="/hospital/profile" replace />;
  }

  return (
    <ThemeProvider theme={hospitalTheme}>
    <Box sx={{ display: "flex", minHeight: "100vh", bgcolor: "background.default" }}>
      {/* ── Topbar ──────────────────────────────────────── */}
      <TopBar drawerWidth={drawerWidth} onMenu={handleDrawerToggle} announcements={{ count: announcementsUnread, onOpen: () => navigate("/hospital/announcements") }} />

      {/* ── Sidebar ─────────────────────────────────────── */}
      <Box
        component="nav"
        sx={{ width: { lg: drawerWidth }, flexShrink: { lg: 0 } }}
      >
        <Drawer
          variant="temporary"
          open={mobileOpen}
          onClose={handleDrawerToggle}
          ModalProps={{ keepMounted: true }}
          sx={{
            display: { xs: "block", lg: "none" },
            "& .MuiDrawer-paper": {
              boxSizing: "border-box",
              width: drawerWidth,
              borderRight: "none"
            }
          }}
        >
          {drawerContent}
        </Drawer>
        <Drawer
          variant="permanent"
          sx={{
            display: { xs: "none", lg: "block" },
            "& .MuiDrawer-paper": floatingSidebarPaper(drawerWidth)
          }}
          open
        >
          {drawerContent}
        </Drawer>
      </Box>

      {/* ── Main Content Area ─────────────────────────── */}
      <Box
        component="main"
        sx={{
          flexGrow: 1,
          // A flex item defaults to min-width:auto, so it refuses to shrink
          // below its content: one wide table made the whole page scroll
          // sideways instead of the table scrolling inside its own card.
          minWidth: 0,
          p: 3,
          width: { lg: `calc(100% - ${drawerWidth}px)` },
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <TopBarSpacer />
        <TrialBanner />
        <Outlet />
      </Box>
    </Box>
    </ThemeProvider>
  );
}
