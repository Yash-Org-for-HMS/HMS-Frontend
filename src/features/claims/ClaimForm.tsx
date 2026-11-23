import { useEffect, useMemo, useState } from "react";
import dayjs from "dayjs";
import { getApiErrorMessage } from "@/utils/apiError";
import ErrorState from "@/components/ErrorState";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  Box, Paper, Grid, TextField, MenuItem, Button, Autocomplete, Typography,
  Dialog, DialogTitle, DialogContent, DialogActions, Stack, Divider,
} from "@mui/material";
import { SaveRounded, AddRounded } from "@mui/icons-material";
import { BRAND } from "@/styles/accents";
import { axiosInstance } from "@/api/axios";
import { useToast } from "@/providers/ToastContext";
import PageHeader from "@/components/layout/PageHeader";
import FormSkeleton from "@/components/skeletons/FormSkeleton";
import HeartbeatLoader from "@/components/HeartbeatLoader";
import { SCHEME_OPTIONS, PAYER_TYPE_OPTIONS, RELATION_OPTIONS } from "./claimMeta";

const ACCENT = BRAND.action;
const empty = {
  patientId: "", admissionId: "", surgeryId: "", schemeType: "INSURANCE", payerId: "", policyOrCardNumber: "", tpaName: "",
  patientRelation: "Self", estimatedCost: "", preAuthRequestedAmount: "", preAuthApprovedAmount: "",
  finalClaimedAmount: "", roomRentLimit: "", sumInsured: "", portalReference: "", remarks: "",
};

