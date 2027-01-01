import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Box, Typography, Paper, Button, Chip, Dialog, DialogTitle, DialogContent, DialogActions,
  TextField, MenuItem, Alert, Divider,
} from "@mui/material";
import { axiosInstance } from "@/api/axios";
import { formatDate, formatDateTime, formatINR } from "@/utils/format";
import { SEMANTIC } from "@/styles/accents";
import { useToast } from "@/providers/ToastContext";
import { apiErrorText, getApiErrorMessage } from "@/utils/apiError";
import ErrorState from "@/components/ErrorState";

/**
 * Central store write-offs (Dec 31 audit M19).
 *
 * Expired, damaged, lost or miscounted consumables come off the store's books
 * here, with a reason. Up to the approval limit (list value) it happens at
 * once; above it an admin approves or turns it down, and the stock stays put
 * until then. Medicines are adjusted in Pharmacy > Inventory instead.
 */

const WRITE_OFFS_KEY = ["ward-stock-write-offs"] as const;

/** The server's reasons, in the order the store keeper meets them. */
const REASONS = [
  { code: "EXPIRED", label: "Expired" },
  { code: "DAMAGED", label: "Damaged" },
  { code: "LOST", label: "Lost" },
  { code: "COUNT_ERROR", label: "Counting error" },
  { code: "OTHER", label: "Other" },
];

interface Batch { batchId: string; batchNumber: string | null; expiryDate: string | null; quantityOnHand: number; expired: boolean }
interface WriteOffRow {
  writeOffId: string; itemName: string; unit: string | null; batchNumber: string | null; expiryDate: string | null;
  quantity: number; reason: string; reasonLabel: string; note: string | null; listValue: string | number;
  status: "APPLIED" | "PENDING" | "REJECTED"; requestedAt: string; requestedByName: string | null;
}
interface WriteOffList { rows: WriteOffRow[]; canApprove: boolean; approvalLimit: number }

const get = async <T,>(url: string): Promise<T> => (await axiosInstance.get(url)).data.data;
const batchLabel = (b: Batch) =>
  `${b.batchNumber ?? "No batch number"}${b.expiryDate ? ` · exp ${formatDate(b.expiryDate)}` : ""} · ${b.quantityOnHand} in store${b.expired ? " · EXPIRED" : ""}`;

