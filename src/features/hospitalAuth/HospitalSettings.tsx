import { useState, useEffect } from "react";
import { alpha, type Theme } from "@mui/material/styles";
import { FORM_PAGE_WIDTH } from "@/components/layout/pageWidth";
import { SEMANTIC } from "@/styles/accents";
import { getApiErrorMessage, apiErrorText } from "@/utils/apiError";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import ErrorState from "@/components/ErrorState";
import {
  Box,
  Typography,
  Paper,
  Tabs,
  Tab,
  TextField,
  Button,
  Grid,
  Switch,
  FormControlLabel,
} from "@mui/material";
import {
  SaveRounded,
  LanguageRounded,
  SettingsSuggestRounded,
  ReceiptRounded,
  MedicalServicesRounded,
  PersonRounded,
  LocalHospitalRounded,
  SmsRounded,
} from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { useToast } from "@/providers/ToastContext";
import PageHeader from "@/components/layout/PageHeader";
import HeartbeatLoader from "@/components/HeartbeatLoader";
import DetailSkeleton from "@/components/skeletons/DetailSkeleton";
import MessagingSettings from "./MessagingSettings";

interface TabPanelProps {
  children?: React.ReactNode;
  index: number;
  value: number;
}

function CustomTabPanel(props: TabPanelProps) {
  const { children, value, index, ...other } = props;

  return (
    <div
      role="tabpanel"
      hidden={value !== index}
      id={`settings-tabpanel-${index}`}
      aria-labelledby={`settings-tab-${index}`}
      {...other}
    >
      {value === index && <Box sx={{ pt: 3 }}>{children}</Box>}
    </div>
  );
}

function a11yProps(index: number) {
  return {
    id: `settings-tab-${index}`,
    "aria-controls": `settings-tabpanel-${index}`,
  };
}

