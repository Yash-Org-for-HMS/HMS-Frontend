import { useEffect, useState } from "react";
import type { AdmissionRow } from "./ipd.types";
import { SEMANTIC, NEUTRAL, BRAND, alpha } from "@/styles/accents";
import { getApiErrorMessage, apiErrorText } from "@/utils/apiError";
import { formatINR } from "@/utils/format";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import {
  Box, Typography, Button, Paper, Table, TableHead, TableBody, TableRow, TableCell,
  TableContainer, Chip, TextField, InputAdornment, Tabs, Tab, Tooltip, IconButton,
  Menu, MenuItem, Pagination, Dialog, DialogTitle, DialogContent, DialogActions,
} from "@mui/material";
import {
  LocalHotelRounded, SearchRounded, SwapHorizRounded, LogoutRounded, MoreVertRounded,
  CancelRounded, SavingsRounded, UndoRounded, ReceiptLongRounded, Inventory2Rounded, PrintRounded, LoginRounded,
} from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import ErrorState from "@/components/ErrorState";
import Mascot from "@/components/Mascot";
import { TableRowsSkeleton } from "@/components/TableRowsSkeleton";
import { useToast } from "@/providers/ToastContext";
import { useAskReason } from "@/providers/ConfirmContext";
import AdmitDialog from "@/components/ipd/AdmitDialog";
import TransferDialog from "@/components/ipd/TransferDialog";
import DischargeDialog from "@/components/ipd/DischargeDialog";
import DepositDialog from "@/components/ipd/DepositDialog";
import InvoiceViewDialog from "@/components/billing/InvoiceViewDialog";
import { usePrintWindow } from "@/utils/usePrintWindow";
import StayPackageDialog from "@/components/ipd/StayPackageDialog";
import PageHeader from "@/components/layout/PageHeader";
import PatientHistoryButton from "@/components/clinical/PatientHistoryButton";
import { usePanelBase } from "@/features/ipd/panelBase";
import { useHospitalAuth } from "@/providers/HospitalAuthContext";
import { canWrite, pageOpenFor, isAdminUser } from "@/constants/roles";

// Desks whose role covers the money or the papers of a stay, not moving the
// patient (backend lib/roleCatalog fences): the server refuses them these.
import { useTableSort } from "@/components/table/useTableSort";
import SortableHeadCell from "@/components/table/SortableHeadCell";

const inr = (n: number | string) => formatINR(n, 0);

const STATUS_META: Record<string, { label: string; color: string }> = {
  ADMITTED: { label: "Admitted", color: BRAND.action },
  DISCHARGED: { label: "Discharged", color: SEMANTIC.success },
  CANCELLED: { label: "Cancelled", color: NEUTRAL.muted },
};
/**
 * The tabs, as the query each one runs.
 *
 * "To return" is not a status but the closed admissions the hospital still
 * holds money for. Its filter is server-side (see listAdmissions) because the
 * balance is summed from deposit entries rather than stored - narrowing the
 * page in the browser would drop rows and report the wrong total.
 */
const TABS: { label: string; params: Record<string, string> }[] = [
  { label: "Current", params: { status: "ADMITTED" } },
  { label: "Discharged", params: { status: "DISCHARGED" } },
  { label: "All", params: {} },
  { label: "To return", params: { pendingDeposit: "true" } },
];

/**
 * The advance still held against an admission.
 *
 * On a live admission it is a running balance; once closed it is the patient's
 * money the hospital still has. Shows the same three states the reconciliation
 * check reports - running · held for a stated reason · unexplained - so the
 * check and the ward cannot drift apart.
 */
