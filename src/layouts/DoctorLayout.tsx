import { alpha, BRAND } from "@/styles/accents";
import { useRoleTitle } from "@/hooks/useRoleTitle";
import SidebarNav from "@/components/layout/SidebarNav";
import { ThemeProvider } from "@mui/material/styles";
import { createPanelTheme } from "@/theme";
const doctorTheme = createPanelTheme(BRAND.action, BRAND.actionDark);
import { useState } from "react";
import { Outlet, useNavigate, useLocation } from "react-router-dom";
import ModuleGate from "@/components/ModuleGate";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Box, Drawer, Divider, useTheme, useMediaQuery,
} from "@mui/material";
import {
  DashboardRounded, PeopleAltRounded, GroupsRounded, QueueRounded, EventNoteRounded, EventBusyRounded, ScienceRounded, AssessmentRounded, AirlineSeatFlatRounded, DoneAllRounded, DrawRounded, MonitorHeartRounded,
} from "@mui/icons-material";
import { holdsHome, isResidentOnly } from "@/constants/roles";
import { useEnabledModules } from "@/hooks/useEnabledModules";
import { useHospitalAuth } from "@/providers/HospitalAuthContext";
import SidebarProductHeader from "@/components/layout/SidebarProductHeader";
import TopBar, { TopBarSpacer } from "@/components/layout/TopBar";
import { floatingSidebarPaper } from "@/components/layout/floatingShell";
import TrialBanner from "@/components/layout/TrialBanner";
import { axiosInstance } from "@/api/axios";
import { useSocket } from "@/hooks/useSocket";
import { DASHBOARD_POLL_MS, LIVE_DASHBOARD_FALLBACK_MS } from "@/constants/intervals";
import { refetchUnlessFresh, queueEventConcerns, catchUpEventOnlyScreens, isAboutAnotherDoctor } from "@/utils/liveRefresh";
import { useAnnouncementBadge } from "@/features/announcements/useAnnouncementBadge";

const drawerWidth = 260;

