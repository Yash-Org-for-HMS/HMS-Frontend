import React, { useState } from "react";
import { getApiErrorMessage, apiErrorText } from "@/utils/apiError";
import { useQuery } from "@tanstack/react-query";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import type { InvoicePreview } from "@/types";
import { 
  Dialog, DialogTitle, DialogContent, DialogActions, 
  Button, Typography, Box, Alert,
  Divider, TextField, MenuItem, useTheme, alpha, IconButton
} from "@mui/material";
import { CheckCircleRounded, PointOfSaleRounded, ReceiptLongRounded, EditRounded, PrintRounded } from "@mui/icons-material";
import InvoiceViewDialog from "./InvoiceViewDialog";
import ChangePriceDialog, { type PriceChange } from "./ChangePriceDialog";
import { axiosInstance } from "@/api/axios";
import HeartbeatLoader from "../HeartbeatLoader";

interface PointOfCarePOSProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  /**
   * Fired the moment the payment is recorded, before the success screen.
   * onSuccess runs only when the cashier presses Done, and callers were
   * refreshing their data there - so a till showed a just-paid sale as unpaid
   * for as long as the success screen stayed up.
   */
  onPaid?: () => void;
  patientId: string;
  patientName: string;
  /** Shown to identify the patient - never the internal patient id. */
  uhid?: string | null;
  item: {
    id: string; // the specific service ID (labOrderId, radiologyOrderId)
    type: "LAB" | "RADIOLOGY" | "PHARMACY" | "CONSULTATION";
    description: string;
    amount: number;
    taxPercent?: number; // per-line GST rate from the rate card (0 = exempt)
    taxAmount?: number;  // precomputed total tax (pharmacy: per-medicine, mixed rates)
    date: Date | string;
    /** Lab/radiology tests priced at billing: typed here before collecting (price null = not typed yet). */
    typedPrices?: TypedPrice[] | null;
    /** A pharmacy sale's medicines: each can be lowered from its price (GST inside), never raised. */
    medicines?: { lineId: string; description: string; quantity: number; mrp: number; taxPercent: number }[];
  };
}

export type TypedPrice = { chargeItemId: string; itemName: string; price: number | null };

