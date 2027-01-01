import { formatINR } from "@/utils/format";
import { useState } from "react";
import {
  Box, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow,
  Typography, Button, Chip, Dialog, DialogTitle, DialogContent, DialogActions, TextField, Stack, Pagination, Tooltip, MenuItem,
} from "@mui/material";
import { useHospitalAuth } from "@/providers/HospitalAuthContext";
import { CheckCircleRounded, CancelRounded } from "@mui/icons-material";
import PageHeader from "@/components/layout/PageHeader";
import { TableRowsSkeleton } from "@/components/TableRowsSkeleton";
import ErrorState from "@/components/ErrorState";
import Mascot from "@/components/Mascot";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { axiosInstance } from "@/api/axios";
import { getApiErrorMessage } from "@/utils/apiError";
import { useToast } from "@/providers/ToastContext";
import { SEMANTIC, BRAND } from "@/styles/accents";
import RefundReceiptDialog from "@/components/billing/RefundReceiptDialog";
import DepositRefundApprovals from "./DepositRefundApprovals";
import VoidApprovals, { WriteOffList, type WriteOffLine } from "./VoidApprovals";

/**
 * Refunds waiting on an administrator.
 *
 * A refund at or above the hospital's approval threshold returns no money when
 * the desk raises it - it lands here first. So does any refund of the IPD
 * advance applied to a bill, whatever the amount, and any refund that voids a
 * bill with a medicine not returned (approving writes it off). Until someone acts on this page the
 * patient has not been paid, so an empty queue is the healthy state and a
 * growing one is a backlog of people owed money.
 *
 * Raising and approving are deliberately different roles: a threshold the same
 * person can approve is not a control.
 */
interface PendingRefund {
  refundId: string;
  refundAmount: string;
  refundReason?: string | null;
  referenceNumber?: string | null;
  refundMethod?: string | null;
  raisedBy?: string | null;
  raisedById?: string | null;
  raisedAt?: string | null;
  invoiceId: string;
  invoiceNumber: string;
  patientName?: string | null;
  uhidNumber?: string | null;
  /** Approving this also voids the bill and frees its services to be re-billed. */
  voidInvoice?: boolean;
  /** Money out of the IPD advance applied to the bill - always for approval. */
  fromAdvance?: boolean;
  /** Medicines not returned, written off when this is approved. */
  writeOffs?: WriteOffLine[];
}

// The shared formatter, not a copy of it (Dec 31 audit, low).
const inr = (v: unknown) => formatINR(v as number | string | null | undefined);

const when = (d?: string | null) =>
  d ? new Date(d).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "-";

