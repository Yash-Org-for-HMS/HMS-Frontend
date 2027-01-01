import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ADMIN_DASHBOARD_REFRESH_MS } from "@/constants/intervals";
import { greetingFor } from "@/utils/greeting";
import { SEMANTIC, BRAND, NEUTRAL } from "@/styles/accents";
import { alpha } from "@mui/material/styles";
import {
  Box,
  Skeleton,
  Typography,
  Paper,
  Grid,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Divider,
  Chip,
  IconButton,
  Tooltip,
} from "@mui/material";
import { useHospitalAuth } from "@/providers/HospitalAuthContext";
import { axiosInstance } from "@/api/axios";
import Mascot from "@/components/Mascot";
import ErrorState from "@/components/ErrorState";
import PageHeader from "@/components/layout/PageHeader";
import DashboardSkeleton from "@/components/skeletons/DashboardSkeleton";
import StatCard from "@/components/StatCard";
import AttentionList from "@/components/dashboard/AttentionList";
import { formatINR, formatDateTime, axisINR } from "@/utils/format";
import { useNavigate } from "react-router-dom";
import BranchComparison, { type BranchComparisonData } from "@/components/dashboard/BranchComparison";
import {
  PeopleAltRounded,
  DomainRounded,
  CheckCircleOutlineRounded,
  RadioButtonUncheckedRounded,
  AssignmentRounded,
  HistoryRounded,
  ArrowForwardIosRounded,
  MedicalServicesRounded,
  EventAvailableRounded,
  HotelRounded,
  CurrencyRupeeRounded,
  ReceiptLongRounded,
  AddCircleRounded,
  EditRounded,
  RemoveCircleRounded,
  WarningAmberRounded,
  RefreshRounded,
} from "@mui/icons-material";
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer } from "recharts";
import { apiErrorText } from "@/utils/apiError";

interface DashboardStats {
  activePlanName: string;
  profileCompletionPercentage: number;
  totalStaff: number;
  activeUsers: number;
  totalDoctors: number;
  totalDepartments: number;
  enabledModules: number;
  todayAppointments: number;
  activeAdmissions: number;
  pendingTasks: { id: string; title: string; completed: boolean; description?: string; path?: string }[];
  recentActivities: { activityLogId: string; action: string; timestamp: string }[];
  departmentDistribution: { name: string; count: number }[];
}

interface AttentionRow {
  id: string;
  primary: string;
  secondary?: string;
  meta?: string;
  severity: "critical" | "warning" | "info";
}
interface Operations {
  asOf: string;
  comparedTo: string;
  money: {
    collectedToday: number;
    collectedPrevious: number;
    /** Handed back today; collectedToday is already net of it. */
    refundedToday?: number;
    outstandingCount: number;
    outstandingAmount: number;
    trend: { date: string; amount: number }[];
  };
  capacity: { totalBeds: number; occupied: number; available: number; occupancyPct: number | null };
  flow: { appointmentsToday: number; appointmentsPrevious: number; admissionsToday: number; dischargesToday: number };
  attention: AttentionRow[];
}

// How many audit rows the activity rail shows. It used to render ten full-width
// rows and was the largest thing on the page - mostly setup chatter from the
// day the hospital was created, which is history, not news.
const ACTIVITY_ROWS = 6;

// First word of the humanized action ("Added Doctor" / "Updated Onboarding" /
// "Removed Nursing Note") picks the feed icon + colour - advisory, not a status.
const ACTIVITY_ICON: Record<string, { icon: typeof AddCircleRounded; color: string }> = {
  Added: { icon: AddCircleRounded, color: SEMANTIC.success },
  Updated: { icon: EditRounded, color: SEMANTIC.info },
  Removed: { icon: RemoveCircleRounded, color: SEMANTIC.danger },
};

// Whole rupees on this page: paise on a headline figure is noise, and the
// tiles sit beside each other so a stray ".1" breaks the column of numbers.
const inr = (v: number | null | undefined) => formatINR(v, 0);

