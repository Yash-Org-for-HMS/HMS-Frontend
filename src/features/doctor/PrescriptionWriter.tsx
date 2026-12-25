import { SEMANTIC, BRAND } from "@/styles/accents";
import { useAskReason } from "@/providers/ConfirmContext";
import { withConsultReason, ReasonCancelled } from "./withConsultReason";
import type { PrescribableMedicine, PrescriptionItem } from "@/types";
import { getApiErrorMessage } from "@/utils/apiError";
import { useState, useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Box, Typography, Button, TextField, IconButton, Autocomplete, MenuItem,
  Paper, Alert, Table, TableBody, TableCell, TableHead, TableRow, Switch, FormControlLabel, Chip
} from "@mui/material";
import { DeleteRounded, SaveRounded, AddRounded, PrintRounded, ReplayRounded, WarningAmberRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import ErrorState from "@/components/ErrorState";
import Mascot from "@/components/Mascot";
import FormSkeleton from "@/components/skeletons/FormSkeleton";
import { useToast } from "@/providers/ToastContext";
import { useEnabledModules } from "@/hooks/useEnabledModules";
import { useHospitalAuth } from "@/providers/HospitalAuthContext";
import { assetUrl } from "@/utils/assetUrl";
import DoseCalculator from "@/components/doctor/DoseCalculator";
import HeartbeatLoader from "@/components/HeartbeatLoader";
import { useLetterhead, letterheadAddress } from "@/hooks/useLetterhead";
import { stripHtml } from "@/utils/format";

const DOCTOR_BLUE = BRAND.action;

interface PatientPrintInfo {
  name?: string;
  uhid?: string | null;
  age?: number | null;
  gender?: string | null;
}

interface PrescriptionWriterProps {
  consultationId?: string | null;
  patientId?: string;
  patientAllergies?: string[];
  patientInfo?: PatientPrintInfo;
  patientWeightKg?: number | null;
  diagnosis?: string;
  /** What the patient came with (SOAP "Subjective"), printed as "Complaints". */
  complaints?: string;
  /** This visit's vitals, printed in one line under the patient. */
  vitals?: {
    bpSystolic?: number | null; bpDiastolic?: number | null; pulseRate?: number | null;
    temperatureC?: number | null; oxygenSaturation?: number | null; weightKg?: number | null;
  } | null;
  onRequireSave: () => Promise<string | undefined>;
  /** Told what is on screen but not saved (null = nothing), so the visit is not completed without it. */
  onUnsavedChange?: (label: string | null) => void;
}

// Dosage strength units the doctor can pick (instead of typing the unit by hand).
const DOSE_UNITS = ["mg", "mcg", "g", "ml", "IU", "drops", "%", "units", "puff", "tsp"];

// What the quantity is counted in, read off the medicine's name - the catalogue
// has no dosage-form field. Every line used to say "Tab", syrups and sachets too.
function packUnitOf(name: string): string {
  const n = name.toLowerCase();
  if (/\b(tab|tablet|tablets)\b/.test(n)) return "Tab";
  if (/\b(cap|capsule|capsules)\b/.test(n)) return "Cap";
  if (/\b(syrup|suspension|susp|liquid|solution|drop|drops)\b/.test(n)) return "Bottle";
  if (/\b(sachet|sachets|powder)\b/.test(n)) return "Sachet";
  if (/\b(inj|injection|vial|amp|ampoule)\b/.test(n)) return "Vial";
  if (/\b(cream|ointment|gel|lotion)\b/.test(n)) return "Tube";
  if (/\b(inhaler|rotacap|respule)\b/.test(n)) return "Inhaler";
  return "Unit";
}

// Frequency shorthand → doses/day + a human meaning. Lets the doctor type any
// standard format (OD, BD, TDS, Q8H, 1-0-1, …) and still get the quantity
// auto-calculated. Anything not recognised is still accepted verbatim; only the
// auto-quantity is skipped for it.
const FREQ_INFO: Record<string, { perDay: number; desc: string }> = {
  OD: { perDay: 1, desc: "Once a day" },
  QD: { perDay: 1, desc: "Once a day" },
  BD: { perDay: 2, desc: "Twice a day" },
  BID: { perDay: 2, desc: "Twice a day" },
  TDS: { perDay: 3, desc: "Three times a day" },
  TID: { perDay: 3, desc: "Three times a day" },
  QID: { perDay: 4, desc: "Four times a day" },
  QDS: { perDay: 4, desc: "Four times a day" },
  HS: { perDay: 1, desc: "At bedtime" },
  OM: { perDay: 1, desc: "In the morning" },
  ON: { perDay: 1, desc: "At night" },
  Q6H: { perDay: 4, desc: "Every 6 hours" },
  Q8H: { perDay: 3, desc: "Every 8 hours" },
  Q12H: { perDay: 2, desc: "Every 12 hours" },
  SOS: { perDay: 0, desc: "Only when required" },
  PRN: { perDay: 0, desc: "As needed" },
  STAT: { perDay: 0, desc: "Immediately, once" },
};

// Suggested formats offered in the dropdown (the field still accepts free text).
const FREQ_OPTIONS = [
  "1-0-1", "1-1-1", "1-0-0", "0-0-1", "0-1-0", "1-1-0", "0-1-1",
  "OD", "BD", "TDS", "QID", "HS", "OM", "ON", "Q6H", "Q8H", "Q12H", "SOS", "PRN", "STAT",
];

// Doses per day for the quantity calc. Handles numeric dosing (1-0-1, 1+1),
// known abbreviations, and "Qn H" (every n hours). Returns 0 when unknown or
// as-needed, so we don't guess a quantity.
function dosesPerDay(freq: string): number {
  const f = freq.trim().toUpperCase();
  if (!f) return 0;
  if (/^[\d\s.+-]+$/.test(f)) {
    return f.split(/[-+]/).reduce((sum, p) => sum + (Number(p) || 0), 0);
  }
  if (FREQ_INFO[f]) return FREQ_INFO[f].perDay;
  const q = f.match(/^Q\s*(\d+)\s*H$/);
  if (q) { const h = Number(q[1]); return h > 0 ? 24 / h : 0; }
  return 0;
}

// One-line meaning for the dropdown options.
function describeFreq(freq: string): string {
  const f = freq.trim().toUpperCase();
  if (FREQ_INFO[f]) return FREQ_INFO[f].desc;
  const per = dosesPerDay(freq);
  return per > 0 ? `${Math.round(per * 100) / 100}/day` : "";
}

export default function PrescriptionWriter({ consultationId, patientId, patientAllergies = [], patientInfo, patientWeightKg, diagnosis, complaints, vitals, onRequireSave, onUnsavedChange }: PrescriptionWriterProps) {
  const [saving, setSaving] = useState(false);
  const [repeating, setRepeating] = useState(false);
  const toast = useToast();
  const askReason = useAskReason();
  const { hospital, user } = useHospitalAuth();
  // The branch being worked at, not the login's home branch.
  const letterhead = useLetterhead();
  const [specialInstructions, setSpecialInstructions] = useState("");
  const [items, setItems] = useState<any[]>([]);
  const [dispensingStatus, setDispensingStatus] = useState<string | null>(null);
  // Without the Pharmacy module there's no in-house dispensing - every Rx is
  // "buy outside" (a clinical record). The API also skips the pharmacy dispatch.
  const { isModuleEnabled } = useEnabledModules();
  const pharmacyEnabled = isModuleEnabled("Pharmacy");
  const [bulkBuyOutside, setBulkBuyOutside] = useState(false);

  // Check what is on the prescription against the patient's recorded allergies.
  // Keyed on the medicines currently listed, so the warning appears as the
  // doctor builds the Rx rather than after saving it, which is the only point
  // at which it can change a decision.
  const medicineKey = items.map((i) => `${i.medicineId || ""}:${i.genericName || ""}`).join("|");
  const { data: allergyRaw } = useQuery({
    queryKey: ["allergy-check", patientId, medicineKey],
    enabled: !!patientId && items.length > 0,
    queryFn: async () =>
      (await axiosInstance.post(`/doctor/patients/${patientId}/allergy-check`, {
        medicines: items.map((i) => ({ medicineId: i.medicineId, medicineName: i.medicineName, genericName: i.genericName })),
      })).data.data,
  });
  const allergyCheck = useMemo(() => {
    const byMedicine: Record<string, { salt: string; allergen: string; severity: string | null; reaction: string | null }[]> =
      allergyRaw?.byMedicine ?? {};
    const warnings = Object.entries(byMedicine).flatMap(([id, ws]) => {
      const item = items.find((i) => (i.medicineId || i.medicineName || "") === id);
      return ws.map((w) => ({ ...w, medicineName: item?.medicineName || id }));
    });
    return { warnings, uncheckedFreeTextCount: allergyRaw?.uncheckedFreeTextCount ?? 0, clashIds: new Set(Object.keys(byMedicine)) };
  }, [allergyRaw, items]);
  const clashes = (item: { medicineId?: string | null; medicineName?: string | null }) => allergyCheck.clashIds.has(item.medicineId || item.medicineName || "");
  const setOverrideReason = (index: number, value: string) => setItems(items.map((it, i) => (i === index ? { ...it, allergyOverrideReason: value } : it)));

  // Autocomplete state
  const [medicineQuery, setMedicineQuery] = useState("");
  const [medicineOptions, setMedicineOptions] = useState<PrescribableMedicine[]>([]);
  const [medicineLoading, setMedicineLoading] = useState(false);
  // freeSolo: the Autocomplete hands back a raw string when the doctor types a
  // medicine that is not in the catalog. handleAddItem already branches on that
  // (isCustom), so the state genuinely holds either - say so rather than widen to any.
  const [selectedMedicine, setSelectedMedicine] = useState<PrescribableMedicine | string | null>(null);

  // A medicine picked off the list came FROM the catalogue, so the catalogue
  // plainly has it. A raw string did not, and still counts as no match.
  const pickedFromCatalogue = !!selectedMedicine && typeof selectedMedicine !== "string";

  // A doctor at a new hospital types a drug name and, with an empty catalogue,
  // sees NOTHING happen - freeSolo suppresses the no-options popper, so the
  // empty state written above never rendered. Silence reads as "the search is
  // broken", when in fact a custom name is prescribable; this says so.
  const noMedicineMatches = !pickedFromCatalogue
    && medicineQuery.trim().length >= 2 && !medicineLoading && medicineOptions.length === 0;

  // New item state - dosage is entered as a numeric value + a unit picked from a
  // dropdown (no more typing "mg" by hand), then combined into "500 mg" on save.
  const [doseValue, setDoseValue] = useState("");
  const [doseUnit, setDoseUnit] = useState("mg");
  const dosage = doseValue.trim() ? `${doseValue.trim()} ${doseUnit}` : "";
  const [frequency, setFrequency] = useState("1-0-1");
  const [durationDays, setDurationDays] = useState<number | "">("");
  const [quantity, setQuantity] = useState<number | "">("");
  const [manualQuantity, setManualQuantity] = useState(false);
  // A quantity far beyond the course, kept on a second Add press (a typo like 1010 for 10 is caught).
  const [bigQtyConfirmed, setBigQtyConfirmed] = useState<number | null>(null);

  useEffect(() => {
    if (!manualQuantity && frequency && durationDays && typeof durationDays === "number") {
      // Understands numeric dosing (1-0-1) AND shorthand (OD/BD/TDS/Q8H/…).
      const perDay = dosesPerDay(frequency);
      if (perDay > 0) {
        // Whole units: half doses (0.5-0-0) or every 36 hours round the total up.
        setQuantity(Math.ceil(perDay * durationDays - 1e-9));
      }
    }
  }, [frequency, durationDays, manualQuantity]);

  const { data: prescription, isLoading: loading, isError, error, refetch } = useQuery({
    queryKey: ["prescription", consultationId],
    queryFn: async () => (await axiosInstance.get(`/doctor/prescription/consultations/${consultationId}`)).data.data,
    enabled: !!consultationId,
  });

  // Seed the writer with the saved prescription for this consultation.
  useEffect(() => {
    if (!prescription) return;
    const data = prescription;
    setSpecialInstructions(data.specialInstructions || "");
    setItems(data.items || []);
    setDispensingStatus(data.dispensingStatus || null);

    // If all items are buyOutside, set bulk to true
    if (data.items && data.items.length > 0 && data.items.every((i: any) => i.buyOutside)) {
      setBulkBuyOutside(true);
    }
  }, [prescription]);

  // What is on screen but not saved: lines added (or changed / removed) since
  // the last save, the instructions, and a medicine typed but not added.
  type LineLike = { medicineId?: string | null; medicineName?: string | null; dosage?: string | null; frequency?: string | null; durationDays?: number | string | null; quantity?: number | string | null; buyOutside?: boolean | null };
  const lineKey = (i: LineLike) => [i.medicineId || "", (i.medicineName || "").trim(), (i.dosage || "").trim(), (i.frequency || "").trim(), Number(i.durationDays) || 0, Number(i.quantity) || 0, !!i.buyOutside].join("|");
  const unsavedLabel = useMemo(() => {
    const savedKeys = ((prescription?.items as LineLike[] | undefined) || []).map(lineKey);
    const currentKeys = items.map(lineKey);
    const savedSet = new Set(savedKeys);
    const added = currentKeys.filter((k) => !savedSet.has(k)).length;
    const listChanged = added > 0 || savedKeys.length !== currentKeys.length || savedKeys.some((k) => !currentKeys.includes(k));
    const instructionsChanged = (specialInstructions || "").trim() !== ((prescription?.specialInstructions as string) || "").trim();
    const pendingEntry = !!selectedMedicine || medicineQuery.trim().length > 0;
    const parts: string[] = [];
    if (added > 0) parts.push(`${added} medicine${added === 1 ? "" : "s"} on the prescription`);
    else if (listChanged) parts.push("changes to the prescription");
    if (instructionsChanged && !listChanged) parts.push("prescription instructions");
    if (pendingEntry) parts.push("a medicine typed but not added to the list");
    return parts.length ? parts.join(", ") : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, prescription, specialInstructions, selectedMedicine, medicineQuery]);
  useEffect(() => { onUnsavedChange?.(unsavedLabel); }, [unsavedLabel, onUnsavedChange]);
  useEffect(() => () => onUnsavedChange?.(null), [onUnsavedChange]);

  useEffect(() => {
    const delayDebounceFn = setTimeout(async () => {
      if (medicineQuery.length >= 2) {
        try {
          setMedicineLoading(true);
          const res = await axiosInstance.get(`/doctor/prescription/medicines?q=${medicineQuery}`);
          setMedicineOptions(res.data.data);
        } catch (err) {
          console.error("Failed to fetch medicines", err);
        } finally {
          setMedicineLoading(false);
        }
      } else {
        setMedicineOptions([]);
      }
    }, 500);

    return () => clearTimeout(delayDebounceFn);
  }, [medicineQuery]);

  const handleAddItem = () => {
    const finalMedicine = selectedMedicine || medicineQuery.trim();

    if (!finalMedicine || !dosage || !frequency) {
      toast.error("Please fill medicine, dosage, and frequency.");
      return;
    }

    if (!durationDays && !quantity) {
      toast.error("Please provide either duration (Days) or Quantity.");
      return;
    }

    if (Number(quantity) <= 0) {
      toast.error("Quantity must be greater than 0.");
      return;
    }

    const courseQty = typeof durationDays === "number" && durationDays > 0 ? Math.ceil(dosesPerDay(frequency) * durationDays - 1e-9) : 0;
    if (courseQty > 0 && Number(quantity) > Math.max(courseQty * 3, courseQty + 30) && bigQtyConfirmed !== Number(quantity)) {
      setBigQtyConfirmed(Number(quantity));
      toast.warning(`Quantity ${quantity} is far more than ${frequency} for ${durationDays} days needs (${courseQty}). Check it - press Add Medicine again to keep ${quantity}.`);
      return;
    }

    // Handle freeSolo custom medicine (string) vs selected object
    const isCustom = typeof finalMedicine === "string";
    const medId = isCustom ? null : finalMedicine.medicineId;
    const medName = isCustom ? finalMedicine : finalMedicine.medicineName;
    const genName = isCustom ? null : finalMedicine.genericName;

    const newItem = {
      medicineId: medId,
      medicineName: medName,
      genericName: genName,
      dosage,
      frequency,
      durationDays: Number(durationDays) || 0,
      quantity: Number(quantity) || 0,
      unit: packUnitOf(medName || ""),
      buyOutside: bulkBuyOutside
    };

    setItems([...items, newItem]);
    
    // Reset form
    setSelectedMedicine(null);
    setMedicineQuery("");
    setMedicineQuery("");
    setDoseValue("");
    setDoseUnit("mg");
    setFrequency("1-0-1");
    setDurationDays("");
    setQuantity("");
    setManualQuantity(false);
  };

  // Compares a medicine name/dosage for the duplicate check below. This was
  // being CALLED without ever being defined, so "Repeat last Rx" threw a
  // ReferenceError the moment the patient actually had a previous prescription
  // - and the catch reported it as "Failed to load the last prescription",
  // which reads as a server problem or an empty history rather than a bug.
  // Dosage is optional, hence the null guard.
  const normalize = (s?: string | null) => (s ?? "").trim().toLowerCase();

  const handleRepeatLast = async () => {
    if (!patientId) {
      toast.error("No patient context available.");
      return;
    }
    try {
      setRepeating(true);
      const res = await axiosInstance.get(`/doctor/prescription/patients/${patientId}/last`, {
        params: consultationId ? { excludeConsultationId: consultationId } : {},
      });
      const last = res.data?.data;
      if (!last || !last.items?.length) {
        toast.error("No previous prescription found for this patient.");
        return;
      }
      // Merge in, skipping medicines already on the list (same name + dosage).
      const existingKeys = new Set(items.map((i) => `${normalize(i.medicineName)}|${normalize(i.dosage)}`));
      const toAdd = last.items
        .filter((i: PrescriptionItem) => !existingKeys.has(`${normalize(i.medicineName)}|${normalize(i.dosage)}`))
        .map((i: PrescriptionItem) => ({ ...i, buyOutside: (i as { buyOutside?: boolean }).buyOutside || false }));
      if (toAdd.length === 0) {
        toast.error("All medicines from the last visit are already added.");
        return;
      }
      setItems([...items, ...toAdd]);
      if (!specialInstructions && last.specialInstructions) setSpecialInstructions(last.specialInstructions);
      const dateStr = last.prescriptionDate
        ? new Date(last.prescriptionDate).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
        : "the previous visit";
      toast.success(`Added ${toAdd.length} medicine${toAdd.length === 1 ? "" : "s"} from ${dateStr}.`);
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Failed to load the last prescription."));
    } finally {
      setRepeating(false);
    }
  };

  const handleRemoveItem = (index: number) => {
    const newItems = [...items];
    newItems.splice(index, 1);
    setItems(newItems);
  };

  const toggleBulkBuyOutside = (checked: boolean) => {
    setBulkBuyOutside(checked);
    setItems(items.map(item => ({ ...item, buyOutside: checked })));
  };

  const toggleItemBuyOutside = (index: number, checked: boolean) => {
    const newItems = [...items];
    // A copy, not the saved line itself (which would also hide the change from the unsaved check).
    newItems[index] = { ...newItems[index], buyOutside: checked };
    setItems(newItems);
    if (!checked) setBulkBuyOutside(false);
    if (checked && newItems.every(i => i.buyOutside)) setBulkBuyOutside(true);
  };

  const handleSave = async () => {
    // A medicine the patient is allergic to goes on the prescription only with a
    // reason - the server holds the same rule.
    const unexplained = items.find((i) => clashes(i) && (i.allergyOverrideReason ?? "").trim().length < 3);
    if (unexplained) {
      toast.error(`${unexplained.medicineName} clashes with a recorded allergy - remove it, or give the reason to prescribe it anyway.`);
      return;
    }
    try {
      setSaving(true);
      let targetConsultationId = consultationId;

      if (!targetConsultationId) {
        // Trigger a draft save on the parent workspace to generate consultationId
        targetConsultationId = await onRequireSave();
        if (!targetConsultationId) {
          throw new Error("Could not create consultation draft. Save failed.");
        }
      }

      await withConsultReason(askReason, (reason) => axiosInstance.post(`/doctor/prescription/consultations/${targetConsultationId}`, {
        patientId,
        specialInstructions,
        items,
        reason,
      }));

      // The server decides: a draft until the consultation is completed.
      await refetch();

      toast.success("Prescription saved successfully!");
} catch (err: unknown) {
      if (err instanceof ReasonCancelled) return;
      toast.error(getApiErrorMessage(err, (err instanceof Error && err.message) || "Failed to save prescription"));
    } finally {
      setSaving(false);
    }
  };

  // What the printout needs beyond the medicines: the prescriber's qualification
  // and registration number (required on an Indian prescription) and the
  // follow-up date. Fetched ahead so Print can open its window inside the click.
  const { data: printInfo } = useQuery<{ qualification: string | null; registrationNumber: string | null; followUpDate: string | null }>({
    queryKey: ["prescription-print-info", consultationId],
    queryFn: async () => (await axiosInstance.get(`/doctor/prescription/consultations/${consultationId}/print-info`)).data.data,
    enabled: !!consultationId,
    staleTime: 0,
  });

  const handlePrint = () => {
    // The complaints box is rich text ("<p>Fever</p><p>Cough</p>"): printed as
    // plain words, each paragraph or list item separated by a comma.
    const complaintsText = stripHtml((complaints ?? "").replace(/<\/(p|li|div)>|<br\s*\/?>/gi, ", "))
      .replace(/\s*,(\s*,)+/g, ",").replace(/\s+,/g, ",").replace(/^[\s,]+|[\s,]+$/g, "");
    // One line of this visit's vitals - only those recorded.
    const num = (x: number | null | undefined) => (x == null || Number.isNaN(Number(x)) ? null : Number(x));
    const vitalsLine = [
      num(vitals?.bpSystolic) != null && num(vitals?.bpDiastolic) != null ? `BP ${num(vitals?.bpSystolic)}/${num(vitals?.bpDiastolic)} mmHg` : null,
      num(vitals?.pulseRate) != null ? `Pulse ${num(vitals?.pulseRate)}/min` : null,
      num(vitals?.temperatureC) != null ? `Temp ${num(vitals?.temperatureC)} °C` : null,
      num(vitals?.oxygenSaturation) != null ? `SpO2 ${num(vitals?.oxygenSaturation)}%` : null,
      num(vitals?.weightKg) != null ? `Weight ${num(vitals?.weightKg)} kg` : null,
    ].filter(Boolean).join("  ·  ");
    if (items.length === 0) {
      toast.error("Add at least one medicine to print.");
      return;
    }

    const esc = (s: any) =>
      String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));

    const today = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
    const logoPath = letterhead?.logoUrl || hospital?.logoUrl;
    const logo = logoPath ? assetUrl(logoPath) : "";
    const hospitalName = letterhead?.hospitalName || hospital?.name || "Hospital";
    const headerAddress = letterheadAddress(letterhead);
    const headerPhone = letterhead?.officialPhone ? `Ph: ${letterhead.officialPhone}` : "";
    const doctorName = `Dr. ${user?.firstName || ""} ${user?.lastName || ""}`.trim();
    const doctorRole = user?.roleName || "Doctor";

    const rowsHtml = items
      .map(
        (it, i) => `
        <tr>
          <td style="padding:8px 6px;border-bottom:1px solid #e5e7eb;text-align:center;color:#64748b">${i + 1}</td>
          <td style="padding:8px 6px;border-bottom:1px solid #e5e7eb">
            <span style="font-weight:700">${esc(it.medicineName || "-")}</span>
            ${it.genericName ? `<div style="font-size:11px;color:#64748b">${esc(it.genericName)}</div>` : ""}
            ${it.buyOutside ? `<span style="display:inline-block;margin-top:2px;font-size:10px;font-weight:700;color:#b45309;background:#fef3c7;border-radius:4px;padding:1px 6px">BUY OUTSIDE</span>` : ""}
          </td>
          <td style="padding:8px 6px;border-bottom:1px solid #e5e7eb">${esc(it.dosage)}</td>
          <td style="padding:8px 6px;border-bottom:1px solid #e5e7eb">${esc(it.frequency)}</td>
          <td style="padding:8px 6px;border-bottom:1px solid #e5e7eb">${it.durationDays ? esc(it.durationDays) + " days" : "-"}</td>
          <td style="padding:8px 6px;border-bottom:1px solid #e5e7eb">${esc(it.quantity)} ${esc(it.unit || "")}</td>
        </tr>`
      )
      .join("");

    const patientBits = [
      patientInfo?.name ? `<span><b>Patient:</b> ${esc(patientInfo.name)}</span>` : "",
      patientInfo?.uhid ? `<span><b>UHID:</b> ${esc(patientInfo.uhid)}</span>` : "",
      patientInfo?.age != null ? `<span><b>Age:</b> ${esc(patientInfo.age)}y</span>` : "",
      patientInfo?.gender ? `<span><b>Sex:</b> ${esc(patientInfo.gender)}</span>` : "",
    ].filter(Boolean).join("");

    const allergyHtml = patientAllergies.length
      ? `<div style="margin-top:6px;font-size:12px;color:#b91c1c"><b>Allergies:</b> ${esc(patientAllergies.join(", "))}</div>`
      : "";

    const html = `
      <div style="max-width:760px;margin:0 auto;font-family:Inter,Arial,sans-serif;color:#0f172a">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #3b82f6;padding-bottom:12px">
          <div style="display:flex;align-items:center;gap:12px">
            ${logo ? `<img src="${esc(logo)}" alt="" style="height:48px;width:48px;object-fit:contain;border-radius:8px" />` : ""}
            <div>
              <div style="font-size:20px;font-weight:800">${esc(hospitalName)}</div>
              ${letterhead?.branchName ? `<div style="font-size:12px;font-weight:700;color:#334155">${esc(letterhead.branchName)}</div>` : ""}
              ${headerAddress || headerPhone ? `<div style="font-size:11px;color:#64748b">${esc([headerAddress, headerPhone].filter(Boolean).join("  ·  "))}</div>` : ""}
            </div>
          </div>
          <div style="text-align:right">
            <div style="font-size:13px;color:#64748b">Date</div>
            <div style="font-weight:700">${today}</div>
          </div>
        </div>

        <div style="display:flex;flex-wrap:wrap;gap:6px 20px;font-size:13px;color:#334155;margin-top:14px">
          ${patientBits}
        </div>
        ${vitalsLine ? `<div style="margin-top:8px;font-size:12.5px;color:#334155"><b>Vitals:</b> ${esc(vitalsLine)}</div>` : ""}
        ${complaintsText ? `<div style="margin-top:6px;font-size:13px"><b>Complaints:</b> ${esc(complaintsText)}</div>` : ""}
        ${diagnosis ? `<div style="margin-top:6px;font-size:13px"><b>Diagnosis:</b> ${esc(diagnosis)}</div>` : ""}
        ${allergyHtml}

        <div style="font-size:36px;font-weight:800;color:#3b82f6;margin:18px 0 4px;line-height:1">&#8478;</div>

        <table style="width:100%;border-collapse:collapse;font-size:13px">
          <thead>
            <tr style="background:#f1f5f9;text-align:left">
              <th style="padding:8px 6px;width:28px">#</th>
              <th style="padding:8px 6px">Medicine</th>
              <th style="padding:8px 6px">Dosage</th>
              <th style="padding:8px 6px">Frequency</th>
              <th style="padding:8px 6px">Duration</th>
              <th style="padding:8px 6px">Qty</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>

        ${specialInstructions
          ? `<div style="margin-top:16px;font-size:13px"><b>Advice:</b><div style="margin-top:4px;color:#334155;white-space:pre-wrap">${esc(specialInstructions)}</div></div>`
          : ""}

        ${printInfo?.followUpDate
          ? `<div style="margin-top:14px;font-size:13px"><b>Follow-up:</b> ${esc(new Date(printInfo.followUpDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }))}</div>`
          : ""}
        <div style="margin-top:48px;display:flex;justify-content:flex-end">
          <div style="text-align:center;min-width:220px">
            <div style="border-top:1px solid #94a3b8;padding-top:6px;font-weight:700">${esc(doctorName)}</div>
            <div style="font-size:12px;color:#64748b">${esc(printInfo?.qualification || doctorRole)}</div>
            ${printInfo?.registrationNumber ? `<div style="font-size:12px;color:#64748b">Reg. No. ${esc(printInfo.registrationNumber)}</div>` : ""}
          </div>
        </div>
        <div style="margin-top:24px;font-size:10px;color:#94a3b8;text-align:center;border-top:1px dashed #cbd5e1;padding-top:8px">
          This prescription is not valid without the doctor's signature. Generated by ${esc(letterhead?.hospitalName || hospital?.name || "HMS")}.
        </div>
      </div>`;

    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    Object.assign(iframe.style, { position: "fixed", right: "0", bottom: "0", width: "0", height: "0", border: "0" });
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (!doc) { document.body.removeChild(iframe); return; }
    doc.open();
    doc.write(
      `<!doctype html><html><head><title>Prescription</title>` +
      `<style>@page{margin:14mm} body{margin:0;padding:16px;font-family:Inter,Arial,sans-serif;}</style>` +
      `</head><body>${html}</body></html>`
    );
    doc.close();
    const win = iframe.contentWindow!;
    const cleanup = () => { if (iframe.parentNode) document.body.removeChild(iframe); };
    win.onafterprint = cleanup;
    setTimeout(() => { win.focus(); win.print(); setTimeout(cleanup, 1000); }, 300);
  };

  if (loading) {
    return <FormSkeleton header={false} />;
  }

  if (isError) {
    return <Box sx={{ p: 4 }}><ErrorState message={getApiErrorMessage(error, "Failed to load prescription")} onRetry={refetch} /></Box>;
  }

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
      {/* Toolbar: recorded allergies + repeat-last shortcut */}
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 1 }}>
        <Box>
          {patientAllergies.length > 0 ? (
            <Typography variant="caption" sx={{ color: SEMANTIC.danger, fontWeight: 700, display: "flex", alignItems: "center", gap: 0.5 }}>
              <WarningAmberRounded sx={{ fontSize: 16 }} /> Known allergies: {patientAllergies.join(", ")}
            </Typography>
          ) : (
            <Typography variant="caption" sx={{ color: "text.secondary" }}>No recorded allergies</Typography>
          )}
        </Box>
        <Button
          size="small"
          variant="outlined"
          startIcon={repeating ? <HeartbeatLoader size={22} /> : <ReplayRounded />}
          onClick={handleRepeatLast}
          disabled={repeating || dispensingStatus === "dispensed"}
          sx={{ textTransform: "none", fontWeight: 600 }}
        >
          Repeat last Rx
        </Button>
      </Box>