export default function PointOfCarePOS({ open, onClose, onSuccess, onPaid, patientId, patientName, uhid, item }: PointOfCarePOSProps) {
  const theme = useTheme();
  
  const [discount, setDiscount] = useState<number | "">("");
  // Any discount needs a reason; who gave it is recorded by the server.
  const [discountReason, setDiscountReason] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("Cash");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [receiptData, setReceiptData] = useState<any>(null);
  const [showBill, setShowBill] = useState(false);
  // Price at billing: what the counter types per test (blank = keep the saved price).
  const [typed, setTyped] = useState<Record<string, string>>({});
  const openTests = item?.typedPrices ?? [];
  const typedValue = (t: TypedPrice) => typed[t.chargeItemId] ?? (t.price != null ? String(t.price) : "");
  const missingPrice = openTests.some((t) => !(Number(typedValue(t)) > 0));
  // A wrong price never holds up the counter: changed for this bill only, with a
  // reason (the rate card is untouched). Medicines are priced by batch, and a test
  // priced at billing is typed above instead.
  const canChangePrice = item?.type !== "PHARMACY" && openTests.length === 0;
  const [changing, setChanging] = useState(false);
  const [newPrice, setNewPrice] = useState("");
  const [reason, setReason] = useState("");
  const changeValid = Number(newPrice) > 0 && reason.trim().length >= 3;
  const priceChanged = changing && changeValid;
  // Medicines lowered at the counter, by order line.
  const [medChanges, setMedChanges] = useState<Record<string, PriceChange>>({});
  const [medChange, setMedChange] = useState<NonNullable<PointOfCarePOSProps["item"]["medicines"]>[number] | null>(null);
  const medsChanged = Object.keys(medChanges).length > 0;
  const medFigures = (item?.medicines ?? []).reduce((acc, m) => {
    const paid = (medChanges[m.lineId]?.price ?? m.mrp) * m.quantity;
    const taxable = (paid * 100) / (100 + m.taxPercent);
    return { gross: acc.gross + taxable, tax: acc.tax + paid - taxable };
  }, { gross: 0, tax: 0 });

  // Rough local figures - GST from the item's rate-card taxPercent (0 = exempt), or
  // a precomputed taxAmount for a mixed-rate pharmacy order (per-medicine), in
  // proportion after discount. Only a placeholder: the server's preview below is
  // what is shown and collected.
  // The server's amount already holds any price typed before; swap that part for what is typed now.
  const grossEstimate = medsChanged ? medFigures.gross : priceChanged ? Number(newPrice) : Number(item?.amount || 0)
    - openTests.reduce((s, t) => s + Number(t.price ?? 0), 0)
    + openTests.reduce((s, t) => s + (Number(typedValue(t)) || 0), 0);
  const discountAmount = Number(discount || 0);
  const grossTax = medsChanged ? medFigures.tax : item?.taxAmount != null && !priceChanged ? Number(item.taxAmount) : grossEstimate * (Number(item?.taxPercent || 0) / 100);
  const taxEstimate = grossEstimate > 0 ? grossTax * (Math.max(0, grossEstimate - discountAmount) / grossEstimate) : grossTax;

  // The bill as the server will make it (POST /billing/invoices/:patientId/preview -
  // the same calculation the collection runs, nothing written): a medicine's
  // discount comes off its MRP, GST per rate after discount, rounding as billed.
  // A test whose price is typed here but not yet saved cannot be priced by the
  // server until collection saves it; that one case keeps the local figures.
  const typedUnsaved = openTests.length > 0 && (missingPrice || Object.keys(typed).length > 0);
  const priceChangesOut = [
    ...(priceChanged ? [{ id: item.id, price: Number(newPrice), reason: reason.trim() }] : []),
    ...Object.entries(medChanges).map(([lineId, c]) => ({ id: `${item.id}#${lineId}`, ...c })),
  ];
  const usePreview = open && !!item?.id && !!patientId && patientId !== "Walk-in" && !typedUnsaved && !(changing && !changeValid) && discountAmount >= 0;
  const previewBody = JSON.stringify({ patientId, id: item?.id, discountAmount, priceChanges: priceChangesOut });
  const settledBody = useDebouncedValue(previewBody, 300);
  const previewCurrent = usePreview && settledBody === previewBody;
  const { data: preview, error: previewErr, isFetching: previewFetching } = useQuery<InvoicePreview>({
    queryKey: ["invoice-preview", "poc", settledBody],
    queryFn: async () => {
      const b = JSON.parse(settledBody) as { patientId: string; id: string; discountAmount: number; priceChanges: unknown[] };
      return (await axiosInstance.post(`/billing/invoices/${b.patientId}/preview`, {
        selectedItems: [{ id: b.id }],
        discountAmount: b.discountAmount,
        ...(b.priceChanges.length ? { priceChanges: b.priceChanges } : {}),
      })).data.data;
    },
    enabled: previewCurrent,
    retry: false,
    staleTime: 0,
  });
  const previewReady = previewCurrent && !previewFetching && !!preview && !previewErr;
  const previewRefused = previewCurrent && !previewFetching && previewErr ? (apiErrorText(previewErr) ?? "The bill could not be worked out - try again") : null;

  const grossAmount = previewReady ? preview.grossAmount : grossEstimate;
  const taxAmount = previewReady ? preview.taxAmount : taxEstimate;
  // The bill's discount is before GST: a medicine's rupees off its MRP carry GST,
  // so part of what is typed comes off the GST - the gross does not move.
  const discountBeforeGst = previewReady ? preview.discountAmount : discountAmount;
  const discountGstShare = previewReady ? preview.discountGstShare : 0;
  const reasonMissing = discountAmount > 0 && !discountReason.trim();
  const discountTooHigh = discountAmount < 0 || (usePreview ? !!previewRefused && /exceed/i.test(previewRefused) : discountAmount > grossEstimate);
  // Never shown below zero: a discount over the bill is refused, not netted off.
  const netAmount = previewReady ? preview.netAmount : Math.max(0, grossEstimate - discountAmount + taxEstimate);

  const handleProcessPayment = async () => {
    try {
      setLoading(true);
      setError("");

      // Price at billing: save the typed prices first; the payment then bills at them.
      if (openTests.length && (openTests.some((t) => t.price == null) || Object.keys(typed).length)) {
        await axiosInstance.post("/billing/order-prices", {
          kind: item.type, id: item.id,
          prices: openTests.map((t) => ({ chargeItemId: t.chargeItemId, price: Number(typedValue(t)) })),
        });
      }

      const payload = {
        patientId: patientId === "Walk-in" ? null : patientId,
        item,
        discountAmount,
        ...(discountAmount > 0 ? { discountReason: discountReason.trim() } : {}),
        paymentMethod,
        ...(priceChanged ? { priceChange: { price: Number(newPrice), reason: reason.trim() } } : {}),
        ...(medsChanged ? { priceChanges: Object.entries(medChanges).map(([lineId, c]) => ({ id: `${item.id}#${lineId}`, ...c })) } : {}),
      };

      const res = await axiosInstance.post("/billing/poc-payment", payload);
      setReceiptData(res.data.data);
      setSuccess(true);
      onPaid?.();
      
      // No auto-close: the counter hands the customer a bill, so the success
      // screen stays until the cashier prints it or presses Done.
      
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, "Payment processing failed. Please try again."));
      setLoading(false);
    }
  };

  const handleModalClose = () => {
    if (!loading && !success) {
      setError("");
      onClose();
    }
  };

  // The bill is read through the panel's own billing mount: the pharmacy and the
  // lab may not read reception's, so Print bill loaded nothing at their counters.
  const billBasePath = () => {
    const p = typeof window !== "undefined" ? window.location.pathname : "";
    return p.startsWith("/pharmacy") ? "/pharmacy/billing" : p.startsWith("/lab") ? "/lab/billing" : "/reception/billing";
  };

  if (success) {
    const invoiceId: string | undefined = receiptData?.invoice?.invoiceId;
    const done = () => { setSuccess(false); setShowBill(false); onSuccess(); };
    return (
      <>
        <Dialog open={open && !showBill} maxWidth="xs" fullWidth onClose={done}>
          <DialogContent sx={{ textAlign: "center", pt: 6, pb: 3 }}>
            <CheckCircleRounded color="success" sx={{ fontSize: 80, mb: 2 }} />
            <Typography variant="h5" fontWeight="700" color="success.main">Payment Successful!</Typography>
            <Typography variant="body1" color="text.secondary" sx={{ mt: 1 }}>
              Invoice #{receiptData?.invoice?.invoiceNumber} generated.
            </Typography>
          </DialogContent>
          <DialogActions sx={{ justifyContent: "center", pb: 3, gap: 1 }}>
            {invoiceId && (
              <Button variant="contained" startIcon={<PrintRounded />} onClick={() => setShowBill(true)} sx={{ textTransform: "none" }}>
                Print bill
              </Button>
            )}
            <Button variant="outlined" onClick={done} sx={{ textTransform: "none" }}>Done</Button>
          </DialogActions>
        </Dialog>
        {/* The bill as it prints, with its own Print button; closing it finishes the sale screen. */}
        {showBill && invoiceId && <InvoiceViewDialog open invoiceId={invoiceId} readOnly onClose={done} basePath={billBasePath()} />}
      </>
    );
  }

  return (
    <Dialog open={open} onClose={handleModalClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        <PointOfSaleRounded color="primary" /> 
        Point of Care Payment
      </DialogTitle>
      <DialogContent dividers>
        {error && <Alert severity="error" sx={{ mb: 3 }}>{error}</Alert>}
        
        <Box sx={{ mb: 3, p: 2, bgcolor: alpha(theme.palette.primary.main, 0.05), borderRadius: 2 }}>
          <Typography variant="subtitle2" color="primary.main">Patient Details</Typography>
          <Typography variant="body1" fontWeight="600">{patientName}</Typography>
          {uhid && <Typography variant="body2" color="text.secondary">UHID: {uhid}</Typography>}
        </Box>

        <Typography variant="subtitle1" fontWeight="600" sx={{ mb: 2 }}>Service Billed</Typography>
        <Box sx={{ display: "flex", justifyContent: "space-between", mb: 1 }}>
          <Typography variant="body1">{item?.description}</Typography>
          <Box sx={{ textAlign: "right" }}>
            {priceChanged && <Typography variant="caption" sx={{ textDecoration: "line-through", color: "text.secondary", mr: 1 }}>₹{Number(item?.amount || 0).toFixed(2)}</Typography>}
            <Typography component="span" variant="body1" fontWeight="600" color={priceChanged ? "warning.dark" : undefined}>₹{grossAmount.toFixed(2)}</Typography>
          </Box>
        </Box>
        {(item?.medicines ?? []).map((m) => (
          <Box key={m.lineId} sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
            <Typography variant="body2" color="text.secondary">{m.description} x {m.quantity}</Typography>
            <Box sx={{ display: "inline-flex", alignItems: "center", gap: 0.5 }}>
              {medChanges[m.lineId] && <Typography variant="caption" sx={{ textDecoration: "line-through", color: "text.secondary" }}>₹{m.mrp.toFixed(2)}</Typography>}
              <Typography variant="body2" sx={{ fontWeight: 600, color: medChanges[m.lineId] ? "warning.dark" : undefined }} title={medChanges[m.lineId]?.reason}>
                ₹{(medChanges[m.lineId]?.price ?? m.mrp).toFixed(2)} each
              </Typography>
              <IconButton size="small" aria-label="Change price" title="Lower this medicine's price on this bill" sx={{ p: 0.25 }} onClick={() => setMedChange(m)}>
                <EditRounded sx={{ fontSize: 14 }} />
              </IconButton>
            </Box>
          </Box>
        ))}
        {medChange && (
          <ChangePriceDialog itemName={medChange.description} ratePrice={medChange.mrp} maxPrice={medChange.mrp} current={medChanges[medChange.lineId]}
            onClose={() => setMedChange(null)}
            onSave={(change) => {
              const id = medChange.lineId;
              setMedChanges((c) => { const n = { ...c }; if (change) n[id] = change; else delete n[id]; return n; });
              setMedChange(null);
            }} />
        )}
        {canChangePrice && !changing && (
          <Button size="small" onClick={() => setChanging(true)} sx={{ textTransform: "none", p: 0, minWidth: 0 }}>Change price</Button>
        )}
        {changing && (
          <Box sx={{ mt: 1.5, p: 2, borderRadius: 2, bgcolor: alpha(theme.palette.warning.main, 0.08) }}>
            <Typography variant="subtitle2" color="warning.dark" sx={{ mb: 1.5 }}>Change price - this bill only, the rate card stays as it is</Typography>
            <Box sx={{ display: "flex", gap: 1.5 }}>
              <TextField label="New price (₹)" type="number" size="small" value={newPrice} onChange={(e) => setNewPrice(e.target.value)}
                inputProps={{ min: 0.01, step: "0.01" }} sx={{ width: 150 }} autoFocus />
              <TextField label="Reason" size="small" fullWidth value={reason} onChange={(e) => setReason(e.target.value)} inputProps={{ maxLength: 200 }} />
            </Box>
            <Button size="small" color="inherit" onClick={() => { setChanging(false); setNewPrice(""); setReason(""); }} sx={{ textTransform: "none", mt: 1, p: 0, minWidth: 0 }}>Use rate card price</Button>
          </Box>
        )}
        
        {openTests.length > 0 && (
          <Box sx={{ mt: 2, p: 2, borderRadius: 2, bgcolor: alpha(theme.palette.warning.main, 0.08) }}>
            <Typography variant="subtitle2" color="warning.dark" sx={{ mb: 1.5 }}>Priced at billing - type the price</Typography>
            {openTests.map((t) => (
              <TextField key={t.chargeItemId} label={`${t.itemName} (₹)`} type="number" size="small" fullWidth sx={{ mb: 1.5 }}
                value={typedValue(t)} onChange={(e) => setTyped((p) => ({ ...p, [t.chargeItemId]: e.target.value }))}
                error={!(Number(typedValue(t)) > 0)} inputProps={{ min: 0.01, step: "0.01" }} />
            ))}
          </Box>
        )}

        <Divider sx={{ my: 2 }} />

        <Box sx={{ display: "flex", gap: 2, mb: 3 }}>
          <TextField
            label="Discount Amount (₹)"
            type="number"
            size="small"
            fullWidth
            value={discount}
            onChange={(e) => setDiscount(Number(e.target.value))}
            error={discountTooHigh}
            helperText={discountTooHigh ? "Discount cannot exceed the bill total" : undefined}
          />
        </Box>
        {discountAmount > 0 && (
          <TextField
            fullWidth size="small" required
            label="Reason for discount"
            placeholder="e.g. Camp concession, staff waiver"
            value={discountReason}
            onChange={(e) => setDiscountReason(e.target.value)}
            error={reasonMissing}
            inputProps={{ maxLength: 200 }}
            sx={{ mt: -1, mb: 3 }}
          />
        )}

        <Box sx={{ display: "flex", justifyContent: "space-between", mb: 1 }}>
          <Typography variant="body2" color="text.secondary">Gross Total (before GST):</Typography>
          <Typography variant="body2">₹{grossAmount.toFixed(2)}</Typography>
        </Box>
        <Box sx={{ display: "flex", justifyContent: "space-between", mb: discountGstShare > 0 ? 0 : 1 }}>
          <Typography variant="body2" color="error.main">Discount:</Typography>
          <Typography variant="body2" color="error.main">-₹{discountBeforeGst.toFixed(2)}</Typography>
        </Box>
        {discountGstShare > 0 && (
          <Typography variant="caption" color="text.secondary" sx={{ display: "block", textAlign: "right", mb: 1 }}>
            ₹{discountAmount.toFixed(2)} off MRP, incl. GST ₹{discountGstShare.toFixed(2)}
          </Typography>
        )}
        <Box sx={{ display: "flex", justifyContent: "space-between", mb: 2 }}>
          <Typography variant="body2" color="text.secondary">GST (CGST + SGST):</Typography>
          <Typography variant="body2">₹{taxAmount.toFixed(2)}</Typography>
        </Box>

        <Divider sx={{ my: 2 }} />

        <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 3 }}>
          <Typography variant="h6" fontWeight="700">Net Payable:</Typography>
          <Typography variant="h6" fontWeight="700" color={usePreview && !previewReady ? "text.secondary" : "primary.main"}>₹{netAmount.toFixed(2)}</Typography>
        </Box>
        {/* The server's bill; until it answers an estimate, and what it refuses is said here. */}
        {previewRefused && !discountTooHigh ? (
          <Alert severity="error" sx={{ mb: 2 }}>{previewRefused}</Alert>
        ) : usePreview && !previewReady && !previewRefused ? (
          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: -2, mb: 2 }}>Working out the bill...</Typography>
        ) : null}

        <TextField
          select
          label="Payment Method"
          fullWidth
          value={paymentMethod}
          onChange={(e) => setPaymentMethod(e.target.value)}
        >
          <MenuItem value="Cash">Cash</MenuItem>
          <MenuItem value="Credit Card">Credit Card</MenuItem>
          <MenuItem value="UPI">UPI / Mobile App</MenuItem>
          <MenuItem value="Insurance">Insurance</MenuItem>
        </TextField>
        
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button onClick={handleModalClose} disabled={loading}>Cancel</Button>
        <Button 
          variant="contained" 
          onClick={handleProcessPayment} 
          disabled={loading || netAmount < 0 || discountTooHigh || reasonMissing || missingPrice || (changing && !changeValid) || (usePreview && !previewReady)}
          startIcon={loading ? <HeartbeatLoader size={22} /> : <ReceiptLongRounded />}
        >
          Confirm & Collect ₹{netAmount.toFixed(2)}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