function DepositChip({ admission }: {
  admission: { depositBalance: number | string; status: string; advanceHoldReason?: string | null; refundPending?: number | string };
}) {
  const amount = inr(admission.depositBalance);
  // A refund already asked for: the money is still held until an admin approves.
  const pending = Number(admission.refundPending || 0);
  if (pending > 0) {
    return (
      <Tooltip title={`${inr(pending)} refund is waiting for admin approval`}>
        <Chip label={pending >= Number(admission.depositBalance) ? `${amount} refund pending` : `${amount} held · ${inr(pending)} refund pending`} size="small"
          sx={{ bgcolor: alpha(SEMANTIC.info, 0.12), color: SEMANTIC.info, fontWeight: 700 }} />
      </Tooltip>
    );
  }
  const closed = admission.status === "DISCHARGED" || admission.status === "CANCELLED";
  if (!closed) {
    return <Chip label={amount} size="small" sx={{ bgcolor: alpha(BRAND.action, 0.12), color: BRAND.action, fontWeight: 700 }} />;
  }

  const reason = (admission.advanceHoldReason || "").trim();
  const tone = reason ? SEMANTIC.warning : SEMANTIC.danger;
  return (
    <Tooltip title={reason
      ? `Held after discharge - ${reason}`
      : "Held after discharge with no reason recorded. Refund it to the patient, or record why it stays."}>
      <Chip
        label={`${amount} held`}
        size="small"
        sx={{ bgcolor: alpha(tone, 0.14), color: tone, fontWeight: 700, border: `1px solid ${alpha(tone, 0.35)}` }}
      />
    </Tooltip>
  );
}

