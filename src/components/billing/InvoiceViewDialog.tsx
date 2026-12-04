import { useRef, useState } from "react";
import { usePrintWindow } from "@/utils/usePrintWindow";
import { printHtml } from "@/utils/printHtml";
import { paidTotal, refundedTotal, balanceOf, isSettled, balanceFromRefunds } from "@/utils/invoiceMoney";
import { getApiErrorMessage, apiErrorText } from "@/utils/apiError";
import { formatINR } from "@/utils/format";
import { useQuery } from "@tanstack/react-query";
import {
  Dialog, DialogTitle, DialogContent, DialogActions, Button, Box, Typography, TextField, MenuItem, Grid,
} from "@mui/material";
import { CloseRounded, PrintRounded, PaymentRounded, CheckCircleRounded, BlockRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import type { InvoiceDetail, BillingLookups, InvoiceItem } from "@/types";
import StandardInvoiceBill, { type DispensedMedicine } from "@/components/billing/StandardInvoiceBill";
import RefundSection from "@/components/billing/RefundSection";
import VoidMedicinesDeclaration from "@/components/billing/VoidMedicinesDeclaration";
import {
  useOutstandingMedicines, declarationReady, declarationPayload, writesOff, type MedicineChoices,
} from "@/components/billing/voidMedicines";
import ChangePriceDialog, { type PriceChange } from "@/components/billing/ChangePriceDialog";
import SocChargePicker, { type PickedCharge } from "@/components/billing/SocChargePicker";
import { priceableLines, medicineMrp, shownUnitPrice } from "@/components/billing/priceableLines";
import HeartbeatLoader from "../HeartbeatLoader";
import { ListSkeleton } from "../TableRowsSkeleton";
import ErrorState from "../ErrorState";
import { useToast } from "@/providers/ToastContext";
import { SEMANTIC, BRAND } from "@/styles/accents";


interface Props {
  open: boolean;
  invoiceId: string;
  onClose: () => void;
  onChanged?: () => void;
  /** Hide the "Collect Payment" form - used by the read-only admin oversight view. */
  readOnly?: boolean;
  /**
   * Which billing mount to read through.
   *
   * Reception and hospital admin use their own; the pharmacy and lab panels
   * pass theirs, which is guarded for their role and scoped to their
   * department. Hardcoding reception's here is what would make this dialog
   * 403 the moment it opened from anywhere else.
   */
  basePath?: string;
}

/** Batch and expiry per medicine on a bill, derived from the stock ledger. */

export default function InvoiceViewDialog({ open, invoiceId, onClose, onChanged, readOnly = false, basePath = "/reception/billing" }: Props) {
  const openPrint = usePrintWindow();
  const toast = useToast();
  const receiptRef = useRef<HTMLDivElement>(null);

  // Which batch each medicine on this bill came off. Derived server-side from
  // the stock ledger: the invoice is written BEFORE the stock moves (dispensing
  // happens at payment), so there is nothing to store on the line at the time,
  // and one medicine can come off several batches.
  const { data: dispensedBatches = [] } = useQuery<DispensedMedicine[]>({
    queryKey: ["dispensed-batches", basePath, invoiceId],
    queryFn: async () => (await axiosInstance.get(`${basePath}/invoices/${invoiceId}/dispensed-batches`)).data.data,
    enabled: !!invoiceId && open,
  });
  const [amount, setAmount] = useState("");
  const [methodId, setMethodId] = useState("");
  const [paying, setPaying] = useState(false);
  const [voiding, setVoiding] = useState(false);
  // The void endpoint requires a reason (min 3 chars) - it is an audited
  // financial action. This used to be a window.confirm, which cannot collect
  // one, so every void returned 400 and the invoice never cancelled.
  const [voidOpen, setVoidOpen] = useState(false);
  const [voidReason, setVoidReason] = useState("");
  // A bill with medicines still out says what became of each one in the void.
  const [voidChoices, setVoidChoices] = useState<MedicineChoices>({});
  const { medicines: voidMeds, isLoading: voidMedsLoading } = useOutstandingMedicines(invoiceId, voidOpen, basePath);
  const voidWritesOff = writesOff(voidMeds, voidChoices);

  const { data: lookups } = useQuery<BillingLookups>({
    queryKey: ["billing-lookups", basePath],
    queryFn: async () => (await axiosInstance.get(`${basePath}/lookups`)).data.data,
    enabled: open,
  });
  // The payer settles an insured bill through Claims, never at the counter.
  const counterMethods = (lookups?.methods || []).filter((m) => !/insurance/i.test(m.methodName));
  const { data: invoice, isLoading, isError, error, refetch } = useQuery<InvoiceDetail>({
    queryKey: ["invoice-detail", invoiceId],
    queryFn: async () => (await axiosInstance.get(`${basePath}/invoices/${invoiceId}/detail`)).data.data,
    enabled: open && !!invoiceId,
  });

  const totalPaid = paidTotal(invoice);
  const totalRefunded = refundedTotal(invoice);
  const balance = invoice ? balanceOf(invoice) : 0;
  // How much of that balance is money handed back rather than money never
  // collected. Non-zero means this bill WAS settled and was then refunded.
  const reopenedByRefund = invoice ? balanceFromRefunds(invoice) : 0;
  const wholeBalanceIsRefund = reopenedByRefund > 0.005 && reopenedByRefund >= balance - 0.005;
  const fullyPaid = invoice?.paymentStatus?.statusCode === "PAID" || isSettled(invoice);

  const hp = invoice?.hospital;

  // Change a line's price while nothing is paid (this bill only, with a reason).
  const priceLines = readOnly ? [] : priceableLines(invoice, totalPaid);
  const [priceLine, setPriceLine] = useState<InvoiceItem | null>(null);
  const changeLinePrice = async (line: InvoiceItem, change: PriceChange | null) => {
    // Back to the rate card: the server restores the price the line was billed at.
    const body = change ?? { reset: true };
    try {
      await axiosInstance.put(`${basePath}/invoices/${invoiceId}/items/${line.invoiceItemId}/price`, body);
      toast.success("Price changed on this bill");
      setPriceLine(null);
      await refetch();
      onChanged?.();
    } catch (e) {
      toast.error(getApiErrorMessage(e, "Couldn't change the price"));
    }
  };

  // Add a charge that was missed: a rate-card pick (the server prices it) or a
  // typed line. Only on an OPD bill that is not settled, refunded or cancelled,
  // and only through reception's mount (the one that takes new lines). A
  // discharge bill gets its extra charges on the discharge bill.
  const canAddLines = !readOnly && basePath === "/reception/billing" && !!invoice && !invoice.admissionId
    && invoice.invoiceStatus !== "CANCELLED" && !fullyPaid && totalRefunded <= 0;
  const [socOpen, setSocOpen] = useState(false);
  const [lineDesc, setLineDesc] = useState("");
  const [lineQty, setLineQty] = useState("1");
  const [linePrice, setLinePrice] = useState("");
  const [addingLine, setAddingLine] = useState(false);
  const lineQtyOk = Number.isInteger(Number(lineQty)) && Number(lineQty) >= 1 && Number(lineQty) <= 999;
  const linePriceOk = linePrice !== "" && Number(linePrice) > 0 && Number(linePrice) <= 10_000_000;
  const addLine = async (body: Record<string, unknown>, done: string) => {
    setAddingLine(true);
    try {
      await axiosInstance.post(`${basePath}/invoices/${invoiceId}/items`, body);
      toast.success(done);
      await refetch();
      onChanged?.();
      return true;
    } catch (e) {
      toast.error(getApiErrorMessage(e, "Couldn't add the charge"));
      return false;
    } finally {
      setAddingLine(false);
    }
  };
  const addSocCharge = (c: PickedCharge) => {
    setSocOpen(false);
    void addLine(c.priceAtBilling ? { chargeItemId: c.chargeItemId, unitPrice: c.price } : { chargeItemId: c.chargeItemId }, "Charge added");
  };
  const addTypedLine = async () => {
    if (!lineDesc.trim() || !lineQtyOk || !linePriceOk) return;
    if (await addLine({ description: lineDesc.trim(), quantity: Number(lineQty), unitPrice: Number(linePrice) }, "Item added")) {
      setLineDesc(""); setLineQty("1"); setLinePrice("");
    }
  };

  const pay = async () => {
    const amt = Number(amount);
    if (!amt || amt <= 0 || !methodId) return;
    setPaying(true);
    try {
      await axiosInstance.post(`${basePath}/invoices/${invoiceId}/payment`, { amount: amt, paymentMethodId: methodId });
      toast.success("Payment recorded");
      setAmount("");
      await refetch();
      onChanged?.();
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Payment failed"));
    } finally {
      setPaying(false);
    }
  };

  // A voidable invoice: OPD (not IPD), not already cancelled, and nothing net
  // collected on it. Voiding frees its charges to be re-billed correctly.
  const isCancelled = invoice?.invoiceStatus === "CANCELLED" || invoice?.paymentStatus?.statusCode === "CANCELLED";
  const canVoid = !readOnly && !!invoice && !invoice.admissionId && !isCancelled && (totalPaid - totalRefunded) <= 0.005;

  const voidInvoice = async () => {
    const reason = voidReason.trim();
    if (reason.length < 3) return;
    setVoiding(true);
    try {
      const res = await axiosInstance.post(`${basePath}/invoices/${invoiceId}/cancel`, {
        reason,
        ...(voidMeds.length ? { medicines: declarationPayload(voidMeds, voidChoices) } : {}),
      });
      // The server says when the void only got RAISED (a medicine not returned).
      toast.success(res.data?.message || "Invoice voided");
      setVoidOpen(false);
      setVoidReason("");
      setVoidChoices({});
      onChanged?.();
      onClose();
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Could not void invoice"));
    } finally {
      setVoiding(false);
    }
  };

  const print = () => {
    if (!receiptRef.current) return;
    // Page size, margins and the per-page footer travel inside the document (BillPageCss).
    printHtml(receiptRef.current.innerHTML, { title: invoice?.invoiceNumber || "Bill" });
  };

  return (
    <>
    {/* Two sides: the bill as printed on the left, and everything the desk
        does with it (payment, refund, add a charge, change a price) on the
        right, always in view. They sat under the whole bill before, so the
        desk scrolled past every line to find them. */}
    <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth PaperProps={{ sx: { height: { md: "90vh" } } }}>
      <DialogTitle sx={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        Invoice {invoice?.invoiceNumber || ""}
        <Button onClick={onClose} sx={{ minWidth: 0, p: 1, color: "text.secondary" }}><CloseRounded /></Button>
      </DialogTitle>
      <DialogContent dividers sx={{ p: 0, display: "flex", overflow: { xs: "auto", md: "hidden" } }}>
        {isLoading ? <Box sx={{ p: 3, flex: 1 }}><ListSkeleton /></Box>
          : isError ? <Box sx={{ p: 3, flex: 1 }}><ErrorState message={apiErrorText(error)} onRetry={() => refetch()} /></Box>
          : invoice ? (
            <Box sx={{ flex: 1, minWidth: 0, display: "grid", gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "minmax(0, 1fr) 400px" } }}>
              <Box sx={{ order: { xs: 2, md: 1 }, minWidth: 0, overflowY: { md: "auto" }, p: 3 }}>
              <Box ref={receiptRef}>
                <StandardInvoiceBill invoice={invoice} hospital={hp} dispensedBatches={dispensedBatches} />
              </Box>
              </Box>

              <Box sx={{
                order: { xs: 1, md: 2 }, minWidth: 0, overflowY: { md: "auto" }, p: 2.5,
                bgcolor: "background.default", borderLeft: { md: "1px solid" }, borderBottom: { xs: "1px solid", md: "none" }, borderColor: "divider",
                display: "flex", flexDirection: "column", gap: 2,
              }}>
              {/* Where the bill stands, at a glance. */}
              <Box sx={{ p: 2, borderRadius: 2, bgcolor: "background.paper", border: "1px solid", borderColor: "divider" }}>
                {([
                  ["Bill total", Number(invoice.netAmount || 0)],
                  ["Paid", totalPaid],
                  ...(totalRefunded > 0.005 ? [["Refunded", totalRefunded] as [string, number]] : []),
                ] as [string, number][]).map(([label, v]) => (
                  <Box key={label} sx={{ display: "flex", justifyContent: "space-between", py: 0.25 }}>
                    <Typography variant="body2" sx={{ color: "text.secondary" }}>{label}</Typography>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>{formatINR(v)}</Typography>
                  </Box>
                ))}
                <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mt: 1, pt: 1, borderTop: "1px solid", borderColor: "divider" }}>
                  {isCancelled ? (
                    <Typography sx={{ fontWeight: 700, color: "text.secondary" }}>Cancelled bill</Typography>
                  ) : fullyPaid ? (
                    <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, color: SEMANTIC.success }}>
                      <CheckCircleRounded fontSize="small" /> <Typography sx={{ fontWeight: 700 }}>Fully paid</Typography>
                    </Box>
                  ) : (
                    <>
                      <Typography sx={{ fontWeight: 700 }}>Balance due</Typography>
                      <Typography sx={{ fontWeight: 800, fontSize: 20, color: SEMANTIC.danger }}>{formatINR(balance)}</Typography>
                    </>
                  )}
                </Box>
                {!fullyPaid && !isCancelled && readOnly && (
                  <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mt: 0.5 }}>Collect payment from the Billing panel</Typography>
                )}
              </Box>

              {/* Record payment (only if balance outstanding, and not in read-only oversight mode) */}
              {!fullyPaid && !readOnly && (
                <Box sx={{ p: 2, borderRadius: 2, bgcolor: "rgba(16,185,129,0.06)", border: "1px dashed rgba(16,185,129,0.3)" }}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 700, color: SEMANTIC.success, mb: wholeBalanceIsRefund ? 1 : 1.5 }}>
                    {wholeBalanceIsRefund ? "Collect Payment again" : "Collect Payment"}
                  </Typography>
                  {/* Without this the box is identical to a never-paid bill, so
                      collect → refund → collect → refund runs indefinitely with
                      nothing on screen saying a round trip already happened. */}
                  {wholeBalanceIsRefund && (
                    <Typography variant="caption" sx={{ display: "block", mb: 1.5, color: SEMANTIC.warning, fontWeight: 600 }}>
                      {formatINR(totalRefunded)} was already refunded on this bill. Taking payment again starts a new
                      payment, which can then be refunded again - only do this if the patient is genuinely paying once more.
                    </Typography>
                  )}
                  <Grid container spacing={1.5}>
                    <Grid size={{ xs: 6 }}>
                      <TextField fullWidth size="small" type="number" label="Amount (₹)" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={String(balance.toFixed(2))}
                        inputProps={{ min: 0, max: balance, step: "0.01" }}
                        error={Number(amount) > balance + 0.005}
                        helperText={Number(amount) > balance + 0.005 ? `Max ₹${balance.toFixed(2)}` : " "} />
                    </Grid>
                    <Grid size={{ xs: 6 }}>
                      <TextField select fullWidth size="small" label="Method" value={methodId} onChange={(e) => setMethodId(e.target.value)}>
                        {counterMethods.map((m) => <MenuItem key={m.paymentMethodId} value={m.paymentMethodId}>{m.methodName}</MenuItem>)}
                      </TextField>
                    </Grid>
                    <Grid size={{ xs: 12 }} sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                      <Button size="small" onClick={() => setAmount(balance.toFixed(2))} sx={{ textTransform: "none", color: wholeBalanceIsRefund ? "text.secondary" : SEMANTIC.success, p: 0, minWidth: 0, mr: "auto" }}>
                        {wholeBalanceIsRefund ? "Charge again" : "Pay full balance"} ({formatINR(balance)})
                      </Button>
                      <Button variant="contained" disabled={paying || !amount || Number(amount) <= 0 || Number(amount) > balance + 0.005 || !methodId} onClick={pay}
                        startIcon={paying ? <HeartbeatLoader size={22} /> : <PaymentRounded />}
                        sx={{ height: 40, px: 3, bgcolor: SEMANTIC.success, "&:hover": { bgcolor: SEMANTIC.successDark } }}>Pay</Button>
                    </Grid>
                  </Grid>
                </Box>
              )}

              {/* Refunding belongs to the INVOICE, not to the appointment that
                  created it - this dialog is the only way most invoices are ever
                  opened (IPD bills and hand-generated OPD invoices have no
                  appointment at all). The column's gap spaces it: RefundSection
                  has no margin of its own (its other mount is a flex column too). */}
              <RefundSection
                invoice={invoice}
                readOnly={readOnly}
                paymentMethods={counterMethods}
                onChanged={async () => { await refetch(); onChanged?.(); }}
              />

              {priceLines.length > 0 && (
                <Box sx={{ p: 2, borderRadius: 2, border: "1px dashed", borderColor: "divider", bgcolor: "background.paper" }}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.5 }}>Change a price</Typography>
                  <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mb: 1 }}>For this bill only - the rate card stays as it is. A reason is required.</Typography>
                  {priceLines.map((l) => (
                    <Box key={l.invoiceItemId} sx={{ display: "flex", alignItems: "center", gap: 1, py: 0.5 }}>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography variant="body2" noWrap title={l.description ?? ""}>{l.description}</Typography>
                        {l.originalUnitPrice != null && (
                          <Typography variant="caption" sx={{ color: "warning.dark" }}>Was {formatINR(Number(l.originalUnitPrice))} - {l.priceChangeReason}</Typography>
                        )}
                      </Box>
                      <Typography variant="body2" fontWeight={600}>{formatINR(shownUnitPrice(l))}{l.quantity > 1 ? ` x ${l.quantity}` : ""}</Typography>
                      <Button size="small" onClick={() => setPriceLine(l)} sx={{ textTransform: "none" }}>Change</Button>
                    </Box>
                  ))}
                </Box>
              )}
              {priceLine && (
                <ChangePriceDialog itemName={priceLine.description ?? "Charge"} ratePrice={medicineMrp(priceLine) ?? Number(priceLine.originalUnitPrice ?? priceLine.unitPrice)} maxPrice={medicineMrp(priceLine)}
                  current={priceLine.originalUnitPrice != null ? { price: shownUnitPrice(priceLine), reason: priceLine.priceChangeReason ?? "" } : null}
                  onClose={() => setPriceLine(null)} onSave={(c) => changeLinePrice(priceLine, c)} />
              )}

              {canAddLines && (
                <Box sx={{ p: 2, borderRadius: 2, border: "1px dashed", borderColor: "divider", bgcolor: "background.paper" }}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.5 }}>Add a charge</Typography>
                  <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mb: 1.5 }}>
                    Something missing from this bill? Pick it from the rate card (priced automatically), or type it in.
                  </Typography>
                  <Button size="small" variant="outlined" disabled={addingLine} onClick={() => setSocOpen(true)} sx={{ textTransform: "none", mb: 1.5 }}>
                    Pick from Schedule of Charges
                  </Button>
                  <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start", flexWrap: "wrap" }}>
                    <TextField size="small" label="Item" placeholder="e.g. Dressing" value={lineDesc} onChange={(e) => setLineDesc(e.target.value)} sx={{ flex: 2, minWidth: 180 }} inputProps={{ maxLength: 200 }} />
                    <TextField size="small" label="Qty" type="number" value={lineQty} onChange={(e) => setLineQty(e.target.value)} error={lineQty !== "" && !lineQtyOk} inputProps={{ min: 1, max: 999 }} sx={{ width: 80 }} />
                    <TextField size="small" label="Price (Rs)" type="number" value={linePrice} onChange={(e) => setLinePrice(e.target.value)} error={linePrice !== "" && !linePriceOk} inputProps={{ min: 0.01, step: "0.01" }} sx={{ width: 130 }} />
                    <Button variant="outlined" disabled={addingLine || !lineDesc.trim() || !lineQtyOk || !linePriceOk} onClick={addTypedLine} sx={{ textTransform: "none" }}>
                      {addingLine ? "Adding..." : "Add"}
                    </Button>
                  </Box>
                  <SocChargePicker side="OPD" open={socOpen} onClose={() => setSocOpen(false)} onPick={addSocCharge} accent={BRAND.action} />
                </Box>
              )}
              </Box>
            </Box>
          ) : null}
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button onClick={onClose} color="inherit">Close</Button>
        {canVoid && (
          <Button variant="outlined" color="error" startIcon={<BlockRounded />} disabled={voiding} onClick={() => setVoidOpen(true)}
            sx={{ mr: "auto" }}>{voiding ? "Voiding…" : "Void invoice"}</Button>
        )}
        {invoice?.admissionId && (
          <Button variant="outlined" startIcon={<PrintRounded />} disabled={!invoice}
            onClick={() => openPrint(`${basePath}/invoices/${invoiceId}/ip-bill/print`)}
            sx={{ borderColor: BRAND.action, color: BRAND.actionDark }}>Print IP Bill</Button>
        )}
        <Button variant="contained" startIcon={<PrintRounded />} disabled={!invoice} onClick={print}>{invoice?.admissionId ? "Receipt" : "Print"}</Button>
      </DialogActions>
    </Dialog>

    <Dialog open={voidOpen} onClose={() => setVoidOpen(false)} maxWidth={voidMeds.length ? "sm" : "xs"} fullWidth>
      <DialogTitle>Void this invoice?</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Its charges return to unbilled so they can be re-invoiced. This can't be undone.
        </Typography>
        <TextField
          autoFocus fullWidth multiline minRows={2} label="Reason" required
          value={voidReason} onChange={(e) => setVoidReason(e.target.value)}
          placeholder="e.g. duplicate invoice raised in error"
          helperText="Recorded against the void in the audit trail."
          sx={{ mb: voidMeds.length ? 2 : 0 }}
        />
        <VoidMedicinesDeclaration medicines={voidMeds} choices={voidChoices} onChange={setVoidChoices} />
      </DialogContent>
      <DialogActions>
        <Button onClick={() => setVoidOpen(false)}>Cancel</Button>
        <Button color="error" variant="contained" onClick={voidInvoice}
          disabled={voiding || voidMedsLoading || voidReason.trim().length < 3 || !declarationReady(voidMeds, voidChoices)}>
          {voiding ? "Voiding…" : voidWritesOff ? "Raise void for approval" : "Void invoice"}
        </Button>
      </DialogActions>
    </Dialog>
    </>
  );
}
