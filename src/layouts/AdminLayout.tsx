import { useState, useEffect, type ReactNode } from "react";
import { TRIALS_OFFERED } from "@/constants/commercial";
import { isNavItemActive } from "@/components/layout/navActive";
import { Outlet, useNavigate, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Box,
  Drawer,
  AppBar,
  Toolbar,
  List,
  Typography,
  Divider,
  IconButton,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  useTheme,
  useMediaQuery,
  } from "@mui/material";
import {
  Menu as MenuIcon,
  DashboardRounded,
  LocalHospitalRounded,
  PeopleAltRounded,
  TimerRounded,
  CardMembershipRounded,
  CategoryRounded,
  ReceiptLongRounded,
  CreditCardRounded,
  SystemUpdateAltRounded,
  AdminPanelSettingsRounded,
  SecurityRounded,
  HistoryRounded,
  NotificationsActiveRounded,
  AssessmentRounded,
  CampaignRounded,
  SmsRounded,
} from "@mui/icons-material";
import { useAuth } from "@/providers/AuthContext";
import SidebarProductHeader from "@/components/layout/SidebarProductHeader";
import SidebarSearch from "@/components/layout/SidebarSearch";
import SidebarUserCard from "@/components/layout/SidebarUserCard";
import ScrollFade from "@/components/layout/ScrollFade";
import { NEUTRAL, alpha, BRAND } from "@/styles/accents";
import { ThemeProvider } from "@mui/material/styles";
import { createPanelTheme } from "@/theme";
const adminTheme = createPanelTheme(BRAND.action, BRAND.actionDark);

const drawerWidth = 260;

