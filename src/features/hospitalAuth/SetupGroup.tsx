import { Suspense } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Box, Paper, Tab, Tabs } from "@mui/material";
import PageSkeleton from "@/components/PageSkeleton";
import ModuleGate from "@/components/ModuleGate";
import { BRAND } from "@/styles/accents";
import { useHospitalAuth } from "@/providers/HospitalAuthContext";
import { visibleTabs, type SetupGroupDef } from "./setupGroups";

const ACCENT = BRAND.action;

/**
 * One setup group on one page: a tab strip over the page of the current
 * address. Only the tabs this login's menu would offer are shown; someone who
 * lands on an address directly sees that page as before.
 */
export default function SetupGroup({ group }: { group: SetupGroupDef }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user } = useHospitalAuth();
  const current = group.tabs.find((t) => t.path === pathname) ?? group.tabs[0];
  const shown = visibleTabs(group, user);
  const tabs = shown.some((t) => t.path === current.path) ? shown : [current];
  const { Page, props, module, feature } = current;
  const page = <Page {...props} />;

  return (
    <Box>
      {tabs.length > 1 && (
        <Paper elevation={0} sx={{ borderRadius: 3, border: "1px solid", borderColor: "divider", mb: 3 }}>
          <Tabs value={current.path} onChange={(_, path: string) => navigate(path)} variant="scrollable" scrollButtons="auto"
            sx={{ px: 1, "& .MuiTab-root": { textTransform: "none", fontWeight: 600, minHeight: 56 }, "& .Mui-selected": { color: `${ACCENT} !important` }, "& .MuiTabs-indicator": { bgcolor: ACCENT } }}>
            {tabs.map((t) => <Tab key={t.path} value={t.path} icon={t.icon} iconPosition="start" label={t.label} />)}
          </Tabs>
        </Paper>
      )}
      <Suspense key={current.path} fallback={<PageSkeleton />}>
        {module ? <ModuleGate module={module} feature={feature}>{page}</ModuleGate> : page}
      </Suspense>
    </Box>
  );
}
