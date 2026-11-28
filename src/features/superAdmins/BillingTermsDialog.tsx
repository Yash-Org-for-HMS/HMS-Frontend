import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogTitle, DialogContent, DialogActions, Button, TextField, Box, Alert } from "@mui/material";
import { axiosInstance } from "@/api/axios";
import { getApiErrorMessage } from "@/utils/apiError";
import { useToast } from "@/providers/ToastContext";
import { formatDate } from "@/utils/format";

/**
 * A hospital's subscription billing terms (super admin): the day billing
 * starts (fixed once its first invoice exists), and its own days to pay and
 * grace days - blank uses the platform default. New terms apply to invoices
 * issued from now on; each invoice already issued keeps its own.
 */

interface Terms {
  billingStartDate: string | null;
  dueDays: number | null;
  graceDays: number | null;
  defaults: { dueDays: number; graceDays: number };
  billingStarted: boolean;
}

export default function BillingTermsDialog({ hospitalId, open, onClose }: { hospitalId: string; open: boolean; onClose: () => void }) {
  const { data } = useQuery<Terms>({
    queryKey: ["hospital-billing-terms", hospitalId],
    queryFn: async () => (await axiosInstance.get(`/subscription-billing/tenants/${hospitalId}/terms`)).data.data,
    enabled: open,
  });
  if (!open) return null;
  // The form starts from the saved terms once they are loaded (keyed, so a reopen starts fresh).
  return data
    ? <TermsForm key={JSON.stringify(data)} hospitalId={hospitalId} data={data} onClose={onClose} />
    : <Dialog open onClose={onClose} maxWidth="xs" fullWidth><DialogTitle>Billing terms</DialogTitle><DialogContent dividers /></Dialog>;
}

function TermsForm({ hospitalId, data, onClose }: { hospitalId: string; data: Terms; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [start, setStart] = useState(data.billingStartDate ? String(data.billingStartDate).slice(0, 10) : "");
  const [due, setDue] = useState(data.dueDays != null ? String(data.dueDays) : "");
  const [grace, setGrace] = useState(data.graceDays != null ? String(data.graceDays) : "");

  const save = useMutation({
    mutationFn: () => axiosInstance.put(`/subscription-billing/tenants/${hospitalId}/terms`, {
      ...(data?.billingStarted ? {} : { billingStartDate: start || null }),
      dueDays: due === "" ? null : Number(due),
      graceDays: grace === "" ? null : Number(grace),
    }),
    onSuccess: () => {
      toast.success("Billing terms saved");
      qc.invalidateQueries({ queryKey: ["hospital-billing-terms", hospitalId] });
      qc.invalidateQueries({ queryKey: ["hospital-overview", hospitalId] });
      onClose();
    },
    onError: (e) => toast.error(getApiErrorMessage(e, "Couldn't save the billing terms")),
  });
  const bad = (v: string) => v !== "" && !(Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 90);

  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Billing terms</DialogTitle>
      <DialogContent dividers>
        {(
          <Box sx={{ display: "grid", gap: 2 }}>
            <TextField
              size="small" type="date" label="Billing starts" value={start} onChange={(e) => setStart(e.target.value)}
              InputLabelProps={{ shrink: true }} disabled={data.billingStarted}
              helperText={data.billingStarted
                ? `Billing has started${data.billingStartDate ? ` (from ${formatDate(data.billingStartDate)})` : ""} - the start date is fixed now`
                : "The first invoice's period starts on this day (e.g. go-live). Empty = the day invoices are first generated."}
            />
            <TextField
              size="small" type="number" label="Days to pay" value={due} onChange={(e) => setDue(e.target.value)} error={bad(due)}
              inputProps={{ min: 0, max: 90 }} placeholder={String(data.defaults.dueDays)}
              helperText={bad(due) ? "0 to 90 days" : `Empty = the platform default (${data.defaults.dueDays} days)`}
            />
            <TextField
              size="small" type="number" label="Grace days" value={grace} onChange={(e) => setGrace(e.target.value)} error={bad(grace)}
              inputProps={{ min: 0, max: 90 }} placeholder={String(data.defaults.graceDays)}
              helperText={bad(grace) ? "0 to 90 days" : `After the due date, before access stops. Empty = the default (${data.defaults.graceDays} days)`}
            />
            <Alert severity="info" sx={{ py: 0 }}>Applies to invoices issued from now on. To give more time on one invoice, use "Move due date" on it in Subscription Billing.</Alert>
          </Box>
        )}
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button onClick={onClose} color="inherit">Cancel</Button>
        <Button variant="contained" disabled={save.isPending || bad(due) || bad(grace)} onClick={() => save.mutate()}>
          {save.isPending ? "Saving..." : "Save"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