export default function ClaimForm() {
  const { id } = useParams();
  const isEdit = !!id;
  const navigate = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();

  const [form, setForm] = useState<typeof empty>({ ...empty, patientId: params.get("patientId") || "", admissionId: params.get("admissionId") || "" });
  const [patientLabel, setPatientLabel] = useState("");
  const [saving, setSaving] = useState(false);

  // Opened for a known patient (e.g. from the desk's "Insured stays with no
  // claim"): show who it is instead of an empty search.
  useEffect(() => {
    const pid = params.get("patientId");
    if (isEdit || !pid) return;
    let cancelled = false;
    axiosInstance.get(`/reception/patients/${pid}`)
      .then((res) => { const d = res.data?.data; if (!cancelled && d) setPatientLabel(`${d.firstName || ""} ${d.lastName || ""} (${d.uhidNumber})`.trim()); })
      .catch(() => { /* the search box still works */ });
    return () => { cancelled = true; };
  }, [isEdit, params]);

  // The patient's in-patient stays: a claim tied to its stay is what makes the
  // stay insured (payer prices, room-rent check, deposit kept at discharge).
  const { data: stays = [] } = useQuery<{ admissionId: string; admissionNumber: string; status: string; admissionDate: string }[]>({
    queryKey: ["claim-patient-stays", form.patientId],
    queryFn: async () => (await axiosInstance.get(`/ipd/patients/${form.patientId}/admissions`)).data.data ?? [],
    enabled: !!form.patientId,
  });
  // A new claim for someone in hospital now is almost always for that stay, so
  // it is the default until the desk picks otherwise.
  const [admissionTouched, setAdmissionTouched] = useState(false);
  const admissionValue = form.admissionId
    || (!isEdit && !admissionTouched ? stays.find((st) => st.status === "ADMITTED")?.admissionId ?? "" : "");

  // Not a stay: the day case (theatre case with no admission) it pays for, if
  // any - the case is then priced from the payer's rate list and its bill joins the claim.
  const { data: dayCases = [] } = useQuery<{ surgeryId: string; procedureName: string; scheduledStart: string | null; surgeryDate: string | null; status: string; invoiceId: string | null }[]>({
    queryKey: ["claim-patient-day-cases", form.patientId],
    queryFn: async () => (await axiosInstance.get(`/claims/patients/${form.patientId}/day-cases`)).data.data ?? [],
    enabled: !!form.patientId,
  });

  // Patient search (create mode only).
  const [pSearch, setPSearch] = useState("");
  const [pOptions, setPOptions] = useState<any[]>([]);
  useEffect(() => {
    if (isEdit || pSearch.trim().length < 2) { setPOptions([]); return; }
    const t = setTimeout(async () => {
      try {
        const res = await axiosInstance.get("/reception/patients", { params: { search: pSearch, page: 1, limit: 8 } });
        setPOptions(res.data?.data || []);
      } catch { setPOptions([]); }
    }, 350);
    return () => clearTimeout(t);
  }, [pSearch, isEdit]);

  // Payers dropdown.
  const { data: payers = [], isError: payersFailed, refetch: refetchPayers } = useQuery({
    queryKey: ["claim-payers"],
    queryFn: async () => (await axiosInstance.get("/claims/payers")).data.data as any[],
  });

  // Load existing claim for edit.
  const { data: existing, isLoading: loadingClaim, error: claimError, refetch: refetchClaim } = useQuery({
    queryKey: ["claim", id],
    queryFn: async () => (await axiosInstance.get(`/claims/${id}`)).data.data,
    enabled: isEdit,
  });
  useEffect(() => {
    if (!existing) return;
    setForm({
      patientId: existing.patientId || "",
      admissionId: existing.admissionId || "",
      surgeryId: existing.surgeryId || "",
      schemeType: existing.schemeType || "INSURANCE",
      payerId: existing.payerId || "",
      policyOrCardNumber: existing.policyOrCardNumber || "",
      tpaName: existing.tpaName || "",
      patientRelation: existing.patientRelation || "Self",
      estimatedCost: existing.estimatedCost ?? "",
      preAuthRequestedAmount: existing.preAuthRequestedAmount ?? "",
      preAuthApprovedAmount: existing.preAuthApprovedAmount ?? "",
      finalClaimedAmount: existing.finalClaimedAmount ?? "",
      roomRentLimit: existing.roomRentLimit ?? "",
      sumInsured: existing.sumInsured ?? "",
      portalReference: existing.portalReference || "",
      remarks: existing.remarks || "",
    });
    setPatientLabel(`${existing.patientName} (${existing.uhid})`);
  }, [existing]);

  const set = (k: keyof typeof empty, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const [payerOpen, setPayerOpen] = useState(false);

  const submit = async () => {
    if (!form.patientId) { toast.error("Select a patient."); return; }
    setSaving(true);
    try {
      const num = (v: string) => (v === "" ? undefined : Number(v));
      const payload = {
        patientId: form.patientId,
        admissionId: admissionValue || null,
        // A stay and a day case are never both: picking a stay clears the case.
        surgeryId: admissionValue ? null : (form.surgeryId || null),
        schemeType: form.schemeType,
        payerId: form.payerId || undefined,
        policyOrCardNumber: form.policyOrCardNumber || undefined,
        tpaName: form.tpaName || undefined,
        patientRelation: form.patientRelation || undefined,
        estimatedCost: num(form.estimatedCost),
        preAuthRequestedAmount: num(form.preAuthRequestedAmount),
        preAuthApprovedAmount: num(form.preAuthApprovedAmount),
        finalClaimedAmount: num(form.finalClaimedAmount),
        // Emptied on an edit: the policy has no limit after all, so clear it.
        roomRentLimit: form.roomRentLimit === "" ? (isEdit ? null : undefined) : Number(form.roomRentLimit),
        sumInsured: form.sumInsured === "" ? (isEdit ? null : undefined) : Number(form.sumInsured),
        portalReference: form.portalReference || undefined,
        remarks: form.remarks || undefined,
      };
      const res = isEdit
        ? await axiosInstance.put(`/claims/${id}`, payload)
        : await axiosInstance.post("/claims", payload);
      const claimId = isEdit ? id : res.data?.data?.claimId;
      toast.success(isEdit ? "Claim updated" : `Claim ${res.data?.data?.claimNumber} registered`);
      navigate(`/reception/claims/${claimId}`);
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Failed to save claim"));
    } finally {
      setSaving(false);
    }
  };

  // Government schemes for MAA / PMJAY, insurers and TPAs for private cover.
  const payerOptions = useMemo(() => payers.filter((p: { payerId: string; payerType?: string }) =>
    p.payerId === form.payerId || form.schemeType === "OTHER"
    || (form.schemeType === "MAA" || form.schemeType === "PMJAY") === (p.payerType === "GOVT_SCHEME")), [payers, form.schemeType, form.payerId]);
  // The approved amount is the payer's decision: entered when the claim moves to
  // Pre-auth Approved, editable after that.
  const approvalPending = !isEdit || ["REGISTERED", "PREAUTH_SUBMITTED", "PREAUTH_QUERIED", "PREAUTH_REJECTED"].includes(existing?.status);

  if (isEdit && loadingClaim) return <FormSkeleton />;
  // Never open an edit form blank: saving it would overwrite the claim with empty fields.
  if (isEdit && claimError && !existing) return <ErrorState message={getApiErrorMessage(claimError, "This claim could not be loaded.")} onRetry={() => refetchClaim()} />;

  return (
    <Box>
      <PageHeader title={isEdit ? "Edit Claim" : "New Insurance Claim"} subtitle={isEdit ? (existing?.claimNumber || "") : "Register a cashless or reimbursement case to track it internally."} />
      <Paper elevation={0} sx={{ p: { xs: 2, md: 3 }, borderRadius: 3, border: "1px solid", borderColor: "divider", maxWidth: 900 }}>
        <Grid container spacing={2.5}>
          <Grid size={12} >
            {isEdit || (patientLabel && form.patientId) ? (
              <TextField fullWidth label="Patient" value={patientLabel} disabled />
            ) : (
              <Autocomplete
                options={pOptions}
                getOptionLabel={(o: any) => (typeof o === "string" ? o : `${o.firstName || ""} ${o.lastName || ""} (${o.uhidNumber})`)}
                filterOptions={(x) => x}
                // Only typing searches: picking a result sets the text to its label (reason "reset"), which is not a new search.
              onInputChange={(_, v, reason) => { if (reason === "input") setPSearch(v); else if (reason === "clear") setPSearch(""); }}
                onChange={(_, v: any) => { set("patientId", v?.patientId || ""); }}
                renderInput={(p) => <TextField {...p} fullWidth label="Patient *" placeholder="Search by name or UHID…" />}
                isOptionEqualToValue={(o: any, v: any) => o.patientId === v.patientId}
              />
            )}
          </Grid>

          {form.patientId && (
            <Grid size={12} >
              <TextField select fullWidth label="In-patient stay" value={admissionValue} onChange={(e) => { setAdmissionTouched(true); set("admissionId", e.target.value); }}
                helperText={stays.length ? "Tie the claim to the stay it pays for, so the stay is billed as insured." : "No in-patient stays for this patient - an OPD or day-care claim."}>
                <MenuItem value="">- Not an in-patient stay -</MenuItem>
                {stays.map((st) => (
                  <MenuItem key={st.admissionId} value={st.admissionId}>
                    {st.admissionNumber} · {st.status === "ADMITTED" ? "In hospital" : st.status.toLowerCase()} · {dayjs(st.admissionDate).format("DD MMM YYYY")}
                  </MenuItem>
                ))}
              </TextField>
            </Grid>
          )}
          {form.patientId && !admissionValue && dayCases.length > 0 && (
            <Grid size={12} >
              <TextField select fullWidth label="Day-care case" value={form.surgeryId} onChange={(e) => set("surgeryId", e.target.value)}
                helperText="For a day-care operation: its theatre charges are priced from this payer's rate list and its bill is added to the claim.">
                <MenuItem value="">- Not a day-care case -</MenuItem>
                {dayCases.map((d) => (
                  <MenuItem key={d.surgeryId} value={d.surgeryId}>
                    {d.procedureName} · {dayjs(d.surgeryDate || d.scheduledStart || undefined).format("DD MMM YYYY")} · {d.invoiceId ? "billed" : d.status.toLowerCase().replace(/_/g, " ")}
                  </MenuItem>
                ))}
              </TextField>
            </Grid>
          )}
          <Grid size={{ xs: 12, sm: 6 }} >
            <TextField select fullWidth label="Scheme type" value={form.schemeType} onChange={(e) => setForm((f) => ({ ...f, schemeType: e.target.value, payerId: "" }))}>
              {SCHEME_OPTIONS.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
            </TextField>
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }} >
            <Box sx={{ display: "flex", gap: 1 }}>
              <TextField select fullWidth label="Payer / TPA" value={form.payerId} onChange={(e) => set("payerId", e.target.value)}
                error={payersFailed} helperText={payersFailed ? "Couldn't load payers - use Add, or reopen the form to try again" : undefined}>
                <MenuItem value="">- None -</MenuItem>
                {payerOptions.map((p: any) => <MenuItem key={p.payerId} value={p.payerId}>{p.payerName}</MenuItem>)}
              </TextField>
              <Button size="small" onClick={() => setPayerOpen(true)} sx={{ whiteSpace: "nowrap", color: ACCENT }} startIcon={<AddRounded />}>Add</Button>
            </Box>
          </Grid>

          <Grid size={{ xs: 12, sm: 6 }} >
            <TextField fullWidth label="Policy / MAA card number" value={form.policyOrCardNumber} onChange={(e) => set("policyOrCardNumber", e.target.value)} />
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }} >
            <TextField fullWidth label="TPA name" value={form.tpaName} onChange={(e) => set("tpaName", e.target.value)} />
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }} >
            <TextField select fullWidth label="Patient relation" value={form.patientRelation} onChange={(e) => set("patientRelation", e.target.value)}>
              {RELATION_OPTIONS.map((r) => <MenuItem key={r} value={r}>{r}</MenuItem>)}
            </TextField>
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }} >
            <TextField fullWidth label="Portal reference (CCN)" value={form.portalReference} onChange={(e) => set("portalReference", e.target.value)} />
          </Grid>

          <Grid size={12} ><Divider><Typography variant="caption" sx={{ color: "text.secondary" }}>Amounts (₹) - fill in as the case progresses</Typography></Divider></Grid>
          <Grid size={{ xs: 12, sm: 6, md: 4 }} ><TextField fullWidth type="number" label="Estimated cost" value={form.estimatedCost} onChange={(e) => set("estimatedCost", e.target.value)} /></Grid>
          <Grid size={{ xs: 12, sm: 6, md: 4 }} ><TextField fullWidth type="number" label="Pre-auth requested" value={form.preAuthRequestedAmount} onChange={(e) => set("preAuthRequestedAmount", e.target.value)} /></Grid>
          <Grid size={{ xs: 12, sm: 6, md: 4 }} ><TextField fullWidth type="number" label="Pre-auth approved" value={form.preAuthApprovedAmount} onChange={(e) => set("preAuthApprovedAmount", e.target.value)}
            disabled={approvalPending} helperText={approvalPending ? "Entered when the payer approves (Advance status)" : undefined} /></Grid>
          <Grid size={{ xs: 12, sm: 6, md: 4 }} ><TextField fullWidth type="number" label="Final claimed" value={form.finalClaimedAmount} onChange={(e) => set("finalClaimedAmount", e.target.value)} /></Grid>
          <Grid size={{ xs: 12, sm: 6, md: 4 }} >
            <TextField fullWidth type="number" label="Room rent limit / day" value={form.roomRentLimit} onChange={(e) => set("roomRentLimit", e.target.value)}
              helperText="From the policy. The patient's room is checked against it." />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 4 }} >
            <TextField fullWidth type="number" label="Sum insured" value={form.sumInsured} onChange={(e) => set("sumInsured", e.target.value)}
              helperText="Cover left on the policy. The bill is checked against it." />
          </Grid>
          {/* "Settled" is not editable here - it's recorded via the Record-settlement
              action on the claim (which books the payer payment + audit trail). */}

          <Grid size={12} ><TextField fullWidth multiline rows={2} label="Remarks" value={form.remarks} onChange={(e) => set("remarks", e.target.value)} /></Grid>
        </Grid>

        <Stack direction="row" spacing={1.5} justifyContent="flex-end" sx={{ mt: 3 }}>
          <Button color="inherit" onClick={() => navigate(-1)} disabled={saving}>Cancel</Button>
          <Button variant="contained" onClick={submit} disabled={saving} startIcon={saving ? <HeartbeatLoader size={22} /> : <SaveRounded />}>
            {isEdit ? "Save changes" : "Register claim"}
          </Button>
        </Stack>
      </Paper>

      <AddPayerDialog open={payerOpen} onClose={() => setPayerOpen(false)} onAdded={(p) => { refetchPayers(); set("payerId", p.payerId); setPayerOpen(false); }} />
    </Box>
  );
}

function AddPayerDialog({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: (p: any) => void }) {
  const toast = useToast();
  const [payerName, setName] = useState("");
  const [payerType, setType] = useState("TPA");
  const [portalName, setPortal] = useState("");
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!payerName.trim()) { toast.error("Payer name is required"); return; }
    setSaving(true);
    try {
      const res = await axiosInstance.post("/claims/payers", { payerName: payerName.trim(), payerType, portalName: portalName || undefined });
      toast.success("Payer added");
      setName(""); setPortal("");
      onAdded(res.data.data);
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Failed to add payer"));
    } finally { setSaving(false); }
  };
  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Add payer / TPA</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <TextField label="Payer name" value={payerName} onChange={(e) => setName(e.target.value)} autoFocus fullWidth />
          <TextField select label="Type" value={payerType} onChange={(e) => setType(e.target.value)} fullWidth>
            {PAYER_TYPE_OPTIONS.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
          </TextField>
          <TextField label="Portal (IHX / Heritage / …)" value={portalName} onChange={(e) => setPortal(e.target.value)} fullWidth />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button color="inherit" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button variant="contained" onClick={save} disabled={saving} sx={{ bgcolor: ACCENT }}>Add</Button>
      </DialogActions>
    </Dialog>
  );
}
