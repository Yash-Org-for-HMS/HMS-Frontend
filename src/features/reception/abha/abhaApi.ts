import { axiosInstance } from "@/api/axios";
import { printHtml } from "@/utils/printHtml";

/**
 * Reception's ABHA desk (ABDM step 3). The browser only ever holds a flowId:
 * ABDM's transaction ids and the patient's ABDM tokens stay on the server.
 */

export interface AbhaDetails {
  abhaNumber: string | null;
  abhaAddress: string | null;
  firstName: string | null;
  lastName: string | null;
  dateOfBirth: string | null;
  yearOfBirth: number | null;
  gender: "M" | "F" | "O" | null;
  mobile: string | null;
  address: string | null;
  pincode: string | null;
  district: string | null;
  state: string | null;
  kycVerified: boolean | null;
}

export interface ExistingPatient {
  patientId: string;
  uhidNumber: string;
  name: string;
}

export interface AbhaStep {
  flowId: string;
  step:
    | "AADHAAR_OTP" | "MOBILE_OTP" | "ADDRESS" | "NUMBER_OTP" | "NUMBER_OTP_AADHAAR"
    | "ADDRESS_OTP" | "ADDRESS_OTP_AADHAAR" | "AADHAAR_LOGIN_OTP" | "UPDATE_MOBILE_OTP" | "CHOOSE" | "DONE";
  message?: string;
  isNew?: boolean | null;
  abha?: AbhaDetails;
  suggestions?: string[];
  accounts?: Array<{ abhaNumber: string; name: string | null; abhaAddress: string | null }>;
  existingPatient?: ExistingPatient | null;
  /** DONE: ABDM will take a change of this ABHA's mobile (not after ABHA-address login). */
  canChangeMobile?: boolean;
}

export type AbhaFindBy = "abha-number" | "abha-address" | "aadhaar" | "mobile";

/** A finished create / verify flow, ready to be saved on a patient. */
export interface AbhaDone {
  flowId: string;
  kind: "create" | "verify";
  isNew: boolean | null;
  abha: AbhaDetails;
  existingPatient: ExistingPatient | null;
}

export interface AbhaTyped {
  abhaNumber: string;
  abhaAddress: string;
}

const post = async <T,>(path: string, body: unknown): Promise<T> => (await axiosInstance.post(`/reception/abha/${path}`, body)).data.data;

/** Prints ABDM's ABHA card picture. Only a PNG or JPEG of plain base64 is put in the page. */
export function printAbhaCard(card: { contentType: string; imageBase64: string }): boolean {
  if (!/^image\/(png|jpeg)$/.test(card.contentType) || !/^[A-Za-z0-9+/]+={0,2}$/.test(card.imageBase64)) return false;
  printHtml(`<img alt="ABHA card" src="data:${card.contentType};base64,${card.imageBase64}" style="max-width:100%;height:auto" />`, {
    title: "ABHA card",
    extraCss: "@page{margin:10mm} body{margin:0;display:flex;justify-content:center;padding:12px}",
  });
  return true;
}

export const abhaApi = {
  status: async (): Promise<{ enabled: boolean; env: string | null; reason: string | null }> =>
    (await axiosInstance.get("/reception/abha/status")).data.data,
  consent: async (): Promise<{ code: string; version: string; text: string }> => (await axiosInstance.get("/reception/abha/consent")).data.data,
  createStart: (aadhaar: string, consentVersion: string) => post<AbhaStep>("create/start", { aadhaar, consentAgreed: true, consentVersion }),
  createOtp: (flowId: string, otp: string, mobile: string) => post<AbhaStep>("create/otp", { flowId, otp, mobile }),
  createMobileOtp: (flowId: string, otp: string) => post<AbhaStep>("create/mobile-otp", { flowId, otp }),
  createAddress: (flowId: string, abhaAddress: string) => post<AbhaStep>("create/address", { flowId, abhaAddress }),
  verifyStart: (by: AbhaFindBy, value: string, otpVia: "mobile" | "aadhaar") => post<AbhaStep>("verify/start", { by, value, otpVia }),
  /** The OTP types ABDM allows for an ABHA address, before any OTP is sent. */
  addressMethods: (value: string) =>
    post<{ abhaAddress: string; methods: Array<"mobile" | "aadhaar">; mobile: string | null }>("verify/address-methods", { value }),
  /** Change the ABHA's mobile: an OTP goes to the new number. */
  mobileStart: (flowId: string, mobile: string) => post<AbhaStep>("mobile/start", { flowId, mobile }),
  mobileOtp: (flowId: string, otp: string) => post<AbhaStep>("mobile/otp", { flowId, otp }),
  mobileCancel: (flowId: string) => post<AbhaStep>("mobile/cancel", { flowId }),
  verifyOtp: (flowId: string, otp: string) => post<AbhaStep>("verify/otp", { flowId, otp }),
  verifyChoose: (flowId: string, abhaNumber: string) => post<AbhaStep>("verify/choose", { flowId, abhaNumber }),
  link: (flowId: string, patientId: string) => post<unknown>("link", { flowId, patientId }),
  /** ABDM's ABHA card picture, while the flow is open. */
  card: (flowId: string) => post<{ contentType: string; imageBase64: string }>("card", { flowId }),
  /** Send the same OTP again (after 60 s, at most twice per step). */
  resendOtp: (flowId: string) => post<{ flowId: string; step: string; resendsLeft: number; message?: string }>("otp/resend", { flowId }),
  saveTyped: async (patientId: string, t: AbhaTyped) =>
    (await axiosInstance.put(`/reception/patients/${patientId}/abha`, { abhaNumber: t.abhaNumber || undefined, abhaAddress: t.abhaAddress || undefined })).data.data,
  remove: async (patientId: string) => (await axiosInstance.delete(`/reception/patients/${patientId}/abha`)).data.data,
};

/** An ABHA card QR (read by a USB scanner into a text box): its ABHA number, if any. */
export function abhaNumberFromScan(text: string): string | null {
  const t = text.trim();
  try {
    const j = JSON.parse(t);
    const v = j?.hidn ?? j?.abhaNumber ?? j?.ABHANumber ?? j?.healthIdNumber;
    if (typeof v === "string" && /^\d{2}-?\d{4}-?\d{4}-?\d{4}$/.test(v.trim())) return v.trim();
  } catch {
    /* not JSON: look for the number in the text */
  }
  const m = t.match(/\b\d{2}-\d{4}-\d{4}-\d{4}\b/) ?? t.match(/\b\d{14}\b/);
  return m ? m[0] : null;
}


/** ABDM Scan and Register (M1): tokens from patients who scanned the counter QR. */
export interface ShareToken {
  shareTokenId: string;
  counterId: string;
  tokenNumber: number;
  status: "WAITING" | "SEEN";
  newPatient: boolean;
  matchedBy: string;
  abhaAddress: string;
  createdAt: string;
  seenAt: string | null;
  patient: { patientId: string; uhidNumber: string; name: string; phone: string } | null;
}

export const abhaShareApi = {
  tokens: async (): Promise<ShareToken[]> => (await axiosInstance.get("/reception/abha-share/tokens")).data.data,
  markSeen: async (id: string) => (await axiosInstance.post(`/reception/abha-share/tokens/${id}/seen`)).data.data,
  qr: async (counter: string): Promise<{ url: string; counterId: string; branchName: string; sandbox: boolean }> =>
    (await axiosInstance.get("/reception/abha-share/qr", { params: { counter } })).data.data,
};
