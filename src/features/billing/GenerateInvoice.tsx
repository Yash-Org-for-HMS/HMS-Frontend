import { useState, useEffect } from "react";
import type { Invoice, InvoicePreview, PaymentMethodRef, UnbilledItem } from "@/types";
import type { PatientSearchRow, PatientStatementInvoice, PatientStatementResponse } from "./billingReports.types";
import { getApiErrorMessage, apiErrorText } from "@/utils/apiError";
import { useQuery } from "@tanstack/react-query";
import {
  Box, Typography, Paper, Autocomplete, TextField,
  Table, TableBody, TableCell, TableHead, TableRow, Checkbox,
  Button, Divider, Grid, Dialog, DialogTitle, DialogContent, DialogActions, alpha, useTheme, Tooltip, IconButton
} from "@mui/material";
import { ReceiptLongRounded, PaymentRounded, CheckCircleRounded, EditRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import ErrorState from "@/components/ErrorState";
import HeartbeatLoader from "@/components/HeartbeatLoader";
import { ListSkeleton } from "@/components/TableRowsSkeleton";
import { useToast } from "@/providers/ToastContext";
import StatusChip from "@/components/StatusChip";
import InvoiceViewDialog from "@/components/billing/InvoiceViewDialog";
import TypeOrderPriceDialog from "@/components/billing/TypeOrderPriceDialog";
import SellPackageDialog from "@/components/billing/SellPackageDialog";
import ChangePriceDialog, { type PriceChange } from "@/components/billing/ChangePriceDialog";
import OfflineCollectDialog from "@/components/billing/OfflineCollectDialog";
import { useOfflineState } from "@/offline/offlineState";
import { formatINR, formatDate } from "@/utils/format";
import { SEMANTIC } from "@/styles/accents";

export default function GenerateInvoice({ patientId: initialPatientId }: { patientId?: string } = {}) {
  const theme = useTheme();
  const toast = useToast();
  
  // Patient Search
  const [patientQuery, setPatientQuery] = useState("");
  const debouncedQuery = useDebouncedValue(patientQuery, 500);
  const [selectedPatient, setSelectedPatient] = useState<PatientSearchRow | null>(null);

  // Billing Items
  const [selectedItemIds, setSelectedItemIds] = useState<Set<string>>(new Set());

  // Invoice Calculator - GST is now computed per line from each charge's rate card
  // (0 = exempt), mirroring the server. No manual flat rate.
  const [discount, setDiscount] = useState<number | "">("");
  // Any discount needs a reason; who gave it is recorded by the server.
  const [discountReason, setDiscountReason] = useState("");
  
  // Modal State
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedInvoice, setGeneratedInvoice] = useState<Invoice | null>(null);
  const [paymentAmount, setPaymentAmount] = useState<number | "">("");
  // The selected configured payment-method row (has paymentMethodId + methodName).
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodRef | null>(null);
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);

  // Invoice to view/collect from the patient's history panel.
  const [invoiceView, setInvoiceView] = useState<string | null>(null);


  // Preselect a patient when launched from "Bill" on a patient row.
  useEffect(() => {
    if (!initialPatientId) return;
    let cancelled = false;
    axiosInstance.get(`/reception/patients/${initialPatientId}`)
      .then((res) => { if (!cancelled && res.data?.data) setSelectedPatient(res.data.data); })
      .catch(() => { /* ignore */ });
    return () => { cancelled = true; };
  }, [initialPatientId]);

  const { data: patients = [], isFetching: patientLoading } = useQuery<PatientSearchRow[]>({
    queryKey: ["patient-search", debouncedQuery],
    queryFn: async () =>
      (await axiosInstance.get("/reception/patients", { params: { search: debouncedQuery } })).data.data || [],
    enabled: debouncedQuery.trim().length >= 2,
  });

  const patientId = selectedPatient?.patientId;
  const {
    data: unbilledData,
    dataUpdatedAt: unbilledAt,
    isLoading: itemsLoading,
    isError: itemsError,
    error: itemsErr,
    refetch: refetchUnbilled,
  } = useQuery<UnbilledItem[]>({
    queryKey: ["unbilled", patientId],
    queryFn: async () => (await axiosInstance.get(`/billing/unbilled/${patientId}`)).data.data || [],
    enabled: !!patientId,
  });
  // Billed offline on this screen, so not offered again while it waits to be sent.
  const [sentOffline, setSentOffline] = useState<Set<string>>(new Set());
  const unbilledItems: UnbilledItem[] = (unbilledData ?? []).filter((i) => !sentOffline.has(i.id));

  // This patient's existing invoices (paid + pending) - so staff can see what's
  // already billed/outstanding right here, and collect a pending one, instead of
  // accidentally raising a duplicate.
  const { data: billing, refetch: refetchBilling } = useQuery<PatientStatementResponse>({
    queryKey: ["geninvoice-patient-billing", patientId],
    queryFn: async () => (await axiosInstance.get(`/reception/patients/${patientId}/billing-summary`)).data.data,
    enabled: !!patientId,
  });
  const patientInvoices: PatientStatementInvoice[] = billing?.invoices ?? [];
  const outstanding = patientInvoices
    .filter((i) => i.invoiceStatus !== "CANCELLED")
    .reduce((sum, i) => sum + Math.max(0, Number(i.balance) || 0), 0);

  // The hospital's configured payment methods - the SAME list the reception
  // BillingModal / InvoiceViewDialog use - so tender options (and the stored
  // method) are consistent across every billing screen instead of a hardcoded four.
  const { data: paymentMethods = [] } = useQuery<PaymentMethodRef[]>({
    queryKey: ["billing-payment-methods"],
    queryFn: async () => ((await axiosInstance.get("/reception/billing/lookups")).data?.data?.methods || []).filter((m: PaymentMethodRef) => !/insurance/i.test(m.methodName)), // the payer settles via Claims, never at the counter
    staleTime: 5 * 60 * 1000,
  });
  // Default the tender to the first configured method once they load.
  useEffect(() => {
    if (paymentMethods.length && !paymentMethod) setPaymentMethod(paymentMethods[0]);
  }, [paymentMethods]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-select all charges when a fresh set loads (and clear on patient change).
  // A charge that cannot be billed yet (a price still to type) is left out.
  // Prices changed on this bill (by charge id), kept only while those charges are still unbilled.
  const [changes, setChanges] = useState<Record<string, PriceChange>>({});
  const [changeItem, setChangeItem] = useState<UnbilledItem | null>(null);
  const [medChange, setMedChange] = useState<{ key: string; name: string; mrp: number } | null>(null);
  useEffect(() => {
    setSelectedItemIds(new Set((unbilledData ?? []).filter((i) => !i.blocked).map((i) => i.id)));
    setChanges((c) => Object.fromEntries(Object.entries(c).filter(([id]) => (unbilledData ?? []).some((i) => i.id === id.split("#")[0]))));
  }, [unbilledData]);
  // A doctor with no fee set can be billed once a price is given here; medicines
  // are priced by batch and a test priced at billing has its own "Type price".
  const canChangePrice = (i: UnbilledItem) => i.type !== "PHARMACY" && !(i.typedPrices && i.blocked) && (!i.blocked || i.type === "CONSULTATION");
  const isBillable = (i: UnbilledItem) => !i.blocked || !!changes[i.id];
  // A pharmacy sale: each medicine at its price (GST inside), or lower if changed - "<sale id>#<line id>".
  type MedLine = NonNullable<UnbilledItem["lineItems"]>[number];
  const medKey = (i: UnbilledItem, l: MedLine) => `${i.id}#${l.lineId}`;
  const medMrp = (l: MedLine) => Math.round(((Number(l.totalPrice) + Number(l.taxAmount ?? 0)) / (l.quantity || 1)) * 100) / 100;
  const medFigures = (i: UnbilledItem) => (i.lineItems ?? []).reduce((acc, l) => {
    const ch = l.lineId ? changes[medKey(i, l)] : undefined;
    if (!ch) return { gross: acc.gross + Number(l.totalPrice), tax: acc.tax + Number(l.taxAmount ?? 0) };
    const paid = ch.price * l.quantity;
    const taxable = (paid * 100) / (100 + Number(l.taxPercent ?? 0));
    return { gross: acc.gross + taxable, tax: acc.tax + paid - taxable };
  }, { gross: 0, tax: 0 });
  const medChanged = (i: UnbilledItem) => i.type === "PHARMACY" && (i.lineItems ?? []).some((l) => l.lineId && changes[medKey(i, l)]);
  const priceOf = (i: UnbilledItem) => (medChanged(i) ? medFigures(i).gross : changes[i.id]?.price ?? i.amount);
  const billable = unbilledItems.filter(isBillable);
  const [priceItem, setPriceItem] = useState<UnbilledItem | null>(null);
  // Packages (health check-ups): sold here, cancelled here while unbilled.
  const [sellOpen, setSellOpen] = useState(false);
  const [cancelPkg, setCancelPkg] = useState<UnbilledItem | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const cancelPackage = async () => {
    if (!cancelPkg) return;
    setCancelling(true);
    try {
      await axiosInstance.post(`/reception/billing/packages/${cancelPkg.id}/cancel`, { reason: cancelReason.trim() });
      toast.success("Package cancelled - its tests left the lab and radiology lists");
      setSelectedItemIds((s) => { const n = new Set(s); n.delete(cancelPkg.id); return n; });
      setCancelPkg(null); setCancelReason("");
      refetchUnbilled();
    } catch (e) {
      toast.error(getApiErrorMessage(e, "Couldn't cancel the package"));
    } finally {
      setCancelling(false);
    }
  };

  const handleToggleItem = (id: string) => {
    const newSelected = new Set(selectedItemIds);
    if (newSelected.has(id)) newSelected.delete(id);
    else newSelected.add(id);
    setSelectedItemIds(newSelected);
  };

  const selectedItemsList = unbilledItems.filter(i => selectedItemIds.has(i.id));
  const discountAmount = Number(discount || 0);
  const priceChanges = Object.entries(changes)
    .filter(([id]) => selectedItemIds.has(id.split("#")[0]))
    .map(([id, c]) => ({ id, ...c }));

  // The bill as the server will make it: POST .../preview runs the same
  // calculation as generating (a medicine's discount off its MRP, GST per rate
  // after discount, price changes, packages, rounding) and writes nothing. The
  // sums below are only a rough placeholder while it answers - they cannot
  // follow the server to the paisa, and the figures shown must be the bill.
  const previewBody = JSON.stringify({ patientId, at: unbilledAt, ids: selectedItemsList.map((i) => i.id), discountAmount, priceChanges });
  const settledBody = useDebouncedValue(previewBody, 300);
  const previewDue = !!patientId && selectedItemsList.length > 0 && discountAmount >= 0;
  const previewCurrent = previewDue && settledBody === previewBody;
  const { data: preview, error: previewErr, isFetching: previewFetching } = useQuery<InvoicePreview>({
    queryKey: ["invoice-preview", settledBody],
    queryFn: async () => {
      const b = JSON.parse(settledBody) as { patientId: string; ids: string[]; discountAmount: number; priceChanges: unknown[] };
      return (await axiosInstance.post(`/billing/invoices/${b.patientId}/preview`, {
        selectedItems: b.ids.map((id) => ({ id })),
        discountAmount: b.discountAmount,
        ...(b.priceChanges.length ? { priceChanges: b.priceChanges } : {}),
      })).data.data;
    },
    enabled: previewCurrent,
    retry: false,
    staleTime: 0,
  });
  const previewReady = previewCurrent && !previewFetching && !!preview && !previewErr;
  // What the server refuses (a discount above the bill, a charge no longer billable) - generating would refuse it too.
  const previewRefused = previewCurrent && !previewFetching && previewErr ? (apiErrorText(previewErr) ?? "The bill could not be worked out - try again") : null;

  const grossEstimate = selectedItemsList.reduce((sum, item) => sum + priceOf(item), 0);
  const grossTaxEstimate = selectedItemsList.reduce((sum, item) => sum + (medChanged(item) ? medFigures(item).tax : item.taxAmount != null && !changes[item.id] ? Number(item.taxAmount) : priceOf(item) * (Number(item.taxPercent || 0) / 100)), 0);
  const taxEstimate = grossEstimate > 0 ? grossTaxEstimate * (Math.max(0, grossEstimate - discountAmount) / grossEstimate) : grossTaxEstimate;
  const grossAmount = previewReady ? preview.grossAmount : grossEstimate;
  const taxAmount = previewReady ? preview.taxAmount : taxEstimate;
  const netAmount = previewReady ? preview.netAmount : grossEstimate - discountAmount + taxEstimate;
  const discountTooHigh = discountAmount < 0 || (!!previewRefused && /exceed/i.test(previewRefused));
  const reasonMissing = discountAmount > 0 && !discountReason.trim();
  const discountReasonOut = discountAmount > 0 ? { discountReason: discountReason.trim() } : {};
  // Amount the payment dialog collects against. Once the invoice is created the
  // selected items are refetched away (no longer "unbilled"), so the derived
  // netAmount above collapses to 0 - read the created invoice's own net instead.
  const payableNet = generatedInvoice ? Number(generatedInvoice.netAmount || 0) : netAmount;

  // No network: the bill and its payment are one save, at the screen's own total
  // (the server bills it when the network is back, if it comes within Rs 1).
  const { online } = useOfflineState();
  const [offlineCollect, setOfflineCollect] = useState(false);
  const offlineTotal = Math.round(netAmount * 100) / 100;
  const collectOffline = async (m: { value: string; id?: number }) => {
    if (!selectedPatient) return false;
    try {
      await axiosInstance.post(`/billing/invoices/${selectedPatient.patientId}`, {
        selectedItems: selectedItemsList, discountAmount, ...discountReasonOut, ...(priceChanges.length ? { priceChanges } : {}),
        payment: { paymentMethod: m.value, paymentMethodId: m.id, expectedTotal: offlineTotal },
      });
      setSentOffline((s) => new Set([...s, ...selectedItemsList.map((i) => i.id)]));
      setSelectedItemIds(new Set());
      setDiscount(""); setDiscountReason("");
      return true;
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Error generating invoice"));
      return false;
    }
  };

  const handleGenerateInvoice = async () => {
    if (!selectedPatient || selectedItemIds.size === 0) return;
    try {
      setIsGenerating(true);
      const payload = {
        selectedItems: selectedItemsList,
        discountAmount,
        ...discountReasonOut,
        ...(priceChanges.length ? { priceChanges } : {}),
      };
      const res = await axiosInstance.post(`/billing/invoices/${selectedPatient.patientId}`, payload);
      // The network dropped as it was sent: the bill waits on this computer, unpaid -
      // take its payment once it is through.
      if (res.data?.queued) {
        setSentOffline((s) => new Set([...s, ...selectedItemsList.map((i) => i.id)]));
        setSelectedItemIds(new Set());
        setDiscount(""); setDiscountReason("");
        return;
      }
      setGeneratedInvoice(res.data.data);
      // Prefill from the created invoice's actual net (the refetch below clears
      // the selected items, so the derived netAmount would otherwise read 0).
      setPaymentAmount(Number(res.data.data?.netAmount ?? netAmount));
      setDiscount(""); setDiscountReason(""); // belongs to the bill just made, not the next one
      toast.success(`Invoice ${res.data.data?.invoiceNumber || ""} generated`);
      // The billed items are no longer unbilled; the new invoice now shows in the
      // patient's history panel below (whether they pay now or later).
      refetchUnbilled();
      refetchBilling();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Error generating invoice"));
    } finally {
      setIsGenerating(false);
    }
  };

  const handleProcessPayment = async () => {
    if (!generatedInvoice) return;
    try {
      setIsProcessingPayment(true);
      await axiosInstance.post(`/billing/payments/${generatedInvoice.invoiceId}`, {
        amount: Number(paymentAmount),
        paymentMethod: paymentMethod?.methodName || "Cash",
        paymentMethodId: paymentMethod?.paymentMethodId,
      });
      toast.success("Payment collected successfully");
      setGeneratedInvoice(null);
      refetchUnbilled();
      refetchBilling();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Payment failed"));
    } finally {
      setIsProcessingPayment(false);
    }
  };

  return (
    <Box>
      <Paper elevation={0} sx={{ p: 3, mb: 3, borderRadius: 3, border: "1px solid", borderColor: "divider" }}>
        <Typography variant="subtitle2" fontWeight={700} mb={2}>
          Select a patient to bill their pending charges
        </Typography>
        <Autocomplete
          options={patients}
          getOptionLabel={(option) => `${option.firstName} ${option.lastName} (${option.uhidNumber})`}
          loading={patientLoading}
          value={selectedPatient}
          // Only typing searches: picking a result sets the text to its label (reason "reset"), which is not a new search.
              onInputChange={(_, v, reason) => { if (reason === "input") setPatientQuery(v); else if (reason === "clear") setPatientQuery(""); }}
          onChange={(e, val) => { setSelectedPatient(val); setDiscount(""); setDiscountReason(""); }}
          renderInput={(params) => (
            <TextField
              {...params}
              label="Search by Name or UHID"
              variant="outlined"
              fullWidth
              InputProps={{
                ...params.InputProps,
                endAdornment: (
                  <>
                    {patientLoading ? <HeartbeatLoader size={22} /> : null}
                    {params.InputProps.endAdornment}
                  </>
                ),
              }}
            />
          )}
        />
      </Paper>

      {selectedPatient && (
        <Grid container spacing={4}>
          <Grid size={{ xs: 12, md: 8 }}>
            <Paper elevation={0} sx={{ borderRadius: 3, overflow: "hidden", border: '1px solid', borderColor: 'divider' }}>
              <Box sx={{ p: 2, bgcolor: alpha(theme.palette.primary.main, 0.04), borderBottom: '1px solid', borderColor: 'divider' }}>
                <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
                  <Typography variant="h6" fontWeight="700">Unbilled Charges</Typography>
                  <Button size="small" variant="outlined" onClick={() => setSellOpen(true)} sx={{ textTransform: "none" }}>Add package</Button>
                </Box>
              </Box>
              
              {itemsLoading ? (
                <ListSkeleton />
              ) : itemsError ? (
                <Box sx={{ p: 2 }}>
                  <ErrorState message={apiErrorText(itemsErr)} onRetry={() => refetchUnbilled()} />
                </Box>
              ) : unbilledItems.length === 0 ? (
                <Box sx={{ p: 4, textAlign: "center", color: "text.secondary" }}>
                  No pending charges found for this patient.
                </Box>
              ) : (
                <Box sx={{ width: "100%", overflowX: "auto" }}>
                  <Table sx={{ minWidth: 600 }}>
                  <TableHead>
                    <TableRow>
                      <TableCell padding="checkbox">
                        <Checkbox 
                          checked={selectedItemIds.size === billable.length && billable.length > 0}
                          onChange={(e) => {
                            if (e.target.checked) setSelectedItemIds(new Set(billable.map(i => i.id)));
                            else setSelectedItemIds(new Set());
                          }}
                        />
                      </TableCell>
                      <TableCell sx={{ fontWeight: 700 }}>Date</TableCell>
                      <TableCell sx={{ fontWeight: 700 }}>Department</TableCell>
                      <TableCell sx={{ fontWeight: 700 }}>Description</TableCell>
                      <TableCell align="right" sx={{ fontWeight: 700 }}>Amount</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {unbilledItems.map((item) => (
                      <TableRow key={item.id} hover selected={selectedItemIds.has(item.id)}>
                        <TableCell padding="checkbox">
                          <Checkbox checked={selectedItemIds.has(item.id)} disabled={!isBillable(item)} onChange={() => handleToggleItem(item.id)} />
                        </TableCell>
                        <TableCell>{formatDate(item.date)}</TableCell>
                        <TableCell>
                          <Typography variant="caption" sx={{ 
                            px: 1, py: 0.5, borderRadius: 1, fontWeight: 700,
                            bgcolor: item.type === "CONSULTATION" ? "#E0E7FF" : item.type === "PHARMACY" ? "#D1FAE5" : item.type === "PACKAGE" ? "#EDE9FE" : "#FEF3C7",
                            color: item.type === "CONSULTATION" ? "#07456E" : item.type === "PHARMACY" ? "#065F46" : item.type === "PACKAGE" ? "#6D28D9" : "#92400E"
                          }}>
                            {item.type}
                          </Typography>
                        </TableCell>
                        <TableCell>
                          {item.description}
                          {item.type === "PHARMACY" && (item.lineItems ?? []).some((l) => l.lineId) && (
                            <Box sx={{ mt: 0.5 }}>
                              {(item.lineItems ?? []).filter((l) => l.lineId).map((l) => {
                                const ch = changes[medKey(item, l)];
                                return (
                                  <Box key={l.lineId} sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                                    <Typography variant="caption" sx={{ color: "text.secondary" }}>{l.description} x {l.quantity} @</Typography>
                                    {ch && <Typography variant="caption" sx={{ textDecoration: "line-through", color: "text.secondary" }}>₹{medMrp(l).toFixed(2)}</Typography>}
                                    <Typography variant="caption" sx={{ fontWeight: 700, color: ch ? "warning.dark" : "text.secondary" }} title={ch?.reason}>₹{(ch?.price ?? medMrp(l)).toFixed(2)}</Typography>
                                    <Tooltip title="Lower this medicine's price on this bill">
                                      <IconButton size="small" aria-label="Change price" sx={{ p: 0.25 }}
                                        onClick={() => setMedChange({ key: medKey(item, l), name: l.description, mrp: medMrp(l) })}>
                                        <EditRounded sx={{ fontSize: 14 }} />
                                      </IconButton>
                                    </Tooltip>
                                  </Box>
                                );
                              })}
                            </Box>
                          )}
                          {item.type === "PACKAGE" && (
                            <>
                              <Typography variant="caption" sx={{ display: "block", color: "text.secondary" }}>
                                Includes {(item.lineItems ?? []).slice(1).map((l) => l.description.replace(/ - in package$/, "")).join(", ") || "-"}
                              </Typography>
                              <Button size="small" color="error" onClick={() => setCancelPkg(item)} sx={{ textTransform: "none", p: 0, minWidth: 0 }}>Cancel package</Button>
                            </>
                          )}
                        </TableCell>
                        <TableCell align="right" sx={{ fontWeight: 600 }}>
                          {item.typedPrices && item.blocked ? (
                            <Tooltip title={item.blocked}>
                              <Button size="small" variant="outlined" color="warning" onClick={() => setPriceItem(item)}>Type price</Button>
                            </Tooltip>
                          ) : changes[item.id] ? (
                            <Tooltip title={`Changed on this bill: ${changes[item.id].reason}`}>
                              <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 0.5 }}>
                                {item.amount > 0 && <Typography component="span" variant="caption" sx={{ textDecoration: "line-through", color: "text.secondary" }}>₹{item.amount.toFixed(2)}</Typography>}
                                <Typography component="span" variant="body2" fontWeight={700} color="warning.dark">₹{changes[item.id].price.toFixed(2)}</Typography>
                                <IconButton size="small" aria-label="Change price" onClick={() => setChangeItem(item)}><EditRounded fontSize="inherit" /></IconButton>
                              </Box>
                            </Tooltip>
                          ) : item.blocked && canChangePrice(item) ? (
                            <Tooltip title={item.blocked}>
                              <Button size="small" variant="outlined" color="warning" onClick={() => setChangeItem(item)}>Set price</Button>
                            </Tooltip>
                          ) : item.blocked ? (
                            <Tooltip title={item.blocked}><Typography variant="body2" color="warning.dark">Can't bill yet</Typography></Tooltip>
                          ) : (
                            <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 0.5 }}>
                              ₹{item.amount.toFixed(2)}
                              {canChangePrice(item) && (
                                <Tooltip title="Change price on this bill"><IconButton size="small" aria-label="Change price" onClick={() => setChangeItem(item)}><EditRounded fontSize="inherit" /></IconButton></Tooltip>
                              )}
                            </Box>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                </Box>
              )}
            </Paper>
          </Grid>

          <Grid size={{ xs: 12, md: 4 }}>
            <Paper elevation={0} sx={{ p: 3, borderRadius: 3, border: '1px solid', borderColor: 'divider', position: 'sticky', top: 24 }}>
              <Typography variant="h6" fontWeight="700" mb={3}>Invoice Summary</Typography>
              
              <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 2 }}>
                <Typography color="text.secondary">Gross Amount (before GST)</Typography>
                <Typography fontWeight={600} sx={{ color: previewReady ? undefined : "text.secondary" }}>₹{grossAmount.toFixed(2)}</Typography>
              </Box>

              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
                <Typography color="text.secondary">Discount (₹)</Typography>
                <TextField 
                  size="small" type="number" 
                  value={discount} onChange={e => setDiscount(e.target.value === "" ? "" : Number(e.target.value))}
                  error={discountTooHigh}
                  helperText={discountTooHigh ? (discountAmount < 0 ? "Cannot be negative" : "Above bill total") : undefined}
                  sx={{ width: 100 }}
                  inputProps={{ style: { textAlign: 'right' } }}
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
                  sx={{ mb: 2 }}
                />
              )}
              {/* The bill's discount is before GST: a medicine's rupees off its MRP carry GST, so part
                  of what was typed comes off the GST instead - said here; the gross stays put. */}
              {previewReady && preview.discountGstShare > 0 && (
                <Box sx={{ mb: 2 }}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                    <Typography color="text.secondary">Discount (before GST)</Typography>
                    <Typography fontWeight={600}>-₹{preview.discountAmount.toFixed(2)}</Typography>
                  </Box>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', textAlign: 'right' }}>
                    ₹{preview.discountGiven.toFixed(2)} off MRP, incl. GST ₹{preview.discountGstShare.toFixed(2)}
                  </Typography>
                </Box>
              )}

              <Divider sx={{ mb: 2 }} />

              <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1 }}>
                <Typography color="text.secondary">GST (CGST + SGST)</Typography>
                <Typography fontWeight={600} sx={{ color: previewReady ? undefined : "text.secondary" }}>₹{taxAmount.toFixed(2)}</Typography>
              </Box>
              
              <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 4, mt: 2 }}>
                <Typography variant="h5" fontWeight={800}>Net Total</Typography>
                <Typography variant="h5" fontWeight={800} color={previewReady ? "primary.main" : "text.secondary"}>{discountTooHigh ? "-" : `₹${netAmount.toFixed(2)}`}</Typography>
              </Box>
              {/* The figures are the server's bill; until it answers they are an estimate, and what it refuses is said here. */}
              {!online && selectedItemIds.size > 0 ? (
                <Typography variant="caption" sx={{ display: "block", mt: -3, mb: 2, color: "text.secondary" }}>No network - the total is worked out on this computer. The bill is made at the server's figure when the network is back.</Typography>
              ) : previewRefused && !discountTooHigh ? (
                <Typography variant="caption" color="error" sx={{ display: "block", mt: -3, mb: 2 }}>{previewRefused}</Typography>
              ) : previewDue && !previewReady && !previewRefused ? (
                <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: -3, mb: 2 }}>Working out the bill...</Typography>
              ) : null}

              {online ? (
                <Button
                  variant="contained"
                  fullWidth
                  size="large"
                  startIcon={<ReceiptLongRounded />}
                  disabled={selectedItemIds.size === 0 || isGenerating || discountTooHigh || reasonMissing || !previewReady}
                  onClick={handleGenerateInvoice}
                  sx={{ py: 1.5, borderRadius: 2, fontWeight: 700 }}
                >
                  {isGenerating ? "Generating..." : "Generate Invoice"}
                </Button>
              ) : (
                <Button
                  variant="contained"
                  color="warning"
                  fullWidth
                  size="large"
                  startIcon={<ReceiptLongRounded />}
                  disabled={selectedItemIds.size === 0 || discountAmount < 0 || reasonMissing || !(offlineTotal > 0)}
                  onClick={() => setOfflineCollect(true)}
                  sx={{ py: 1.5, borderRadius: 2, fontWeight: 700 }}
                >
                  Bill and collect (no network)
                </Button>
              )}
            </Paper>
          </Grid>
        </Grid>
      )}

      {/* This patient's invoices - paid history + pending (collectible here) */}
      {selectedPatient && (
        <Paper elevation={0} sx={{ mt: 3, borderRadius: 3, overflow: "hidden", border: "1px solid", borderColor: "divider" }}>
          <Box sx={{ p: 2, borderBottom: "1px solid", borderColor: "divider", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 2, flexWrap: "wrap" }}>
            <Typography variant="h6" fontWeight={700}>This patient's invoices</Typography>
            <Typography variant="body2" sx={{ color: outstanding > 0.005 ? SEMANTIC.danger : "text.secondary", fontWeight: 700 }}>
              Outstanding: {formatINR(outstanding)}
            </Typography>
          </Box>
          {patientInvoices.length === 0 ? (
            <Box sx={{ p: 3, textAlign: "center", color: "text.secondary" }}>No invoices yet for this patient.</Box>
          ) : (
            <Box sx={{ width: "100%", overflowX: "auto" }}>
              <Table sx={{ minWidth: 640 }}>
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ fontWeight: 700 }}>Invoice #</TableCell>
                    <TableCell sx={{ fontWeight: 700 }}>Date</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 700 }}>Amount</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 700 }}>Balance</TableCell>
                    <TableCell sx={{ fontWeight: 700 }}>Status</TableCell>
                    <TableCell align="right" />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {patientInvoices.map((inv) => {
                    const due = Number(inv.balance) > 0.005;
                    return (
                      <TableRow key={inv.invoiceId} hover>
                        <TableCell sx={{ fontFamily: "monospace", fontWeight: 600 }}>{inv.invoiceNumber}</TableCell>
                        <TableCell sx={{ color: "text.secondary" }}>{formatDate(inv.invoiceDate)}</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 600 }}>{formatINR(inv.netAmount)}</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 700, color: due ? SEMANTIC.danger : SEMANTIC.success }}>
                          {due ? formatINR(inv.balance) : "-"}
                        </TableCell>
                        <TableCell><StatusChip label={inv.statusLabel} color={inv.statusColor} /></TableCell>
                        <TableCell align="right">
                          <Button size="small" variant={due ? "contained" : "text"} onClick={() => setInvoiceView(inv.invoiceId)}
                            sx={{ textTransform: "none", ...(due ? {} : { color: "text.secondary" }) }}>
                            {due ? "Collect" : "View"}
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </Box>
          )}
        </Paper>
      )}

      {sellOpen && selectedPatient && (
        <SellPackageDialog patientId={selectedPatient.patientId} patientName={selectedPatient.firstName ? `${selectedPatient.firstName} ${selectedPatient.lastName ?? ""}`.trim() : undefined}
          onClose={() => setSellOpen(false)}
          onSold={(id) => { setSellOpen(false); refetchUnbilled().then(() => setSelectedItemIds((s) => new Set(s).add(id))); }} />
      )}
      <Dialog open={!!cancelPkg} onClose={() => setCancelPkg(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Cancel {cancelPkg?.description}?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>It comes off the patient's charges and its tests leave the lab and radiology lists.</Typography>
          <TextField fullWidth size="small" label="Reason" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} autoFocus />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCancelPkg(null)} sx={{ textTransform: "none" }}>Keep it</Button>
          <Button color="error" variant="contained" disabled={cancelling || cancelReason.trim().length < 3} onClick={cancelPackage} sx={{ textTransform: "none" }}>Cancel package</Button>
        </DialogActions>
      </Dialog>
      {medChange && (
        <ChangePriceDialog itemName={medChange.name} ratePrice={medChange.mrp} maxPrice={medChange.mrp} current={changes[medChange.key]}
          onClose={() => setMedChange(null)}
          onSave={(change) => {
            const key = medChange.key;
            setChanges((c) => { const n = { ...c }; if (change) n[key] = change; else delete n[key]; return n; });
            setMedChange(null);
          }} />
      )}
      {offlineCollect && selectedPatient && (
        <OfflineCollectDialog
          open
          onClose={() => setOfflineCollect(false)}
          title="Bill without network"
          patientName={`${selectedPatient.firstName ?? ""} ${selectedPatient.lastName ?? ""}`.trim() || "Patient"}
          lines={[
            ...selectedItemsList.map((i) => ({ name: i.description, amount: priceOf(i) })),
            ...(discountAmount > 0 ? [{ name: "Discount", amount: -discountAmount }] : []),
            ...(taxAmount > 0 ? [{ name: "GST", amount: Math.round(taxAmount * 100) / 100 }] : []),
          ]}
          total={offlineTotal}
          methods={paymentMethods.filter((m) => !/insurance/i.test(m.methodName)).map((m) => ({ label: m.methodName, value: m.methodName, id: m.paymentMethodId }))}
          onCollect={collectOffline}
        />
      )}
      {changeItem && (
        <ChangePriceDialog itemName={changeItem.description} ratePrice={changeItem.amount} current={changes[changeItem.id]}
          onClose={() => setChangeItem(null)}
          onSave={(change) => {
            const id = changeItem.id;
            setChanges((c) => { const n = { ...c }; if (change) n[id] = change; else delete n[id]; return n; });
            // A charge held only for its price is ready once it has one.
            setSelectedItemIds((sel) => { const n = new Set(sel); if (change) n.add(id); else if (changeItem.blocked) n.delete(id); return n; });
            setChangeItem(null);
          }} />
      )}
      {priceItem?.typedPrices && (priceItem.type === "LAB" || priceItem.type === "RADIOLOGY") && (
        <TypeOrderPriceDialog open kind={priceItem.type} id={priceItem.id} tests={priceItem.typedPrices}
          onClose={() => setPriceItem(null)}
          onSaved={() => { setPriceItem(null); refetchUnbilled(); }} />
      )}

      {invoiceView && (
        <InvoiceViewDialog
          open
          invoiceId={invoiceView}
          onClose={() => setInvoiceView(null)}
          onChanged={() => { refetchBilling(); refetchUnbilled(); }}
        />
      )}

      {/* Payment Modal */}
      <Dialog open={!!generatedInvoice} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: 1 }}>
          <CheckCircleRounded color="success" /> Invoice Created
        </DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" color="text.secondary" mb={3}>
            Invoice <strong>{generatedInvoice?.invoiceNumber}</strong> has been created successfully. Would you like to collect payment now?
          </Typography>
          
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <TextField
              label="Amount to Pay (₹)"
              type="number"
              fullWidth
              value={paymentAmount}
              onChange={e => setPaymentAmount(e.target.value === "" ? "" : Number(e.target.value))}
              inputProps={{ min: 0, max: payableNet, step: "0.01" }}
              error={Number(paymentAmount || 0) > payableNet + 0.005}
              helperText={Number(paymentAmount || 0) > payableNet + 0.005 ? `Cannot exceed the bill of ₹${payableNet.toFixed(2)}` : undefined}
            />
            <Autocomplete
              options={paymentMethods}
              getOptionLabel={(m) => m?.methodName || ""}
              isOptionEqualToValue={(a, b) => a?.paymentMethodId === b?.paymentMethodId}
              value={paymentMethod}
              onChange={(e, val) => setPaymentMethod(val)}
              renderInput={(params) => <TextField {...params} label="Payment Method" />}
            />
          </Box>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setGeneratedInvoice(null)} color="inherit">
            Pay Later
          </Button>
          <Button 
            variant="contained" 
            color="success" 
            onClick={handleProcessPayment}
            disabled={isProcessingPayment || !paymentMethod || !paymentAmount || Number(paymentAmount) <= 0 || Number(paymentAmount) > payableNet + 0.005}
            startIcon={<PaymentRounded />}
          >
            {isProcessingPayment ? "Processing..." : "Collect Payment"}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