export default function HospitalSettings({ embedded = false }: { embedded?: boolean } = {}) {
  const [tabValue, setTabValue] = useState(0);
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const queryClient = useQueryClient();
  const [formData, setFormData] = useState({

    // Localization
    languageCode: "en",
    timezone: "UTC",

    // System Settings
    smsEnabled: true,
    emailEnabled: true,
    whatsappEnabled: false,

    // Billing Defaults
    currencyCode: "INR",
    taxPercentage: 0,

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
    const hospital = settingsData.hospital || {};
    const settings = settingsData.settings || {};
    setFormData({
      languageCode: hospital.languageCode || "en",
      timezone: hospital.timezone || "UTC",
      smsEnabled: settings.smsEnabled ?? true,
      emailEnabled: settings.emailEnabled ?? true,
      whatsappEnabled: settings.whatsappEnabled ?? false,
      currencyCode: settings.currencyCode || "INR",
      taxPercentage: settings.taxPercentage ?? 0,
      vitalsCollector: (settings.vitalsCollector as "RECEPTIONIST" | "NURSE") || "RECEPTIONIST",
      billingStrategy: (settings.billingStrategy as "PRE_PAID" | "POST_PAID") || "PRE_PAID",
      refundApprovalThreshold: settings.refundApprovalThreshold != null ? String(settings.refundApprovalThreshold) : "5000",
      labVerificationEnabled: settings.labVerificationEnabled ?? false,
    });
  }, [settingsData]);

  const handleTabChange = (event: React.SyntheticEvent, newValue: number) => {
    setTabValue(newValue);
  };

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
      const payload: Record<string, unknown> = { ...formData };
      // Not edited on this screen: sending them back would only re-submit (and,
      // if an old value is no longer allowed, fail on) what is already saved.
      delete payload.taxPercentage;
      delete payload.currencyCode;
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

  return (
    <Box sx={{ maxWidth: embedded ? "none" : FORM_PAGE_WIDTH, mx: "auto", width: "100%" }}>
      {!embedded && (
        <PageHeader
          title="Hospital Settings"
          subtitle="Configure appointments, localization, notifications, and billing defaults."
        />
      )}
<Paper
        component="form"
        onSubmit={handleSubmit}
        sx={{
          bgcolor: "background.paper",
          border: "1px solid", borderColor: "divider",
          borderRadius: 3,
        }}
      >
        {/* Inside the Hospital page, whose own tabs run along the top, these
            sections go down the side - one row of tabs on the screen, not two. */}
        <Box sx={{ display: embedded ? "flex" : "block" }}>
        <Box sx={embedded ? { borderRight: 1, borderColor: "divider", flexShrink: 0, py: 2 } : { borderBottom: 1, borderColor: "divider" }}>
          <Tabs
            orientation={embedded ? "vertical" : "horizontal"}
            value={tabValue}
            onChange={handleTabChange}
            variant="scrollable"
            scrollButtons="auto"
            sx={{
              px: embedded ? 0 : 2,
              "& .MuiTab-root": {
                color: "text.secondary",
                textTransform: "none",
                fontWeight: 600,
                fontSize: "0.875rem",
                minHeight: embedded ? 52 : 64,
                ...(embedded ? { justifyContent: "flex-start", px: 3 } : {}),
              },
              "& .Mui-selected": {
                color: "#10b981 !important",
              },
              "& .MuiTabs-indicator": {
                backgroundColor: SEMANTIC.success,
                ...(embedded
                  ? { width: 3, left: 0, borderTopRightRadius: 3, borderBottomRightRadius: 3 }
                  : { height: 3, borderTopLeftRadius: 3, borderTopRightRadius: 3 }),
              },
            }}
          >
            <Tab icon={<LanguageRounded sx={{ mr: 1 }} />} iconPosition="start" label="Localization" {...a11yProps(0)} />
            <Tab icon={<SettingsSuggestRounded sx={{ mr: 1 }} />} iconPosition="start" label="System Settings" {...a11yProps(1)} />
            <Tab icon={<ReceiptRounded sx={{ mr: 1 }} />} iconPosition="start" label="Billing Defaults" {...a11yProps(2)} />
            <Tab icon={<MedicalServicesRounded sx={{ mr: 1 }} />} iconPosition="start" label="Clinical Workflow" {...a11yProps(3)} />
            <Tab icon={<SmsRounded sx={{ mr: 1 }} />} iconPosition="start" label="Messaging" {...a11yProps(4)} />
          </Tabs>
        </Box>

        <Box sx={{ p: 4, flex: 1, minWidth: 0 }}>

          {/* Localization Tab - one language, one timezone and one currency for
              now (the server clock is pinned to IST), so shown, not chosen. */}
          <CustomTabPanel value={tabValue} index={0}>
            <Grid container spacing={3}>
              <Grid size={{ xs: 12, md: 4 }}>
                <TextField fullWidth label="Language" value="English" disabled helperText="Fixed for now" />
              </Grid>
              <Grid size={{ xs: 12, md: 4 }}>
                <TextField fullWidth label="Timezone" value="India Standard Time (Asia/Kolkata)" disabled helperText="Fixed for now" />
              </Grid>
            </Grid>
          </CustomTabPanel>

          {/* System Settings Tab */}
          <CustomTabPanel value={tabValue} index={1}>
            <Grid container spacing={3}>
              <Grid size={{ xs: 12 }}>
                <Typography variant="subtitle2" sx={{ color: "text.secondary", mb: 2 }}>Notification Preferences</Typography>
                <Grid container spacing={2}>
                  <Grid size={{ xs: 12, md: 4 }}>
                    <FormControlLabel
                      control={<Switch checked={formData.smsEnabled} disabled={smsSaving || !settingsData} onChange={(e) => void toggleSms(e.target.checked)} name="smsEnabled" color="primary" />}
                      label={formData.smsEnabled ? "SMS Notifications - on (saved)" : "SMS Notifications - off (saved)"}
                      sx={{ color: "text.primary" }}
                    />
                  </Grid>
                  <Grid size={{ xs: 12, md: 4 }}>
                    <FormControlLabel
                      control={<Switch checked={false} disabled name="emailEnabled" color="primary" />}
                      label="Email Notifications (coming soon)"
                      sx={{ color: "text.primary" }}
                    />
                  </Grid>
                  <Grid size={{ xs: 12, md: 4 }}>
                    <FormControlLabel
                      control={<Switch checked={formData.whatsappEnabled} onChange={handleChange} name="whatsappEnabled" color="primary" />}
                      label="WhatsApp Notifications"
                      sx={{ color: "text.primary" }}
                    />
                  </Grid>
                </Grid>
              </Grid>
            </Grid>
          </CustomTabPanel>

          {/* Billing Defaults Tab */}
          <CustomTabPanel value={tabValue} index={2}>
            <Grid container spacing={3}>
              <Grid size={{ xs: 12, md: 4 }}>
                <TextField fullWidth label="Currency" value="INR (₹)" disabled helperText="Fixed for now" />
              </Grid>
              <Grid size={{ xs: 12 }}>
                <Typography variant="subtitle2" sx={{ color: "text.secondary", mt: 2, mb: 2 }}>Payment Strategy</Typography>
                <Grid container spacing={2}>
                  <Grid size={{ xs: 12, md: 6 }}>
                    <Box
                      onClick={() => setFormData(prev => ({ ...prev, billingStrategy: "PRE_PAID" }))}
                      sx={{
                        p: 2, borderRadius: 2, border: "2px solid", cursor: "pointer",
                        borderColor: formData.billingStrategy === "PRE_PAID" ? SEMANTIC.success : "divider",
                        bgcolor: formData.billingStrategy === "PRE_PAID" ? "rgba(16, 185, 129, 0.05)" : "transparent"
                      }}
                    >
                      <Typography variant="subtitle1" fontWeight={600} color={formData.billingStrategy === "PRE_PAID" ? SEMANTIC.success : "text.primary"}>PRE-PAID (Strict Lock)</Typography>
                      <Typography variant="body2" color="text.secondary">Services are locked until the patient pays the bill. Payments can be collected anywhere.</Typography>
                    </Box>
                  </Grid>
                  <Grid size={{ xs: 12, md: 6 }}>
                    <Box
                      onClick={() => setFormData(prev => ({ ...prev, billingStrategy: "POST_PAID" }))}
                      sx={{
                        p: 2, borderRadius: 2, border: "2px solid", cursor: "pointer",
                        borderColor: formData.billingStrategy === "POST_PAID" ? SEMANTIC.success : "divider",
                        bgcolor: formData.billingStrategy === "POST_PAID" ? "rgba(16, 185, 129, 0.05)" : "transparent"
                      }}
                    >
                      <Typography variant="subtitle1" fontWeight={600} color={formData.billingStrategy === "POST_PAID" ? SEMANTIC.success : "text.primary"}>POST-PAID (Consolidated)</Typography>
                      <Typography variant="body2" color="text.secondary">Services are instantly unlocked. Bills accumulate for discharge payment.</Typography>
                    </Box>
                  </Grid>
                </Grid>
              </Grid>

              {/* Refund approval threshold. This existed as a per-hospital setting
                  from the moment refunds could need approval, but with no way to
                  set it every hospital was silently stuck on the default. */}
              <Grid size={{ xs: 12 }}>
                <Typography variant="h6" sx={{ color: "text.primary", fontWeight: 700, mb: 0.5, mt: 2 }}>
                  Refund Approval Threshold
                </Typography>
                <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>
                  A refund of this amount or more is held for an administrator to approve, and no
                  money goes back until they do. Smaller refunds are returned immediately by the
                  desk - except a refund of the IPD advance applied to a bill, and a void with a
                  medicine not returned, which always wait for approval. Set 0 to require approval
                  for every refund.
                </Typography>
                <TextField
                  type="number"
                  label="Needs approval at or above (INR)"
                  value={formData.refundApprovalThreshold}
                  onChange={(e) => setFormData((prev) => ({ ...prev, refundApprovalThreshold: e.target.value }))}
                  inputProps={{ min: 0, step: 100 }}
                  sx={{ maxWidth: 320 }}
                  helperText={
                    formData.refundApprovalThreshold === "0"
                      ? "Every refund will wait for an administrator."
                      : `Refunds under ₹${Number(formData.refundApprovalThreshold || 0).toLocaleString("en-IN")} complete straight away.`
                  }
                />
              </Grid>
            </Grid>
          </CustomTabPanel>

          {/* Clinical Workflow Tab */}
          <CustomTabPanel value={tabValue} index={3}>
            <Box sx={{ mb: 3 }}>
              <Typography variant="h6" sx={{ color: "text.primary", fontWeight: 700, mb: 0.5 }}>
                Who Records Patient Vitals?
              </Typography>
              <Typography variant="body2" sx={{ color: "text.secondary" }}>
                Select the role responsible for recording vitals before the patient sees the doctor.
                This controls where the "Record Vitals" action appears in your workflow.
              </Typography>
            </Box>

            <Grid container spacing={3}>
              {/* Receptionist Option */}
              <Grid size={{ xs: 12, md: 6 }}>
                <Box
                  id="vitals-collector-receptionist"
                  onClick={() => setFormData(prev => ({ ...prev, vitalsCollector: "RECEPTIONIST" }))}
                  sx={{
                    p: 3,
                    borderRadius: 3,
                    border: "2px solid",
                    borderColor: formData.vitalsCollector === "RECEPTIONIST" ? "primary.main" : "divider",
                    bgcolor: formData.vitalsCollector === "RECEPTIONIST" ? ((t: Theme) => alpha(t.palette.primary.main, 0.06)) : "background.default",
                    cursor: "pointer",
                    transition: "all 0.2s ease",
                    "&:hover": { borderColor: "primary.main", bgcolor: ((t: Theme) => alpha(t.palette.primary.main, 0.04)) },
                    display: "flex",
                    alignItems: "flex-start",
                    gap: 2,
                  }}
                >
                  <Box
                    sx={{
                      width: 48,
                      height: 48,
                      borderRadius: 2,
                      bgcolor: formData.vitalsCollector === "RECEPTIONIST" ? ((t: Theme) => alpha(t.palette.primary.main, 0.2)) : "rgba(100,116,139,0.1)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    <PersonRounded sx={{ color: formData.vitalsCollector === "RECEPTIONIST" ? "primary.main" : "text.secondary", fontSize: 28 }} />
                  </Box>
                  <Box sx={{ flex: 1 }}>
                    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 0.5 }}>
                      <Typography variant="subtitle1" sx={{ color: formData.vitalsCollector === "RECEPTIONIST" ? "primary.main" : "text.primary", fontWeight: 700 }}>
                        Receptionist
                      </Typography>
                      {formData.vitalsCollector === "RECEPTIONIST" && (
                        <Box sx={{ width: 10, height: 10, borderRadius: "50%", bgcolor: "primary.main" }} />
                      )}
                    </Box>
                    <Typography variant="body2" sx={{ color: "text.secondary", lineHeight: 1.5 }}>
                      Vitals are recorded at the front desk during check-in. The receptionist enters all
                      measurements before the patient is called to the doctor.
                    </Typography>
                    <Box sx={{ mt: 1.5, display: "flex", gap: 1, flexWrap: "wrap" }}>
                      {["Quick check-in flow", "Single-staff hospitals", "OPD clinics"].map(tag => (
                        <Box key={tag} sx={{ px: 1, py: 0.3, borderRadius: 1, bgcolor: ((t: Theme) => alpha(t.palette.primary.main, 0.1)), fontSize: "0.75rem", color: "primary.main", fontWeight: 600 }}>{tag}</Box>
                      ))}
                    </Box>
                  </Box>
                </Box>
              </Grid>

              {/* Nurse Option */}
              <Grid size={{ xs: 12, md: 6 }}>
                <Box
                  id="vitals-collector-nurse"
                  onClick={() => setFormData(prev => ({ ...prev, vitalsCollector: "NURSE" }))}
                  sx={{
                    p: 3,
                    borderRadius: 3,
                    border: "2px solid",
                    borderColor: formData.vitalsCollector === "NURSE" ? "#a78bfa" : "divider",
                    bgcolor: formData.vitalsCollector === "NURSE" ? "rgba(167,139,250,0.06)" : "background.default",
                    cursor: "pointer",
                    transition: "all 0.2s ease",
                    "&:hover": { borderColor: "#a78bfa", bgcolor: "rgba(167,139,250,0.04)" },
                    display: "flex",
                    alignItems: "flex-start",
                    gap: 2,
                  }}
                >
                  <Box
                    sx={{
                      width: 48,
                      height: 48,
                      borderRadius: 2,
                      bgcolor: formData.vitalsCollector === "NURSE" ? "rgba(167,139,250,0.2)" : "rgba(100,116,139,0.1)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    <LocalHospitalRounded sx={{ color: formData.vitalsCollector === "NURSE" ? "#a78bfa" : "text.secondary", fontSize: 28 }} />
                  </Box>
                  <Box sx={{ flex: 1 }}>
                    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 0.5 }}>
                      <Typography variant="subtitle1" sx={{ color: formData.vitalsCollector === "NURSE" ? "#a78bfa" : "text.primary", fontWeight: 700 }}>
                        Nurse
                      </Typography>
                      {formData.vitalsCollector === "NURSE" && (
                        <Box sx={{ width: 10, height: 10, borderRadius: "50%", bgcolor: "#a78bfa" }} />
                      )}
                    </Box>
                    <Typography variant="body2" sx={{ color: "text.secondary", lineHeight: 1.5 }}>
                      A dedicated nurse records vitals in the examination room before the doctor consults
                      the patient. Ideal for multi-staff hospitals.
                    </Typography>
                    <Box sx={{ mt: 1.5, display: "flex", gap: 1, flexWrap: "wrap" }}>
                      {["Clinical-grade accuracy", "Multi-staff hospitals", "Specialized care"].map(tag => (
                        <Box key={tag} sx={{ px: 1, py: 0.3, borderRadius: 1, bgcolor: "rgba(167,139,250,0.1)", fontSize: "0.75rem", color: "#a78bfa", fontWeight: 600 }}>{tag}</Box>
                      ))}
                    </Box>
                  </Box>
                </Box>
              </Grid>
            </Grid>

            {/* Info Banner */}
            <Box sx={{ mt: 3, p: 2.5, borderRadius: 2, bgcolor: "rgba(245,158,11,0.08)", border: "1px solid rgba(245,158,11,0.2)", display: "flex", gap: 1.5 }}>
              <MedicalServicesRounded sx={{ color: SEMANTIC.warning, flexShrink: 0, mt: 0.2 }} />
              <Box>
                <Typography variant="body2" sx={{ color: SEMANTIC.warningLight, fontWeight: 600, mb: 0.3 }}>Current Selection: {formData.vitalsCollector === "RECEPTIONIST" ? "Receptionist" : "Nurse"}</Typography>
                <Typography variant="body2" sx={{ color: "text.secondary" }}>
                  {formData.vitalsCollector === "RECEPTIONIST"
                    ? 'The "Record Vitals" button will appear in the Reception Queue for receptionists.'
                    : 'The "Record Vitals" button will appear in the Nurse Panel (/nurse/vitals). Receptionists will not see it in the queue.'}
                </Typography>
              </Box>
            </Box>

            {/* Verifying lab and radiology results: a second person signs off. */}
            <Box sx={{ mt: 3, p: 2.5, borderRadius: 2, border: "1px solid", borderColor: "divider" }}>
              <FormControlLabel
                control={<Switch checked={formData.labVerificationEnabled} onChange={handleChange} name="labVerificationEnabled" color="primary" />}
                label={<Typography variant="subtitle1" sx={{ fontWeight: 700 }}>Lab and radiology results need verifying</Typography>}
              />
              <Typography variant="body2" sx={{ color: "text.secondary", mt: 0.5 }}>
                {formData.labVerificationEnabled
                  ? "On: after results are entered, a second person verifies them. Whoever entered a result cannot verify it. Doctors see results marked Verified or Unverified."
                  : "Off: a result is final once it is entered. There is no Verify step and no Verified / Unverified marking. Turn on if your lab needs a pathologist or radiologist to sign off (for example, for NABL)."}
              </Typography>
            </Box>
          </CustomTabPanel>

          {/* Messaging - gateway credentials and the DLT-approved message text. */}
          <CustomTabPanel value={tabValue} index={4}>
            <MessagingSettings />
          </CustomTabPanel>
        </Box>
        </Box>

        {/* Hidden on Messaging: that tab saves each gateway and template on its
            own, so a single global Save here would look like it applied to the
            auth key someone had just typed and would quietly discard it. */}
        {tabValue !== 4 && (
        <Box sx={{ p: 3, borderTop: "1px solid", borderColor: "divider", display: "flex", justifyContent: "flex-end" }}>
          <Button
            type="submit"
            variant="contained"
            disabled={saving}
            startIcon={saving ? <HeartbeatLoader size={22} /> : <SaveRounded />}
            sx={{
              bgcolor: SEMANTIC.success,
              "&:hover": { bgcolor: SEMANTIC.successDark },
              px: 4,
            }}
          >
            {saving ? "Saving..." : "Save Settings"}
          </Button>
        </Box>
        )}
      </Paper>
    </Box>
  );
}
