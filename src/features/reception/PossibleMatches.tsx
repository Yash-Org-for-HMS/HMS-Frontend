import { useQuery } from "@tanstack/react-query";
import { Alert, AlertTitle, Box, Button, Chip, Typography } from "@mui/material";
import { axiosInstance } from "@/api/axios";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { formatDate } from "@/utils/format";

interface Match {
  patientId: string;
  uhidNumber: string;
  firstName: string;
  lastName: string | null;
  dateOfBirth: string | null;
  phone: string | null;
  city: string | null;
  reasons: string[];
}

/**
 * While reception types a new patient, the existing patients who may be the
 * same person (same mobile, or same birth date with a similar name). A warning,
 * never a block: families share one phone. Picking one reuses that record
 * instead of making a second UHID.
 */
export default function PossibleMatches({ phone, firstName, dateOfBirth, actionLabel, onPick }: {
  phone: string;
  firstName: string;
  dateOfBirth: string;
  /** "Open patient" on the registration page, "Use this patient" inside another form. */
  actionLabel: string;
  onPick: (m: Match) => void;
}) {
  const q = useDebouncedValue({ phone: phone.trim(), firstName: firstName.trim(), dateOfBirth }, 500);
  const digits = q.phone.replace(/\D/g, "");
  const enabled = digits.length >= 10 || (q.firstName.length >= 2 && /^\d{4}-\d{2}-\d{2}$/.test(q.dateOfBirth));
  const { data: matches = [] } = useQuery<Match[]>({
    queryKey: ["possible-matches", q.phone, q.firstName, q.dateOfBirth],
    queryFn: async () => (await axiosInstance.get("/reception/patients/possible-matches", { params: q })).data.data,
    enabled,
    staleTime: 30_000,
  });
  if (!enabled || !matches.length) return null;

  return (
    <Alert severity="warning" sx={{ mt: 3, "& .MuiAlert-message": { width: "100%" } }}>
      <AlertTitle sx={{ fontWeight: 700 }}>
        {matches.length === 1 ? "This patient may already be registered" : `${matches.length} registered patients look similar`}
      </AlertTitle>
      <Typography variant="body2" sx={{ mb: 1 }}>
        Check before registering, so one patient does not get two UHIDs. If it is a different person (a family member on the same phone), carry on.
      </Typography>
      {matches.map((m) => (
        <Box key={m.patientId} sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap", py: 0.75, borderTop: "1px solid", borderColor: "divider" }}>
          <Box sx={{ flex: "1 1 260px", minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 700 }}>
              {[m.firstName, m.lastName].filter(Boolean).join(" ")} <Typography component="span" variant="body2" sx={{ color: "text.secondary", fontWeight: 400 }}>· {m.uhidNumber}</Typography>
            </Typography>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              {[m.dateOfBirth ? `Born ${formatDate(m.dateOfBirth)}` : null, m.phone, m.city].filter(Boolean).join(" · ")}
            </Typography>
          </Box>
          <Box sx={{ display: "flex", gap: 0.5, flexWrap: "wrap" }}>
            {m.reasons.map((r) => <Chip key={r} label={r} size="small" variant="outlined" />)}
          </Box>
          <Button size="small" variant="outlined" color="warning" onClick={() => onPick(m)} sx={{ textTransform: "none", fontWeight: 600 }}>
            {actionLabel}
          </Button>
        </Box>
      ))}
    </Alert>
  );
}
