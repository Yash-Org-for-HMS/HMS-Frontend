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
  Box, Drawer, Divider, useTheme, useMediaQuery, InputBase, IconButton, Typography,
} from "@mui/material";
import { SearchRounded, CloseRounded } from "@mui/icons-material";
import { useHospitalAuth } from "@/providers/HospitalAuthContext";
import { isAdminUser } from "@/constants/roles";
import { visibleHospitalMenu, filterHospitalMenu } from "./hospitalMenu";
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
  // One entry per category; each page keeps its own access rule (hospitalMenu.tsx).
  const visibleMenuItems = visibleHospitalMenu(user);
  // Org AND branch admins see everything (mirrors the backend ADMIN_ROLE_CODES bypass).
  const isAdmin = isAdminUser(user);
  const { isModuleEnabled } = useEnabledModules();
  // Module-gated pages are NOT hidden - they render with a lock badge so tenants
  // can discover the feature and upgrade (the page itself shows the upsell).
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
  // The find box: the menu shows only what matches, every group open.
  const [find, setFind] = useState("");
  const shownItems = filterHospitalMenu(visibleMenuItems, find);
  const go = (path: string) => { setFind(""); navigate(path); if (isMobile) setMobileOpen(false); };
  const firstMatch = shownItems[0] ? (shownItems[0].children?.[0]?.path ?? shownItems[0].path) : null;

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

      {/* Find a page: type a few letters, Enter opens the first match, Esc clears. */}
      <Box sx={{ px: 2, pt: 1.5 }}>
        <Box sx={{
          display: "flex", alignItems: "center", gap: 0.75, px: 1.25, py: 0.5, borderRadius: 2,
          border: "1px solid", borderColor: find ? "primary.main" : "divider", bgcolor: "background.default",
        }}>
          <SearchRounded sx={{ fontSize: 18, color: "text.secondary" }} />
          <InputBase
            value={find}
            onChange={(e) => setFind(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setFind("");
              if (e.key === "Enter" && firstMatch) go(firstMatch);
            }}
            placeholder="Find a page"
            inputProps={{ "aria-label": "Find a page in the menu" }}
            sx={{ flex: 1, fontSize: "0.875rem" }}
          />
          {find && (
            <IconButton size="small" aria-label="Clear" onClick={() => setFind("")} sx={{ p: 0.25 }}>
              <CloseRounded sx={{ fontSize: 16 }} />
            </IconButton>
          )}
        </Box>
      </Box>

      {find && !shownItems.length ? (
        <Typography variant="body2" sx={{ px: 3, py: 2, color: "text.secondary", flex: 1 }}>
          No page matches "{find.trim()}".
        </Typography>
      ) : (
        <SidebarNav
          items={shownItems}
          currentPath={location.pathname}
          onNavigate={go}
          isLocked={isLocked}
          openAll={!!find.trim()}
          sx={{ pt: 1 }}
        />
      )}
      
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
