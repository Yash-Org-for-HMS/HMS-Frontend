import { useEnabledModules } from "@/hooks/useEnabledModules";
import { useState, useEffect, useRef } from "react";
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
  InputAdornment,
  Chip,
  Autocomplete,
  Checkbox,
  FormControlLabel,
  FormControl,
  FormHelperText,
  ToggleButtonGroup,
  ToggleButton,
} from "@mui/material";
import {
  SaveRounded,
  PersonRounded,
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

  // Taking an allergy off a patient needs a reason (the server refuses without
  // one and keeps it in the audit trail): a cleared field would otherwise hide
  // a real allergy from the medicine checks with no trace.
  const [allergyReason, setAllergyReason] = useState("");

  const { data: patientData, isLoading: patientLoading, isError: patientIsError, error: patientError, refetch: refetchPatient } = useQuery({
    queryKey: ["patient-edit", id],
    queryFn: async () => (await axiosInstance.get(`/reception/patients/${id}`)).data.data,
    enabled: isEditing && !!id,
  });
  const savedAllergies = String(patientData?.allergies ?? "").split(",").map((a) => a.trim()).filter(Boolean);
  const allergiesRemoved = isEditing ? savedAllergies.filter((a) => !allergyList.some((b) => b.toLowerCase() === a.toLowerCase())) : [];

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

    if (allergiesRemoved.length && !allergyReason.trim()) {
      toast.error("Say why the allergy is being removed.");
      return;
    }

    setLoading(true);
    try {
      if (isEditing && id) {
        await axiosInstance.put(`/reception/patients/${id}`, { ...formData, ...(allergiesRemoved.length ? { allergyChangeReason: allergyReason.trim() } : {}) });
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

  // Box widths follow what goes in them; the order follows how reception asks.
  const fieldSx = {
    "& .MuiOutlinedInput-root": {
      color: "text.primary",
      bgcolor: "background.paper",
      "& fieldset": { borderColor: "divider" },
      "&:hover fieldset": { borderColor: "rgba(6, 182, 212, 0.45)" },
      "&.Mui-focused fieldset": { borderColor: "primary.main" },
    },
    "& .MuiInputLabel-root": { color: "text.secondary" },
    "& .MuiInputLabel-root.Mui-focused": { color: "primary.main" },
    "& .MuiSvgIcon-root": { color: "text.secondary" },
    "& .MuiFormHelperText-root": { mx: 0.5 },
  };

  const card = (icon: React.ReactNode, title: string, sub: string | null, body: React.ReactNode, id?: string) => (
    <Paper id={id} elevation={0} sx={{ p: { xs: 2, md: 2.5 }, borderRadius: 3, border: "1px solid", borderColor: "divider", bgcolor: "background.paper" }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, mb: 2 }}>
        <Box sx={{ width: 32, height: 32, borderRadius: 1.5, display: "grid", placeItems: "center", bgcolor: "rgba(6,182,212,0.1)", color: "primary.main", "& svg": { fontSize: 18 } }}>{icon}</Box>
        <Box>
          <Typography sx={{ fontWeight: 700, fontSize: 15, lineHeight: 1.2 }}>{title}</Typography>
          {sub && <Typography variant="caption" sx={{ color: "text.secondary" }}>{sub}</Typography>}
        </Box>
      </Box>
      {body}
    </Paper>
  );

  const setReferral = (val: string) => setFormData((prev) => ({
    ...prev,
    referredByType: val,
    // Clear the other mode's inputs when switching.
    ...(val === "INTERNAL" ? { referredByExternalName: "", referredByExternalSpecialty: "", referredByExternalClinic: "" } : {}),
    ...(val === "EXTERNAL" ? { referredByInternalDoctorId: "" } : {}),
    ...(!val ? { referredByInternalDoctorId: "", referredByExternalName: "", referredByExternalSpecialty: "", referredByExternalClinic: "" } : {}),
  }));

  // Age beside the date of birth, so reception can check it with the patient.
  const ageText = (() => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(formData.dateOfBirth || "");
    if (!m) return "";
    const dob = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const now = new Date();
    if (Number.isNaN(dob.getTime()) || dob > now) return "";
    let months = (now.getFullYear() - dob.getFullYear()) * 12 + (now.getMonth() - dob.getMonth());
    if (now.getDate() < dob.getDate()) months -= 1;
    if (months >= 12) return `${Math.floor(months / 12)} yrs`;
    if (months >= 1) return `${months} mo`;
    return `${Math.max(0, Math.floor((now.getTime() - dob.getTime()) / 86_400_000))} days`;
  })();


  const patientCard = card(<PersonRounded />, "Patient", null, (
    <Grid container spacing={2}>
      <Grid size={{ xs: 12, sm: 6 }}>
        <TextField
          fullWidth size="small" label="First Name" name="firstName" value={formData.firstName}
          onChange={handleChange} required sx={fieldSx} autoFocus={!isEditing}
          error={!!errors.firstName} helperText={errors.firstName}
        />
      </Grid>
      <Grid size={{ xs: 12, sm: 6 }}>
        <TextField
          fullWidth size="small" label="Last Name" name="lastName" value={formData.lastName}
          onChange={handleChange} sx={fieldSx}
        />
      </Grid>
      <Grid size={{ xs: 12, sm: 4 }}>
        <TextField
          fullWidth size="small" label="Date of Birth" name="dateOfBirth" type="date"
          value={formData.dateOfBirth} onChange={handleChange} required sx={fieldSx}
          slotProps={{
            inputLabel: { shrink: true },
            input: { endAdornment: ageText ? <InputAdornment position="end"><Chip size="small" label={ageText} sx={{ fontWeight: 700, height: 22 }} /></InputAdornment> : undefined },
          }}
          error={!!errors.dateOfBirth} helperText={errors.dateOfBirth}
        />
      </Grid>
      <Grid size={{ xs: 12, sm: 5 }}>
        <FormControl error={!!errors.genderId} fullWidth sx={{ position: "relative" }}>
          <Typography component="span" sx={{ position: "absolute", top: -8, left: 10, px: 0.5, zIndex: 1, fontSize: 12, lineHeight: 1.3, bgcolor: "background.paper", color: errors.genderId ? "error.main" : "text.secondary" }}>
            Gender *
          </Typography>
          <ToggleButtonGroup
            exclusive fullWidth size="small" value={formData.genderId || null}
            aria-label="Gender"
            onChange={(_, v: string | null) => v && handleChange({ target: { name: "genderId", value: v } } as React.ChangeEvent<HTMLInputElement>)}
            sx={{
              height: 40,
              "& .MuiToggleButton-root": { textTransform: "none", fontSize: 14, fontWeight: 600, color: "text.secondary", borderColor: errors.genderId ? "error.main" : "divider" },
              "& .Mui-selected": { bgcolor: "rgba(6,182,212,0.12) !important", color: "primary.main !important", borderColor: "primary.main !important" },
            }}
          >
            {genders.map((g) => <ToggleButton key={g.genderId} value={String(g.genderId)}>{g.genderLabel}</ToggleButton>)}
          </ToggleButtonGroup>
          {errors.genderId && <FormHelperText sx={{ mx: 0.5 }}>{errors.genderId}</FormHelperText>}
        </FormControl>
      </Grid>
      <Grid size={{ xs: 12, sm: 3 }}>
        <TextField
          select fullWidth size="small" label="Blood Group" name="bloodGroupId" value={formData.bloodGroupId}
          onChange={handleChange} sx={fieldSx}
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
      <Grid size={{ xs: 12, sm: 6 }}>
        <TextField
          fullWidth size="small" label="Mobile Number" name="phone" value={formData.phone}
          onChange={handleChange} required sx={fieldSx}
          error={!!errors.phone} helperText={errors.phone}
          inputProps={{ maxLength: 20, inputMode: "tel" }}
          InputProps={{
            startAdornment: <InputAdornment position="start"><Typography sx={{ color: "text.secondary", fontSize: "0.875rem" }}>+91</Typography></InputAdornment>,
          }}
        />
      </Grid>
      <Grid size={{ xs: 12, sm: 6 }}>
        <TextField
          fullWidth size="small" label="Email (optional)" name="email" type="email" value={formData.email}
          onChange={handleChange} sx={fieldSx}
          error={!!errors.email} helperText={errors.email}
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
  ), "section-personal");

  const addressCard = card(<HomeRounded />, "Address", "Type the pincode first: it fills city, district and state.", (
    <Grid container spacing={2} sx={fieldSx}>
      <GeoAddressPicker
        compact
        pinFirst
        spans={{ pincode: 3, city: 5, district: 4, state: 4 }}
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
      <Grid size={{ xs: 12, md: 8 }}>
        <TextField
          fullWidth size="small" label="House / Flat, Building, Street" name="addressLine1" value={formData.addressLine1}
          onChange={handleChange}
        />
      </Grid>
      <Grid size={{ xs: 12 }}>
        <TextField
          fullWidth size="small" label="Area, Landmark (optional)" name="addressLine2" value={formData.addressLine2}
          onChange={handleChange}
        />
      </Grid>
    </Grid>
  ), "section-address");

  const optionalCard = card(<ContactPhoneRounded />, "Optional details", "Referral, allergies and emergency contact.", (
    <Grid container spacing={2}>
      <Grid size={{ xs: 12, sm: 4 }}>
        <TextField
          select fullWidth size="small" label="Referred by" value={formData.referredByType || ""}
          onChange={(e) => setReferral(e.target.value)} sx={fieldSx}
          slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
        >
          <MenuItem value="">Not referred</MenuItem>
          <MenuItem value="INTERNAL">Our doctor</MenuItem>
          <MenuItem value="EXTERNAL">Outside doctor</MenuItem>
        </TextField>
      </Grid>
      <Grid size={{ xs: 12, sm: 8 }}>
        {/* Picking from the list is what makes an allergy checkable when a
            medicine is prescribed - those entries are stored against the
            hospital's salt vocabulary. Anything typed freehand is still
            accepted and shown to clinicians, but is deliberately never
            matched, because guessing at free text is what got the previous
            allergy warnings withdrawn. */}
        <Autocomplete
          multiple
          freeSolo
          size="small"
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
              label="Known allergies"
              placeholder={allergyList.length ? "" : "Type a drug salt, or add your own"}
              sx={fieldSx}
              helperText="Filled chips are checked against medicines."
            />
          )}
        />
        {allergiesRemoved.length > 0 && (
          <TextField
            fullWidth size="small" required sx={{ ...fieldSx, mt: 1.5 }}
            label={`Reason for removing ${allergiesRemoved.join(", ")}`}
            value={allergyReason}
            onChange={(e) => setAllergyReason(e.target.value)}
            inputProps={{ maxLength: 200 }}
          />
        )}
      </Grid>
      {formData.referredByType === "INTERNAL" ? (
        <Grid size={{ xs: 12, sm: 6 }}>
          <TextField
            select fullWidth size="small" label="Referring doctor" name="referredByInternalDoctorId"
            value={formData.referredByInternalDoctorId} onChange={handleChange} sx={fieldSx}
          >
            <MenuItem value=""><em>None</em></MenuItem>
            {internalDoctors.map((d) => (
              <MenuItem key={d.doctorId} value={d.doctorId}>{d.name}</MenuItem>
            ))}
          </TextField>
        </Grid>
      ) : formData.referredByType === "EXTERNAL" ? (
        <>
          <Grid size={{ xs: 12, sm: 5 }}>
            <TextField
              fullWidth size="small" label="Outside doctor's name" name="referredByExternalName"
              value={formData.referredByExternalName} onChange={handleChange} sx={fieldSx}
              placeholder="e.g. Dr. Yash Patel"
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 3 }}>
            <TextField
              fullWidth size="small" label="Specialty (optional)" name="referredByExternalSpecialty"
              value={formData.referredByExternalSpecialty} onChange={handleChange} sx={fieldSx}
              placeholder="e.g. Cardiology"
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 4 }}>
            <TextField
              fullWidth size="small" label="Clinic / Hospital (optional)" name="referredByExternalClinic"
              value={formData.referredByExternalClinic} onChange={handleChange} sx={fieldSx}
            />
          </Grid>
        </>
      ) : null}


      <Grid size={{ xs: 12 }}>
        <Typography variant="caption" sx={{ fontWeight: 700, color: "text.secondary", letterSpacing: 0.4, textTransform: "uppercase" }}>
          Emergency contact
        </Typography>
      </Grid>
      <Grid size={{ xs: 12, sm: 5 }} sx={{ mt: -1 }}>
        <TextField
          fullWidth size="small" label="Contact name" name="emergencyContactName"
          value={formData.emergencyContactName} onChange={handleChange} sx={fieldSx}
        />
      </Grid>
      <Grid size={{ xs: 12, sm: 4 }} sx={{ mt: -1 }}>
        <TextField
          fullWidth size="small" label="Contact phone" name="emergencyContactPhone"
          value={formData.emergencyContactPhone} onChange={handleChange} sx={fieldSx}
          error={!!errors.emergencyContactPhone} helperText={errors.emergencyContactPhone}
        />
      </Grid>
      <Grid size={{ xs: 12, sm: 3 }} sx={{ mt: -1 }}>
        <TextField
          select fullWidth size="small" label="Relationship" name="emergencyContactRelation"
          value={formData.emergencyContactRelation} onChange={handleChange} sx={fieldSx}
        >
          {["Spouse", "Parent", "Child", "Sibling", "Friend", "Guardian", "Other"].map((r) => (
            <MenuItem key={r} value={r}>{r}</MenuItem>
          ))}
        </TextField>
      </Grid>
    </Grid>
  ), "section-emergency");

  // ABHA comes first: a verified ABHA fills the patient and address cards below it.
  const abhaCard = !isEditing ? (
    <Paper elevation={0} sx={{ p: { xs: 2, md: 2.5 }, borderRadius: 3, border: "1px solid", borderColor: "divider", bgcolor: "background.paper" }}>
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
    </Paper>
  ) : null;

  // One slim action bar under the form; it stays at the bottom of the screen while the form scrolls.
  const actionBar = (
    <Paper
      elevation={0}
      sx={{
        position: "sticky", bottom: 12, zIndex: 2, mt: 2,
        px: 2, py: 1.25, borderRadius: 3, border: "1px solid", borderColor: "divider", bgcolor: "background.paper",
        boxShadow: "0 4px 16px rgba(15,23,42,0.08)",
        display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap",
      }}
    >
      {!isEditing && smsEnabled ? (
        <FormControlLabel
          sx={{ m: 0, "& .MuiFormControlLabel-label": { fontSize: 13 } }}
          control={<Checkbox size="small" checked={sendWelcome && !!formData.phone} disabled={!formData.phone} onChange={(e) => setSendWelcome(e.target.checked)} sx={{ p: 0.5, mr: 0.5 }} />}
          label={formData.phone ? `Send welcome SMS to ${formData.phone}` : "Send welcome SMS (add a mobile number)"}
        />
      ) : null}
      {!isEditing && (
        <Typography variant="caption" sx={{ color: "text.secondary", display: "flex", alignItems: "center", gap: 0.5 }}>
          <LockOpenRounded sx={{ fontSize: 14 }} /> The UHID is made when you register.
        </Typography>
      )}
      <Box sx={{ flex: 1 }} />
      {(isModal ? onCancel : true) && (
        <Button size="small" variant="text" onClick={isModal && onCancel ? onCancel : () => navigate("/reception/patients")} sx={{ color: "text.secondary", textTransform: "none", px: 1.5 }}>
          Cancel
        </Button>
      )}
      <Button
        type="submit"
        size="small"
        variant="contained"
        disableElevation
        disabled={loading}
        startIcon={loading ? <HeartbeatLoader size={16} /> : <SaveRounded sx={{ fontSize: 18 }} />}
        sx={{ fontWeight: 700, textTransform: "none", borderRadius: 2, px: 2, py: 0.75 }}
      >
        {loading ? "Saving..." : isEditing ? "Save Changes" : "Register Patient"}
      </Button>
    </Paper>
  );

  return (
    <Box sx={{ maxWidth: 960, mx: "auto", width: "100%" }}>
      {/* Header */}
      {!isModal && (
        <Button
          startIcon={<ArrowBackRounded />}
          onClick={() => navigate("/reception/patients")}
          sx={{ color: "text.secondary", textTransform: "none", mb: 0.5, pl: 0 }}
        >
          Back to Patients
        </Button>
      )}
      {!isModal && <PageHeader title={isEditing ? "Edit Patient" : "Register Patient"} />}

      <Box component="form" ref={formRef} onSubmit={handleSubmit} noValidate sx={{ "& .MuiFormControl-root": { scrollMarginTop: "90px" } }}>
        <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
          {abhaCard}
          {patientCard}
          {addressCard}
          {optionalCard}
        </Box>
        {actionBar}
      </Box>
    </Box>
  );
}