export default function AdminLayout() {
  useEffect(() => {
    document.title = "Dolphin | Super Admin";
  }, []);

  const { user, logout } = useAuth();
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("lg"));
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useTranslation();

  // Grouped navigation that follows the tenant lifecycle so the flow reads
  // top-to-bottom: see the overview → work the sales pipeline → manage tenants →
  // control access → configure the platform → audit.
  const navGroups: { heading: string | null; items: { text: string; icon: ReactNode; path: string }[] }[] = [
    {
      heading: t("nav.group.overview", "Overview"),
      items: [
        { text: t("nav.dashboard"), icon: <DashboardRounded />, path: "/" },
        { text: t("nav.reports", "Reports"), icon: <AssessmentRounded />, path: "/reports" },
        { text: "Action Needed", icon: <NotificationsActiveRounded />, path: "/onboarding" },
      ],
    },
    {
      heading: t("nav.group.salesPipeline", "Sales Pipeline"),
      items: [
        { text: t("nav.leads"), icon: <PeopleAltRounded />, path: "/leads" },
        ...(TRIALS_OFFERED ? [{ text: t("nav.trials"), icon: <TimerRounded />, path: "/trials" }] : []),
      ],
    },
    {
      heading: t("nav.group.tenants", "Tenants"),
      items: [{ text: t("nav.hospitals"), icon: <LocalHospitalRounded />, path: "/hospitals" }],
    },
    {
      heading: t("nav.group.communication", "Communication"),
      items: [
        { text: "Announcements", icon: <CampaignRounded />, path: "/announcements" },
        { text: "Messaging", icon: <SmsRounded />, path: "/platform-messaging" },
      ],
    },
    {
      heading: t("nav.group.accessControl", "Access Control"),
      items: [
        { text: t("nav.roles", "Hospital Roles"), icon: <SecurityRounded />, path: "/rbac/roles" },
        { text: t("nav.users", "Hospital Staff"), icon: <PeopleAltRounded />, path: "/rbac/users" },
        { text: t("nav.superAdmins"), icon: <AdminPanelSettingsRounded />, path: "/super-admins" },
      ],
    },
    {
      heading: t("nav.group.configuration", "Configuration"),
      items: [
        { text: "Master Data", icon: <CategoryRounded />, path: "/master-data" },
        { text: t("nav.plans"), icon: <CardMembershipRounded />, path: "/plans" },
        { text: t("nav.subscriptionBilling", "Billing"), icon: <ReceiptLongRounded />, path: "/subscription-billing" },
        { text: "Payment Gateway", icon: <CreditCardRounded />, path: "/payment-gateway" },
        { text: "Hospital servers", icon: <SystemUpdateAltRounded />, path: "/hospital-servers" },
        // Feature Flags page hidden: its only functional keys (MODULE_*) are managed
        // better by the per-hospital Module Access screen (immediate, cache-aware),
        // and its Global scope / arbitrary keys are not consumed by any code. The
        // backend table, API, and Module Access screen are left untouched.
      ],
    },
    {
      heading: t("nav.group.system", "System"),
      items: [{ text: t("nav.auditLogs"), icon: <HistoryRounded />, path: "/audit-logs" }],
    },
  ];

  // A nav item is active for its own route and any nested route beneath it
  // (e.g. /leads/new keeps "Leads" highlighted). "/" only matches exactly.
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
      {/* Not a hospital: without its own glyph the platform console would wear
          the default hospital mark, which belongs to the tenants it administers. */}
      <SidebarProductHeader />
      
      <SidebarSearch />
      {/* ScrollFade owns the scrolling, so the list can admit with a soft edge
          that there is more below it. */}
      <ScrollFade>
        <List sx={{ px: 2, pt: 1.5 }}>
        {navGroups.map((group, gi) => (
          <Box key={group.heading ?? gi} sx={{ mb: 1 }}>
            {group.heading && (
              <Typography
                variant="caption"
                sx={{
                  display: "block",
                  px: 1.5,
                  pt: gi === 0 ? 0.5 : 1.5,
                  pb: 0.5,
                  color: "text.secondary",
                  fontWeight: 700,
                  fontSize: "0.75rem",
                  letterSpacing: 0.8,
                  textTransform: "uppercase",
                }}
              >
                {group.heading}
              </Typography>
            )}
            {group.items.map((item) => {
              const isActive = isNavItemActive(location.pathname, item.path);
              return (
                <ListItem key={item.text} disablePadding sx={{ mb: 0.5 }}>
                  <ListItemButton
                    onClick={() => {
                      navigate(item.path);
                      if (isMobile) setMobileOpen(false);
                    }}
                    sx={{
                      borderRadius: 2,
                      bgcolor: isActive ? alpha(BRAND.action, 0.08) : "transparent",
                      "&:hover": {
                        bgcolor: "action.hover",
                      },
                    }}
                  >
                    <ListItemIcon
                      sx={{
                        minWidth: 40,
                        color: isActive ? BRAND.action : NEUTRAL.muted,
                      }}
                    >
                      {item.icon}
                    </ListItemIcon>
                    <ListItemText
                      primary={item.text}
                      primaryTypographyProps={{
                        fontSize: "0.875rem",
                        fontWeight: isActive ? 600 : 500,
                        color: isActive ? BRAND.action : NEUTRAL.muted,
                      }}
                    />
                  </ListItemButton>
                </ListItem>
              );
            })}
          </Box>
        ))}
      </List>
      </ScrollFade>
      
      <Divider sx={{ borderColor: "divider" }} />

      {/* User card at bottom */}
      {/* No hospital caption beneath this row, unlike the tenant panels: the
          platform console has no second entity to name, and the mark on top
          already says whose console it is. */}
      <SidebarUserCard
        name={`${user?.firstName || ""} ${user?.lastName || ""}`.trim() || "Super Admin"}
        role="Super Admin"
        avatarText={user?.firstName?.charAt(0) || "A"}
        onLogout={logout}
        variant="compact"
        roleCode="SUPER_ADMIN"
        standalone
      />
    </Box>
  );

  return (
    <ThemeProvider theme={adminTheme}>
    <Box sx={{ display: "flex", minHeight: "100vh", bgcolor: "background.default" }}>
      {/* ── Topbar ──────────────────────────────────────── */}
      <AppBar
        position="fixed"
        elevation={0}
        sx={{
          display: { xs: "block", lg: "none" },
          width: { lg: `calc(100% - ${drawerWidth}px)` },
          ml: { lg: `${drawerWidth}px` },
          bgcolor: "background.paper",
          backdropFilter: "blur(12px)",
          borderBottom: "1px solid", borderColor: "divider",
        }}
      >
        <Toolbar sx={{ justifyContent: "space-between" }}>
          <IconButton
            color="inherit"
            edge="start"
            onClick={handleDrawerToggle}
            sx={{ mr: 2, display: { lg: "none" } }}
          >
            <MenuIcon />
          </IconButton>
          
          <Box sx={{ display: { xs: "none", lg: "block" } }} />

          
        </Toolbar>
      </AppBar>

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
              borderRight: "none",
            },
          }}
        >
          {drawerContent}
        </Drawer>
        <Drawer
          variant="permanent"
          sx={{
            display: { xs: "none", lg: "block" },
            "& .MuiDrawer-paper": {
              boxSizing: "border-box",
              width: drawerWidth,
              borderRight: "none",
              borderTopRightRadius: 24,
              borderBottomRightRadius: 24,
              boxShadow: "4px 0 24px rgba(0,0,0,0.03)",
            },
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
        <Toolbar sx={{ display: { xs: "block", lg: "none" } }} /> {/* Spacer for fixed AppBar */}
        <Outlet />
      </Box>
    </Box>
    </ThemeProvider>
  );
}
