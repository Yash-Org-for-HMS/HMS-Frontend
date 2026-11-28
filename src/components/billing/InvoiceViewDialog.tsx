import { useRef, useState } from "react";
import { usePrintWindow } from "@/utils/usePrintWindow";
import { printHtml } from "@/utils/printHtml";
import { paidTotal, refundedTotal, balanceOf, isSettled, balanceFromRefunds } from "@/utils/invoiceMoney";
import { getApiErrorMessage, apiErrorText } from "@/utils/apiError";
import { formatINR, formatDate } from "@/utils/format";
import { useQuery } from "@tanstack/react-query";
import {
  Dialog, DialogTitle, DialogContent, DialogActions, Button, Box, Typography, TextField, MenuItem, Grid,
} from "@mui/material";
import { CloseRounded, PrintRounded, PaymentRounded, CheckCircleRounded, BlockRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import type { InvoiceDetail, BillingLookups, InvoiceItem, Payment } from "@/types";
import BillDocument from "@/components/billing/BillDocument";
import RefundSection from "@/components/billing/RefundSection";
import VoidMedicinesDeclaration from "@/components/billing/VoidMedicinesDeclaration";
import {
  useOutstandingMedicines, declarationReady, declarationPayload, writesOff, type MedicineChoices,
} from "@/components/billing/voidMedicines";
import ChangePriceDialog, { type PriceChange } from "@/components/billing/ChangePriceDialog";
import SocChargePicker, { type PickedCharge } from "@/components/billing/SocChargePicker";
import { priceableLines, medicineMrp, shownUnitPrice, discountNote } from "@/components/billing/priceableLines";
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
interface DispensedMedicine {
  medicineId: string;
  medicineName: string;
  batches: { batchNumber: string; expiryDate: string; quantity: number }[];
}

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
    printHtml(receiptRef.current.innerHTML, {
      title: invoice?.invoiceNumber || "Receipt",
      extraCss: "@media print{@page{margin:1cm}body{font-family:Inter,Arial,sans-serif;color:#1f2937}}",
    });
  };

  const cell: React.CSSProperties = { padding: "6px 8px", borderBottom: "1px solid #eee", fontSize: 13 };

  return (
    <>
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        Invoice {invoice?.invoiceNumber || ""}
        <Button onClick={onClose} sx={{ minWidth: 0, p: 1, color: "text.secondary" }}><CloseRounded /></Button>
      </DialogTitle>
      <DialogContent dividers>
        {isLoading ? <ListSkeleton />
          : isError ? <ErrorState message={apiErrorText(error)} onRetry={() => refetch()} />
          : invoice ? (
            <>
              <Box ref={receiptRef}>
                <BillDocument
                  hospital={hp}
                  title="Payment Receipt"
                  metaLeft={[
                    { label: "Receipt", value: invoice.invoiceNumber },
                    { label: "Date", value: formatDate(invoice.invoiceDate) },
                  ]}
                  metaRight={[
                    { label: "Patient", value: invoice.patient ? `${invoice.patient.firstName} ${invoice.patient.lastName}` : "-" },
                    { label: "UHID", value: invoice.patient?.uhidNumber || "-" },
                  ]}
                  totals={{
                    subtotal: Number(invoice.grossAmount || 0),
                    discount: Number(invoice.discountAmount || 0),
                    discountNote: discountNote(invoice),
                    tax: Number(invoice.taxAmount || 0), taxLabel: "Tax (CGST+SGST)",
                    cgst: Number(invoice.cgstAmount || 0), sgst: Number(invoice.sgstAmount || 0),
                    roundOff: Number(invoice.roundOff || 0),
                    total: Number(invoice.netAmount || 0), paid: totalPaid, refunded: totalRefunded, balance,
                    balanceNote: reopenedByRefund > 0.005
                      ? (wholeBalanceIsRefund
                          ? "This bill was paid and then refunded - the balance is the refund, not an unpaid amount."
                          : `Includes ${formatINR(reopenedByRefund)} returned by refund.`)
                      : undefined,
                  }}
                  afterTotals={(invoice.Payment?.length > 0 || dispensedBatches.length > 0) ? (
                    <>
                      {/* The dispensing record. A counter bill printed the
                          medicine and the price but never which batch left the
                          shelf, so the copy the patient keeps could not be
                          matched against a recall. Absent on a bill dispensed
                          before the ledger recorded a batch - printing nothing
                          is better than printing a guess. */}
                      {dispensedBatches.length > 0 && (
                        <div style={{ marginTop: 16 }}>
                          <div style={{ fontSize: 11, fontWeight: 700, color: "#6b7280", letterSpacing: 1, marginBottom: 6 }}>
                            MEDICINES DISPENSED - BATCH &amp; EXPIRY
                          </div>
                          {dispensedBatches.map((m) => (
                            <div key={m.medicineId} style={{ fontSize: 12, color: "#4b5563", marginTop: 4 }}>
                              <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                                <span style={{ fontWeight: 600 }}>{m.medicineName}</span>
                                <span style={{ textAlign: "right" }}>
                                  {m.batches.map((b) => `${b.batchNumber} · exp ${formatDate(b.expiryDate)}${m.batches.length > 1 ? ` (${b.quantity})` : ""}`).join("; ")}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                      {invoice.Payment?.length > 0 && (
                        <div style={{ marginTop: 16 }}>
                          <div style={{ fontSize: 11, fontWeight: 700, color: "#6b7280", letterSpacing: 1, marginBottom: 6 }}>PAYMENTS</div>
                          {invoice.Payment.map((p: Payment, i: number) => (
                            <div key={i} style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#4b5563", marginTop: 4 }}>
                              <span>{formatDate(p.createdAt)} · {p.paymentMethod?.methodName || "-"}</span>
                              <span>{formatINR(p.paidAmount)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  ) : undefined}
                >
                  {(() => {
                    const showHsn = invoice.InvoiceItem?.some((it: InvoiceItem) => it.hsnCode);
                    /**
                     * Does any line actually carry GST?
                     *
                     * The HSN column was added here without the tax columns that
                     * give it meaning, so a taxed invoice printed a code and no
                     * rate, no taxable value and no CGST/SGST - which is not a
                     * tax invoice, and is exactly what Rule 46 requires. The IPD
                     * bill has had these columns all along; this one had not.
                     *
                     * Only shown when something IS taxed: a hospital's ordinary
                     * invoice is entirely exempt healthcare, and four empty
                     * columns of zeroes on every consultation bill would be
                     * worse than the omission.
                     */
                    const showTax = invoice.InvoiceItem?.some((it: InvoiceItem) => Number(it.taxPercent ?? 0) > 0);
                    // Halved the same way the server does: CGST rounded, SGST
                    // the remainder, so the two always re-add to the tax.
                    // In whole paise: 2.03 / 2 is 1.015, which floating point rounded
                    // DOWN to 1.01 while the server (decimal, half up) made it 1.02 -
                    // the line and the totals then showed CGST and SGST swapped.
                    const halves = (tax: number) => {
                      const paise = Math.round(tax * 100);
                      const c = Math.round(paise / 2);
                      return { cgst: c / 100, sgst: (paise - c) / 100 };
                    };
                    return (
                  <>
                  <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: 12 }}>
                    <thead><tr>
                      <th style={{ ...cell, textAlign: "left", fontWeight: 700 }}>Description</th>
                      {showHsn && <th style={{ ...cell, textAlign: "left", fontWeight: 700 }}>HSN/SAC</th>}
                      <th style={{ ...cell, textAlign: "center", fontWeight: 700 }}>Qty</th>
                      <th style={{ ...cell, textAlign: "right", fontWeight: 700 }}>Rate</th>
                      {showTax && <th style={{ ...cell, textAlign: "right", fontWeight: 700 }}>GST</th>}
                      {showTax && <th style={{ ...cell, textAlign: "right", fontWeight: 700 }}>Taxable</th>}
                      {showTax && <th style={{ ...cell, textAlign: "right", fontWeight: 700 }}>CGST</th>}
                      {showTax && <th style={{ ...cell, textAlign: "right", fontWeight: 700 }}>SGST</th>}
                      <th style={{ ...cell, textAlign: "right", fontWeight: 700 }}>Amount</th>
                    </tr></thead>
                    <tbody>
                      {invoice.InvoiceItem?.map((it: InvoiceItem, i: number) => {
                        const rate = Number(it.taxPercent ?? 0);
                        const tax = Number(it.taxAmount ?? 0);
                        // Net of any discount apportioned to the line - the same
                        // basis the GST report files on, so the bill and the
                        // return cannot disagree.
                        const taxable = Number(it.totalPrice ?? 0) - Number(it.discountAmount ?? 0);
                        const { cgst, sgst } = halves(tax);
                        // A medicine at its MRP (GST inside) before the discount, as it is sold.
                        const amount = it.mrpAmount != null ? Number(it.mrpAmount) : Number(it.totalPrice ?? 0) + tax;
                        const qty = Number(it.quantity) || 1;
                        return (
                        <tr key={i}>
                          <td style={cell}>{it.description}</td>
                          {showHsn && <td style={cell}>{it.hsnCode || "-"}</td>}
                          <td style={{ ...cell, textAlign: "center" }}>{it.quantity}</td>
                          <td style={{ ...cell, textAlign: "right" }}>{formatINR(amount / qty)}</td>
                          {showTax && <td style={{ ...cell, textAlign: "right" }}>{rate > 0 ? `${rate}%` : "Exempt"}</td>}
                          {showTax && <td style={{ ...cell, textAlign: "right" }}>{formatINR(taxable)}</td>}
                          {showTax && <td style={{ ...cell, textAlign: "right" }}>{rate > 0 ? formatINR(cgst) : "-"}</td>}
                          {showTax && <td style={{ ...cell, textAlign: "right" }}>{rate > 0 ? formatINR(sgst) : "-"}</td>}
                          <td style={{ ...cell, textAlign: "right" }}>{formatINR(amount)}</td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {showTax && Number(invoice.discountAmount ?? 0) > 0 && (
                    <div style={{ fontSize: 10, color: "#6b7280", marginTop: -8, marginBottom: 12 }}>
                      Rate and Amount are before the discount; Taxable and GST are after it, as GST is charged.
                    </div>
                  )}
                  </>
                    );
                  })()}
                </BillDocument>
              </Box>

              {priceLines.length > 0 && (
                <Box sx={{ mt: 3, p: 2, borderRadius: 2, border: "1px dashed", borderColor: "divider" }}>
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
                <Box sx={{ mt: 3, p: 2, borderRadius: 2, border: "1px dashed", borderColor: "divider" }}>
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

              {/* Record payment (only if balance outstanding, and not in read-only oversight mode) */}
              {fullyPaid ? (
                <Box sx={{ mt: 3, display: "flex", alignItems: "center", justifyContent: "center", gap: 1, color: SEMANTIC.success }}>
                  <CheckCircleRounded /> <Typography sx={{ fontWeight: 700 }}>Fully paid</Typography>
                </Box>
              ) : readOnly ? (
                <Box sx={{ mt: 3, p: 2, borderRadius: 2, bgcolor: "rgba(239,68,68,0.06)", border: "1px dashed rgba(239,68,68,0.3)", textAlign: "center" }}>
                  <Typography variant="body2" sx={{ color: SEMANTIC.danger, fontWeight: 700 }}>Balance due: {formatINR(balance)}</Typography>
                  <Typography variant="caption" sx={{ color: "text.secondary" }}>Collect payment from the Billing panel</Typography>
                </Box>
              ) : (
                <Box sx={{ mt: 3, p: 2, borderRadius: 2, bgcolor: "rgba(16,185,129,0.06)", border: "1px dashed rgba(16,185,129,0.3)" }}>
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
                    <Grid size={{ xs: 5 }}>
                      <TextField fullWidth size="small" type="number" label="Amount (₹)" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={String(balance.toFixed(2))}
                        inputProps={{ min: 0, max: balance, step: "0.01" }}
                        error={Number(amount) > balance + 0.005}
                        helperText={Number(amount) > balance + 0.005 ? `Max ₹${balance.toFixed(2)}` : " "} />
                    </Grid>
                    <Grid size={{ xs: 4 }}>
                      <TextField select fullWidth size="small" label="Method" value={methodId} onChange={(e) => setMethodId(e.target.value)}>
                        {counterMethods.map((m) => <MenuItem key={m.paymentMethodId} value={m.paymentMethodId}>{m.methodName}</MenuItem>)}
                      </TextField>
                    </Grid>
                    <Grid size={{ xs: 3 }}>
                      <Button fullWidth variant="contained" disabled={paying || !amount || Number(amount) <= 0 || Number(amount) > balance + 0.005 || !methodId} onClick={pay}
                        startIcon={paying ? <HeartbeatLoader size={22} /> : <PaymentRounded />}
                        sx={{ height: 40, bgcolor: SEMANTIC.success, "&:hover": { bgcolor: SEMANTIC.successDark } }}>Pay</Button>
                    </Grid>
                    <Grid size={{ xs: 12 }}>
                      <Button size="small" onClick={() => setAmount(balance.toFixed(2))} sx={{ textTransform: "none", color: wholeBalanceIsRefund ? "text.secondary" : SEMANTIC.success, p: 0, minWidth: 0 }}>
                        {wholeBalanceIsRefund ? "Charge again" : "Pay full balance"} ({formatINR(balance)})
                      </Button>
                    </Grid>
                  </Grid>
                </Box>
              )}

              {/* Refunding belongs to the INVOICE, not to the appointment that
                  created it - this dialog is the only way most invoices are ever
                  opened (IPD bills and hand-generated OPD invoices have no
                  appointment at all). */}
              {/* The gap lives here, not inside RefundSection. Its other mount
                  point is a flex column that supplies its own gap, so a margin
                  baked into the shared component doubled up there. */}
              <Box sx={{ mt: 3 }}>
                <RefundSection
                  invoice={invoice}
                  readOnly={readOnly}
                  paymentMethods={counterMethods}
                  onChanged={async () => { await refetch(); onChanged?.(); }}
                />
              </Box>
            </>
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
