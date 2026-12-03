import { useState } from "react";
import { formatDateTime, formatINRAuto, formatLongDate } from "@/utils/format";
import { greetingFor } from "@/utils/greeting";
import { getApiErrorMessage } from "@/utils/apiError";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  Box,
  Container,
  Typography,
  Paper,
  Button,
  } from "@mui/material";
import Grid from "@mui/material/Grid";
import {
  LocalHospitalRounded,
  PeopleAltRounded,
  AccountBalanceRounded,
  BusinessRounded,
  ArrowForwardRounded,
  } from "@mui/icons-material";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  LabelList,
  CartesianGrid,
  Cell,
} from "recharts";
import { Link as RouterLink, useNavigate } from "react-router-dom";
import { BRAND } from "@/styles/accents";
import { axiosInstance } from "@/api/axios";
import { useAuth } from "@/providers/AuthContext";
import ErrorState from "@/components/ErrorState";
import DashboardSkeleton from "@/components/skeletons/DashboardSkeleton";
import ServerAlertsCard from "@/features/superAdmins/ServerAlertsCard";

interface DashboardStats {
  totalHospitals: number;
  activeHospitals: number;
  /** Live tenants with a subscription invoice past its due date. */
  tenantsOverdue?: number;
  /** Of those, the ones whose grace window has already closed. */
  tenantsPastGrace?: number;
  trialHospitals: number;
  expiredHospitals: number;
  totalLeads: number;
  convertedLeads: number;
  activeTrials: number;
  activePlans: number;
  hospitalAdminCount: number;
  totalUsers: number;
  totalDoctors: number;
  totalPatients: number;
  totalBranches: number;
  totalRevenue: number;
  /** MRR × 12. Sent by the API; the fallback covers an older cached payload. */
  arr?: number;
  hospitalsByPlan: Array<{ planName: string; count: number }>;
  onboardingProgress: Array<{ status: string; count: number }>;
  /** Tenants still waiting on each onboarding checkpoint. See the card below. */
  onboardingSteps?: {
    total: number;
    completed: number;
    waitingTenantSetup: number;
    waitingRoles: number;
    waitingPayment: number;
    readyToGoLive: number;
  };
  leadsByStatus: Array<{ status: string; count: number }>;
  hospitalsTrend: Array<{ month: string; count: number }>;
  recentActivities: Array<{
    activityLogId: string;
    moduleName: string | null;
    /** A readable sentence - "Rajesh Sharma created an invoice". */
    description: string;
    /** Which tenant it happened in; null for platform-level actions. */
    hospitalName?: string | null;
    /** Raw action code, so a destructive one can be marked. */
    actionType?: string | null;
    createdAt: string;
  }>;
}

/** "demo_done" -> "Demo done". Raw enum values reach the UI in a few places. */
const titleCase = (s: string) => s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/** Red for anything that removed or blocked something, amber for a refusal. */
const activityColor = (action?: string | null) => {
  const a = (action || "").toUpperCase();
  if (/DELETE|SUSPEND|CANCEL|VOID|REJECT|DEACTIVATE/.test(a)) return "#ef4444";
  if (/FAIL|LOCK/.test(a)) return "#f59e0b";
  return "#3b82f6";
};

