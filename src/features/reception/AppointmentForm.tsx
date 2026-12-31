import { useState, useEffect } from "react";
import { getApiErrorMessage } from "@/utils/apiError";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import dayjs from "dayjs";
import {
  Box, Typography, Button, Paper, TextField, MenuItem,
  Alert, Grid, IconButton, FormControlLabel, Switch, Autocomplete,
  Dialog, DialogTitle, DialogContent
} from "@mui/material";
import PatientForm from "./PatientForm";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useUnsavedGuard } from "@/hooks/useUnsavedGuard";
import { ArrowBackRounded, SaveRounded, PersonAddRounded } from "@mui/icons-material";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { axiosInstance } from "@/api/axios";
import HeartbeatLoader from "@/components/HeartbeatLoader";
import FormSkeleton from "@/components/skeletons/FormSkeleton";
import ErrorState from "@/components/ErrorState";
import BillingModal from "./BillingModal";
import { windowsFor, slotsOf, isBusy, elsewhereOn, type Busy } from "./doctorSlots";
import { useToast } from "@/providers/ToastContext";
import PageHeader from "@/components/layout/PageHeader";
import { SEMANTIC } from "@/styles/accents";
import SearchableSelect from "@/components/form/SearchableSelect";
import { useHospitalAuth } from "@/providers/HospitalAuthContext";

export interface AppointmentFormProps {
  isEmbedded?: boolean;
  prefilledPatientId?: string;
  /** Prefill the doctor (e.g. booking from a doctor's card) - takes precedence over the ?doctorId= URL param. */
  initialDoctorId?: string;
  /** Prefill the date (e.g. the date currently selected on Doctor Availability) - takes precedence over the ?date= URL param. */
  initialDate?: string;
  onSuccess?: (apptId?: string, patientName?: string, apptDate?: string) => void;
  onCancel?: () => void;
}

// Stable reference (module scope, not re-created per render) so it doesn't
// change identity while the dropdowns query is loading - an inline object
// literal here would make the slot-generation effect below (which depends on
// `dropdowns`) re-run and re-render every tick until the query resolves.
/** A department as the booking dropdowns serve it. */
interface BookingDepartment { departmentId: string; departmentName: string; hasOpd?: boolean }

const EMPTY_DROPDOWNS = { departments: [], doctors: [], statuses: [], doctorSchedules: [] };

// The underlying slot value stays 24h "HH:mm" (used for sorting, comparisons,
// and the submitted datetime) - this only formats it for display.
const fmt12h = (hhmm: string) => dayjs(`2000-01-01T${hhmm}`).format("h:mm A");

/**
 * Today as the date input writes it: LOCAL calendar date, not UTC.
 *
 * Three places in this form worked this out for themselves and one of them
 * used toISOString(), which is UTC - so east of Greenwich, every booking made
 * before 05:30 IST disagreed with the other two about what day it was.
 */
