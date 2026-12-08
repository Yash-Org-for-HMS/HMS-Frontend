import { useState } from "react";
import { useRoleTitle } from "@/hooks/useRoleTitle";
import { menuPathsFor } from "@/constants/roles";
import SidebarNav from "@/components/layout/SidebarNav";
import { BRAND } from "@/styles/accents";
import { ThemeProvider } from "@mui/material/styles";
import { createPanelTheme } from "@/theme";
const labTheme = createPanelTheme(BRAND.action, BRAND.actionDark);
import { Outlet, useNavigate, useLocation } from "react-router-dom";
import ModuleGate from "@/components/ModuleGate";
import {
  Box, Drawer, useTheme, useMediaQuery,
} from "@mui/material";
import {
  DashboardRounded, ScienceRounded, SettingsAccessibilityRounded, MenuBookRounded, AssessmentRounded, ReceiptLongRounded,
  PeopleAltRounded, Inventory2Rounded,
} from "@mui/icons-material";
import { useHospitalAuth } from "@/providers/HospitalAuthContext";
import { useEnabledModules } from "@/hooks/useEnabledModules";
import SidebarProductHeader from "@/components/layout/SidebarProductHeader";
import TopBar, { TopBarSpacer } from "@/components/layout/TopBar";
import { floatingSidebarPaper } from "@/components/layout/floatingShell";
import TrialBanner from "@/components/layout/TrialBanner";
import { useAnnouncementBadge } from "@/features/announcements/useAnnouncementBadge";
import { useSocket } from "@/hooks/useSocket";

const drawerWidth = 260;

export default function LabLayout() {
  useRoleTitle("Lab & Radiology");

  const { user } = useHospitalAuth();
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("md"));
  const navigate = useNavigate();
  const location = useLocation();
  const { isModuleEnabled } = useEnabledModules();

  const { unread: announcementsUnread, onAnnouncement, onConnect } = useAnnouncementBadge();
  useSocket({ ANNOUNCEMENT_PUBLISHED: onAnnouncement, connect: onConnect });
  const allItems = [
    { text: "Dashboard", icon: <DashboardRounded />, path: "/lab/dashboard", section: "Overview" },
    { text: "Lab Orders", icon: <ScienceRounded />, path: "/lab/orders", section: "Orders" },
    { text: "Radiology Orders", icon: <SettingsAccessibilityRounded />, path: "/lab/radiology", section: "Orders" },
    { text: "Lab Patients", icon: <PeopleAltRounded />, path: "/lab/patients", section: "Patients" },
    { text: "Radiology Patients", icon: <PeopleAltRounded />, path: "/lab/radiology-patients", section: "Patients" },
    { text: "Billing", icon: <ReceiptLongRounded />, path: "/lab/billing", section: "Billing", module: "Billing" },
    { text: "Billing History", icon: <ReceiptLongRounded />, path: "/lab/billing-history", section: "Billing", module: "Billing" },
    { text: "Lab Catalog", icon: <MenuBookRounded />, path: "/lab/catalog", section: "Catalogs" },
    { text: "Radiology Catalog", icon: <MenuBookRounded />, path: "/lab/radiology-catalog", section: "Catalogs" },
    { text: "Reports", icon: <AssessmentRounded />, path: "/lab/reports", section: "Reports" },
    { text: "Store requests", icon: <Inventory2Rounded />, path: "/lab/store-requests", section: "Store" },
  ];

  const onlyPaths = menuPathsFor(user, "lab");
  const menuItems = onlyPaths ? allItems.filter((i) => onlyPaths.has(i.path)) : allItems;

  const [mobileOpen, setMobileOpen] = useState(false);

  const handleDrawerToggle = () => setMobileOpen(!mobileOpen);
  

  const drawerContent = (
    <Box sx={{ height: "100%", display: "flex", flexDirection: "column", bgcolor: "background.paper", color: "text.primary" }}>
      <SidebarProductHeader compact />
      
      <SidebarNav
        items={menuItems}
        currentPath={location.pathname}
        onNavigate={(path) => { navigate(path); if (isMobile) setMobileOpen(false); }}
        isLocked={(item) => Boolean(item.module) && !isModuleEnabled(item.module!)}
      />

    </Box>
  );

  return (
    <ThemeProvider theme={labTheme}>
    <Box sx={{ display: "flex", minHeight: "100vh", bgcolor: "background.default" }}>
      <TopBar drawerWidth={drawerWidth} onMenu={handleDrawerToggle} announcements={{ count: announcementsUnread, onOpen: () => navigate("/lab/announcements") }} />

      <Box component="nav" sx={{ width: { md: drawerWidth }, flexShrink: { md: 0 } }}>
        <Drawer variant="temporary" open={mobileOpen} onClose={handleDrawerToggle} ModalProps={{ keepMounted: true }} sx={{ display: { xs: "block", md: "none" }, "& .MuiDrawer-paper": { boxSizing: "border-box", width: drawerWidth, borderRight: "none" } }}>
          {drawerContent}
        </Drawer>
        <Drawer variant="permanent" sx={{ display: { xs: "none", md: "block" }, "& .MuiDrawer-paper": floatingSidebarPaper(drawerWidth) }} open>
          {drawerContent}
        </Drawer>
      </Box>

      <Box component="main" sx={{ flexGrow: 1,
          // A flex item defaults to min-width:auto, so it refuses to shrink
          // below its content: one wide table made the whole page scroll
          // sideways instead of the table scrolling inside its own card.
          minWidth: 0, p: 3, width: { md: `calc(100% - ${drawerWidth}px)` }, minHeight: "100vh", display: "flex", flexDirection: "column" }}>
        <TopBarSpacer />
        <TrialBanner />
        <ModuleGate module="Laboratory"><Outlet /></ModuleGate>
      </Box>
    </Box>
    </ThemeProvider>
  );
}