const GroupCard = ({ title, icon, color, primary, subs }: any) => (
  <Paper
    elevation={0}
    sx={{
      p: 2,
      borderRadius: 3,
      bgcolor: "background.paper",
      border: "1px solid", borderColor: "divider",
      height: "100%",
      transition: "all 0.2s ease-in-out",
      "&:hover": { boxShadow: "0 6px 24px rgba(0,0,0,0.06)" },
    }}
  >
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1 }}>
      <Box sx={{ width: 28, height: 28, borderRadius: 2, bgcolor: `${color}15`, color, display: "grid", placeItems: "center", "& svg": { fontSize: 16 } }}>
        {icon}
      </Box>
      <Typography variant="caption" fontWeight={700} sx={{ color: "text.secondary", textTransform: "uppercase", letterSpacing: 0.4 }}>{title}</Typography>
    </Box>
    <Typography variant="h5" sx={{ fontWeight: 800, color: "text.primary", lineHeight: 1.05 }}>{primary.value}</Typography>
    <Typography variant="caption" sx={{ color: "text.secondary" }}>{primary.label}</Typography>
    <Box sx={{ borderTop: "1px solid", borderColor: "divider", my: 1 }} />
    <Box sx={{ display: "flex", gap: 1 }}>
      {subs.map((s: any) => (
        <Box key={s.label} sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="subtitle1" fontWeight={800} sx={{ color: s.color || "text.primary", lineHeight: 1.2 }}>{s.value}</Typography>
          <Typography variant="caption" sx={{ color: "text.secondary", fontSize: "0.75rem", display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.label}</Typography>
        </Box>
      ))}
    </Box>
  </Paper>
);

/**
 * The way out of a chart and into the rows behind it.
 *
 * The bars themselves are clickable, but nothing about a bar says so - this
 * gives the card a visible, keyboard-reachable way through, and states where
 * it goes.
 */
const ReportLink = ({ to, label }: { to: string; label: string }) => (
  <Button
    component={RouterLink}
    to={to}
    size="small"
    endIcon={<ArrowForwardRounded sx={{ fontSize: "16px !important" }} />}
    sx={{ textTransform: "none", fontWeight: 600, color: BRAND.action, flexShrink: 0 }}
  >
    {label}
  </Button>
);

const ChartCard = ({ title, subtitle, right, height = 340, children }: any) => (
  <Paper elevation={0} sx={{ p: 3, bgcolor: "background.paper", border: "1px solid", borderColor: "divider", borderRadius: 3, height, display: "flex", flexDirection: "column" }}>
    <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 2, mb: 2 }}>
      <Box>
        <Typography variant="h6" sx={{ color: "text.primary", fontWeight: 700 }}>{title}</Typography>
        {subtitle && <Typography variant="caption" sx={{ color: "text.secondary" }}>{subtitle}</Typography>}
      </Box>
      {right}
    </Box>
    <Box sx={{ flexGrow: 1, minHeight: 0 }}>{children}</Box>
  </Paper>
);