/** "just now" / "4 min ago" / "2 hr ago" - how old the figures on screen are. */
const updatedAgo = (at: number, now: number) => {
  const m = Math.floor((now - at) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  return `${Math.floor(m / 60)} hr ago`;
};

const dayLabel = (iso: string) => {
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
};

export default function HospitalDashboard() {
  const { user, isOrgAdmin, activeBranchId, availableBranches } = useHospitalAuth();
  const navigate = useNavigate();
  // Set while the Refresh button is asking: the server holds each answer for a
  // minute, and a person who pressed Refresh wants the database, not the copy.
  const fresh = useRef(false);
  const freshParams = () => (fresh.current ? { fresh: 1 } : undefined);
  const { data: stats, isLoading: loading, isError, error, refetch } = useQuery<DashboardStats>({
    queryKey: ["hospital-dashboard-stats"],
    queryFn: async () => (await axiosInstance.get("/hospital/dashboard/stats", { params: freshParams() })).data.data,
  });

  // The operational half - money, capacity, flow, attention. Deliberately a
  // separate query from /stats: that one answers "how is this hospital set up"
  // and rarely changes, this one is what the page is actually for.
  const { data: ops, isLoading: opsLoading, dataUpdatedAt: opsUpdatedAt, isFetching: opsFetching, refetch: refetchOps } = useQuery<Operations>({
    queryKey: ["hospital-dashboard-operations"],
    queryFn: async () => (await axiosInstance.get("/hospital/dashboard/operations", { params: freshParams() })).data.data,
    // The attention rows are derived live from current state, so a resolved
    // problem is already gone server-side - but a dashboard left open never
    // asked again (window-focus refetch is off app-wide) and a bill paid or a
    // refund approved elsewhere stayed listed until a reload. Re-ask when the
    // tab comes back and every few minutes while it is open - the header says
    // how old the figures are and Refresh asks now. A background refetch keeps
    // the current rows on screen, so nothing flashes.
    refetchOnWindowFocus: true,
    refetchInterval: ADMIN_DASHBOARD_REFRESH_MS,
  });

  // Every branch side by side - only in the hospital admin's All-branches view
  // of a hospital with more than one branch (multi-branch plan, phase 7).
  const groupView = isOrgAdmin && !activeBranchId && availableBranches.length > 1;
  const { data: branchComparison, isFetching: branchesFetching, refetch: refetchBranches } = useQuery<BranchComparisonData>({
    queryKey: ["hospital-dashboard-branches"],
    queryFn: async () => (await axiosInstance.get("/hospital/dashboard/branches", { params: freshParams() })).data.data,
    enabled: groupView,
    refetchOnWindowFocus: true,
    refetchInterval: ADMIN_DASHBOARD_REFRESH_MS,
  });

  const [refreshing, setRefreshing] = useState(false);
  const refreshNow = async () => {
    fresh.current = true;
    setRefreshing(true);
    try {
      await Promise.all([refetch(), refetchOps(), groupView ? refetchBranches() : undefined]);
    } finally {
      fresh.current = false;
      setRefreshing(false);
    }
  };
  // Re-reads the clock so "Updated 3 min ago" keeps counting between refreshes.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  if (loading) {
    return (
      <DashboardSkeleton />
    );
  }

  if (isError || !stats) {
    return (
      <Box sx={{ pb: 6 }}>
        <ErrorState
          title="Couldn't load the dashboard"
          message={apiErrorText(error)}
          onRetry={() => refetch()}
        />
      </Box>
    );
  }

  // Once every setup step is done the guide has served its purpose - hide it so
  // it doesn't permanently occupy the dashboard.
  const setupComplete = stats.pendingTasks.length > 0 && stats.pendingTasks.every((t) => t.completed);

  const occupancy = ops?.capacity;

  /**
   * Each row goes to the register that explains it, not to the panel it vaguely
   * belongs to - stock and purchase-order rows used to land on the reports hub
   * with no report chosen.
   *
   * And each row lands somewhere an administrator can ACT. Unacknowledged
   * critical lab results used to lead this list and pointed at a read-only
   * report: the one thing here nobody on this panel could clear. They belong to
   * the doctor and lab dashboards, and now live only there.
   */
  const ATTENTION_ROUTES: [string, string][] = [
    ["claim:", "/hospital/claims"],
    ["refund:", "/hospital/refund-approvals"],
    ["expired:", "/hospital/reports?view=expiry"],
    ["stock:", "/hospital/reports?view=reorder-list"],
    ["invoice:", "/hospital/reports?view=outstanding"],
    ["po:", "/hospital/reports?view=supplier-ledger"],
  ];
  const attentionItems = (ops?.attention ?? []).map((a) => {
    const route = ATTENTION_ROUTES.find(([prefix]) => a.id.startsWith(prefix))?.[1];
    return {
      id: a.id,
      primary: a.primary,
      secondary: a.secondary,
      meta: a.meta,
      severity: a.severity,
      icon: <WarningAmberRounded sx={{ fontSize: 18 }} />,
      onClick: route ? () => navigate(route) : undefined,
    };
  });

  return (
    <Box sx={{ pb: 6 }}>
      <PageHeader
        title="Hospital Dashboard"
        subtitle={`${greetingFor(`${user?.firstName ?? ""} ${user?.lastName ?? ""}`)}. Here's what's happening today.`}
        actions={
          <>
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
              {opsUpdatedAt > 0 && (
                <Typography variant="caption" sx={{ color: "text.secondary" }}>
                  Updated {updatedAgo(opsUpdatedAt, Math.max(now, opsUpdatedAt))}
                </Typography>
              )}
              <Tooltip title="Refresh the figures">
                <span>
                  <IconButton size="small" aria-label="Refresh the dashboard" onClick={refreshNow} disabled={refreshing || opsFetching || branchesFetching}>
                    <RefreshRounded fontSize="small" />
                  </IconButton>
                </span>
              </Tooltip>
            </Box>
            {stats?.activePlanName && (
              <Chip
                label={`Active Plan: ${stats.activePlanName}`}
                sx={{ bgcolor: "background.paper", color: "text.primary", fontWeight: 600, px: 1, border: "1px solid", borderColor: "divider" }}
              />
            )}
          </>
        }
      />

      {/* ── Today ───────────────────────────────────────────────────────────
          Money first. This page previously carried no financial figure at all,
          which made it the one screen a hospital owner opens that couldn't tell
          them how the day was going. Each tile compares against the same
          weekday last week - a Monday against a Sunday is noise about which day
          it is, not about the business. */}
      <Typography variant="overline" sx={{ color: "text.secondary", fontWeight: 700, letterSpacing: 0.6, display: "block", mb: 1 }}>
        Today {ops && <Box component="span" sx={{ textTransform: "none", letterSpacing: 0, fontWeight: 500 }}>· compared with {ops.comparedTo}</Box>}
      </Typography>
      <Grid container spacing={3} sx={{ mb: 4 }}>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <StatCard
            label="Collected today" value={inr(ops?.money.collectedToday ?? 0)}
            current={ops?.money.collectedToday} previous={ops?.money.collectedPrevious}
            deltaLabel="vs the same weekday last week"
            // Money taken today against bills of any date, less anything handed
            // back. Without saying so, a quiet day that settled an old bill reads
            // as inexplicable, and the refund makes the figure look short.
            sub={
              Number(ops?.money.refundedToday) > 0
                ? `on bills of any date · ${inr(ops?.money.refundedToday)} refunded`
                : "on bills of any date"
            }
            icon={<CurrencyRupeeRounded />} color={SEMANTIC.success} loading={opsLoading}
            info="All money received today (bill payments and IPD advances), minus refunds paid out today. Counts payments on old bills too, not just today's bills. The arrow compares with the same weekday last week. Matches the Day Book, so a day that paid back more than it took shows below zero."
            onClick={() => navigate("/hospital/reports?view=day-book")}
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <StatCard
            label="Outstanding" value={inr(ops?.money.outstandingAmount ?? 0)}
            sub={`${ops?.money.outstandingCount ?? 0} unpaid bill${ops?.money.outstandingCount === 1 ? "" : "s"}`}
            icon={<ReceiptLongRounded />} color={SEMANTIC.danger} loading={opsLoading}
            info="Total still owed on issued bills: bill amount minus what has been paid (less any refunds). Bills of every date are included. Draft and cancelled bills are left out. Matches the Outstanding report."
            onClick={() => navigate("/hospital/reports?view=outstanding")}
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <StatCard
            label="Bed occupancy"
            value={occupancy?.occupancyPct == null ? "-" : `${occupancy.occupancyPct}%`}
            sub={occupancy?.totalBeds ? `${occupancy.occupied} of ${occupancy.totalBeds} beds` : "No beds configured"}
            icon={<HotelRounded />} color={BRAND.action} loading={opsLoading}
            info="Share of census beds that have a patient in them right now. A bed whose discharge has started still counts as occupied until the patient leaves. Beds not marked as census beds in setup are not counted."
            onClick={() => navigate("/hospital/ipd/beds")}
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <StatCard
            label="Appointments" value={ops?.flow.appointmentsToday ?? stats.todayAppointments ?? 0}
            current={ops?.flow.appointmentsToday} previous={ops?.flow.appointmentsPrevious}
            deltaLabel="vs the same weekday last week"
            sub={ops ? `${ops.flow.admissionsToday} admitted · ${ops.flow.dischargesToday} discharged` : undefined}
            icon={<EventAvailableRounded />} color={BRAND.actionDark} loading={opsLoading}
            info="All appointments booked for today, whatever their status, including cancelled and no-shows. The arrow compares with the same weekday last week. Below: patients admitted today and patients discharged today."
            onClick={() => navigate("/hospital/reports?view=opd-visits")}
          />
        </Grid>
      </Grid>

      {groupView && branchComparison && <BranchComparison data={branchComparison} />}

      {/* ── Needs attention + collections trend ─────────────────────────────── */}
      <Grid container spacing={3} sx={{ mb: 4 }}>
        <Grid size={{ xs: 12, lg: 7 }}>
          <AttentionList
            title="Needs attention"
            // Describes severity order, not a fixed running order of kinds -
            // the list is sorted by how urgent a row is, so naming the kinds in
            // sequence would go stale the moment the mix changes. Which is what
            // happened to the line this replaces: it still promised
            // "unacknowledged critical results first" after those moved to the
            // doctor and lab dashboards.
            subtitle="Most urgent first - stock, unpaid bills, claims waiting on us, and refunds needing a second approval"
            items={attentionItems}
            loading={opsLoading}
            emptyText="Nothing outstanding - stock is healthy, bills are settled and no claim is waiting on us."
            scrollHeight={384}
            actionLabel="All reports"
            onAction={() => navigate("/hospital/reports")}
          />
        </Grid>
        <Grid size={{ xs: 12, lg: 5 }}>
          <Paper elevation={0} sx={{ p: 2.5, borderRadius: 3, bgcolor: "background.paper", border: "1px solid", borderColor: "divider", height: "100%", display: "flex", flexDirection: "column" }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 700, color: "text.primary" }}>Collections</Typography>
            {/* Simplified from a longer caption that also asserted this figure
                agrees with the Collected Today tile and the Day Book. That
                reassurance existed because this codebase has shipped real bugs
                where two money screens computed "revenue" differently and
                disagreed with each other - but it is implementation detail, not
                something a reader needs parsed to understand the chart. The
                computation itself (net of refunds, same as those two) is
                unchanged; only the caption is shorter. */}
            <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mb: 2 }}>
              Last 30 days, after refunds
            </Typography>
            {/* Loading is not the same answer as none.
                `ops` is undefined until the request lands, and the ternary below
                treated that as "no collections" - so the panel stated, as a
                fact, that the hospital had taken no money in thirty days while
                it was still asking. Against this database a single query has
                measured 1-5s, so that claim was on screen long enough to be
                read and believed. The tiles beside it were still skeletons at
                the time, which is exactly what this should have been. */}
            {opsLoading ? (
              <Box sx={{ flex: 1, minHeight: 190, display: "flex", alignItems: "stretch" }}>
                <Skeleton variant="rounded" width="100%" height={190} />
              </Box>
            ) : ops?.money.trend?.length ? (
              <Box sx={{ flex: 1, minHeight: 190 }}>
                <ResponsiveContainer width="100%" height="100%">
                {/* left: 0, not -12. The negative margin pulled the plot over
                    the y-axis gutter, and a full rupee label ("₹1,00,000") no
                    longer fitted the 52px left to it - every tick rendered
                    clipped, as "00,000". An axis nobody can read is not an
                    axis; the ticks are compact now and the gutter is honest. */}
                <AreaChart data={ops.money.trend} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="collectionsFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={BRAND.action} stopOpacity={0.28} />
                      <stop offset="100%" stopColor={BRAND.action} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke={NEUTRAL.line} vertical={false} />
                  <XAxis dataKey="date" tickFormatter={dayLabel} interval="preserveStartEnd" minTickGap={28}
                    tick={{ fill: NEUTRAL.muted, fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: NEUTRAL.muted, fontSize: 11 }} axisLine={false} tickLine={false} width={52}
                    tickFormatter={axisINR} />
                  <RechartsTooltip
                    cursor={{ stroke: alpha(BRAND.action, 0.4) }}
                    contentStyle={{ fontSize: 12, borderRadius: 8 }}
                    labelFormatter={(l) => dayLabel(String(l))}
                    formatter={(v) => [inr(Number(v)), "Collected"]}
                  />
                  <Area type="monotone" dataKey="amount" stroke={BRAND.action} strokeWidth={2} fill="url(#collectionsFill)" />
                </AreaChart>
                </ResponsiveContainer>
              </Box>
            ) : (
              <Typography variant="body2" sx={{ color: "text.secondary" }}>No collections in the last 30 days.</Typography>
            )}
          </Paper>
        </Grid>
      </Grid>

      {/* ── Setup guide (first run only) ─────────────────────────────────────── */}
      {!setupComplete && (
        <Paper elevation={0} sx={{ bgcolor: "background.paper", border: "1px solid", borderColor: "divider", borderRadius: 4, overflow: "hidden", mb: 4 }}>
          <Box sx={{ p: 2, borderBottom: "1px solid", borderColor: "divider", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1.5 }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
              <AssignmentRounded sx={{ color: "text.secondary" }} />
              <Box>
                <Typography variant="h6" sx={{ color: "text.primary", fontWeight: 600 }}>Setup Guide</Typography>
                <Typography variant="caption" sx={{ color: "text.secondary" }}>A recommended order to get your hospital running - most links are optional and can be revisited anytime.</Typography>
              </Box>
            </Box>
            <Typography variant="caption" sx={{ color: "text.secondary", fontWeight: 700, whiteSpace: "nowrap" }}>
              {stats?.pendingTasks.filter((t) => t.completed).length ?? 0} of {stats?.pendingTasks.length ?? 0} done
            </Typography>
          </Box>
          <List disablePadding>
            {stats?.pendingTasks.map((task, index) => (
              <Box key={task.id}>
                <ListItemButton
                  onClick={() => task.path && navigate(task.path)}
                  sx={{ py: 2, alignItems: "flex-start" }}
                >
                  <ListItemIcon sx={{ minWidth: 40, mt: 0.25 }}>
                    {task.completed ? (
                      <CheckCircleOutlineRounded sx={{ color: "success.main" }} />
                    ) : (
                      <RadioButtonUncheckedRounded sx={{ color: "text.disabled" }} />
                    )}
                  </ListItemIcon>
                  <ListItemText
                    primary={`${index + 1}. ${task.title}`}
                    secondary={task.description}
                    primaryTypographyProps={{
                      color: task.completed ? "text.disabled" : "text.primary",
                      fontWeight: task.completed ? 500 : 700,
                      sx: { textDecoration: task.completed ? "line-through" : "none" }
                    }}
                    secondaryTypographyProps={{ color: "text.secondary", sx: { mt: 0.25 } }}
                  />
                  {!task.completed && (
                    <ArrowForwardIosRounded sx={{ fontSize: 14, color: "text.disabled", mt: 1, ml: 1, flexShrink: 0 }} />
                  )}
                </ListItemButton>
                {index < stats.pendingTasks.length - 1 && <Divider />}
              </Box>
            ))}
          </List>
        </Paper>
      )}

      {/* ── Organisation + activity ──────────────────────────────────────────
          Setup-time facts, demoted. These were four tiles and a chart competing
          with the day's numbers; the duplicate staff count is gone (the page
          carried both "Active Staff" and "Total Staff", identical whenever
          nobody is deactivated). */}
      <Grid container spacing={3}>
        <Grid size={{ xs: 12, lg: 5 }}>
          <Paper elevation={0} sx={{ borderRadius: 3, bgcolor: "background.paper", border: "1px solid", borderColor: "divider", overflow: "hidden" }}>
            <Box sx={{ px: 2.5, py: 2, borderBottom: "1px solid", borderColor: "divider" }}>
              <Typography variant="subtitle1" sx={{ color: "text.primary", fontWeight: 700 }}>Organisation</Typography>
              <Typography variant="caption" sx={{ color: "text.secondary" }}>How the hospital is set up</Typography>
            </Box>
            {[
              { label: "Doctors", value: stats?.totalDoctors || 0, icon: <MedicalServicesRounded sx={{ fontSize: 18 }} />, to: "/hospital/doctors", sub: undefined as string | undefined },
              { label: "Staff & users", value: stats?.totalStaff || 0, icon: <PeopleAltRounded sx={{ fontSize: 18 }} />, to: "/hospital/users", sub: stats && stats.totalStaff !== stats.activeUsers ? `${stats.activeUsers} active` : undefined },
              { label: "Departments", value: stats?.totalDepartments || 0, icon: <DomainRounded sx={{ fontSize: 18 }} />, to: "/hospital/departments", sub: undefined },
            ].map((row, i, all) => (
              <Box key={row.label}
                onClick={() => navigate(row.to)}
                sx={{
                  display: "flex", alignItems: "center", gap: 1.5, px: 2.5, py: 1.75, cursor: "pointer",
                  borderBottom: i < all.length - 1 ? "1px solid" : 0, borderColor: "divider",
                  "&:hover": { bgcolor: "background.default" },
                }}>
                <Box sx={{ width: 30, height: 30, borderRadius: 2, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", bgcolor: alpha(BRAND.action, 0.12), color: BRAND.action }}>
                  {row.icon}
                </Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="body2" sx={{ color: "text.primary", fontWeight: 600 }}>{row.label}</Typography>
                  {row.sub && <Typography variant="caption" sx={{ color: "text.secondary" }}>{row.sub}</Typography>}
                </Box>
                <Typography variant="h6" sx={{ fontWeight: 800, color: "text.primary", fontVariantNumeric: "tabular-nums" }}>{row.value}</Typography>
                <ArrowForwardIosRounded sx={{ fontSize: 13, color: "text.disabled" }} />
              </Box>
            ))}
          </Paper>
        </Grid>

        <Grid size={{ xs: 12, lg: 7 }}>
          <Paper elevation={0} sx={{ bgcolor: "background.paper", border: "1px solid", borderColor: "divider", borderRadius: 3, overflow: "hidden", height: "100%" }}>
            <Box sx={{ px: 2.5, py: 2, borderBottom: "1px solid", borderColor: "divider", display: "flex", alignItems: "center", gap: 1.5 }}>
              <HistoryRounded sx={{ color: "text.secondary" }} />
              <Typography variant="subtitle1" sx={{ color: "text.primary", fontWeight: 700 }}>Recent activity</Typography>
            </Box>
            <List disablePadding>
              {stats?.recentActivities.length === 0 ? (
                <ListItem sx={{ py: 2, justifyContent: "center" }}>
                  <Mascot pose="nothing-here-yet" subtitle="No recent activities found." size={120} />
                </ListItem>
              ) : (
                stats?.recentActivities.slice(0, ACTIVITY_ROWS).map((activity, index, shown) => (
                  <Box key={activity.activityLogId}>
                    <ListItem sx={{ py: 1 }}>
                      {(() => {
                        const verb = activity.action.split(" ")[0];
                        const meta = ACTIVITY_ICON[verb];
                        const Icon = meta?.icon;
                        return Icon ? (
                          <ListItemIcon sx={{ minWidth: 34 }}>
                            <Icon sx={{ fontSize: 18, color: meta.color }} />
                          </ListItemIcon>
                        ) : null;
                      })()}
                      <ListItemText
                        primary={activity.action}
                        secondary={formatDateTime(activity.timestamp)}
                        primaryTypographyProps={{ color: "text.primary", fontWeight: 500, fontSize: "0.875rem" }}
                        secondaryTypographyProps={{ color: "text.secondary", fontSize: "0.75rem" }}
                      />
                    </ListItem>
                    {index < shown.length - 1 && <Divider />}
                  </Box>
                ))
              )}
            </List>
          </Paper>
        </Grid>
      </Grid>
    </Box>
  );
}
