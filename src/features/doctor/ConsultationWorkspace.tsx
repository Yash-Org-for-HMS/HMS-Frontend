import { SEMANTIC, BRAND } from "@/styles/accents";
import { useAskReason, useConfirm } from "@/providers/ConfirmContext";
import { useUnsavedGuard } from "@/hooks/useUnsavedGuard";
import { withConsultReason, ReasonCancelled } from "./withConsultReason";
import { getApiErrorMessage } from "@/utils/apiError";
import { calculateAge } from "@/utils/format";
import { useState, useEffect, useRef, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
  Box, Grid, Typography, Paper,
  Button, TextField, Divider, Avatar, IconButton, Tab, Tabs, Checkbox, FormControlLabel, Tooltip, Alert
} from "@mui/material";
import {
  ArrowBackRounded, CheckCircleRounded, SaveRounded, MonitorHeartRounded,
  HistoryRounded, PersonRounded, LocalHospitalRounded, CloudDoneRounded, CloudSyncRounded, CloudOffRounded, MedicationRounded
} from "@mui/icons-material";
import AiSummaryPanel, { DexGlyph } from "./AiSummaryPanel";
import { axiosInstance } from "@/api/axios";
import DetailSkeleton from "@/components/skeletons/DetailSkeleton";
import ErrorState from "@/components/ErrorState";
import PrescriptionWriter from "./PrescriptionWriter";
import SoapTemplateBar, { type SoapTemplate } from "@/components/doctor/SoapTemplateBar";
import LabOrderForm from "./LabOrderForm";
import { useEnabledModules } from "@/hooks/useEnabledModules";
import ConsultationHistory from "@/components/doctor/ConsultationHistory";
import RadiologyOrderForm from "./RadiologyOrderForm";
import RichTextEditor from "@/components/RichTextEditor";
import DiagnosisPanel from "@/components/clinical/DiagnosisPanel";
import HeartbeatLoader from "@/components/HeartbeatLoader";
import { useToast } from "@/providers/ToastContext";

const DOCTOR_BLUE = BRAND.action;

// keepMounted: the prescription and order tabs hold what the doctor has picked
// but not yet saved. Unmounting a hidden tab threw that away without a word, so
// those tabs stay mounted and are only hidden.
function TabPanel(props: any) {
  const { children, value, index, keepMounted, ...other } = props;
  return (
    <div
      role="tabpanel"
      hidden={value !== index}
      {...other}
      style={{ flex: 1, minHeight: 0, overflowY: "auto", display: value === index ? "block" : "none" }}
    >
      {(keepMounted || value === index) && (
        <Box sx={{ p: 2 }}>
          {children}
        </Box>
      )}
    </div>
  );
}

