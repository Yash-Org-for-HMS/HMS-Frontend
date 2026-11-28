import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import {
  Box, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, InputAdornment,
  Button, Chip, Stack, Typography, Pagination, Alert,
} from "@mui/material";
import { SearchRounded, ArrowBackRounded, PrintRounded, OpenInNewRounded, WarningAmberRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { apiErrorText } from "@/utils/apiError";
import { formatINR, formatDate, formatDateTime } from "@/utils/format";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { usePrintWindow } from "@/utils/usePrintWindow";
import { assetUrl } from "@/utils/assetUrl";
import { rangeFlag } from "@/utils/labFlags";
import PageHeader from "@/components/layout/PageHeader";
import ErrorState from "@/components/ErrorState";
import Mascot from "@/components/Mascot";
import { ListSkeleton } from "@/components/TableRowsSkeleton";

/**
 * A department's Patients page (Nov 28 2026) - lab, radiology, pharmacy. The
 * patients it served, latest first; typing finds any patient by name, UHID or
 * phone. Opening one shows only that department's history (tests and
 * results / scans / medicines, returns, allergies) under a short header - no
 * bills, dues, documents or consent forms: what the work needs, nothing more.
 */

type Kind = "LAB" | "RADIOLOGY" | "PHARMACY";

interface PatientRow { patientId: string; name: string; uhid: string; age: number | null; gender: string | null; phone: string | null; lastVisit?: string | null; visits?: number }
interface Header { patientId: string; name: string; uhid: string; age: number | null; gender: string | null; phone: string | null }

const CFG: Record<Kind, { title: string; subtitle: string; recent: string; search: string; served: string }> = {
  LAB: { title: "Patients", subtitle: "Patients the lab has tested, latest first - open one for their results over time, or to reprint a report.", recent: "/lab/patients/recent", search: "/lab/patients", served: "Last test" },
  RADIOLOGY: { title: "Patients", subtitle: "Patients radiology has scanned, latest first - open one for their scans and reports.", recent: "/lab/patients/recent?kind=radiology", search: "/lab/patients", served: "Last scan" },
  PHARMACY: { title: "Patients", subtitle: "Patients the pharmacy has served, latest first - open one for their medicines, returns, allergies and waiting prescriptions.", recent: "/pharmacy/patients/recent", search: "/pharmacy/patients", served: "Last visit" },
};

const who = (p: { age: number | null; gender: string | null }) => [p.age != null ? `${p.age} y` : null, p.gender].filter(Boolean).join(" / ");

export default function DepartmentPatients({ kind }: { kind: Kind }) {
  const cfg = CFG[kind];
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim(), 300);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);

  // Nothing typed: the department's own patients. Typed: any patient (a new arrival too).
  const { data, isLoading, isError, error, refetch } = useQuery<{ data: PatientRow[]; pagination?: { totalPages: number } }>({
    queryKey: ["dept-patients", kind, q, page],
    queryFn: async () => {
      if (q.length >= 2) {
        const r = (await axiosInstance.get(cfg.search, { params: { search: q, page, limit: 20 } })).data;
        const rows: PatientRow[] = (r.data ?? []).map((p: { patientId: string; firstName?: string; lastName?: string; uhidNumber: string; phone?: string | null; dateOfBirth?: string | null; genderLabel?: string | null; gender?: { genderLabel?: string } | null }) => {
          const dob = p.dateOfBirth ? new Date(p.dateOfBirth) : null;
          const age = dob ? Math.floor((Date.now() - dob.getTime()) / (365.25 * 86_400_000)) : null;
          return { patientId: p.patientId, name: `${p.firstName ?? ""} ${p.lastName ?? ""}`.trim() || "Patient", uhid: p.uhidNumber, phone: p.phone ?? null, age, gender: p.genderLabel ?? p.gender?.genderLabel ?? null };
        });
        return { data: rows, pagination: r.pagination };
      }
      const url = cfg.recent.includes("?") ? `${cfg.recent}&page=${page}&limit=20` : `${cfg.recent}?page=${page}&limit=20`;
      return (await axiosInstance.get(url)).data;
    },
    placeholderData: keepPreviousData,
    enabled: !open,
  });

  if (open) return <PatientHistory kind={kind} patientId={open} onBack={() => setOpen(null)} />;
  const rows = data?.data ?? [];

  return (
    <Box>
      <PageHeader title={cfg.title} subtitle={cfg.subtitle} />
      <Paper elevation={0} sx={{ p: 2, borderRadius: 3, border: "1px solid", borderColor: "divider" }}>
        <TextField
          size="small" placeholder="Search any patient by name, UHID or phone" value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }} sx={{ mb: 2, width: { xs: "100%", sm: 380 } }}
          InputProps={{ startAdornment: <InputAdornment position="start"><SearchRounded fontSize="small" /></InputAdornment> }}
        />
        {isLoading ? <ListSkeleton rows={6} /> : isError ? <ErrorState message={apiErrorText(error)} onRetry={() => refetch()} /> : rows.length === 0 ? (
          <Mascot pose="nothing-here-yet" subtitle={q.length >= 2 ? `No patient matches "${q}".` : "No patients yet - search to find one."} size={110} />
        ) : (
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell sx={{ fontWeight: 700 }}>Patient</TableCell>
                  <TableCell sx={{ fontWeight: 700 }}>UHID</TableCell>
                  <TableCell sx={{ fontWeight: 700 }}>Age / sex</TableCell>
                  <TableCell sx={{ fontWeight: 700 }}>Phone</TableCell>
                  {q.length < 2 && <TableCell sx={{ fontWeight: 700 }}>{cfg.served}</TableCell>}
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((p) => (
                  <TableRow key={p.patientId} hover sx={{ cursor: "pointer" }} onClick={() => setOpen(p.patientId)}>
                    <TableCell sx={{ fontWeight: 600 }}>{p.name}</TableCell>
                    <TableCell>{p.uhid}</TableCell>
                    <TableCell>{who(p) || "-"}</TableCell>
                    <TableCell>{p.phone || "-"}</TableCell>
                    {q.length < 2 && <TableCell>{p.lastVisit ? formatDate(p.lastVisit) : "-"}{p.visits ? <Typography component="span" variant="caption" sx={{ color: "text.secondary" }}> · {p.visits}</Typography> : null}</TableCell>}
                    <TableCell align="right"><Button size="small" sx={{ textTransform: "none" }}>Open</Button></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
        {(data?.pagination?.totalPages ?? 1) > 1 && (
          <Box sx={{ display: "flex", justifyContent: "flex-end", mt: 2 }}>
            <Pagination size="small" count={data!.pagination!.totalPages} page={page} onChange={(_, pg) => setPage(pg)} />
          </Box>
        )}
      </Paper>
    </Box>
  );
}

function PatientCard({ p, children }: { p: Header; children?: React.ReactNode }) {
  return (
    <Paper elevation={0} sx={{ p: 2, mb: 2, borderRadius: 3, border: "1px solid", borderColor: "divider" }}>
      <Typography variant="h6" sx={{ fontWeight: 700 }}>{p.name}</Typography>
      <Typography variant="body2" sx={{ color: "text.secondary" }}>{[p.uhid, who(p), p.phone].filter(Boolean).join(" · ")}</Typography>
      {children}
    </Paper>
  );
}

const STATUS: Record<string, { label: string; color: "default" | "info" | "warning" | "success" }> = {
  ORDERED: { label: "Ordered", color: "default" }, SAMPLE_COLLECTED: { label: "Sample collected", color: "info" },
  RESULTS_IN: { label: "Results in", color: "warning" }, VERIFIED: { label: "Verified", color: "success" },
};

function PatientHistory({ kind, patientId, onBack }: { kind: Kind; patientId: string; onBack: () => void }) {
  const url = kind === "LAB" ? `/lab/patients/${patientId}/lab-history` : kind === "RADIOLOGY" ? `/lab/patients/${patientId}/scan-history` : `/pharmacy/patients/${patientId}/history`;
  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: ["dept-patient-history", kind, patientId], queryFn: async () => (await axiosInstance.get(url)).data.data });
  const openPrint = usePrintWindow();
  const navigate = useNavigate();

  return (
    <Box>
      <Button startIcon={<ArrowBackRounded />} onClick={onBack} sx={{ textTransform: "none", mb: 1 }}>All patients</Button>
      {isLoading ? <ListSkeleton rows={6} /> : isError || !data ? <ErrorState message={apiErrorText(error)} onRetry={() => refetch()} /> : (
        <>
          <PatientCard p={data.patient}>
            {kind === "PHARMACY" && (
              <Box sx={{ mt: 1.5 }}>
                {data.allergies.length
                  ? <Alert severity="error" icon={<WarningAmberRounded />} sx={{ py: 0 }}>Allergies: {data.allergies.map((a: { allergen: string; severity?: string | null }) => `${a.allergen}${a.severity ? ` (${a.severity.toLowerCase()})` : ""}`).join(", ")}</Alert>
                  : <Typography variant="body2" sx={{ color: "text.secondary" }}>No allergies recorded.</Typography>}
              </Box>
            )}
          </PatientCard>

          {kind === "LAB" && (
            data.orders.length === 0 ? <Mascot pose="nothing-here-yet" subtitle="No lab tests for this patient yet." size={100} /> : (
              <Stack spacing={1.5}>
                {data.orders.map((o: { labOrderId: string; orderedAt: string; status: string; inPatient: boolean; results: { test: string; unit: string | null; value: string | null; range: string | null; critical: boolean }[] }) => (
                  <Paper key={o.labOrderId} elevation={0} sx={{ p: 2, borderRadius: 3, border: "1px solid", borderColor: "divider" }}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1, flexWrap: "wrap" }}>
                      <Typography sx={{ fontWeight: 700 }}>{formatDateTime(o.orderedAt)}</Typography>
                      <Chip size="small" label={STATUS[o.status]?.label ?? o.status} color={STATUS[o.status]?.color ?? "default"} variant="outlined" />
                      {o.inPatient && <Chip size="small" label="In-patient" />}
                      <Box sx={{ flex: 1 }} />
                      <Button size="small" startIcon={<PrintRounded />} disabled={o.status !== "VERIFIED" && o.status !== "RESULTS_IN"} onClick={() => openPrint(`/lab/orders/${o.labOrderId}/print`)} sx={{ textTransform: "none" }}>Reprint report</Button>
                    </Box>
                    <Table size="small">
                      <TableBody>
                        {o.results.map((r, i) => {
                          const flag = r.value ? rangeFlag(r.value, r.range) : null;
                          return (
                            <TableRow key={i}>
                              <TableCell sx={{ width: "40%" }}>{r.test}</TableCell>
                              <TableCell sx={{ fontWeight: 700, color: r.critical || flag ? "error.main" : undefined }}>
                                {r.value ?? <Typography component="span" variant="body2" sx={{ color: "text.secondary" }}>Pending</Typography>}{r.value && r.unit ? ` ${r.unit}` : ""}
                                {flag && <Chip size="small" label={flag === "H" ? "High" : "Low"} color="error" sx={{ ml: 1, height: 18 }} />}
                                {r.critical && <Chip size="small" label="Critical" color="error" sx={{ ml: 1, height: 18 }} />}
                              </TableCell>
                              <TableCell sx={{ color: "text.secondary" }}>{r.range ?? ""}</TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </Paper>
                ))}
              </Stack>
            )
          )}

          {kind === "RADIOLOGY" && (
            data.scans.length === 0 ? <Mascot pose="nothing-here-yet" subtitle="No scans for this patient yet." size={100} /> : (
              <Stack spacing={1.5}>
                {data.scans.map((s: { radiologyOrderId: string; scan: string; status: string; orderedAt: string; reportUrl: string | null; findings: string | null; inPatient: boolean }) => (
                  <Paper key={s.radiologyOrderId} elevation={0} sx={{ p: 2, borderRadius: 3, border: "1px solid", borderColor: "divider" }}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
                      <Typography sx={{ fontWeight: 700 }}>{s.scan}</Typography>
                      <Chip size="small" label={s.status.replace(/_/g, " ").toLowerCase()} variant="outlined" />
                      {s.inPatient && <Chip size="small" label="In-patient" />}
                      <Typography variant="body2" sx={{ color: "text.secondary" }}>{formatDateTime(s.orderedAt)}</Typography>
                      <Box sx={{ flex: 1 }} />
                      {s.reportUrl && <Button size="small" startIcon={<PrintRounded />} href={assetUrl(s.reportUrl)} target="_blank" rel="noopener" sx={{ textTransform: "none" }}>Report file</Button>}
                      <Button size="small" startIcon={<OpenInNewRounded />} onClick={() => navigate(`/lab/radiology/${s.radiologyOrderId}`)} sx={{ textTransform: "none" }}>Open</Button>
                    </Box>
                    {s.findings && <Typography variant="body2" sx={{ mt: 1, color: "text.secondary" }}>{s.findings}</Typography>}
                  </Paper>
                ))}
              </Stack>
            )
          )}

          {kind === "PHARMACY" && <PharmacyHistory data={data} />}
        </>
      )}
    </Box>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Paper elevation={0} sx={{ p: 2, mb: 2, borderRadius: 3, border: "1px solid", borderColor: "divider" }}>
      <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1 }}>{title}</Typography>
      {children}
    </Paper>
  );
}

