import { useSearchParams } from "react-router-dom";
import { Box, Tabs, Tab } from "@mui/material";
import PageContainer from "@/components/layout/PageContainer";
import PageHeader from "@/components/layout/PageHeader";
import OverviewTab from "./OverviewTab";
import ReleasesTab from "./ReleasesTab";
import AddServerTab from "./AddServerTab";
import DownloadsTab from "./DownloadsTab";

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "releases", label: "Releases" },
  { key: "downloads", label: "Downloads" },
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
    <PageContainer>
      <PageHeader
        title="Hospital servers"
        subtitle="Hospitals that run Dolphin on their own server: how each one is doing, what needs attention, updates, and connecting a new one."
      />
      {/* Same tabs as the other super admin pages (Hospitals, Subscription billing). */}
      <Box sx={{ mb: 3 }}>
        <Tabs
          value={tab}
          onChange={(_e, v: TabKey) => setParams(v === "overview" ? {} : { tab: v }, { replace: true })}
          sx={{
            "& .MuiTab-root": { textTransform: "none", fontWeight: 600, color: "text.secondary" },
            "& .Mui-selected": { color: "primary.main" },
          }}
        >
          {TABS.map((t) => <Tab key={t.key} value={t.key} label={t.label} />)}
        </Tabs>
      </Box>
      {tab === "overview" && <OverviewTab />}
      {tab === "releases" && <ReleasesTab />}
      {tab === "downloads" && <DownloadsTab />}
      {tab === "add" && <AddServerTab />}
    </PageContainer>
  );
}
