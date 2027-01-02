import type { Money } from "@/types";

/**
 * Response shapes for the IPD screens, mirrored from
 * backend/src/modules/ipd/admissions.service.ts.
 *
 * Money is `Money` (decimal string | number) wherever a Prisma Decimal passes
 * through - Number() it before arithmetic.
 */

/** Bed, room and ward resolved into one label for display. */
export interface BedRef {
  bedNumber?: string | null;
  bedType?: string | null;
  dailyCharge?: Money | null;
  roomNumber?: string | null;
  wardName?: string | null;
  /** "Ward · Room · Bed 3" - what the list and the bill both print. */
  label?: string | null;
}

/**
 * One row of GET /ipd/admissions: the Admission spread whole, plus the patient,
 * doctor and bed resolved and the deposit balance summed.
 */
export interface AdmissionRow {
  admissionId: string;
  hospitalId: string;
  branchId?: string | null;
  patientId?: string | null;
  doctorId?: string | null;
  bedId?: string | null;
  admissionNumber?: string | null;
  admittingDiagnosis?: string | null;
  reason?: string | null;
  notes?: string | null;
  admissionDate?: string | null;
  dischargeDate?: string | null;
  dischargeSummary?: string | null;
  /** "TRANSFERRED" when the stay went on at another branch (history: none are made now). */
  dischargeDisposition?: string | null;
  /** For a stay opened by an older branch transfer: the stay it came from. */
  transferredFromAdmissionId?: string | null;
  /** Why a leftover advance was kept at discharge. Null = nobody said. */
  advanceHoldReason?: string | null;
  status: string;
  patientName: string;
  uhid: string;
  /** CASH | INSURANCE | CORPORATE | GOVT_SCHEME - which bed tariff prices the stay. */
  payerType?: string | null;
  /** Set when the room is above the policy's room-rent limit on the stay's claim. */
  roomOverLimit?: { limit: number; rent: number; over: number; roomClassName: string | null } | null;
  /** Set once discharge has been started (the bed reads "discharge initiated"). */
  dischargeInitiatedAt?: string | null;
  doctorName?: string | null;
  bed?: BedRef | null;
  /** Whole days of stay so far, or null before admission. */
  days?: number | null;
  /** COLLECTED − APPLIED − REFUNDED. Positive on a closed admission = owed back. */
  depositBalance: Money;
  /** Refund requests still waiting on an admin (the money is still held). */
  refundPending?: Money;
}

/** One bed the patient occupied, and what it costs - the discharge bill's basis. */
export interface BedSegment {
  bedId?: string | null;
  /** A critical-care ward (ICU and the like): its room rent never takes GST. */
  critical?: boolean;
  label: string;
  dailyCharge: Money;
  from: string;
  to: string;
  /** Units billed on this bed, in `unit` (days unless the ward bills otherwise). */
  days: number;
  /** The ward's billing unit; null when its bed time is part of a procedure or package. */
  unit?: "day" | "hour" | "session" | "visit" | null;
  billingMode?: string;
  amount: Money;
  /** Nursing charge for this bed's days, from the bed tariff (0 without one). */
  nursingAmount?: Money;
  /** Runs of days at one rate - more than one when a tariff changed mid-stay. */
  runs?: { rent: Money; nursing: Money; days: number; from: string }[];
}

/** A clinical charge accrued during the stay, waiting to roll onto the bill. */
export interface PendingCharge {
  description: string;
  quantity: number;
  unitPrice: Money;
  totalPrice: Money;
  category?: string | null;
  taxPercent?: Money;
  taxAmount?: Money;
  hsnCode?: string | null;
  chargeItemId?: string | null;
  itemDate?: string | null;
  /** The lab/radiology order it comes from. */
  sourceType?: string;
  sourceId?: string | null;
  /** Price at billing: a test whose price is still to be typed holds the discharge. */
  blocked?: string;
  typedPrices?: { chargeItemId: string; itemName: string; price: number | null }[];
  /** Names the line for a price change on the discharge bill (same on the preview and the bill). */
  priceKey?: string;
}

/** A package on an admission, as the discharge screen reads it. */
export interface StayPackageView {
  admissionPackageId: string;
  chargeItemId: string;
  name: string;
  price: Money;
  startAt: string;
  /** Exclusive; null = until discharge. */
  endAt: string | null;
  includedDays: number | null;
  covers: string[];
  /** Whether it still applies now - extras added at discharge follow it. */
  appliesNow: boolean;
  /** What it includes and how much of each the stay's charges have not used. */
  contents: { chargeItemId?: string | null; medicineId?: string | null; name: string; quantity: number; left: number }[];
}

