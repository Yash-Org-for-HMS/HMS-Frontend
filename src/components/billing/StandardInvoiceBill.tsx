import BillDocument, { PharmacistBox, type BillHospital } from "@/components/billing/BillDocument";
import { billAmount, billTable, billTd, billTh, billNum } from "@/components/billing/billStyle";
import { billTitle, invoiceMeta } from "@/components/billing/billMeta";
import IpBillDocument from "@/components/billing/IpBillDocument";
import { discountNote } from "@/components/billing/priceableLines";
import { paidTotal, refundedTotal, balanceOf, balanceFromRefunds } from "@/utils/invoiceMoney";
import { formatINR, formatDate, formatDateTime } from "@/utils/format";
import type { InvoiceItem, Payment } from "@/types";

/**
 * The standard printed bill of one invoice (Dec 2026 bill format): OPD, lab
 * and pharmacy bills, whichever screen prints them - the bill window, the lab
 * receipt, the appointment billing screen. One component, so they cannot drift
 * apart again (they had: three "Payment Receipt"s with three sets of fields).
 */
/** A medicine as it left the shelf on this bill: the batches it came from (GET .../dispensed-batches). */
export interface DispensedMedicine {
  medicineId: string;
  medicineName: string;
  batches: { batchNumber: string; expiryDate: string; quantity: number }[];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default function StandardInvoiceBill({ invoice, hospital, dispensedBatches = [] }: { invoice: any; hospital?: BillHospital | null; dispensedBatches?: DispensedMedicine[] }) {
  const hp = hospital ?? invoice?.hospital ?? null;
  // An in-patient bill reads department-wise, exactly as its A4 print does.
  if (invoice?.admissionId) return <IpBillDocument inv={{ ...invoice, hospital: hp }} />;
  const isCancelled = invoice?.invoiceStatus === "CANCELLED" || invoice?.paymentStatus?.statusCode === "CANCELLED";
  const totalPaid = paidTotal(invoice);
  const totalRefunded = refundedTotal(invoice);
  // A voided bill owes nothing, whatever its lines add up to.
  const balance = isCancelled ? 0 : balanceOf(invoice);
  // The part of the balance that is money handed back, not money never taken.
  const reopenedByRefund = balanceFromRefunds(invoice);
  const wholeBalanceIsRefund = reopenedByRefund > 0.005 && reopenedByRefund >= balance - 0.005;
  return (
    <BillDocument
      hospital={hp}
      title={billTitle(invoice.InvoiceItem)}
      {...invoiceMeta(invoice)}
      cancelledWatermark={isCancelled}
      totals={{
        subtotal: Number(invoice.grossAmount || 0),
        discount: Number(invoice.discountAmount || 0),
        discountNote: discountNote(invoice),
        tax: Number(invoice.taxAmount || 0), taxLabel: "Total Tax Amount",
        cgst: Number(invoice.cgstAmount || 0), sgst: Number(invoice.sgstAmount || 0), igst: Number(invoice.igstAmount || 0),
        roundOff: Number(invoice.roundOff || 0),
        total: Number(invoice.netAmount || 0), paid: totalPaid, refunded: totalRefunded, balance,
        balanceNote: reopenedByRefund > 0.005
          ? (wholeBalanceIsRefund
              ? "This bill was paid and then refunded - the balance is the refund, not an unpaid amount."
              : `Includes ${formatINR(reopenedByRefund)} returned by refund.`)
          : undefined,
      }}
      afterTotals={(
        <>
          {/* The payments, as the reference lists them: date, mode, reference, amount. */}
          {invoice.Payment?.length > 0 && (
            <table style={{ ...billTable, marginTop: 12 }}>
              <thead><tr>
                <th style={billTh}>Payment Date</th><th style={billTh}>Mode</th><th style={billTh}>Reference</th>
                <th style={{ ...billTh, ...billNum }}>Amount</th>
              </tr></thead>
              <tbody>
                {invoice.Payment.map((p: Payment, i: number) => (
                  <tr key={i}>
                    <td style={billTd}>{formatDateTime(p.createdAt)}</td>
                    <td style={billTd}>{p.paymentMethod?.methodName || (p.gatewayProvider === "DEPOSIT" ? "Advance" : "-")}</td>
                    <td style={billTd}>{p.transactionReference || "-"}</td>
                    <td style={{ ...billTd, ...billNum }}>{billAmount(p.paidAmount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {/* The dispensing record: which batch left the shelf, so the copy the
              patient keeps can be matched against a recall. Absent when the
              ledger recorded no batch - nothing is better than a guess. */}
          {dispensedBatches.length > 0 && (
            <table style={{ ...billTable, marginTop: 10 }}>
              <thead><tr>
                <th style={billTh}>Medicine Dispensed</th><th style={billTh}>Batch / Exp Date</th>
              </tr></thead>
              <tbody>
                {dispensedBatches.map((m) => (
                  <tr key={m.medicineId}>
                    <td style={billTd}>{m.medicineName}</td>
                    <td style={billTd}>{m.batches.map((b) => `${b.batchNumber} - ${formatDate(b.expiryDate)}${m.batches.length > 1 ? ` (${b.quantity})` : ""}`).join("; ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {/* Money handed back on this bill (completed refunds only). */}
          {(invoice.Refund ?? []).some((r: { refundStatus?: string }) => String(r.refundStatus).toUpperCase() === "COMPLETED") && (
            <table style={{ ...billTable, marginTop: 10 }}>
              <thead><tr>
                <th style={billTh}>Refund Date</th><th style={billTh}>Reason</th>
                <th style={{ ...billTh, ...billNum }}>Amount</th>
              </tr></thead>
              <tbody>
                {(invoice.Refund ?? [])
                  .filter((r: { refundStatus?: string }) => String(r.refundStatus).toUpperCase() === "COMPLETED")
                  .map((r: { refundId?: string; processedAt?: string | null; refundReason?: string | null; refundAmount?: unknown }, i: number) => (
                    <tr key={r.refundId ?? i}>
                      <td style={billTd}>{r.processedAt ? formatDateTime(r.processedAt) : "-"}</td>
                      <td style={billTd}>{r.refundReason || "Refund"}</td>
                      <td style={{ ...billTd, ...billNum }}>{billAmount(Number(r.refundAmount ?? 0))}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
          {/* Medicines on the bill: the registered pharmacist's box. */}
          {(dispensedBatches.length > 0 || invoice.InvoiceItem?.some((it: InvoiceItem) => it.category === "PHARMACY" || it.batchNo)) && <PharmacistBox hospital={hp} />}
        </>
      )}
    >
      {(() => {
        /**
         * The reference's columns. Batch/expiry, maker and unit only
         * when a line carries them (medicines); the GST columns only
         * when something IS taxed - a consultation bill is exempt
         * healthcare and four columns of zeroes would be noise.
         */
        const lines: InvoiceItem[] = invoice.InvoiceItem ?? [];
        const showBatch = lines.some((it) => it.batchNo || it.expiryDate);
        const showMfr = lines.some((it) => it.manufacturer);
        const showHsn = lines.some((it) => it.hsnCode);
        const showTax = lines.some((it) => Number(it.taxPercent ?? 0) > 0);
        // Halved the way the server does (CGST rounded, SGST the rest), in whole paise.
        const halves = (tax: number) => {
          const paise = Math.round(tax * 100);
          const c = Math.round(paise / 2);
          return { cgst: c / 100, sgst: (paise - c) / 100 };
        };
        return (
      <>
      <table style={billTable}>
        <thead><tr>
          <th style={{ ...billTh, width: 24 }}>SI</th>
          <th style={billTh}>Description</th>
          {showBatch && <th style={billTh}>Batch / Exp Date</th>}
          {showHsn && <th style={billTh}>HSN/SAC</th>}
          {showMfr && <th style={billTh}>MFR</th>}
          <th style={{ ...billTh, ...billNum }}>Qty</th>
          <th style={{ ...billTh, ...billNum }}>Rate</th>
          {showTax && <th style={{ ...billTh, ...billNum }}>Taxable Value</th>}
          {showTax && <th style={{ ...billTh, ...billNum }}>CGST Amt/Rate</th>}
          {showTax && <th style={{ ...billTh, ...billNum }}>SGST Amt/Rate</th>}
          <th style={{ ...billTh, ...billNum }}>Payable Amt</th>
        </tr></thead>
        <tbody>
          {lines.map((it, i) => {
            const rate = Number(it.taxPercent ?? 0);
            const tax = Number(it.taxAmount ?? 0);
            // Net of any discount apportioned to the line - the basis the GST report files on.
            const taxable = Number(it.totalPrice ?? 0) - Number(it.discountAmount ?? 0);
            const { cgst, sgst } = halves(tax);
            // A medicine at its MRP (GST inside) before the discount, as it is sold.
            const amount = it.mrpAmount != null ? Number(it.mrpAmount) : Number(it.totalPrice ?? 0) + tax;
            const qty = Number(it.quantity) || 1;
            return (
            <tr key={i}>
              <td style={billTd}>{i + 1}</td>
              <td style={billTd}>{it.description}</td>
              {showBatch && <td style={billTd}>{[it.batchNo, it.expiryDate ? formatDate(it.expiryDate) : null].filter(Boolean).join(" - ") || "-"}</td>}
              {showHsn && <td style={billTd}>{it.hsnCode || "-"}</td>}
              {showMfr && <td style={billTd}>{it.manufacturer || "-"}</td>}
              <td style={{ ...billTd, ...billNum }}>{it.quantity}</td>
              <td style={{ ...billTd, ...billNum }}>{billAmount(amount / qty)}</td>
              {showTax && <td style={{ ...billTd, ...billNum }}>{billAmount(taxable)}</td>}
              {showTax && <td style={{ ...billTd, ...billNum }}>{rate > 0 ? <>{billAmount(cgst)}<br />@{(rate / 2).toFixed(2)}%</> : "-"}</td>}
              {showTax && <td style={{ ...billTd, ...billNum }}>{rate > 0 ? <>{billAmount(sgst)}<br />@{(rate / 2).toFixed(2)}%</> : "-"}</td>}
              <td style={{ ...billTd, ...billNum }}>{billAmount(amount)}</td>
            </tr>
            );
          })}
        </tbody>
      </table>
      {showTax && Number(invoice.discountAmount ?? 0) > 0 && (
        <div style={{ fontSize: 9.5, marginTop: 4 }}>
          Rate and Payable Amt are before the discount; Taxable Value and GST are after it, as GST is charged.
        </div>
      )}
      </>
        );
      })()}
    </BillDocument>
  );
}