{dispensingStatus && (
        <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
          <Typography variant="subtitle2" fontWeight={700}>Status:</Typography>
          {dispensingStatus === "draft" && <Chip label="Draft - goes to the pharmacy when you complete the consultation" size="small" />}
          {dispensingStatus === "pending" && <Chip label="Sent to Pharmacy" color="warning" size="small" />}
          {dispensingStatus === "dispensed" && <Chip label="Dispensed" color="success" size="small" />}
          {dispensingStatus === "external" && <Chip label="Buy Outside (External)" color="default" size="small" />}
        </Box>
      )}

      {dispensingStatus === "dispensed" && (
        <Box sx={{ bgcolor: "rgba(16,185,129,0.06)", border: "1px solid rgba(16,185,129,0.25)", borderRadius: 2, p: 1 }}>
          <Mascot pose="nice-work" title="Dispensed!" subtitle="This prescription has been filled by the pharmacy." size={110} />
        </Box>
      )}

      <Paper variant="outlined" sx={{ p: 2, borderRadius: 2, borderColor: "divider" }}>
        <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 2 }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>Add Medicine</Typography>
          {/* The in-house / buy-outside choice only matters when there's a Pharmacy. */}
          {pharmacyEnabled && (
            <FormControlLabel
              control={<Switch checked={bulkBuyOutside} onChange={(e) => toggleBulkBuyOutside(e.target.checked)} color="primary" />}
              label={<Typography variant="body2" fontWeight={600} color={bulkBuyOutside ? "primary.main" : "text.secondary"}>Buy Outside (All items)</Typography>}
            />
          )}
        </Box>
        <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <Autocomplete
            freeSolo
            options={medicineOptions}
            getOptionLabel={(option) => {
               if (typeof option === "string") return option;
               let label = option.medicineName || "Unknown Brand";
               if (option.genericName) label += ` (${option.genericName})`;
               return label;
            }}
            loading={medicineLoading}
            /* No noOptionsText here: MUI does not render the no-options popper
               at all when freeSolo is set, so one was written and never seen.
               The guidance is helper text under the field instead. */
            value={selectedMedicine}
            /* Only what the doctor TYPED may drive the search. On reason
               "reset" MUI writes the chosen option's own label back into the
               input - "Telma 40 (Telmisartan 40 mg Tablet)" - and that
               composite string matches neither medicineName nor genericName,
               which are searched separately with `contains`. So picking a
               medicine re-ran the search against a string nothing could match,
               got zero rows back, and the field announced that the catalogue
               had nothing - about a medicine just picked out of it. */
            onInputChange={(e, newInputValue, reason) => {
              if (reason === "input") {
                setMedicineQuery(newInputValue);
                /* Typing over a chosen medicine abandons it. MUI keeps `value`
                   as you type, so the field could read one drug while state
                   still held the object for another - and handleAddItem takes
                   selectedMedicine first, prescribing the one no longer on
                   screen. On a prescription that is not a cosmetic bug. */
                if (selectedMedicine) setSelectedMedicine(null);
              } else if (reason === "clear") {
                setMedicineQuery("");
              }
            }}
            onChange={(e, newValue) => setSelectedMedicine(newValue)}
            renderOption={(props, option) => (
              <Box component="li" {...props} sx={{ display: "flex", justifyContent: "space-between", width: "100%" }}>
                <Box>
                  <Typography variant="body2">{option.medicineName} <Typography component="span" variant="caption" color="text.secondary">({option.genericName})</Typography></Typography>
                </Box>
                {option.inStock <= 0 ? (
                  <Typography variant="caption" color="error" fontWeight={700}>[OUT OF STOCK]</Typography>
                ) : (
                  <Typography variant="caption" color="success.main">Stock: {option.inStock}</Typography>
                )}
              </Box>
            )}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Search Medicine or Type Custom"
                placeholder="e.g. Paracetamol"
                size="small"
                helperText={noMedicineMatches
                  ? "Nothing in the medicine catalogue matches. You can still prescribe this by name - type it and press Add Medicine."
                  : " "}
                InputProps={{
                  ...params.InputProps,
                  endAdornment: (
                    <>
                      {medicineLoading ? <HeartbeatLoader size={22} /> : null}
                      {params.InputProps.endAdornment}
                    </>
                  ),
                }}
              />
            )}
          />
          <Box sx={{ display: "flex", gap: 1 }}>
            <TextField
              sx={{ flex: 1 }} size="small" label="Dose" placeholder="e.g. 500"
              value={doseValue} onChange={e => setDoseValue(e.target.value)}
              InputProps={{
                endAdornment: (
                  <DoseCalculator
                    ageYears={patientInfo?.age ?? null}
                    weightKg={patientWeightKg ?? null}
                    onApply={(mg) => { setDoseValue(String(mg)); setDoseUnit("mg"); }}
                  />
                ),
              }}
            />
            <TextField
              select size="small" label="Unit" value={doseUnit}
              onChange={e => setDoseUnit(e.target.value)}
              sx={{ width: 110 }}
            >
              {DOSE_UNITS.map(u => <MenuItem key={u} value={u}>{u}</MenuItem>)}
            </TextField>
          </Box>
          <Autocomplete
            freeSolo fullWidth size="small"
            options={FREQ_OPTIONS}
            inputValue={frequency}
            onInputChange={(_, v) => setFrequency(v)}
            renderOption={(props, opt) => {
              const desc = describeFreq(opt);
              return (
                <li {...props}>
                  <Box sx={{ display: "flex", justifyContent: "space-between", width: "100%", gap: 1 }}>
                    <Typography component="span" sx={{ fontWeight: 600 }}>{opt}</Typography>
                    {desc && <Typography component="span" variant="caption" sx={{ color: "text.secondary" }}>{desc}</Typography>}
                  </Box>
                </li>
              );
            }}
            renderInput={(params) => (
              <TextField {...params} label="Frequency" placeholder="e.g. 1-0-1, BD, TDS…"
                helperText={frequency && describeFreq(frequency) ? describeFreq(frequency) : " "} />
            )}
          />
          <TextField 
            fullWidth size="small" label="Days" type="number" 
            value={durationDays} onChange={e => {
              setDurationDays(e.target.value === "" ? "" : Number(e.target.value));
              setManualQuantity(false); // reset manual flag if they change days
            }} 
          />
          <TextField 
            fullWidth size="small" label="Qty" type="number" 
            value={quantity} onChange={e => {
              setQuantity(e.target.value === "" ? "" : Number(e.target.value));
              setManualQuantity(true); // flag that user manually overrode quantity
            }}
                inputProps={{ min: 1, max: 100000 }}
              />
          <Button 
            fullWidth variant="contained" 
            startIcon={<AddRounded />}
            sx={{ bgcolor: DOCTOR_BLUE }} 
            onClick={handleAddItem}
          >
            Add Medicine
          </Button>
        </Box>
      </Paper>

      {/* Allergy clashes on what is currently on the prescription. Overriding is
          a clinical judgement, so it is allowed - with the reason written on the
          line (below) - and it names the exact salt so the doctor can weigh it. */}
      {allergyCheck.warnings.length > 0 && (
        <Alert severity="error" icon={<WarningAmberRounded />} sx={{ borderRadius: 2 }}>
          <Typography variant="subtitle2" fontWeight={800} sx={{ mb: 0.5 }}>
            Allergy warning - this patient is recorded as allergic to a salt in {allergyCheck.warnings.length === 1 ? "this medicine" : "these medicines"}
          </Typography>
          {allergyCheck.warnings.map((w, i) => (
            <Typography key={i} variant="body2">
              <b>{w.medicineName}</b> contains <b>{w.salt}</b> - recorded allergy: {w.allergen}
              {w.severity ? ` (${w.severity})` : ""}{w.reaction ? `, reaction: ${w.reaction}` : ""}
            </Typography>
          ))}
        </Alert>
      )}
      {allergyCheck.uncheckedFreeTextCount > 0 && (
        <Alert severity="info" sx={{ borderRadius: 2 }}>
          {allergyCheck.uncheckedFreeTextCount} recorded {allergyCheck.uncheckedFreeTextCount === 1 ? "allergy was" : "allergies were"} entered
          as free text and could not be checked automatically - review them before prescribing.
        </Alert>
      )}

      {items.length > 0 && (
        <Paper variant="outlined" sx={{ borderRadius: 2, overflowX: "auto" }}>
          <Table size="small">
            <TableHead sx={{ bgcolor: "background.default" }}>
              <TableRow>
                <TableCell>Medicine</TableCell>
                <TableCell>Dosage</TableCell>
                <TableCell>Frequency</TableCell>
                <TableCell>Days</TableCell>
                <TableCell>Qty</TableCell>
                <TableCell align="center">Buy Outside</TableCell>
                <TableCell align="center">Action</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((item, index) => (
                <TableRow key={index} sx={{ opacity: item.buyOutside ? 0.7 : 1, bgcolor: clashes(item) ? "rgba(239,68,68,0.06)" : undefined }}>
                  <TableCell>
                    <Box>
                      <Typography variant="body2" fontWeight={600}>{item.medicineName || "Custom"}</Typography>
                      {item.genericName && <Typography variant="caption" color="text.secondary">{item.genericName}</Typography>}
                      {clashes(item) && (
                        <TextField
                          size="small" fullWidth required sx={{ mt: 1, minWidth: 220 }}
                          label="Reason to prescribe anyway"
                          placeholder="e.g. Tolerated before, allergy doubtful"
                          value={item.allergyOverrideReason ?? ""}
                          onChange={(e) => setOverrideReason(index, e.target.value)}
                          error={(item.allergyOverrideReason ?? "").trim().length < 3}
                        />
                      )}
                    </Box>
                  </TableCell>
                  <TableCell>{item.dosage}</TableCell>
                  <TableCell>{item.frequency}</TableCell>
                  <TableCell>{item.durationDays}</TableCell>
                  <TableCell>{item.quantity} {item.unit}</TableCell>
                  <TableCell align="center">
                    <Switch 
                      size="small" 
                      checked={item.buyOutside || false} 
                      onChange={(e) => toggleItemBuyOutside(index, e.target.checked)} 
                    />
                  </TableCell>
                  <TableCell align="center">
                    <IconButton size="small" color="error" onClick={() => handleRemoveItem(index)}>
                      <DeleteRounded fontSize="small" />
                    </IconButton>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Paper>
      )}

      <Box>
        <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>Special Instructions</Typography>
        <TextField
          fullWidth multiline rows={3}
          placeholder="Take medicine after meals, avoid cold water..."
          value={specialInstructions}
          onChange={(e) => setSpecialInstructions(e.target.value)}
        />
      </Box>

      <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 2, mt: 2 }}>
        <Button 
          variant="outlined" 
          startIcon={<PrintRounded />}
          onClick={handlePrint}
        >
          Print
        </Button>
        <Button 
          variant="contained" 
          startIcon={saving ? <HeartbeatLoader size={22} /> : <SaveRounded />}
          sx={{ bgcolor: DOCTOR_BLUE }}
          onClick={handleSave}
          disabled={saving}
        >
          Save Prescription
        </Button>
      </Box>
    </Box>
  );
}
