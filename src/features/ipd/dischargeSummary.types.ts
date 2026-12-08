/** GET /ipd/admissions/:id/discharge-summary - the stay's facts plus what the doctor wrote. */
export interface DischargeSummaryData {
  admission: {
    admissionId: string; admissionNumber: string | null; admissionDate: string; dischargeDate: string | null;
    status: string; admittingDiagnosis: string | null; reason: string | null; disposition: string | null;
    /** The short note the desk types at discharge - printed as advice when the doctor wrote none. */
    deskNote: string | null; bed: string | null;
  };
  patient: { name: string; uhid: string | null; dateOfBirth: string | null; gender: string | null; phone: string | null; address: string | null } | null;
  consultant: { name: string; qualification: string | null; registration: string | null } | null;
  /** unverified: the hospital has results signed off by the pathologist, and this one is not yet. */
  investigations: Array<{ date: string | null; test: string; result: string; unit: string | null; range: string | null; unverified?: boolean }>;
  scans: Array<{ date: string; scan: string; status: string }>;
  procedures: Array<{ date: string | null; procedure: string; anaesthesia: string | null; status: string }>;
  medicinesGiven: Array<{ medicineName: string | null; dosage: string | null; frequency: string | null; route: string | null }>;
  summary: {
    finalDiagnosis: string | null; courseInHospital: string | null; conditionAtDischarge: string | null;
    medicinesAtDischarge: string | null; advice: string | null; followUpDate: string | null;
    updatedAt: string; writtenByName: string | null;
  } | null;
}
