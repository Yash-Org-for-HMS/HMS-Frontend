import { useEnabledModules } from "@/hooks/useEnabledModules";
import { useState, useEffect, useRef } from "react";
import { FORM_PAGE_WIDTH } from "@/components/layout/pageWidth";
import { getApiErrorMessage, apiErrorText } from "@/utils/apiError";
import { useQuery } from "@tanstack/react-query";
import { useUnsavedGuard } from "@/hooks/useUnsavedGuard";
import GeoAddressPicker from "@/components/GeoAddressPicker";
import {
  Box,
  Typography,
  Paper,
  TextField,
  Button,
  Grid,
  MenuItem,
  Divider,
  InputAdornment,
  Chip,
  Autocomplete,
  ToggleButtonGroup,
  ToggleButton,
  Checkbox,
  FormControlLabel,
} from "@mui/material";
import {
  SaveRounded,
  PersonRounded,
  LocalHospitalRounded,
  HomeRounded,
  ContactPhoneRounded,
  LockOpenRounded,
  ArrowBackRounded,
} from "@mui/icons-material";
import { useNavigate, useParams } from "react-router-dom";
import { axiosInstance } from "@/api/axios";
import HeartbeatLoader from "@/components/HeartbeatLoader";
import FormSkeleton from "@/components/skeletons/FormSkeleton";
import ErrorState from "@/components/ErrorState";
import { useToast } from "@/providers/ToastContext";
import PageHeader from "@/components/layout/PageHeader";
import { validate, hasErrors, required, isEmail, isPhone, type Errors } from "@/utils/validation";
import { SEMANTIC } from "@/styles/accents";
import PossibleMatches from "./PossibleMatches";
import AbhaPanel, { type AbhaChoice } from "./abha/AbhaPanel";
import { abhaApi } from "./abha/abhaApi";

interface Gender {
  genderId: number;
  genderLabel: string;
  genderCode: string;
}
interface BloodGroup {
  bloodGroupId: number;
  groupLabel: string;
  groupCode: string;
}
interface InternalDoctor {
  doctorId: string;
  name: string;
}

const SECTIONS = [
  { id: "personal", label: "Personal Info", icon: <PersonRounded fontSize="small" /> },
  { id: "medical", label: "Medical", icon: <LocalHospitalRounded fontSize="small" /> },
  { id: "address", label: "Address", icon: <HomeRounded fontSize="small" /> },
  { id: "emergency", label: "Emergency Contact", icon: <ContactPhoneRounded fontSize="small" /> },
];

export interface PatientFormProps {
  isModal?: boolean;
  onSuccess?: (patientId: string, mrn: string) => void;
  onCancel?: () => void;
}

