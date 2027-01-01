import { useNow } from "@/hooks/useNow";
import SmsRounded from "@mui/icons-material/SmsRounded";
import { TRIALS_OFFERED } from "@/constants/commercial";
import { SEMANTIC, NEUTRAL, BRAND } from "@/styles/accents";
import SimpleTable from "@/features/reports/kit/SimpleTable";
import KpiCard from "@/features/reports/kit/KpiCard";
import { useReportParam, useReportFlag } from "@/features/reports/kit/useReportParam";
import ReportStatusChips from "@/features/reports/kit/ReportStatusChips";
import { apiGet, apiGetList } from "@/api/client";
import type {
  AdminDashboardStats, DashboardPlanRow, DashboardStatusRow, DashboardOnboardingRow,
  HospitalRegisterRow, LeadRegisterRow, TrialRegisterRow, PlanRegisterRow, PlanWithMrr,
  OnboardingRegisterRow, OnboardingGateKey,
  TenantSubscriptionsResponse, TenantSubscriptionRow, TenantSubscriptionState,
  AiUsageReportData,
} from "./adminReports.types";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, Link as RouterLink } from "react-router-dom";
import {
  Box, Paper, Typography, Button, Grid, Chip, Tooltip,
  Table, TableHead, TableBody, TableRow, TableCell, TableContainer,
} from "@mui/material";
import {
  FileDownloadRounded, PictureAsPdfRounded, LocalHospitalRounded, PeopleAltRounded, StoreMallDirectoryRounded,
  PersonSearchRounded, GroupsRounded, MedicalInformationRounded, ShowChartRounded,
  TimerRounded, CardMembershipRounded, RocketLaunchRounded, AccountBalanceWalletRounded,
  CheckCircleRounded, HighlightOffRounded, WarningAmberRounded, InfoOutlined, ArrowForwardRounded,
  AutoAwesomeRounded,
} from "@mui/icons-material";
import { exportTableToExcel } from "@/utils/exportExcel";

/**
 * Pull the PDF writer in only when someone asks for a PDF.
 *
 * Imported statically it is reachable from the eager graph, and Vite adds a
 * modulepreload for its ~116 kB jspdf chunk - downloaded by every visitor,
 * including the many who never export anything.
 */
const loadPdfExport = async (...args: Parameters<typeof import("@/utils/exportPdf")["exportTableToPdf"]>) => {
  const { exportTableToPdf } = await import("@/utils/exportPdf");
  return exportTableToPdf(...args);
};
import ReportSkeleton from "@/components/skeletons/ReportSkeleton";
import ErrorState from "@/components/ErrorState";
import { apiErrorText } from "@/utils/apiError";
import { formatINRAuto, formatDate } from "@/utils/format";
import { ReportNavLayout, type ReportGroup, TrendChart, hasPlottableData } from "@/features/reports/kit";

const ACCENT = BRAND.action; // the logo blue, #0C73B5

/** "YYYY-MM" for a date, matching the ledger's billingPeriod. */
const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

const inr = formatINRAuto;
const cap = (s: unknown) => {
  const str = String(s ?? "").replace(/_/g, " ");
  return str ? str.charAt(0).toUpperCase() + str.slice(1) : "-";
};

// Page every list endpoint (hard cap 1000/page server-side) so exported
// registers are complete rather than silently truncated to the first page.
async function fetchAllRows<T>(endpoint: string, params: Record<string, unknown> = {}): Promise<T[]> {
  const all: T[] = [];
  const limit = 1000;
  for (let page = 1; page <= 50; page++) {
    const { rows, meta } = await apiGetList<T>(endpoint, { params: { ...params, page, limit } });
    all.push(...rows);
    const total = meta?.total ?? all.length;
    if (rows.length === 0 || all.length >= total) break;
  }
  return all;
}

// ── Shared presentational helpers (mirrors reception/Reports.tsx) ────────────

// Boolean checkmark cell for onboarding checkpoints.
const YesNo = ({ v }: { v: boolean }) =>
  v ? <CheckCircleRounded sx={{ fontSize: 18, color: SEMANTIC.success }} /> : <HighlightOffRounded sx={{ fontSize: 18, color: "text.disabled" }} />;

// ── Overview (from /dashboard/stats) ─────────────────────────────────────────

function OverviewReport() {
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["admin-report-overview"],
    queryFn: () => apiGet<AdminDashboardStats>("/dashboard/stats"),
  });

  if (isLoading) return <ReportSkeleton />;
  if (isError || !data) return <ErrorState message={apiErrorText(error)} onRetry={() => refetch()} />;

  const byPlan: DashboardPlanRow[] = data.hospitalsByPlan || [];
  const byStatus: DashboardStatusRow[] = data.leadsByStatus || [];
  const onboarding: DashboardOnboardingRow[] = data.onboardingProgress || [];

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
      {/* KPIs. A tile links to the register listing what it counted; the four
          without one (patients, doctors, branches, plans-as-a-count) have no
          platform-level register to open, so they stay plain rather than
          promising a page that doesn't exist. */}
      <Grid container spacing={2}>
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<LocalHospitalRounded />} label="Hospitals" info="Hospitals on the platform (deleted ones left out). Below: how many are active." value={data.totalHospitals ?? 0} sub={`${data.activeHospitals ?? 0} active`} href="/reports?view=hospitals" /></Grid>
        {TRIALS_OFFERED && (<Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<TimerRounded />} label="Active Trials" info="Free trials running right now." value={data.activeTrials ?? 0} sub={`${data.expiredHospitals ?? 0} expired`} accent={SEMANTIC.warning} href="/reports?view=trials&status=active" /></Grid>)}
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<PersonSearchRounded />} label="Leads" info="All sales leads ever recorded. Below: how many became paying hospitals." value={data.totalLeads ?? 0} sub={`${data.convertedLeads ?? 0} converted`} accent="#8b5cf6" href="/reports?view=leads" /></Grid>
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<AccountBalanceWalletRounded />} label="Est. MRR" info="Monthly recurring revenue: each hospital's plan price per month added up (annual plans divided by 12). Same figure as Subscription billing." value={inr(data.totalRevenue)} sub="monthly recurring" accent={SEMANTIC.success} href="/reports?view=subscriptions" /></Grid>
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<CardMembershipRounded />} label="Plans" info="Subscription plans set up on the platform." value={data.activePlans ?? 0} accent="#0891b2" href="/reports?view=subscriptions" /></Grid>
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<GroupsRounded />} label="Patients" info="Patient records across all live hospitals." value={data.totalPatients ?? 0} accent="#ec4899" /></Grid>
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<MedicalInformationRounded />} label="Doctors" info="Doctor records across all live hospitals." value={data.totalDoctors ?? 0} accent={BRAND.action} /></Grid>
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<StoreMallDirectoryRounded />} label="Branches" info="Branches across all live hospitals, closed ones included." value={data.totalBranches ?? 0} accent={NEUTRAL.muted} href="/reports?view=hospitals" /></Grid>
      </Grid>

      {/* Downloadable summary tables */}
      <Grid container spacing={2.5}>
        {/* Each row leads to the register that lists what it counted, filtered
            to that row - a count on its own leaves the reader to go and work
            out which records it meant. */}
        <Grid size={{ xs: 12, md: 4 }}>
          <SimpleTable
            title="Branches by plan" head={["Plan", "Branches"]}
            rows={byPlan.map((p) => [p.planName ?? "-", Number(p.count)])}
            rowHref={(_r, i) => `/reports?view=hospitals&plan=${encodeURIComponent(byPlan[i].planName ?? "")}`}
          />
        </Grid>
        <Grid size={{ xs: 12, md: 4 }}>
          <SimpleTable
            title="Leads by stage" head={["Stage", "Leads"]}
            rows={byStatus.map((s) => [cap(s.status), Number(s.count)])}
            rowHref={(_r, i) => `/reports?view=leads&status=${encodeURIComponent(byStatus[i].status ?? "")}`}
          />
        </Grid>
        <Grid size={{ xs: 12, md: 4 }}>
          <SimpleTable
            title="Onboarding by status" head={["Status", "Hospitals"]}
            rows={onboarding.map((o) => [cap(o.status), Number(o.count)])}
            rowHref={(_r, i) => `/reports?view=onboarding&status=${encodeURIComponent(onboarding[i].status ?? "")}`}
          />
        </Grid>
      </Grid>
    </Box>
  );
}

