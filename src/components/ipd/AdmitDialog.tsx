import { formatINR } from "@/utils/format";
import { useState, useEffect } from "react";
import { BRAND } from "@/styles/accents";
import { getApiErrorMessage } from "@/utils/apiError";
import { useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import {
  Dialog, DialogTitle, DialogContent, DialogActions, Button, Grid, TextField,
  MenuItem, Box, Switch, FormControlLabel, Typography, Divider, Autocomplete, Alert,
} from "@mui/material";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { LocalHotelRounded, PersonAddRounded, HealthAndSafetyRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { useToast } from "@/providers/ToastContext";
import HeartbeatLoader from "../HeartbeatLoader";
import PatientForm from "@/features/reception/PatientForm";
import { SCHEME_OPTIONS } from "@/features/claims/claimMeta";
import { rateWithUnit } from "@/features/ipd/billingUnit";
import SearchableSelect from "@/components/form/SearchableSelect";

interface Props {
  open: boolean;
  onClose: () => void;
  onAdmitted: () => void;
  prefilledPatientId?: string;
}

export default function AdmitDialog({ open, onClose, onAdmitted, prefilledPatientId }: Props) {
  const toast = useToast();
  const qc = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [newPatientLabel, setNewPatientLabel] = useState("");
  const [form, setForm] = useState({
    patientId: prefilledPatientId || "", doctorId: "", bedId: "",
    admittingDiagnosis: "", reason: "", notes: "",
    /** Who pays when it is not an insurance / scheme case - picks the bed tariff. */
    paidBy: "CASH",
  });
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  // Patient picker: searchable server lookup (the dropdowns endpoint no longer
  // ships the full patient register). selectedPatient holds the chosen record.
  const [patientQuery, setPatientQuery] = useState("");
  const debouncedPatientQuery = useDebouncedValue(patientQuery, 300);
  const [selectedPatient, setSelectedPatient] = useState<any | null>(null);

  // Insurance / scheme case - optional; captured here and turned into a claim
  // (linked to the new admission) so the pre-auth flow can start right away.
  const [insuranceOn, setInsuranceOn] = useState(false);
  const [ins, setIns] = useState({ schemeType: "INSURANCE", payerId: "", policyOrCardNumber: "", tpaName: "", estimatedCost: "" });
  const setI = (k: string, v: string) => setIns((f) => ({ ...f, [k]: v }));

  const { data: dropdowns = { patients: [], doctors: [] }, error: dropdownsError, refetch: refetchDropdowns } = useQuery({
    queryKey: ["appointment-dropdowns"],
    queryFn: async () => (await axiosInstance.get("/reception/appointments/dropdowns")).data.data,
    // The same doctor list the booking screens hold for two minutes; it was
    // re-downloaded (5+ server queries) on every dialog open.
    staleTime: 2 * 60_000,
    enabled: open,
  });
  const { data: beds = [], error: bedsError, refetch: refetchBeds } = useQuery<any[]>({
    queryKey: ["ipd-available-beds"],
    queryFn: async () => (await axiosInstance.get("/ipd/beds/available")).data.data,
    enabled: open,
  });
  const { data: payers = [], error: payersError, refetch: refetchPayers } = useQuery<any[]>({
    queryKey: ["claim-payers"],
    queryFn: async () => (await axiosInstance.get("/claims/payers")).data.data,
    enabled: open && insuranceOn,
  });

  const { data: patientOptions = [] } = useQuery<any[]>({
    queryKey: ["admit-patient-search", debouncedPatientQuery],
    queryFn: async () => (await axiosInstance.get("/reception/patients", { params: { search: debouncedPatientQuery, page: 1, limit: 20 } })).data.data || [],
    enabled: open && debouncedPatientQuery.trim().length >= 2,
    placeholderData: keepPreviousData,
  });

  // A male-only or female-only ward is offered only to those patients (the admit refuses it too).
  const patientGender = String(selectedPatient?.genderLabel ?? selectedPatient?.gender?.genderLabel ?? "").toLowerCase();
  const bedsForPatient = beds.filter((b) =>
    !(patientGender === "male" && b.genderRestriction === "FEMALE") && !(patientGender === "female" && b.genderRestriction === "MALE"));

  // Seed the selected-patient record from an id we already hold (prefill from a
  // patient row, or a just-registered patient) so the Autocomplete shows a name.
  useEffect(() => {
    const pid = form.patientId;
    if (!pid || selectedPatient?.patientId === pid) return;
    let cancelled = false;
    axiosInstance.get(`/reception/patients/${pid}`)
      .then((r) => { if (!cancelled && r.data?.data) setSelectedPatient(r.data.data); })
      .catch(() => { /* user can still search */ });
    return () => { cancelled = true; };
  }, [form.patientId]);

  // A bed the admission desk is holding for this patient is chosen for them,
  // until someone picks another.
  const heldBed = form.patientId ? beds.find((b) => b.reservedForPatientId === form.patientId) : undefined;
  const bedId = form.bedId || heldBed?.bedId || "";
  // Every stay needs a consultant (the server refuses one without).
  const canSubmit = form.patientId && form.doctorId && bedId;

  const handleNewPatient = async (patientId: string, mrn: string) => {
    // Pull the fresh patient into the dropdown, then pre-select it.
    await qc.invalidateQueries({ queryKey: ["appointment-dropdowns"] });
    set("patientId", patientId);
    setNewPatientLabel(`New patient · ${mrn}`);
    setRegisterOpen(false);
    toast.success(`Registered ${mrn}`);
  };

  const submit = async () => {
    if (!canSubmit) return;
    setSaving(true);
    try {
      const res = await axiosInstance.post("/ipd/admissions", {
        patientId: form.patientId,
        doctorId: form.doctorId || undefined,
        bedId,
        admittingDiagnosis: form.admittingDiagnosis || undefined,
        reason: form.reason || undefined,
        notes: form.notes || undefined,
        // The bed tariff the stay is priced on: an insurance / scheme case is
        // billed on that payer's tariff, otherwise cash or corporate.
        payerType: insuranceOn ? (ins.schemeType === "MAA" || ins.schemeType === "PMJAY" ? "GOVT_SCHEME" : "INSURANCE") : form.paidBy,
      });
      const admissionId = res.data?.data?.admissionId;

      // If this is an insurance/scheme case, start the claim against the new
      // admission. A claim failure (e.g. permission) must not undo the admit -
      // warn but keep the admission.
      if (insuranceOn && admissionId) {
        try {
          await axiosInstance.post("/claims", {
            patientId: form.patientId,
            admissionId,
            schemeType: ins.schemeType,
            payerId: ins.payerId || undefined,
            policyOrCardNumber: ins.policyOrCardNumber || undefined,
            tpaName: ins.tpaName || undefined,
            estimatedCost: ins.estimatedCost ? Number(ins.estimatedCost) : undefined,
          });
          toast.success("Patient admitted & insurance claim started");
        } catch (claimErr: unknown) {
          toast.error(`Admitted, but couldn't start the claim: ${getApiErrorMessage(claimErr, "permission or validation error")}`);
        }
      } else {
        toast.success("Patient admitted");
      }
      onAdmitted();
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Failed to admit patient"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Dialog open={open} onClose={saving ? undefined : onClose} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <LocalHotelRounded sx={{ color: BRAND.action }} /> Admit Patient
        </DialogTitle>
        <DialogContent dividers>
          {/* An empty bed or doctor list after a failed load would read as "none available". */}
          {(dropdownsError || bedsError || payersError) && (
            <Alert severity="error" sx={{ mb: 2 }}
              action={<Button color="inherit" size="small" onClick={() => { if (dropdownsError) refetchDropdowns(); if (bedsError) refetchBeds(); if (payersError) refetchPayers(); }}>Retry</Button>}>
              {getApiErrorMessage(dropdownsError ?? bedsError ?? payersError, "Couldn't load the doctors, beds or payers.")}
            </Alert>
          )}
          <Grid container spacing={2.5} sx={{ pt: 0.5 }}>
            <Grid size={{ xs: 12 }}>
              <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start" }}>
                <Autocomplete
                  fullWidth
                  disabled={!!prefilledPatientId}
                  options={patientOptions}
                  value={selectedPatient}
                  filterOptions={(x) => x}
                  isOptionEqualToValue={(o: any, v: any) => o.patientId === v?.patientId}
                  getOptionLabel={(p: any) => (p ? `${p.firstName} ${p.lastName} - ${p.uhidNumber}` : "")}
                  onInputChange={(_e, val, reason) => { if (reason === "input") setPatientQuery(val); }}
                  onChange={(_e, val: any) => { setSelectedPatient(val); set("patientId", val?.patientId || ""); setNewPatientLabel(""); }}
                  noOptionsText={debouncedPatientQuery.trim().length < 2 ? "Type at least 2 characters to search…" : "No matching patients"}
                  renderInput={(params) => (
                    <TextField {...params} required label="Patient" placeholder="Search by name, UHID, or phone" helperText={newPatientLabel || undefined} />
                  )}
                />
                {!prefilledPatientId && (
                  <Button variant="outlined" startIcon={<PersonAddRounded />} onClick={() => setRegisterOpen(true)}
                    sx={{ whiteSpace: "nowrap", mt: 0.25, borderColor: "divider", color: "text.primary" }}>New</Button>
                )}
              </Box>
            </Grid>
            <Grid size={{ xs: 12, sm: 6 }}>
              <SearchableSelect
                label="Admitting doctor" name="doctorId" required
                value={form.doctorId} onChange={(e) => set("doctorId", e.target.value)}
                placeholder="Select a doctor"
                searchPlaceholder="Search doctors…"
                options={(dropdowns?.doctors || []).map((d: any) => ({
                  value: d.doctorId,
                  label: `Dr. ${d.user?.firstName || ""} ${d.user?.lastName || ""}`.trim(),
                  // The doctor's department (specializations are gone - see the staff record).
                  secondary: ((dropdowns?.departments || []) as { departmentId: string; departmentName: string }[]).find((x) => x.departmentId === d.departmentId)?.departmentName || undefined,
                }))}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6 }}>
              <SearchableSelect
                label="Bed" name="bedId" required
                value={bedId} onChange={(e) => set("bedId", e.target.value)}
                placeholder="Select a bed"
                searchPlaceholder="Search by ward, room or bed…"
                options={bedsForPatient.map((b) => ({
                  value: b.bedId,
                  label: b.label,
                  // The rate (per day, hour, session...) belongs beside the bed: it is half of what
                  // "which bed" means, and it was previously buried in one line
                  // of a menu too long to read.
                  secondary: [
                    b.dailyCharge ? rateWithUnit(`${formatINR(Number(b.dailyCharge), 0)}`, b.billingMode) : null,
                    b.status === "RESERVED"
                      ? (!b.reservedForPatientId ? "reserved" : b.reservedForPatientId === form.patientId ? "held for this patient" : "held for another patient")
                      : null,
                  ].filter(Boolean).join(" · ") || undefined,
                }))}
                helperText={beds.length === 0 ? "No beds available - free or add one" : undefined}
              />
            </Grid>
            <Grid size={{ xs: 12 }}>
              <TextField fullWidth label="Admitting diagnosis" value={form.admittingDiagnosis} onChange={(e) => set("admittingDiagnosis", e.target.value)} multiline rows={2} placeholder="Provisional diagnosis on admission" />
            </Grid>
            <Grid size={{ xs: 12, sm: 6 }}>
              <TextField fullWidth label="Reason" value={form.reason} onChange={(e) => set("reason", e.target.value)} />
            </Grid>
            <Grid size={{ xs: 12, sm: 6 }}>
              <TextField fullWidth label="Notes" value={form.notes} onChange={(e) => set("notes", e.target.value)} />
            </Grid>

            {!insuranceOn && (
              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField select fullWidth label="Paid by" value={form.paidBy} onChange={(e) => set("paidBy", e.target.value)}
                  helperText="Picks the bed tariff the stay is billed at.">
                  <MenuItem value="CASH">Cash / self-pay</MenuItem>
                  <MenuItem value="CORPORATE">Corporate</MenuItem>
                </TextField>
              </Grid>
            )}

            {/* Insurance / scheme - optional, starts a claim on admit */}
            <Grid size={{ xs: 12 }}>
              <Divider sx={{ mb: 1 }} />
              <FormControlLabel
                control={<Switch checked={insuranceOn} onChange={(e) => setInsuranceOn(e.target.checked)} />}
                label={<Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}><HealthAndSafetyRounded fontSize="small" sx={{ color: BRAND.action }} /><Typography variant="body2" sx={{ fontWeight: 600 }}>Insurance / government-scheme case</Typography></Box>}
              />
            </Grid>
            {insuranceOn && (
              <>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField select fullWidth label="Scheme" value={ins.schemeType} onChange={(e) => setI("schemeType", e.target.value)}>
                    {SCHEME_OPTIONS.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
                  </TextField>
                </Grid>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <SearchableSelect
                    label="Payer / TPA" name="payerId"
                    value={ins.payerId} onChange={(e) => setI("payerId", e.target.value)}
                    placeholder="- None -"
                    emptyOption={{ value: "", label: "- None -" }}
                    searchPlaceholder="Search payers…"
                    options={payers.map((p: any) => ({ value: p.payerId, label: p.payerName }))}
                  />
                </Grid>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField fullWidth label="Policy / MAA card number" value={ins.policyOrCardNumber} onChange={(e) => setI("policyOrCardNumber", e.target.value)} />
                </Grid>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField fullWidth label="TPA name" value={ins.tpaName} onChange={(e) => setI("tpaName", e.target.value)} />
                </Grid>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField fullWidth type="number" label="Estimated cost (₹)" value={ins.estimatedCost} onChange={(e) => setI("estimatedCost", e.target.value)} />
                </Grid>
                <Grid size={{ xs: 12 }}>
                  <Typography variant="caption" sx={{ color: "text.secondary" }}>A claim (status: Registered) is created and linked to this admission; manage pre-auth & documents from Insurance Claims.</Typography>
                </Grid>
              </>
            )}
          </Grid>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={onClose} color="inherit" disabled={saving}>Cancel</Button>
          <Button variant="contained" onClick={submit} disabled={saving || !canSubmit}
            startIcon={saving ? <HeartbeatLoader size={22} /> : <LocalHotelRounded />}
>Admit</Button>
        </DialogActions>
      </Dialog>

      {/* Inline new-patient registration (reuses the reception PatientForm modal). */}
      <Dialog open={registerOpen} onClose={() => setRegisterOpen(false)} maxWidth="md" fullWidth>
        <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <PersonAddRounded sx={{ color: BRAND.action }} /> Register New Patient
        </DialogTitle>
        <DialogContent dividers>
          <PatientForm isModal onSuccess={handleNewPatient} onCancel={() => setRegisterOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}
