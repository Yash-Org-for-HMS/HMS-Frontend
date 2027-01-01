import { formatINR } from "@/utils/format";
import { useState } from "react";
import { paidTotal, refundedTotal, balanceOf, isSettled } from "@/utils/invoiceMoney";
import { getApiErrorMessage } from "@/utils/apiError";
import { useQuery } from "@tanstack/react-query";
import {
  Dialog, DialogTitle, DialogContent, DialogActions, Button, Box, Typography,
  TextField, Chip, Alert,
} from "@mui/material";
import { LogoutRounded, PaymentRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import HeartbeatLoader from "../HeartbeatLoader";
import { useToast } from "@/providers/ToastContext";
import BillingModal from "@/features/reception/BillingModal";
import { SEMANTIC } from "@/styles/accents";

interface CheckoutToken {
  queueTokenId: string;
  appointmentId?: string | null;
  patientName?: string;
}

interface CheckoutDialogProps {
  open: boolean;
  onClose: () => void;
  token: CheckoutToken | null;
  /** Called after a successful check-out so the caller can refresh the queue. */
  onDone: () => void;
}

/**
 * OPD check-out: finalize a visit. Shows the visit's billing status, lets staff
 * collect any outstanding payment (BillingModal) or check out with dues
 * acknowledged, plus an optional visit note. Calls POST /reception/queue/:id/checkout.
 */
export default function CheckoutDialog({ open, onClose, token, onDone }: CheckoutDialogProps) {
  const toast = useToast();
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showBilling, setShowBilling] = useState(false);

  const apptId = token?.appointmentId;
  const { data: invoice, refetch, isFetching } = useQuery({
    queryKey: ["checkout-invoice", apptId],
    queryFn: async () => (await axiosInstance.get(`/reception/billing/appointments/${apptId}/invoice`)).data.data,
    enabled: open && !!apptId,
  });

  // Tests the doctor ordered in this visit that are not on a bill yet. Without
  // them a patient with lab and scan orders unpaid read as "Settled".
  const { data: unbilled } = useQuery<{ total: number | string; items: { type: string; description: string; amount: number }[] }>({
    queryKey: ["checkout-unbilled", apptId],
    queryFn: async () => (await axiosInstance.get(`/reception/billing/appointments/${apptId}/unbilled-orders`)).data.data,
    enabled: open && !!apptId,
  });
  const unbilledTotal = Number(unbilled?.total ?? 0);

  const totalPaid = paidTotal(invoice);
  const billBalance = invoice ? Math.max(0, balanceOf(invoice)) : 0;
  const balance = billBalance + unbilledTotal;
  const hasDues = balance > 0;

  const handleClose = () => {
    if (submitting) return;
    setNote("");
    onClose();
  };

  const handleCheckout = async () => {
    if (!token) return;
    try {
      setSubmitting(true);
      await axiosInstance.post(`/reception/queue/${token.queueTokenId}/checkout`, { confirmDues: true, note });
      toast.success("Patient checked out");
      setNote("");
      onDone();
      onClose();
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Failed to check out"));
    } finally {
      setSubmitting(false);
    }
  };

  if (!open || !token) return null;

  return (
    <>
      <Dialog open={open} onClose={handleClose} maxWidth="xs" fullWidth>
        <DialogTitle>Check out - {token.patientName || "Patient"}</DialogTitle>
        <DialogContent dividers>
          <Box sx={{ display: "flex", flexDirection: "column", gap: 2, pt: 0.5 }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              <Typography variant="body2" sx={{ color: "text.secondary" }}>Billing:</Typography>
              {isFetching && !invoice ? (
                <HeartbeatLoader size={22} />
              ) : !apptId ? (
                <Chip label="No invoice (walk-in)" size="small" sx={{ bgcolor: "action.hover", color: "text.secondary", fontWeight: 600 }} />
              ) : hasDues ? (
                <Chip label={`Dues ${formatINR(balance)}`} size="small" sx={{ bgcolor: "rgba(239,68,68,0.12)", color: SEMANTIC.danger, fontWeight: 700 }} />
              ) : (
                <Chip label="Settled" size="small" sx={{ bgcolor: "rgba(16,185,129,0.12)", color: SEMANTIC.success, fontWeight: 700 }} />
              )}
            </Box>

            {hasDues && (
              <Alert
                severity="warning"
                action={<Button color="inherit" size="small" startIcon={<PaymentRounded />} onClick={() => setShowBilling(true)}>Collect</Button>}
              >
                Outstanding balance of {formatINR(balance)}
                {unbilledTotal > 0 ? ` - including ${formatINR(unbilledTotal)} of tests ordered in this visit and not billed yet (${(unbilled?.items ?? []).map((i) => i.type === "LAB" ? "lab" : "scan").filter((v, i, a) => a.indexOf(v) === i).join(", ")})` : ""}.
                {" "}Collect payment, or check out with dues.
              </Alert>
            )}

            <TextField
              label="Visit note (optional)"
              placeholder="Anything to record about this visit…"
              multiline
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              fullWidth
            />
          </Box>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={handleClose} color="inherit" disabled={submitting}>Cancel</Button>
          <Button
            onClick={handleCheckout}
            variant="contained"
            disabled={submitting}
            startIcon={submitting ? <HeartbeatLoader size={22} /> : <LogoutRounded />}
            sx={{ bgcolor: hasDues ? SEMANTIC.warning : SEMANTIC.success, "&:hover": { bgcolor: hasDues ? SEMANTIC.warningDark : SEMANTIC.successDark } }}
          >
            {hasDues ? "Check out with dues" : "Complete check-out"}
          </Button>
        </DialogActions>
      </Dialog>

      {showBilling && apptId && (
        <BillingModal
          open={showBilling}
          onClose={() => { setShowBilling(false); refetch(); }}
          appointmentId={apptId}
          patientName={token.patientName || "Patient"}
          appointmentDate={new Date().toISOString()}
        />
      )}
    </>
  );
}
