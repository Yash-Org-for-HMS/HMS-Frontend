import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, FormGroup,
  IconButton, Stack, TextField, Tooltip, Typography,
} from "@mui/material";
import { RefreshRounded, CloudDownloadRounded, OpenInNewRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { useToast } from "@/providers/ToastContext";
import { getApiErrorMessage, apiErrorText } from "@/utils/apiError";
import ErrorState from "@/components/ErrorState";
import { ListSkeleton } from "@/components/TableRowsSkeleton";
import { SEMANTIC, NEUTRAL } from "@/styles/accents";

/**
 * ABDM M3: a patient's records from other hospitals, shared by the patient
 * through ABDM. The doctor asks (record types, dates, how long to keep them);
 * the patient approves or refuses in their ABHA app; approved records arrive
 * here and disappear when the consent ends or its keep-until time passes.
 */

const TYPES: { code: string; label: string }[] = [
  { code: "OPConsultation", label: "OPD consultations" },
  { code: "Prescription", label: "Prescriptions" },
  { code: "DischargeSummary", label: "Discharge summaries" },
  { code: "DiagnosticReport", label: "Lab and imaging reports" },
  { code: "ImmunizationRecord", label: "Vaccinations" },
  { code: "WellnessRecord", label: "Vitals" },
  { code: "HealthDocumentRecord", label: "Documents" },
  { code: "Invoice", label: "Bills" },
];
const typeLabel = (c: string) => TYPES.find((t) => t.code === c)?.label ?? c;

const STATUS: Record<string, { label: string; color: string }> = {
  SENDING: { label: "Sending", color: NEUTRAL.muted },
  REQUESTED: { label: "Waiting for patient", color: SEMANTIC.warning },
  GRANTED: { label: "Approved", color: SEMANTIC.success },
  DENIED: { label: "Refused", color: SEMANTIC.danger },
  EXPIRED: { label: "Expired", color: NEUTRAL.muted },
  REVOKED: { label: "Withdrawn", color: SEMANTIC.danger },
  FAILED: { label: "Not sent", color: SEMANTIC.danger },
};

interface Facility { consentId: string; status: string; statusAt: string; hipName: string | null; hiTypes: string[] }
interface HiuRequest {
  requestRowId: string; status: string; statusAt: string; createdAt: string; hiTypes: string[];
  dateFrom: string; dateTo: string; dataEraseAt: string; error: string | null; facilities: Facility[];
}
interface HiuRecordRow { recordId: string; title: string; facility: string | null; recordDate: string | null; receivedAt: string; eraseAt: string }

const day = (v: string | null | undefined) => (v ? new Date(v).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "-");
const dayTime = (v: string | null | undefined) => (v ? new Date(v).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "-");
/** YYYY-MM-DD of the local day (not UTC: before 05:30 in India that is still yesterday). */
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function StatusChip({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status, color: NEUTRAL.muted };
  return <Chip size="small" label={s.label} sx={{ bgcolor: `${s.color}1f`, color: s.color, fontWeight: 700 }} />;
}

export default function AbdmRecordsTab({ patientId }: { patientId: string }) {
  const toast = useToast();
  const [askOpen, setAskOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const reqQ = useQuery<HiuRequest[]>({
    queryKey: ["abdm-hiu-requests", patientId],
    queryFn: async () => (await axiosInstance.get(`/doctor/abdm/patients/${patientId}/requests`)).data.data,
    // Only while a request waits for the patient: their answer comes to us, not to this screen.
    refetchInterval: (q) => ((q.state.data ?? []).some((r) => r.status === "REQUESTED" || r.status === "SENDING") ? 15_000 : false),
  });
  const recQ = useQuery<HiuRecordRow[]>({
    queryKey: ["abdm-hiu-records", patientId],
    queryFn: async () => (await axiosInstance.get(`/doctor/abdm/patients/${patientId}/records`)).data.data,
    refetchInterval: (reqQ.data ?? []).some((r) => r.status === "GRANTED") ? 30_000 : false,
  });

  const refresh = async (r: HiuRequest) => {
    try {
      await axiosInstance.post(`/doctor/abdm/requests/${r.requestRowId}/refresh`);
      setTimeout(() => void reqQ.refetch(), 1500);
    } catch (e: unknown) {
      toast.error(getApiErrorMessage(e, "Could not check with ABDM"));
    }
  };

  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2, gap: 2, flexWrap: "wrap" }}>
        <Typography variant="body2" sx={{ color: "text.secondary", maxWidth: 560 }}>
          Records from other hospitals, shared by the patient through ABDM. The patient approves each request in their ABHA app.
        </Typography>
        <Button variant="contained" startIcon={<CloudDownloadRounded />} onClick={() => setAskOpen(true)}>Ask for records</Button>
      </Stack>

      <Typography variant="subtitle2" sx={{ fontWeight: 800, mb: 1 }}>Records received</Typography>
      {recQ.isLoading ? <ListSkeleton rows={2} /> : recQ.isError ? <ErrorState message={apiErrorText(recQ.error)} onRetry={() => recQ.refetch()} /> : (recQ.data ?? []).length === 0 ? (
        <Typography variant="body2" sx={{ color: "text.secondary", mb: 3 }}>None yet.</Typography>
      ) : (
        <Stack spacing={1} sx={{ mb: 3 }}>
          {recQ.data!.map((r) => (
            <Box key={r.recordId} sx={{ p: 1.5, border: "1px solid", borderColor: "divider", borderRadius: 2, display: "flex", alignItems: "center", gap: 2 }}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="body2" sx={{ fontWeight: 700 }}>{r.title}</Typography>
                <Typography variant="caption" sx={{ color: "text.secondary" }}>
                  {r.facility ?? "Other hospital"} · {day(r.recordDate)} · kept until {day(r.eraseAt)}
                </Typography>
              </Box>
              <Button size="small" startIcon={<OpenInNewRounded />} onClick={() => setOpenId(r.recordId)}>Open</Button>
            </Box>
          ))}
        </Stack>
      )}

      <Typography variant="subtitle2" sx={{ fontWeight: 800, mb: 1 }}>Requests</Typography>
      {reqQ.isLoading ? <ListSkeleton rows={2} /> : reqQ.isError ? <ErrorState message={apiErrorText(reqQ.error)} onRetry={() => reqQ.refetch()} /> : (reqQ.data ?? []).length === 0 ? (
        <Typography variant="body2" sx={{ color: "text.secondary" }}>No requests yet.</Typography>
      ) : (
        <Stack spacing={1}>
          {reqQ.data!.map((r) => (
            <Box key={r.requestRowId} sx={{ p: 1.5, border: "1px solid", borderColor: "divider", borderRadius: 2 }}>
              <Stack direction="row" alignItems="center" spacing={1} sx={{ flexWrap: "wrap" }}>
                <StatusChip status={r.status} />
                <Typography variant="caption" sx={{ color: "text.secondary" }}>{dayTime(r.statusAt)}</Typography>
                <Box sx={{ flex: 1 }} />
                {r.status === "REQUESTED" && (
                  <Tooltip title="Check with ABDM now">
                    <IconButton size="small" onClick={() => refresh(r)}><RefreshRounded fontSize="small" /></IconButton>
                  </Tooltip>
                )}
              </Stack>
              <Typography variant="body2" sx={{ mt: 0.5 }}>{r.hiTypes.map(typeLabel).join(", ")}</Typography>
              <Typography variant="caption" sx={{ color: "text.secondary", display: "block" }}>
                Records from {day(r.dateFrom)} to {day(r.dateTo)} · asked {dayTime(r.createdAt)} · keep until {day(r.dataEraseAt)}
              </Typography>
              {r.error && <Typography variant="caption" sx={{ color: SEMANTIC.danger, display: "block" }}>{r.error}</Typography>}
              {r.facilities.length > 0 && (
                <Stack spacing={0.5} sx={{ mt: 1 }}>
                  {r.facilities.map((f) => (
                    <Stack key={f.consentId} direction="row" spacing={1} alignItems="center" sx={{ flexWrap: "wrap" }}>
                      <Typography variant="caption" sx={{ fontWeight: 700 }}>{f.hipName ?? "A hospital"}</Typography>
                      <StatusChip status={f.status} />
                      <Typography variant="caption" sx={{ color: "text.secondary" }}>
                        {f.hiTypes.length ? f.hiTypes.map(typeLabel).join(", ") : "terms not received yet"} · {dayTime(f.statusAt)}
                      </Typography>
                    </Stack>
                  ))}
                </Stack>
              )}
            </Box>
          ))}
        </Stack>
      )}

      {askOpen && <AskDialog patientId={patientId} onClose={(sent) => { setAskOpen(false); if (sent) void reqQ.refetch(); }} />}
      {openId && <RecordDialog recordId={openId} onClose={() => setOpenId(null)} />}
    </Box>
  );
}

