import { useNow } from "@/hooks/useNow";
import { useState, useCallback, useMemo } from "react";
import SearchableSelect from "@/components/form/SearchableSelect";
import { getDoctorInitials } from "@/utils/format";
import { apiGetList } from "@/api/client";
import type { QueueTokenRow, QueueAppointmentRef } from "./queue.types";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Box, Typography, Button, Paper, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, Chip, IconButton, Tooltip,
  Alert, Menu, MenuItem, alpha, InputAdornment,
  Dialog, DialogTitle, DialogContent, DialogActions, TextField,
} from "@mui/material";
import {
  MoreVertRounded, PlayArrowRounded, CheckCircleRounded,
  SkipNextRounded, CancelRounded, SyncRounded, ReceiptRounded,
  MonitorHeartRounded, LogoutRounded, FilterAltRounded,
} from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { useToast } from "@/providers/ToastContext";
import { getApiErrorMessage } from "@/utils/apiError";
import Mascot from "@/components/Mascot";
import StatusChip from "@/components/StatusChip";
import BillingModal from "./BillingModal";
import { TableRowsSkeleton } from "@/components/TableRowsSkeleton";
import VitalsModal from "./VitalsModal";
import CheckoutDialog from "@/components/reception/CheckoutDialog";
import { useSocket } from "@/hooks/useSocket";
import PageHeader from "@/components/layout/PageHeader";
import AbhaCounterChip from "./abha/AbhaCounterChip";
import { QUEUE_POLL_MS, QUEUE_LIVE_FALLBACK_MS } from "@/constants/intervals";
import { refetchUnlessFresh, isOpdQueueEvent } from "@/utils/liveRefresh";
import { SEMANTIC, NEUTRAL, BRAND } from "@/styles/accents";

// Shared cell styling for the Completed section's table.
const COMPLETED_HEAD_SX = {
  color: "text.secondary", fontWeight: 700, fontSize: "0.75rem",
  textTransform: "uppercase", letterSpacing: 0.4, borderBottom: "1px solid",
  borderColor: "rgba(16,185,129,0.15)",
} as const;
const COMPLETED_CELL_SX = { borderBottom: "1px solid", borderColor: "rgba(16,185,129,0.1)" } as const;

const fmtTime = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "-";