/** Take some of one item off the store's books. */
export function WriteOffDialog({ item, onClose, onDone }: {
  item: { stockItemId: string; name: string; unit: string | null };
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  // Left unset, each follows the chosen batch (see below); set once the user picks or types.
  const [pickedBatch, setPickedBatch] = useState("");
  const [typedQuantity, setTypedQuantity] = useState<string | null>(null);
  const [pickedReason, setPickedReason] = useState("");
  const [note, setNote] = useState("");

  const batches = useQuery({
    queryKey: ["ward-stock-batches", item.stockItemId],
    queryFn: () => get<{ item: { listPrice: number | null }; batches: Batch[] }>(`/pharmacy/ward-stock/items/${item.stockItemId}/batches`),
  });
  const policy = useQuery({ queryKey: [...WRITE_OFFS_KEY, "PENDING"], queryFn: () => get<WriteOffList>("/pharmacy/ward-stock/write-offs?status=PENDING") });

  const list = batches.data?.batches ?? [];
  // An expired batch is the usual reason to be here: it is offered first, whole,
  // with "Expired" as the reason - until the user picks or types otherwise.
  const batchId = pickedBatch || (list.find((b) => b.expired) ?? list[0])?.batchId || "";
  const batch = list.find((b) => b.batchId === batchId);
  const quantity = typedQuantity ?? (batch?.expired ? String(batch.quantityOnHand) : "");
  const reason = pickedReason || (batch?.expired ? "EXPIRED" : "");

  const qty = Number(quantity);
  const price = Number(batches.data?.item.listPrice ?? 0);
  const value = qty > 0 ? price * qty : 0;
  const limit = policy.data?.approvalLimit ?? 5000;
  const needsApproval = !policy.data?.canApprove && value > limit;
  const tooMany = !!batch && qty > batch.quantityOnHand;
  const noteNeeded = reason === "OTHER" && note.trim().length < 3;
  const ready = !!batch && Number.isInteger(qty) && qty > 0 && !tooMany && !!reason && !noteNeeded;

  const save = useMutation({
    mutationFn: () => axiosInstance.post("/pharmacy/ward-stock/write-offs", {
      stockItemId: item.stockItemId, stockBatchId: batchId, quantity: qty, reason, note: note.trim() || undefined,
    }),
    onSuccess: (res) => {
      const status = res.data?.data?.status;
      toast.success(status === "PENDING"
        ? `Sent to an admin: ${qty} ${item.unit ?? "units"} of ${item.name} come off once it is approved`
        : `${qty} ${item.unit ?? "units"} of ${item.name} written off`);
      onDone();
      onClose();
    },
    onError: (e) => toast.error(getApiErrorMessage(e)),
  });

  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ fontWeight: 700 }}>Write off {item.name}</DialogTitle>
      <DialogContent dividers sx={{ display: "flex", flexDirection: "column", gap: 2, pt: 2.5 }}>
        {batches.isError ? (
          <ErrorState message={apiErrorText(batches.error)} onRetry={() => batches.refetch()} />
        ) : !batches.isLoading && list.length === 0 ? (
          <Alert severity="info">The store holds none of this item, so there is nothing to write off.</Alert>
        ) : (
          <>
            <TextField select fullWidth size="small" label="Batch" value={batchId} onChange={(e) => { setPickedBatch(e.target.value); setTypedQuantity(null); }}
              disabled={batches.isLoading}>
              {list.map((b) => (
                <MenuItem key={b.batchId} value={b.batchId} sx={b.expired ? { color: SEMANTIC.danger } : undefined}>{batchLabel(b)}</MenuItem>
              ))}
            </TextField>
            <TextField fullWidth size="small" label="Quantity" type="number" value={quantity}
              onChange={(e) => setTypedQuantity(e.target.value)} error={tooMany}
              helperText={tooMany ? `That batch holds ${batch?.quantityOnHand}` : item.unit ? `Counted in ${item.unit}s.` : " "}
              InputProps={{ inputProps: { min: 1, max: batch?.quantityOnHand } }} />
            <TextField select fullWidth size="small" label="Reason" value={reason} onChange={(e) => setPickedReason(e.target.value)}>
              {REASONS.map((r) => <MenuItem key={r.code} value={r.code}>{r.label}</MenuItem>)}
            </TextField>
            <TextField fullWidth size="small" label={reason === "OTHER" ? "What happened" : "Note (optional)"} value={note}
              onChange={(e) => setNote(e.target.value)} required={reason === "OTHER"} error={reason === "OTHER" && note.length > 0 && noteNeeded}
              inputProps={{ maxLength: 500 }} />
            <Divider />
            <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
              <Typography variant="body2" sx={{ color: "text.secondary" }}>Value at list price</Typography>
              <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>{formatINR(value)}</Typography>
            </Box>
            {needsApproval && (
              <Alert severity="warning" sx={{ py: 0 }}>
                Over {formatINR(limit, 0)}: an admin approves it first, and the stock comes off then.
              </Alert>
            )}
          </>
        )}
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button onClick={onClose} color="inherit" sx={{ textTransform: "none" }}>Cancel</Button>
        <Button variant="contained" color={needsApproval ? "warning" : "error"} disabled={!ready || save.isPending}
          onClick={() => save.mutate()} sx={{ textTransform: "none" }}>
          {save.isPending ? "Saving…" : needsApproval ? "Send for approval" : "Write off"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** Write-offs over the limit, waiting on an admin. Admins decide them here. */
export function WriteOffsWaiting({ onDecided, showEmpty = false }: { onDecided: () => void; showEmpty?: boolean }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [turningDown, setTurningDown] = useState<WriteOffRow | null>(null);
  const [why, setWhy] = useState("");

  const { data, isError, error, refetch } = useQuery({
    queryKey: [...WRITE_OFFS_KEY, "PENDING"],
    queryFn: () => get<WriteOffList>("/pharmacy/ward-stock/write-offs?status=PENDING"),
  });

  const decide = useMutation({
    mutationFn: ({ id, approve, reason }: { id: string; approve: boolean; reason?: string }) =>
      axiosInstance.post(`/pharmacy/ward-stock/write-offs/${id}/${approve ? "approve" : "reject"}`, approve ? {} : { reason }),
    onSuccess: (_r, v) => {
      toast.success(v.approve ? "Approved - the stock has come off" : "Turned down - the stock stays");
      setTurningDown(null);
      setWhy("");
      qc.invalidateQueries({ queryKey: WRITE_OFFS_KEY });
      onDecided();
    },
    onError: (e) => toast.error(getApiErrorMessage(e)),
  });

  if (isError) return <Box sx={{ mb: 2.5 }}><ErrorState message={apiErrorText(error)} onRetry={() => refetch()} /></Box>;
  const rows = data?.rows ?? [];
  if (!rows.length) {
    return showEmpty && data
      ? <Alert severity="success" sx={{ mb: 2.5 }}>Nothing waiting. Write-offs over {formatINR(data.approvalLimit)} wait here until you approve or turn them down.</Alert>
      : null;
  }

  return (
    <Paper variant="outlined" sx={{ mb: 2.5, p: 2, borderColor: SEMANTIC.warning, bgcolor: `${SEMANTIC.warning}0d` }}>
      <Typography variant="subtitle2" sx={{ fontWeight: 800, mb: 1 }}>
        Write-offs waiting for approval ({rows.length})
      </Typography>
      {rows.map((r) => (
        <Box key={r.writeOffId} sx={{ display: "flex", gap: 2, alignItems: "center", py: 1, borderTop: "1px solid", borderColor: "divider", flexWrap: "wrap" }}>
          <Box sx={{ flex: 1, minWidth: 240 }}>
            <Typography variant="body2" sx={{ fontWeight: 700 }}>
              {r.quantity} {r.unit ?? "units"} of {r.itemName} · {r.reasonLabel} · {formatINR(r.listValue)}
            </Typography>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              {r.batchNumber ? `Batch ${r.batchNumber}` : "No batch number"}{r.expiryDate ? `, exp ${formatDate(r.expiryDate)}` : ""}
              {r.note ? ` · "${r.note}"` : ""} · asked by {r.requestedByName ?? "someone"}, {formatDateTime(r.requestedAt)}
            </Typography>
          </Box>
          {data?.canApprove ? (
            <Box sx={{ display: "flex", gap: 1 }}>
              <Button size="small" variant="contained" color="error" disabled={decide.isPending}
                onClick={() => decide.mutate({ id: r.writeOffId, approve: true })} sx={{ textTransform: "none" }}>Approve</Button>
              <Button size="small" variant="outlined" disabled={decide.isPending}
                onClick={() => { setTurningDown(r); setWhy(""); }} sx={{ textTransform: "none" }}>Turn down</Button>
            </Box>
          ) : (
            <Chip size="small" label="Waiting for an admin" sx={{ bgcolor: `${SEMANTIC.warning}1f`, color: SEMANTIC.warning, fontWeight: 600 }} />
          )}
        </Box>
      ))}

      {turningDown && (
        <Dialog open onClose={() => setTurningDown(null)} maxWidth="xs" fullWidth>
          <DialogTitle sx={{ fontWeight: 700 }}>Turn down this write-off?</DialogTitle>
          <DialogContent dividers>
            <Typography variant="body2" sx={{ mb: 2 }}>
              {turningDown.quantity} {turningDown.unit ?? "units"} of {turningDown.itemName} stay in the store.
            </Typography>
            <TextField fullWidth size="small" label="Why" value={why} onChange={(e) => setWhy(e.target.value)} autoFocus inputProps={{ maxLength: 500 }} />
          </DialogContent>
          <DialogActions sx={{ p: 2 }}>
            <Button onClick={() => setTurningDown(null)} color="inherit" sx={{ textTransform: "none" }}>Cancel</Button>
            <Button variant="contained" disabled={why.trim().length < 3 || decide.isPending}
              onClick={() => decide.mutate({ id: turningDown.writeOffId, approve: false, reason: why.trim() })} sx={{ textTransform: "none" }}>
              Turn down
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </Paper>
  );
}
