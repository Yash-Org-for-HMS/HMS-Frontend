import { Alert } from "@mui/material";

/**
 * Shown wherever an Aadhaar card copy can be uploaded. UIDAI rules: a stored
 * copy must be masked (only the last 4 digits showing). An ABDM security audit
 * checks this (security pre-audit, Dec 18 2026).
 */
export default function AadhaarMaskNote() {
  return (
    <Alert severity="warning" sx={{ mb: 2 }}>
      Upload a masked Aadhaar only: the first 8 digits covered, the last 4 showing. The patient can download one from the UIDAI website (myaadhaar.uidai.gov.in), or cover the digits before scanning.
    </Alert>
  );
}