export default function RefundApprovals() {
  const toast = useToast();
  const { user } = useHospitalAuth();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<PendingRefund | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  // Set the moment an approval succeeds: the money has gone back, so the
  // receipt is the next thing the desk needs.
  const [receiptFor, setReceiptFor] = useState<string | null>(null);

  const [page, setPage] = useState(1);
  const { data, isLoading: loading, isPlaceholderData, isError, error, refetch } = useQuery<{ rows: PendingRefund[]; count: number; totalAmount: number; totalPages: number }>({
    queryKey: ["refund-approvals", page],
    queryFn: async () => {
      const body = (await axiosInstance.get("/reception/billing/refunds/pending", { params: { page, limit: 20 } })).data;
      const rows: PendingRefund[] = body?.data ?? [];
      return {
        rows,
        count: body?.pagination?.total ?? rows.length,
        totalAmount: Number(body?.totalAmount ?? 0),
        totalPages: body?.pagination?.totalPages ?? 1,
      };
    },
    placeholderData: keepPreviousData,
  });
  const rows = data?.rows ?? [];
  // The raiser cannot approve their own refund (server refuses it), so it is not
  // "awaiting you" and its Approve button is off.
  const isMine = (r: PendingRefund) => !!user?.id && r.raisedById === user.id;
  const awaitingMe = (data?.count ?? rows.length) - rows.filter(isMine).length;
  const totalPages = data?.totalPages ?? 1;
  // Approving the last refund on the last page: step back rather than strand on an empty page.
  if (!isPlaceholderData && page > Math.max(1, totalPages)) setPage(Math.max(1, totalPages));
  const load = () => refetch();

  // Money out of the IPD advance has no payment of its own to go back through:
  // approving it asks how it was paid back, so the Day Book shows the real mode.
  const [payingOut, setPayingOut] = useState<PendingRefund | null>(null);
  const [payoutMethodId, setPayoutMethodId] = useState("");
  const [payoutRef, setPayoutRef] = useState("");
  const { data: payoutMethods = [] } = useQuery<{ paymentMethodId: number; methodName: string }[]>({
    queryKey: ["billing-payment-methods-payout"],
    queryFn: async () => ((await axiosInstance.get("/reception/billing/lookups")).data?.data?.methods || [])
      .filter((m: { methodName: string }) => !/insurance/i.test(m.methodName)),
    enabled: !!payingOut,
  });
  const needsPayout = (r: PendingRefund) => !!r.fromAdvance && !r.refundMethod;

  const approve = async (r: PendingRefund, payout?: { paymentMethodId: number; referenceNumber: string | null }) => {
    if (!payout && needsPayout(r)) {
      setPayoutMethodId(""); setPayoutRef(""); setPayingOut(r);
      return;
    }
    try {
      setBusyId(r.refundId);
      const res = await axiosInstance.post(`/reception/billing/refunds/${r.refundId}/approve`, payout ?? {});
      toast.success(res.data?.message || "Refund approved");
      setPayingOut(null);
      setReceiptFor(r.refundId);
      await load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Could not approve this refund"));
    } finally {
      setBusyId(null);
    }
  };

  const reject = async () => {
    if (!rejecting || rejectReason.trim().length < 3) return;
    try {
      setBusyId(rejecting.refundId);
      const res = await axiosInstance.post(`/reception/billing/refunds/${rejecting.refundId}/reject`, {
        reason: rejectReason.trim(),
      });
      toast.success(res.data?.message || "Refund rejected");
      setRejecting(null);
      setRejectReason("");
      await load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Could not reject this refund"));
    } finally {
      setBusyId(null);
    }
  };

  // Whole-queue figures from the server, not just this page.
  const total = data?.totalAmount ?? 0;

  return (
    <Box>
      <PageHeader
        title="Refund Approvals"
        subtitle="Refunds at or above the approval threshold, refunds of the IPD advance, and voids with medicines not returned. No money goes back until you approve them."
      />

      {isError ? (
        <ErrorState message={getApiErrorMessage(error, "Failed to load pending refunds")} onRetry={() => void load()} />
      ) : (
        <>
          {!loading && rows.length > 0 && (
            <Paper variant="outlined" sx={{ p: 2, mb: 2, borderRadius: 2, display: "flex", gap: 3, alignItems: "center" }}>
              <Box>
                <Typography variant="caption" sx={{ color: "text.secondary", fontWeight: 700, letterSpacing: 0.4 }}>AWAITING YOU</Typography>
                <Typography variant="h5" sx={{ fontWeight: 800 }}>{awaitingMe}</Typography>
              </Box>
              <Box>
                <Typography variant="caption" sx={{ color: "text.secondary", fontWeight: 700, letterSpacing: 0.4 }}>TOTAL HELD</Typography>
                <Typography variant="h5" sx={{ fontWeight: 800, color: SEMANTIC.warning }}>{inr(total)}</Typography>
              </Box>
            </Paper>
          )}

          <TableContainer component={Paper} variant="outlined" sx={{ borderRadius: 2 }}>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell sx={{ fontWeight: 700 }}>Patient</TableCell>
                  <TableCell sx={{ fontWeight: 700 }}>Invoice</TableCell>
                  <TableCell sx={{ fontWeight: 700 }} align="right">Amount</TableCell>
                  <TableCell sx={{ fontWeight: 700 }}>Going back as</TableCell>
                  <TableCell sx={{ fontWeight: 700 }}>Reason</TableCell>
                  <TableCell sx={{ fontWeight: 700 }}>Raised by</TableCell>
                  <TableCell sx={{ fontWeight: 700 }} align="right">Decision</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {loading ? (
                  <TableRowsSkeleton rows={4} columns={7} />
                ) : rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} sx={{ border: 0, py: 5 }}>
                      <Mascot
                        pose="nothing-here-yet"
                        title="Nothing waiting"
                        subtitle="No refunds need approval right now."
                        size={120}
                      />
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((r) => (
                    <TableRow key={r.refundId} hover>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontWeight: 700 }}>{r.patientName || "-"}</Typography>
                        <Typography variant="caption" sx={{ color: "text.secondary" }}>{r.uhidNumber || ""}</Typography>
                      </TableCell>
                      <TableCell><Typography variant="body2">{r.invoiceNumber}</Typography></TableCell>
                      <TableCell align="right">
                        <Typography variant="body2" sx={{ fontWeight: 800 }}>{inr(r.refundAmount)}</Typography>
                      </TableCell>
                      <TableCell>
                        <Chip
                          size="small"
                          label={r.refundMethod || "Original method"}
                          sx={{ bgcolor: `${BRAND.action}14`, color: BRAND.actionDark, fontWeight: 600 }}
                        />
                        {r.referenceNumber && (
                          <Typography variant="caption" sx={{ display: "block", color: "text.secondary" }}>{r.referenceNumber}</Typography>
                        )}
                        {r.fromAdvance && (
                          <Typography variant="caption" sx={{ display: "block", color: SEMANTIC.warningDark, fontWeight: 600 }}>From the IPD advance</Typography>
                        )}
                      </TableCell>
                      <TableCell sx={{ maxWidth: 240 }}>
                        <Typography variant="body2" sx={{ color: "text.secondary" }}>{r.refundReason || "-"}</Typography>
                        {/* Approving this one does more than release the money - the
                            desk asked for the charge itself to be cancelled, so the
                            bill is voided and its services go back to be re-billed.
                            That belongs in front of the approver, not after. */}
                        {r.voidInvoice && (
                          <Chip
                            size="small"
                            label="Also voids the bill"
                            sx={{
                              mt: 0.5, height: 20, fontSize: "0.6875rem", fontWeight: 700,
                              bgcolor: `${SEMANTIC.danger}1a`, color: SEMANTIC.danger,
                              border: `1px solid ${SEMANTIC.danger}44`,
                            }}
                          />
                        )}
                        <WriteOffList lines={r.writeOffs ?? []} />
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2">{r.raisedBy || "-"}</Typography>
                        <Typography variant="caption" sx={{ color: "text.secondary" }}>{when(r.raisedAt)}</Typography>
                      </TableCell>
                      <TableCell align="right">
                        <Stack direction="row" spacing={1} justifyContent="flex-end">
                          <Tooltip title={isMine(r) ? "You raised this refund - another administrator approves it" : ""}>
                            <span>
                              <Button
                                size="small" variant="contained" startIcon={<CheckCircleRounded />}
                                disabled={busyId === r.refundId || isMine(r)}
                                onClick={() => void approve(r)}
                                sx={{ textTransform: "none", fontWeight: 700 }}
                              >
                                Approve
                              </Button>
                            </span>
                          </Tooltip>
                          <Button
                            size="small" variant="outlined" startIcon={<CancelRounded />}
                            disabled={busyId === r.refundId}
                            onClick={() => { setRejecting(r); setRejectReason(""); }}
                            sx={{ textTransform: "none", fontWeight: 700, color: SEMANTIC.danger, borderColor: `${SEMANTIC.danger}55` }}
                          >
                            Reject
                          </Button>
                        </Stack>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
          {totalPages > 1 && (
            <Box sx={{ display: "flex", justifyContent: "center", mt: 2 }}>
              <Pagination count={totalPages} page={page} onChange={(_, v) => setPage(v)} color="primary" shape="rounded" />
            </Box>
          )}
        </>
      )}

      <VoidApprovals />

      <DepositRefundApprovals />

      <RefundReceiptDialog refundId={receiptFor} open={!!receiptFor} onClose={() => setReceiptFor(null)} />

      <Dialog open={!!payingOut} onClose={() => setPayingOut(null)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 800 }}>Approve and pay back</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>
            {payingOut ? `${inr(payingOut.refundAmount)} from the IPD advance goes back to ${payingOut.patientName || "this patient"}. Record how it was paid.` : ""}
          </Typography>
          <Stack spacing={2}>
            <TextField select fullWidth label="Paid back by (required)" value={payoutMethodId} onChange={(e) => setPayoutMethodId(e.target.value)}>
              {payoutMethods.map((m) => <MenuItem key={m.paymentMethodId} value={String(m.paymentMethodId)}>{m.methodName}</MenuItem>)}
            </TextField>
            <TextField fullWidth label="Reference / UTR (optional)" value={payoutRef}
              onChange={(e) => setPayoutRef(e.target.value)} inputProps={{ maxLength: 60 }} />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setPayingOut(null)} color="inherit">Cancel</Button>
          <Button variant="contained" disabled={!payoutMethodId || busyId === payingOut?.refundId}
            onClick={() => { if (payingOut) void approve(payingOut, { paymentMethodId: Number(payoutMethodId), referenceNumber: payoutRef.trim() || null }); }}
            sx={{ textTransform: "none", fontWeight: 700 }}>
            Approve {payingOut ? inr(payingOut.refundAmount) : ""}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={!!rejecting} onClose={() => setRejecting(null)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 800 }}>Reject this refund</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>
            {rejecting ? `${inr(rejecting.refundAmount)} against ${rejecting.invoiceNumber}. No money has been returned, and rejecting frees it to be raised again.` : ""}
          </Typography>
          <TextField
            autoFocus fullWidth multiline rows={3}
            label="Reason (required)"
            placeholder="Why is this refund not being paid out?"
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
          />
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setRejecting(null)} color="inherit">Cancel</Button>
          <Button
            variant="contained" color="error"
            disabled={rejectReason.trim().length < 3 || busyId === rejecting?.refundId}
            onClick={() => void reject()}
            sx={{ textTransform: "none", fontWeight: 700 }}
          >
            Reject refund
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