export default function ConsultationWorkspace() {
  const { appointmentId } = useParams();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const askReason = useAskReason();
  const confirm = useConfirm();
  const [context, setContext] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [historyError, setHistoryError] = useState<string | null>(null);

  // Auto-save: track the last-persisted form so we only save real changes, and
  // surface a quiet status indicator instead of a toast on every keystroke.
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const lastSavedRef = useRef<string>("");
  // The same snapshot as state, so "unsaved notes" can be worked out during render.
  const [savedSnapshot, setSavedSnapshot] = useState<string>("");

  const [tabIndex, setTabIndex] = useState(0);
  const [aiOpen, setAiOpen] = useState(false);
  const [rightTabIndex, setRightTabIndex] = useState(0);
  // Lab & radiology ordering is part of the Laboratory module - hide those tabs
  // when the hospital's plan doesn't include it (the API also rejects the order).
  const { isModuleEnabled, smsEnabled } = useEnabledModules();
  const labEnabled = isModuleEnabled("Laboratory");

  // What each writer tab holds that is not saved yet (null = nothing). The
  // writers report it; Complete and leaving the page check it, so medicines or
  // tests picked but never saved are not lost without a word.
  const [unsaved, setUnsaved] = useState<{ rx: string | null; lab: string | null; rad: string | null }>({ rx: null, lab: null, rad: null });
  const setRxUnsaved = useCallback((l: string | null) => setUnsaved((p) => (p.rx === l ? p : { ...p, rx: l })), []);
  const setLabUnsaved = useCallback((l: string | null) => setUnsaved((p) => (p.lab === l ? p : { ...p, lab: l })), []);
  const setRadUnsaved = useCallback((l: string | null) => setUnsaved((p) => (p.rad === l ? p : { ...p, rad: l })), []);
  const unsavedList = [unsaved.rx, unsaved.lab, unsaved.rad].filter((x): x is string => !!x);
  // The tab to open to show the doctor what is unsaved.
  const firstUnsavedTab = unsaved.rx ? 1 : unsaved.lab ? 2 : unsaved.rad ? 3 : null;

  const [form, setForm] = useState({
    soapSubjective: "",
    soapObjective: "",
    soapAssessment: "",
    soapPlan: "",
    diagnosis: "",
    followUpDate: "",
  });

  useEffect(() => {
    fetchContext();
  }, [appointmentId]);

  const fetchContext = async () => {
    try {
      setLoading(true);
      const res = await axiosInstance.get(`/doctor/consultation/appointments/${appointmentId}`);
      const data = res.data.data;
      setContext(data);

      const loadedForm = data.consultation
        ? {
            soapSubjective: data.consultation.soapSubjective || "",
            soapObjective: data.consultation.soapObjective || "",
            soapAssessment: data.consultation.soapAssessment || "",
            soapPlan: data.consultation.soapPlan || "",
            diagnosis: data.consultation.diagnosis || "",
            followUpDate: data.consultation.followUpDate ? new Date(data.consultation.followUpDate).toISOString().split('T')[0] : "",
          }
        : { soapSubjective: "", soapObjective: "", soapAssessment: "", soapPlan: "", diagnosis: "", followUpDate: "" };
      setForm(loadedForm);
      // Seed the baseline so the auto-save effect doesn't fire on the initial load.
      lastSavedRef.current = JSON.stringify(loadedForm);
      setSavedSnapshot(lastSavedRef.current);

      if (data.patient?.patientId) {
        fetchHistory(data.patient.patientId);
      }
    } catch (err: unknown) {
      const errMsg = getApiErrorMessage(err, "Failed to load consultation context");
      setError(errMsg);
      toast.error(errMsg);
    } finally {
      setLoading(false);
    }
  };

  const fetchHistory = async (patientId: string) => {
    try {
      setHistoryError(null);
      const res = await axiosInstance.get(`/doctor/consultation/patients/${patientId}/history`);
      setHistory(res.data.data);
    } catch (err: unknown) {
      // Surfaced distinctly from "no history" below - a fetch failure must not
      // look identical to a patient who genuinely has no past consultations.
      setHistoryError(getApiErrorMessage(err, "Failed to load consultation history"));
    }
  };

  /**
   * Re-reads the consultation's diagnosis text after DiagnosisPanel changes it.
   *
   * That column is now derived by the server from the structured diagnosis rows.
   * The form still carries it - PrescriptionWriter reads it for context, and a
   * SOAP template can still prefill it - so without this the next auto-save
   * would write a stale copy straight back over the server's own value. Only
   * this one field is replaced; the rest of the form may have unsaved edits.
   */
  const refreshDiagnosisMirror = async () => {
    try {
      const res = await axiosInstance.get(`/doctor/consultation/appointments/${appointmentId}`);
      const mirrored = res.data.data?.consultation?.diagnosis ?? "";
      setForm((prev) => ({ ...prev, diagnosis: mirrored }));
    } catch {
      // DiagnosisPanel has already told the user if the write itself failed.
    }
  };

  // Debounced auto-save: persist SOAP edits ~2s after the doctor stops typing so
  // closing the tab mid-note no longer loses work. Skips while loading and when
  // nothing has changed since the last save.
  useEffect(() => {
    if (loading) return;
    const serialized = JSON.stringify(form);
    if (serialized === lastSavedRef.current) return;
    const t = setTimeout(async () => {
      setSaveStatus("saving");
      const result = await handleSave(true);
      if (result !== null) {
        lastSavedRef.current = serialized;
        setSavedSnapshot(serialized);
        setSaveStatus("saved");
      } else {
        setSaveStatus("error");
      }
    }, 2000);
    return () => clearTimeout(t);
  }, [form, loading]);

  const handleSave = async (isAutoSave = false) => {
    try {
      if (!isAutoSave) setSaving(true);
      // Auto-save never prompts. A manual save of a completed visit's changed
      // notes is an amendment: the server asks for a reason, and we ask the doctor.
      const res = isAutoSave
        ? await axiosInstance.post(`/doctor/consultation/appointments/${appointmentId}`, form)
        : await withConsultReason(askReason, (reason) => axiosInstance.post(`/doctor/consultation/appointments/${appointmentId}`, { ...form, reason }));

      // Update context if consultationId was generated
      if (res.data.data?.consultationId && !context?.consultation?.consultationId) {
        setContext((prev: any) => ({
          ...prev,
          consultation: { ...prev?.consultation, consultationId: res.data.data.consultationId }
        }));
      }

      if (!isAutoSave) {
        // A manual save also satisfies the auto-save baseline.
        lastSavedRef.current = JSON.stringify(form);
        setSavedSnapshot(lastSavedRef.current);
        setSaveStatus("saved");
        toast.success(context?.visitCompleted ? "Amendment saved" : "Consultation drafted successfully");
      }
      // Return the id when present, but treat any non-throwing save as success
      // (existing consultations may not echo the id back).
      return res.data.data?.consultationId ?? true;
    } catch (err: unknown) {
      if (!isAutoSave && !(err instanceof ReasonCancelled)) toast.error(getApiErrorMessage(err, "Failed to save consultation"));
      return null;
    } finally {
      if (!isAutoSave) setSaving(false);
    }
  };

  const applyTemplate = (t: SoapTemplate) => {
    setForm((prev) => ({
      ...prev,
      soapSubjective: t.soapSubjective || "",
      soapObjective: t.soapObjective || "",
      soapAssessment: t.soapAssessment || "",
      soapPlan: t.soapPlan || "",
      diagnosis: t.diagnosis || prev.diagnosis,
    }));
  };

  // The visit-confirmation SMS goes out on completing unless unticked.
  const [sendConfirmation, setSendConfirmation] = useState(true);

  // A visit already completed is being amended: each change asks for a reason.
  const visitCompleted = !!context?.visitCompleted;

  // The writers call this before their first save, when the visit has no
  // consultation yet. Offline, the notes save is only queued and there is no
  // consultation id - an order sent then would go to a consultation that does
  // not exist, so it is refused here with what to do instead.
  const ensureConsultationId = (what: string) => async (): Promise<string | undefined> => {
    const saved = await handleSave(true);
    if (typeof saved === "string") return saved;
    if (context?.consultation?.consultationId) return context.consultation.consultationId;
    if (saved === true) throw new Error(`Save the notes once you are back online before adding ${what}.`);
    return undefined;
  };

  // Notes not yet auto-saved, or a writer tab holding unsaved items: warn on
  // closing or refreshing the page, and on the Back button.
  const notesPending = !loading && JSON.stringify(form) !== savedSnapshot;
  useUnsavedGuard(unsavedList.length > 0 || notesPending);
  const goBack = async () => {
    if (unsavedList.length > 0) {
      const leave = await confirm({
        title: "Leave without saving?",
        message: `Not saved yet: ${unsavedList.join("; ")}. If you leave now these are lost.`,
        confirmText: "Leave anyway",
      });
      if (!leave) return;
    }
    navigate("/doctor/queue");
  };

  const handleComplete = async () => {
    // Medicines or tests picked but not saved would be lost on completing -
    // say what they are and open the tab, rather than drop them silently.
    if (unsavedList.length > 0) {
      toast.error(`Not saved yet: ${unsavedList.join("; ")}. Save them, or remove them, before ${visitCompleted ? "closing the visit" : "completing the visit"}.`);
      if (firstUnsavedTab != null) setRightTabIndex(firstUnsavedTab);
      return;
    }
    try {
      setCompleting(true);
      // Auto-save first (a reason is asked for if this amends a completed visit)
      await withConsultReason(askReason, (reason) => axiosInstance.post(`/doctor/consultation/appointments/${appointmentId}`, { ...form, reason }));

      // An amendment to a visit already completed is saved above; completing it
      // again would only re-send the visit SMS.
      if (visitCompleted) {
        toast.success("Amendment saved");
        navigate("/doctor/queue");
        return;
      }

      // Then mark complete - and send the visit confirmation SMS if left ticked.
      const done = await axiosInstance.post(`/doctor/consultation/appointments/${appointmentId}/complete`, { sendVisitConfirmation: smsEnabled && sendConfirmation });
      if (done.data?.sms) toast.info(done.data.sms);
      
      navigate("/doctor/queue");
    } catch (err: unknown) {
      if (!(err instanceof ReasonCancelled)) toast.error(getApiErrorMessage(err, "Failed to complete consultation"));
      setCompleting(false);
    }
  };

  if (loading) {
    return <DetailSkeleton />;
  }

  if (error && !context) {
    return (
      <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", p: 4 }}>
        <ErrorState title="Couldn't load the consultation" message={error} onRetry={() => fetchContext()} />
        <Button startIcon={<ArrowBackRounded />} onClick={() => navigate("/doctor/queue")} sx={{ mt: 1 }}>
          Back to Queue
        </Button>
      </Box>
    );
  }

  const p = context?.patient;
  const v = context?.vitals;

  return (
    <Box sx={{ height: "calc(100vh - 100px)",
      // On a short screen (laptop + zoom) the page scrolls rather than squeezing the note area to nothing.
      minHeight: 560, display: "flex", flexDirection: "column", gap: 2 }}>
      {/* Top Bar */}
      <Paper elevation={0} sx={{ p: 2, borderRadius: 3, border: "1px solid", borderColor: "divider", display: "flex", justifyContent: "space-between", alignItems: "center", flexShrink: 0 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
          <IconButton onClick={goBack} aria-label="Back to queue" sx={{ color: "text.secondary" }}>
            <ArrowBackRounded />
          </IconButton>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
            <Avatar sx={{ bgcolor: `${DOCTOR_BLUE}22`, color: DOCTOR_BLUE, fontWeight: 700 }}>
              {p?.firstName?.charAt(0) || "P"}
            </Avatar>
            <Box>
              <Typography variant="h6" sx={{ fontWeight: 800, lineHeight: 1.2 }}>
                {p?.firstName} {p?.lastName}
              </Typography>
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                {p?.gender} • {(p?.dateOfBirth || p?.dob) ? `${calculateAge(p?.dateOfBirth || p?.dob)} yrs` : "Age Unknown"} • {context?.appointment?.reason || "General Checkup"}
              </Typography>
            </Box>
          </Box>
        </Box>
        <Box sx={{ display: "flex", gap: 1.5, alignItems: "center" }}>
          {saveStatus !== "idle" && (
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, mr: 0.5 }}>
              {saveStatus === "saving" && <CloudSyncRounded sx={{ fontSize: 18, color: "text.secondary" }} />}
              {saveStatus === "saved" && <CloudDoneRounded sx={{ fontSize: 18, color: "#16a34a" }} />}
              {saveStatus === "error" && <CloudOffRounded sx={{ fontSize: 18, color: SEMANTIC.danger }} />}
              <Typography variant="caption" sx={{ color: saveStatus === "error" ? SEMANTIC.danger : "text.secondary", fontWeight: 600 }}>
                {saveStatus === "saving" ? "Saving…" : saveStatus === "saved" ? "All changes saved" : "Save failed - retrying on next edit"}
              </Typography>
            </Box>
          )}
          <Tooltip title={"Dr. Dex (AI) reads this patient's own record and gives a short briefing, and answers your questions about it. Check anything clinical before acting on it."}>
          <Button
            variant={aiOpen ? "contained" : "outlined"}
            onClick={() => setAiOpen((v) => !v)}
            startIcon={<DexGlyph size={18} />}
            // Flat brand, matching every other primary action on this toolbar.
            // This button carried a THIRD gradient - blue into violet #8b5cf6 -
            // which sat beside the panel's own sky-to-navy one and the plain
            // indigo "Complete Consultation" button, three treatments for the
            // same accent in a single header.
            sx={aiOpen
              ? { textTransform: "none", fontWeight: 700 }
              : { textTransform: "none", fontWeight: 700, color: DOCTOR_BLUE, borderColor: `${DOCTOR_BLUE}55`, bgcolor: `${DOCTOR_BLUE}0a`, "&:hover": { borderColor: DOCTOR_BLUE, bgcolor: `${DOCTOR_BLUE}18` } }}
          >
            Ask Dr. Dex
          </Button>
          </Tooltip>
          <Button
            variant="outlined"
            onClick={() => handleSave(false)}
            disabled={saving || completing}
            startIcon={saving ? <HeartbeatLoader size={22} /> : <SaveRounded />}
            sx={{ borderColor: "divider", color: "text.primary", textTransform: "none", fontWeight: 600 }}
          >
            {visitCompleted ? "Save amendment" : "Save Draft"}
          </Button>
          {smsEnabled && !visitCompleted && (
            <Tooltip title="Sends the patient the visit confirmation SMS when you complete">
              <FormControlLabel
                sx={{ mr: 0 }}
                control={<Checkbox size="small" checked={sendConfirmation} onChange={(e) => setSendConfirmation(e.target.checked)} />}
                label={<Typography variant="body2">Send visit SMS</Typography>}
              />
            </Tooltip>
          )}
          <Button
            variant="contained"
            onClick={handleComplete}
            disabled={saving || completing}
            startIcon={completing ? <HeartbeatLoader size={22} /> : <CheckCircleRounded />}
            sx={{ textTransform: "none", fontWeight: 600, boxShadow: "0 4px 12px rgba(59,130,246,0.3)" }}
          >
            {visitCompleted ? "Save amendment & close" : "Complete Consultation"}
          </Button>
        </Box>
      </Paper>
      {visitCompleted && (
        <Alert severity="warning" sx={{ flexShrink: 0, borderRadius: 2 }}>
          This visit is completed - changes are amendments and need a reason.
        </Alert>
      )}
<Grid container spacing={2} sx={{ flex: 1, minHeight: 0 }}>
        {/* Left Panel: Patient Info & Vitals */}
        <Grid size={{ xs: 12, md: 3.5 }} sx={{ height: "100%" }}>
          <Paper elevation={0} sx={{ height: "100%", borderRadius: 3, border: "1px solid", borderColor: "divider", display: "flex", flexDirection: "column", overflow: "hidden" }}>
            <Box sx={{ borderBottom: 1, borderColor: "divider" }}>
              <Tabs value={tabIndex} onChange={(e, val) => setTabIndex(val)} variant="fullWidth">
                <Tab icon={<PersonRounded fontSize="small" />} iconPosition="start" label="Patient" sx={{ textTransform: "none", fontWeight: 600, minHeight: 48 }} />
                <Tab icon={<HistoryRounded fontSize="small" />} iconPosition="start" label="History" sx={{ textTransform: "none", fontWeight: 600, minHeight: 48 }} />
              </Tabs>
            </Box>

            <TabPanel value={tabIndex} index={0}>
              <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1, display: "flex", alignItems: "center", gap: 1 }}>
                <MonitorHeartRounded sx={{ color: SEMANTIC.danger, fontSize: 18 }} /> Today's Vitals
              </Typography>
              {v ? (() => {
                // Adult ranges: red = act now, amber = outside normal. A reading
                // that needs attention used to look exactly like a normal one.
                const RED = SEMANTIC.danger, AMBER = SEMANTIC.warningDark;
                const bp = v.bpSystolic == null || v.bpDiastolic == null ? undefined
                  : (v.bpSystolic >= 180 || v.bpSystolic < 90 || v.bpDiastolic >= 120 || v.bpDiastolic >= v.bpSystolic) ? RED
                  : (v.bpSystolic >= 140 || v.bpDiastolic >= 90 || v.bpDiastolic < 60) ? AMBER : undefined;
                const pulse = v.pulseRate == null ? undefined : (v.pulseRate > 120 || v.pulseRate < 50) ? RED : (v.pulseRate > 100 || v.pulseRate < 60) ? AMBER : undefined;
                const temp = v.temperatureC == null ? undefined : (v.temperatureC >= 39 || v.temperatureC < 35) ? RED : v.temperatureC >= 37.6 ? AMBER : undefined;
                const spo2 = v.oxygenSaturation == null ? undefined : v.oxygenSaturation < 90 ? RED : v.oxygenSaturation < 95 ? AMBER : undefined;
                const tone = (c?: string) => ({ fontWeight: c ? 800 : 600, color: c });
                return (
                <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 2, mb: 3 }}>
                  <Box>
                    <Typography variant="caption" sx={{ color: "text.secondary" }}>BP</Typography>
                    <Typography variant="body2" sx={tone(bp)}>{v.bpSystolic != null && v.bpDiastolic != null ? `${v.bpSystolic}/${v.bpDiastolic} mmHg` : "-"}</Typography>
                  </Box>
                  <Box>
                    <Typography variant="caption" sx={{ color: "text.secondary" }}>Pulse</Typography>
                    <Typography variant="body2" sx={tone(pulse)}>{v.pulseRate != null ? `${v.pulseRate} bpm` : "-"}</Typography>
                  </Box>
                  <Box>
                    <Typography variant="caption" sx={{ color: "text.secondary" }}>Temp</Typography>
                    <Typography variant="body2" sx={tone(temp)}>{v.temperatureC != null ? `${v.temperatureC} °C` : "-"}</Typography>
                  </Box>
                  <Box>
                    <Typography variant="caption" sx={{ color: "text.secondary" }}>SpO2</Typography>
                    <Typography variant="body2" sx={tone(spo2)}>{v.oxygenSaturation != null ? `${v.oxygenSaturation}%` : "-"}</Typography>
                  </Box>
                  <Box>
                    <Typography variant="caption" sx={{ color: "text.secondary" }}>Weight</Typography>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>{v.weightKg != null ? `${v.weightKg} kg` : "-"}</Typography>
                  </Box>
                  <Box>
                    <Typography variant="caption" sx={{ color: "text.secondary" }}>Pain</Typography>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>{v.painScale != null ? `${v.painScale}/10` : "-"}</Typography>
                  </Box>
                </Box>
                );
              })() : (
                <Typography variant="body2" sx={{ color: "text.secondary", fontStyle: "italic", mb: 3 }}>
                  No vitals recorded for this visit.
                </Typography>
              )}

              <Divider sx={{ mb: 2 }} />
              
              <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>Allergies & Demographics</Typography>
              <Typography variant="body2" sx={{ color: "text.secondary", mb: 0.5 }}>
                <strong>Blood Group:</strong> {p?.bloodGroup || "Unknown"}
              </Typography>
              <Typography variant="body2" sx={{ color: "text.secondary", mb: 0.5 }}>
                <strong>Allergies:</strong> {p?.allergies || "None reported"}
              </Typography>
              <Typography variant="body2" sx={{ color: "text.secondary" }}>
                <strong>Contact:</strong> {p?.phoneNumber || "N/A"}
              </Typography>
            </TabPanel>

            <TabPanel value={tabIndex} index={1}>
              <ConsultationHistory
                history={history}
                error={historyError}
                onRetry={() => p?.patientId && fetchHistory(p.patientId)}
              />
            </TabPanel>
          </Paper>
        </Grid>

        {/* Right Panel: SOAP Notes */}
        <Grid size={{ xs: 12, md: 8.5 }} sx={{ height: "100%" }}>
          <Paper elevation={0} sx={{ height: "100%", borderRadius: 3, border: "1px solid", borderColor: "divider", display: "flex", flexDirection: "column", overflow: "hidden" }}>

            <Box sx={{ borderBottom: 1, borderColor: "divider" }}>
              <Tabs value={rightTabIndex} onChange={(e, val) => setRightTabIndex(val)} variant="scrollable" scrollButtons="auto">
                <Tab icon={<LocalHospitalRounded fontSize="small" />} iconPosition="start" label="Clinical Notes (SOAP)" sx={{ textTransform: "none", fontWeight: 600, minHeight: 48 }} />
                <Tab icon={<MedicationRounded fontSize="small" />} iconPosition="start" label="Prescription Writer" sx={{ textTransform: "none", fontWeight: 600, minHeight: 48 }} />
                {labEnabled && <Tab icon={<LocalHospitalRounded fontSize="small" />} iconPosition="start" label="Lab Orders" sx={{ textTransform: "none", fontWeight: 600, minHeight: 48 }} />}
                {labEnabled && <Tab icon={<LocalHospitalRounded fontSize="small" />} iconPosition="start" label="Radiology Orders" sx={{ textTransform: "none", fontWeight: 600, minHeight: 48 }} />}
              </Tabs>
            </Box>

            <TabPanel value={rightTabIndex} index={0}>
              <Box sx={{ p: 1 }}>
                <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, mb: 3, flexWrap: "wrap" }}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                    <LocalHospitalRounded sx={{ color: DOCTOR_BLUE }} />
                    <Typography variant="h6" sx={{ fontWeight: 800 }}>Clinical Notes (SOAP)</Typography>
                  </Box>
                  <SoapTemplateBar current={form} onApply={applyTemplate} />
                </Box>

                <Grid container spacing={3}>
                  <Grid size={{ xs: 12 }}>
                    <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1, color: "text.primary" }}>
                      S - Subjective
                    </Typography>
                    <RichTextEditor
                      value={form.soapSubjective}
                      onChange={(val) => setForm({ ...form, soapSubjective: val })}
                      placeholder="Patient's chief complaints, history of present illness..."
                      minHeight={100}
                    />
                  </Grid>

                  <Grid size={{ xs: 12 }}>
                    <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1, color: "text.primary" }}>
                      O - Objective
                    </Typography>
                    <RichTextEditor
                      value={form.soapObjective}
                      onChange={(val) => setForm({ ...form, soapObjective: val })}
                      placeholder="Physical examination findings, visible signs..."
                      minHeight={100}
                    />
                  </Grid>

                  <Grid size={{ xs: 12 }}>
                    <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1, color: "text.primary" }}>
                      A - Assessment & Diagnosis
                    </Typography>
                    <RichTextEditor
                      value={form.soapAssessment}
                      onChange={(val) => setForm({ ...form, soapAssessment: val })}
                      placeholder="Medical diagnosis, differential diagnosis..."
                      minHeight={100}
                    />
                    <Box sx={{ mt: 2 }} />
                    <DiagnosisPanel
                      encounter={{
                        encounterType: "OPD",
                        consultationId: context?.consultation?.consultationId ?? null,
                      }}
                      ensureEncounter={async () => {
                        // The consultation row is created by the first save, so
                        // a diagnosis added before then has nothing to hang off.
                        const saved = await handleSave(true);
                        return typeof saved === "string" ? saved : (context?.consultation?.consultationId ?? null);
                      }}
                      onChanged={refreshDiagnosisMirror}
                    />
                  </Grid>

                  <Grid size={{ xs: 12 }}>
                    <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1, color: "text.primary" }}>
                      P - Plan
                    </Typography>
                    <RichTextEditor
                      value={form.soapPlan}
                      onChange={(val) => setForm({ ...form, soapPlan: val })}
                      placeholder="Treatment plan, prescribed medicines, lab tests ordered, follow-up instructions..."
                      minHeight={150}
                    />
                  </Grid>

                  <Grid size={{ xs: 12, md: 6 }}>
                    <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1, color: "text.primary" }}>
                      Follow-up Date
                    </Typography>
                    <TextField
                      fullWidth
                      type="date"
                      value={form.followUpDate}
                      onChange={(e) => setForm({ ...form, followUpDate: e.target.value })}
                      sx={{ "& fieldset": { borderColor: "divider" } }}
                      InputLabelProps={{ shrink: true }}
                      // A follow-up can only be scheduled from today onward.
                      inputProps={{ min: new Date().toLocaleDateString("en-CA") }}
                    />
                  </Grid>
                </Grid>
              </Box>
            </TabPanel>

            <TabPanel value={rightTabIndex} index={1} keepMounted>
              <Box sx={{ p: 1 }}>
                <PrescriptionWriter
                  consultationId={context?.consultation?.consultationId}
                  patientId={p?.patientId}
                  patientAllergies={(p?.allergiesList || []).map((a: any) => a.allergen).filter(Boolean)}
                  patientInfo={{
                    name: `${p?.firstName || ""} ${p?.lastName || ""}`.trim(),
                    uhid: p?.uhidNumber,
                    age: calculateAge(p?.dateOfBirth || p?.dob),
                    gender: p?.gender,
                  }}
                  patientWeightKg={v?.weightKg != null ? Number(v.weightKg) : null}
                  diagnosis={form.diagnosis}
                  complaints={form.soapSubjective}
                  vitals={v ?? null}
                  onRequireSave={ensureConsultationId("medicines")}
                  onUnsavedChange={setRxUnsaved}
                />
              </Box>
            </TabPanel>

            {labEnabled && (
              <TabPanel value={rightTabIndex} index={2} keepMounted>
                <Box sx={{ p: 1 }}>
                  <LabOrderForm
                    consultationId={context?.consultation?.consultationId}
                    patientId={p?.patientId}
                    onRequireSave={ensureConsultationId("tests")}
                    onUnsavedChange={setLabUnsaved}
                  />
                </Box>
              </TabPanel>
            )}

            {labEnabled && (
              <TabPanel value={rightTabIndex} index={3} keepMounted>
                <Box sx={{ p: 1 }}>
                  <RadiologyOrderForm
                    consultationId={context?.consultation?.consultationId}
                    patientId={p?.patientId}
                    onRequireSave={ensureConsultationId("scans")}
                    onUnsavedChange={setRadUnsaved}
                  />
                </Box>
              </TabPanel>
            )}
            
          </Paper>
        </Grid>
      </Grid>

      {/* Dr. Dex - non-modal slide-over. No backdrop/dimming, so the notes stay
          visible + interactive beside it. Kept ALWAYS mounted (slid off-screen
          when closed) so the briefing + chat persist for the whole visit. */}
      {aiOpen && (
        <Box
          onClick={() => setAiOpen(false)}
          sx={{ display: { xs: "block", md: "none" }, position: "fixed", inset: 0, zIndex: 1200, bgcolor: "rgba(15,23,42,0.35)" }}
        />
      )}
      <Box
        sx={{
          position: "fixed", top: { xs: 0, md: 84 }, right: 0, bottom: { xs: 0, md: 16 },
          width: { xs: "100%", sm: 460 },
          zIndex: 1250,
          px: { xs: 0, md: 2 },
          transform: aiOpen ? "translateX(0)" : "translateX(calc(100% + 40px))",
          transition: "transform .3s cubic-bezier(.4,0,.2,1)",
          pointerEvents: aiOpen ? "auto" : "none",
        }}
      >
        <Paper
          elevation={0}
          sx={{
            height: "100%", display: "flex", flexDirection: "column", overflow: "hidden",
            borderRadius: { xs: 0, md: 4 },
            border: "1px solid", borderColor: "divider",
            boxShadow: "-16px 0 48px rgba(30,41,59,0.18)",
          }}
        >
          <AiSummaryPanel patientId={p?.patientId} onCollapse={() => setAiOpen(false)} />
        </Paper>
      </Box>
    </Box>
  );
}
