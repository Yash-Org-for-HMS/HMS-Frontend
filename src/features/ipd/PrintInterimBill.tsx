import { useMemo } from "react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Box, Typography, Button } from "@mui/material";
import { PrintRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { formatDate, formatDateTime } from "@/utils/format";
import { getApiErrorMessage } from "@/utils/apiError";
import ErrorState from "@/components/ErrorState";
import DetailSkeleton from "@/components/skeletons/DetailSkeleton";
import { BillLetterhead, BillTitleBar, BillFooter, BillInfo } from "@/components/billing/BillDocument";
import { billAmount, billTable, billTh, billTd, billNum, billSubTd, INK } from "@/components/billing/billStyle";
import { useLetterhead } from "@/hooks/useLetterhead";
import type { AdmissionDetail } from "./ipd.types";

/**
 * Printable interim bill for a patient still admitted: the stay's charges so
 * far, before the final bill exists (that is made only at discharge). Read
 * from the same admission detail the discharge screen previews, so the figure
 * here is the figure the discharge would bill today, before any price changed
 * or charge added on that screen. Not a tax invoice, and says so.
 */

const CATEGORY_ORDER = ["PACKAGE", "ADMISSION", "ROOM", "DOCTOR_VISIT", "PROCEDURE", "IMPLANT", "INVESTIGATION", "RADIOLOGY", "PHARMACY", "OTHER"];
const CATEGORY_LABEL: Record<string, string> = {
  ADMISSION: "Admission Charges", ROOM: "Room / Bed Charges", DOCTOR_VISIT: "Doctor Charges",
  PROCEDURE: "Procedures", IMPLANT: "Implants", INVESTIGATION: "Laboratory", RADIOLOGY: "Radiology / Imaging",
  PHARMACY: "Pharmacy & Medical Supplies", OTHER: "Other Charges", PACKAGE: "Package",
};
const PAYER_LABEL: Record<string, string> = { CASH: "Cash", INSURANCE: "Insurance", CORPORATE: "Corporate", GOVT_SCHEME: "Govt scheme" };

const n = (v: unknown) => Number(v || 0);

type Line = { description: string; category: string; date?: string | null; qty: string; rate: number | null; taxable: number; tax: number; note?: string };


export default function PrintInterimBill() {
  const { admissionId } = useParams();
  const hospital = useLetterhead();
  const { data: a, isLoading, isError, error, refetch, dataUpdatedAt } = useQuery<AdmissionDetail>({
    queryKey: ["ipd-admission", admissionId],
    queryFn: async () => (await axiosInstance.get(`/ipd/admissions/${admissionId}`)).data.data,
  });
  // When these figures were read - the page renders only once they have been.
  const asOf = new Date(dataUpdatedAt).toISOString();

  const lines = useMemo<Line[]>(() => {
    if (!a) return [];
    const out: Line[] = [];
    // Room rent and nursing per run of one rate, named as the discharge bill names them.
    for (const seg of a.bedSegments || []) {
      if (!(seg.days > 0)) continue;
      const unit = seg.unit || "day";
      for (const run of seg.runs ?? []) {
        for (const [label, rate] of [["Room rent", n(run.rent)], ["Nursing", n(run.nursing)]] as const) {
          if (rate > 0) out.push({ description: `${label} - ${seg.label}`, category: "ROOM", date: run.from, qty: `${run.days} ${unit}${run.days === 1 ? "" : "s"}`, rate, taxable: rate * run.days, tax: 0 });
        }
      }
    }
    if (n(a.packageBedCovered) > 0) out.push({ description: "Covered by package", category: "ROOM", qty: "", rate: null, taxable: -n(a.packageBedCovered), tax: 0 });
    for (const c of a.pendingCharges || []) {
      out.push({
        description: c.description, category: c.category && CATEGORY_LABEL[c.category] ? c.category : "OTHER", date: c.itemDate,
        qty: String(c.quantity ?? 1), rate: c.blocked ? null : n(c.unitPrice), taxable: n(c.totalPrice), tax: n(c.taxAmount),
        note: c.blocked ? "Price to be set at billing" : undefined,
      });
    }
    return out;
  }, [a]);

  const groups = useMemo(() => CATEGORY_ORDER.map((cat) => {
    const rows = lines.filter((l) => l.category === cat).sort((x, y) => String(x.date ?? "").localeCompare(String(y.date ?? "")));
    return rows.length ? { cat, rows, amount: rows.reduce((s, r) => s + r.taxable + r.tax, 0) } : null;
  }).filter(Boolean) as { cat: string; rows: Line[]; amount: number }[], [lines]);

  if (isLoading) return <DetailSkeleton />;
  if (isError) return <ErrorState message={getApiErrorMessage(error, "Failed to load this admission")} onRetry={() => refetch()} />;
  if (!a) return <Typography sx={{ p: 4 }}>Admission not found</Typography>;

  const taxable = lines.reduce((s, l) => s + l.taxable, 0);
  const tax = lines.reduce((s, l) => s + l.tax, 0);
  const total = taxable + tax;
  const advance = n(a.depositBalance);
  const balance = total - advance;
  const unpriced = (a.pendingCharges || []).filter((c) => c.blocked).length;
  const awaiting = a.awaitingPharmacy ?? [];
  const bed = a.bed;
  const bedLabel = bed ? (bed.label || [bed.wardName, bed.roomNumber ? `Room ${bed.roomNumber}` : null, bed.bedNumber ? `Bed ${bed.bedNumber}` : null].filter(Boolean).join(" · ")) : "-";


  return (
    <Box sx={{ bgcolor: "#eef2f5", minHeight: "100vh", py: { xs: 0, sm: 3 }, "@media print": { bgcolor: "white", py: 0 } }}>
      <Box className="no-print" sx={{ maxWidth: "210mm", mx: "auto", mb: 1.5, px: 2, display: "flex", justifyContent: "flex-end", "@media print": { display: "none" } }}>
        <Button variant="contained" startIcon={<PrintRounded />} onClick={() => window.print()} sx={{ textTransform: "none", "&:hover": { bgcolor: "#0c5f76" } }}>Print</Button>
      </Box>

      <Box sx={{
        width: "210mm", minHeight: "297mm", mx: "auto", bgcolor: "white", color: INK, px: "16mm", py: "12mm",
        boxSizing: "border-box", fontFamily: "Arial, Helvetica, sans-serif",
        "@media screen": { boxShadow: "0 4px 16px rgba(0,0,0,0.12)" },
        "@media print": { boxShadow: "none", width: "100%", px: "12mm", py: "8mm" },
      }}>
        <BillLetterhead hospital={hospital} />
        <BillTitleBar title="Interim Bill - Not a Tax Invoice" right={<>Charges up to <b>{formatDateTime(asOf)}</b></>} />

        <BillInfo
          left={[
            { label: "Payor Name", value: a.claim?.payerName || a.claim?.tpaName || a.patientName || "-" },
            ...(a.claim?.policyOrCardNumber ? [{ label: "Policy / Card No.", value: a.claim.policyOrCardNumber }] : []),
            ...(a.claim?.claimNumber ? [{ label: "Claim No.", value: a.claim.claimNumber }] : []),
            { label: "Patient Name", value: a.patientName || "-" },
            { label: "UHID / MRN", value: a.uhid || "-" },
            { label: "Admitting / Primary Doctor", value: a.doctorName || "-" },
          ]}
          right={[
            { label: "Statement Date/Time", value: formatDateTime(asOf) },
            { label: "IP No.", value: a.admissionNumber || "-" },
            { label: "Admit Date/Time", value: formatDateTime(a.admissionDate) },
            { label: "Days So Far", value: a.days ?? "-" },
            { label: "Ward/Room/Bed", value: bedLabel },
            { label: "Payer Type", value: PAYER_LABEL[a.payerType ?? "CASH"] ?? a.payerType ?? "-" },
          ]}
        />

        {groups.map((g) => (
          <table key={g.cat} style={{ ...billTable, marginBottom: 6 }}>
            <thead>
              <tr>
                <th style={{ ...billTh, width: 22 }}>SI</th>
                <th style={{ ...billTh, width: 80 }}>Date</th>
                <th style={billTh}>Description</th>
                <th style={{ ...billTh, ...billNum }}>Qty</th>
                <th style={{ ...billTh, ...billNum }}>Rate</th>
                <th style={{ ...billTh, ...billNum }}>GST</th>
                <th style={{ ...billTh, ...billNum }}>Payable Amt</th>
              </tr>
            </thead>
            <tbody>
              <tr><td colSpan={7} style={{ ...billTd, fontWeight: 700, paddingTop: 6 }}>{CATEGORY_LABEL[g.cat].toUpperCase()}</td></tr>
              {g.rows.map((r, i) => (
                <tr key={`${g.cat}-${i}`}>
                  <td style={billTd}>{i + 1}</td>
                  <td style={billTd}>{r.date ? formatDate(r.date) : "-"}</td>
                  <td style={billTd}>
                    {r.description}
                    {r.note && <div style={{ fontSize: 9.5, fontStyle: "italic" }}>{r.note}</div>}
                  </td>
                  <td style={{ ...billTd, ...billNum }}>{r.qty}</td>
                  <td style={{ ...billTd, ...billNum }}>{r.rate == null ? "-" : billAmount(r.rate)}</td>
                  <td style={{ ...billTd, ...billNum }}>{r.tax ? billAmount(r.tax) : "-"}</td>
                  <td style={{ ...billTd, ...billNum }}>{billAmount(r.taxable + r.tax)}</td>
                </tr>
              ))}
              <tr>
                <td colSpan={6} style={{ ...billSubTd, textAlign: "right" }}>Sub Total :</td>
                <td style={{ ...billSubTd, ...billNum }}>{billAmount(g.amount)}</td>
              </tr>
            </tbody>
          </table>
        ))}
        {groups.length === 0 && <div style={{ ...billTd, textAlign: "center", marginBottom: 12 }}>No charges yet</div>}

        <div style={{ display: "flex", justifyContent: "space-between", gap: 16, marginTop: 10, breakInside: "avoid" }}>
          <div style={{ flex: 1, fontSize: 10, lineHeight: 1.5 }}>
            {unpriced > 0 && <div>{unpriced} item{unpriced === 1 ? "" : "s"} still to be priced - not in the total.</div>}
            {awaiting.length > 0 && <div>{awaiting.length} medicine order{awaiting.length === 1 ? "" : "s"} not yet given by the pharmacy ({billAmount(a.awaitingPharmacyTotal)}) - not in the total.</div>}
          </div>
          <table style={{ ...billTable, width: 320 }}>
            <tbody>
              <tr><td style={billTd}>Amount Before Tax :</td><td style={{ ...billTd, ...billNum }}>{billAmount(taxable)}</td></tr>
              <tr><td style={billTd}>Total Tax Amount :</td><td style={{ ...billTd, ...billNum }}>{billAmount(tax)}</td></tr>
              <tr><td style={billSubTd}>Total So Far :</td><td style={{ ...billSubTd, ...billNum }}>{billAmount(total)}</td></tr>
              <tr><td style={billTd}>LESS Advance Paid :</td><td style={{ ...billTd, ...billNum }}>{billAmount(advance)}</td></tr>
              <tr><td style={billSubTd}>{balance > 0.005 ? "Balance Due So Far :" : "Advance Left Over :"}</td><td style={{ ...billSubTd, ...billNum }}>{billAmount(Math.abs(balance))}</td></tr>
            </tbody>
          </table>
        </div>

        <BillFooter>Interim statement of charges to date - not a tax invoice. The final bill is made at discharge and may differ.</BillFooter>
      </Box>
    </Box>
  );
}