// ── Hospitals register (from /hospitals) ─────────────────────────────────────

function HospitalsReport() {
  const [statusFilter] = useReportParam("status", "all");
  const [planFilter, setPlanFilter] = useReportParam("plan", "all");
  const { data = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ["admin-report-hospitals"],
    queryFn: () => fetchAllRows<HospitalRegisterRow>("/hospitals"),
  });

  if (isLoading) return <ReportSkeleton />;
  if (isError) return <ErrorState message={apiErrorText(error)} onRetry={() => refetch()} />;

  const planNames = (h: HospitalRegisterRow) => {
    const names = [...new Set((h.branches || []).map((b) => b.subscriptionPlan?.planName).filter(Boolean))];
    return names.length ? names.join(", ") : "-";
  };
  const active = data.filter((h) => h.status === "active").length;
  const suspended = data.filter((h) => h.status === "suspended").length;

  // Filtered by status and by plan, both from the URL, so the overview's
  // "Branches by plan" row can land on exactly the tenants it counted.
  const filtered = data.filter((h) => {
    if (statusFilter !== "all" && h.status !== statusFilter) return false;
    if (planFilter !== "all" && !(h.branches || []).some((b) => b.subscriptionPlan?.planName === planFilter)) return false;
    return true;
  });
  const branchesInView = filtered.reduce((s: number, h) => s + Number(h._count?.branches ?? 0), 0);
  const rows = filtered.map((h) => [
    `${h.hospitalName || "-"}`,
    h.hospitalCode || "-",
    cap(h.status),
    planNames(h),
    Number(h._count?.branches ?? 0),
    formatDate(h.createdAt),
  ]);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
      <Grid container spacing={2}>
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<LocalHospitalRounded />} label="Total" info="Hospitals in this list." value={data.length} /></Grid>
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<CheckCircleRounded />} label="Active" info="Hospitals whose status is active." value={active} accent={SEMANTIC.success} /></Grid>
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<HighlightOffRounded />} label="Suspended" info="Hospitals that are suspended (for example for unpaid bills) and cannot be used." value={suspended} accent={SEMANTIC.danger} /></Grid>
        {/* Branches in the CURRENT VIEW, not platform-wide. It used to sum
            every hospital regardless of the filters, so it repeated the number
            already on the Overview and sat unchanged while you filtered to
            "Suspended" or to one plan - the one tile on the row that ignored
            what you had asked for. */}
        <Grid size={{ xs: 6, md: 3 }}>
          <KpiCard
            icon={<StoreMallDirectoryRounded />}
            label="Branches in view" info="Branches of the hospitals currently shown, so it follows your filters."
            value={branchesInView}
            sub={filtered.length === data.length ? "across all tenants" : `across ${filtered.length} of ${data.length} tenants`}
            accent={NEUTRAL.muted}
          />
        </Grid>
      </Grid>
      <ReportStatusChips
        options={[
          { key: "all", label: "All", count: data.length },
          { key: "active", label: "Active", count: active },
          { key: "suspended", label: "Suspended", count: suspended },
        ]}
      />
      {planFilter !== "all" && (
        <Box>
          <Chip size="small" label={`Plan: ${planFilter}`} onDelete={() => setPlanFilter("all")} sx={{ fontWeight: 600 }} />
        </Box>
      )}
      <SimpleTable title="Hospitals register" head={["Hospital", "Code", "Status", "Plan(s)", "Branches", "Registered"]} rows={rows} />
    </Box>
  );
}

// ── Sales pipeline / Leads (from /leads) ─────────────────────────────────────

function LeadsReport() {
  const [stageFilter] = useReportParam("status", "all");
  const { data = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ["admin-report-leads"],
    queryFn: () => fetchAllRows<LeadRegisterRow>("/leads"),
  });

  if (isLoading) return <ReportSkeleton />;
  if (isError) return <ErrorState message={apiErrorText(error)} onRetry={() => refetch()} />;

  // Stage counts (drive the KPI tiles and the filter chips).
  const counts: Record<string, number> = {};
  data.forEach((l) => { counts[l.leadStatus] = (counts[l.leadStatus] || 0) + 1; });

  const filtered = stageFilter === "all" ? data : data.filter((l) => l.leadStatus === stageFilter);
  const rows = filtered.map((l) => [
    l.hospitalName || "-",
    l.contactPersonName || "-",
    l.email || "-",
    l.phone || "-",
    cap(l.leadStatus),
    l.assignedUser ? `${l.assignedUser.firstName || ""} ${l.assignedUser.lastName || ""}`.trim() || "-" : "-",
    formatDate(l.createdAt),
  ]);

  // Every stage present in the data, so a stage the overview links to always
  // has a chip - rather than a hardcoded list that silently drops new ones.
  const stages = [...new Set(data.map((l) => l.leadStatus))].sort();

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
      <Grid container spacing={2}>
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<PeopleAltRounded />} label="Total leads" info="All sales leads in this list." value={data.length} accent="#8b5cf6" /></Grid>
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<CheckCircleRounded />} label="Converted" info="Leads that became paying hospitals." value={counts["converted"] || 0} accent={SEMANTIC.success} /></Grid>
        {TRIALS_OFFERED && (<Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<RocketLaunchRounded />} label="Trialing" info="Leads currently on a free trial." value={counts["trialing"] || 0} accent={SEMANTIC.warning} /></Grid>)}
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<HighlightOffRounded />} label="Lost" info="Leads marked as lost." value={counts["lost"] || 0} accent={SEMANTIC.danger} /></Grid>
      </Grid>
      <ReportStatusChips
        options={[
          { key: "all", label: "All", count: data.length },
          ...stages.map((s) => ({ key: s, label: cap(s), count: counts[s] })),
        ]}
        accent="#8b5cf6"
      />
      <SimpleTable title="Leads register" head={["Hospital", "Contact", "Email", "Phone", "Stage", "Assigned to", "Created"]} rows={rows} accent="#8b5cf6" />
    </Box>
  );
}

// ── Trials (from /trials) ────────────────────────────────────────────────────

