import { axiosInstance } from "@/api/axios";
import { printHtml } from "@/utils/printHtml";
import { sanitizeRichText } from "@/utils/sanitizeHtml";
import { isHtml } from "@/utils/reportHtml";
import { formatDate } from "@/utils/format";

/** What GET /lab/radiology-orders/:id/print returns. */
interface PrintData {
  hospital: { name: string; branchName: string | null; address: string | null; phone: string | null };
  patient: { name: string; uhid: string; age: number | null; gender: string | null; phone: string | null } | null;
  referringDoctor: { name: string | null; qualification: string | null } | null;
  scan: string;
  orderedAt: string;
  reportedAt: string | null;
  inpatient: { admissionNumber: string | null; bed: string | null } | null;
  status: string;
  report: string;
  reportedBy: string | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
}

const esc = (s: string | null | undefined) => (s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const CSS = `
@page { size: A4; margin: 14mm 14mm 16mm; }
body { font-family: Arial, Helvetica, sans-serif; color: #111827; font-size: 12.5px; }
.rr-head { text-align: center; border-bottom: 2px solid #111827; padding-bottom: 6px; margin-bottom: 10px; }
.rr-head h1 { font-size: 19px; margin: 0; letter-spacing: .3px; }
.rr-head div { font-size: 11.5px; color: #374151; margin-top: 2px; }
.rr-title { text-align: center; font-weight: 700; font-size: 14px; margin: 8px 0 10px; text-transform: uppercase; letter-spacing: .5px; }
.rr-pt { width: 100%; border-collapse: collapse; margin-bottom: 14px; border: 1px solid #9ca3af; }
.rr-pt td { padding: 4px 8px; font-size: 12px; vertical-align: top; }
.rr-pt td.k { color: #4b5563; white-space: nowrap; width: 1%; }
.rr-pt td.v { font-weight: 600; }
.rr-body { line-height: 1.5; min-height: 120px; }
.rr-body p { margin: 0 0 6px; }
.rr-body ul, .rr-body ol { margin: 4px 0 8px; padding-left: 22px; }
.rr-body h1, .rr-body h2, .rr-body h3, .rr-body h4 { font-size: 13.5px; margin: 10px 0 4px; }
.rr-plain { white-space: pre-wrap; }
.rr-sign { margin-top: 40px; display: flex; justify-content: space-between; gap: 24px; font-size: 12px; }
.rr-sign .line { border-top: 1px solid #6b7280; padding-top: 4px; min-width: 200px; text-align: center; }
.rr-foot { margin-top: 18px; font-size: 10px; color: #6b7280; text-align: center; }
`;

/** The report as printed: the hospital heading, the patient block, the report, and who reported it. */
function reportHtml(d: PrintData): string {
  const p = d.patient;
  const ageSex = p ? [p.age != null ? `${p.age} yrs` : null, p.gender].filter(Boolean).join(" / ") : "";
  const doctor = d.referringDoctor?.name ? `Dr. ${d.referringDoctor.name.replace(/^dr\.?\s*/i, "")}${d.referringDoctor.qualification ? ` (${d.referringDoctor.qualification})` : ""}` : "Self / Walk-in";
  const row = (k1: string, v1: string, k2: string, v2: string) =>
    `<tr><td class="k">${esc(k1)}</td><td class="v">${esc(v1) || "-"}</td><td class="k">${esc(k2)}</td><td class="v">${esc(v2) || "-"}</td></tr>`;
  const body = isHtml(d.report) ? `<div class="rr-body">${sanitizeRichText(d.report)}</div>` : `<div class="rr-body rr-plain">${esc(d.report)}</div>`;
  const heading = [d.hospital.branchName && d.hospital.branchName !== d.hospital.name ? d.hospital.branchName : null, d.hospital.address].filter(Boolean).join(" - ");
  return `
<div class="rr-head">
  <h1>${esc(d.hospital.name)}</h1>
  ${heading ? `<div>${esc(heading)}</div>` : ""}
  ${d.hospital.phone ? `<div>Phone: ${esc(d.hospital.phone)}</div>` : ""}
</div>
<div class="rr-title">Radiology Report</div>
<table class="rr-pt">
  ${row("Patient", p?.name ?? "", "UHID", p?.uhid ?? "")}
  ${row("Age / Sex", ageSex, "Phone", p?.phone ?? "")}
  ${row("Referred by", doctor, "Scan", d.scan)}
  ${row("Ordered on", formatDate(d.orderedAt), "Reported on", d.reportedAt ? formatDate(d.reportedAt) : "")}
  ${d.inpatient ? row("IPD No.", d.inpatient.admissionNumber ?? "", "Bed", d.inpatient.bed ?? "") : ""}
</table>
${body}
<div class="rr-sign">
  <div>${d.verifiedBy ? `Verified by ${esc(d.verifiedBy)}${d.verifiedAt ? ` on ${esc(formatDate(d.verifiedAt))}` : ""}` : d.status === "COMPLETED" ? "" : "Provisional report"}</div>
  <div class="line">${esc(d.reportedBy ?? "")}<br/>Radiologist</div>
</div>
<div class="rr-foot">This report is to be correlated clinically.</div>`;
}

/** Fetch the scan's print data and print it (the browser's print / save as PDF). */
export async function printRadiologyReport(radiologyOrderId: string): Promise<void> {
  const d = (await axiosInstance.get(`/lab/radiology-orders/${radiologyOrderId}/print`)).data.data as PrintData;
  printHtml(reportHtml(d), { title: `Radiology report - ${d.patient?.name ?? ""} - ${d.scan}`, extraCss: CSS });
}