export default function Dashboard() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();

  const {
    data: stats,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery<DashboardStats>({
    queryKey: ["dashboard-stats"],
    queryFn: async () => {
      const response = await axiosInstance.get("/dashboard/stats");
      return response.data.data;
    },
  });

  if (isLoading) {
    return (
      <DashboardSkeleton />
    );
  }

  // Previously a failed fetch left `stats` null and the page rendered nothing
  // (blank screen). Now we surface the real error with a retry.
  if (isError || !stats) {
    return (
      <Container maxWidth="xl" sx={{ py: 4 }}>
        <ErrorState
          title="Couldn't load the dashboard"
          message={getApiErrorMessage(error, "Please check your connection and try again.")}
          onRetry={() => refetch()}
        />
      </Container>
    );
  }

  // One card per theme, with a headline metric and related sub-metrics grouped
  // beneath it (e.g. Total Hospitals + Active / On Trial / Expired together).

  // ── Derived chart data ───────────────────────────────────────────────────
  const INDIGO = "#0C73B5";  // single-hue for the lead funnel (magnitude)
  const TEAL = "#14b8a6";    // single-hue for plan mix (distinct from the funnel)
  const BLUE = "#3b82f6";    // single-hue for tenant growth; matches the TENANTS tile
  const tooltipStyle = { backgroundColor: "#FFFFFF", border: "1px solid rgba(15,23,42,0.1)", borderRadius: 8, color: "#0F172A", boxShadow: "0 4px 6px -1px rgba(0,0,0,0.1)", fontSize: 13 } as const;

  // Every stage a lead can be in, in pipeline order. This listed five of the
  // seven: `trialing` and `lost` were missing, so leads sitting in either were
  // drawn nowhere while the tile above still counted them in Total Leads - the
  // bars did not add up to the total and nothing on screen said why.
  //
  // Lost is not a funnel stage, it is the exit, so it is coloured apart and
  // sits at the bottom rather than pretending to be a step on the way in.
  const FUNNEL = [
    { key: "new", label: "New" },
    { key: "contacted", label: "Contacted" },
    { key: "qualified", label: "Qualified" },
    { key: "demo_done", label: "Demo done" },
    { key: "trialing", label: "On trial" },
    { key: "converted", label: "Converted" },
    { key: "lost", label: "Lost", exit: true },
  ];
  const leadCounts: Record<string, number> = Object.fromEntries(stats.leadsByStatus.map((s) => [s.status, s.count]));
  const funnelData = FUNNEL.map((f) => ({ key: f.key, stage: f.label, count: leadCounts[f.key] || 0, exit: !!f.exit }));
  // A stage the backend knows about and this list does not would vanish again,
  // so anything unrecognised is shown rather than silently dropped.
  const KNOWN = new Set(FUNNEL.map((f) => f.key));
  for (const s of stats.leadsByStatus) {
    if (!KNOWN.has(s.status)) funnelData.push({ key: s.status, stage: titleCase(s.status), count: s.count, exit: true });
  }
  const convRate = stats.totalLeads ? Math.round((stats.convertedLeads / stats.totalLeads) * 100) : 0;


  const planData = [...stats.hospitalsByPlan].sort((a, b) => b.count - a.count);
  const trendData = stats.hospitalsTrend ?? [];
  const activities = stats.recentActivities ?? [];
  // The three onboarding checkpoints, counted as tenants STILL WAITING on each
  // - plus the ones with all three ticked that nobody has switched to
  // completed. This used to plot onboardingStatus, a column that is set by
  // hand and that nothing in the backend ever advances, so a tenant two steps
  // in was drawn identically to one that had not started.
  //
  // In step order, not sorted by size: the order is the process, and
  // reordering it every time a count changes makes the card unreadable.
  const onboardingSteps = stats.onboardingSteps;
  const stepData = onboardingSteps ? [
    { step: "tenant-setup", label: "Tenant setup", count: onboardingSteps.waitingTenantSetup },
    { step: "roles", label: "Roles seeded", count: onboardingSteps.waitingRoles },
    { step: "payment", label: "Payment verified", count: onboardingSteps.waitingPayment },
    { step: "ready", label: "Ready to go live", count: onboardingSteps.readyToGoLive },
  ] : [];

  // Shared chart card (title + optional right-slot headline + plot area).

  return (
    <Container maxWidth="xl" sx={{ py: 4 }}>
      
      {/* Welcome Banner - Minimalist */}
      <Box sx={{ mb: 4, display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
        <Box>
          <Typography variant="h4" fontWeight="800" sx={{ color: "text.primary", mb: 1, letterSpacing: "-0.5px" }}>
            {greetingFor(user?.firstName || "Admin")}
          </Typography>
          <Typography variant="subtitle1" sx={{ color: "text.secondary", fontWeight: 500 }}>
            {formatLongDate(new Date())}
          </Typography>
        </Box>
      </Box>

      {/* Hospitals on their own server: anything that needs a person. */}
      <ServerAlertsCard compact />

      {/* Grouped KPIs - related metrics live together */}
      <Grid container spacing={3} sx={{ mb: 5 }}>
        <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
          <GroupCard
            title="Tenants" color="#3B82F6" icon={<LocalHospitalRounded />}
            primary={{ label: "Total Hospitals", value: stats.totalHospitals }}
            subs={[
              // "Active" is the status COLUMN, flipped lazily at the tenant's
              // next login, so a tenant days from lockout still counts here.
              // Payment overdue sits beside it rather than being left to Action
              // Needed, which was reporting the opposite one click away.
              { label: "Active", value: stats.activeHospitals, color: "#10B981" },
              { label: "Payment overdue", value: stats.tenantsOverdue ?? 0, color: (stats.tenantsOverdue ?? 0) > 0 ? "#EF4444" : "#94A3B8" },
              { label: "On Trial", value: stats.trialHospitals, color: "#F59E0B" },
            ]}
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
          <GroupCard
            title="Sales Pipeline" color="#8B5CF6" icon={<PeopleAltRounded />}
            primary={{ label: "Total Leads", value: stats.totalLeads }}
            subs={[
              { label: "Converted", value: stats.convertedLeads, color: "#10B981" },
              { label: "Active Trials", value: stats.activeTrials, color: "#F59E0B" },
              { label: "Conversion", value: `${stats.totalLeads ? Math.round((stats.convertedLeads / stats.totalLeads) * 100) : 0}%` },
            ]}
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
          <GroupCard
            title="Scale" color="#10B981" icon={<BusinessRounded />}
            primary={{ label: "Patients", value: stats.totalPatients }}
            subs={[
              { label: "Doctors", value: stats.totalDoctors },
              { label: "Branches", value: stats.totalBranches },
              { label: "Users", value: stats.totalUsers },
            ]}
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
          <GroupCard
            title="Revenue & Plans" color="#F59E0B" icon={<AccountBalanceRounded />}
            // "MRR" on its own kept raising the question of whether yearly
            // customers were in it. They are - an annual plan is counted as a
            // twelfth per month - so the label says so, and ARR sits beside it
            // for anyone who wants the year.
            primary={{ label: "MRR · yearly plans ÷ 12", value: formatINRAuto(stats.totalRevenue) }}
            subs={[
              { label: "ARR", value: formatINRAuto(stats.arr ?? stats.totalRevenue * 12) },
              { label: "Active Plans", value: stats.activePlans },
              { label: "Admins", value: stats.hospitalAdminCount },
            ]}
          />
        </Grid>
      </Grid>

      {/* ── Charts ────────────────────────────────────────────────────────── */}
      <Grid container spacing={3} sx={{ mb: 4 }}>
        {/* Lead conversion funnel - ordered pipeline stages, single hue, direct labels */}
        <Grid size={{ xs: 12, lg: 8 }}>
          <ChartCard
            title="Lead Conversion Funnel"
            subtitle={`${stats.convertedLeads} of ${stats.totalLeads} leads converted · all ${stats.totalLeads} shown below`}
            // Seven stages now, so it needs the room the five-row version did not.
            height={340}
            right={
              <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
                <ReportLink to="/reports?view=leads" label="View register" />
                <Box sx={{ textAlign: "right" }}>
                  <Typography variant="h5" sx={{ fontWeight: 800, color: INDIGO, lineHeight: 1 }}>{convRate}%</Typography>
                  <Typography variant="caption" sx={{ color: "text.secondary" }}>conversion</Typography>
                </Box>
              </Box>
            }
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={funnelData} layout="vertical" margin={{ top: 4, right: 44, left: 8, bottom: 4 }}>
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="stage" width={92} tick={{ fill: "#475569", fontSize: 13 }} axisLine={false} tickLine={false} />
                <Tooltip cursor={{ fill: "rgba(12, 115, 181, 0.06)" }} contentStyle={tooltipStyle} formatter={(v) => [v, "Leads"]} />
                {/* minPointSize gives a zero-count stage a 2px stub, so the label
                    anchors and the row reads as "nobody here" rather than as a
                    missing row. Without it four empty stages render as bare
                    labels and the funnel looks broken rather than early. */}
                <Bar
                  dataKey="count" fill={INDIGO} radius={[0, 4, 4, 0]} barSize={22} minPointSize={2}
                  cursor="pointer"
                  onClick={(d) => {
                    const key = (d as unknown as { key?: string })?.key;
                    if (key) navigate(`/reports?view=leads&status=${encodeURIComponent(key)}`);
                  }}
                >
                  {/* Lost is an exit, not a step, so it is greyed rather than
                      drawn in the funnel's hue - it must be visible (those
                      leads exist) without reading as progress. */}
                  {funnelData.map((d) => <Cell key={d.key} fill={d.exit ? "#94a3b8" : INDIGO} />)}
                  <LabelList dataKey="count" position="right" style={{ fill: "#475569", fontSize: 12, fontWeight: 700 }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </Grid>

        {/* Hospitals by plan - magnitude by category, single hue, sorted desc */}
        <Grid size={{ xs: 12, lg: 4 }}>
          <ChartCard
            title="Hospitals by Plan"
            subtitle="Active subscriptions by plan"
            height={280}
            right={<ReportLink to="/reports?view=hospitals" label="View register" />}
          >
            {planData.length === 0 ? (
              <Box sx={{ display: "grid", placeItems: "center", height: "100%" }}>
                <Typography variant="body2" sx={{ color: "text.secondary" }}>No active plans yet.</Typography>
              </Box>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={planData} layout="vertical" margin={{ top: 4, right: 44, left: 8, bottom: 4 }}>
                  <XAxis type="number" hide />
                  <YAxis type="category" dataKey="planName" width={150} tick={{ fill: "#475569", fontSize: 13 }} axisLine={false} tickLine={false} />
                  <Tooltip cursor={{ fill: "rgba(20,184,166,0.06)" }} contentStyle={tooltipStyle} formatter={(v) => [v, "Hospitals"]} />
                  <Bar
                    dataKey="count" fill={TEAL} radius={[0, 4, 4, 0]} barSize={22}
                    cursor="pointer"
                    onClick={(d) => {
                      const plan = (d as unknown as { planName?: string })?.planName;
                      if (plan) navigate(`/reports?view=hospitals&plan=${encodeURIComponent(plan)}`);
                    }}
                  >
                    <LabelList dataKey="count" position="right" style={{ fill: "#475569", fontSize: 12, fontWeight: 700 }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </ChartCard>
        </Grid>
      </Grid>

      {/* ── Growth + activity ─────────────────────────────────────────────── */}
      {/* Both of these were already being fetched, typed, and then dropped:
          the API returns hospitalsTrend and recentActivities on every call and
          nothing rendered them. */}
      <Grid container spacing={3} sx={{ mb: 4 }}>
        {/* New tenants per month - a count per discrete period, so bars rather
            than a line: nothing continuous joins one month to the next. */}
        <Grid size={{ xs: 12, lg: 8 }}>
          <ChartCard title="Tenant Growth" subtitle="New hospitals onboarded per month" height={280}>
            {trendData.length === 0 ? (
              <Box sx={{ display: "grid", placeItems: "center", height: "100%", color: "text.secondary" }}>
                <Typography variant="body2">No hospitals onboarded yet.</Typography>
              </Box>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trendData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(15,23,42,0.06)" vertical={false} />
                  <XAxis dataKey="month" tick={{ fill: "#475569", fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fill: "#475569", fontSize: 12 }} axisLine={false} tickLine={false} />
                  <Tooltip cursor={{ fill: "rgba(59,130,246,0.06)" }} contentStyle={tooltipStyle} formatter={(v) => [v, "New hospitals"]} />
                  <Bar dataKey="count" fill={BLUE} radius={[4, 4, 0, 0]} maxBarSize={38} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </ChartCard>
        </Grid>

        {/* Onboarding progress - where tenants are stuck before going live.
            A bar answers "how many"; the register behind it answers which
            tenants, so the bars lead there. */}
        <Grid size={{ xs: 12, lg: 4 }}>
          <ChartCard
            title="Onboarding Progress"
            subtitle={onboardingSteps
              ? `${stepData.reduce((s, o) => s + o.count, 0) === 0 ? "Nothing outstanding" : "Tenants still waiting"} · ${onboardingSteps.completed} of ${onboardingSteps.total} live`
              : "Tenants still waiting on each step"}
            height={280}
            right={<ReportLink to="/reports?view=onboarding" label="View register" />}
          >
            {!onboardingSteps || onboardingSteps.total === 0 ? (
              <Box sx={{ display: "grid", placeItems: "center", height: "100%", color: "text.secondary" }}>
                <Typography variant="body2">Nothing in onboarding.</Typography>
              </Box>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stepData} layout="vertical" margin={{ top: 4, right: 44, left: 8, bottom: 4 }}>
                  <XAxis type="number" hide />
                  <YAxis type="category" dataKey="label" width={134} tick={{ fill: "#475569", fontSize: 12 }} axisLine={false} tickLine={false} />
                  <Tooltip cursor={{ fill: "rgba(20,184,166,0.06)" }} contentStyle={tooltipStyle} formatter={(v) => [v, "Tenants"]} />
                  <Bar
                    dataKey="count" fill={TEAL} radius={[0, 4, 4, 0]} barSize={20} minPointSize={2}
                    cursor="pointer"
                    onClick={(d) => {
                      const step = (d as unknown as { step?: string })?.step;
                      if (step) navigate(`/reports?view=onboarding&step=${encodeURIComponent(step)}`);
                    }}
                  >
                    {/* "Ready to go live" is not a blockage, it is a job waiting
                        for someone - green, so it reads as the one to action
                        rather than another queue. */}
                    {stepData.map((d) => <Cell key={d.step} fill={d.step === "ready" ? "#10b981" : TEAL} />)}
                    <LabelList dataKey="count" position="right" style={{ fill: "#475569", fontSize: 12, fontWeight: 700 }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </ChartCard>
        </Grid>
      </Grid>

      {/* Recent activity - the last ten audited actions across the platform. */}
      <Paper elevation={0} sx={{ p: 3, mb: 4, bgcolor: "background.paper", border: "1px solid", borderColor: "divider", borderRadius: 3 }}>
        <Box sx={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", mb: 2 }}>
          <Box>
            <Typography variant="h6" sx={{ fontWeight: 700, color: "text.primary" }}>Recent Activity</Typography>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>Latest audited actions across all tenants</Typography>
          </Box>
          <Typography variant="caption" sx={{ color: "text.secondary" }}>Last {activities.length}</Typography>
        </Box>
        {activities.length === 0 ? (
          <Typography variant="body2" sx={{ color: "text.secondary", py: 2 }}>No activity recorded yet.</Typography>
        ) : (
          <Box sx={{ display: "flex", flexDirection: "column" }}>
            {activities.map((a, i) => (
              <Box
                key={a.activityLogId}
                sx={{
                  display: "flex", alignItems: "center", gap: 1.5, py: 1.25,
                  borderTop: i === 0 ? "none" : "1px solid", borderColor: "divider",
                }}
              >
                {/* Destructive actions get a red dot. Ten identical blue dots
                    is decoration; the point of a feed is that something
                    unusual catches the eye. */}
                <Box sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: activityColor(a.actionType), flexShrink: 0 }} />
                <Typography variant="body2" sx={{ flex: 1, minWidth: 0, color: "text.primary" }} noWrap>
                  {a.description}
                </Typography>
                {/* Which tenant, because "created an invoice" across a whole
                    platform means nothing without knowing whose. */}
                {/* These two may shrink; only the dot and the timestamp are
                    rigid. With all three pinned at flexShrink: 0 the row had a
                    minimum width wider than a phone, so it dragged the whole
                    page sideways - and the timestamp growing by a single pixel
                    was enough to tip it. Truncating the tenant or the module is
                    the right thing to give up: the description is the message,
                    and the time is the anchor everything aligns to. */}
                {a.hospitalName && (
                  <Typography variant="caption" sx={{ color: "text.primary", fontWeight: 600, flexShrink: 1, minWidth: 0, maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {a.hospitalName}
                  </Typography>
                )}
                {a.moduleName && (
                  <Typography variant="caption" sx={{ color: "text.secondary", flexShrink: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.moduleName}</Typography>
                )}
                <Typography variant="caption" sx={{ color: "text.secondary", flexShrink: 0, width: 132, textAlign: "right" }}>
                  {formatDateTime(a.createdAt)}
                </Typography>
              </Box>
            ))}
          </Box>
        )}
      </Paper>

    </Container>
  );
}
