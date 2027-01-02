import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { formatDate } from "@/utils/format";
import { actionBuckets } from "./actionNeeded";
import { graceText } from "@/features/subscriptionBilling/grace";
import { useNavigate } from "react-router-dom";
import { SEMANTIC } from "@/styles/accents";
import {
  Box,
  Typography,
  Paper,
  Grid,
  Card,
  CardContent,
  Chip,
  Button,
  Alert,
  Pagination,
} from "@mui/material";
import {
  HourglassBottomRounded,
  BlockRounded,
  EditNoteRounded,
  VisibilityRounded,
  CheckCircleRounded,
} from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import ErrorState from "@/components/ErrorState";
import PageSkeleton from "@/components/PageSkeleton";
import PageContainer from "@/components/layout/PageContainer";
import PageHeader from "@/components/layout/PageHeader";
import { apiErrorText } from "@/utils/apiError";

const SECTION_PAGE = 20;

// Each heading pages its own rows. The rows are all in hand (the server already
// narrowed to actionable tenants), because the headline counts are of
// DISTINCT tenants across overlapping headings - paging on the server per
// heading would make those counts wrong.
function Section<T>({
  icon, title, color, rows, renderRow,
}: { icon: any; title: string; color: string; rows: T[]; renderRow: (row: T) => ReactNode }) {
  const [page, setPage] = useState(1);
  if (rows.length === 0) return null;
  const totalPages = Math.ceil(rows.length / SECTION_PAGE);
  const current = Math.min(page, totalPages);
  return (
    <Paper elevation={2} sx={{ bgcolor: "background.paper", border: "1px solid", borderColor: "divider", borderRadius: 3, overflow: "hidden", mb: 3 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, px: 2.5, py: 2, borderBottom: "1px solid", borderColor: "divider" }}>
        <Box sx={{ width: 36, height: 36, borderRadius: 2, display: "grid", placeItems: "center", bgcolor: `${color}22`, color }}>{icon}</Box>
        <Typography variant="subtitle1" fontWeight={700} sx={{ color: "text.primary" }}>{title}</Typography>
        <Chip size="small" label={rows.length} sx={{ ml: "auto", fontWeight: 700, bgcolor: `${color}22`, color }} />
      </Box>
      <Box>{rows.slice((current - 1) * SECTION_PAGE, current * SECTION_PAGE).map(renderRow)}</Box>
      {totalPages > 1 && (<Box sx={{ display: "flex", justifyContent: "center", my: 2 }}><Pagination count={totalPages} page={current} onChange={(_, v) => setPage(v)} color="primary" shape="rounded" /></Box>)}
    </Paper>
  );
}

function Row({ primary, secondary, actions }: { primary: any; secondary?: any; actions: any }) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 2, px: 2.5, py: 1.5, borderBottom: "1px solid", borderColor: "divider", "&:last-of-type": { borderBottom: "none" } }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" fontWeight={600} noWrap sx={{ color: "text.primary" }}>{primary}</Typography>
        {secondary && <Typography variant="caption" noWrap sx={{ color: "text.secondary", display: "block" }}>{secondary}</Typography>}
      </Box>
      <Box sx={{ display: "flex", gap: 1, flexShrink: 0 }}>{actions}</Box>
    </Box>
  );
}

