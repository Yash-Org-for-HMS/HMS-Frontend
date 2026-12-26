import { useState, useEffect } from "react";
import CredentialDialog from "@/components/CredentialDialog";
import { BRAND } from "@/styles/accents";
import { getApiErrorMessage, apiErrorText } from "@/utils/apiError";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Box,
  Container,
  Typography,
  Button,
  Paper,
  TextField,
  MenuItem,
  Alert,
  Chip,
  Tooltip,
  Autocomplete,
  IconButton,
  Divider,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import { SaveRounded, AddRounded, DeleteOutlineRounded, EditRounded, ApartmentRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import ErrorState from "@/components/ErrorState";
import HeartbeatLoader from "@/components/HeartbeatLoader";
import FormSkeleton from "@/components/skeletons/FormSkeleton";
import { useToast } from "@/providers/ToastContext";
import { useConfirm } from "@/providers/ConfirmContext";
import FormHeader from "@/components/layout/FormHeader";
import BranchDialog from "@/components/hospitals/BranchDialog";
import { validate, hasErrors, required, isEmail, isPhone, type Errors } from "@/utils/validation";

type PlanOption = { planId: string; planName: string; maxBranches: number };

export default function HospitalForm() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { id } = useParams();
  const isEdit = Boolean(id);
  const [searchParams] = useSearchParams();
  const trialId = searchParams.get("trialId");
  const isConvert = Boolean(trialId);

  const [loading, setLoading] = useState(false);
  const [convertResult, setConvertResult] = useState<{ email: string; temporaryPassword: string } | null>(null);
  const toast = useToast();
  const confirm = useConfirm();
  const [branches, setBranches] = useState<any[]>([]);
  const [reload, setReload] = useState(0);

  const { data: plans = [] } = useQuery<any[]>({
    queryKey: ["plans", "hospital-form-options"],
    queryFn: async () => (await axiosInstance.get("/plans", { params: { limit: 100 } })).data.data,
  });
  const { data: convertedTrials = [] } = useQuery<any[]>({
    queryKey: ["trials", "available"],
    queryFn: async () =>
      ((await axiosInstance.get("/trials", { params: { limit: 1000 } })).data.data as any[]).filter(
        (t: any) => t.trialStatus !== "converted"
      ),
  });

  const { data: hospitalData, isLoading: initialLoading, isError, error, refetch } = useQuery({
    queryKey: ["hospital", id, reload],
    queryFn: async () => (await axiosInstance.get(`/hospitals/${id}`)).data.data,
    enabled: isEdit,
  });

  // When converting a trial, load it so we can prefill from its lead + plan.
  const { data: trialData } = useQuery({
    queryKey: ["trial", trialId],
    queryFn: async () => (await axiosInstance.get(`/trials/${trialId}`)).data.data,
    enabled: isConvert,
  });

  // Branch dialog target: null = closed, { editing } = open (editing null => add).
  const [branchDialog, setBranchDialog] = useState<{ editing: any | null } | null>(null);

  const [formData, setFormData] = useState({
    hospitalName: "",
    hospitalCode: "",
    officialEmail: "",
    officialPhone: "",
    legalBusinessName: "",
    status: "active",
    planId: "",
    billingCycle: "MONTHLY",
  });
  const [errors, setErrors] = useState<Errors<typeof formData>>({});
  // A new hospital's branches, named here and created with it (the first is the main one).
  const [newBranches, setNewBranches] = useState<string[]>(["Main Branch"]);

  // Prefill from the trial being converted (lead contact + the trial's plan).
  useEffect(() => {
    if (!trialData) return;
    setFormData(prev => ({
      ...prev,
      hospitalName: trialData.lead?.hospitalName || prev.hospitalName,
      officialEmail: trialData.lead?.email || prev.officialEmail,
      officialPhone: trialData.lead?.phone || prev.officialPhone,
      planId: trialData.subscriptionPlanId || prev.planId,
    }));
  }, [trialData]);

  // Seed the form + branches with the existing hospital when editing.
  useEffect(() => {
    if (!hospitalData) return;
    const d = hospitalData;
    setFormData({
      hospitalName: d.hospitalName || "",
      hospitalCode: d.hospitalCode || "",
      officialEmail: d.officialEmail || "",
      officialPhone: d.officialPhone || "",
      legalBusinessName: d.legalBusinessName || "",
      status: d.status || "active",
      planId: d.subscriptionPlanId || "",
      billingCycle: d.billingCycle || "MONTHLY",
    });
    setBranches(d.branches || []);
  }, [hospitalData]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData({ ...formData, [name]: value });
    setErrors((prev) => (prev[name as keyof typeof formData] ? { ...prev, [name]: undefined } : prev));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isConvert && !formData.planId) {
      toast.error("Please choose a subscription plan for this hospital");
      return;
    }

    const found = validate(formData, {
      hospitalName: [required("Hospital name")],
      officialEmail: [isEmail],
      officialPhone: [isPhone],
    });
    if (hasErrors(found)) {
      setErrors(found);
      toast.error("Please fix the highlighted fields.");
      return;
    }

    setLoading(true);
    try {
      if (isConvert && trialId) {
        // Single provisioning path: convert the trial → hospital + admin login.
        const res = await axiosInstance.post(`/trials/${trialId}/convert`, {
          hospitalName: formData.hospitalName,
          contactPersonName: trialData?.lead?.contactPersonName || formData.hospitalName || "Admin",
          email: formData.officialEmail,
          phone: formData.officialPhone,
          planId: formData.planId,
        });
        const admin = res.data?.data?.admin;
        if (admin?.temporaryPassword) {
          setConvertResult({ email: admin.email, temporaryPassword: admin.temporaryPassword });
        } else {
          toast.success("Hospital created");
          navigate("/hospitals");
        }
        return;
      }
      if (isEdit) {
        await axiosInstance.put(`/hospitals/${id}`, formData);
      } else {
        const names = newBranches.map((n) => n.trim());
        if (names.some((n) => !n)) { toast.error("Give every branch a name, or remove the empty one."); return; }
        if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) { toast.error("Two branches have the same name."); return; }
        const res = await axiosInstance.post("/hospitals", {
          ...formData,
          subscriptionPlanId: formData.planId || undefined,
          branches: names.map((branchName) => ({ branchName })),
        });
        // Creating a hospital also mints its admin login, and the API returns
        // that one-time password for the super admin to hand over. This is the
        // only chance anyone gets to see it - it is hashed on save and is not
        // recoverable. The response used to be discarded, so every hospital
        // created here got an admin account whose password nobody ever knew.
        const admin = res.data?.data?.adminCredentials;
        if (admin?.temporaryPassword) {
          setConvertResult({ email: admin.email, temporaryPassword: admin.temporaryPassword });
          return;
        }
      }
      navigate("/hospitals");
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, t("common.error")));
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteBranch = async (branchId: string) => {
    const ok = await confirm({
      title: "Delete branch",
      message: "An empty branch is deleted. A branch that already has staff, patients or bills is closed instead: no one can work in it any more, and its records stay in reports.",
      confirmText: "Delete",
      destructive: true,
    });
    if (!ok) return;
    try {
      const res = await axiosInstance.delete(`/hospitals/${id}/branches/${branchId}`);
      toast.success(res.data?.data?.outcome === "closed"
        ? "Branch closed. It had records, so it was kept for reports instead of being deleted."
        : "Branch deleted");
      setReload(r => r + 1);
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Failed to delete branch"));
    }
  };

  if (initialLoading) {
    return (
      <FormSkeleton />
    );
  }

  if (isError) {
    return (
      <Container maxWidth="md" sx={{ py: 4 }}>
        <ErrorState title="Couldn't load hospital" message={apiErrorText(error)} onRetry={() => refetch()} />
      </Container>
    );
  }

  // Branch usage vs the governing plan's maxBranches (opt-in: no plan / <=0 → unlimited).
  // Governing plan = the branches' plan, else the plan selected for this hospital.
  const governingPlanId = branches[0]?.subscriptionPlanId || formData.planId || null;
  const governingPlan = plans.find((p: any) => p.planId === governingPlanId);
  const branchLimit = governingPlan && governingPlan.maxBranches > 0 ? governingPlan.maxBranches : null;
  const atBranchLimit = branchLimit != null && branches.length >= branchLimit;
  const createPlan = (plans as PlanOption[]).find((p) => p.planId === formData.planId);
  const createLimit = createPlan && createPlan.maxBranches > 0 ? createPlan.maxBranches : null;
  const createAtLimit = createLimit != null && newBranches.length >= createLimit;
  const createOverLimit = createLimit != null && newBranches.length > createLimit;

  return (
    <Container maxWidth="md" sx={{ py: 4 }}>
      <FormHeader
        title={isConvert ? "Convert Trial → New Hospital" : isEdit ? t("hospitals.editHospital", "Edit Hospital") : t("hospitals.addHospital", "Add Hospital")}
        onBack={() => navigate("/hospitals")}
      />
<Paper
        elevation={2}
        sx={{
          p: { xs: 3, md: 5 },
          bgcolor: "background.paper",
          backdropFilter: "blur(10px)",
          border: "1px solid", borderColor: "divider",
          borderRadius: 4,
          animation: "fadeInUp 0.6s ease-out both",
        }}
      >
        <form onSubmit={handleSubmit}>
          <Grid container spacing={3}>
            {isConvert && (
              <Grid size={{ xs: 12 }}>
                <Alert severity="info">
                  Converting the trial for <b>{trialData?.lead?.hospitalName || "this prospect"}</b> - this provisions a live hospital on the selected plan and creates the admin login.
                </Alert>
              </Grid>
            )}
            <Grid size={{ xs: 12 }}><Typography variant="subtitle1" sx={{ fontWeight: 700 }}>Organisation</Typography></Grid>
            <Grid size={{ xs: 12 }}>
              <Autocomplete
                freeSolo
                forcePopupIcon={true}
                options={convertedTrials.map((t) => t.lead?.hospitalName).filter(Boolean)}
                value={formData.hospitalName}
                onInputChange={(e, newValue) => {
                  setFormData((prev) => ({ ...prev, hospitalName: newValue || "" }));
                }}
                onChange={(e, newValue) => {
                  if (newValue) {
                    const trial = convertedTrials.find(t => t.lead?.hospitalName === newValue);
                    if (trial && trial.lead) {
                      setFormData(prev => ({
                        ...prev,
                        hospitalName: trial.lead.hospitalName,
                        officialEmail: prev.officialEmail || trial.lead.email || "",
                        officialPhone: prev.officialPhone || trial.lead.phone || ""
                      }));
                    }
                  }
                }}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label={t("hospitals.name", "Hospital Name")}
                    required
                    
                  />
                )}
                PaperComponent={({ children }) => (
                  <Paper sx={{ bgcolor: "background.paper", color: "text.primary", border: "1px solid", borderColor: "divider" }}>
                    {children}
                  </Paper>
                )}
              />
            </Grid>
            <Grid size={{ xs: 12, md: 6 }}>
              <TextField
                fullWidth
                label={t("hospitals.code", "Hospital Code")}
                name="hospitalCode"
                value={formData.hospitalCode}
                onChange={handleChange}
                disabled={!isEdit}
                placeholder={isEdit ? "" : "Auto-generated"}
                inputProps={{ maxLength: 10, style: { textTransform: "uppercase" } }}
                helperText={isEdit ? "Unique identifier (e.g. CITY01)" : "Short code staff login IDs start with. Blank = the name's initials (Sahyog Test Hospital = STH)"}
                
                FormHelperTextProps={{ sx: { color: "text.secondary" } }}
              />
            </Grid>
            <Grid size={{ xs: 12, md: 6 }}>
              <TextField
                fullWidth
                label={t("hospitals.legalName", "Legal Business Name")}
                name="legalBusinessName"
                value={formData.legalBusinessName}
                onChange={handleChange}
                
              />
            </Grid>
            <Grid size={{ xs: 12 }}><Typography variant="subtitle1" sx={{ fontWeight: 700 }}>Contact</Typography></Grid>
            <Grid size={{ xs: 12, md: 6 }}>
              <TextField
                fullWidth
                type="email"
                label={t("hospitals.email", "Official Email")}
                name="officialEmail"
                value={formData.officialEmail}
                onChange={handleChange}
                error={!!errors.officialEmail}
                helperText={errors.officialEmail}
              />
            </Grid>
            <Grid size={{ xs: 12, md: 6 }}>
              <TextField
                fullWidth
                label={t("hospitals.phone", "Official Phone")}
                name="officialPhone"
                value={formData.officialPhone}
                onChange={handleChange}
                error={!!errors.officialPhone}
                helperText={errors.officialPhone}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6 }}>
              <TextField
                select
                fullWidth
                label="Billing cycle"
                name="billingCycle"
                value={formData.billingCycle}
                onChange={handleChange}
                helperText="How often this tenant is invoiced for its plan."
              >
                <MenuItem value="MONTHLY">Monthly</MenuItem>
                <MenuItem value="ANNUAL">Annual</MenuItem>
              </TextField>
            </Grid>
            {isConvert && (
              <Grid size={{ xs: 12 }}>
                <TextField
                  select
                  fullWidth
                  required
                  label="Subscription plan"
                  name="planId"
                  value={formData.planId}
                  onChange={handleChange}
                  helperText="The hospital's first branch starts on this plan."
                >
                  {plans.length === 0 ? (
                    <MenuItem value="" disabled>No plans available - create one under Plans first</MenuItem>
                  ) : (
                    plans.map((p: any) => (
                      <MenuItem key={p.planId} value={p.planId}>{p.planName}</MenuItem>
                    ))
                  )}
                </TextField>
              </Grid>
            )}
            {!isEdit && !isConvert && (
              <>
                <Grid size={{ xs: 12 }}><Divider sx={{ my: 0.5 }} /></Grid>
                <Grid size={{ xs: 12 }}>
                  <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>Plan and branches</Typography>
                  <Typography variant="body2" sx={{ color: "text.secondary" }}>
                    Every branch starts on this plan. The first branch is the main one - the hospital admin's login starts there.
                  </Typography>
                </Grid>
                <Grid size={{ xs: 12, md: 6 }}>
                  <TextField select fullWidth label="Subscription plan" name="planId" value={formData.planId} onChange={handleChange}
                    helperText={createLimit != null ? `Up to ${createLimit} branch${createLimit === 1 ? "" : "es"} on this plan` : "No branch limit"}>
                    <MenuItem value="">No plan yet</MenuItem>
                    {(plans as PlanOption[]).map((p) => <MenuItem key={p.planId} value={p.planId}>{p.planName}</MenuItem>)}
                  </TextField>
                </Grid>
                <Grid size={{ xs: 12 }}>
                  <Box sx={{ display: "grid", gap: 1.25 }}>
                    {newBranches.map((name, i) => (
                      <Box key={i} sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                        <ApartmentRounded fontSize="small" sx={{ color: i === 0 ? BRAND.action : "text.secondary" }} />
                        <TextField
                          size="small" fullWidth label={i === 0 ? "Main branch" : `Branch ${i + 1}`} value={name}
                          placeholder={i === 0 ? "e.g. Kothrud" : "e.g. Wakad"}
                          onChange={(e) => setNewBranches((b) => b.map((x, j) => (j === i ? e.target.value : x)))}
                          inputProps={{ maxLength: 100 }}
                        />
                        <Typography variant="caption" sx={{ color: "text.secondary", fontFamily: "monospace", width: 40 }}>BR{String(i + 1).padStart(2, "0")}</Typography>
                        <Tooltip title={i === 0 ? "A hospital needs at least one branch" : "Remove"}>
                          <span>
                            <IconButton size="small" aria-label={`Remove branch ${i + 1}`} disabled={i === 0}
                              onClick={() => setNewBranches((b) => b.filter((_, j) => j !== i))}>
                              <DeleteOutlineRounded fontSize="small" />
                            </IconButton>
                          </span>
                        </Tooltip>
                      </Box>
                    ))}
                    <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                      <Tooltip title={createAtLimit ? `The ${createPlan?.planName} plan allows ${createLimit} branch${createLimit === 1 ? "" : "es"}` : ""}>
                        <span>
                          <Button size="small" startIcon={<AddRounded />} disabled={createAtLimit}
                            onClick={() => setNewBranches((b) => [...b, ""])} sx={{ textTransform: "none", fontWeight: 600 }}>
                            Add another branch
                          </Button>
                        </span>
                      </Tooltip>
                      {createLimit != null && (
                        <Typography variant="caption" sx={{ color: createOverLimit ? "error.main" : "text.secondary" }}>
                          {newBranches.length} / {createLimit}{createOverLimit ? " - remove a branch or pick a bigger plan" : ""}
                        </Typography>
                      )}
                    </Box>
                  </Box>
                </Grid>
                <Grid size={{ xs: 12 }}><Divider sx={{ my: 0.5 }} /></Grid>
              </>
            )}
            {!isConvert && (
            <Grid size={{ xs: 12, sm: 6 }}>
              <TextField
                select
                fullWidth
                label={t("hospitals.status", "Status")}
                name="status"
                value={formData.status}
                onChange={handleChange}
                required

                SelectProps={{
                  MenuProps: {
                    PaperProps: {
                      sx: {
                        bgcolor: "background.paper",
                        color: "text.primary",
                        border: "1px solid", borderColor: "divider",
                        "& .MuiMenuItem-root": { py: 1.8, px: 2 }
                      }
                    }
                  }
                }}
              >
                <MenuItem value="active">Active</MenuItem>
                <MenuItem value="suspended">Suspended</MenuItem>
                <MenuItem value="inactive">Inactive</MenuItem>
              </TextField>
            </Grid>
            )}

            <Grid size={{ xs: 12 }}>
              <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 2, mt: 3 }}>
                <Button 
                  variant="outlined" 
                  onClick={() => navigate("/hospitals")} 
                  disabled={loading} 
                  sx={{ 
                    borderColor: "divider", 
                    color: "text.primary",
                    "&:hover": { borderColor: "divider" }
                  }}
                >
                  {t("common.cancel", "Cancel")}
                </Button>
                <Button 
                  type="submit" 
                  variant="contained" 
                  disabled={loading || (!isEdit && !isConvert && createOverLimit)} 
                  startIcon={loading ? <HeartbeatLoader size={22} /> : <SaveRounded />}
                  sx={{ 
                  }}
                >
                  {loading ? t("common.saving", "Saving...") : isConvert ? "Convert & create hospital" : t("common.save", "Save Hospital")}
                </Button>
              </Box>
            </Grid>
          </Grid>
        </form>
      </Paper>

      {isEdit && (
        <Paper
          elevation={2}
          sx={{
            mt: 4,
            p: { xs: 3, md: 5 },
            bgcolor: "background.paper",
            backdropFilter: "blur(10px)",
            border: "1px solid", borderColor: "divider",
            borderRadius: 4,
            animation: "fadeInUp 0.8s ease-out both",
          }}
        >
          <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 3 }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
              <Typography variant="h6" fontWeight="700" sx={{ color: "text.primary" }}>
                Branches
              </Typography>
              {branchLimit != null ? (
                <Tooltip title={governingPlan?.planName ? `${governingPlan.planName} plan limit` : "Plan limit"}>
                  <Chip
                    size="small"
                    label={`${branches.length} / ${branchLimit} branches`}
                    color={atBranchLimit ? "error" : branches.length >= branchLimit * 0.8 ? "warning" : "success"}
                    variant={atBranchLimit ? "filled" : "outlined"}
                    sx={{ fontWeight: 600 }}
                  />
                </Tooltip>
              ) : (
                <Chip size="small" label={`${branches.length} branch${branches.length === 1 ? "" : "es"}`} sx={{ fontWeight: 600 }} />
              )}
            </Box>
            <Tooltip title={atBranchLimit ? `Branch limit reached for the ${governingPlan?.planName ?? "current"} plan - upgrade to add more.` : ""}>
              <span>
                <Button
                  variant="contained"
                  size="small"
                  disabled={atBranchLimit}
                  startIcon={<AddRounded />}
                  onClick={() => setBranchDialog({ editing: null })}
                  sx={{ textTransform: "none", fontWeight: 600 }}
                >
                  Add branch
                </Button>
              </span>
            </Tooltip>
          </Box>
          {branches.length === 0 ? (
            <Typography variant="body2" sx={{ color: "text.secondary" }}>No branches found.</Typography>
          ) : (
            <Box sx={{ border: "1px solid", borderColor: "divider", borderRadius: 2, overflow: "hidden" }}>
              {branches.map((branch, i) => {
                const open = (branch.status || "active") === "active";
                return (
                  <Box key={branch.branchId} sx={{ display: "flex", alignItems: "center", gap: 1.5, px: 2, py: 1.25, borderTop: i ? "1px solid" : "none", borderColor: "divider", opacity: open ? 1 : 0.65 }}>
                    <ApartmentRounded fontSize="small" sx={{ color: i === 0 ? BRAND.action : "text.secondary" }} />
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>
                        {branch.branchName}
                        {i === 0 && <Box component="span" sx={{ ml: 1, fontWeight: 500, color: "text.secondary", fontSize: "0.75rem" }}>main</Box>}
                      </Typography>
                      <Typography variant="caption" sx={{ color: "text.secondary", fontFamily: "monospace" }}>{branch.branchCode}</Typography>
                    </Box>
                    <Chip size="small" label={branch.subscriptionPlan?.planName || "No plan"} variant="outlined" sx={{ fontWeight: 600 }} />
                    <Chip size="small" label={open ? "Open" : branch.status === "suspended" ? "Suspended" : "Closed"} color={open ? "success" : "default"} variant={open ? "filled" : "outlined"} sx={{ fontWeight: 600, minWidth: 64 }} />
                    <Tooltip title="Edit branch">
                      <IconButton size="small" aria-label={`Edit ${branch.branchName}`} onClick={() => setBranchDialog({ editing: branch })}><EditRounded fontSize="small" /></IconButton>
                    </Tooltip>
                    <Tooltip title="Delete or close branch">
                      <IconButton size="small" aria-label={`Delete ${branch.branchName}`} onClick={() => handleDeleteBranch(branch.branchId)} sx={{ "&:hover": { color: "error.main" } }}><DeleteOutlineRounded fontSize="small" /></IconButton>
                    </Tooltip>
                  </Box>
                );
              })}
            </Box>
          )}
        </Paper>
      )}

      <BranchDialog
        open={!!branchDialog}
        onClose={() => setBranchDialog(null)}
        hospitalId={id!}
        plans={plans}
        editingBranch={branchDialog?.editing ?? null}
        onSaved={() => setReload(r => r + 1)}
      />

      {/* One-time admin credentials, after a trial conversion or a direct create.
          Was a plain Alert with the password as selectable text and no copy
          button - a one-time secret you had to highlight by hand and risk
          mistyping. The shared dialog copies each field, or both together. */}
      <CredentialDialog
        open={!!convertResult}
        onClose={() => { setConvertResult(null); navigate("/hospitals"); }}
        title="Hospital created"
        email={convertResult?.email || ""}
        password={convertResult?.temporaryPassword || ""}
        note="Share these one-time credentials with the hospital admin - they will set a new password on first login."
      />
    </Container>
  );
}