export default function DoctorLayout() {
  useRoleTitle("Doctor");

  const { user } = useHospitalAuth();
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("md"));
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [mobileOpen, setMobileOpen] = useState(false);

  // Sidebar notification counts (unread results, patients waiting), and the
  // dashboard, refresh on queue/order socket events - both kinds: the results
  // count and the dashboard's critical results are lab work. The lab desk tells
  // the ordering doctor wherever they are working (lib/realtime.ts), so while
  // connected the poll is only a safety net; without the connection, every
  // minute as before.
  const { unread: announcementsUnread, onAnnouncement, onConnect } = useAnnouncementBadge();
  const { connected } = useSocket({
    QUEUE_UPDATED: (payload?: unknown) => {
      // A resident's note or order to co-sign, or one co-signed: sent only to
      // the two doctors concerned (backend wardRound).
      if ((payload as { area?: string } | undefined)?.area === "cosign") {
        queryClient.invalidateQueries({ queryKey: ["ward-round-cosign"] });
        queryClient.invalidateQueries({ queryKey: ["role-home", "ward-round"] });
        queryClient.invalidateQueries({ queryKey: ["doctor-badges"] });
        return;
      }
      // A test paid for at the counter changes nothing a doctor sees.
      if (!queueEventConcerns(payload, "opd", "lab")) return;
      // Nor does another doctor's patient.
      if (isAboutAnotherDoctor(payload, user?.id)) return;
      queryClient.invalidateQueries({ queryKey: ["doctor-badges"] });
      queryClient.invalidateQueries({ queryKey: ["doctor-dashboard-stats"] });
    },
    ANNOUNCEMENT_PUBLISHED: onAnnouncement,
    connect: () => {
      onConnect();
      catchUpEventOnlyScreens(queryClient);
      refetchUnlessFresh(queryClient, ["doctor-badges"]);
      refetchUnlessFresh(queryClient, ["doctor-dashboard-stats"]);
    },
  });
  const { data: badges } = useQuery({
    queryKey: ["doctor-badges"],
    queryFn: async () => (await axiosInstance.get("/doctor/badges")).data.data as { resultsReady: number; queueWaiting: number; toCosign?: number; certificatesToSign?: number },
    refetchInterval: connected ? LIVE_DASHBOARD_FALLBACK_MS : DASHBOARD_POLL_MS,
    refetchOnWindowFocus: true,
  });

  const { isModuleEnabled } = useEnabledModules();
  const menuItems = [
    // A resident's own home: the patients in hospital under their department.
    ...(holdsHome(user, "/doctor/ward-round") ? [{ text: "Ward round", icon: <AirlineSeatFlatRounded />, path: "/doctor/ward-round", badge: 0, section: "Overview" }] : []),
    { text: "Dashboard", icon: <DashboardRounded />, path: "/doctor/dashboard", badge: 0, section: "Overview" },
    // Residents' notes and orders to co-sign: shown while there are some (or
    // the page is open); a resident always has their own waiting list.
    ...(isResidentOnly(user)
      ? [{ text: "Waiting for co-sign", icon: <DoneAllRounded />, path: "/doctor/cosign", badge: 0, section: "Overview" }]
      : (badges?.toCosign || location.pathname === "/doctor/cosign")
        ? [{ text: "To co-sign", icon: <DoneAllRounded />, path: "/doctor/cosign", badge: badges?.toCosign || 0, section: "Overview" }]
        : []),
    // Certificates MRD prepared in this doctor's name: shown while some wait (or the page is open).
    ...((badges?.certificatesToSign || location.pathname === "/doctor/certificates")
      ? [{ text: "Certificates to sign", icon: <DrawRounded />, path: "/doctor/certificates", badge: badges?.certificatesToSign || 0, section: "Overview" }]
      : []),
    { text: "My Queue", icon: <QueueRounded />, path: "/doctor/queue", badge: badges?.queueWaiting || 0, section: "My Work" },
    // The MO records OPD vitals for patients waiting to be seen.
    ...(isResidentOnly(user)
      ? [{ text: "OPD vitals", icon: <MonitorHeartRounded />, path: "/doctor/opd-vitals", badge: 0, section: "My Work" }]
      : []),
    { text: "My Patients", icon: <PeopleAltRounded />, path: "/doctor/patients", badge: 0, section: "My Work" },
    // A consultant's in-patients too (a resident has it as their home, above):
    // without it the page was reachable only by typing its address.
    ...(!holdsHome(user, "/doctor/ward-round") ? [{ text: "Ward round", icon: <AirlineSeatFlatRounded />, path: "/doctor/ward-round", badge: 0, section: "My Work", module: "IPD" }] : []),
    { text: "All Patients", icon: <GroupsRounded />, path: "/doctor/all-patients", badge: 0, section: "My Work" },
    { text: "Results", icon: <ScienceRounded />, path: "/doctor/results", badge: badges?.resultsReady || 0, section: "My Work", module: "Laboratory" },
    // Kept beside the other My Work entries. The heading below is emitted when
    // the section changes from the previous row, so an item listed away from
    // its own group prints that group's heading a second time.
    { text: "My Leave", icon: <EventBusyRounded />, path: "/doctor/leaves", badge: 0, section: "My Work" },
    { text: "My Reports", icon: <AssessmentRounded />, path: "/doctor/reports", badge: 0, section: "Insights" },
  ];

  const handleDrawerToggle = () => setMobileOpen(!mobileOpen);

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
      {/* Logo / Header */}
      <SidebarProductHeader compact />

      {/* Navigation */}
      <SidebarNav
        items={menuItems}
        currentPath={location.pathname}
        onNavigate={(path) => { navigate(path); if (isMobile) setMobileOpen(false); }}
        isLocked={(item) => Boolean(item.module) && !isModuleEnabled(item.module!)}
        sx={{ px: 1.5, pt: 2 }}
      />

      <Divider sx={{ borderColor: alpha(BRAND.action, 0.1) }} />

      {/* User card at bottom */}
    </Box>
  );

  return (
    <ThemeProvider theme={doctorTheme}>
    <Box sx={{ display: "flex", minHeight: "100vh", bgcolor: "background.default" }}>
      {/* Mobile Topbar */}
      <TopBar drawerWidth={drawerWidth} onMenu={handleDrawerToggle} announcements={{ count: announcementsUnread, onOpen: () => navigate("/doctor/announcements") }} />

      {/* Sidebar */}
      <Box component="nav" sx={{ width: { md: drawerWidth }, flexShrink: { md: 0 } }}>
        <Drawer
          variant="temporary"
          open={mobileOpen}
          onClose={handleDrawerToggle}
          ModalProps={{ keepMounted: true }}
          sx={{
            display: { xs: "block", md: "none" },
            "& .MuiDrawer-paper": { boxSizing: "border-box", width: drawerWidth, borderRight: "none" },
          }}
        >
          {drawerContent}
        </Drawer>
        <Drawer
          variant="permanent"
          sx={{
            display: { xs: "none", md: "block" },
            "& .MuiDrawer-paper": floatingSidebarPaper(drawerWidth)
          }}
          open
        >
          {drawerContent}
        </Drawer>
      </Box>

      {/* Main Content */}
      <Box
        component="main"
        sx={{
          flexGrow: 1,
          // A flex item defaults to min-width:auto, so it refuses to shrink
          // below its content: one wide table made the whole page scroll
          // sideways instead of the table scrolling inside its own card.
          minWidth: 0, p: { xs: 2, md: 3 },
          width: { md: `calc(100% - ${drawerWidth}px)` },
          minHeight: "100vh", display: "flex", flexDirection: "column",
        }}
      >
        <TopBarSpacer />
        <TrialBanner />
        <ModuleGate module="Doctor"><Outlet /></ModuleGate>
      </Box>
    </Box>
    </ThemeProvider>
  );
}
