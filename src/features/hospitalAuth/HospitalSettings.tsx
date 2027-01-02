import { useState, useEffect } from "react";
import { FORM_PAGE_WIDTH } from "@/components/layout/pageWidth";
import { SEMANTIC } from "@/styles/accents";
import { getApiErrorMessage, apiErrorText } from "@/utils/apiError";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import ErrorState from "@/components/ErrorState";
import {
  Box,
  Typography,
  Paper,
  TextField,
  Button,
  Switch,
  FormControlLabel,
  RadioGroup,
  Radio,
  Collapse,
} from "@mui/material";
import {
  SaveRounded,
  ExpandMoreRounded,
  ExpandLessRounded,
} from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { useToast } from "@/providers/ToastContext";
import PageHeader from "@/components/layout/PageHeader";
import HeartbeatLoader from "@/components/HeartbeatLoader";
import DetailSkeleton from "@/components/skeletons/DetailSkeleton";
import MessagingSettings from "./MessagingSettings";

export default function HospitalSettings() {
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const queryClient = useQueryClient();
  const [formData, setFormData] = useState({

    // Messages
    smsEnabled: true,

    // Clinical Workflow
    vitalsCollector: "RECEPTIONIST" as "RECEPTIONIST" | "NURSE",
    billingStrategy: "PRE_PAID" as "PRE_PAID" | "POST_PAID",
    // Kept as a string so the field can be cleared while typing; parsed on save.
    refundApprovalThreshold: "5000",

    // Lab & radiology
    labVerificationEnabled: false,
  });

  const { data: settingsData, isLoading: loading, isError, error, refetch } = useQuery({
    queryKey: ["hospital-settings"],
    queryFn: async () => (await axiosInstance.get("/hospital/settings")).data.data,
  });

  // Seed the editable form once settings load.
  useEffect(() => {
    if (!settingsData) return;
    const settings = settingsData.settings || {};
    setFormData({
      smsEnabled: settings.smsEnabled ?? true,
      vitalsCollector: (settings.vitalsCollector as "RECEPTIONIST" | "NURSE") || "RECEPTIONIST",
      billingStrategy: (settings.billingStrategy as "PRE_PAID" | "POST_PAID") || "PRE_PAID",
      refundApprovalThreshold: settings.refundApprovalThreshold != null ? String(settings.refundApprovalThreshold) : "5000",
      labVerificationEnabled: settings.labVerificationEnabled ?? false,
    });
  }, [settingsData]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value, type, checked } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: type === "checkbox" ? checked : value,
    }));
  };

  // The SMS switch takes effect the moment it is flipped - a switch that waits
  // for "Save Settings" at the bottom of the page looked off while SMS stayed on.
  const [smsSaving, setSmsSaving] = useState(false);
  const [smsSetupOpen, setSmsSetupOpen] = useState(false);
  const toggleSms = async (on: boolean) => {
    setFormData((prev) => ({ ...prev, smsEnabled: on }));
    setSmsSaving(true);
    try {
      await axiosInstance.put("/hospital/settings", { smsEnabled: on });
      await queryClient.invalidateQueries({ queryKey: ["hospital-settings"] });
      await queryClient.invalidateQueries({ queryKey: ["enabled-modules"] });
      toast.success(on ? "SMS turned on" : "SMS turned off - no SMS will be sent");
    } catch (err: unknown) {
      setFormData((prev) => ({ ...prev, smsEnabled: !on }));
      toast.error(getApiErrorMessage(err, "Couldn't change the SMS setting"));
    } finally {
      setSmsSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      // The threshold is held as a string so the field can be emptied while
      // typing. Sending "" would arrive as Number("") === 0, which means
      // "every refund needs approval" - a blank box must not silently do that,
      // so an empty value leaves the setting untouched.
      const raw = formData.refundApprovalThreshold;
      // The SMS switch saves itself the moment it is flipped.
      const payload: Record<string, unknown> = { ...formData };
      delete payload.smsEnabled;
      if (raw === "" || raw == null) delete payload.refundApprovalThreshold;
      else payload.refundApprovalThreshold = Number(raw);

      await axiosInstance.put("/hospital/settings", payload);
      // Screens that read these (the lab's Verify button, the doctor's results) pick the change up.
      await queryClient.invalidateQueries({ queryKey: ["hospital-settings"] });
      // The SMS on/off switch drives the SMS buttons on every screen.
      await queryClient.invalidateQueries({ queryKey: ["enabled-modules"] });
      toast.success("Settings updated successfully!");
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Failed to update settings"));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <DetailSkeleton />
    );
  }

  if (isError) {
    return (
      <ErrorState
        title="Couldn't load settings"
        message={apiErrorText(error)}
        onRetry={() => refetch()}
      />
    );
  }

  // One short page of rows, no tabs: each setting is a line with its control
  // on the right. The four rules save together with the button under them;
  // SMS sits apart because it saves the moment it is flipped, and its gateway
  // and message texts (each saved on its own) stay folded until asked for.
  const vitalsByNurse = formData.vitalsCollector === "NURSE";
  const prePaid = formData.billingStrategy === "PRE_PAID";
  return (
    <Box sx={{ maxWidth: FORM_PAGE_WIDTH, mx: "auto", width: "100%" }}>
      <PageHeader title="Hospital Settings" subtitle="Billing rules, who records vitals, lab sign-off and patient SMS." />
      <Paper component="form" onSubmit={handleSubmit} sx={{ bgcolor: "background.paper", border: "1px solid", borderColor: "divider", borderRadius: 3 }}>
        <SettingRow title="When patients pay"
          hint={prePaid ? "Pay first: a service stays locked until its bill is paid." : "Pay at discharge: services start at once and bills add up for discharge."}>
          <RadioGroup row value={formData.billingStrategy} onChange={(e) => setFormData((prev) => ({ ...prev, billingStrategy: e.target.value as "PRE_PAID" | "POST_PAID" }))}>
            <FormControlLabel value="PRE_PAID" control={<Radio size="small" />} label="Pay first" />
            <FormControlLabel value="POST_PAID" control={<Radio size="small" />} label="Pay at discharge" />
          </RadioGroup>
        </SettingRow>
        <SettingRow title="Refunds that need an admin"
          hint={formData.refundApprovalThreshold === "0"
            ? "Every refund waits for an admin to approve."
            : "A refund of this amount or more waits for an admin; smaller ones go back at once. An IPD advance refund, and a void with a medicine not returned, always wait."}>
          <TextField size="small" type="number" label="At or above (₹)" value={formData.refundApprovalThreshold}
            onChange={(e) => setFormData((prev) => ({ ...prev, refundApprovalThreshold: e.target.value }))}
            inputProps={{ min: 0, step: 100 }} sx={{ width: 180 }} />
        </SettingRow>
        <SettingRow title="Who records vitals"
          hint={vitalsByNurse ? "A nurse records them in the Nurse panel before the doctor. Reception does not see Record Vitals." : "Reception records them at check-in, from the queue."}>
          <RadioGroup row value={formData.vitalsCollector} onChange={(e) => setFormData((prev) => ({ ...prev, vitalsCollector: e.target.value as "RECEPTIONIST" | "NURSE" }))}>
            <FormControlLabel value="RECEPTIONIST" control={<Radio size="small" />} label="Reception" />
            <FormControlLabel value="NURSE" control={<Radio size="small" />} label="Nurse" />
          </RadioGroup>
        </SettingRow>
        <SettingRow title="Lab and radiology results need verifying"
          hint={formData.labVerificationEnabled
            ? "On: a second person verifies each result; whoever entered it cannot. Doctors see Verified or Unverified."
            : "Off: a result is final once entered. Turn on if a pathologist or radiologist must sign off (for example, for NABL)."}>
          <Switch checked={formData.labVerificationEnabled} onChange={handleChange} name="labVerificationEnabled" color="primary" />
        </SettingRow>
        <Box sx={{ p: 2, display: "flex", justifyContent: "flex-end" }}>
          <Button type="submit" variant="contained" disabled={saving}
            startIcon={saving ? <HeartbeatLoader size={22} /> : <SaveRounded />}
            sx={{ bgcolor: SEMANTIC.success, "&:hover": { bgcolor: SEMANTIC.successDark }, px: 4 }}>
            {saving ? "Saving..." : "Save Settings"}
          </Button>
        </Box>
      </Paper>

      <Paper sx={{ mt: 3, bgcolor: "background.paper", border: "1px solid", borderColor: "divider", borderRadius: 3 }}>
        <SettingRow last={!smsSetupOpen} title="Patient SMS"
          hint={formData.smsEnabled ? "On: patient messages are sent by SMS. Saved as soon as you flip it." : "Off: no SMS is sent. Saved as soon as you flip it."}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            <Button size="small" onClick={() => setSmsSetupOpen((o) => !o)} endIcon={smsSetupOpen ? <ExpandLessRounded /> : <ExpandMoreRounded />} sx={{ textTransform: "none" }}>
              Gateway &amp; message texts
            </Button>
            <Switch checked={formData.smsEnabled} disabled={smsSaving || !settingsData} onChange={(e) => void toggleSms(e.target.checked)} name="smsEnabled" color="primary" />
          </Box>
        </SettingRow>
        <Collapse in={smsSetupOpen} unmountOnExit>
          <Box sx={{ p: 3 }}><MessagingSettings /></Box>
        </Collapse>
      </Paper>
    </Box>
  );
}

/** One setting: its name and a line on what the current choice does, the control on the right. */
function SettingRow({ title, hint, children, last = false }: { title: string; hint: string; children: React.ReactNode; last?: boolean }) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 3, px: 3, py: 2, borderBottom: last ? 0 : "1px solid", borderColor: "divider" }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>{title}</Typography>
        <Typography variant="body2" sx={{ color: "text.secondary" }}>{hint}</Typography>
      </Box>
      <Box sx={{ flexShrink: 0 }}>{children}</Box>
    </Box>
  );
}
