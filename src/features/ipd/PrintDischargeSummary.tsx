import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Box, Typography, Button } from "@mui/material";
import { PrintRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { formatDate, formatDateTime } from "@/utils/format";
import { getApiErrorMessage } from "@/utils/apiError";
import ErrorState from "@/components/ErrorState";
import DetailSkeleton from "@/components/skeletons/DetailSkeleton";
import { BillLetterhead, BillTitleBar, BillFooter } from "@/components/billing/BillDocument";
import { useLetterhead } from "@/hooks/useLetterhead";
import type { DischargeSummaryData } from "./dischargeSummary.types";

/**
 * The printed discharge summary: what the patient takes home and what an
 * insurer asks for with the claim. The doctor's part (diagnosis, course,
 * condition, medicines to continue, advice, follow-up) comes from what they
 * wrote; the stay's facts (dates, investigations, procedures, medicines given)
 * come from the stay's own records.
 */

const INK = "#111827", SUB = "#6b7280", LINE = "#e5e7eb", ACCENT = "#0e7490";

const MetaRow = ({ k, v }: { k: string; v: React.ReactNode }) => (
  <div style={{ display: "flex", gap: 6, marginBottom: 3, fontSize: 11.5 }}>
    <span style={{ color: SUB, minWidth: 96, fontWeight: 600 }}>{k}</span>
    <span style={{ color: INK, fontWeight: 500 }}>{v || "-"}</span>
  </div>
);

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 12, breakInside: "avoid" }}>
      <div style={{ fontSize: 10.5, fontWeight: 700, color: ACCENT, letterSpacing: 0.6, textTransform: "uppercase", borderBottom: `1px solid ${LINE}`, paddingBottom: 3, marginBottom: 5 }}>{title}</div>
      {children}
    </div>
  );
}
const Text = ({ children }: { children?: string | null }) => (
  <div style={{ fontSize: 11.5, color: INK, whiteSpace: "pre-wrap", lineHeight: 1.5 }}>{children || "-"}</div>
);

const ageOf = (dob?: string | null) => {
  if (!dob) return null;
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  let y = now.getFullYear() - d.getFullYear();
  if (now < new Date(now.getFullYear(), d.getMonth(), d.getDate())) y--;
  return y;
};

