import { useState, useEffect } from "react";
import { getApiErrorMessage } from "@/utils/apiError";
import { useQuery } from "@tanstack/react-query";
import {
  Dialog, DialogTitle, DialogContent, DialogActions,
  Box, Typography, Button, Grid, TextField, Slider,
  Divider, IconButton, Chip, Alert,
} from "@mui/material";
import {
  CloseRounded, FavoriteRounded, ThermostatRounded, MonitorHeartRounded,
  ScaleRounded, BloodtypeRounded, SaveRounded,
  SentimentVeryDissatisfied, SentimentSatisfied, SentimentVerySatisfied,
} from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import HeartbeatLoader from "@/components/HeartbeatLoader";
import { ListSkeleton } from "@/components/TableRowsSkeleton";
import { useToast } from "@/providers/ToastContext";
import { SEMANTIC } from "@/styles/accents";

interface VitalsModalProps {
  open: boolean;
  onClose: () => void;
  appointmentId: string;
  patientId?: string;
  patientName: string;
  onSaved?: () => void;
  readonly?: boolean;
  // Where to READ vitals from. Defaults to the reception endpoint (used by the
  // reception + nurse panels). The doctor panel can't reach /reception/* - it
  // passes its own /doctor/... read path so "View Vitals" doesn't 403 into a
  // blank form. The save endpoint is unaffected (only used when !readonly, i.e.
  // never in the doctor's read-only view).
  readUrl?: string;
}

const defaultVitals = {
  bpSystolic: "",
  bpDiastolic: "",
  pulseRate: "",
  temperatureC: "",
  oxygenSaturation: "",
  heightCm: "",
  weightKg: "",
  bloodSugarLevel: "",
  painScale: 0,
  notes: "",
  ecgRequired: false,
};

function SectionHeader({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, mb: 2, mt: 1 }}>
      <Box sx={{ width: 36, height: 36, borderRadius: 1.5, bgcolor: "rgba(6,182,212,0.12)", display: "flex", alignItems: "center", justifyContent: "center" }}>
        {icon}
      </Box>
      <Typography variant="subtitle2" sx={{ color: "text.primary", fontWeight: 700, letterSpacing: 0.3 }}>
        {label}
      </Typography>
    </Box>
  );
}

function VitalInput({
  label, name, value, onChange, unit, type = "number", placeholder, readonly = false
}: {
  label: string; name: string; value: string; onChange: (e: any) => void;
  unit?: string; type?: string; placeholder?: string; readonly?: boolean;
}) {
  return (
    <TextField
      fullWidth
      size="small"
      label={label}
      name={name}
      value={value}
      onChange={onChange}
      type={type}
      placeholder={placeholder}
      InputProps={{
        readOnly: readonly,
        endAdornment: unit ? (
          <Typography variant="caption" sx={{ color: "text.secondary", whiteSpace: "nowrap", pl: 0.5 }}>
            {unit}
          </Typography>
        ) : undefined,
      }}
      sx={{
        "& .MuiOutlinedInput-root": {
          "& fieldset": { borderColor: "rgba(100,116,139,0.3)" },
          "&:hover fieldset": { borderColor: "rgba(6,182,212,0.5)" },
          "&.Mui-focused fieldset": { borderColor: "primary.main" },
        },
        "& .MuiInputLabel-root.Mui-focused": { color: "primary.main" },
      }}
    />
  );
}

