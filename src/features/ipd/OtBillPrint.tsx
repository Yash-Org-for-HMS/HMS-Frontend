import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Box, Button } from "@mui/material";
import { PrintRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { formatDateTime } from "@/utils/format";
import { apiErrorText } from "@/utils/apiError";
import ErrorState from "@/components/ErrorState";
import DetailSkeleton from "@/components/skeletons/DetailSkeleton";
import { BillLetterhead, BillTitleBar, BillFooter, BillInfo, TaxBreakup, type BillHospital } from "@/components/billing/BillDocument";
import { billAmount, billTable, billTh, billTd, billNum, billSubTd, INK } from "@/components/billing/billStyle";
import { amountInWords } from "@/utils/amountInWords";

/**
 * The OT bill: one theatre case's charges on one page, for the patient, the
 * insurer or the TPA.
 *
 * A statement, not an invoice. The money is charged once, on the patient's own
 * invoice (the discharge bill, or a day case's own); this page says which, so
 * nobody pays it twice.
 */

const n = (v: unknown) => Number(v ?? 0) || 0;

type Charge = { surgeryChargeId: string; description: string; label: string; quantity: number; unitPrice: string; taxPercent: string; taxAmount: string; totalPrice: string };
type CaseInfo = {
  procedureName?: string; patientName?: string | null; uhid?: string | null; status?: string;
  billedOn?: "INVOICE" | "DISCHARGE" | "ON_FINISH"; invoiceNumber?: string | null; admissionNumber?: string | null;
};
type PrintInfo = {
  hospital?: BillHospital | null; surgeonName?: string | null; theatreName?: string | null; surgeryType?: string | null;
  anaesthesiaType?: string | null; operatedAt?: string | null; wheeledOutAt?: string | null; patientPhone?: string | null;
};

export default function OtBillPrint() {
  const { id = "" } = useParams();
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["ot-case-charges-print", id],
    queryFn: async () => (await axiosInstance.get(`/ipd/ot/cases/${id}/charges`, { params: { print: 1 } })).data.data,
  });

  if (isLoading) return <DetailSkeleton />;
  if (isError) return <ErrorState message={apiErrorText(error)} onRetry={() => refetch()} />;

  const c = (data?.case ?? {}) as CaseInfo;
  const p = (data?.print ?? {}) as PrintInfo;
  const charges = (data?.charges ?? []) as Charge[];
  const s = data?.summary ?? {};
  const gross = n(s.gross), tax = n(s.tax), total = n(s.total);

  const where = c.billedOn === "INVOICE"
    ? `Charged on invoice ${c.invoiceNumber}${c.admissionNumber ? " (the discharge bill)" : ""}. This statement is not a separate bill.`
    : c.billedOn === "DISCHARGE"
      ? `To be charged on the discharge bill${c.admissionNumber ? ` for IP No ${c.admissionNumber}` : ""}. This statement is not a separate bill.`
      : "To be charged on the patient's invoice when the case is finished. This statement is not a separate bill.";

  return (
    <Box sx={{ bgcolor: "#eef2f5", minHeight: "100vh", py: { xs: 0, sm: 3 }, "@media print": { bgcolor: "white", py: 0 } }}>
      <Box className="no-print" sx={{ maxWidth: "210mm", mx: "auto", mb: 1.5, px: 2, display: "flex", justifyContent: "flex-end", "@media print": { display: "none" } }}>
        <Button variant="contained" startIcon={<PrintRounded />} onClick={() => window.print()} sx={{ textTransform: "none" }}>Print</Button>
      </Box>

      <Box sx={{
        width: "210mm", minHeight: "297mm", mx: "auto", bgcolor: "white", color: INK, px: "16mm", py: "12mm",
        boxSizing: "border-box", fontFamily: "Arial, Helvetica, sans-serif",
        "@media screen": { boxShadow: "0 4px 16px rgba(0,0,0,0.12)" },
        "@media print": { boxShadow: "none", width: "100%", px: "12mm", py: "8mm" },
      }}>
        <BillLetterhead hospital={p.hospital} />
        <BillTitleBar title="OT Bill - Theatre Charges" />
        <BillInfo
          left={[
            { label: "Patient Name", value: c.patientName || "-" },
            { label: "UHID", value: c.uhid || "-" },
            { label: "Phone", value: p.patientPhone || "-" },
            { label: "IP No.", value: c.admissionNumber ?? "Day case" },
            { label: "Surgeon", value: p.surgeonName || "-" },
          ]}
          right={[
            { label: "Procedure", value: c.procedureName || "-" },
            { label: "Theatre", value: p.theatreName || "-" },
            { label: "Type", value: [p.surgeryType && p.surgeryType.charAt(0) + p.surgeryType.slice(1).toLowerCase(), p.anaesthesiaType && `${p.anaesthesiaType.toLowerCase()} anaesthesia`].filter(Boolean).join(", ") || "-" },
            { label: "In / Out", value: p.operatedAt ? `${formatDateTime(p.operatedAt)}${p.wheeledOutAt ? ` - ${formatDateTime(p.wheeledOutAt)}` : ""}` : "-" },
          ]}
        />

        <table style={billTable}>
          <thead>
            <tr>
              <th style={{ ...billTh, width: 24 }}>SI</th>
              <th style={billTh}>Description</th>
              <th style={{ ...billTh, ...billNum }}>Qty</th>
              <th style={{ ...billTh, ...billNum }}>Rate</th>
              <th style={{ ...billTh, ...billNum }}>GST Amt/Rate</th>
              <th style={{ ...billTh, ...billNum }}>Payable Amt</th>
            </tr>
          </thead>
          <tbody>
            {charges.map((ch, i) => (
              <tr key={ch.surgeryChargeId}>
                <td style={billTd}>{i + 1}</td>
                <td style={billTd}>
                  {ch.description}
                  <div style={{ fontSize: 9.5 }}>{ch.label}</div>
                </td>
                <td style={{ ...billTd, ...billNum }}>{ch.quantity}</td>
                <td style={{ ...billTd, ...billNum }}>{billAmount(n(ch.unitPrice))}</td>
                <td style={{ ...billTd, ...billNum }}>{n(ch.taxPercent) > 0 ? <>{billAmount(n(ch.taxAmount))}<br />@{n(ch.taxPercent).toFixed(2)}%</> : "-"}</td>
                <td style={{ ...billTd, ...billNum }}>{billAmount(n(ch.totalPrice))}</td>
              </tr>
            ))}
            {charges.length === 0 && (
              <tr><td colSpan={6} style={{ ...billTd, textAlign: "center" }}>No theatre charges have been added to this case</td></tr>
            )}
          </tbody>
        </table>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, marginTop: 10 }}>
          <div>{tax > 0 && <TaxBreakup cgst={tax / 2} sgst={tax / 2} />}</div>
          <table style={{ ...billTable, width: 280 }}>
            <tbody>
              <tr><td style={billTd}>Amount Before Tax :</td><td style={{ ...billTd, ...billNum }}>{billAmount(gross)}</td></tr>
              <tr><td style={billTd}>Total Tax Amount :</td><td style={{ ...billTd, ...billNum }}>{billAmount(tax)}</td></tr>
              <tr><td style={billSubTd}>Grand Total :</td><td style={{ ...billSubTd, ...billNum }}>{billAmount(total)}</td></tr>
            </tbody>
          </table>
        </div>
        {total > 0 && <div style={{ marginTop: 8, fontSize: 10.5 }}><b>Amount in words :</b> {amountInWords(total)}</div>}

        <div style={{ marginTop: 10, padding: "6px 8px", border: "1px solid #000", fontSize: 10.5 }}>{where}</div>

        <BillFooter>This is a computer generated statement and hence no signature required.</BillFooter>
      </Box>
    </Box>
  );
}
