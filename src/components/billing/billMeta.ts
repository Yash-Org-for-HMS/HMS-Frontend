import { formatDateTime } from "@/utils/format";
import type { BillMetaItem } from "@/components/billing/BillDocument";

/**
 * The standard details block of a bill (Dec 2026 bill format): every bill and
 * receipt made from an invoice shows the same fields, in the same order,
 * whichever screen prints it.
 */

type Named = { firstName?: string | null; lastName?: string | null } | null | undefined;

export function personName(p: Named): string {
  return p ? [p.firstName, p.lastName].filter(Boolean).join(" ").trim() || "-" : "-";
}

/** "42 Y / Male" from a date of birth and the gender in words. */
export function ageSex(p: { dateOfBirth?: string | Date | null; genderLabel?: string | null } | null | undefined): string {
  if (!p) return "-";
  const dob = p.dateOfBirth ? new Date(p.dateOfBirth) : null;
  let age: string | null = null;
  if (dob && !Number.isNaN(dob.getTime())) {
    const now = new Date();
    let years = now.getFullYear() - dob.getFullYear();
    if (now < new Date(now.getFullYear(), dob.getMonth(), dob.getDate())) years--;
    age = years >= 1 ? `${years} Y` : `${Math.max(0, Math.floor((now.getTime() - dob.getTime()) / 2629800000))} M`;
  }
  return [age, p.genderLabel].filter(Boolean).join(" / ") || "-";
}

/** A bill with any GST-bearing line is a tax invoice; otherwise one paper is the bill and the receipt. */
export function billTitle(lines: { taxPercent?: unknown }[] | null | undefined): string {
  return (lines ?? []).some((l) => Number(l.taxPercent ?? 0) > 0) ? "Tax Invoice" : "Bill cum Receipt";
}

/** How the bill was paid, by method name ("Cash, UPI"); "-" when nothing was paid. */
export function paymentModes(payments: { paymentMethod?: { methodName?: string | null } | null; gatewayProvider?: string | null }[] | null | undefined): string {
  const names = new Set<string>();
  for (const p of payments ?? []) {
    const n = p.paymentMethod?.methodName || (p.gatewayProvider === "DEPOSIT" ? "Advance" : p.gatewayProvider || null);
    if (n) names.add(n);
  }
  return names.size ? [...names].join(", ") : "-";
}

/** The invoice-detail shape the standard block reads (GET /billing/invoices/:id/detail). */
export interface InvoiceForMeta {
  invoiceNumber?: string | null;
  invoiceDate?: string | Date | null;
  admissionId?: string | null;
  cashierName?: string | null;
  doctorName?: string | null;
  patient?: (NonNullable<Named> & {
    uhidNumber?: string | null; phone?: string | null; dateOfBirth?: string | Date | null; genderLabel?: string | null;
    abhaNumber?: string | null; abhaAddress?: string | null;
  }) | null;
  admission?: { consultantName?: string | null; admissionNumber?: string | null } | null;
  Payment?: { paymentMethod?: { methodName?: string | null } | null; gatewayProvider?: string | null }[] | null;
}

export function invoiceMeta(inv: InvoiceForMeta, extra: { left?: BillMetaItem[]; right?: BillMetaItem[] } = {}): { metaLeft: BillMetaItem[]; metaRight: BillMetaItem[] } {
  const p = inv.patient;
  return {
    metaLeft: [
      { label: "Patient Name", value: personName(p) },
      { label: "UHID", value: p?.uhidNumber || "-" },
      // Only when the patient has an ABHA; otherwise the bill is exactly as before.
      ...(p?.abhaNumber || p?.abhaAddress
        ? [{ label: "ABHA", value: [p.abhaNumber, p.abhaAddress].filter(Boolean).join(" - ") }]
        : []),
      { label: "Age / Sex", value: ageSex(p) },
      { label: "Phone", value: p?.phone || "-" },
      { label: inv.admissionId ? "Consultant" : "Doctor", value: inv.doctorName || inv.admission?.consultantName || "-" },
      ...(extra.left ?? []),
    ],
    metaRight: [
      { label: "Bill No.", value: inv.invoiceNumber || "-" },
      { label: "Bill Date/Time", value: inv.invoiceDate ? formatDateTime(inv.invoiceDate) : "-" },
      { label: "Cashier Name", value: inv.cashierName || "-" },
      { label: "Charge Type", value: inv.admissionId ? "InPatient" : "OutPatient" },
      { label: "Payment Mode", value: paymentModes(inv.Payment) },
      ...(extra.right ?? []),
    ],
  };
}