/** GET /ipd/admissions/:id - the row above plus everything discharge needs. */
export interface AdmissionDetail extends AdmissionRow {
  /** The stay's latest claim, for an insured or scheme stay (null for cash). */
  claim?: {
    claimNumber: string; policyOrCardNumber: string | null; tpaName: string | null;
    schemeType: string | null; status: string; payerName: string | null; payerType: string | null;
  } | null;
  bedSegments: BedSegment[];
  /** Bed charge for the whole stay, summed across segments. */
  estimatedBedCharge: Money;
  /** Nursing charges from the bed tariffs for the stay so far (0 without tariffs). */
  estimatedNursingCharge?: Money;
  /** GST on room rent over the daily limit (GST page > Rooms), as the bill will charge it. */
  estimatedRoomGst?: Money;
  /** The room GST rule, so a rent changed on the discharge screen re-works its GST. */
  roomGstRule?: { enabled: boolean; taxPercent: number; dailyLimit: number };
  pendingCharges: PendingCharge[];
  pendingChargesTotal: Money;
  /**
   * Medicines the ward requested that the pharmacy has not confirmed. NOT in
   * the charges above and not in the total - nothing has been dispensed - but
   * shown so that "no medicines" and "medicines still waiting" do not look
   * identical on the discharge screen.
   */
  awaitingPharmacy?: { ipMedOrderId: string; medicineName: string | null; quantity: number | null; totalPrice: Money; orderedAt?: string }[];
  awaitingPharmacyTotal?: Money;
  /** Theatre cases that will put nothing on this bill: not finished, or no charges added. */
  theatreWarnings?: { surgeryId: string; procedureName: string; problem: "NOT_FINISHED" | "NO_CHARGES"; message: string }[];
  roomClassId?: string | null;
  roomClassName?: string | null;
  /** The payer rate list its services are billed from (none for a cash stay). */
  serviceRateListId?: string | null;
  /** The package on the stay: its price is a line of pendingCharges, what it covers shows there at 0. */
  stayPackage?: StayPackageView | null;
  /** Room rent and nursing the package takes off the bed charges above. */
  packageBedCovered?: Money;
  deposits?: { entryType: string; amount: Money; createdAt?: string }[];
}

/**
 * The slice of a claim the discharge dialog reads - enough to show what the
 * payer has approved against this admission before the bill is raised.
 */
export interface AdmissionClaimRef {
  claimId: string;
  claimNumber?: string | null;
  status?: string | null;
  /** Approved at pre-authorisation; what the payer is expected to cover. */
  preAuthApprovedAmount?: Money | null;
  /** The policy's cover; the bill past it is the patient's. */
  sumInsured?: Money | null;
}

/** A room class the discharge bill can be priced against. */
export interface RoomClassRef {
  roomClassId: string;
  name: string;
  isActive: boolean;
}

/**
 * Chart shapes for the treatment chart / ward file, mirrored from
 * backend/src/modules/ipd/{observations,fluidBalance,handover}.controller.ts.
 */

/**
 * A hospital-defined observation column, on top of the fixed vitals.
 *
 * `dataType` decides how a reading is stored and whether the normal range
 * applies at all - only NUMBER fields can fall outside normalLow/normalHigh.
 */
export interface ObservationFieldDef {
  observationFieldId: string;
  fieldKey: string;
  label: string;
  dataType: string;
  unit?: string | null;
  minValue: number | null;
  maxValue: number | null;
  normalLow: number | null;
  normalHigh: number | null;
  choices: string[] | null;
  wardTypes: string[] | null;
  sortOrder: number;
  isActive: boolean;
}

/**
 * One set of vitals. A correction never overwrites: it writes a new row and
 * points the old one at it via supersededByObservationId, so the chart filters
 * superseded rows out rather than the server deleting them.
 */
export interface ObservationRow {
  observationId: string;
  observedAt: string;
  temperature?: number | null;
  temperatureUnit?: string | null;
  pulseRate?: number | null;
  respiratoryRate?: number | null;
  bpSystolic?: number | null;
  bpDiastolic?: number | null;
  spo2?: number | null;
  bloodSugar?: number | null;
  painScore?: number | null;
  remark?: string | null;
  recordedAt?: string | null;
  recordedBy?: string | null;
  correctsId?: string | null;
  correctionReason?: string | null;
  supersededByObservationId?: string | null;
  /** Values for the hospital's own fields, keyed by observationFieldId. */
  extras?: Record<string, string | number | null>;
}

export interface ObservationsResponse {
  from: string;
  to: string;
  observations: ObservationRow[];
  /** Live columns first, then any retired one this window still needs. */
  fields: ObservationFieldDef[];
}

/** One intake or output event. Corrections supersede, as with observations. */
export interface FluidEntryRow {
  fluidEntryId: string;
  occurredAt: string;
  direction: string;
  fluidType?: string | null;
  label?: string | null;
  volumeMl: number;
  occurrences?: number | null;
  notes?: string | null;
  recordedBy?: string | null;
  correctsId?: string | null;
  correctionReason?: string | null;
  supersededByEntryId?: string | null;
}

export interface FluidTotals {
  intakeMl: number;
  outputMl: number;
  balanceMl: number;
  medicationIntakeMl: number;
  previousBalanceMl: number;
  runningBalanceMl: number;
}

/** A doctor's round on this admission. `charge` is what the visit bills at. */
export interface DoctorVisitRow {
  visitId: string;
  admissionId?: string | null;
  doctorId?: string | null;
  doctorName?: string | null;
  visitDate: string;
  notes?: string | null;
  status?: string | null;
  charge?: Money | null;
  recordedBy?: string | null;
  createdAt?: string | null;
}

export interface NursingNoteRow {
  nursingNoteId: string;
  noteText: string;
  author?: string | null;
  createdAt: string;
  /** True when the signed-in nurse wrote it - gates the edit affordance. */
  mine?: boolean;
  /** Struck out by its author - still shown, crossed through. */
  removed?: boolean;
}

export interface HandoverNote {
  handoverEntryId: string;
  noteText: string;
  author?: string | null;
  createdAt: string;
}

/** One role's sign-off. `by`/`at` are null until it is signed. */
export interface HandoverSignOff {
  role: string;
  signed: boolean;
  by?: string | null;
  at?: string | null;
}

export interface HandoverShift {
  shiftName: string;
  shiftStart: string;
  shiftEnd: string;
  handoverId?: string | null;
  notes: HandoverNote[];
  signOffs: HandoverSignOff[];
  fullySigned: boolean;
}
