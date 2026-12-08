import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogTitle, DialogContent, DialogActions, Button, TextField, Typography, Box, Alert } from "@mui/material";
import { PrintRounded, SaveRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { getApiErrorMessage } from "@/utils/apiError";
import { useToast } from "@/providers/ToastContext";
import { useAskReason } from "@/providers/ConfirmContext";
import { usePrintWindow } from "@/utils/usePrintWindow";
import { usePanelBase } from "@/features/ipd/panelBase";
import { formatDateTime } from "@/utils/format";
import type { DischargeSummaryData } from "@/features/ipd/dischargeSummary.types";

/**
 * The treating doctor writes the discharge summary: final diagnosis, course in
 * hospital, condition at discharge, medicines to continue, advice and follow-up.
 * The stay's facts (investigations, procedures, medicines given) are added to
 * the printout automatically, so they are listed here only as a reminder.
 */
type Form = { finalDiagnosis: string; courseInHospital: string; conditionAtDischarge: string; medicinesAtDischarge: string; advice: string; followUpDate: string };
const EMPTY: Form = { finalDiagnosis: "", courseInHospital: "", conditionAtDischarge: "", medicinesAtDischarge: "", advice: "", followUpDate: "" };

export default function DischargeSummaryDialog({ admissionId, patientName, onClose }: { admissionId: string; patientName: string; onClose: () => void }) {
  const toast = useToast();
  const askReason = useAskReason();
  const qc = useQueryClient();
  const openPrint = usePrintWindow();
  const base = usePanelBase();
  // The doctor's edits; until they type, the form shows what was saved.
  const [edits, setEdits] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);

  const { data, isLoading, isError, error } = useQuery<DischargeSummaryData>({
    queryKey: ["discharge-summary", admissionId],
    queryFn: async () => (await axiosInstance.get(`/ipd/admissions/${admissionId}/discharge-summary`)).data.data,
  });
  const w = data?.summary;
  const savedForm: Form = w ? {
    finalDiagnosis: w.finalDiagnosis ?? "", courseInHospital: w.courseInHospital ?? "", conditionAtDischarge: w.conditionAtDischarge ?? "",
    medicinesAtDischarge: w.medicinesAtDischarge ?? "", advice: w.advice ?? "", followUpDate: w.followUpDate ? w.followUpDate.slice(0, 10) : "",
  } : EMPTY;
  const form = edits ?? savedForm;
  const dirty = edits !== null;
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) => { const v = e.target.value; setEdits((f) => ({ ...(f ?? form), [k]: v })); };
  // After discharge the summary has been handed over: changing it is an
  // amendment, which needs a reason (the old wording goes to the audit trail).
  const amending = data?.admission.status === "DISCHARGED" && !!data?.summary;
  const save = async (): Promise<boolean> => {
    let reason: string | undefined;
    if (amending) {
      const r = await askReason({
        title: "Amend the discharge summary",
        message: "This patient has been discharged and the summary may already be with them or their insurer. Why is it being changed?",
        label: "Reason for the change",
        confirmText: "Save amendment",
      });
      if (!r) return false;
      reason = r;
    }
    setSaving(true);
    try {
      await axiosInstance.put(`/ipd/admissions/${admissionId}/discharge-summary`, { ...form, followUpDate: form.followUpDate || null, ...(reason ? { reason } : {}) });
      await qc.invalidateQueries({ queryKey: ["discharge-summary", admissionId] });
      setEdits(null);
      toast.success("Discharge summary saved");
      return true;
    } catch (e) {
      toast.error(getApiErrorMessage(e, "Couldn't save the discharge summary"));
      return false;
    } finally {
      setSaving(false);
    }
  };
  const print = () => openPrint(`${base}/ipd/admissions/${admissionId}/discharge-summary/print`);

  const facts = data ? [
    data.investigations.length ? `${data.investigations.length} test result${data.investigations.length === 1 ? "" : "s"}` : null,
    data.scans.length ? `${data.scans.length} scan${data.scans.length === 1 ? "" : "s"}` : null,
    data.procedures.length ? `${data.procedures.length} procedure${data.procedures.length === 1 ? "" : "s"}` : null,
    data.medicinesGiven.length ? `${data.medicinesGiven.length} medicine${data.medicinesGiven.length === 1 ? "" : "s"} given` : null,
  ].filter(Boolean).join(", ") : "";

  return (
    <Dialog open onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle component="div">
        <Typography variant="h6" sx={{ fontWeight: 700 }}>Discharge summary</Typography>
        <Typography variant="caption" sx={{ color: "text.secondary" }}>
          {patientName}{data?.admission.admissionNumber ? ` · ${data.admission.admissionNumber}` : ""}
          {data?.summary?.updatedAt ? ` · last saved ${formatDateTime(data.summary.updatedAt)}${data.summary.writtenByName ? ` by ${data.summary.writtenByName}` : ""}` : ""}
        </Typography>
      </DialogTitle>
      <DialogContent dividers sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
        {isError && <Alert severity="error">{getApiErrorMessage(error, "Couldn't load this stay")}</Alert>}
        {amending && (
          <Alert severity="warning" sx={{ py: 0.5 }}>
            This patient has been discharged - changes to the summary are amendments and need a reason.
          </Alert>
        )}
        {!isLoading && data && (
          <Alert severity="info" icon={false} sx={{ py: 0.5 }}>
            Added to the printout automatically: dates, admitting diagnosis{facts ? `, ${facts}` : ""}. Write below only what you decide.
          </Alert>
        )}
        <TextField label="Final diagnosis" value={form.finalDiagnosis} onChange={set("finalDiagnosis")} fullWidth multiline minRows={2}
          helperText={data?.admission.admittingDiagnosis ? `On admission: ${data.admission.admittingDiagnosis}` : undefined} />
        <TextField label="Course in hospital" value={form.courseInHospital} onChange={set("courseInHospital")} fullWidth multiline minRows={3}
          placeholder="Presentation, key findings, treatment given and response" />
        <Box sx={{ display: "flex", gap: 2 }}>
          <TextField label="Condition at discharge" value={form.conditionAtDischarge} onChange={set("conditionAtDischarge")} fullWidth placeholder="e.g. Stable, afebrile, ambulatory" />
          <TextField label="Follow-up on" type="date" value={form.followUpDate} onChange={set("followUpDate")} InputLabelProps={{ shrink: true }} sx={{ width: 200 }} />
        </Box>
        <TextField label="Medicines to continue at home" value={form.medicinesAtDischarge} onChange={set("medicinesAtDischarge")} fullWidth multiline minRows={3}
          placeholder={"One per line, e.g.\nTab Dolo 650 - 1 tab three times a day - 3 days"} />
        <TextField label="Advice" value={form.advice} onChange={set("advice")} fullWidth multiline minRows={2} placeholder="Diet, activity, warning signs to come back for" />
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2 }}>
        <Button onClick={onClose} sx={{ textTransform: "none" }}>Close</Button>
        {/* The print tab must open inside the click (a pop-up opened after a save
            is blocked), so unsaved changes are saved first, then printed. */}
        <Typography variant="caption" sx={{ color: "text.secondary", mr: "auto", ml: 1 }}>{dirty ? "Save your changes to print them." : ""}</Typography>
        <Button variant="outlined" startIcon={<PrintRounded />} disabled={saving || isLoading || dirty}
          onClick={print} sx={{ textTransform: "none" }}>
          Print
        </Button>
        <Button variant="contained" startIcon={<SaveRounded />} disabled={saving || !dirty} onClick={() => void save()} sx={{ textTransform: "none" }}>
          {saving ? "Saving…" : amending ? "Save amendment" : "Save"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