function TrialsReport() {
  const [statusFilter] = useReportParam("status", "all");
  // Days left, from a clock that ticks rather than one read mid-render.
  const now = useNow(60_000);
  const { data = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ["admin-report-trials"],
    queryFn: () => fetchAllRows<TrialRegisterRow>("/trials"),
  });

  if (isLoading) return <ReportSkeleton />;
  if (isError) return <ErrorState message={apiErrorText(error)} onRetry={() => refetch()} />;

  const byState = (s: string) => data.filter((t) => t.trialStatus === s).length;
  const filtered = statusFilter === "all" ? data : data.filter((t) => t.trialStatus === statusFilter);

  // Days left is the reason to look at an active trial at all - it says which
  // ones are about to lapse. The register showed only the end date, leaving
  // that arithmetic to the reader.
  const daysLeft = (t: TrialRegisterRow) => {
    if (!t.trialEndDate) return null;
    const ms = new Date(t.trialEndDate).getTime() - now;
    return Math.ceil(ms / 86_400_000);
  };
  const remaining = (t: TrialRegisterRow) => {
    const d = daysLeft(t);
    if (d == null) return "-";
    if (t.trialStatus !== "active") return "-";
    return d < 0 ? `${Math.abs(d)}d overdue` : d === 0 ? "today" : `${d}d`;
  };

  const rows = filtered.map((t) => [
    t.lead?.hospitalName || "-",
    formatDate(t.trialStartDate),
    formatDate(t.trialEndDate),
    remaining(t),
    cap(t.trialStatus),
    t.autoExpire ? "Yes" : "No",
  ]);

  const states = [...new Set(data.map((t) => t.trialStatus))].filter(Boolean).sort() as string[];
  const expiringSoon = data.filter((t) => {
    const d = daysLeft(t);
    return t.trialStatus === "active" && d != null && d >= 0 && d <= 7;
  }).length;

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
      <Grid container spacing={2}>
        {TRIALS_OFFERED && (<Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<TimerRounded />} label="Total trials" info="All free trials ever started." value={data.length} accent={SEMANTIC.warning} /></Grid>)}
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<RocketLaunchRounded />} label="Active" info="Trials running right now." value={byState("active")} accent={BRAND.action} /></Grid>
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<WarningAmberRounded />} label="Expiring in 7 days" info="Active trials that end within the next 7 days. Follow up before they lapse." value={expiringSoon} accent={expiringSoon ? SEMANTIC.danger : NEUTRAL.muted} /></Grid>
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<CheckCircleRounded />} label="Converted" info="Trials that turned into a paying hospital." value={byState("converted")} accent={SEMANTIC.success} /></Grid>
      </Grid>
      <ReportStatusChips
        options={[
          { key: "all", label: "All", count: data.length },
          ...states.map((s) => ({ key: s, label: cap(s), count: byState(s) })),
        ]}
      />
      <SimpleTable title="Trials register" head={["Hospital", "Start", "End", "Remaining", "Status", "Auto-expire"]} rows={rows} />
    </Box>
  );
}

// ── Subscriptions / Revenue by plan (from /plans) ────────────────────────────

function SubscriptionsReport() {
  const { data = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ["admin-report-plans"],
    queryFn: () => fetchAllRows<PlanRegisterRow>("/plans"),
  });
  // The billed tenants, for MRR: the same per-hospital figure (annual plans
  // spread over 12 months) the Overview and Subscription billing show.
  const tenantsQ = useQuery({
    queryKey: ["admin-report-tenant-subscriptions"],
    queryFn: () => apiGet<TenantSubscriptionsResponse>("/subscription-billing/tenants"),
  });

  if (isLoading || tenantsQ.isLoading) return <ReportSkeleton />;
  if (isError || tenantsQ.isError) return <ErrorState message={apiErrorText(error ?? tenantsQ.error)} onRetry={() => { refetch(); tenantsQ.refetch(); }} />;

  // MRR per plan = what each hospital on it pays per month, added up. It used to
  // be monthlyPrice × branches, which ignored annual billing and billed every
  // branch, so this tab disagreed with the Overview's MRR.
  const mrrByPlan = new Map<string, number>();
  for (const t of tenantsQ.data?.rows ?? []) {
    if (t.planId) mrrByPlan.set(t.planId, (mrrByPlan.get(t.planId) ?? 0) + Number(t.monthlyEquivalent ?? 0));
  }
  const withMrr = data.map((p): PlanWithMrr => {
    const branches = Number(p._count?.branches ?? 0);
    const mrr = Math.round((p.planId ? mrrByPlan.get(p.planId) ?? 0 : 0) * 100) / 100;
    return { ...p, branches, mrr };
  });
  const totalMrr = withMrr.reduce((s, p) => s + p.mrr, 0);
  const totalBranches = withMrr.reduce((s, p) => s + p.branches, 0);

  const rows = withMrr.map((p) => [
    p.planName,
    inr(p.monthlyPrice),
    inr(p.annualPrice),
    Number(p.maxUsers ?? 0),
    Number(p.maxBranches ?? 0),
    Number(p.maxStorageGb ?? 0),
    p.branches,
    inr(p.mrr),
  ]);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
      <Grid container spacing={2}>
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<CardMembershipRounded />} label="Plans" info="Subscription plans set up on the platform." value={data.length} accent="#0891b2" /></Grid>
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<LocalHospitalRounded />} label="Branches on a plan" info="Branches subscribed to any of these plans." value={totalBranches} accent={NEUTRAL.muted} /></Grid>
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<AccountBalanceWalletRounded />} label="Est. MRR" info="What the hospitals on these plans pay per month, added up (annual plans divided by 12). Same figure as the Overview and Subscription billing." value={inr(totalMrr)} sub="monthly recurring" accent={SEMANTIC.success} /></Grid>
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<ShowChartRounded />} label="Est. ARR" info="That estimated MRR times 12." value={inr(totalMrr * 12)} sub="annualised" accent="#8b5cf6" /></Grid>
      </Grid>
      <SimpleTable
        title="Subscription plans"
        head={["Plan", "Monthly", "Annual", "Users per hospital", "Max branches", "Max storage (GB)", "Branches", "Est. MRR"]}
        rows={rows}
      />
    </Box>
  );
}

// ── Tenant subscriptions (from /subscription-billing/tenants) ────────────────
// Which tenant is on which plan, paid up until when, and how long that has left.
//
// This view did not exist. Subscription Billing lists INVOICES - what was
// billed - and the hospitals register showed a plan name with no dates, so
// "who lapses this month" could only be answered by reading the invoice list
// and reconstructing it per hospital in your head.

const SUB_STATE: Record<TenantSubscriptionState, { label: string; color: string; note: string }> = {
  ACTIVE: { label: "Active", color: SEMANTIC.success, note: "Paid up" },
  DUE_SOON: { label: "Due soon", color: SEMANTIC.warning, note: "Subscription ends within 14 days" },
  OVERDUE: { label: "Overdue", color: SEMANTIC.danger, note: "Past a due date, still inside the grace window" },
  PAST_GRACE: { label: "Access at risk", color: SEMANTIC.danger, note: "Grace window closed - locked out at next login" },
  AWAITING_FIRST: { label: "Awaiting 1st payment", color: SEMANTIC.warning, note: "Invoiced for the first time and that invoice is not due yet - nothing is wrong here" },
  NOT_INVOICED: { label: "Not invoiced", color: SEMANTIC.danger, note: "On a plan, but no invoice has ever been raised - revenue nobody is asking for" },
  TRIAL: { label: "On trial", color: "#8b5cf6", note: "Inside a trial - not billed yet" },
  NO_PLAN: { label: "No plan", color: NEUTRAL.muted, note: "No plan assigned, so nothing to bill" },
};

const SUB_FILTERS: { key: string; label: string; match: (r: TenantSubscriptionRow) => boolean }[] = [
  { key: "all", label: "All", match: () => true },
  // Awaiting a first payment is deliberately NOT attention: the invoice is out
  // and not due yet. Never having been invoiced at all is.
  { key: "attention", label: "Needs attention", match: (r) => ["OVERDUE", "PAST_GRACE", "NOT_INVOICED"].includes(r.state) },
  { key: "expiring", label: "Expiring in 30 days", match: (r) => r.daysLeft != null && r.daysLeft >= 0 && r.daysLeft <= 30 },
  { key: "trial", label: "On trial", match: (r) => r.state === "TRIAL" },
  { key: "noplan", label: "No plan", match: (r) => r.state === "NO_PLAN" },
];

/** "in 42 days" / "12 days ago" / "-". A bare date makes the reader do the sum. */
function daysText(days: number | null): string {
  if (days == null) return "-";
  if (days === 0) return "today";
  return days > 0 ? `in ${days} day${days === 1 ? "" : "s"}` : `${-days} day${days === -1 ? "" : "s"} ago`;
}

