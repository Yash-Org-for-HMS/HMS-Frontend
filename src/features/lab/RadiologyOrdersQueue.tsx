import { useState, useEffect, useRef } from "react";
import { useNavigate, useParams } from "react-router-dom";
import type { RadiologyOrderRow } from "./labOrders.types";
import type { UnbilledItem } from "@/types";
import { formatDate } from "@/utils/format";
import { BRAND } from "@/styles/accents";
import { getApiErrorMessage } from "@/utils/apiError";
import ErrorState from "@/components/ErrorState";
import { orderStatusColor, orderStatusLabel } from "@/utils/statusColors";
import { Box, Typography, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Chip, Button, Dialog, DialogTitle, DialogContent, DialogActions, TextField, MenuItem, Link, Alert, Tabs, Tab, Pagination } from "@mui/material";
import { CheckCircleRounded, EditRounded, CloudUploadRounded, AddRounded, VerifiedRounded, PrintRounded, CancelRounded } from "@mui/icons-material";
import RichTextEditor from "@/components/RichTextEditor";
import ReportText from "@/components/lab/ReportText";
import { printRadiologyReport } from "@/components/lab/printRadiologyReport";
import { toEditorHtml, editorValue, textOf } from "@/utils/reportHtml";
import HeartbeatLoader from "@/components/HeartbeatLoader";
import { axiosInstance } from "@/api/axios";
import Mascot from "@/components/Mascot";
import { ListSkeleton } from "@/components/TableRowsSkeleton";
import PointOfCarePOS from "@/components/billing/PointOfCarePOS";
import WalkInOrderDialog from "@/components/lab/WalkInOrderDialog";
import { useSocket } from "@/hooks/useSocket";
import { useQuery, keepPreviousData, useQueryClient } from "@tanstack/react-query";
import { assetUrl } from "@/utils/assetUrl";
import PageHeader from "@/components/layout/PageHeader";
import RadiologyMacroBar from "@/components/lab/RadiologyMacroBar";
import { isUrgent, priorityMeta, urgentRowSx } from "./orderPriority";
import { useTableSort } from "@/components/table/useTableSort";
import SortableHeadCell from "@/components/table/SortableHeadCell";
import { useToast } from "@/providers/ToastContext";
import { useAskReason } from "@/providers/ConfirmContext";
import { QUEUE_POLL_MS, QUEUE_LIVE_FALLBACK_MS } from "@/constants/intervals";
import { refetchUnlessFresh, queueEventConcerns } from "@/utils/liveRefresh";
import { useLabVerification } from "./useLabVerification";

// Tab index → server bucket (Today / Past / Completed / All).
const BUCKETS = ["today_pending", "past_pending", "completed", "all"];