export default function PatientForm({ isModal = false, onSuccess, onCancel }: PatientFormProps = {}) {
  const navigate = useNavigate();
  const { id } = useParams();
  const isEditing = Boolean(id);
  // The welcome SMS (with the patient's UHID) goes out on registering unless
  // the desk unticks it - nobody has to remember to send it afterwards.
  const [sendWelcome, setSendWelcome] = useState(true);
  const { smsEnabled } = useEnabledModules();

  const [loading, setLoading] = useState(false);
  const [dirty, setDirty] = useState(false);
  useUnsavedGuard(dirty);
  const toast = useToast();

  const { data: dd, isLoading: ddLoading, isError: ddIsError, error: ddError, refetch: refetchDd } = useQuery({
    queryKey: ["patient-dropdowns"],
    queryFn: async () => (await axiosInstance.get("/reception/patients/dropdowns")).data.data,
    // Genders, blood groups and the doctors to refer to: registering patients
    // one after another need not ask each time.
    staleTime: 10 * 60_000,
  });
  const genders: Gender[] = dd?.genders ?? [];
  const bloodGroups: BloodGroup[] = dd?.bloodGroups ?? [];
  const internalDoctors: InternalDoctor[] = dd?.internalDoctors ?? [];

  // Salts the hospital actually stocks. Choosing one is what makes an allergy
  // checkable at prescribing time; free text stays allowed but unmatched.
  const { data: allergenOptions = [] } = useQuery<string[]>({
    queryKey: ["allergen-vocabulary"],
    queryFn: async () => (await axiosInstance.get("/reception/patients/allergen-vocabulary")).data.data,
    staleTime: 5 * 60 * 1000,
  });

  const [formData, setFormData] = useState({
    firstName: "",
    lastName: "",
    dateOfBirth: "",
    genderId: "",
    bloodGroupId: "",
    phone: "",
    email: "",
    addressLine1: "",
    addressLine2: "",
    city: "",
    district: "",
    state: "",
    postalCode: "",
    allergies: "",
    emergencyContactName: "",
    emergencyContactPhone: "",
    emergencyContactRelation: "",
    referredByType: "",
    referredByInternalDoctorId: "",
    referredByExternalName: "",
    referredByExternalSpecialty: "",
    referredByExternalClinic: "",
  });
  const [errors, setErrors] = useState<Errors<typeof formData>>({});
  // ABHA chosen on the new-patient form: saved on the patient right after registering.
  const [abha, setAbha] = useState<AbhaChoice>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // The allergy field is stored as one comma-separated string (the backend
  // splits it into rows), so the picker reads and writes that same shape.
  const allergyList = formData.allergies
    .split(",")
    .map((a) => a.trim())
    .filter(Boolean);

  const { data: patientData, isLoading: patientLoading, isError: patientIsError, error: patientError, refetch: refetchPatient } = useQuery({
    queryKey: ["patient-edit", id],
    queryFn: async () => (await axiosInstance.get(`/reception/patients/${id}`)).data.data,
    enabled: isEditing && !!id,
  });

  // Seed the form with the existing patient when editing.
  useEffect(() => {
    if (!patientData) return;
    const p = patientData;
    setFormData({
      firstName: p.firstName || "",
      lastName: p.lastName || "",
      dateOfBirth: p.dateOfBirth ? new Date(p.dateOfBirth).toISOString().split("T")[0] : "",
      genderId: String(p.genderId || ""),
      bloodGroupId: String(p.bloodGroupId || ""),
      phone: p.phone || "",
      email: p.email || "",
      addressLine1: p.addressLine1 || "",
      addressLine2: p.addressLine2 || "",
      city: p.city || "",
      district: p.district || "",
      state: p.state || "",
      postalCode: p.postalCode || "",
      allergies: p.allergies || "",
      emergencyContactName: p.emergencyContactName || "",
      emergencyContactPhone: p.emergencyContactPhone || "",
      emergencyContactRelation: p.emergencyContactRelation || "",
      referredByType: p.referredByType || "",
      referredByInternalDoctorId: p.referredByInternalDoctorId || "",
      referredByExternalName: p.referredByExternalName || "",
      referredByExternalSpecialty: p.referredByExternalSpecialty || "",
      referredByExternalClinic: p.referredByExternalClinic || "",
    });
  }, [patientData]);

  // An ABHA from ABDM fills the form with ABDM's details (the patient's own record there).
  const chooseAbha = (c: AbhaChoice) => {
    setAbha(c);
    setDirty(true);
    if (c?.kind !== "flow") return;
    const a = c.done.abha;
    const gender = a.gender ? genders.find((g) => g.genderCode === a.gender) : undefined;
    const digits = (a.mobile ?? "").replace(/^\+?91(?=\d{10}$)/, "");
    const mobile = /^\d{10}$/.test(digits) ? digits : null;
    setFormData((prev) => ({
      ...prev,
      firstName: a.firstName ?? prev.firstName,
      lastName: a.lastName ?? prev.lastName,
      dateOfBirth: a.dateOfBirth ?? prev.dateOfBirth,
      genderId: gender ? String(gender.genderId) : prev.genderId,
      phone: mobile ?? prev.phone,
      addressLine1: a.address ?? prev.addressLine1,
      district: a.district ?? prev.district,
      city: prev.city || a.district || "",
      state: a.state ?? prev.state,
      postalCode: a.pincode ?? prev.postalCode,
    }));
    setErrors({});
  };

  // After registering: the ABHA goes on the new patient. A failure here never undoes the registration.
  const saveAbha = async (patientId: string) => {
    if (!abha) return;
    try {
      if (abha.kind === "flow") await abhaApi.link(abha.done.flowId, patientId);
      else await abhaApi.saveTyped(patientId, abha.typed);
      toast.info(abha.kind === "flow" ? "ABHA saved and verified." : "ABHA saved as Not verified.");
    } catch (e) {
      toast.warning(getApiErrorMessage(e, "The patient is registered, but the ABHA was not saved - add it from the patient's profile."));
    }
  };

  // ABDM CRT_ABHA_116: the patient was here before. A verified ABHA goes on that
  // record instead of a new one (refused if it holds a different ABHA). A typed
  // ABHA is not carried over - it can be added on the profile.
  const linkAbhaToExisting = async (patientId: string) => {
    if (abha?.kind !== "flow") return;
    try {
      await abhaApi.link(abha.done.flowId, patientId);
      toast.info("ABHA saved and verified on this patient.");
    } catch (e) {
      toast.warning(getApiErrorMessage(e, "The ABHA was not saved on this patient - add it from the patient's profile."));
    }
  };

  const initialLoad = ddLoading || (isEditing && patientLoading);
  const isError = ddIsError || patientIsError;
  const error = ddError || patientError;
  const refetch = () => { refetchDd(); if (isEditing) refetchPatient(); };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setDirty(true);
    setFormData((prev) => ({ ...prev, [name]: value }));
    // Clear a field's error as soon as the user edits it.
    setErrors((prev) => (prev[name as keyof typeof formData] ? { ...prev, [name]: undefined } : prev));
  };

  // Client-side validation mirrors the backend patients validator: required
  // demographics + phone/email format, so a bad request never leaves the browser.
  const validateForm = () =>
    validate(formData, {
      firstName: [required("First name")],
      dateOfBirth: [required("Date of birth")],
      genderId: [required("Gender")],
      phone: [required("Phone number"), isPhone],
      city: [required("City")],
      email: [isEmail],
      emergencyContactPhone: [isPhone],
    });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const found = validateForm();
    if (hasErrors(found)) {
      setErrors(found);
      toast.error("Please fix the highlighted fields.");
      // Bring the first bad field into view (clear of the sticky top bar) and put the cursor in it.
      requestAnimationFrame(() => {
        const field = formRef.current?.querySelector(".Mui-error")?.closest(".MuiFormControl-root") as HTMLElement | null;
        if (!field) return;
        field.scrollIntoView({ behavior: "smooth", block: "start" });
        (field.querySelector("input:not([type=hidden]), [role=combobox], textarea") as HTMLElement | null)?.focus({ preventScroll: true });
      });
      return;
    }

    setLoading(true);
    try {
      if (isEditing && id) {
        await axiosInstance.put(`/reception/patients/${id}`, formData);
        setDirty(false);
        toast.success("Patient updated successfully.");
        if (isModal && onSuccess) {
          setTimeout(() => onSuccess(id, ""), 1000);
        } else {
          setTimeout(() => navigate(`/reception/patients/${id}`), 1200);
        }
      } else {
        const res = await axiosInstance.post("/reception/patients", formData);
        if (res.data?.queued) {
          // No network: kept on this computer, registered when it is back (the
          // top bar says so). There is no patient to open or book yet.
          setDirty(false);
          setLoading(false);
          if (abha) toast.warning("No network: the ABHA was not saved. Add it from the patient's profile once registered.");
          if (!isModal) setTimeout(() => navigate("/reception/patients"), 800);
          return;
        }
        const patientId = res.data.data.patientId;
        const mrn = res.data.data.uhidNumber;
        setDirty(false);
        toast.success(`Patient registered! UHID: ${mrn}`);
        await saveAbha(patientId);
        // The patient is registered either way; the SMS reports its own outcome.
        if (sendWelcome && smsEnabled && formData.phone) {
          axiosInstance.post(`/reception/notifications/patients/${patientId}/registration`)
            .then((r) => toast.info(r.data?.message || "Welcome SMS sent"))
            .catch((e) => toast.warning(getApiErrorMessage(e, "The welcome SMS could not be sent - send it from the patient's profile.")));
        }
        if (isModal && onSuccess) {
          setTimeout(() => onSuccess(patientId, mrn), 1000);
        } else {
          setTimeout(() => navigate(`/reception/patients/${patientId}`), 1400);
        }
      }
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "An error occurred"));
      setLoading(false);
    }
  };

  if (initialLoad) {
    return (
      <FormSkeleton />
    );
  }

  if (isError) {
    return <ErrorState title="Couldn't load patient form" message={apiErrorText(error)} onRetry={refetch} />;
  }

  const fieldSx = {
    "& .MuiOutlinedInput-root": {
      color: "text.primary",
      bgcolor: "action.hover",
      "& fieldset": { borderColor: "rgba(6, 182, 212, 0.15)" },
      "&:hover fieldset": { borderColor: "rgba(6, 182, 212, 0.3)" },
      "&.Mui-focused fieldset": { borderColor: "primary.main" },
    },
    "& .MuiInputLabel-root": { color: "text.secondary" },
    "& .MuiInputLabel-root.Mui-focused": { color: "primary.main" },
    "& .MuiSvgIcon-root": { color: "text.secondary" },
  };

  const sectionContent: Record<string, React.ReactNode> = {
    personal: (
      <Grid container spacing={3}>
        {!isEditing && (
          <Grid size={{ xs: 12 }}>
            <AbhaPanel
              mobile={formData.phone}
              value={abha}
              onChange={chooseAbha}
              onOpenExisting={(pid, uhid) => {
                // The existing record is the patient: nothing typed here is kept.
                setDirty(false);
                if (isModal && onSuccess) setTimeout(() => onSuccess(pid, uhid), 0);
                else setTimeout(() => navigate(`/reception/patients/${pid}`), 0);
              }}
            />
          </Grid>
        )}
        <Grid size={{ xs: 12, md: 6 }}>
          <TextField
            fullWidth label="First Name" name="firstName" value={formData.firstName}
            onChange={handleChange} required sx={fieldSx} autoFocus={!isEditing}
            error={!!errors.firstName} helperText={errors.firstName}
          />
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <TextField
            fullWidth label="Last Name" name="lastName" value={formData.lastName}
            onChange={handleChange} sx={fieldSx}
          />
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <TextField
            fullWidth label="Date of Birth" name="dateOfBirth" type="date"
            value={formData.dateOfBirth} onChange={handleChange} required sx={fieldSx}
            slotProps={{ inputLabel: { shrink: true } }}
            error={!!errors.dateOfBirth} helperText={errors.dateOfBirth}
          />
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <TextField
            select fullWidth label="Gender" name="genderId" value={formData.genderId}
            onChange={handleChange} required sx={fieldSx}
            error={!!errors.genderId} helperText={errors.genderId}
          >
            {genders.map((g) => (
              <MenuItem key={g.genderId} value={String(g.genderId)}>{g.genderLabel}</MenuItem>
            ))}
          </TextField>
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <TextField
            fullWidth label="Phone Number" name="phone" value={formData.phone}
            onChange={handleChange} required sx={fieldSx}
            error={!!errors.phone} helperText={errors.phone}
            inputProps={{ maxLength: 20 }}
            InputProps={{
              startAdornment: <InputAdornment position="start"><Typography sx={{ color: "text.secondary", fontSize: "0.875rem" }}>+91</Typography></InputAdornment>,
            }}
          />
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <TextField
            fullWidth label="Email Address (Optional)" name="email" type="email" value={formData.email}
            onChange={handleChange} sx={fieldSx}
            error={!!errors.email}
            helperText={errors.email}
            FormHelperTextProps={{ style: { color: "text.secondary" } }}
          />
        </Grid>
        {!isEditing && (
          <Grid size={{ xs: 12 }}>
            <PossibleMatches
              phone={formData.phone} firstName={formData.firstName} dateOfBirth={formData.dateOfBirth}
              actionLabel={isModal && onSuccess ? "Use this patient" : "Open patient"}
              onPick={async (m) => {
                // Nothing typed here is kept: the existing record is the patient.
                setDirty(false);
                await linkAbhaToExisting(m.patientId);
                if (isModal && onSuccess) setTimeout(() => onSuccess(m.patientId, m.uhidNumber), 0);
                else setTimeout(() => navigate(`/reception/patients/${m.patientId}`), 0);
              }}
            />
          </Grid>
        )}
      </Grid>
    ),

    medical: (
      <Grid container spacing={3}>
        <Grid size={{ xs: 12, md: 6 }}>
          <TextField
            select fullWidth label="Blood Group" name="bloodGroupId" value={formData.bloodGroupId}
            onChange={handleChange} sx={fieldSx}
            helperText="Leave as Not known if the patient does not know it"
            slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
          >
            {/* Optional: many patients do not know their blood group. */}
            <MenuItem value="">Not known</MenuItem>
            {bloodGroups.map((b) => (
              <MenuItem key={b.bloodGroupId} value={String(b.bloodGroupId)}>
                {b.groupLabel} ({b.groupCode})
              </MenuItem>
            ))}
          </TextField>
        </Grid>
        <Grid size={{ xs: 12 }}>
          <Typography variant="body2" sx={{ color: "text.secondary", fontWeight: 600, mb: 1 }}>
            Referred By (Optional)
          </Typography>
          <ToggleButtonGroup
            exclusive
            size="small"
            value={formData.referredByType || null}
            onChange={(_, val) => setFormData((prev) => ({
              ...prev,
              referredByType: val || "",
              // Clear the other mode's inputs when switching.
              ...(val === "INTERNAL" ? { referredByExternalName: "", referredByExternalSpecialty: "", referredByExternalClinic: "" } : {}),
              ...(val === "EXTERNAL" ? { referredByInternalDoctorId: "" } : {}),
              ...(!val ? { referredByInternalDoctorId: "", referredByExternalName: "", referredByExternalSpecialty: "", referredByExternalClinic: "" } : {}),
            }))}
            sx={{
              mb: formData.referredByType ? 2 : 0,
              "& .MuiToggleButton-root": { textTransform: "none", px: 2, borderColor: "divider" },
              "& .Mui-selected": { bgcolor: "rgba(6,182,212,0.12) !important", color: "#0891b2 !important" },
            }}
          >
            <ToggleButton value="INTERNAL">Internal Doctor</ToggleButton>
            <ToggleButton value="EXTERNAL">External / Outside</ToggleButton>
          </ToggleButtonGroup>

          {formData.referredByType === "INTERNAL" && (
            <TextField
              select fullWidth label="Select Doctor" name="referredByInternalDoctorId"
              value={formData.referredByInternalDoctorId} onChange={handleChange} sx={fieldSx}
              helperText="One of your hospital's doctors who referred this patient."
            >
              <MenuItem value=""><em>None</em></MenuItem>
              {internalDoctors.map((d) => (
                <MenuItem key={d.doctorId} value={d.doctorId}>{d.name}</MenuItem>
              ))}
            </TextField>
          )}

          {formData.referredByType === "EXTERNAL" && (
            <Grid container spacing={2}>
              <Grid size={{ xs: 12, md: 6 }}>
                <TextField
                  fullWidth label="Doctor Name" name="referredByExternalName"
                  value={formData.referredByExternalName} onChange={handleChange} sx={fieldSx}
                  placeholder="e.g. Dr. Yash Patel"
                  helperText="Name of the outside doctor who referred this patient."
                />
              </Grid>
              <Grid size={{ xs: 12, md: 6 }}>
                <TextField
                  fullWidth label="Specialty (Optional)" name="referredByExternalSpecialty"
                  value={formData.referredByExternalSpecialty} onChange={handleChange} sx={fieldSx}
                  placeholder="e.g. Cardiology"
                />
              </Grid>
              <Grid size={{ xs: 12 }}>
                <TextField
                  fullWidth label="Clinic / Hospital (Optional)" name="referredByExternalClinic"
                  value={formData.referredByExternalClinic} onChange={handleChange} sx={fieldSx}
                />
              </Grid>
            </Grid>
          )}
        </Grid>
        <Grid size={{ xs: 12 }}>
          {/* Picking from the list is what makes an allergy checkable when a
              medicine is prescribed - those entries are stored against the
              hospital's salt vocabulary. Anything typed freehand is still
              accepted and shown to clinicians, but is deliberately never
              matched, because guessing at free text is what got the previous
              allergy warnings withdrawn. */}
          <Autocomplete
            multiple
            freeSolo
            options={allergenOptions}
            value={allergyList}
            onChange={(_e, v) => setFormData((p: any) => ({ ...p, allergies: (v as string[]).join(", ") }))}
            renderTags={(value: readonly string[], getTagProps) =>
              value.map((option, index) => {
                const known = allergenOptions.some((o) => o.toLowerCase() === option.toLowerCase());
                return (
                  <Chip
                    variant={known ? "filled" : "outlined"}
                    color={known ? "primary" : "default"}
                    label={option}
                    size="small"
                    {...getTagProps({ index })}
                    key={option}
                  />
                );
              })
            }
            renderInput={(params) => (
              <TextField
                {...params}
                label="Known Allergies"
                placeholder="Start typing a drug salt, or add your own"
                sx={fieldSx}
                helperText="Filled chips are matched against the medicine catalogue and will warn on prescribing. Outlined ones are recorded for reference only."
              />
            )}
          />
        </Grid>
      </Grid>
    ),

    address: (
      <Grid container spacing={3}>
        <Grid size={{ xs: 12 }}>
          <TextField
            fullWidth label="Address Line 1" name="addressLine1" value={formData.addressLine1}
            onChange={handleChange} sx={fieldSx} placeholder="House/Flat No., Building, Street"
          />
        </Grid>
        <Grid size={{ xs: 12 }}>
          <TextField
            fullWidth label="Address Line 2" name="addressLine2" value={formData.addressLine2}
            onChange={handleChange} sx={fieldSx} placeholder="Area, Landmark (optional)"
          />
        </Grid>
        <GeoAddressPicker
          required={["city"]}
          errors={{ city: errors.city }}
          value={{ stateName: formData.state, districtName: formData.district, city: formData.city, pincode: formData.postalCode }}
          onChange={(patch) => setFormData((prev) => ({
            ...prev,
            ...(patch.stateName !== undefined ? { state: patch.stateName } : {}),
            ...(patch.districtName !== undefined ? { district: patch.districtName } : {}),
            ...(patch.city !== undefined ? { city: patch.city } : {}),
            ...(patch.pincode !== undefined ? { postalCode: patch.pincode } : {}),
          }))}
        />
      </Grid>
    ),

    emergency: (
      <Grid container spacing={3}>
        <Grid size={{ xs: 12 }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 2, p: 1.5, borderRadius: 1.5, bgcolor: "rgba(245,158,11,0.05)", border: "1px solid rgba(245,158,11,0.12)" }}>
            <ContactPhoneRounded sx={{ color: SEMANTIC.warning, fontSize: 18 }} />
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
              Emergency contact to notify in case of a medical emergency.
            </Typography>
          </Box>
        </Grid>
        <Grid size={{ xs: 12, md: 4 }}>
          <TextField
            fullWidth label="Contact Name" name="emergencyContactName"
            value={formData.emergencyContactName} onChange={handleChange} sx={fieldSx}
          />
        </Grid>
        <Grid size={{ xs: 12, md: 4 }}>
          <TextField
            fullWidth label="Contact Phone" name="emergencyContactPhone"
            value={formData.emergencyContactPhone} onChange={handleChange} sx={fieldSx}
            error={!!errors.emergencyContactPhone} helperText={errors.emergencyContactPhone}
          />
        </Grid>
        <Grid size={{ xs: 12, md: 4 }}>
          <TextField
            select fullWidth label="Relationship" name="emergencyContactRelation"
            value={formData.emergencyContactRelation} onChange={handleChange} sx={fieldSx}
          >
            {["Spouse", "Parent", "Child", "Sibling", "Friend", "Guardian", "Other"].map((r) => (
              <MenuItem key={r} value={r}>{r}</MenuItem>
            ))}
          </TextField>
        </Grid>
      </Grid>
    ),
  };

  return (
    <Box sx={{ maxWidth: FORM_PAGE_WIDTH, mx: "auto", width: "100%" }}>
      {/* Header */}
      {!isModal && (
        <Button
          startIcon={<ArrowBackRounded />}
          onClick={() => navigate("/reception/patients")}
          sx={{ color: "text.secondary", textTransform: "none", mb: 1, pl: 0 }}
        >
          Back to Patients
        </Button>
      )}
      <PageHeader
        title={isEditing ? "Edit Patient" : "Register Patient"}
        subtitle={isEditing
          ? "Update patient registration details"
          : "Fill in the patient information to register them in the system"}
        actions={!isEditing ? (
          <Chip
            icon={<LockOpenRounded sx={{ fontSize: "16px !important" }} />}
            label="UHID will be auto-generated"
            sx={{
              bgcolor: "rgba(6, 182, 212, 0.08)",
              color: "primary.main",
              border: "1px solid", borderColor: "divider",
              fontWeight: 600,
            }}
          />
        ) : undefined}
      />

      <Box component="form" ref={formRef} onSubmit={handleSubmit} noValidate sx={{ "& .MuiFormControl-root": { scrollMarginTop: "90px" } }}>
        <Grid container spacing={3}>
          {/* ── Section Nav (Left) ── */}
          {!isModal && (
            <Grid size={{ xs: 12, md: 3 }}>
              <Paper
                elevation={0}
                sx={{
                  borderRadius: 3,
                  border: "1px solid", borderColor: "divider",
                  bgcolor: "background.paper",
                  overflow: "hidden",
                  position: "sticky",
                  top: 90,
                }}
              >
                <Box sx={{ p: 2 }}>
                  <Typography variant="caption" sx={{ color: "#334155", fontWeight: 700, letterSpacing: 1, textTransform: "uppercase" }}>
                    Quick Navigation
                  </Typography>
                </Box>
                <Divider sx={{ borderColor: "rgba(6,182,212,0.08)" }} />
                {SECTIONS.map((section) => {
                  return (
                    <Box
                      key={section.id}
                      onClick={() => {
                        document.getElementById(`section-${section.id}`)?.scrollIntoView({ behavior: "smooth" });
                      }}
                      sx={{
                        display: "flex",
                        alignItems: "center",
                        gap: 1.5,
                        px: 2.5,
                        py: 1.8,
                        cursor: "pointer",
                        borderLeft: "3px solid transparent",
                        transition: "all 0.15s ease",
                        "&:hover": { bgcolor: "rgba(6, 182, 212, 0.06)", borderLeft: "3px solid #06b6d4" },
                      }}
                    >
                      <Box sx={{ color: "#334155" }}>{section.icon}</Box>
                      <Typography
                        variant="body2"
                        sx={{ color: "text.secondary", fontWeight: 500 }}
                      >
                        {section.label}
                      </Typography>
                    </Box>
                  );
                })}
              </Paper>
            </Grid>
          )}

          {/* ── Form Content (Right) ── */}
          <Grid size={{ xs: 12, md: isModal ? 12 : 9 }}>
            <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
              {SECTIONS.map((section) => (
                <Paper
                  key={section.id}
                  id={`section-${section.id}`}
                  elevation={0}
                  sx={{
                    p: 4,
                    borderRadius: 3,
                    border: "1px solid", borderColor: "divider",
                    bgcolor: "background.paper",
                  }}
                >
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, mb: 3 }}>
                    <Box sx={{ color: "primary.main" }}>
                      {section.icon}
                    </Box>
                    <Typography variant="h6" sx={{ color: "text.primary", fontWeight: 700 }}>
                      {section.label}
                    </Typography>
                  </Box>
                  <Divider sx={{ borderColor: "rgba(6, 182, 212, 0.08)", mb: 3 }} />
                  {sectionContent[section.id]}
                </Paper>
              ))}
            </Box>

            {/* Submit row - sticky so the Register button is always reachable */}
            <Box
              sx={{
                display: "flex",
                justifyContent: "flex-end",
                alignItems: "center",
                mt: 3,
                p: 2,
                borderRadius: 2,
                bgcolor: "background.paper",
                border: "1px solid", borderColor: "divider",
                gap: 2,
                position: "sticky",
                bottom: 0,
                zIndex: 3,
                boxShadow: "0 -4px 12px rgba(15, 23, 42, 0.08)",
              }}
            >
              {!isEditing && smsEnabled && (
                <FormControlLabel
                  sx={{ mr: "auto" }}
                  control={<Checkbox checked={sendWelcome && !!formData.phone} disabled={!formData.phone} onChange={(e) => setSendWelcome(e.target.checked)} />}
                  label={formData.phone ? `Send welcome SMS to ${formData.phone}` : "Send welcome SMS (add a phone number)"}
                />
              )}
              {isModal && onCancel && (
                <Button
                  variant="outlined"
                  onClick={onCancel}
                  sx={{ color: "text.secondary", borderColor: "divider", textTransform: "none", px: 3, py: 1.1 }}
                >
                  Cancel
                </Button>
              )}
              <Button
                type="submit"
                variant="contained"
                disabled={loading}
                startIcon={loading ? <HeartbeatLoader size={22} /> : <SaveRounded />}
                sx={{
                  fontWeight: 700,
                  px: 4,
                  py: 1.3,
                  textTransform: "none",
                  borderRadius: 2,
                  "&:hover": {
                  },
                }}
              >
                {loading ? "Saving..." : isEditing ? "Save Changes" : "Register Patient"}
              </Button>
            </Box>
          </Grid>
        </Grid>
      </Box>
    </Box>
  );
}