function PharmacyHistory({ data }: { data: {
  waitingPrescriptions: { prescriptionId: string; date: string; items: { medicineName: string | null; genericName: string | null; dosage: string; frequency: string; durationDays: number; quantity: number; buyOutside: boolean }[] }[];
  sales: { pharmacyOrderId: string; date: string; total: number; items: { medicine: string; quantity: number; unitPrice: number }[] }[];
  wardIssues: { medicine: string; quantity: number; dosage: string | null; frequency: string | null; date: string; batchNumber: string | null }[];
  returns: { medicine: string; quantity: number; date: string; reason: string | null; from: string }[];
} }) {
  const none = (t: string) => <Typography variant="body2" sx={{ color: "text.secondary" }}>{t}</Typography>;
  return (
    <>
      <Section title="Prescriptions waiting">
        {data.waitingPrescriptions.length === 0 ? none("Nothing waiting.") : data.waitingPrescriptions.map((w) => (
          <Box key={w.prescriptionId} sx={{ mb: 1 }}>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>{formatDate(w.date)}</Typography>
            {w.items.map((i, k) => (
              <Typography key={k} variant="body2">{i.medicineName || i.genericName} - {i.dosage}, {i.frequency}, {i.durationDays} days · qty {i.quantity}{i.buyOutside ? " (buy outside)" : ""}</Typography>
            ))}
          </Box>
        ))}
      </Section>
      <Section title="Medicines from the counter">
        {data.sales.length === 0 ? none("No counter sales.") : (
          <Table size="small">
            <TableBody>
              {data.sales.map((s) => (
                <TableRow key={s.pharmacyOrderId}>
                  <TableCell sx={{ whiteSpace: "nowrap", width: 170 }}>{formatDateTime(s.date)}</TableCell>
                  <TableCell>{s.items.map((i) => `${i.medicine} x ${i.quantity}`).join(", ")}</TableCell>
                  <TableCell align="right" sx={{ fontWeight: 600 }}>{formatINR(s.total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>
      <Section title="Medicines issued to the ward">
        {data.wardIssues.length === 0 ? none("No ward issues.") : (
          <Table size="small">
            <TableBody>
              {data.wardIssues.map((w, k) => (
                <TableRow key={k}>
                  <TableCell sx={{ whiteSpace: "nowrap", width: 170 }}>{formatDateTime(w.date)}</TableCell>
                  <TableCell>{w.medicine} x {w.quantity}{w.dosage || w.frequency ? ` · ${[w.dosage, w.frequency].filter(Boolean).join(" ")}` : ""}</TableCell>
                  <TableCell sx={{ color: "text.secondary" }}>{w.batchNumber ? `Batch ${w.batchNumber}` : ""}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>
      <Section title="Returned">
        {data.returns.length === 0 ? none("Nothing returned.") : data.returns.map((r, k) => (
          <Box key={k} sx={{ display: "flex", gap: 1.5, py: 0.5 }}>
            <Typography variant="body2" sx={{ width: 170, flexShrink: 0 }}>{formatDateTime(r.date)}</Typography>
            <Typography variant="body2">{r.medicine} x {r.quantity} <Typography component="span" variant="caption" sx={{ color: "text.secondary" }}>({r.from === "COUNTER" ? "counter refund" : "ward"}{r.reason ? ` - ${r.reason}` : ""})</Typography></Typography>
          </Box>
        ))}
      </Section>
    </>
  );
}