function TenantSubscriptionsReport() {
  const [filter] = useReportParam("state", "all");
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["admin-report-tenant-subscriptions"],
    queryFn: () => apiGet<TenantSubscriptionsResponse>("/subscription-billing/tenants"),
  });

  if (isLoading) return <ReportSkeleton />;
  if (isError || !data) return <ErrorState message={apiErrorText(error)} onRetry={() => refetch()} />;

  const rows = data.rows ?? [];
  const t = data.totals;
  const active = SUB_FILTERS.find((f) => f.key === filter) ?? SUB_FILTERS[0];
  const filtered = rows.filter(active.match);

  const exportHead = [
    "Hospital", "Code", "Plan", "Cycle", "Price per cycle", "Monthly equivalent",
    "Paid until", "Days left", "Last paid", "Next invoice", "Next amount", "Next due", "State", "Customer since",
  ];
  const exportRows = filtered.map((r) => [
    r.hospitalName, r.hospitalCode || "-", r.planName || "-",
    r.billingCycle === "ANNUAL" ? "Annual" : "Monthly",
    r.price == null ? "-" : Number(r.price),
    r.monthlyEquivalent == null ? "-" : Number(r.monthlyEquivalent),
    r.paidUntil ? formatDate(r.paidUntil) : "-",
    r.daysLeft == null ? "-" : r.daysLeft,
    r.lastPaidAt ? formatDate(r.lastPaidAt) : "-",
    r.nextInvoiceNumber || "-",
    r.nextAmount == null ? "-" : Number(r.nextAmount),
    r.nextDueDate ? formatDate(r.nextDueDate) : "-",
    SUB_STATE[r.state].label,
    formatDate(r.customerSince),
  ]);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
      <Grid container spacing={2}>
        <Grid size={{ xs: 6, md: 3 }}>
          <KpiCard icon={<LocalHospitalRounded />} label="Tenants" info="Hospitals being billed or tracked here. Below: how many are on a plan and how many are not." value={t.tenants} sub={`${t.withPlan} on a plan · ${t.noPlan} without`} />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <KpiCard icon={<AccountBalanceWalletRounded />} label="MRR" info="Monthly recurring revenue from these hospitals: plan price per month (annual plans divided by 12). Below: how many pay monthly and how many annually." value={inr(t.mrr)} sub={`${t.monthly} monthly · ${t.annual} annual`} accent={SEMANTIC.success} />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <Tooltip title="Subscriptions whose paid-for period ends within 30 days. Renew or invoice these before they lapse.">
            <Box>
              <KpiCard icon={<TimerRounded />} label="Expiring in 30 days" info="Hospitals whose current paid period ends within the next 30 days." value={t.expiringIn30Days} sub="renew before these lapse"
                accent={t.expiringIn30Days ? SEMANTIC.warning : NEUTRAL.muted} />
            </Box>
          </Tooltip>
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <Tooltip title="Past a due date. Those beyond the grace window are locked out at their next login.">
            <Box>
              <KpiCard icon={<WarningAmberRounded />} label="Overdue" info="Hospitals with a subscription invoice unpaid past its due date. Past grace means they are close to losing access." value={t.overdue}
                sub={t.pastGrace ? `${t.pastGrace} past grace - access at risk`
                  : t.notInvoiced ? `${t.notInvoiced} never invoiced`
                    : "all still inside grace"}
                accent={t.overdue ? SEMANTIC.danger : NEUTRAL.muted} />
            </Box>
          </Tooltip>
        </Grid>
      </Grid>

      <ReportStatusChips
        options={SUB_FILTERS.map((f) => ({ key: f.key, label: f.label, count: rows.filter(f.match).length }))}
        accent={ACCENT}
        param="state"
      />

      <Paper elevation={0} sx={{ p: 2.5, borderRadius: 3, border: "1px solid", borderColor: "divider" }}>
        <Box sx={{ display: "flex", alignItems: "center", mb: 1.5 }}>
          <Box>
            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>Tenant subscriptions</Typography>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              "Paid until" is the end of the last period money was actually taken for - not the last period billed.
            </Typography>
          </Box>
          <Box sx={{ flex: 1 }} />
          {exportRows.length > 0 && (
            <Box sx={{ display: "flex", gap: 0.5 }}>
              <Button size="small" startIcon={<FileDownloadRounded fontSize="small" />}
                onClick={() => exportTableToExcel("Tenant subscriptions", exportHead, exportRows)}
                sx={{ textTransform: "none", color: ACCENT }}>Excel</Button>
              <Button size="small" startIcon={<PictureAsPdfRounded fontSize="small" />}
                onClick={() => void loadPdfExport("Tenant subscriptions", exportHead, exportRows)}
                sx={{ textTransform: "none", color: ACCENT }}>PDF</Button>
            </Box>
          )}
        </Box>
        {filtered.length === 0 ? (
          <Typography variant="body2" sx={{ color: "text.secondary", py: 2, textAlign: "center" }}>No tenants match this filter.</Typography>
        ) : (
          <TableContainer sx={{ maxHeight: 620, overflowX: "auto" }}>
            <Table size="small" stickyHeader sx={{ minWidth: 820 }}>
              <TableHead>
                <TableRow>
                  {/* Seven columns, not nine. Cycle folded into Price ("₹40,000/mo"
                      carries both) and the countdown folded under Paid until,
                      because at nine the table was wider than its pane and
                      something always scrolled out of reach - first the row
                      action, then, once that was pinned, the state chip. Making
                      it fit beats choosing which column to lose. */}
                  {["Hospital", "Plan", "Price", "Paid until", "Next due", "State", ""].map((h, i) => (
                    <TableCell
                      key={h}
                      sx={{
                        color: "text.secondary", fontWeight: 700, fontSize: "0.75rem", textTransform: "uppercase",
                        borderColor: "divider", bgcolor: "background.paper", whiteSpace: "nowrap",
                        // Belt and braces: on a narrow window the action still
                        // stays put rather than scrolling away.
                        ...(i === 6 ? { position: "sticky", right: 0, zIndex: 3, borderLeft: "1px solid", borderLeftColor: "divider" } : {}),
                      }}
                    >{h}</TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {filtered.map((r) => {
                  const s = SUB_STATE[r.state];
                  // Colour the countdown, not just the state chip - the number
                  // is what the reader is scanning for.
                  const leftColor = r.daysLeft == null ? "text.secondary"
                    : r.daysLeft < 0 ? SEMANTIC.danger
                      : r.daysLeft <= 14 ? SEMANTIC.warning : "text.primary";
                  return (
                    <TableRow key={r.hospitalId} hover>
                      <TableCell sx={{ borderColor: "divider" }}>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>{r.hospitalName}</Typography>
                        <Typography variant="caption" sx={{ color: "text.secondary" }}>{r.hospitalCode || "-"}</Typography>
                      </TableCell>
                      <TableCell sx={{ borderColor: "divider" }}>{r.planName || "-"}</TableCell>
                      <TableCell sx={{ borderColor: "divider", whiteSpace: "nowrap" }}>
                        {r.price == null ? "-" : `${inr(r.price)}${r.billingCycle === "ANNUAL" ? "/yr" : "/mo"}`}
                        {/* Annual rows also carry the monthly figure, so a
                            yearly tenant and a monthly one can be compared
                            without doing the division in your head. */}
                        {r.billingCycle === "ANNUAL" && r.monthlyEquivalent != null && (
                          <Typography variant="caption" sx={{ color: "text.secondary", display: "block" }}>{inr(r.monthlyEquivalent)}/mo</Typography>
                        )}
                      </TableCell>
                      <TableCell sx={{ borderColor: "divider", whiteSpace: "nowrap" }}>
                        {r.paidUntil ? (
                          <>
                            {formatDate(r.paidUntil)}
                            <Typography variant="caption" sx={{ color: leftColor, fontWeight: 700, display: "block" }}>
                              {r.daysLeft != null && r.daysLeft < 0 ? `lapsed ${daysText(r.daysLeft)}` : daysText(r.daysLeft)}
                            </Typography>
                          </>
                        ) : <Typography variant="caption" sx={{ color: "text.secondary" }}>never paid</Typography>}
                      </TableCell>
                      <TableCell sx={{ borderColor: "divider", whiteSpace: "nowrap" }}>
                        {r.nextDueDate ? (
                          <>
                            {formatDate(r.nextDueDate)}
                            <Typography variant="caption" sx={{ color: r.daysOverdue > 0 ? SEMANTIC.danger : "text.secondary", display: "block" }}>
                              {r.nextAmount == null ? "" : `${inr(r.nextAmount)} · `}
                              {r.daysOverdue > 0 ? `${r.daysOverdue} day${r.daysOverdue === 1 ? "" : "s"} overdue` : "not yet due"}
                            </Typography>
                          </>
                        ) : <Typography variant="caption" sx={{ color: "text.secondary" }}>nothing raised</Typography>}
                      </TableCell>
                      <TableCell sx={{ borderColor: "divider" }}>
                        <Tooltip title={s.note}>
                          <Chip size="small" label={s.label} sx={{ bgcolor: `${s.color}1a`, color: s.color, fontWeight: 700 }} />
                        </Tooltip>
                      </TableCell>
                      <TableCell sx={{ borderColor: "divider", position: "sticky", right: 0, zIndex: 1, bgcolor: "background.paper", borderLeft: "1px solid", borderLeftColor: "divider" }}>
                        <Button size="small" endIcon={<ArrowForwardRounded sx={{ fontSize: "16px !important" }} />}
                          component={RouterLink} to={`/hospitals/${r.hospitalId}/overview`}
                          sx={{ textTransform: "none", color: ACCENT, whiteSpace: "nowrap" }}>
                          Open
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Paper>
    </Box>
  );
}

// ── Onboarding (from /onboarding) ────────────────────────────────────────────
// "Payment verified" is a manual attestation with no audit trail - it has never
// been checked against the platform's own subscription billing records. The
// backend now cross-references it (see onboarding.service.ts) so this register
// can surface the mismatches: hospitals marked verified with nothing on file,
// and hospitals that HAVE paid but aren't marked verified yet.

const STATUS_FILTERS = [
  { key: "all", label: "All" },
  { key: "pending", label: "Pending" },
  { key: "in_progress", label: "In progress" },
  { key: "completed", label: "Completed" },
  { key: "stalled", label: "Stalled" },
];

/**
 * The checkpoint filters, matching the dashboard card's bars exactly.
 *
 * "Waiting on step X" excludes tenants already marked completed - they are not
 * waiting on anything - which is the same rule the dashboard counts by. If the
 * two drifted, a bar would say 4 and open a table of 6.
 */
const STEP_MATCH: Record<string, (o: OnboardingRegisterRow) => boolean> = {
  "tenant-setup": (o) => o.onboardingStatus !== "completed" && !o.tenantSetupCompleted,
  roles: (o) => o.onboardingStatus !== "completed" && !o.defaultRolesSeeded,
  payment: (o) => o.onboardingStatus !== "completed" && !o.paymentVerified,
  // The gates are nullable on the wire, so coerce - a null gate is "not done",
  // which is the same thing false means here.
  ready: (o) => o.onboardingStatus !== "completed"
    && !!o.tenantSetupCompleted && !!o.defaultRolesSeeded && !!o.paymentVerified,
};
const STEP_LABELS: Record<string, string> = {
  "tenant-setup": "Waiting on tenant setup",
  roles: "Waiting on roles seeded",
  payment: "Waiting on payment verified",
  ready: "Ready to go live",
};

const GATE_LABELS: [OnboardingGateKey, string][] = [
  ["tenantSetupCompleted", "Tenant setup"],
  ["defaultRolesSeeded", "Roles seeded"],
  ["paymentVerified", "Payment verified"],
];

function OnboardingReport() {
  const navigate = useNavigate();
  // Both live in the URL so the dashboard can link straight to "the 4 pending".
  const [statusFilter] = useReportParam("status", "all");
  const [attentionOnly, setAttentionOnly] = useReportFlag("attention");
  // Which checkpoint a tenant is still waiting on - the dashboard's Onboarding
  // Progress bars link straight in here, so a count leads to the tenants
  // behind it rather than to the whole table.
  const [stepFilter, setStepFilter] = useReportParam("step", "all");

  const { data = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ["admin-report-onboarding"],
    queryFn: () => fetchAllRows<OnboardingRegisterRow>("/onboarding"),
  });

  if (isLoading) return <ReportSkeleton />;
  if (isError) return <ErrorState message={apiErrorText(error)} onRetry={() => refetch()} />;

  const completed = data.filter((o) => o.onboardingStatus === "completed").length;
  const inProgress = data.filter((o) => o.onboardingStatus === "pending" || o.onboardingStatus === "in_progress").length;
  const stalled = data.filter((o) => o.onboardingStatus === "stalled").length;
  const verifiedCount = data.filter((o) => o.paymentVerified).length;
  const mismatchCount = data.filter((o) => o.paymentMismatch).length;
  const unverifiedPaidCount = data.filter((o) => o.paymentUnverifiedButPaid).length;
  const totalCollected = data.reduce((sum: number, o) => sum + Number(o.billing?.totalPaid || 0), 0);

  const filtered = data.filter((o) => {
    if (statusFilter !== "all" && o.onboardingStatus !== statusFilter) return false;
    if (attentionOnly && !o.paymentMismatch && !o.paymentUnverifiedButPaid) return false;
    if (stepFilter !== "all" && !STEP_MATCH[stepFilter]?.(o)) return false;
    return true;
  });

  const blockedOn = (o: OnboardingRegisterRow) =>
    o.onboardingStatus === "completed" ? "-" : GATE_LABELS.filter(([key]) => !o[key]).map(([, label]) => label).join(", ") || "-";

  const exportRows = filtered.map((o) => [
    o.hospital?.hospitalName || "-",
    o.hospital?.hospitalCode || "-",
    o.hospital?.city || "-",
    o.hospital?.planName || "-",
    o.primaryAdmin?.name || "-",
    o.primaryAdmin?.email || "-",
    formatDate(o.hospital?.createdAt),
    o.tenantSetupCompleted ? "Yes" : "No",
    o.defaultRolesSeeded ? "Yes" : "No",
    o.paymentVerified ? "Yes" : "No",
    Number(o.billing?.totalPaid || 0),
    o.billing?.lastPaymentAt ? formatDate(o.billing.lastPaymentAt) : "-",
    o.billing?.latestInvoiceStatus || "-",
    cap(o.onboardingStatus),
    blockedOn(o),
    o.paymentMismatch ? "Ticked, but never paid" : o.paymentUnverifiedButPaid ? "Paid, awaiting tick" : "-",
  ]);
  const exportHead = [
    "Hospital", "Code", "City", "Plan", "Primary admin", "Admin email", "Registered",
    "Tenant setup", "Roles seeded", "Payment verified", "Collected (₹)", "Last payment", "Latest invoice",
    "Status", "Blocked on", "Billing flag",
  ];

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
      <Grid container spacing={2}>
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<RocketLaunchRounded />} label="Onboarding records" info="Hospitals going through, or finished with, onboarding. Below: how many are still in progress." value={data.length} sub={`${inProgress} in progress`} /></Grid>
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<CheckCircleRounded />} label="Completed" info="Onboardings marked completed." value={completed} accent={SEMANTIC.success} /></Grid>
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<HighlightOffRounded />} label="Stalled" info="Onboardings marked stalled: started but not moving." value={stalled} accent={SEMANTIC.danger} /></Grid>
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<AccountBalanceWalletRounded />} label="Collected to date" info="Total paid so far by the hospitals in this list." value={inr(totalCollected)} accent={SEMANTIC.success} /></Grid>
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<CheckCircleRounded />} label="Payment verified" info="Onboardings where someone ticked that payment was verified." value={verifiedCount} accent="#0891b2" /></Grid>
        {/* These two cross-check the manual "Payment verified" tick against
            real money in Subscription Billing. The explanation used to live
            only in a hover tooltip, so the labels had to be decoded - the
            caption now says what the number means without hovering. */}
        <Grid size={{ xs: 6, md: 3 }}>
          <Tooltip title="Someone ticked Payment Verified on these tenants, but Subscription Billing holds no payment from them at all.">
            <Box>
              <KpiCard
                icon={<WarningAmberRounded />} label="Ticked, but never paid" info="Payment marked verified, but no payment is on file. Check these."
                value={mismatchCount} sub="verified with no payment on file"
                accent={mismatchCount ? SEMANTIC.danger : NEUTRAL.muted}
              />
            </Box>
          </Tooltip>
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <Tooltip title="These tenants have really paid - the money is in Subscription Billing - but nobody has ticked Payment Verified, so onboarding still reads as blocked.">
            <Box>
              <KpiCard
                icon={<InfoOutlined />} label="Paid, awaiting tick" info="Money has been received but nobody ticked payment verified yet."
                value={unverifiedPaidCount} sub="money received, box not ticked"
                accent={unverifiedPaidCount ? SEMANTIC.warning : NEUTRAL.muted}
              />
            </Box>
          </Tooltip>
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}><KpiCard icon={<PeopleAltRounded />} label="Showing" info="Rows matching your current filter, out of all onboarding records." value={filtered.length} sub={`of ${data.length}`} accent={NEUTRAL.muted} /></Grid>
      </Grid>

      {/* Filters. Counts sit on the chips so the split is visible before choosing. */}
      <ReportStatusChips
        options={STATUS_FILTERS.map((f) => ({
          ...f,
          count: f.key === "all" ? data.length : data.filter((o) => o.onboardingStatus === f.key).length,
        }))}
        accent={ACCENT}
      >
        <Chip
          icon={<WarningAmberRounded sx={{ fontSize: "16px !important" }} />}
          label={`Needs attention${mismatchCount + unverifiedPaidCount ? ` (${mismatchCount + unverifiedPaidCount})` : ""}`}
          size="small"
          onClick={() => setAttentionOnly(!attentionOnly)}
          variant={attentionOnly ? "filled" : "outlined"}
          color="warning"
          sx={{ fontWeight: 700 }}
        />
      </ReportStatusChips>

      {/* Arriving from a dashboard bar, the table is already filtered - saying
          so, removably, is the difference between "these are the four" and
          "where did everyone go". */}
      {stepFilter !== "all" && STEP_LABELS[stepFilter] && (
        <Box>
          <Chip size="small" label={STEP_LABELS[stepFilter]} onDelete={() => setStepFilter("all")} sx={{ fontWeight: 600 }} />
        </Box>
      )}

      <Paper elevation={0} sx={{ p: 2.5, borderRadius: 3, border: "1px solid", borderColor: "divider" }}>
        <Box sx={{ display: "flex", alignItems: "center", mb: 1.5 }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>Onboarding register</Typography>
          <Box sx={{ flex: 1 }} />
          {exportRows.length > 0 && (
            /* Hand-rolled table (status chips + an action column), so it does
               not inherit the kit's buttons - both exports are wired off the
               same rows the Excel one already prepared. */
            <Box sx={{ display: "flex", gap: 0.5 }}>
              <Button size="small" startIcon={<FileDownloadRounded fontSize="small" />}
                onClick={() => exportTableToExcel("Onboarding register", exportHead, exportRows)}
                sx={{ textTransform: "none", color: ACCENT }}>Excel</Button>
              <Button size="small" startIcon={<PictureAsPdfRounded fontSize="small" />}
                onClick={() => void loadPdfExport("Onboarding register", exportHead, exportRows)}
                sx={{ textTransform: "none", color: ACCENT }}>PDF</Button>
            </Box>
          )}
        </Box>
        {filtered.length === 0 ? (
          <Typography variant="body2" sx={{ color: "text.secondary", py: 2, textAlign: "center" }}>No data</Typography>
        ) : (
          <TableContainer sx={{ maxHeight: 620, overflowX: "auto" }}>
            <Table size="small" stickyHeader sx={{ minWidth: 1180 }}>
              <TableHead>
                <TableRow>
                  {["Hospital", "City", "Plan", "Primary admin", "Registered", "Setup", "Payment", "Collected", "Latest invoice", "Status", ""].map((h) => (
                    <TableCell key={h} sx={{ color: "text.secondary", fontWeight: 700, fontSize: "0.75rem", textTransform: "uppercase", borderColor: "divider", bgcolor: "background.paper", whiteSpace: "nowrap" }}>{h}</TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {filtered.map((o) => {
                  const flagBg = o.paymentMismatch ? "rgba(239,68,68,0.05)" : o.paymentUnverifiedButPaid ? "rgba(2,132,199,0.05)" : "transparent";
                  return (
                    <TableRow key={o.hospitalOnboardingId} hover sx={{ bgcolor: flagBg }}>
                      <TableCell sx={{ borderColor: "divider" }}>
                        <Typography variant="body2" sx={{ fontWeight: 700, color: "text.primary" }}>{o.hospital?.hospitalName || "-"}</Typography>
                        <Typography variant="caption" sx={{ color: "text.secondary", fontFamily: "monospace", display: "block" }}>{o.hospital?.hospitalCode || "-"}</Typography>
                        {/* What this tenant is still waiting on, beside its name.
                            It used to sit in the last of twelve columns, off the
                            right edge - so the register answered "which are
                            pending" on screen but "pending on what" only after a
                            horizontal scroll. */}
                        {o.onboardingStatus !== "completed" && (
                          <Typography variant="caption" sx={{ color: SEMANTIC.warningDark, fontWeight: 600, display: "block", mt: 0.25 }}>
                            Waiting on: {blockedOn(o)}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell sx={{ borderColor: "divider", color: "text.secondary" }}>{o.hospital?.city || "-"}</TableCell>
                      <TableCell sx={{ borderColor: "divider", color: "text.secondary" }}>{o.hospital?.planName || "-"}</TableCell>
                      <TableCell sx={{ borderColor: "divider" }}>
                        <Typography variant="body2" sx={{ color: "text.primary" }}>{o.primaryAdmin?.name || "-"}</Typography>
                        {o.primaryAdmin?.email && <Typography variant="caption" sx={{ color: "text.secondary" }}>{o.primaryAdmin.email}</Typography>}
                      </TableCell>
                      <TableCell sx={{ borderColor: "divider", color: "text.secondary", whiteSpace: "nowrap" }}>{formatDate(o.hospital?.createdAt)}</TableCell>
                      <TableCell sx={{ borderColor: "divider" }}>
                        <Box sx={{ display: "flex", gap: 0.5 }}>
                          <Tooltip title={`Tenant setup ${o.tenantSetupCompleted ? "done" : "pending"}`}><Box sx={{ display: "flex" }}><YesNo v={!!o.tenantSetupCompleted} /></Box></Tooltip>
                          <Tooltip title={`Roles seeded ${o.defaultRolesSeeded ? "done" : "pending"}`}><Box sx={{ display: "flex" }}><YesNo v={!!o.defaultRolesSeeded} /></Box></Tooltip>
                        </Box>
                      </TableCell>
                      <TableCell sx={{ borderColor: "divider" }}>
                        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                          <Chip label={o.paymentVerified ? "Verified" : "Not verified"} size="small"
                            sx={{ height: 20, fontWeight: 700, fontSize: "0.6875rem", bgcolor: o.paymentVerified ? "rgba(16,185,129,0.14)" : "rgba(148,163,184,0.18)", color: o.paymentVerified ? SEMANTIC.successDark : "text.secondary" }} />
                          {o.paymentMismatch && (
                            <Tooltip title="No payment on file for this hospital"><WarningAmberRounded sx={{ fontSize: 16, color: SEMANTIC.danger }} /></Tooltip>
                          )}
                          {o.paymentUnverifiedButPaid && (
                            <Tooltip title="Payment on file - not yet verified"><InfoOutlined sx={{ fontSize: 16, color: SEMANTIC.warning }} /></Tooltip>
                          )}
                        </Box>
                      </TableCell>
                      <TableCell sx={{ borderColor: "divider", whiteSpace: "nowrap" }}>
                        <Typography variant="body2" sx={{ fontWeight: 700, color: "text.primary" }}>{inr(o.billing?.totalPaid)}</Typography>
                        {o.billing?.lastPaymentAt && <Typography variant="caption" sx={{ color: "text.secondary" }}>{formatDate(o.billing.lastPaymentAt)}</Typography>}
                      </TableCell>
                      <TableCell sx={{ borderColor: "divider", whiteSpace: "nowrap" }}>
                        {o.billing?.latestInvoiceStatus ? (
                          <Chip label={o.billing.latestInvoiceOverdue ? "Overdue" : cap(o.billing.latestInvoiceStatus)} size="small"
                            sx={{ height: 20, fontWeight: 700, fontSize: "0.6875rem",
                              bgcolor: o.billing.latestInvoiceStatus === "PAID" ? "rgba(16,185,129,0.14)" : o.billing.latestInvoiceOverdue ? "rgba(239,68,68,0.14)" : "rgba(245,158,11,0.14)",
                              color: o.billing.latestInvoiceStatus === "PAID" ? SEMANTIC.successDark : o.billing.latestInvoiceOverdue ? SEMANTIC.dangerDark : SEMANTIC.warningDark }} />
                        ) : <Typography variant="caption" sx={{ color: "text.disabled" }}>None</Typography>}
                      </TableCell>
                      <TableCell sx={{ borderColor: "divider" }}>
                        <Chip label={cap(o.onboardingStatus)} size="small" sx={{ height: 20, fontWeight: 700, fontSize: "0.6875rem",
                          bgcolor: o.onboardingStatus === "completed" ? "rgba(16,185,129,0.14)" : o.onboardingStatus === "stalled" ? "rgba(239,68,68,0.14)" : "rgba(148,163,184,0.18)",
                          color: o.onboardingStatus === "completed" ? SEMANTIC.successDark : o.onboardingStatus === "stalled" ? SEMANTIC.dangerDark : "text.secondary" }} />
                      </TableCell>
                      <TableCell sx={{ borderColor: "divider" }} align="right">
                        <Tooltip title="Review onboarding">
                          <Button size="small" onClick={() => navigate(`/onboarding/${o.hospitalOnboardingId}/edit`)}
                            endIcon={<ArrowForwardRounded sx={{ fontSize: "14px !important" }} />}
                            sx={{ textTransform: "none", minWidth: 0, color: ACCENT }}>Review</Button>
                        </Tooltip>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Paper>
    </Box>
  );
}

// ── AI usage (platform spend on the Dr. Dex assistant) ───────────────────────

/**
 * Provider cost, in rupees, from a value stored as millionths of a rupee.
 *
 * Not formatINRAuto, which is built for invoice amounts and drops to whole
 * rupees. AI spend starts out as fractions of a rupee per call.
 *
 * Two decimals, so a column of figures lines up - EXCEPT where that would round
 * to Rs 0.00, which reads as "nobody uses this" when the true answer is "it is
 * very cheap". Only those tiny values widen, so mixed precision appears in a
 * column only when the alternative is a column of zeroes.
 */
const inrCost = (microsInr: number) => {
  const rupees = (microsInr || 0) / 1e6;
  const digits = rupees > 0 && rupees < 0.005 ? 4 : 2;
  return `₹${rupees.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};

const compactNum = (n: number) => Number(n || 0).toLocaleString("en-US");

function AiUsageReport() {
  const [period] = useReportParam("aiPeriod", monthKey(new Date()));

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["admin-report-ai-usage", period],
    queryFn: () => apiGet<AiUsageReportData>("/ai-usage/report", { params: { period, limit: 50 } }),
  });

  if (isLoading) return <ReportSkeleton />;
  if (isError) return <ErrorState message={apiErrorText(error)} onRetry={() => refetch()} />;
  if (!data) return null;

  const { totals, byFeature, byHospital, byStatus, daily, rates } = data;

  const failed = byStatus.filter((s) => s.status === "ERROR").reduce((a, b) => a + b.calls, 0);
  const abandoned = byStatus.filter((s) => s.status === "ABORTED").reduce((a, b) => a + b.calls, 0);
  const failureRate = totals.calls ? Math.round((failed / totals.calls) * 100) : 0;

  const hospitalRows = byHospital.map((h) => [
    h.hospitalName + (h.isDeleted ? "  (removed)" : ""),
    compactNum(h.calls),
    compactNum(h.totalTokens),
    inrCost(h.costMicros),
    h.lastUsedAt ? formatDate(h.lastUsedAt) : "-",
  ]);

  const featureRows = byFeature.map((f) => [
    f.feature === "SUMMARY" ? "Pre-consultation summary" : "Follow-up chat",
    compactNum(f.calls),
    compactNum(f.totalTokens),
    inrCost(f.costMicros),
  ]);

  const trend = daily.map((d) => ({ date: d.date, cost: d.costMicros / 1e6, calls: d.calls }));

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
      <Grid container spacing={2}>
        <Grid size={{ xs: 6, md: 3 }}>
          <KpiCard icon={<AutoAwesomeRounded />} label="AI calls" info="Requests made to the AI service in the selected period, across all hospitals." value={compactNum(totals.calls)} accent={BRAND.action} />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <KpiCard icon={<AccountBalanceWalletRounded />} label="Provider cost" info="What those AI requests cost us from the provider." value={inrCost(totals.costMicros)} accent={SEMANTIC.warning} />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <KpiCard icon={<ShowChartRounded />} label="Tokens" info="Total text units (tokens) the AI read and wrote. Cost is based on these." value={compactNum(totals.totalTokens)} accent={NEUTRAL.muted} />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <KpiCard
            icon={<WarningAmberRounded />}
            label="Failed calls" info="AI requests that failed in the selected period, and what share of all requests that is."
            value={`${failed} (${failureRate}%)`}
            accent={failed ? SEMANTIC.danger : SEMANTIC.success}
            higherIsBetter={false}
          />
        </Grid>
      </Grid>

      {hasPlottableData(trend, ["cost"]) && (
        <Box>
          <TrendChart
            title="AI spend over time" subtitle="Provider cost per day"
            // Two decimals because a tooltip should read like money. It no
            // longer has to fit an axis tick as well: the axis takes the short
            // form by default now, so this string is only ever the tooltip.
            // The note that stood here described trimming decimals so a tick
            // would not be clipped to a leading-digit-less ".0000" - a
            // workaround for a bug now fixed where it belonged, at the axis.
            data={trend} xKey="date" valueFormatter={(n) => `₹${n.toFixed(2)}`}
            series={[{ key: "cost", label: "Cost", type: "area" }]}
          />
        </Box>
      )}

      <SimpleTable
        title="By tenant"
        head={["Hospital", "Calls", "Tokens", "Cost", "Last used"]}
        rows={hospitalRows}
        note={
          byHospital.length
            ? "Ranked by cost. A removed tenant still appears: the provider was paid for its calls."
            : "No AI calls in this period."
        }
      />

      <SimpleTable
        title="By feature"
        head={["Feature", "Calls", "Tokens", "Cost"]}
        rows={featureRows}
        note={
          abandoned
            ? `${abandoned} call(s) were abandoned mid-answer. Those tokens were still spent and are counted here.`
            : undefined
        }
      />

      <Typography variant="caption" sx={{ color: NEUTRAL.muted }}>
        Priced at ₹{(rates.inputPerMillionMicros / 1e6).toFixed(2)} per million input tokens and ₹
        {(rates.outputPerMillionMicros / 1e6).toFixed(2)} per million output tokens. Google bills this in US dollars,
        so these are a rupee conversion at a rate set in configuration, not a live FX rate. Each call stores the cost
        it incurred at the time, so neither a price change nor a currency move restates a past month - but set the
        rates to your actual landed cost before treating any figure here as a bill.
      </Typography>
    </Box>
  );
}

// ── Page shell ───────────────────────────────────────────────────────────────

interface SmsUsageData {
  totals: { messages: number; billableMessages: number; segments: number; costMicros: number };
  byStatus: { status: string; messages: number }[];
  byChannel: { channel: string; messages: number; segments: number; costMicros: number }[];
  byHospital: {
    hospitalId: string; hospitalName: string; isDeleted: boolean;
    messages: number; segments: number; costMicros: number; lastUsedAt: string | null;
  }[];
  daily: { date: string; messages: number; costMicros: number }[];
  rates: { currency: string; perSegmentMicros: number; note: string };
}

/**
 * What the platform spends on messaging, alongside what it spends on AI.
 *
 * Deliberately the same layout as the AI usage report: it answers the same
 * question about a different supplier, and an operator should not have to learn
 * two.
 *
 * Counts SEGMENTS as well as messages because that is the billed unit - a long
 * reminder, or one containing a single character outside GSM-7, costs several
 * times a short one, and a month where spend rose without message volume rising
 * is explained by that column and by nothing else on the page.
 */
function SmsUsageReport() {
  const [period] = useReportParam("smsPeriod", monthKey(new Date()));

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["admin-report-sms-usage", period],
    queryFn: () => apiGet<SmsUsageData>("/message-usage/report", { params: { period, limit: 50 } }),
  });

  if (isLoading) return <ReportSkeleton />;
  if (isError) return <ErrorState message={apiErrorText(error)} onRetry={() => refetch()} />;
  if (!data) return null;

  const { totals, byStatus, byHospital, daily, rates } = data;

  const count = (s: string) => byStatus.filter((x) => x.status === s).reduce((a, b) => a + b.messages, 0);
  const failed = count("FAILED");
  const skipped = count("SKIPPED");
  const failureRate = totals.messages ? Math.round((failed / totals.messages) * 100) : 0;

  const hospitalRows = byHospital.map((h) => [
    h.hospitalName + (h.isDeleted ? "  (removed)" : ""),
    compactNum(h.messages),
    compactNum(h.segments),
    inrCost(h.costMicros),
    h.lastUsedAt ? formatDate(h.lastUsedAt) : "-",
  ]);

  const statusRows = byStatus.map((s) => [
    s.status === "SENT" ? "Sent" : s.status === "FAILED" ? "Failed at the gateway" : "Not sent",
    compactNum(s.messages),
  ]);

  const trend = daily.map((d) => ({ date: d.date, cost: d.costMicros / 1e6, messages: d.messages }));

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
      <Grid container spacing={2}>
        <Grid size={{ xs: 6, md: 3 }}>
          <KpiCard icon={<SmsRounded />} label="Messages sent" info="Billable SMS and other messages sent in the selected period, across all hospitals." value={compactNum(totals.billableMessages)} accent={BRAND.action} />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <KpiCard icon={<AccountBalanceWalletRounded />} label="Gateway cost" info="What those messages cost us from the SMS gateway." value={inrCost(totals.costMicros)} accent={SEMANTIC.warning} />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <KpiCard icon={<ShowChartRounded />} label="Segments" info="Message parts sent. A long SMS is split into several parts, and each part is charged." value={compactNum(totals.segments)} accent={NEUTRAL.muted} />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <KpiCard
            icon={<WarningAmberRounded />}
            label="Failed at gateway" info="Messages the SMS gateway could not send in the selected period, and what share of all messages that is."
            value={`${failed} (${failureRate}%)`}
            accent={failed ? SEMANTIC.danger : SEMANTIC.success}
            higherIsBetter={false}
          />
        </Grid>
      </Grid>

      {hasPlottableData(trend, ["cost"]) && (
        <Box>
          <TrendChart
            title="Messaging spend over time"
            subtitle="Gateway cost per day"
            data={trend} xKey="date" valueFormatter={(n) => `₹${n.toFixed(2)}`}
            series={[{ key: "cost", label: "Cost", type: "area" }]}
          />
        </Box>
      )}

      <SimpleTable
        title="By tenant"
        note="Ranked by cost. A removed tenant still appears: the gateway was paid for its messages."
        head={["Hospital", "Messages", "Segments", "Cost", "Last used"]}
        rows={hospitalRows}
      />

      <SimpleTable
        title="By outcome"
        note={
          skipped
            ? `${skipped} message(s) were not sent - no gateway configured, the patient opted out, or no usable number. None of those are billed.`
            : "Every message reached the gateway."
        }
        head={["Outcome", "Messages"]}
        rows={statusRows}
      />

      <Typography variant="caption" sx={{ color: NEUTRAL.muted }}>
        Priced at ₹{(rates.perSegmentMicros / 1e6).toFixed(2)} per segment. Gateways bill per 160-character
        segment - 70 if a message contains any character outside the GSM alphabet - so segments, not
        messages, are what cost money. Each message stores the cost it incurred at the time, so correcting
        the rate does not restate past months.
      </Typography>
    </Box>
  );
}

const GROUPS: ReportGroup[] = [
  { heading: "Overview", items: [{ key: "overview", label: "Platform Overview", Comp: OverviewReport }] },
  {
    heading: "Tenants",
    items: [
      { key: "hospitals", label: "Hospitals", Comp: HospitalsReport },
      { key: "onboarding", label: "Onboarding", Comp: OnboardingReport },
    ],
  },
  {
    heading: "Sales pipeline",
    items: [
      { key: "leads", label: "Leads", Comp: LeadsReport },
      { key: "trials", label: "Trials", Comp: TrialsReport },
    ],
  },
  {
    heading: "Revenue",
    items: [
      // Per-tenant first: "is this hospital paid up" is asked far more often
      // than "what does the Pro plan cost".
      { key: "tenant-subscriptions", label: "Tenant Subscriptions", Comp: TenantSubscriptionsReport },
      { key: "subscriptions", label: "Plans & Pricing", Comp: SubscriptionsReport },
    ],
  },
  {
    // Its own heading rather than under Revenue: this is money the platform
    // SPENDS with a provider, not revenue it collects from tenants. Both are in
    // rupees, which is exactly why they need separating - filing them together
    // invites adding two figures that point in opposite directions.
    heading: "Platform costs",
    items: [
      { key: "ai-usage", label: "AI Usage", Comp: AiUsageReport },
      { key: "sms-usage", label: "Messaging", Comp: SmsUsageReport },
    ],
  },
];

export default function AdminReports() {
  return (
    <ReportNavLayout
      title="Reports"
      subtitle="Platform-wide analytics and downloadable registers"
      groups={GROUPS}
      accent={ACCENT}
    />
  );
}