export default function RadiologyOrdersQueue() {
  const verifies = useLabVerification();
  const toast = useToast();
  const askReason = useAskReason();
  // One scan is addressable as /lab/radiology/:id. Radiology is edited in a
  // dialog rather than on its own page, so the id opens that dialog OVER the
  // queue - which keeps the worklist behind it, and makes the URL, a refresh,
  // and the Back button all mean the same thing.
  const navigate = useNavigate();
  const { id: routeOrderId } = useParams<{ id?: string }>();
  // Land on "All" when arriving by URL: the scan being chased is usually days
  // old, so the default Today bucket would not show its row behind the dialog.
  const [tabValue, setTabValue] = useState(routeOrderId ? 3 : 0);
  const [page, setPage] = useState(1);

  // Switching tabs resets to the first page.
  useEffect(() => { setPage(1); }, [tabValue]);

  // Real-time updates: lab and radiology work, and a test or scan paid for at
  // the counter (which releases a pre-paid sample) - the list and the backlog
  // count both. An outpatient change (a check-in, vitals) touches neither. A
  // reconnect re-asks, since changes may have been missed while it was down;
  // the first connect does not, the screen has only just asked.
  const queryClient = useQueryClient();
  const { connected: live } = useSocket({
    QUEUE_UPDATED: (payload?: unknown) => {
      if (!queueEventConcerns(payload, "lab", "billing")) return;
      queryClient.invalidateQueries({ queryKey: ["radiology-orders-queue"] });
      queryClient.invalidateQueries({ queryKey: ["radiology-orders-queue-past-count"] });
    },
    connect: () => {
      refetchUnlessFresh(queryClient, ["radiology-orders-queue"]);
      refetchUnlessFresh(queryClient, ["radiology-orders-queue-past-count"]);
    },
  });

  const { data, isLoading: loading, isError, error: loadError, refetch: fetchOrders } = useQuery({
    queryKey: ["radiology-orders-queue", tabValue, page],
    queryFn: async () => {
      const res = await axiosInstance.get(`/lab/radiology-orders`, { params: { bucket: BUCKETS[tabValue], page, limit: 20 } });
      return res.data;
    },
    // A safety net while live (every order, result and payment is pushed);
    // every 30s as before while not.
    refetchInterval: live ? QUEUE_LIVE_FALLBACK_MS : QUEUE_POLL_MS,
    placeholderData: keepPreviousData,
  });
  const orders: RadiologyOrderRow[] = data?.data ?? [];

  const totalPages: number = data?.pagination?.totalPages ?? 1;

  // Scans still waiting from BEFORE today. Same reason as the lab queue: this
  // page opens on Today's Queue, so an unread scan from three days ago sat
  // behind a tab under an empty state that read "all caught up".
  const { data: pastPending } = useQuery({
    queryKey: ["radiology-orders-queue-past-count"],
    queryFn: async () => {
      const res = await axiosInstance.get(`/lab/radiology-orders`, { params: { bucket: "past_pending", page: 1, limit: 1 } });
      return res.data;
    },
    refetchInterval: live ? QUEUE_LIVE_FALLBACK_MS : QUEUE_POLL_MS,
  });
  const pastPendingCount: number = pastPending?.pagination?.total ?? 0;

  // Cancel a scan not yet started and not paid or billed (the server checks the
  // same, and keeps the reason in the audit trail). Inpatient scans are
  // cancelled from the admission.
  const handleCancel = async (order: RadiologyOrderRow) => {
    // One dialog: it states what happens and takes the reason; "Cancel scan" confirms.
    const reason = await askReason({
      title: "Cancel scan",
      message: `Cancel this ${order.scanType || "scan"} for ${order.patient?.firstName || "this patient"}? It will no longer be billable.`,
      label: "Reason for cancelling", confirmText: "Cancel scan",
    });
    if (!reason) return;
    try {
      await axiosInstance.post(`/lab/radiology-orders/${order.radiologyOrderId}/cancel`, { reason });
      toast.success("Scan cancelled");
      fetchOrders();
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Could not cancel this scan"));
    }
  };


  const [editOrder, setEditOrder] = useState<RadiologyOrderRow | null>(null);
  // The report as it opened: unchanged, the saved text goes back as it was (an
  // old plain-text report is not rewritten - or "amended" - just by being opened).
  const [notesBaseline, setNotesBaseline] = useState("");
  // Declared before applyOrder, which sets them (it was reaching forward for them).
  const [status, setStatus] = useState("PENDING");
  const [notes, setNotes] = useState("");
  const [printing, setPrinting] = useState(false);
  const [reportUrl, setReportUrl] = useState("");
  // A completed report changed (findings or file) is an amendment: needs a reason.
  const [amendReason, setAmendReason] = useState("");

  // Everything the dialog needs, set in one place - used both when a row is
  // clicked (the row is already in hand) and when arriving by URL (it is not).
  const applyOrder = (order: RadiologyOrderRow | null) => {
    setEditOrder(order);
    setStatus(order?.status || "PENDING");
    // The report opens in the formatted editor; an older plain-text report as paragraphs.
    const html = toEditorHtml(order?.radiologistNotes);
    setNotes(html);
    setNotesBaseline(html);
    setReportUrl(order?.reportUrl || "");
    setAmendReason("");
  };

  // The URL is what decides whether the dialog is open, so a refresh reopens
  // it and Back closes it. The order is taken from the loaded page when it is
  // there, and fetched by id when it is not - a scan linked from a dashboard
  // is often on a page, or in a bucket, the queue has not loaded.
  useEffect(() => {
    let cancelled = false;
    if (!routeOrderId) { applyOrder(null); return; }
    if (editOrder?.radiologyOrderId === routeOrderId) return;
    const loaded = orders.find((o) => o.radiologyOrderId === routeOrderId);
    if (loaded) { applyOrder(loaded); return; }
    (async () => {
      try {
        const res = await axiosInstance.get(`/lab/radiology-orders/${routeOrderId}`);
        if (!cancelled) applyOrder(res.data?.data ?? null);
      } catch {
        // Gone, or another tenant's id. Drop back to the plain queue rather
        // than leaving a URL that promises an order it cannot show.
        if (!cancelled) { toast.error("That radiology order could not be opened."); navigate("/lab/radiology", { replace: true }); }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeOrderId, orders]);
  const notesChanged = notes !== notesBaseline;
  const wasCompleted = (editOrder?.status || "").toUpperCase() === "COMPLETED";
  const amending = wasCompleted && (notesChanged || reportUrl !== (editOrder?.reportUrl || ""));
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showPOS, setShowPOS] = useState(false);
  const [walkInOpen, setWalkInOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Real payable amount for this scan (server-priced), so the POS shows the
  // correct figure instead of a hardcoded placeholder. /billing/unbilled is the
  // only lab-authorised price source.
  const { data: unbilledItems = [] } = useQuery({
    queryKey: ["unbilled", editOrder?.patientId],
    enabled: !!editOrder?.patientId,
    queryFn: async () => (await axiosInstance.get(`/billing/unbilled/${editOrder!.patientId}`)).data.data || [],
  });
  const posItem = unbilledItems.find((it: UnbilledItem) => it.id === editOrder?.radiologyOrderId);

  useEffect(() => {
  }, []);

  const handleEditClick = (order: RadiologyOrderRow) => {
    // Bind immediately so the dialog opens without waiting on the navigation,
    // then put the order in the URL so it can be shared, refreshed and closed
    // with Back like any other page.
    applyOrder(order);
    navigate(`/lab/radiology/${order.radiologyOrderId}`);
  };

  const handleClose = () => {
    // Closing is a navigation, so the URL never claims an order is open when
    // it is not. The effect above clears the dialog when the id goes away.
    if (routeOrderId) navigate("/lab/radiology");
    else applyOrder(null);
  };

  // Serves both the file picker (target.files) and a drag-and-drop
  // (dataTransfer.files), which is why the parameter is a union.
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement> | React.DragEvent<Element>) => {
    const file = (e.target as HTMLInputElement).files?.[0]
      || ("dataTransfer" in e ? e.dataTransfer.files?.[0] : undefined);
    if (!file || !editOrder) return;

    try {
      setUploading(true);
      const formData = new FormData();
      formData.append("file", file);
      // Replacing the file of a completed report is an amendment.
      if (wasCompleted) {
        if (amendReason.trim().length < 3) {
          toast.error("Enter the reason for amending this completed report before replacing its file.");
          return;
        }
        formData.append("amendmentReason", amendReason.trim());
      }

      const res = await axiosInstance.post(`/lab/radiology-orders/${editOrder.radiologyOrderId}/upload`, formData, {
        headers: { "Content-Type": "multipart/form-data" }
      });
      
      setReportUrl(res.data.data.reportUrl);
      setStatus("COMPLETED");
    } catch (err: unknown) {
      console.error("Failed to upload report", err);
      toast.error(getApiErrorMessage(err, "Failed to upload the file."));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleDragOver = (e: React.DragEvent) => e.preventDefault();
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    handleFileUpload(e);
  };

  // Radiologist sign-off on a completed report. Non-blocking: the report is
  // already visible to the ordering doctor; verifying flips it to "Verified".
  const handleVerify = async () => {
    if (!editOrder) return;
    try {
      setVerifying(true);
      await axiosInstance.put(`/lab/radiology-orders/${editOrder.radiologyOrderId}/verify`);
      toast.success("Report verified");
      handleClose();
      fetchOrders();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to verify report"));
    } finally {
      setVerifying(false);
    }
  };

  const handleSave = async () => {
    if (!editOrder) return;
    try {
      setSaving(true);
      await axiosInstance.put(`/lab/radiology-orders/${editOrder.radiologyOrderId}/results`, {
        status,
        radiologistNotes: notesChanged ? editorValue(notes) : (editOrder.radiologistNotes ?? ""),
        reportUrl,
        ...(amending ? { amendmentReason: amendReason.trim() } : {}),
      });
      if (amending) toast.success("Report amended. Any verification was cleared and the doctor has been notified.");
      handleClose();
      fetchOrders();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to save the report"));
    } finally {
      setSaving(false);
    }
  };

  // The printed report (hospital heading, patient block, the saved report).
  const handlePrint = async () => {
    if (!editOrder) return;
    try {
      setPrinting(true);
      await printRadiologyReport(editOrder.radiologyOrderId);
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Could not print the report"));
    } finally {
      setPrinting(false);
    }
  };
  const canPrint = !!textOf(editOrder?.radiologistNotes);

  // Bucketing (today/past × completion) is done server-side per the active tab;
  // `orders` is already the current page of the selected bucket. The table still
  // sorts the current page client-side.
  const { sorted, orderBy, order, onSort } = useTableSort(orders, {
    scanType: (o: RadiologyOrderRow) => o.scanType,
    patient: (o: RadiologyOrderRow) => `${o.patient?.firstName ?? ""} ${o.patient?.lastName ?? ""}`.trim(),
    doctor: (o: RadiologyOrderRow) => `${o.doctor?.user?.firstName ?? ""} ${o.doctor?.user?.lastName ?? ""}`.trim(),
    date: (o: RadiologyOrderRow) => (o.orderDate ? new Date(o.orderDate) : null),
    status: (o: RadiologyOrderRow) => o.status ?? "PENDING",
  });

  return (
    <Box>
      <PageHeader
        title="Radiology Orders"
        actions={
          <Button variant="contained" startIcon={<AddRounded />} onClick={() => setWalkInOpen(true)}>
            New Walk-in Order
          </Button>
        }
      />

      <Paper sx={{ mb: 3, borderBottom: 1, borderColor: "divider" }}>
        <Tabs value={tabValue} onChange={(e, newValue) => setTabValue(newValue)} variant="scrollable" scrollButtons="auto">
          <Tab label="Today's Queue" />
          <Tab
            label={
              pastPendingCount > 0 ? (
                <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                  Past Pending
                  <Chip
                    label={pastPendingCount}
                    size="small"
                    sx={{ height: 20, fontWeight: 700, bgcolor: "warning.main", color: "#fff", ".MuiChip-label": { px: 0.75 } }}
                  />
                </Box>
              ) : (
                "Past Pending"
              )
            }
          />
          <Tab label="Completed" />
          <Tab label="All Orders" />
        </Tabs>
      </Paper>

      <Paper sx={{ p: 2, borderRadius: 3 }}>
        {loading ? (
          <ListSkeleton rows={6} />
        ) : isError && orders.length === 0 ? (
          <ErrorState message={getApiErrorMessage(loadError, "The radiology queue could not be loaded.")} onRetry={() => fetchOrders()} />
        ) : orders.length === 0 ? (
          tabValue === 0 && pastPendingCount > 0 ? (
            <Mascot
              pose="nothing-here-yet"
              title="Nothing new today"
              subtitle={`${pastPendingCount} scan${pastPendingCount === 1 ? "" : "s"} from earlier days ${pastPendingCount === 1 ? "is" : "are"} still waiting.`}
              action={<Button variant="contained" onClick={() => setTabValue(1)}>Show past pending</Button>}
            />
          ) : (
            <Mascot pose="all-caught-up" title="No radiology orders" subtitle="Nothing in this list right now." />
          )
        ) : (
          <TableContainer sx={{ maxHeight: "calc(100vh - 300px)" }}>
          <Table stickyHeader>
            <TableHead>
              <TableRow>
                <SortableHeadCell label="Scan Type" sortKey="scanType" orderBy={orderBy} order={order} onSort={onSort} sx={{ fontWeight: 500, fontSize: "0.875rem", textTransform: "none", letterSpacing: "normal", py: 1, color: "text.primary" }} />
                <SortableHeadCell label="Patient" sortKey="patient" orderBy={orderBy} order={order} onSort={onSort} sx={{ fontWeight: 500, fontSize: "0.875rem", textTransform: "none", letterSpacing: "normal", py: 1, color: "text.primary" }} />
                <SortableHeadCell label="Doctor" sortKey="doctor" orderBy={orderBy} order={order} onSort={onSort} sx={{ fontWeight: 500, fontSize: "0.875rem", textTransform: "none", letterSpacing: "normal", py: 1, color: "text.primary" }} />
                <SortableHeadCell label="Date" sortKey="date" orderBy={orderBy} order={order} onSort={onSort} sx={{ fontWeight: 500, fontSize: "0.875rem", textTransform: "none", letterSpacing: "normal", py: 1, color: "text.primary" }} />
                <SortableHeadCell label="Status" sortKey="status" orderBy={orderBy} order={order} onSort={onSort} sx={{ fontWeight: 500, fontSize: "0.875rem", textTransform: "none", letterSpacing: "normal", py: 1, color: "text.primary" }} />
                <TableCell align="right">Action</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {sorted.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} sx={{ py: 3, border: 0 }}>
                    <Mascot pose="no-matches" subtitle="No orders match the selected filter." size={110} />
                  </TableCell>
                </TableRow>
              ) : sorted.map((order: RadiologyOrderRow) => (
                <TableRow key={order.radiologyOrderId} hover sx={urgentRowSx(order.priorityId)}>
                  <TableCell sx={{ fontWeight: 600 }}>
                    {order.scanType}
                    {/* The colour is never the only signal - a red edge alone is
                        invisible to anyone who cannot separate it from the row. */}
                    {isUrgent(order.priorityId) && (
                      <Chip
                        label={priorityMeta(order.priorityId)?.label}
                        size="small"
                        sx={{
                          ml: 1, height: 20, fontSize: "0.6875rem", fontWeight: 800,
                          bgcolor: priorityMeta(order.priorityId)!.color!,
                          color: "#fff",
                        }}
                      />
                    )}
                  </TableCell>
                  <TableCell>
                    {order.patient?.firstName} {order.patient?.lastName}
                    {order.admissionNumber && (
                      <Chip label={`IPD · ${order.admissionNumber}`} size="small" sx={{ ml: 1, height: 20, fontSize: "0.6875rem", fontWeight: 700, bgcolor: "rgba(8,145,178,0.12)", color: BRAND.actionDark }} />
                    )}
                  </TableCell>
                  <TableCell>{order.doctor?.user?.firstName} {order.doctor?.user?.lastName}</TableCell>
                  <TableCell>{formatDate(order.orderDate)}</TableCell>
                  <TableCell>
                    <Chip label={orderStatusLabel(order.status)} color={orderStatusColor(order.status ?? "PENDING")} size="small" />
                    {verifies && order.verified && (
                      <Chip icon={<VerifiedRounded sx={{ fontSize: "14px !important" }} />} label="Verified" size="small" color="success" variant="outlined" sx={{ ml: 0.5, height: 22 }} />
                    )}
                  </TableCell>
                  <TableCell align="right">
                    {order.status === "PENDING" && !order.admissionId && order.paymentStatus !== "PAID" && order.paymentStatus !== "BILLED" && (
                      <Button variant="text" size="small" color="error" startIcon={<CancelRounded />} onClick={() => handleCancel(order)} sx={{ mr: 1 }}>
                        Cancel
                      </Button>
                    )}
                    <Button
                      variant="outlined"
                      size="small" 
                      startIcon={<EditRounded />}
                      onClick={() => handleEditClick(order)}
                    >
                      Update
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </TableContainer>
        )}
      </Paper>

      {totalPages > 1 && (
        <Box sx={{ display: "flex", justifyContent: "center", mt: 2 }}>
          <Pagination count={totalPages} page={page} onChange={(_, v) => setPage(v)} color="primary" shape="rounded" />
        </Box>
      )}

      {/* Edit Dialog */}
      <Dialog open={!!editOrder} onClose={handleClose} maxWidth="md" fullWidth>
        <DialogTitle>Update Radiology Order</DialogTitle>
        <DialogContent dividers>
          {editOrder?.billingLockActive && (
            <Alert severity="error" sx={{ mb: 2 }}>
              Billing Lock Active: The invoice for this scan has not been paid. Processing is disabled.
            </Alert>
          )}
          {editOrder?.admissionNumber && (
            <Alert severity="info" sx={{ mb: 2 }}>
              Inpatient scan ({editOrder.admissionNumber}) - covered on the IP bill, settled at discharge. No pre-payment needed.
            </Alert>
          )}
          <Box sx={{ display: "flex", flexDirection: "column", gap: 2, mt: 1 }}>
            <Typography variant="subtitle2" color="text.secondary">Scan Type: {editOrder?.scanType}</Typography>
            <TextField
              select
              label="Status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              fullWidth
              disabled={editOrder?.billingLockActive}
              helperText={editOrder?.status === "COMPLETED" ? "A completed report can't be moved back to pending - edit the report in place." : " "}
            >
              {/* A completed report can't be un-completed (it's delivered/billed);
                  the lower options are locked to match the backend guard. */}
              <MenuItem value="PENDING" disabled={editOrder?.status === "COMPLETED"}>Pending</MenuItem>
              <MenuItem value="IN_PROGRESS" disabled={editOrder?.status === "COMPLETED"}>In Progress</MenuItem>
              <MenuItem value="COMPLETED">Completed</MenuItem>
            </TextField>
            
            <Box>
              <Typography variant="body2" sx={{ mb: 1, fontWeight: 500 }}>Upload Report (PDF/Image)</Typography>
              <Box 
                onDragOver={handleDragOver}
                onDrop={(e) => {
                  if (!editOrder?.billingLockActive) handleDrop(e);
                }}
                onClick={() => {
                  if (!editOrder?.billingLockActive) fileInputRef.current?.click();
                }}
                sx={{
                  border: "2px dashed",
                  borderColor: reportUrl ? "success.main" : "divider",
                  borderRadius: 2,
                  p: 3,
                  textAlign: "center",
                  cursor: !editOrder?.billingLockActive ? "pointer" : "not-allowed",
                  bgcolor: reportUrl ? "success.50" : "action.hover",
                  opacity: !editOrder?.billingLockActive ? 1 : 0.6,
                  transition: "all 0.2s",
                  "&:hover": { borderColor: "primary.main", bgcolor: "primary.50" }
                }}
              >
                <input 
                  type="file" 
                  hidden 
                  ref={fileInputRef} 
                  onChange={handleFileUpload}
                  accept="application/pdf,image/jpeg,image/png"
                />
                {uploading ? (
                  <HeartbeatLoader size={22} />
                ) : reportUrl ? (
                  <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 1 }}>
                    <CheckCircleRounded color="success" fontSize="large" />
                    <Typography variant="body2" color="success.main" fontWeight="600">File Uploaded Successfully</Typography>
                    <Link href={assetUrl(reportUrl)} target="_blank" underline="hover">View Uploaded File</Link>
                  </Box>
                ) : (
                  <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 1 }}>
                    <CloudUploadRounded color="action" fontSize="large" />
                    <Typography variant="body2" color="text.secondary">
                      Drag & drop a file here, or click to browse
                    </Typography>
                    <Typography variant="caption" color="text.disabled">Max size: 10MB (PDF, JPG, PNG)</Typography>
                  </Box>
                )}
              </Box>
            </Box>

            {/* The doctor's request, read-only and kept apart from the report:
                they shared one field, so the report wrote over the request and
                the doctor read their own words back as the findings. */}
            {editOrder?.clinicalNotes && (
              <Box sx={{ mt: 2, p: 1.5, borderRadius: 2, bgcolor: "action.hover" }}>
                <Typography variant="caption" sx={{ fontWeight: 700, color: "text.secondary" }}>Doctor's request</Typography>
                <Typography variant="body2" sx={{ whiteSpace: "pre-wrap" }}>{editOrder.clinicalNotes}</Typography>
              </Box>
            )}

            <Box sx={{ mt: 2 }}>
              {/* Picking a template appends it, and the same control saves the
                  report you have written as a new one - the dropdown here could
                  only ever read, and nothing in the app could write, so it had
                  nothing to list. */}
              <Box sx={{ display: "flex", justifyContent: "flex-end", mb: 1.5 }}>
                <RadiologyMacroBar
                  content={notes}
                  onApply={(m) => setNotes((prev) => (editorValue(prev) ? prev + toEditorHtml(m.content) : toEditorHtml(m.content)))}
                />
              </Box>
              <Typography variant="caption" sx={{ display: "block", color: "text.secondary", mb: 0.5 }}>Report findings - type here or paste from Word</Typography>
              {editOrder?.billingLockActive ? (
                <Box sx={{ p: 1.5, border: "1px solid", borderColor: "divider", borderRadius: 2, minHeight: 80, color: "text.secondary" }}>
                  {textOf(notes) ? <ReportText text={notes} /> : <Typography variant="body2">Collect the payment to write the report.</Typography>}
                </Box>
              ) : (
                <RichTextEditor value={notes} onChange={setNotes} placeholder="Write the findings, or pick a template above" minHeight={220} />
              )}
            {wasCompleted && (
              <TextField
                sx={{ mt: 2 }} fullWidth size="small" required={amending}
                label="Reason for amending this completed report"
                placeholder="e.g. Wrong side reported, addendum after comparison"
                helperText="Needed to change the findings or replace the file. The earlier version is kept in the audit trail; any verification is cleared and the doctor is told."
                value={amendReason} onChange={(e) => setAmendReason(e.target.value)}
                disabled={editOrder?.billingLockActive}
              />
            )}
            </Box>
          </Box>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          {!verifies ? null : editOrder?.verified ? (
            <Chip icon={<VerifiedRounded />} color="success" variant="outlined" sx={{ mr: "auto" }}
              label={`Verified${editOrder.verifiedByName ? ` · ${editOrder.verifiedByName}` : ""}`} />
          ) : editOrder?.status === "COMPLETED" && (
            <Button color="success" variant="contained" startIcon={<VerifiedRounded />} sx={{ mr: "auto" }}
              onClick={handleVerify} disabled={verifying || editOrder?.billingLockActive}>
              {verifying ? <HeartbeatLoader size={22} /> : "Verify Report"}
            </Button>
          )}
          {editOrder?.billingLockActive && (
            <Button color="success" variant="outlined" onClick={() => setShowPOS(true)}>Collect Payment</Button>
          )}
          {canPrint && (
            <Button startIcon={<PrintRounded />} onClick={handlePrint} disabled={printing || notesChanged}
              title={notesChanged ? "Save the changes first - the print shows the saved report" : "Print the report"}>
              {printing ? "Preparing..." : "Print"}
            </Button>
          )}
          <Button onClick={handleClose} color="inherit">Cancel</Button>
          <Button onClick={handleSave} variant="contained" disabled={saving || editOrder?.billingLockActive || (amending && amendReason.trim().length < 3)}>
            {saving ? <HeartbeatLoader size={22} /> : "Save Changes"}
          </Button>
        </DialogActions>
      </Dialog>

      {showPOS && editOrder && (
        <PointOfCarePOS
          open={showPOS}
          onClose={() => setShowPOS(false)}
          onSuccess={() => {
            setShowPOS(false);
            fetchOrders();
            setEditOrder({...editOrder, paymentStatus: 'PAID', billingLockActive: false});
          }}
          patientId={editOrder.patientId ?? ""}
          uhid={editOrder.patient?.uhidNumber}
          patientName={`${editOrder.patient?.firstName || ''} ${editOrder.patient?.lastName || ''}`}
          item={{
            id: editOrder.radiologyOrderId,
            type: "RADIOLOGY",
            description: posItem?.description || `Radiology Scan: ${editOrder.scanType}`,
            amount: Number(posItem?.amount ?? 0),
            taxPercent: Number(posItem?.taxPercent ?? 0),
            typedPrices: posItem?.typedPrices,
            date: editOrder.orderDate
          }}
        />
      )}

      <WalkInOrderDialog kind="radiology" open={walkInOpen} onClose={() => setWalkInOpen(false)} onCreated={() => fetchOrders()} />
    </Box>
  );
}