export default function OnboardingList() {
  const navigate = useNavigate();

  // `actionNeeded` narrows each list server-side to rows that could need action,
  // so this reads the to-do pile, not every tenant. actionBuckets still decides.
  const hq = useQuery({
    queryKey: ["action-hospitals"],
    queryFn: async () => (await axiosInstance.get("/hospitals", { params: { actionNeeded: "true", limit: 1000 } })).data,
  });
  // Never cut silently: say so if the to-do pile outgrows one read.
  const truncated = (hq.data?.pagination?.total ?? 0) > (hq.data?.data?.length ?? 0);

  const hospitals: any[] = hq.data?.data ?? [];

  // Bucketing lives in actionNeeded.ts so counting distinct tenants across
  // overlapping buckets is covered by tests rather than by eye.
  const { suspended, overdue, incomplete, total } = actionBuckets(hospitals);

  if (hq.isLoading) {
    return (
      <PageContainer>
        <PageSkeleton />
      </PageContainer>
    );
  }

  if (hq.isError) {
    return (
      <PageContainer>
        <ErrorState
          message={apiErrorText(hq.error)}
          onRetry={() => { hq.refetch(); }}
        />
      </PageContainer>
    );
  }

  const summary = [
    { label: "Suspended", value: suspended.length, color: SEMANTIC.danger },
    { label: "Payment overdue", value: overdue.length, color: SEMANTIC.warning },
    { label: "Incomplete profiles", value: incomplete.length, color: SEMANTIC.info },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Action Needed"
        subtitle={
          total === 0
            ? "Tenants that need your attention right now."
            : `${total} tenant${total === 1 ? "" : "s"} need${total === 1 ? "s" : ""} attention. One tenant can appear under more than one heading.`
        }
      />

      <Grid container spacing={2} sx={{ mb: 3 }}>
        {summary.map((s) => (
          <Grid size={{ xs: 12, md: 4 }} key={s.label}>
            <Card sx={{ bgcolor: "background.paper", border: "1px solid", borderColor: "divider", borderRadius: 3 }}>
              <CardContent sx={{ py: 2.5 }}>
                <Typography variant="h4" fontWeight={800} sx={{ color: s.value ? s.color : "text.disabled" }}>{s.value}</Typography>
                <Typography variant="body2" sx={{ color: "text.secondary", fontWeight: 600 }}>{s.label}</Typography>
              </CardContent>
            </Card>
          </Grid>
        ))}
      </Grid>

      {truncated && (
        <Alert severity="warning" sx={{ mb: 3 }}>Only the first 1,000 tenants needing action are shown - counts may be low.</Alert>
      )}

      {total === 0 ? (
        <Paper sx={{ bgcolor: "background.paper", border: "1px solid", borderColor: "divider", borderRadius: 3, p: 6, textAlign: "center" }}>
          <CheckCircleRounded sx={{ fontSize: 56, color: SEMANTIC.success, mb: 1.5 }} />
          <Typography variant="h6" fontWeight={700} sx={{ color: "text.primary" }}>All clear</Typography>
          <Typography variant="body2" sx={{ color: "text.secondary" }}>Nothing needs attention across your tenants right now.</Typography>
        </Paper>
      ) : (
        <>
          <Section icon={<BlockRounded />} title="Suspended hospitals" color={SEMANTIC.danger} rows={suspended} renderRow={(h) => (
              <Row
                key={h.hospitalId}
                primary={h.hospitalName}
                secondary={`Code ${h.hospitalCode} · logins blocked`}
                actions={<Button size="small" variant="outlined" startIcon={<VisibilityRounded />} onClick={() => navigate(`/hospitals/${h.hospitalId}/overview`)} sx={{ textTransform: "none" }}>View</Button>}
              />
            )} />

          <Section icon={<HourglassBottomRounded />} title="Payment overdue - grace period" color={SEMANTIC.warning} rows={overdue} renderRow={(h) => (
              <Row
                key={h.hospitalId}
                primary={h.hospitalName}
                // "Suspends after the grace period" gave no way to tell a tenant
                // with a week left from one going dark tomorrow. Both the count
                // and the date, so it can be acted on or diarised.
                secondary={`Code ${h.hospitalCode} · overdue since ${formatDate(h.oldestDueDate)} · ${graceText(h.graceDaysLeft)}`}
                actions={<Button size="small" variant="outlined" startIcon={<VisibilityRounded />} onClick={() => navigate(`/hospitals/${h.hospitalId}/overview`)} sx={{ textTransform: "none" }}>View</Button>}
              />
            )} />

          <Section icon={<EditNoteRounded />} title="Incomplete hospital profiles" color={SEMANTIC.info} rows={incomplete} renderRow={(h) => (
              <Row
                key={h.hospitalId}
                primary={h.hospitalName}
                secondary="Admin hasn't completed the required profile details yet"
                actions={<Button size="small" variant="outlined" startIcon={<VisibilityRounded />} onClick={() => navigate(`/hospitals/${h.hospitalId}/overview`)} sx={{ textTransform: "none" }}>View</Button>}
              />
            )} />
        </>
      )}
    </PageContainer>
  );
}