// How long the doctor actually spent with the patient. Only meaningful when both
// ends were stamped - a token completed without a recorded start shows "-"
// rather than a misleading 0m.
const consultDuration = (t: QueueTokenRow) => {
  if (!t.consultationStartedAt || !t.consultationEndedAt) return "-";
  const mins = Math.max(0, Math.round(
    (new Date(t.consultationEndedAt).getTime() - new Date(t.consultationStartedAt).getTime()) / 60000
  ));
  return mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`;
};

// Is the person at the desk here for the first time, back again, or on a booked
// follow-up? Colour-coded but always paired with the word, so it never depends
// on colour alone.
const VISIT_TYPE_STYLE: Record<string, { color: string; label: string }> = {
  "First visit": { color: "#ec4899", label: "First visit" },
  Repeat: { color: SEMANTIC.info, label: "Repeat" },
  "Follow-up": { color: SEMANTIC.warning, label: "Follow-up" },
  "Walk-in": { color: NEUTRAL.muted, label: "Walk-in" },
};

function VisitTypeChip({ visitType }: { visitType?: string }) {
  const meta = visitType ? VISIT_TYPE_STYLE[visitType] : undefined;
  if (!meta) return null;
  return (
    <Chip
      label={meta.label}
      size="small"
      sx={{
        height: 20, fontSize: "0.6875rem", fontWeight: 700,
        bgcolor: alpha(meta.color, 0.12), color: meta.color,
        border: `1px solid ${alpha(meta.color, 0.3)}`,
      }}
    />
  );
}


// `readOnly` renders a pure oversight view (hospital-admin Operations): the
// per-token action buttons (call, complete, recall) and the row overflow menu
// (vitals, billing, skip, cancel) are hidden, so the admin can watch the live
// queue without acting on it. Defaults keep the reception panel interactive.
export default function QueueDashboard({ readOnly = false }: { readOnly?: boolean } = {}) {
  const queryClient = useQueryClient();
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);
  const [selectedAppt, setSelectedAppt] = useState<QueueAppointmentRef | null>(null);
  const [billingDialog, setBillingDialog] = useState<{ open: boolean, appt: QueueAppointmentRef | null }>({ open: false, appt: null });
  const [vitalsDialog, setVitalsDialog] = useState<{ open: boolean, appt: QueueAppointmentRef | null }>({ open: false, appt: null });
  const [selectedStatus, setSelectedStatus] = useState<string>("");
  const [checkoutToken, setCheckoutToken] = useState<{ queueTokenId: string; appointmentId?: string | null; patientName?: string } | null>(null);

  const { data: vitalsCollector = "RECEPTIONIST" } = useQuery({
    queryKey: ['hospitalSettings', 'vitalsCollector'],
    queryFn: async () => {
      const res = await axiosInstance.get("/hospital/settings");
      // What is in force at this branch (a branch can have nurses record vitals
      // while the rest of the hospital leaves it to reception).
      const d = res.data?.data;
      return d?.effective?.vitalsCollector || d?.settings?.vitalsCollector || "RECEPTIONIST";
    },
    // Who records vitals is a hospital setting, changed rarely and by an admin.
    staleTime: 5 * 60_000,
  });

  // Real-time queue updates. A lab or radiology change never touches this
  // queue, so it is not a reason to ask again; a reconnect is, since changes
  // may have been missed while the connection was down.
  const invalidateQueue = useCallback((payload?: unknown) => {
    if (isOpdQueueEvent(payload)) queryClient.invalidateQueries({ queryKey: ['queue'] });
  }, [queryClient]);
  const { connected } = useSocket({
    QUEUE_UPDATED: invalidateQueue,
    connect: () => refetchUnlessFresh(queryClient, ['queue']),
  });

  const { data: tokens = [], isLoading: loading, error: queryError } = useQuery<QueueTokenRow[]>({
    queryKey: ['queue'],
    queryFn: async () => (await apiGetList<QueueTokenRow>("/reception/queue")).rows,
    // A safety net: every change is pushed while connected. Without the
    // connection, every 30s as before.
    refetchInterval: connected ? QUEUE_LIVE_FALLBACK_MS : QUEUE_POLL_MS,
  });

  const error = queryError ? "Failed to load queue" : null;

  /**
   * Narrow the whole board to one doctor.
   *
   * A shared desk runs several doctors' queues at once, and "who is next for
   * Dr Rao" meant reading past everyone else's patients. Applied HERE, to the
   * raw list, so every derived view below narrows with it - waiting, skipped,
   * completed, the counts and the wait-time monitor. Filtering each list
   * separately is how a filter ends up honoured in three places out of six.
   */
  const [doctorFilter, setDoctorFilter] = useState<string>("");

  // Built from the queue itself, so it only ever offers doctors who actually
  // have someone in today - a list of every doctor in the hospital would be
  // mostly dead options at a desk.
  const doctorsInQueue = useMemo(() => {
    const seen = new Map<string, string>();
    for (const t of tokens) {
      if (t.doctorId && !seen.has(t.doctorId)) seen.set(t.doctorId, t.doctorName || "Unknown");
    }
    return [...seen.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [tokens]);

  /**
   * A doctor who drops out of the queue must not leave the board stuck showing
   * nothing.
   *
   * Derived rather than corrected in an effect. Resetting the state from a
   * useEffect would render one frame of an empty board and then re-render -
   * a cascading render for a value that is a pure function of what is already
   * here. If the selected doctor is no longer in the queue, the filter simply
   * does not apply this render.
   */
  const effectiveFilter = doctorsInQueue.some((d) => d.id === doctorFilter) ? doctorFilter : "";

  const visibleTokens = useMemo(
    () => (effectiveFilter ? tokens.filter((t) => t.doctorId === effectiveFilter) : tokens),
    [tokens, effectiveFilter],
  );

  // Filters/derived stats are memoized on `visibleTokens` - this page re-renders
  // on every unrelated local-state change (menu open/close, dialog toggles), and
  // without memoization each of those re-runs 4+ full-array passes for no reason.
  const activeTokens = useMemo(
    () => visibleTokens.filter((t) => t.statusCode !== "SKIPPED" && t.statusCode !== "COMPLETED" && t.statusCode !== "CANCELLED"),
    [visibleTokens]
  );
  const skippedTokens = useMemo(() => visibleTokens.filter((t) => t.statusCode === "SKIPPED"), [visibleTokens]);
  // Finished OPD patients. The backend already returns today's COMPLETED tokens,
  // but nothing rendered them - they were filtered out of `activeTokens` and had
  // no section of their own, so a patient simply vanished from the screen once
  // seen, leaving no record of who was actually done today. Newest first, since
  // "who just finished" is the question being asked.
  const completedTokens = useMemo(
    () => visibleTokens
      .filter((t) => t.statusCode === "COMPLETED")
      .sort((a, b) => new Date(b.consultationEndedAt || b.updatedAt || 0).getTime() - new Date(a.consultationEndedAt || a.updatedAt || 0).getTime()),
    [visibleTokens]
  );

  // Today's first-vs-repeat mix across every token (not just the active ones -
  // a patient already seen still counts toward the day's mix).
  const firstVisitCount = useMemo(() => visibleTokens.filter((t) => t.visitType === "First visit").length, [visibleTokens]);
  const repeatCount = useMemo(
    () => visibleTokens.filter((t) => t.visitType === "Repeat" || t.visitType === "Follow-up").length,
    [visibleTokens],
  );

  // ── Waiting-time monitor ──────────────────────────────────────────────
  // Minutes from joining the queue until seen by the doctor (or until now if
  // still waiting). The clock ticks every 30 s by itself: while the socket is
  // up the list is refetched only on a change, and the waits stood still.
  const now = useNow(30_000);
  const isWaitingStatus = (t: QueueTokenRow) => t.statusCode === "WAITING_FOR_VITALS" || t.statusCode === "READY_FOR_DOCTOR";
  const waitMinutes = (t: QueueTokenRow) => {
    if (!t.createdAt) return 0;
    const end = t.consultationStartedAt ? new Date(t.consultationStartedAt).getTime() : now;
    return Math.max(0, Math.round((end - new Date(t.createdAt).getTime()) / 60000));
  };
  const waitColor = (m: number) => (m >= 30 ? SEMANTIC.danger : m >= 15 ? SEMANTIC.warning : SEMANTIC.success);
  const fmtWait = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`);

  const waitingTokens = useMemo(() => activeTokens.filter(isWaitingStatus), [activeTokens]);
  const { avgWait, maxWait } = useMemo(() => {
    const waits = waitingTokens.map(waitMinutes);
    return {
      avgWait: waits.length ? Math.round(waits.reduce((a: number, b: number) => a + b, 0) / waits.length) : 0,
      maxWait: waits.length ? Math.max(...waits) : 0,
    };
  }, [waitingTokens]);


  const toast = useToast();
  const actionMutation = useMutation({
    mutationFn: async ({ id, action, body }: { id: string, action: string, body?: Record<string, unknown> }) => {
      return await axiosInstance.put(`/reception/queue/${id}/${action}`, body);
    },
    onSuccess: (_res, vars) => {
      queryClient.invalidateQueries({ queryKey: ['queue'] });
      if (vars.action === "cancel") toast.success("Visit cancelled and taken off the queue");
    },
    // These failed silently: a refused cancel (fee already paid) looked like a
    // button that did nothing.
    onError: (err) => toast.error(getApiErrorMessage(err, "Could not update the queue")),
  });

  // Cancelling a token calls off the whole visit, so it is asked, not one click.
  const [cancelFor, setCancelFor] = useState<{ id: string; name?: string } | null>(null);
  const [cancelReason, setCancelReason] = useState("");

  const handleAction = async (action: 'call' | 'complete' | 'skip' | 'cancel', tokenId?: string) => {
    setAnchorEl(null);
    const idToUse = tokenId || selectedTokenId;
    if (!idToUse) return;
    if (action === "cancel") { setCancelReason(""); setCancelFor({ id: idToUse, name: selectedAppt?.patientName }); return; }
    actionMutation.mutate({ id: idToUse, action });
  };

  const handleMenuClick = (event: React.MouseEvent<HTMLElement>, token: QueueTokenRow) => {
    setAnchorEl(event.currentTarget);
    setSelectedTokenId(token.queueTokenId);
    setSelectedStatus(token.statusCode);
    setSelectedAppt({
      appointmentId: token.appointmentId,
      patientId: token.patientId,
      patientName: token.patientName,
      appointmentDate: token.createdAt
    });
  };

  const openBilling = () => {
    setAnchorEl(null);
    if (selectedAppt) {
      setBillingDialog({ open: true, appt: selectedAppt });
    }
  };

  const openVitals = () => {
    setAnchorEl(null);
    if (selectedAppt) {
      setVitalsDialog({ open: true, appt: selectedAppt });
    }
  };

  return (
    <Box>
      <PageHeader
        title="Patient Queue"
        subtitle="Monitor and manage today's patient queue"
        actions={
          <>
          {/* Patients who scanned in at the counter with their ABHA app (reception only). */}
          {!readOnly && <AbhaCounterChip />}
          {/* Only worth showing when there is more than one doctor to choose
              between - a single-doctor clinic gets a control that can only ever
              say what the screen already shows. */}
          {doctorsInQueue.length > 1 && (
            /* Searchable, because a busy morning can have more doctors in the
               queue than fit a menu - and the desk knows the name, not the
               position in the list. The waiting count moves to the option's
               second line: it used to sit inline after the name, which the
               field then had to redraw as its own value. */
            <SearchableSelect
              label="" name="doctorFilter" size="small"
              value={effectiveFilter}
              onChange={(e) => setDoctorFilter(e.target.value)}
              fullWidth={false}
              sx={{ minWidth: 210, mr: 1.5 }}
              emptyOption={{ value: "", label: `All doctors (${tokens.length})` }}
              searchPlaceholder="Search a doctor…"
              startAdornment={
                <InputAdornment position="start">
                  <FilterAltRounded fontSize="small" sx={{ color: effectiveFilter ? BRAND.action : "text.secondary" }} />
                </InputAdornment>
              }
              options={doctorsInQueue.map((d) => {
                const waiting = tokens.filter((t) => t.doctorId === d.id).length;
                return {
                  value: d.id,
                  label: d.name,
                  secondary: `${waiting} in queue`,
                };
              })}
            />
          )}
          <Button
            variant="outlined"
            startIcon={<SyncRounded />}
            onClick={invalidateQueue}
            sx={{
              color: "primary.main", borderColor: "rgba(6,182,212,0.5)", fontWeight: 600,
              "&:hover": { borderColor: BRAND.action, bgcolor: "rgba(6,182,212,0.1)" }
            }}
          >
            Refresh
          </Button>
          </>
        }
      />

      {/* Waiting-time monitor */}
      <Box sx={{ display: "flex", gap: 2, mb: 3, flexWrap: "wrap" }}>
        {[
          { label: "Patients Waiting", value: String(waitingTokens.length), color: "primary.main" },
          { label: "Avg Wait", value: fmtWait(avgWait), color: waitColor(avgWait) },
          { label: "Longest Wait", value: fmtWait(maxWait), color: waitColor(maxWait) },
          { label: "Completed Today", value: String(completedTokens.length), color: SEMANTIC.success },
          // Today's mix at a glance - the same split the OPD Visit Register
          // reports over a date range.
          { label: "First / Repeat Today", value: `${firstVisitCount} / ${repeatCount}`, color: "#ec4899" },
        ].map((s) => (
          <Paper key={s.label} elevation={0} sx={{ flex: "1 1 140px", minWidth: 140, p: 2, borderRadius: 3, border: "1px solid", borderColor: "divider", bgcolor: "background.paper" }}>
            <Typography variant="caption" sx={{ color: "text.secondary", fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.4 }}>{s.label}</Typography>
            <Typography variant="h5" sx={{ color: s.color, fontWeight: 800, mt: 0.5 }}>{s.value}</Typography>
          </Paper>
        ))}
      </Box>

      {error && <Alert severity="error" sx={{ mb: 3 }}>{error}</Alert>}
      {/* A failed action is told by its toast in words (onError above). The raw axios
          text ("Request failed with status code 409") used to sit here too, and
          stayed until the next action worked (Dec 31 audit, low). */}

      <Paper elevation={0} sx={{ borderRadius: 3, border: "1px solid", borderColor: "divider", bgcolor: "background.paper", overflow: "hidden" }}>
        <TableContainer sx={{ maxHeight: "calc(100vh - 320px)" }}>
          <Table stickyHeader>
            <TableHead>
              <TableRow>
                {["Token", "Patient", "Doctor", "Status", "Wait", "Vitals", "Quick Actions", ""].map((h, i) => (
                  <TableCell key={h} align={i >= 6 ? "right" : "left"} sx={{ color: "text.secondary", fontWeight: 700, fontSize: "0.75rem", textTransform: "uppercase", py: 2, bgcolor: "background.default", borderBottom: "1px solid", borderColor: "divider" }}>
                    {h}
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {loading && activeTokens.length === 0 ? (
                <TableRowsSkeleton rows={6} columns={8} />
              ) : activeTokens.length === 0 ? (
                <TableRow><TableCell colSpan={8} sx={{ py: 4, border: 0 }}><Mascot pose="all-caught-up" title="No patients in queue" subtitle="No active patients in the queue right now." /></TableCell></TableRow>
              ) : (
                activeTokens.map((token) => {
                  const isWaiting = token.statusCode === 'WAITING_FOR_VITALS' || token.statusCode === 'READY_FOR_DOCTOR';
                  const isInProgress = token.statusCode === 'IN_CONSULTATION';
                  return (
                    <TableRow key={token.queueTokenId} sx={{ "&:hover": { bgcolor: "background.default" } }}>
                      <TableCell sx={{ borderBottom: "1px solid", borderColor: "divider" }}>
                        <Chip 
                          label={`${getDoctorInitials(token.doctorName)}-${token.tokenNumber}`}
                          sx={{ 
                            bgcolor: token.statusColor || SEMANTIC.warning, 
                            color: "#fff", 
                            fontWeight: 800,
                            borderRadius: '8px'
                          }} 
                        />
                      </TableCell>
                      <TableCell sx={{ borderBottom: "1px solid", borderColor: "divider" }}>
                        <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, flexWrap: "wrap" }}>
                          <Typography variant="body2" sx={{ color: "text.primary", fontWeight: 600 }}>{token.patientName}</Typography>
                          <VisitTypeChip visitType={token.visitType} />
                        </Box>
                      </TableCell>
                      <TableCell sx={{ borderBottom: "1px solid", borderColor: "divider", color: "text.secondary", fontSize: "0.875rem" }}>
                        {token.doctorName}
                      </TableCell>
                      <TableCell sx={{ borderBottom: "1px solid", borderColor: "divider" }}>
                        <StatusChip label={token.statusLabel} color={token.statusColor} />
                      </TableCell>
                      {/* Wait time cell */}
                      <TableCell sx={{ borderBottom: "1px solid", borderColor: "divider" }}>
                        {(() => {
                          const m = waitMinutes(token);
                          return isWaiting ? (
                            <Chip label={fmtWait(m)} size="small" sx={{ bgcolor: `${waitColor(m)}1f`, color: waitColor(m), fontWeight: 700, fontSize: "0.75rem" }} />
                          ) : (
                            <Tooltip title="Time waited before being seen">
                              <Typography variant="caption" sx={{ color: "text.secondary" }}>{fmtWait(m)}</Typography>
                            </Tooltip>
                          );
                        })()}
                      </TableCell>
                      {/* Vitals Badge Cell */}
                      <TableCell sx={{ borderBottom: "1px solid", borderColor: "divider" }}>
                        {token.appointmentId && token.vitalsRecorded ? (
                          <Tooltip title="Vitals recorded">
                            <Chip
                              icon={<MonitorHeartRounded sx={{ fontSize: "14px !important" }} />}
                              label="Recorded"
                              size="small"
                              sx={{ bgcolor: "rgba(16,185,129,0.12)", color: SEMANTIC.success, border: "1px solid rgba(16,185,129,0.3)", fontWeight: 600, fontSize: "0.75rem" }}
                            />
                          </Tooltip>
                        ) : (
                          <Typography variant="caption" sx={{ color: "text.secondary", fontStyle: "italic" }}>Pending</Typography>
                        )}
                      </TableCell>
                      <TableCell align="right" sx={{ borderBottom: "1px solid", borderColor: "divider" }}>
                        {!readOnly && isWaiting && (
                          <Button
                            size="small" variant="contained"
                            startIcon={<PlayArrowRounded />}
                            onClick={() => handleAction('call', token.queueTokenId)}
                            sx={{ bgcolor: SEMANTIC.info, "&:hover": { bgcolor: SEMANTIC.infoDark }, textTransform: "none", mr: 1 }}
                          >
                            Call Next
                          </Button>
                        )}
                        {!readOnly && isInProgress && (
                          <Button
                            size="small" variant="contained"
                            startIcon={<CheckCircleRounded />}
                            onClick={() => handleAction('complete', token.queueTokenId)}
                            sx={{ bgcolor: SEMANTIC.success, "&:hover": { bgcolor: SEMANTIC.successDark }, textTransform: "none", mr: 1 }}
                          >
                            Complete
                          </Button>
                        )}
                      </TableCell>
                      <TableCell align="right" sx={{ borderBottom: "1px solid", borderColor: "divider" }}>
                        {!readOnly && <IconButton size="small" onClick={(e) => handleMenuClick(e, token)} sx={{ color: "text.secondary" }}>
                          <MoreVertRounded fontSize="small" />
                        </IconButton>}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Paper>

      {/* Skipped Patients Section */}
      {skippedTokens.length > 0 && (
        <Box sx={{ mt: 6 }}>
          <Typography variant="h6" sx={{ color: "text.secondary", fontWeight: 700, mb: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
            Skipped / Absent Patients
            <Chip label={skippedTokens.length} size="small" sx={{ bgcolor: 'rgba(249,115,22,0.1)', color: '#f97316', fontWeight: 800 }} />
          </Typography>
          <Paper elevation={0} sx={{ borderRadius: 3, border: "1px solid", borderColor: "rgba(249,115,22,0.2)", bgcolor: "rgba(249,115,22,0.02)", overflow: "hidden" }}>
            <TableContainer>
              <Table>
                <TableBody>
                  {skippedTokens.map((token) => (
                    <TableRow key={token.queueTokenId} sx={{ opacity: 0.85, "&:hover": { opacity: 1, bgcolor: "rgba(249,115,22,0.05)" }, transition: 'all 0.2s' }}>
                      <TableCell sx={{ borderBottom: "1px solid", borderColor: "rgba(249,115,22,0.1)", width: '10%' }}>
                        <Typography variant="body2" sx={{ fontWeight: 700, color: '#f97316' }}>{getDoctorInitials(token.doctorName)}-{token.tokenNumber}</Typography>
                      </TableCell>
                      <TableCell sx={{ borderBottom: "1px solid", borderColor: "rgba(249,115,22,0.1)", width: '30%' }}>
                        <Typography variant="body2" sx={{ color: "text.primary", fontWeight: 600 }}>{token.patientName}</Typography>
                      </TableCell>
                      <TableCell sx={{ borderBottom: "1px solid", borderColor: "rgba(249,115,22,0.1)", width: '25%', color: "text.secondary", fontSize: "0.875rem" }}>
                        {token.doctorName}
                      </TableCell>
                      <TableCell sx={{ borderBottom: "1px solid", borderColor: "rgba(249,115,22,0.1)", width: '15%' }}>
                        <Chip
                          label="Skipped" size="small"
                          sx={{ bgcolor: `rgba(249,115,22,0.1)`, color: '#f97316', border: `1px solid rgba(249,115,22,0.3)`, fontWeight: 600, fontSize: "0.75rem" }}
                        />
                      </TableCell>
                      <TableCell align="right" sx={{ borderBottom: "1px solid", borderColor: "rgba(249,115,22,0.1)", width: '15%' }}>
                        {!readOnly && <Button
                          size="small" variant="contained"
                          startIcon={<PlayArrowRounded />}
                          onClick={() => handleAction('call', token.queueTokenId)}
                          sx={{ bgcolor: SEMANTIC.info, "&:hover": { bgcolor: SEMANTIC.infoDark }, textTransform: "none", mr: 1 }}
                        >
                          Recall Patient
                        </Button>}
                      </TableCell>
                      <TableCell align="right" sx={{ borderBottom: "1px solid", borderColor: "rgba(249,115,22,0.1)", width: '5%' }}>
                        {!readOnly && <IconButton size="small" onClick={(e) => handleMenuClick(e, token)} sx={{ color: "#f97316" }}>
                          <MoreVertRounded fontSize="small" />
                        </IconButton>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Paper>
        </Box>
      )}

      {/* Completed Patients Section - today's finished OPD consultations. */}
      {completedTokens.length > 0 && (
        <Box sx={{ mt: 6 }}>
          <Typography variant="h6" sx={{ color: "text.secondary", fontWeight: 700, mb: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
            Completed Patients
            <Chip label={completedTokens.length} size="small" sx={{ bgcolor: alpha(SEMANTIC.success, 0.1), color: SEMANTIC.success, fontWeight: 800 }} />
          </Typography>
          <Paper elevation={0} sx={{ borderRadius: 3, border: "1px solid", borderColor: alpha(SEMANTIC.success, 0.2), bgcolor: alpha(SEMANTIC.success, 0.02), overflow: "hidden" }}>
            <TableContainer>
              <Table>
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ ...COMPLETED_HEAD_SX, width: '10%' }}>Token</TableCell>
                    <TableCell sx={{ ...COMPLETED_HEAD_SX, width: '28%' }}>Patient</TableCell>
                    <TableCell sx={{ ...COMPLETED_HEAD_SX, width: '24%' }}>Doctor</TableCell>
                    <TableCell sx={{ ...COMPLETED_HEAD_SX, width: '14%' }}>Consult time</TableCell>
                    <TableCell sx={{ ...COMPLETED_HEAD_SX, width: '14%' }}>Finished</TableCell>
                    <TableCell sx={{ ...COMPLETED_HEAD_SX, width: '10%' }}>Checked out</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {completedTokens.map((token) => (
                    <TableRow key={token.queueTokenId} sx={{ "&:hover": { bgcolor: alpha(SEMANTIC.success, 0.05) }, transition: 'all 0.2s' }}>
                      <TableCell sx={COMPLETED_CELL_SX}>
                        <Typography variant="body2" sx={{ fontWeight: 700, color: SEMANTIC.success }}>{getDoctorInitials(token.doctorName)}-{token.tokenNumber}</Typography>
                      </TableCell>
                      <TableCell sx={COMPLETED_CELL_SX}>
                        <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, flexWrap: "wrap" }}>
                          <Typography variant="body2" sx={{ color: "text.primary", fontWeight: 600 }}>{token.patientName}</Typography>
                          <VisitTypeChip visitType={token.visitType} />
                        </Box>
                      </TableCell>
                      <TableCell sx={{ ...COMPLETED_CELL_SX, color: "text.secondary", fontSize: "0.875rem" }}>
                        {token.doctorName}
                      </TableCell>
                      <TableCell sx={{ ...COMPLETED_CELL_SX, color: "text.secondary", fontSize: "0.875rem" }}>
                        {consultDuration(token)}
                      </TableCell>
                      <TableCell sx={{ ...COMPLETED_CELL_SX, color: "text.secondary", fontSize: "0.875rem" }}>
                        {fmtTime(token.consultationEndedAt)}
                      </TableCell>
                      <TableCell sx={COMPLETED_CELL_SX}>
                        {token.checkedOutAt ? (
                          <Chip
                            label={fmtTime(token.checkedOutAt)} size="small"
                            sx={{ bgcolor: alpha(SEMANTIC.success, 0.1), color: SEMANTIC.success, border: `1px solid ${alpha(SEMANTIC.success, 0.3)}`, fontWeight: 600, fontSize: "0.75rem" }}
                          />
                        ) : (
                          <Typography variant="caption" sx={{ color: "text.secondary" }}>Not yet</Typography>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Paper>
        </Box>
      )}

      <Menu
        anchorEl={anchorEl}
        open={Boolean(anchorEl)}
        onClose={() => setAnchorEl(null)}
        PaperProps={{ sx: { bgcolor: "background.paper", color: "text.primary", border: "1px solid", borderColor: "divider" } }}
      >
        {/* Record Vitals - only shown when hospital is configured for Receptionist vitals */}
        {vitalsCollector === "RECEPTIONIST" && selectedAppt?.appointmentId && (
          <MenuItem onClick={openVitals} sx={{ "&:hover": { bgcolor: "rgba(6,182,212,0.08)" } }}>
            <MonitorHeartRounded fontSize="small" sx={{ mr: 1.5, color: "primary.main" }} />
            {tokens.find((t) => t.appointmentId === selectedAppt.appointmentId)?.vitalsRecorded ? "Update Vitals" : "Record Vitals"}
          </MenuItem>
        )}
        {selectedAppt?.appointmentId && (
          <MenuItem onClick={openBilling} sx={{ "&:hover": { bgcolor: "action.hover" } }}>
            <ReceiptRounded fontSize="small" sx={{ mr: 1.5, color: SEMANTIC.warning }} /> Billing & Receipt
          </MenuItem>
        )}
        {["READY_FOR_DOCTOR", "IN_CONSULTATION", "PHARMACY_PENDING"].includes(selectedStatus) && (
          <MenuItem
            onClick={() => {
              setAnchorEl(null);
              // Without the guard a null id would post to /queue/null/checkout;
              // the menu is only reachable with a token selected, so this is
              // belt and braces rather than a reachable branch.
              if (!selectedTokenId) return;
              setCheckoutToken({ queueTokenId: selectedTokenId, appointmentId: selectedAppt?.appointmentId, patientName: selectedAppt?.patientName });
            }}
            sx={{ "&:hover": { bgcolor: "rgba(16,185,129,0.08)" }, color: SEMANTIC.success }}
          >
            <LogoutRounded fontSize="small" sx={{ mr: 1.5, color: SEMANTIC.success }} /> Check out
          </MenuItem>
        )}
        <MenuItem onClick={() => handleAction('skip')} sx={{ "&:hover": { bgcolor: "action.hover" } }}>
          <SkipNextRounded fontSize="small" sx={{ mr: 1.5, color: SEMANTIC.warning }} /> Skip Patient
        </MenuItem>
        <MenuItem onClick={() => handleAction('cancel')} sx={{ "&:hover": { bgcolor: "rgba(239,68,68,0.1)" }, color: SEMANTIC.danger }}>
          <CancelRounded fontSize="small" sx={{ mr: 1.5, color: SEMANTIC.danger }} /> Cancel Token
        </MenuItem>
      </Menu>

      <Dialog open={!!cancelFor} onClose={() => setCancelFor(null)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 700 }}>Cancel this visit?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>
            {cancelFor?.name ? `${cancelFor.name} comes off the queue, ` : "The patient comes off the queue, "}
            the appointment is cancelled and an unpaid fee is voided. If the fee was paid, refund it first.
          </Typography>
          <TextField
            fullWidth size="small" label="Reason (optional)" placeholder="e.g. Patient left, booked by mistake"
            value={cancelReason} onChange={(e) => setCancelReason(e.target.value)}
          />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setCancelFor(null)} sx={{ color: "text.secondary" }}>Keep</Button>
          <Button
            variant="contained" color="error" disabled={actionMutation.isPending}
            onClick={() => {
              if (!cancelFor) return;
              actionMutation.mutate({ id: cancelFor.id, action: "cancel", body: cancelReason.trim() ? { reason: cancelReason.trim() } : undefined });
              setCancelFor(null);
            }}
          >
            Cancel visit
          </Button>
        </DialogActions>
      </Dialog>

      {/* Billing Modal */}
      {billingDialog.appt?.appointmentId && (
        <BillingModal
          open={billingDialog.open}
          onClose={() => setBillingDialog({ open: false, appt: null })}
          appointmentId={billingDialog.appt.appointmentId}
          patientName={billingDialog.appt.patientName}
          appointmentDate={billingDialog.appt.appointmentDate || new Date().toISOString()}
        />
      )}

      {/* Check-out Dialog */}
      <CheckoutDialog
        open={!!checkoutToken}
        onClose={() => setCheckoutToken(null)}
        token={checkoutToken}
        onDone={() => queryClient.invalidateQueries({ queryKey: ['queue'] })}
      />

      {/* Vitals Modal */}
      {vitalsDialog.appt?.appointmentId && (
        <VitalsModal
          open={vitalsDialog.open}
          onClose={() => setVitalsDialog({ open: false, appt: null })}
          appointmentId={vitalsDialog.appt.appointmentId}
          patientId={vitalsDialog.appt.patientId ?? undefined}
          patientName={vitalsDialog.appt.patientName}
          onSaved={() => {
            queryClient.invalidateQueries({ queryKey: ['queue'] });
          }}
        />
      )}
    </Box>
  );
}
