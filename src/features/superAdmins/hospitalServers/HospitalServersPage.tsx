import { useSearchParams } from "react-router-dom";
import { Box, Typography, Tabs, Tab } from "@mui/material";
import OverviewTab from "./OverviewTab";
import ReleasesTab from "./ReleasesTab";
import AddServerTab from "./AddServerTab";

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "releases", label: "Releases" },
  { key: "add", label: "Add a server" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

/**
 * Everything about hospitals that run Dolphin on their own server, in one
 * place (hospital server mode): their health and problems, updates, and
 * connecting a new one. Moving a hospital to or from its own server stays on
 * that hospital's page - it is a big, per-hospital decision.
 */
export default function HospitalServersPage() {
  const [params, setParams] = useSearchParams();
  const raw = params.get("tab");
  const tab: TabKey = TABS.some((t) => t.key === raw) ? (raw as TabKey) : "overview";

  return (
    <Box sx={{ display: "grid", gap: 2 }}>
      <Box>
        <Typography variant="h5" sx={{ fontWeight: 700 }}>Hospital servers</Typography>
        <Typography variant="body2" sx={{ color: "text.secondary", mt: 0.5, maxWidth: 780 }}>
          Hospitals that run Dolphin on their own server: how each one is doing, what needs attention, updates, and
          connecting a new one.
        </Typography>
      </Box>
      <Tabs
        value={tab}
        onChange={(_e, v: TabKey) => setParams(v === "overview" ? {} : { tab: v }, { replace: true })}
        sx={{ borderBottom: 1, borderColor: "divider" }}
      >
        {TABS.map((t) => (
          <Tab key={t.key} value={t.key} label={t.label} sx={{ textTransform: "none", fontWeight: 600 }} />
        ))}
      </Tabs>
      {tab === "overview" && <OverviewTab />}
      {tab === "releases" && <ReleasesTab />}
      {tab === "add" && <AddServerTab />}
    </Box>
  );
}