function AskDialog({ patientId, onClose }: { patientId: string; onClose: (sent: boolean) => void }) {
  const toast = useToast();
  const [types, setTypes] = useState<string[]>(["OPConsultation", "Prescription", "DischargeSummary", "DiagnosticReport"]);
  // Defaults: the last year of records, kept for a week. Worked out once, when the dialog opens.
  const [from, setFrom] = useState(() => {
    const t = new Date();
    return isoDay(new Date(t.getFullYear() - 1, t.getMonth(), t.getDate()));
  });
  const [to, setTo] = useState(() => isoDay(new Date()));
  const [keepUntil, setKeepUntil] = useState(() => isoDay(new Date(new Date().getTime() + 7 * 24 * 3600_000)));
  const [busy, setBusy] = useState(false);

  const toggle = (c: string) => setTypes((t) => (t.includes(c) ? t.filter((x) => x !== c) : [...t, c]));
  const send = async () => {
    setBusy(true);
    try {
      await axiosInstance.post(`/doctor/abdm/patients/${patientId}/requests`, {
        hiTypes: types,
        dateFrom: new Date(`${from}T00:00:00`).toISOString(),
        dateTo: new Date(`${to}T23:59:59`).toISOString(),
        keepUntil: new Date(`${keepUntil}T23:59:59`).toISOString(),
      });
      toast.success("Request sent. The patient approves it in their ABHA app.");
      onClose(true);
    } catch (e: unknown) {
      toast.error(getApiErrorMessage(e, "Could not send the request"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={() => onClose(false)} maxWidth="xs" fullWidth>
      <DialogTitle>Ask for records</DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ color: "text.secondary", mb: 1 }}>Which records</Typography>
        <FormGroup sx={{ mb: 2 }}>
          {TYPES.map((t) => (
            <FormControlLabel key={t.code} control={<Checkbox size="small" checked={types.includes(t.code)} onChange={() => toggle(t.code)} />} label={t.label} />
          ))}
        </FormGroup>
        <Stack direction="row" spacing={1.5} sx={{ mb: 2 }}>
          <TextField label="From" type="date" size="small" value={from} onChange={(e) => setFrom(e.target.value)} InputLabelProps={{ shrink: true }} fullWidth />
          <TextField label="To" type="date" size="small" value={to} onChange={(e) => setTo(e.target.value)} InputLabelProps={{ shrink: true }} fullWidth />
        </Stack>
        <TextField
          label="Keep records until" type="date" size="small" value={keepUntil} onChange={(e) => setKeepUntil(e.target.value)}
          InputLabelProps={{ shrink: true }} fullWidth helperText="They are deleted on this date, or sooner if the patient withdraws consent."
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={() => onClose(false)}>Cancel</Button>
        <Button variant="contained" onClick={send} disabled={busy || types.length === 0}>Send request</Button>
      </DialogActions>
    </Dialog>
  );
}

// ── Showing a received FHIR record ─────────────────────────────────────────

/* eslint-disable @typescript-eslint/no-explicit-any -- FHIR resources from another system: read defensively */
function lineFor(r: any): string | null {
  switch (r?.resourceType) {
    case "Condition": return r.code?.text ?? r.code?.coding?.[0]?.display ?? null;
    case "MedicationRequest": return [r.medicationCodeableConcept?.text ?? r.medicationCodeableConcept?.coding?.[0]?.display, r.dosageInstruction?.[0]?.text].filter(Boolean).join(": ");
    case "Observation": {
      const v = r.valueQuantity ? `${r.valueQuantity.value} ${r.valueQuantity.unit ?? ""}`.trim() : r.valueString ?? (r.component ?? []).map((c: any) => c.valueQuantity?.value).join("/");
      return `${r.code?.text ?? r.code?.coding?.[0]?.display ?? "Result"}: ${v ?? ""}${r.referenceRange?.[0]?.text ? ` (normal ${r.referenceRange[0].text})` : ""}`;
    }
    case "DiagnosticReport": return [r.code?.text ?? r.code?.coding?.[0]?.display, r.conclusion].filter(Boolean).join(" - ");
    case "Immunization": return [r.vaccineCode?.text ?? r.vaccineCode?.coding?.[0]?.display, r.protocolApplied?.[0]?.doseNumberString, day(r.occurrenceDateTime)].filter(Boolean).join(", ");
    case "Appointment": return `Follow-up on ${day(r.start)}`;
    case "Invoice": return `Bill ${r.identifier?.[0]?.value ?? ""}: Rs. ${r.totalNet?.value ?? ""}`;
    case "DocumentReference": return null;
    default: return r?.resourceType ?? null;
  }
}
const plain = (div: unknown) => (typeof div === "string" ? div.replace(/<br\s*\/?>/g, "\n").replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").trim() : "");

/**
 * Files come from another facility: only a PDF or a plain image opens here.
 * Anything else (an HTML page, an SVG that can carry script) is saved as a
 * download of unknown type, so it can never run inside Dolphin's address.
 */
const SAFE_TO_OPEN = ["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp"];

function openAttachment(att: any) {
  const bytes = Uint8Array.from(atob(att.data), (c) => c.charCodeAt(0));
  const type = String(att.contentType ?? "").split(";")[0]!.trim().toLowerCase();
  if (SAFE_TO_OPEN.includes(type)) {
    const url = URL.createObjectURL(new Blob([bytes], { type }));
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return;
  }
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = String(att.title ?? "record-file").replace(/[^\w. -]/g, "_").slice(0, 80) || "record-file";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function RecordDialog({ recordId, onClose }: { recordId: string; onClose: () => void }) {
  const q = useQuery<any>({ queryKey: ["abdm-hiu-record", recordId], queryFn: async () => (await axiosInstance.get(`/doctor/abdm/records/${recordId}`)).data.data, gcTime: 0 });
  const bundle = q.data?.bundle;
  const byUrl = new Map<string, any>((bundle?.entry ?? []).map((e: any) => [e.fullUrl, e.resource]));
  const comp = (bundle?.entry ?? []).map((e: any) => e.resource).find((r: any) => r?.resourceType === "Composition");
  const attachments = (bundle?.entry ?? []).map((e: any) => e.resource).filter((r: any) => r?.resourceType === "DocumentReference" && r.content?.[0]?.attachment?.data);

  return (
    <Dialog open onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>{q.data?.title ?? "Record"}</DialogTitle>
      <DialogContent dividers>
        {q.isLoading ? <ListSkeleton rows={4} /> : q.isError ? <ErrorState message={apiErrorText(q.error)} onRetry={() => q.refetch()} /> : (
          <Box>
            <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mb: 2 }}>
              {q.data.facility ?? "Other hospital"} · {day(q.data.recordDate)} · kept until {day(q.data.eraseAt)}
            </Typography>
            {(comp?.section ?? []).filter((s: any) => s.title !== "Document reference").map((s: any, i: number) => {
              const text = plain(s.text?.div);
              const lines = (s.entry ?? []).flatMap((e: any) => {
                const r = byUrl.get(e.reference);
                const subs = (r?.result ?? []).map((x: any) => lineFor(byUrl.get(x.reference))).filter(Boolean).map((l: string) => `  ${l}`);
                return [lineFor(r), ...subs].filter(Boolean);
              });
              return (
                <Box key={i} sx={{ mb: 2 }}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 800 }}>{s.title}</Typography>
                  {text && <Typography variant="body2" sx={{ whiteSpace: "pre-wrap" }}>{text}</Typography>}
                  {lines.map((l: string, j: number) => <Typography key={j} variant="body2" sx={{ whiteSpace: "pre-wrap" }}>{l.startsWith("  ") ? l : `- ${l}`}</Typography>)}
                </Box>
              );
            })}
            {attachments.map((d: any, i: number) => (
              <Button key={i} size="small" startIcon={<OpenInNewRounded />} onClick={() => openAttachment(d.content[0].attachment)} sx={{ mr: 1 }}>
                {d.content[0].attachment.title ?? "Open attached file"}
              </Button>
            ))}
          </Box>
        )}
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Close</Button></DialogActions>
    </Dialog>
  );
}
/* eslint-enable @typescript-eslint/no-explicit-any */