export default function PrintDischargeSummary() {
  const { admissionId } = useParams();
  const hospital = useLetterhead();
  const { data: s, isLoading, isError, error, refetch } = useQuery<DischargeSummaryData>({
    queryKey: ["discharge-summary", admissionId],
    queryFn: async () => (await axiosInstance.get(`/ipd/admissions/${admissionId}/discharge-summary`)).data.data,
    enabled: !!admissionId,
  });

  if (isLoading) return <DetailSkeleton />;
  if (isError) return <ErrorState message={getApiErrorMessage(error, "Failed to load the discharge summary")} onRetry={() => refetch()} />;
  if (!s) return <Typography sx={{ p: 4 }}>Admission not found</Typography>;

  const a = s.admission, p = s.patient, w = s.summary;
  const age = ageOf(p?.dateOfBirth);
  const td: React.CSSProperties = { padding: "4px 6px", fontSize: 11, borderBottom: `1px solid ${LINE}`, verticalAlign: "top" };
  const th: React.CSSProperties = { ...td, fontSize: 10, fontWeight: 700, color: "#334155", textTransform: "uppercase", background: "#f1f5f9" };

  return (
    <Box sx={{ bgcolor: "#eef2f5", minHeight: "100vh", py: { xs: 0, sm: 3 }, "@media print": { bgcolor: "white", py: 0 } }}>
      <Box className="no-print" sx={{ maxWidth: "210mm", mx: "auto", mb: 1.5, px: 2, display: "flex", justifyContent: "flex-end", gap: 1, alignItems: "center", "@media print": { display: "none" } }}>
        {!w && <Typography variant="body2" sx={{ color: "warning.main", mr: "auto" }}>The doctor has not written the summary yet - it prints with the stay's facts only.</Typography>}
        <Button variant="contained" startIcon={<PrintRounded />} onClick={() => window.print()} sx={{ textTransform: "none" }}>Print</Button>
      </Box>

      <Box sx={{
        width: "210mm", minHeight: "297mm", mx: "auto", bgcolor: "white", color: INK, px: "16mm", py: "12mm",
        boxSizing: "border-box", fontFamily: "'Inter', Arial, sans-serif",
        "@media screen": { boxShadow: "0 4px 16px rgba(0,0,0,0.12)" },
        "@media print": { boxShadow: "none", width: "100%", px: "12mm", py: "8mm" },
      }}>
        <BillLetterhead hospital={hospital} />
        <BillTitleBar title="Discharge Summary" right={a.admissionNumber ? <>IP No <b style={{ color: INK }}>{a.admissionNumber}</b></> : undefined} />

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginBottom: 14 }}>
          <div style={{ border: `1px solid ${LINE}`, borderRadius: 5, padding: "9px 11px" }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: ACCENT, letterSpacing: 0.6, marginBottom: 5 }}>PATIENT</div>
            <MetaRow k="Name" v={<b>{p?.name}{age != null || p?.gender ? ` (${[age != null ? `${age}Y` : null, p?.gender].filter(Boolean).join(" / ")})` : ""}</b>} />
            <MetaRow k="UHID" v={p?.uhid} />
            <MetaRow k="Phone" v={p?.phone} />
            <MetaRow k="Address" v={p?.address} />
          </div>
          <div style={{ border: `1px solid ${LINE}`, borderRadius: 5, padding: "9px 11px" }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: ACCENT, letterSpacing: 0.6, marginBottom: 5 }}>ADMISSION</div>
            <MetaRow k="Admitted" v={formatDateTime(a.admissionDate)} />
            <MetaRow k="Discharged" v={a.dischargeDate ? formatDateTime(a.dischargeDate) : "Still admitted"} />
            <MetaRow k="Ward/Bed" v={a.bed} />
            <MetaRow k="Consultant" v={s.consultant?.name} />
          </div>
        </div>

        <Section title="Diagnosis">
          <MetaRow k="On admission" v={a.admittingDiagnosis || a.reason} />
          <MetaRow k="Final" v={w?.finalDiagnosis} />
        </Section>

        {w?.courseInHospital && <Section title="Course in hospital"><Text>{w.courseInHospital}</Text></Section>}

        {s.procedures.length > 0 && (
          <Section title="Procedures">
            {s.procedures.map((x, i) => (
              <div key={i} style={{ fontSize: 11.5, marginBottom: 2 }}>
                {x.date ? `${formatDate(x.date)} - ` : ""}<b>{x.procedure}</b>{x.anaesthesia ? ` (${x.anaesthesia} anaesthesia)` : ""}
              </div>
            ))}
          </Section>
        )}

        {(s.investigations.length > 0 || s.scans.length > 0) && (
          <Section title="Investigations">
            {s.investigations.length > 0 && (
              <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: s.scans.length ? 6 : 0 }}>
                <thead><tr>
                  <th style={{ ...th, textAlign: "left" }}>Date</th><th style={{ ...th, textAlign: "left" }}>Test</th>
                  <th style={{ ...th, textAlign: "left" }}>Result</th><th style={{ ...th, textAlign: "left" }}>Reference range</th>
                </tr></thead>
                <tbody>
                  {s.investigations.map((x, i) => (
                    <tr key={i}>
                      <td style={td}>{x.date ? formatDate(x.date) : "-"}</td>
                      <td style={td}>{x.test}</td>
                      <td style={{ ...td, fontWeight: 600 }}>{x.result}{x.unit ? ` ${x.unit}` : ""}{x.unverified ? <span style={{ fontWeight: 400, fontStyle: "italic" }}> (Unverified)</span> : null}</td>
                      <td style={td}>{x.range || "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {s.scans.map((x, i) => (
              <div key={i} style={{ fontSize: 11.5, marginBottom: 2 }}>{formatDate(x.date)} - {x.scan}</div>
            ))}
          </Section>
        )}

        {s.medicinesGiven.length > 0 && (
          <Section title="Medicines given in hospital">
            <div style={{ fontSize: 11.5, lineHeight: 1.6 }}>
              {s.medicinesGiven.map((m) => [m.medicineName, m.dosage, m.frequency, m.route].filter(Boolean).join(" · ")).join("; ")}
            </div>
          </Section>
        )}

        <Section title="Condition at discharge"><Text>{w?.conditionAtDischarge}</Text></Section>
        <Section title="Medicines to continue at home"><Text>{w?.medicinesAtDischarge}</Text></Section>
        <Section title="Advice"><Text>{w?.advice || a.deskNote}</Text></Section>
        <Section title="Follow-up">
          <Text>{w?.followUpDate ? formatDate(w.followUpDate) : null}</Text>
        </Section>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginTop: 36, breakInside: "avoid" }}>
          <div style={{ fontSize: 10, color: SUB }}>
            {w?.writtenByName ? `Written by ${w.writtenByName}` : ""}{w?.updatedAt ? ` · ${formatDateTime(w.updatedAt)}` : ""}
          </div>
          <div style={{ textAlign: "center", minWidth: 220 }}>
            <div style={{ borderTop: "1px solid #94a3b8", paddingTop: 5, fontWeight: 700, fontSize: 12 }}>{s.consultant?.name || "Treating doctor"}</div>
            {s.consultant?.qualification && <div style={{ fontSize: 11, color: SUB }}>{s.consultant.qualification}</div>}
            {s.consultant?.registration && <div style={{ fontSize: 11, color: SUB }}>Reg. No. {s.consultant.registration}</div>}
          </div>
        </div>

        <BillFooter>In an emergency, come to the hospital or call the number above. Not valid without the doctor's signature.</BillFooter>
      </Box>
    </Box>
  );
}
