import type { InvoiceDetail, HospitalBillingProfile } from "@/types";
import StandardInvoiceBill from "@/components/billing/StandardInvoiceBill";

interface Props {
  invoice: InvoiceDetail;
  hospitalProfile?: HospitalBillingProfile | null;
  /** The session's hospital, used only as a fallback for the name. */
  hospital?: { name?: string | null } | null;
  /** Fallback only: the bill names the patient from the invoice itself. */
  patientName: string;
  appointmentDate: string;
}

/**
 * The OPD bill from the appointment billing screen: the one standard invoice
 * bill (StandardInvoiceBill), so it reads exactly like the same bill opened
 * from Billing or the lab desk.
 */
export default function BillReceipt({ invoice, hospitalProfile, hospital, patientName }: Props) {
  const withPatient = (invoice as { patient?: unknown }).patient
    ? invoice
    : { ...invoice, patient: { firstName: patientName, lastName: null } };
  return (
    <StandardInvoiceBill
      invoice={withPatient}
      /* Spread, not a field-by-field copy: the old copy listed seven keys and
         silently dropped the logo, the legal name and the city. */
      hospital={{ ...hospitalProfile, hospitalName: hospitalProfile?.hospitalName || hospital?.name }}
    />
  );
}