export default function VitalsModal({ open, onClose, appointmentId, patientId, patientName, onSaved, readonly = false, readUrl }: VitalsModalProps) {
  const vitalsReadUrl = readUrl || `/reception/appointments/${appointmentId}/vitals`;
  const [form, setForm] = useState(defaultVitals);
  const [saving, setSaving] = useState(false);
  // After the visit, changing a reading already taken needs a reason (the server
  // refuses without one and keeps it in the audit trail).
  const [changeReason, setChangeReason] = useState("");
  const [success, setSuccess] = useState(false);
  const toast = useToast();

  // Vitals load only when the dialog is open. No vitals yet is a normal, successful
  // answer. A failed load is shown: an empty form would hide readings already taken.
  const { data: existingVitals, isLoading: loading, error: vitalsError, refetch: refetchVitals } = useQuery({
    queryKey: ["vitals", appointmentId, vitalsReadUrl],
    queryFn: async () => (await axiosInstance.get(vitalsReadUrl)).data.data,
    enabled: open && !!appointmentId,
  });
  // BMI calculation
  const bmi = form.heightCm && form.weightKg
    ? (Number(form.weightKg) / Math.pow(Number(form.heightCm) / 100, 2)).toFixed(1)
    : null;

  const bmiCategory = bmi
    ? Number(bmi) < 18.5 ? { label: "Underweight", color: SEMANTIC.info }
      : Number(bmi) < 25 ? { label: "Normal", color: SEMANTIC.success }
        : Number(bmi) < 30 ? { label: "Overweight", color: SEMANTIC.warning }
          : { label: "Obese", color: SEMANTIC.danger }
    : null;

  const painIcon = form.painScale <= 3
    ? <SentimentVerySatisfied sx={{ color: SEMANTIC.success }} />
    : form.painScale <= 6
      ? <SentimentSatisfied sx={{ color: SEMANTIC.warning }} />
      : <SentimentVeryDissatisfied sx={{ color: SEMANTIC.danger }} />;

  const painColor = form.painScale <= 3 ? SEMANTIC.success : form.painScale <= 6 ? SEMANTIC.warning : SEMANTIC.danger;

  // Seed the form when the dialog opens (with fetched/cached vitals), and
  // reset to defaults when it closes.
  useEffect(() => {
    if (!open) {
      setForm(defaultVitals);
      setSuccess(false);
      setChangeReason("");
      return;
    }
    if (existingVitals) {
      const v = existingVitals;
      setForm({
        bpSystolic: v.bpSystolic || "",
        bpDiastolic: v.bpDiastolic || "",
        pulseRate: v.pulseRate || "",
        temperatureC: v.temperatureC || "",
        oxygenSaturation: v.oxygenSaturation || "",
        heightCm: v.heightCm || "",
        weightKg: v.weightKg || "",
        bloodSugarLevel: v.bloodSugarLevel || "",
        painScale: v.painScale || 0,
        notes: v.notes || "",
        ecgRequired: v.ecgRequired || false,
      });
    }
  }, [open, existingVitals]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setForm(prev => ({ ...prev, [name]: value }));
  };

  const reading = (x: unknown) => (x === "" || x == null || Number.isNaN(Number(x)) ? null : Number(x));

  const handleSubmit = async () => {
    setSaving(true);
    try {
      await axiosInstance.post("/reception/vitals", {
        appointmentId,
        patientId,
        ...form,
        // A blank field is "not taken" (null), never 0 - 0 reads as a critical value.
        bpSystolic: reading(form.bpSystolic),
        bpDiastolic: reading(form.bpDiastolic),
        pulseRate: reading(form.pulseRate),
        temperatureC: reading(form.temperatureC),
        oxygenSaturation: reading(form.oxygenSaturation),
        heightCm: reading(form.heightCm),
        weightKg: reading(form.weightKg),
        bloodSugarLevel: reading(form.bloodSugarLevel),
        painScale: Number(form.painScale) || 0,
        ...(existingVitals?.visitClosed && changeReason.trim() ? { reason: changeReason.trim() } : {}),
      });
      setSuccess(true);
      toast.success("Vitals saved successfully");
      onSaved?.();
      setTimeout(() => onClose(), 1200);
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Failed to save vitals"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="md"
      fullWidth
      PaperProps={{
        sx: {
          bgcolor: "background.paper",
          backgroundImage: "none",
          borderRadius: 3,
          border: "1px solid",
          borderColor: "divider",
          maxHeight: "90vh",
        },
      }}
    >
      {/* Header */}
      <DialogTitle sx={{ p: 0 }}>
        <Box
          sx={{
            px: 3, py: 2.5,
            display: "flex", alignItems: "center", justifyContent: "space-between",
            borderBottom: "1px solid", borderColor: "divider",
            background: "linear-gradient(135deg, rgba(6,182,212,0.08) 0%, rgba(16,185,129,0.05) 100%)",
          }}
        >
          <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
            <Box
              sx={{
                width: 44, height: 44, borderRadius: 2,
                display: "flex", alignItems: "center", justifyContent: "center",
              }}
            >
              <MonitorHeartRounded sx={{ color: "#fff", fontSize: 24 }} />
            </Box>
            <Box>
              <Typography variant="h6" sx={{ color: "text.primary", fontWeight: 700, lineHeight: 1 }}>
                Record Vitals
              </Typography>
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                {patientName}
              </Typography>
            </Box>
          </Box>
          <IconButton onClick={onClose} size="small" sx={{ color: "text.secondary" }}>
            <CloseRounded />
          </IconButton>
        </Box>
      </DialogTitle>

      <DialogContent sx={{ p: 3, overflowY: "auto" }}>
        {vitalsError && (vitalsError as { response?: { status?: number } }).response?.status !== 404 && (
          <Alert severity="error" sx={{ mb: 2 }} action={<Button color="inherit" size="small" onClick={() => refetchVitals()}>Retry</Button>}>
            {getApiErrorMessage(vitalsError, "Couldn't load the readings already taken for this visit.")}
          </Alert>
        )}
        {loading ? (
          <ListSkeleton />
        ) : (
          <>
{/* ── Section 1: Blood Pressure & Pulse ── */}
            <SectionHeader icon={<FavoriteRounded sx={{ color: SEMANTIC.danger, fontSize: 20 }} />} label="Cardiovascular" />
            <Grid container spacing={2} sx={{ mb: 3 }}>
              <Grid size={{ xs: 12, sm: 4 }}>
                <VitalInput label="Systolic BP" name="bpSystolic" value={form.bpSystolic} onChange={handleChange} unit="mmHg" placeholder="120" readonly={readonly} />
              </Grid>
              <Grid size={{ xs: 12, sm: 4 }}>
                <VitalInput label="Diastolic BP" name="bpDiastolic" value={form.bpDiastolic} onChange={handleChange} unit="mmHg" placeholder="80" readonly={readonly} />
              </Grid>
              <Grid size={{ xs: 12, sm: 4 }}>
                <VitalInput label="Pulse Rate" name="pulseRate" value={form.pulseRate} onChange={handleChange} unit="bpm" placeholder="72" readonly={readonly} />
              </Grid>
            </Grid>

            <Divider sx={{ borderColor: "divider", mb: 2 }} />

            {/* ── Section 2: Temperature & SpO2 ── */}
            <SectionHeader icon={<ThermostatRounded sx={{ color: SEMANTIC.warning, fontSize: 20 }} />} label="Respiratory & Temperature" />
            <Grid container spacing={2} sx={{ mb: 3 }}>
              <Grid size={{ xs: 12, sm: 6 }}>
                <VitalInput label="Temperature" name="temperatureC" value={form.temperatureC} onChange={handleChange} unit="°C" placeholder="37.0" readonly={readonly} />
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <VitalInput label="Oxygen Saturation (SpO₂)" name="oxygenSaturation" value={form.oxygenSaturation} onChange={handleChange} unit="%" placeholder="98" readonly={readonly} />
              </Grid>
            </Grid>

            <Divider sx={{ borderColor: "divider", mb: 2 }} />

            {/* ── Section 3: Height, Weight & BMI ── */}
            <SectionHeader icon={<ScaleRounded sx={{ color: SEMANTIC.success, fontSize: 20 }} />} label="Anthropometrics" />
            <Grid container spacing={2} sx={{ mb: 3 }}>
              <Grid size={{ xs: 12, sm: 5 }}>
                <VitalInput label="Height" name="heightCm" value={form.heightCm} onChange={handleChange} unit="cm" placeholder="170" readonly={readonly} />
              </Grid>
              <Grid size={{ xs: 12, sm: 5 }}>
                <VitalInput label="Weight" name="weightKg" value={form.weightKg} onChange={handleChange} unit="kg" placeholder="70" readonly={readonly} />
              </Grid>
              <Grid size={{ xs: 12, sm: 2 }}>
                <Box
                  sx={{
                    height: "100%", minHeight: 40, borderRadius: 1.5,
                    border: "1px dashed", borderColor: bmiCategory ? bmiCategory.color : "divider",
                    display: "flex", flexDirection: "column", alignItems: "center",
                    justifyContent: "center", bgcolor: bmiCategory ? `${bmiCategory.color}11` : "transparent",
                    px: 1,
                  }}
                >
                  {bmi ? (
                    <>
                      <Typography variant="h6" sx={{ color: bmiCategory?.color, fontWeight: 800, lineHeight: 1 }}>{bmi}</Typography>
                      <Typography variant="caption" sx={{ color: bmiCategory?.color, fontSize: "0.75rem", fontWeight: 600 }}>BMI</Typography>
                      <Typography variant="caption" sx={{ color: bmiCategory?.color, fontSize: "0.75rem" }}>{bmiCategory?.label}</Typography>
                    </>
                  ) : (
                    <Typography variant="caption" sx={{ color: "text.secondary", textAlign: "center", fontSize: "0.75rem" }}>BMI auto</Typography>
                  )}
                </Box>
              </Grid>
            </Grid>

            <Divider sx={{ borderColor: "divider", mb: 2 }} />

            {/* ── Section 4: Blood Sugar ── */}
            <SectionHeader icon={<BloodtypeRounded sx={{ color: "#8b5cf6", fontSize: 20 }} />} label="Blood Sugar" />
            <Grid container spacing={2} sx={{ mb: 3 }}>
              <Grid size={{ xs: 12, sm: 6 }}>
                <VitalInput label="Blood Sugar Level" name="bloodSugarLevel" value={form.bloodSugarLevel} onChange={handleChange} unit="mg/dL" placeholder="90" readonly={readonly} />
              </Grid>
            </Grid>

            <Divider sx={{ borderColor: "divider", mb: 2 }} />

            {/* ── Section 5: Pain Scale ── */}
            <SectionHeader icon={painIcon} label={`Pain Scale - ${form.painScale}/10`} />
            <Box sx={{ px: 1, mb: 3 }}>
              <Slider
                value={form.painScale}
                onChange={(_, val) => setForm(prev => ({ ...prev, painScale: val as number }))}
                min={0} max={10} step={1}
                disabled={readonly}
                marks={[
                  { value: 0, label: "0\nNone" },
                  { value: 5, label: "5\nModerate" },
                  { value: 10, label: "10\nWorst" },
                ]}
                valueLabelDisplay="auto"
                sx={{
                  color: painColor,
                  "& .MuiSlider-thumb": { boxShadow: `0 0 0 4px ${painColor}22` },
                  "& .MuiSlider-markLabel": { color: "text.secondary", fontSize: "0.75rem" },
                }}
              />
            </Box>

            <Divider sx={{ borderColor: "divider", mb: 2 }} />

            {/* ── Notes ── */}
            <TextField
              fullWidth
              multiline
              rows={3}
              label="Clinical Notes"
              name="notes"
              value={form.notes}
              onChange={handleChange}
              placeholder="Any additional observations, symptoms, or nurse notes..."
              InputProps={{ readOnly: readonly }}
              sx={{
                "& .MuiOutlinedInput-root": {
                  "& fieldset": { borderColor: "rgba(100,116,139,0.3)" },
                  "&:hover fieldset": { borderColor: "rgba(6,182,212,0.5)" },
                  "&.Mui-focused fieldset": { borderColor: "primary.main" },
                },
                "& .MuiInputLabel-root.Mui-focused": { color: "primary.main" },
              }}
            />
            {existingVitals?.visitClosed && !readonly && (
              <TextField
                fullWidth size="small" sx={{ mt: 2 }}
                label="Reason for changing a reading (the visit is over)"
                helperText="Needed only when a reading already taken is changed."
                value={changeReason}
                onChange={(e) => setChangeReason(e.target.value)}
                inputProps={{ maxLength: 200 }}
              />
            )}
          </>
        )}
      </DialogContent>

      <DialogActions
        sx={{
          px: 3, py: 2,
          borderTop: "1px solid", borderColor: "divider",
          display: "flex", justifyContent: "space-between", alignItems: "center",
        }}
      >
        <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
          {bmi && (
            <Chip
              label={`BMI: ${bmi} - ${bmiCategory?.label}`}
              size="small"
              sx={{ bgcolor: `${bmiCategory?.color}22`, color: bmiCategory?.color, fontWeight: 600, fontSize: "0.75rem" }}
            />
          )}
          {form.bpSystolic && form.bpDiastolic && (
            <Chip
              label={`BP: ${form.bpSystolic}/${form.bpDiastolic} mmHg`}
              size="small"
              sx={{ bgcolor: "rgba(239,68,68,0.1)", color: SEMANTIC.dangerLight, fontWeight: 600, fontSize: "0.75rem" }}
            />
          )}
        </Box>
        <Box sx={{ display: "flex", gap: 1.5 }}>
          <Button
            onClick={onClose}
            variant="outlined"
            sx={{ color: "text.secondary", borderColor: "divider", textTransform: "none", "&:hover": { borderColor: "text.secondary" } }}
          >
            Cancel
          </Button>
          {!readonly && (
            <Button
              onClick={handleSubmit}
              variant="contained"
              disabled={saving || success}
              startIcon={saving ? <HeartbeatLoader size={22} /> : <SaveRounded />}
              id="vitals-save-button"
              sx={{
                textTransform: "none",
                fontWeight: 600,
                px: 3,
                "&:hover": { background: "linear-gradient(135deg, #0891b2, #0e7490)" },
              }}
            >
              {saving ? "Saving..." : success ? "Saved!" : "Save Vitals"}
            </Button>
          )}
        </Box>
      </DialogActions>
    </Dialog>
  );
}