// `readOnly` renders a pure oversight view (hospital-admin Operations): the
// "Admit Patient" button and every per-row action (medicines, labs, radiology,
// surgery, transfer, discharge, collect/refund deposit, cancel) are hidden, so
// the admin can watch the ward census without acting on any admission. Defaults
// keep the IPD/reception panel fully interactive.
export default function Admissions({ readOnly = false }: { readOnly?: boolean } = {}) {
  const toast = useToast();
  const askReason = useAskReason();
  const [tab, setTab] = useState(0);
  const [search, setSearch] = useState("");
  const [admitOpen, setAdmitOpen] = useState(false);
  // Each dialog is opened for one admission row, so they all hold the same shape.
  const [transferFor, setTransferFor] = useState<AdmissionRow | null>(null);
  const { user } = useHospitalAuth();
  // What this login may do to a stay, by the server's own rules for its roles:
  // the admission desk starts a discharge but billing completes it, billing
  // does not move patients, and so on.
  const may = (method: string, action: string) => canWrite(user, method, `/api/ipd/admissions/x/${action}`);
  const movesPatients = may("POST", "initiate-discharge");
  const [dischargeFor, setDischargeFor] = useState<AdmissionRow | null>(null);
  // The bill a discharge just made, opened straight away so it can be paid and
  // printed here - by a login that also works the Billing page it comes from.
  const [billFor, setBillFor] = useState<string | null>(null);
  const takesMoney = pageOpenFor(user, "reception", "/reception/billing");
  const openPrint = usePrintWindow();
  const [depositFor, setDepositFor] = useState<{ row: AdmissionRow; mode: "collect" | "refund" } | null>(null);
  const [menu, setMenu] = useState<{ anchor: HTMLElement | null; row: AdmissionRow | null }>({ anchor: null, row: null });
  const basePath = usePanelBase();

  const tabParams = TABS[tab].params;
  const tabKey = TABS[tab].label;
  const isReturnTab = Boolean(tabParams.pendingDeposit);
  const [page, setPage] = useState(1);
  const debouncedSearch = useDebouncedValue(search.trim(), 350);
  // Search + tab drive a fresh first page (server-side search & paging).
  useEffect(() => { setPage(1); }, [debouncedSearch, tabKey]);

  const { data: resp, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["ipd-admissions", tabKey, debouncedSearch, page],
    queryFn: async () =>
      (await axiosInstance.get("/ipd/admissions", {
        params: { ...tabParams, search: debouncedSearch || undefined, page, limit: 20 },
      })).data,
    placeholderData: keepPreviousData,
  });

  // How much is waiting to go back, and to how many people - read once for the
  // tab's badge so the number is visible without opening it.
  const { data: owedResp } = useQuery({
    queryKey: ["ipd-admissions-to-return"],
    queryFn: async () =>
      (await axiosInstance.get("/ipd/admissions", { params: { pendingDeposit: "true", limit: 1 } })).data,
    refetchOnWindowFocus: true,
  });
  // Only the two fields the badge and summary read, so the split between
  // "no reason recorded" and "deliberately held" stays type-checked.
  const owedRows: { depositBalance: number | string; advanceHoldReason?: string | null; refundPending?: number | string }[] = owedResp?.data || [];
  // The server's summary covers every such stay; one page of 100 under-reported
  // past that (Dec 31 audit, low). The page is the fallback for an older server.
  const owedSummary = owedResp?.summary as { admissions: number; totalHeld: string; unexplained: number; held: number; requested: number } | undefined;
  const owedCount = owedSummary?.admissions ?? owedRows.length;
  const owedTotal = owedSummary ? Number(owedSummary.totalHeld) : owedRows.reduce((t, a) => t + Number(a.depositBalance || 0), 0);
  const admissions: AdmissionRow[] = resp?.data || [];
  const meta = resp?.meta as { total: number; totalPages: number } | undefined;

  // Client-side sort of the current page (server owns filtering + paging).
  const { sorted, orderBy, order, onSort } = useTableSort(admissions, {
    patient: (a) => a.patientName,
    ipd: (a) => a.admissionNumber,
    diagnosis: (a) => a.admittingDiagnosis,
    bed: (a) => a.bed?.label,
    doctor: (a) => a.doctorName,
    days: (a) => (a.days != null ? Number(a.days) : null),
    deposit: (a) => Number(a.depositBalance || 0),
    status: (a) => (STATUS_META[a.status]?.label ?? a.status),
  });

  const act = async (row: AdmissionRow, path: string, ok: string, body?: Record<string, unknown>) => {
    setMenu({ anchor: null, row: null });
    try {
      if (body) await axiosInstance.put(`/ipd/admissions/${row.admissionId}/${path}`, body);
      else await axiosInstance.post(`/ipd/admissions/${row.admissionId}/${path}`);
      toast.success(ok);
      refetch();
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Couldn't update the admission"));
    }
  };
  const [payerFor, setPayerFor] = useState<AdmissionRow | null>(null);
  const [packageFor, setPackageFor] = useState<AdmissionRow | null>(null);
  // "Use deposit on bill" asks first: it moves money onto the bill.
  const [applyFor, setApplyFor] = useState<AdmissionRow | null>(null);
  const [applying, setApplying] = useState(false);

  const cancel = async (row: AdmissionRow) => {
    setMenu({ anchor: null, row: null });
    // Cancelling is for an admission entered in error - a real stay is discharged.
    const reason = await askReason({
      title: `Cancel admission - ${row.patientName}`,
      message: "Only for an admission made by mistake. The bed is freed and nothing is billed. A stay over a day old, or with visits, tests or charges, must be discharged instead.",
      label: "Why is it being cancelled?",
      confirmText: "Cancel admission",
    });
    if (!reason) return;
    try {
      await axiosInstance.post(`/ipd/admissions/${row.admissionId}/cancel`, { reason });
      toast.success("Admission cancelled");
      refetch();
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Failed to cancel"));
    }
  };

  // Admin only (the server's rule too): undo a completed discharge for a patient
  // discharged by mistake who is still in the ward.
  const reopen = async (row: AdmissionRow) => {
    const reason = await askReason({
      title: `Reopen stay - ${row.patientName}`,
      message: "Only for a patient discharged by mistake who is still in the ward. They go back to their bed as admitted, the discharge bill is cancelled (kept on record with your reason) and the advance it used goes back to the stay. The bill is made again at the next discharge, so enter any extra charges, price changes or discounts again then. Not possible if money was collected on the bill, it is with an insurer, the patient was admitted again, or the bed now has another patient.",
      label: "Why is the discharge being reopened?",
      confirmText: "Reopen stay",
    });
    if (!reason) return;
    // Say something at once: the prompt closes and the reopen takes a moment.
    toast.info(`Reopening the stay of ${row.patientName}...`);
    try {
      const r = (await axiosInstance.post(`/ipd/admissions/${row.admissionId}/reopen`, { reason })).data.data;
      const back = Number(r.advanceReturned || 0);
      toast.success(`Stay reopened${r.cancelledInvoiceNumber ? ` - bill ${r.cancelledInvoiceNumber} cancelled` : ""}${back > 0 ? `, ${inr(back)} advance back on the stay` : ""}`);
      refetch();
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Couldn't reopen the stay"));
    }
  };

  return (
    <Box>
      <PageHeader
        title="Admissions"
        subtitle="In-patient admissions, transfers, and discharges"
        actions={
          readOnly ? undefined : (
          <Button variant="contained" startIcon={<LocalHotelRounded />} onClick={() => setAdmitOpen(true)}
            sx={{ fontWeight: 600, textTransform: "none", borderRadius: 2 }}>
            Admit Patient
          </Button>
          )
        }
      />

      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 2, mb: 2 }}>
        <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ "& .MuiTab-root": { textTransform: "none", fontWeight: 600 }, "& .Mui-selected": { color: "#7c3aed !important" }, "& .MuiTabs-indicator": { bgcolor: BRAND.action } }}>
          {TABS.map((t) => (
            <Tab
              key={t.label}
              label={
                // The count rides on the tab so money waiting to go back is
                // visible without opening it - the whole failure this fixes was
                // that nobody had a reason to look.
                t.params.pendingDeposit && owedCount ? (
                  <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                    {t.label}
                    <Chip label={owedCount} size="small" sx={{ height: 18, fontSize: "0.6875rem", fontWeight: 700, bgcolor: alpha(SEMANTIC.warning, 0.16), color: SEMANTIC.warning }} />
                  </Box>
                ) : t.label
              }
            />
          ))}
        </Tabs>
        <TextField placeholder="Search patient, IPD#, diagnosis…" value={search} onChange={(e) => setSearch(e.target.value)} size="small"
          InputProps={{ startAdornment: (<InputAdornment position="start"><SearchRounded sx={{ color: "text.secondary", fontSize: 20 }} /></InputAdornment>) }} sx={{ minWidth: 340 }} />
      </Box>

      {/* What the tab is for, and what it adds up to. Split by whether a reason
          was given at discharge, because only one of the two is an oversight. */}
      {isReturnTab && owedCount > 0 && (
        <Paper elevation={0} sx={{
          borderRadius: 3, border: "1px solid", borderColor: alpha(SEMANTIC.warning, 0.35),
          bgcolor: alpha(SEMANTIC.warning, 0.07), px: 2.5, py: 1.75, mb: 2,
          display: "flex", alignItems: "center", gap: 3, flexWrap: "wrap",
        }}>
          <Box>
            <Typography variant="h6" sx={{ fontWeight: 800, color: SEMANTIC.warning, lineHeight: 1.2 }}>{inr(owedTotal)}</Typography>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              still held across {owedCount} closed admission{owedCount === 1 ? "" : "s"}
            </Typography>
          </Box>
          <Box sx={{ display: "flex", gap: 2.5, flexWrap: "wrap" }}>
            {(() => {
              // A refund already asked for is being dealt with - not "no reason recorded".
              const requested = owedSummary?.requested ?? owedRows.filter((a) => Number(a.refundPending || 0) > 0).length;
              const unexplained = owedSummary?.unexplained ?? owedRows.filter((a) => !(Number(a.refundPending || 0) > 0) && !(a.advanceHoldReason || "").trim()).length;
              const held = owedSummary?.held ?? owedRows.length - unexplained - requested;
              return (
                <>
                  <Typography variant="body2" sx={{ color: "text.secondary" }}>
                    <b style={{ color: SEMANTIC.danger }}>{unexplained}</b> with no reason recorded
                  </Typography>
                  <Typography variant="body2" sx={{ color: "text.secondary" }}>
                    <b>{held}</b> deliberately held
                  </Typography>
                  {requested > 0 && (
                    <Typography variant="body2" sx={{ color: "text.secondary" }}>
                      <b style={{ color: SEMANTIC.info }}>{requested}</b> refund requested, awaiting approval
                    </Typography>
                  )}
                </>
              );
            })()}
          </Box>
          <Typography variant="caption" sx={{ color: "text.secondary", ml: "auto" }}>
            Use the ↩ action on a row to return it to the patient.
          </Typography>
        </Paper>
      )}

      <Paper elevation={0} sx={{ borderRadius: 3, border: "1px solid", borderColor: "divider", overflow: "hidden" }}>
        <TableContainer sx={{ maxHeight: "calc(100vh - 300px)" }}>
          <Table stickyHeader>
            <TableHead>
              <TableRow>
                <SortableHeadCell label="Patient" sortKey="patient" orderBy={orderBy} order={order} onSort={onSort} />
                <SortableHeadCell label="Bed" sortKey="bed" orderBy={orderBy} order={order} onSort={onSort} />
                <SortableHeadCell label="Doctor · Diagnosis" sortKey="doctor" orderBy={orderBy} order={order} onSort={onSort} />
                <SortableHeadCell label="Stay" sortKey="days" orderBy={orderBy} order={order} onSort={onSort} />
                <SortableHeadCell label="Deposit" sortKey="deposit" orderBy={orderBy} order={order} onSort={onSort} align="right" />
                {/* Pinned right: on a narrow screen the actions stay in view. */}
                <TableCell align="right" sx={{ color: "text.secondary", fontWeight: 700, fontSize: "0.75rem", textTransform: "uppercase", py: 2, bgcolor: "background.default", position: "sticky", right: 0, zIndex: 3 }}>Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {isLoading ? (
                <TableRowsSkeleton rows={6} columns={6} />
              ) : isError ? (
                <TableRow><TableCell colSpan={6} sx={{ py: 4, border: 0 }}><ErrorState message={apiErrorText(error)} onRetry={() => refetch()} /></TableCell></TableRow>
              ) : sorted.length === 0 ? (
                <TableRow><TableCell colSpan={6} sx={{ py: 4, border: 0 }}><Mascot pose="no-matches" title="No admissions" subtitle="No admission matches this view or search." /></TableCell></TableRow>
              ) : sorted.map((a) => {
                const sm = STATUS_META[a.status] || { label: a.status, color: NEUTRAL.muted };
                return (
                  <TableRow key={a.admissionId} hover sx={{ "& td": { py: 1.25, whiteSpace: "nowrap" } }}>
                    <TableCell sx={{ minWidth: 190 }}>
                      {/* Status beside the name. "Admitted" is the norm, so only what differs shows. */}
                      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, "& .MuiChip-root": { height: 20, fontSize: "0.7rem" } }}>
                        <Typography variant="body2" sx={{ fontWeight: 700, color: "text.primary", mr: 0.5 }}>{a.patientName}</Typography>
                        {a.dischargeDisposition === "TRANSFERRED"
                          ? <Chip label="Transferred out" size="small" sx={{ bgcolor: `${BRAND.action}1f`, color: BRAND.action, fontWeight: 700 }} />
                          : a.status !== "ADMITTED" && <Chip label={sm.label} size="small" sx={{ bgcolor: `${sm.color}22`, color: sm.color, fontWeight: 700 }} />}
                        {a.transferredFromAdmissionId && (
                          <Chip label="Transferred in" size="small" variant="outlined" sx={{ fontWeight: 600, color: BRAND.action, borderColor: `${BRAND.action}66` }} />
                        )}
                        {a.status === "ADMITTED" && a.dischargeInitiatedAt && (
                          <Chip label="Discharge started" size="small" sx={{ bgcolor: `${SEMANTIC.warning}22`, color: SEMANTIC.warning, fontWeight: 700 }} />
                        )}
                        {a.payerType && a.payerType !== "CASH" && (
                          <Chip label={PAYER_LABEL[a.payerType] ?? a.payerType} size="small" variant="outlined" sx={{ fontWeight: 600 }} />
                        )}
                      </Box>
                      <Typography variant="caption" sx={{ color: "text.secondary", display: "block" }}>
                        {a.uhid}{a.admissionNumber ? <> · <Box component="span" sx={{ fontFamily: "monospace" }}>{a.admissionNumber}</Box></> : null}
                      </Typography>
                    </TableCell>
                    <TableCell sx={{ minWidth: 150 }}>
                      {a.bed ? (
                        <>
                          <Typography variant="body2" sx={{ color: "text.primary", fontWeight: 600 }}>{a.bed.wardName || a.bed.label}</Typography>
                          {a.bed.wardName && (
                            <Typography variant="caption" sx={{ color: "text.secondary", display: "block" }}>
                              {[a.bed.roomNumber && `Room ${a.bed.roomNumber}`, a.bed.bedNumber && `Bed ${a.bed.bedNumber}`].filter(Boolean).join(" · ")}
                            </Typography>
                          )}
                        </>
                      ) : <Typography variant="body2" sx={{ color: "text.disabled" }}>-</Typography>}
                      {/* An insured stay in a room above its policy's room-rent limit. */}
                      {a.roomOverLimit && (
                        <Tooltip title={`The policy pays up to ${inr(a.roomOverLimit.limit)} a day for the room. The insurer may cut the claim.`}>
                          <Typography variant="caption" sx={{ color: SEMANTIC.warningDark, fontWeight: 700, display: "block" }}>
                            {inr(a.roomOverLimit.rent)}/day · over policy limit
                          </Typography>
                        </Tooltip>
                      )}
                    </TableCell>
                    <TableCell sx={{ maxWidth: 200 }}>
                      <Typography variant="body2" sx={{ color: "text.primary" }}>{a.doctorName || "-"}</Typography>
                      <Tooltip title={a.admittingDiagnosis || ""}>
                        <Typography variant="caption" sx={{ color: "text.secondary", display: "block", overflow: "hidden", textOverflow: "ellipsis" }}>{a.admittingDiagnosis || "No diagnosis recorded"}</Typography>
                      </Tooltip>
                    </TableCell>
                    <TableCell>
                      <Typography variant="body2" sx={{ color: "text.primary", fontWeight: 600 }}>{a.days != null ? `Day ${a.days}` : "-"}</Typography>
                      {a.admissionDate && (
                        <Typography variant="caption" sx={{ color: "text.secondary", display: "block" }}>
                          since {new Date(a.admissionDate).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell align="right">
                      {Number(a.depositBalance) > 0
                        ? <DepositChip admission={a} />
                        : <Typography variant="caption" sx={{ color: "text.disabled" }}>-</Typography>}
                    </TableCell>
                    <TableCell align="right" sx={{ position: "sticky", right: 0, bgcolor: "background.paper", zIndex: 1, boxShadow: (t) => `-8px 0 8px -8px ${t.palette.divider}` }}>
                      {/* Not gated on readOnly: reading a history is not an
                          action on the patient, and an oversight panel needs it
                          as much as the ward does. */}
                      <PatientHistoryButton variant="icon" patientId={a.patientId}
                        patientName={a.patientName} uhid={a.uhid}
                        profilePath={`${basePath}/patients/${a.patientId}`} />
                      {!readOnly && a.status === "ADMITTED" && (
                        <>
                          {may("POST", "transfer") && <Tooltip title="Transfer bed"><IconButton size="small" onClick={() => setTransferFor(a)} sx={{ color: "text.secondary", "&:hover": { color: BRAND.action } }}><SwapHorizRounded fontSize="small" /></IconButton></Tooltip>}
                          {may("POST", "discharge") && <Tooltip title="Discharge"><IconButton size="small" onClick={() => setDischargeFor(a)} sx={{ color: "text.secondary", "&:hover": { color: SEMANTIC.danger } }}><LogoutRounded fontSize="small" /></IconButton></Tooltip>}
                        </>
                      )}
                      {/* An admin's action, so also on the admin's read-only oversight list. */}
                      {a.status === "DISCHARGED" && isAdminUser(user) && (
                        <Tooltip title="Reopen stay - discharged by mistake, still in the ward">
                          <IconButton size="small" onClick={() => reopen(a)} sx={{ color: "text.secondary", "&:hover": { color: SEMANTIC.warning } }}><LoginRounded fontSize="small" /></IconButton>
                        </Tooltip>
                      )}
                      {/* An advance kept aside at discharge (an insured stay's, until the payer
                          settles): put it toward what the bill still owes. The server caps it at
                          the smaller of the advance and the bill's balance. */}
                      {!readOnly && a.status === "DISCHARGED" && Number(a.depositBalance) > 0 && may("POST", "apply-deposit") && (
                        <Tooltip title={`Use the deposit (${inr(a.depositBalance)}) on the discharge bill - pays what the bill still owes`}>
                          <IconButton size="small" onClick={() => setApplyFor(a)} sx={{ color: "#8b5cf6", "&:hover": { color: "#7c3aed" } }}><ReceiptLongRounded fontSize="small" /></IconButton>
                        </Tooltip>
                      )}
                      {!readOnly && Number(a.depositBalance) - Number(a.refundPending || 0) > 0 && may("POST", "deposit/refund") && (
                        <Tooltip title={`Refund deposit (${inr(a.depositBalance)})`}>
                          <IconButton size="small" onClick={() => setDepositFor({ row: a, mode: "refund" })} sx={{ color: "#8b5cf6", "&:hover": { color: "#7c3aed" } }}><UndoRounded fontSize="small" /></IconButton>
                        </Tooltip>
                      )}
                      {!readOnly && a.status === "ADMITTED" && (
                        <IconButton size="small" onClick={(e) => setMenu({ anchor: e.currentTarget, row: a })} sx={{ color: "text.secondary" }}><MoreVertRounded fontSize="small" /></IconButton>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
        {meta && meta.totalPages > 1 && (
          <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", px: 2, py: 1.5, borderTop: "1px solid", borderColor: "divider" }}>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>{meta.total} admission{meta.total === 1 ? "" : "s"}</Typography>
            <Pagination count={meta.totalPages} page={page} onChange={(_, v) => setPage(v)} color="primary" shape="rounded" size="small" />
          </Box>
        )}
      </Paper>

      <Menu anchorEl={menu.anchor} open={Boolean(menu.anchor)} onClose={() => setMenu({ anchor: null, row: null })}>
        {menu.row?.status === "ADMITTED" && may("POST", "deposit") && (
          <MenuItem onClick={() => { const r = menu.row; if (!r) return; setMenu({ anchor: null, row: null }); setDepositFor({ row: r, mode: "collect" }); }}>
            <SavingsRounded fontSize="small" sx={{ mr: 1, color: BRAND.action }} /> Collect deposit
          </MenuItem>
        )}
        {/* The stay's charges so far. The final bill is made only at discharge;
            money taken during the stay goes in as deposit. */}
        {menu.row?.status === "ADMITTED" && (
          <MenuItem onClick={() => { const r = menu.row; if (!r) return; setMenu({ anchor: null, row: null }); openPrint(`/reception/ipd/admissions/${r.admissionId}/interim-bill/print`); }}>
            <PrintRounded fontSize="small" sx={{ mr: 1 }} /> Interim bill
          </MenuItem>
        )}
        {/* The discharge summary the doctor wrote, with the stay's facts - for the
            patient to take home and for an insurance claim. */}
        {menu.row && (
          <MenuItem onClick={() => { const r = menu.row; if (!r) return; setMenu({ anchor: null, row: null }); openPrint(`/reception/ipd/admissions/${r.admissionId}/discharge-summary/print`); }}>
            <PrintRounded fontSize="small" sx={{ mr: 1 }} /> Discharge summary
          </MenuItem>
        )}
        {/* The first step of leaving (workbook bed lifecycle): the bed reads
            "discharge initiated" so the desk can plan the next patient, while
            billing and paperwork are finished. */}
        {movesPatients && menu.row?.status === "ADMITTED" && !menu.row.dischargeInitiatedAt && (
          <MenuItem onClick={() => { if (menu.row) act(menu.row, "initiate-discharge", "Discharge started - the bed shows as freeing up"); }}>
            <LogoutRounded fontSize="small" sx={{ mr: 1, color: SEMANTIC.warning }} /> Start discharge
          </MenuItem>
        )}
        {movesPatients && menu.row?.status === "ADMITTED" && menu.row.dischargeInitiatedAt && (
          <MenuItem onClick={() => { if (menu.row) act(menu.row, "undo-discharge", "Discharge postponed"); }}>
            <UndoRounded fontSize="small" sx={{ mr: 1 }} /> Undo discharge start
          </MenuItem>
        )}
        {menu.row?.status === "ADMITTED" && may("PUT", "payer-type") && (
          <MenuItem onClick={() => { const r = menu.row; setMenu({ anchor: null, row: null }); setPayerFor(r); }}>
            <SavingsRounded fontSize="small" sx={{ mr: 1 }} /> Payer: {PAYER_LABEL[menu.row.payerType ?? "CASH"] ?? "Cash"}…
          </MenuItem>
        )}
        {menu.row?.status === "ADMITTED" && may("POST", "package") && (
          <MenuItem onClick={() => { const r = menu.row; setMenu({ anchor: null, row: null }); setPackageFor(r); }}>
            <Inventory2Rounded fontSize="small" sx={{ mr: 1, color: "#7C3AED" }} /> Package…
          </MenuItem>
        )}
        {menu.row?.status === "ADMITTED" && (
          may("POST", "cancel") && <MenuItem onClick={() => { if (menu.row) cancel(menu.row); }} sx={{ color: SEMANTIC.danger }}><CancelRounded fontSize="small" sx={{ mr: 1 }} /> Cancel admission</MenuItem>
        )}
      </Menu>

      {payerFor && (
        <PayerDialog current={payerFor.payerType ?? "CASH"} onClose={() => setPayerFor(null)}
          onSave={(payerType, reason) => { const r = payerFor; setPayerFor(null); act(r, "payer-type", "Payer type changed", { payerType, ...(reason ? { reason } : {}) }); }} />
      )}
      {admitOpen && <AdmitDialog open={admitOpen} onClose={() => setAdmitOpen(false)} onAdmitted={() => { setAdmitOpen(false); refetch(); }} />}
      {transferFor && <TransferDialog open admission={transferFor} onClose={() => setTransferFor(null)} onDone={() => { setTransferFor(null); refetch(); }} />}
      {packageFor && <StayPackageDialog admissionId={packageFor.admissionId} patientName={packageFor.patientName} canManage={may("POST", "package")} onClose={() => setPackageFor(null)} />}
      {dischargeFor && <DischargeDialog open admissionId={dischargeFor.admissionId} onClose={() => setDischargeFor(null)} onDone={(invoiceId) => { setDischargeFor(null); refetch(); if (invoiceId && takesMoney) setBillFor(invoiceId); }} />}
      {billFor && <InvoiceViewDialog open invoiceId={billFor} onClose={() => setBillFor(null)} onChanged={refetch} />}
      {applyFor && (
        <Dialog open onClose={applying ? undefined : () => setApplyFor(null)} maxWidth="xs" fullWidth>
          <DialogTitle>Use the deposit on the bill?</DialogTitle>
          <DialogContent dividers>
            <Typography variant="body2" sx={{ mb: 1.5 }}>
              {applyFor.patientName} has {inr(applyFor.depositBalance)} of deposit held.
            </Typography>
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
              It pays what the discharge bill still owes, up to the deposit - never more than the bill. Anything left stays held and can then be refunded.
            </Typography>
          </DialogContent>
          <DialogActions sx={{ p: 2 }}>
            <Button color="inherit" onClick={() => setApplyFor(null)} disabled={applying}>Cancel</Button>
            <Button variant="contained" disabled={applying}
              onClick={async () => {
                setApplying(true);
                try {
                  const r = await axiosInstance.post(`/ipd/admissions/${applyFor.admissionId}/apply-deposit`, {});
                  const d = r.data?.data;
                  toast.success(`${inr(d?.applied)} of the deposit used on bill ${d?.invoiceNumber ?? ""}`.trim() + (Number(d?.depositBalance) > 0 ? ` - ${inr(d.depositBalance)} still held to refund` : ""));
                  refetch();
                } catch (err: unknown) {
                  toast.error(getApiErrorMessage(err, "Couldn't use the deposit"));
                } finally { setApplying(false); setApplyFor(null); }
              }}>
              {applying ? "Using…" : "Use deposit"}
            </Button>
          </DialogActions>
        </Dialog>
      )}
      {depositFor && <DepositDialog open mode={depositFor.mode} admission={depositFor.row} onClose={() => setDepositFor(null)} onDone={() => { setDepositFor(null); refetch(); }} />}
    </Box>
  );
}

const PAYER_LABEL: Record<string, string> = { CASH: "Cash", INSURANCE: "Insurance", CORPORATE: "Corporate", GOVT_SCHEME: "Govt scheme" };

/** Which bed tariff prices the stay. Every day of it is priced with this at discharge. */
function PayerDialog({ current, onClose, onSave }: { current: string; onClose: () => void; onSave: (payerType: string, reason?: string) => void }) {
  const [v, setV] = useState(current);
  const [reason, setReason] = useState("");
  // Making an insured stay self-pay changes who pays the bill - the server asks why.
  const needsReason = v === "CASH" && (current === "INSURANCE" || current === "GOVT_SCHEME");
  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Who pays for this stay?</DialogTitle>
      <DialogContent dividers>
        <TextField select fullWidth label="Payer type" value={v} onChange={(e) => setV(e.target.value)}
          helperText="Picks the bed tariff. The discharge bill prices every day of the stay with it; with no tariff for this payer, the cash tariff applies.">
          <MenuItem value="CASH">Cash / self-pay</MenuItem>
          <MenuItem value="INSURANCE">Insurance (TPA / insurer)</MenuItem>
          <MenuItem value="CORPORATE">Corporate</MenuItem>
          <MenuItem value="GOVT_SCHEME">Government scheme</MenuItem>
        </TextField>
        {needsReason && (
          <TextField fullWidth required label="Reason for self-pay" value={reason} onChange={(e) => setReason(e.target.value)}
            sx={{ mt: 2 }} inputProps={{ maxLength: 300 }} placeholder="e.g. policy not active, patient chose to pay" />
        )}
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button onClick={onClose} color="inherit">Cancel</Button>
        <Button variant="contained" disabled={v === current || (needsReason && !reason.trim())} onClick={() => onSave(v, needsReason ? reason.trim() : undefined)}>Save</Button>
      </DialogActions>
    </Dialog>
  );
}