function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function AppointmentForm({ isEmbedded = false, prefilledPatientId, initialDoctorId: doctorIdProp, initialDate: dateProp, onSuccess, onCancel }: AppointmentFormProps = {}) {
  const navigate = useNavigate();
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const initialPatientId = searchParams.get("patientId") || "";
  // Local date, not UTC: before 05:30 IST a new booking opened on yesterday (Dec 31 audit M24).
  const initialDate = dateProp || searchParams.get("date") || todayLocal();
  const initialTime = searchParams.get("time") || "";
  const initialDoctorId = doctorIdProp || searchParams.get("doctorId") || "";
  const followUpOf = searchParams.get("followUpOf") || "";

  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  useUnsavedGuard(dirty && !id); // guard new bookings; editing reschedules is lower-risk
  const toast = useToast();
  const [checkInImmediately, setCheckInImmediately] = useState(true);
  const [postBooking, setPostBooking] = useState<{ apptId?: string; patientName: string; apptDate: string } | null>(null);

  // Patient picker: searchable server lookup (the dropdowns endpoint no longer
  // ships the full patient list). `selectedPatient` holds the chosen record so
  // we can show its name after booking without re-fetching.
  const [patientQuery, setPatientQuery] = useState("");
  const debouncedPatientQuery = useDebouncedValue(patientQuery, 350);
  const [selectedPatient, setSelectedPatient] = useState<any | null>(null);

  const { data: dropdowns = EMPTY_DROPDOWNS, isLoading: ddLoading, isError: ddIsError, error: ddError, refetch: refetchDd } = useQuery({
    queryKey: ["appointment-dropdowns"],
    queryFn: async () => (await axiosInstance.get("/reception/appointments/dropdowns")).data.data,
    // Doctors, their hours and departments, for booking several in a row. Kept
    // short: the booking itself is checked against the live hours on the server.
    staleTime: 2 * 60_000,
  });

  // Patient search options - hits the paginated /reception/patients endpoint so
  // we never load every patient just to book one appointment.
  const { data: patientOptions = [], isFetching: patientsLoading } = useQuery<any[]>({
    queryKey: ["appointment-patient-search", debouncedPatientQuery],
    queryFn: async () =>
      (await axiosInstance.get("/reception/patients", { params: { search: debouncedPatientQuery, page: 1, limit: 20 } })).data.data || [],
    enabled: debouncedPatientQuery.trim().length >= 2,
    placeholderData: keepPreviousData,
  });

  const [formData, setFormData] = useState({
    patientId: prefilledPatientId || initialPatientId,
    departmentId: "",
    doctorId: initialDoctorId,
    appointmentDate: initialDate,
    timeSlot: initialTime,
    visitType: followUpOf ? "Follow-up" : "Standard Visit",
    reason: ""
  });
  const [registerOpen, setRegisterOpen] = useState(false);
  const missingForBooking = [
    !formData.patientId && "a patient",
    !formData.doctorId && "a doctor",
    !formData.appointmentDate && "a date",
  ].filter(Boolean) as string[];

  const [availableSlots, setAvailableSlots] = useState<string[]>([]);
  const [allSlotsPassedToday, setAllSlotsPassedToday] = useState(false);
  // "Main Branch 10:00 AM – 2:00 PM" when the doctor is at another branch that day.
  const [elsewhereNote, setElsewhereNote] = useState<string | null>(null);
  const { activeBranchId, availableBranches } = useHospitalAuth();

  // Ticks every 30s so today's slot list keeps dropping times as they pass
  // (e.g. a 9:00 AM slot disappears once it's afternoon) without needing a
  // page refresh. Doesn't affect other dates, which aren't time-filtered.
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  // Doctor availability for the chosen date: whether they're on leave, and the
  // times already booked (doctor-wide, at every branch) with how long each
  // takes. Drives slot filtering below.
  const { data: availability } = useQuery<{ onLeave: boolean; leaveReason: string | null; bookedDateTimes: string[]; busy?: Busy[] }>({
    queryKey: ["appointment-availability", formData.doctorId, formData.appointmentDate, id],
    queryFn: async () => (await axiosInstance.get("/reception/appointments/availability", {
      params: { doctorId: formData.doctorId, date: formData.appointmentDate, ...(id ? { excludeAppointmentId: id } : {}) },
    })).data.data,
    enabled: !!formData.doctorId && !!formData.appointmentDate,
  });

  useEffect(() => {
    if (prefilledPatientId) {
      setFormData(prev => ({ ...prev, patientId: prefilledPatientId }));
    }
  }, [prefilledPatientId]);

  const { data: apptData, isLoading: apptLoading, isError: apptIsError, error: apptError, refetch: refetchAppt } = useQuery({
    queryKey: ["appointment-edit", id],
    queryFn: async () => (await axiosInstance.get(`/reception/appointments/${id}`)).data.data,
    enabled: !!id,
  });

  // Seed the form with the existing appointment when editing.
  useEffect(() => {
    if (!apptData) return;
    const appt = apptData;
    const dateObj = new Date(appt.appointmentDate);
    // The appointment's local day - a 00:00-05:30 booking opened on the day before.
    const dateStr = `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, "0")}-${String(dateObj.getDate()).padStart(2, "0")}`;
    const timeStr = dateObj.toLocaleTimeString("en-US", { hour12: false, hour: '2-digit', minute: '2-digit' });
    const existingReason = appt.reason || "";
    let parsedType = "Standard Visit";
    const lower = existingReason.toLowerCase();
    if (lower.includes("urgent") || lower.includes("emergency")) parsedType = "Urgent";
    else if (lower.includes("follow") || lower.includes("review")) parsedType = "Follow-up";
    const cleanReason = existingReason.replace(/\[.*?\]\s*/, "").trim();

    setFormData({
      patientId: appt.patientId || "",
      departmentId: appt.departmentId || "",
      doctorId: appt.doctorId || "",
      appointmentDate: dateStr,
      // A token-only booking (no slot) has no time to show.
      timeSlot: appt.hasTimeSlot === false ? "" : timeStr,
      visitType: parsedType,
      reason: cleanReason,
    });
  }, [apptData]);

  // Seed the selected-patient record from an id we already have (prefill from
  // the front-desk console, ?patientId= link, or editing an existing booking)
  // so the Autocomplete shows the name without the user re-searching.
  useEffect(() => {
    const pid = formData.patientId;
    if (!pid || selectedPatient?.patientId === pid) return;
    let cancelled = false;
    axiosInstance.get(`/reception/patients/${pid}`)
      .then((res) => { if (!cancelled && res.data?.data) setSelectedPatient(res.data.data); })
      .catch(() => { /* ignore - user can still search */ });
    return () => { cancelled = true; };
  }, [formData.patientId]);

  const loading = ddLoading || (!!id && apptLoading);
  const isError = ddIsError || apptIsError;
  const error = ddError || apptError;
  const refetch = () => { refetchDd(); if (id) refetchAppt(); };

  useEffect(() => {
    // No doctor/date, or the doctor is on leave that day -> no bookable slots.
    if (!formData.doctorId || !formData.appointmentDate || availability?.onLeave) {
      setAvailableSlots([]);
      setElsewhereNote(null);
      return;
    }

    const date = new Date(formData.appointmentDate);
    const dayOfWeek = date.getDay(); // 0 (Sun) - 6 (Sat)
    const schedules = (dropdowns?.doctorSchedules || []).filter((s: any) => s.doctorId === formData.doctorId && s.dayOfWeek === dayOfWeek);

    // Every window of the day (a doctor in 10–2 and again 4–7 was offered 10–2
    // only), or - with no hours set for this weekday - the default working day,
    // which comes from the server so the Doctor Availability page and this form
    // cannot disagree about whether a doctor can be seen.
    const def = dropdowns?.defaultHours ?? { startTime: "09:00", endTime: "19:30", slotDurationMinutes: 30 };
    // The branch the booking is at: the one being worked at, or - rescheduling -
    // the appointment's own (it stays at its branch).
    const bookingBranch = (id ? apptData?.branchId : null) ?? activeBranchId;
    const hereWindows = windowsFor(schedules, dayOfWeek, def, bookingBranch);
    const away = hereWindows.length ? [] : elsewhereOn(schedules, dayOfWeek, bookingBranch);
    const branchName = (b?: string | null) => availableBranches.find((x) => x.branchId === b)?.branchName ?? "another branch";
    setElsewhereNote(away.length ? away.map((w) => `${branchName(w.branchId)} ${fmt12h(w.startTime)} – ${fmt12h(w.endTime)}`).join(", ") : null);
    const daySlots = slotsOf(hereWindows);
    const lengthOf = new Map(daySlots.map((s) => [s.time, s.minutes]));
    let rawSlots = daySlots.map((s) => s.time);

    // How many slots the schedule/fallback yielded, before the "today" cut - used
    // to tell "today's times have passed" apart from "no schedule at all".
    const scheduledCount = rawSlots.length;

    // For today, drop slots that have already passed - booking a 9:00 AM slot
    // at 2:00 PM makes no sense. Other dates are unaffected. A currently-selected
    // slot stays selectable regardless (see the render-time fallback below), so
    // editing an existing today-dated appointment never breaks. Uses the LOCAL
    // date (not UTC) so the cut is correct around midnight.
    const now = new Date();
    const isToday = formData.appointmentDate === todayLocal();
    if (isToday) {
      const nowHM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      rawSlots = rawSlots.filter((s) => s > nowHM);
    }

    // Remove times the doctor is already booked for, at any branch - every slot
    // a booking overlaps, which is what the server refuses. The appointment
    // being edited is excluded server-side, so its own slot stays selectable.
    const busy: Busy[] = availability?.busy
      ?? (availability?.bookedDateTimes || []).map((at) => ({ at, minutes: 1 }));
    const openSlots = rawSlots.filter((s) => !isBusy(s, lengthOf.get(s) ?? 30, busy));
    setAvailableSlots(openSlots);
    // "Today ran out" = the day had slots, but none are left after now/booked.
    setAllSlotsPassedToday(isToday && scheduledCount > 0 && openSlots.length === 0);
  }, [formData.doctorId, formData.appointmentDate, dropdowns, availability, nowTick, activeBranchId, availableBranches, apptData, id]);

  // Check-in follows the date, and it is not merely a default: the toggle is
  // hidden for any date but today (see the render), so leaving a stale `true`
  // behind would check a patient in through a control nobody can see. Moving
  // the date off today clears it.
  useEffect(() => {
    setCheckInImmediately(formData.appointmentDate === todayLocal() && !id);
  }, [formData.appointmentDate, id]);

  // The time slot may be left out only for today (patient at the desk, token only).
  const slotOptional = formData.appointmentDate === todayLocal();

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setDirty(true);
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      // No time slot is allowed only for today: the patient is at the desk and
      // joins today's queue by token. A later day needs a time.
      const withoutTimeSlot = !formData.timeSlot;
      if (withoutTimeSlot && formData.appointmentDate !== todayLocal()) {
        toast.error("Pick a time slot - only today's booking can go without one.");
        setSaving(false);
        return;
      }
      // Combine date and time (a token-only booking is recorded now).
      const datetime = withoutTimeSlot ? new Date() : new Date(`${formData.appointmentDate}T${formData.timeSlot}:00`);

      // Block booking a past slot before the round-trip. Uses the same 2-min
      // grace as the backend guard so the client never rejects something the
      // server would accept. Only for new bookings - editing an existing (older)
      // appointment must not be blocked by its own past date.
      if (!id && !withoutTimeSlot && datetime.getTime() < Date.now() - 2 * 60 * 1000) {
        toast.error("Cannot book an appointment in the past. Please pick a future date and time.");
        setSaving(false);
        return;
      }

      const finalReason = formData.reason
        ? `[${formData.visitType}] ${formData.reason}`
        : `[${formData.visitType}]`;

      const payload = {
        patientId: formData.patientId,
        departmentId: formData.departmentId,
        doctorId: formData.doctorId,
        appointmentDate: datetime.toISOString(),
        ...(withoutTimeSlot ? { withoutTimeSlot: true } : {}),
        reason: finalReason,
        ...(followUpOf && !id ? { followUpOfAppointmentId: followUpOf } : {}),
      };

      let apptId = id;
      if (id) {
        await axiosInstance.put(`/reception/appointments/${id}`, payload);
      } else {
        const res = await axiosInstance.post("/reception/appointments", payload);
        if (res.data?.queued) {
          // No network: kept on this computer, booked when it is back; check-in and the bill follow then.
          setDirty(false);
          setSaving(false);
          if (!isEmbedded) navigate("/reception/appointments");
          return;
        }
        apptId = res.data?.data?.appointmentId;
      }
      
      if (checkInImmediately && apptId) {
        await axiosInstance.put(`/reception/appointments/${apptId}/checkin`);
      }
      
      const pName = selectedPatient ? `${selectedPatient.firstName} ${selectedPatient.lastName}` : "Patient";
      setDirty(false); // booked successfully - release the unsaved-changes guard

      if (isEmbedded && onSuccess) {
        onSuccess(apptId, pName, payload.appointmentDate);
      } else if (!id && apptId) {
        // New booking from the standalone form: open the bill (same as the
        // Front Desk Console flow) instead of jumping straight to the list.
        toast.success("Appointment booked");
        setPostBooking({ apptId, patientName: pName, apptDate: payload.appointmentDate });
        setSaving(false);
      } else {
        navigate("/reception/appointments");
      }
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Failed to save appointment"));
      setSaving(false);
    }
  };

  if (loading) return <FormSkeleton />;

  if (isError) return <Box sx={{ p: 4 }}><ErrorState message={getApiErrorMessage(error, "Failed to initialize form")} onRetry={refetch} /></Box>;

  // A doctor is offered in their home department and in any they also work in
  // (additional departments on their staff record - what specialization became).
  const filteredDoctors = (dropdowns?.doctors || []).filter((d: any) => !formData.departmentId || d.departmentId === formData.departmentId || (d.additionalDepartmentIds || []).includes(formData.departmentId));
  // Only departments that run an out-patient clinic are booked into (standard list: hasOpd).
  // The one already on an appointment being edited stays, so the field never blanks.
  const bookableDepartments = ((dropdowns?.departments || []) as BookingDepartment[]).filter((d) => d.hasOpd !== false || d.departmentId === formData.departmentId);

  // Department on the second line, and searchable by it as well as by name
  // - "who takes orthopaedics?" is as common a question at the desk as a name.
  const deptName = (id: string | null | undefined) => ((dropdowns?.departments || []) as BookingDepartment[]).find((x) => x.departmentId === id)?.departmentName || "";
  const doctorOptions = filteredDoctors.map((d: any) => ({
    value: d.doctorId,
    // Exactly the string the old MenuItem rendered - this change is about how
    // the list is navigated, not about what a doctor is called.
    label: `Dr. ${d.user?.firstName || "Unknown"} ${d.user?.lastName || ""}`.trim(),
    secondary: deptName(d.departmentId) || undefined,
    // Searchable by every department they work in, not only the one shown.
    keywords: [d.departmentId, ...(d.additionalDepartmentIds || [])].map(deptName).filter(Boolean).join(" "),
  }));

  // Local (not UTC) "today" as YYYY-MM-DD for the date picker's min. Blocks
  // selecting past dates on a new booking; when editing an already-past
  // appointment, keep its own date selectable so unrelated edits still work.
  const localTodayStr = todayLocal();
  // You cannot walk a patient to the desk for a date that has not arrived, so
  // the live-queue toggle only makes sense for a booking made for today.
  const bookingForToday = formData.appointmentDate === localTodayStr;
  const minApptDate = id && formData.appointmentDate && formData.appointmentDate < localTodayStr
    ? formData.appointmentDate
    : localTodayStr;

  return (
    <Box sx={{ maxWidth: isEmbedded ? "100%" : 800, mx: "auto", pb: isEmbedded ? 0 : 4 }}>
      {!isEmbedded && (
        <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
          <IconButton onClick={() => navigate(-1)} sx={{ color: "text.secondary", "&:hover": { color: "text.primary", bgcolor: "action.hover" } }}>
            <ArrowBackRounded />
          </IconButton>
          <Box sx={{ flex: 1 }}>
            <PageHeader title={id ? "Reschedule Appointment" : "Book New Appointment"} />
          </Box>
        </Box>
      )}
<Paper component="form" onSubmit={handleSubmit} elevation={0} sx={{ p: 4, borderRadius: 3, bgcolor: "background.paper", border: "1px solid", borderColor: "divider" }}>
        <Grid container spacing={3}>
          {followUpOf && !id && (
            <Grid size={{ xs: 12 }}>
              <Alert severity="info">Booking a follow-up visit for this patient - linked to their previous appointment.</Alert>
            </Grid>
          )}
          <Grid size={{ xs: 12 }}>
            <Autocomplete
              fullWidth
              disabled={!!id} // Can't change patient when rescheduling
              options={patientOptions}
              value={selectedPatient}
              loading={patientsLoading}
              filterOptions={(x) => x} // server already filtered; don't re-filter client-side
              isOptionEqualToValue={(opt, val) => opt.patientId === val?.patientId}
              getOptionLabel={(p: any) => (p ? `${p.firstName} ${p.lastName} - UHID: ${p.uhidNumber} - Ph: ${p.phone}` : "")}
              onInputChange={(_e, val, reason) => { if (reason === "input") setPatientQuery(val); }}
              onChange={(_e, val: any) => {
                setDirty(true);
                setSelectedPatient(val);
                setFormData(prev => ({ ...prev, patientId: val?.patientId || "" }));
              }}
              noOptionsText={debouncedPatientQuery.trim().length < 2 ? "Type at least 2 characters to search…" : (
                <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
                  <span>No matching patients</span>
                  {/* preventDefault keeps focus in the box so the list stays open for the click. */}
                  <Button size="small" variant="outlined" startIcon={<PersonAddRounded />}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setRegisterOpen(true)}
                    sx={{ textTransform: "none", whiteSpace: "nowrap" }}>
                    Register new patient
                  </Button>
                </Box>
              )}
              renderInput={(params) => (
                <TextField
                  {...params}
                  required
                  label="Select Patient"
                  placeholder="Search by name, UHID, or phone"
                  sx={{ "& .MuiInputBase-root": { color: "text.primary" }, "& .MuiInputLabel-root": { color: "text.secondary" } }}
                />
              )}
            />
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            <TextField
              select fullWidth
              label="Department (Optional Filter)" name="departmentId"
              value={formData.departmentId || ""} onChange={handleChange}
              sx={{ "& .MuiInputBase-root": { color: "text.primary" }, "& .MuiInputLabel-root": { color: "text.secondary" } }}
            >
              <MenuItem value="">All Departments</MenuItem>
              {bookableDepartments.map((d: any) => (
                <MenuItem key={d.departmentId} value={d.departmentId}>{d.departmentName}</MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            {/* Searchable: a hospital with sixty doctors gave one unscrollable
                menu covering the form, with no way to type at it. Same field,
                same handleChange. */}
            <SearchableSelect
              label="Doctor" name="doctorId" required
              value={formData.doctorId || ""} onChange={handleChange}
              placeholder="Select a Doctor"
              searchPlaceholder="Search doctors…"
              options={doctorOptions}
              sx={{ "& .MuiInputBase-root": { color: "text.primary" }, "& .MuiInputLabel-root": { color: "text.secondary" } }}
            />
          </Grid>
          {availability?.onLeave && (
            <Grid size={{ xs: 12 }}>
              <Alert severity="warning">
                {availability.leaveReason
                  ? `This doctor is on leave on the selected date (${availability.leaveReason}). Choose another date or doctor.`
                  : "This doctor is on leave on the selected date. Choose another date or doctor."}
              </Alert>
            </Grid>
          )}
          <Grid size={{ xs: 12, md: 6 }}>
            <TextField
              fullWidth required type="date"
              label="Appointment Date" name="appointmentDate"
              InputLabelProps={{ shrink: true }}
              inputProps={{ min: minApptDate }}
              value={formData.appointmentDate} onChange={handleChange}
              sx={{ "& .MuiInputBase-root": { color: "text.primary" }, "& .MuiInputLabel-root": { color: "text.secondary" } }}
            />
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            <TextField
              select fullWidth
              // Optional for today (token only, the patient is here); a later day needs a time.
              required={!slotOptional}
              label="Time Slot" name="timeSlot"
              value={formData.timeSlot || ""} onChange={handleChange}
              disabled={!formData.appointmentDate || !formData.doctorId || !!availability?.onLeave}
              error={!!availability?.onLeave}
              slotProps={{ select: { displayEmpty: slotOptional }, inputLabel: slotOptional ? { shrink: true } : undefined }}
              helperText={
                availability?.onLeave
                  ? "Doctor is on leave on this date - pick another date or doctor."
                  : (formData.doctorId && formData.appointmentDate && availableSlots.length === 0
                      ? (elsewhereNote
                          ? `The doctor is not at this branch on this day - they are at ${elsewhereNote}.`
                          : allSlotsPassedToday
                          ? "Today's slots are all past or booked - book with no time slot to add the patient to today's queue."
                          : slotOptional
                          ? "No open slots - book with no time slot to add the patient to today's queue."
                          : "No open slots for this doctor on this date.")
                      : (slotOptional ? "Optional today - leave as No time slot for a patient who is here now." : ""))
              }
              sx={{ "& .MuiInputBase-root": { color: "text.primary" }, "& .MuiInputLabel-root": { color: "text.secondary" } }}
            >
              {slotOptional
                ? <MenuItem value="">No time slot (today's queue, token only)</MenuItem>
                : <MenuItem value="" disabled>Select a Time Slot</MenuItem>}
              {/* Keep the currently-selected slot visible even if it's off-grid (e.g. an existing appointment being edited). */}
              {(formData.timeSlot && !availableSlots.includes(formData.timeSlot)
                ? [formData.timeSlot, ...availableSlots]
                : availableSlots
              ).map(slot => (
                <MenuItem key={slot} value={slot}>{fmt12h(slot)}</MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid size={{ xs: 12, md: 4 }}>
            <TextField
              select fullWidth required
              label="Visit Type" name="visitType"
              value={formData.visitType} onChange={handleChange}
              sx={{ "& .MuiInputBase-root": { color: "text.primary" }, "& .MuiInputLabel-root": { color: "text.secondary" } }}
            >
              <MenuItem value="Standard Visit">Standard Visit</MenuItem>
              <MenuItem value="Follow-up">Follow-up</MenuItem>
              <MenuItem value="Urgent" sx={{ color: SEMANTIC.danger, fontWeight: 600 }}>Urgent / Emergency</MenuItem>
            </TextField>
          </Grid>
          <Grid size={{ xs: 12, md: 8 }}>
            <TextField
              fullWidth
              label="Additional Notes (Optional)" name="reason"
              value={formData.reason} onChange={handleChange}
              placeholder="Symptoms, specific requests, etc."
              sx={{ "& .MuiInputBase-root": { color: "text.primary" }, "& .MuiInputLabel-root": { color: "text.secondary" } }}
            />
          </Grid>
          <Grid size={{ xs: 12 }} sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mt: 2 }}>
            {/* Only for a booking made for today - nobody is standing at the
                desk for a date that has not arrived. Offered on every date, it
                put patients into TODAY's live queue for next week's
                appointment, where the doctor saw them among the people actually
                waiting. The empty Box keeps the buttons on the right; this row
                is space-between. */}
            {bookingForToday ? (
              <FormControlLabel
                control={
                  <Switch
                    checked={checkInImmediately}
                    onChange={(e) => setCheckInImmediately(e.target.checked)}
                    sx={{
                      "& .MuiSwitch-switchBase.Mui-checked": { color: "primary.main" },
                      "& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track": { bgcolor: "primary.main" }
                    }}
                  />
                }
                label={<Typography variant="body2" sx={{ color: "text.primary", fontWeight: 600 }}>Check-In Immediately (Live Queue)</Typography>}
              />
            ) : (
              <Box />
            )}
            <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 0.5 }}>
              <Box sx={{ display: "flex", gap: 2 }}>
                <Button variant="outlined" onClick={() => { if (isEmbedded && onCancel) onCancel(); else navigate(-1); }} sx={{ color: "text.secondary", borderColor: "divider", textTransform: "none" }}>
                  Cancel
                </Button>
                <Button type="submit" variant="contained" disabled={saving || !formData.patientId} startIcon={saving ? <HeartbeatLoader size={22} /> : <SaveRounded />} sx={{ bgcolor: "primary.main", textTransform: "none", fontWeight: 600 }}>
                  {id ? "Update Appointment" : "Confirm Booking"}
                </Button>
              </Box>
              {/* Say why the button is grey instead of leaving the desk to guess. */}
              {missingForBooking.length > 0 && (
                <Typography variant="caption" sx={{ color: "text.secondary" }}>
                  Still needed: {missingForBooking.join(", ")}
                </Typography>
              )}
            </Box>
          </Grid>
        </Grid>
      </Paper>

      {/* Same quick registration as the Front Desk Console; the new patient is
          then picked here (the patientId effect loads their name). */}
      <Dialog open={registerOpen} onClose={() => setRegisterOpen(false)} maxWidth="md" fullWidth>
        <DialogTitle sx={{ fontWeight: 700 }}>Register new patient</DialogTitle>
        <DialogContent dividers>
          {registerOpen && (
            <PatientForm
              isModal
              onSuccess={(patientId: string) => {
                setRegisterOpen(false);
                if (!patientId) return;
                setDirty(true);
                setFormData((prev) => ({ ...prev, patientId }));
              }}
              onCancel={() => setRegisterOpen(false)}
            />
          )}
        </DialogContent>
      </Dialog>

      {postBooking && (
        <BillingModal
          open
          onClose={() => { setPostBooking(null); navigate("/reception/appointments"); }}
          appointmentId={postBooking.apptId || ""}
          patientName={postBooking.patientName}
          appointmentDate={postBooking.apptDate}
        />
      )}
    </Box>
  );
}
