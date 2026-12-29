import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Button } from "@mui/material";
import { QrCode2Rounded } from "@mui/icons-material";
import { abhaApi, abhaShareApi } from "./abhaApi";

/**
 * On the Patient Queue: how many patients scanned in at the counter with their
 * ABHA app and still wait for reception (ABHA tokens page). Shown only where
 * ABDM is on; a visit booked for them today clears them by itself.
 */
export default function AbhaCounterChip() {
  const navigate = useNavigate();
  const status = useQuery({ queryKey: ["abha-status"], queryFn: abhaApi.status, staleTime: 60_000 });
  const live = !!status.data?.enabled;
  const tokens = useQuery({ queryKey: ["abha-share-tokens"], queryFn: abhaShareApi.tokens, enabled: live, refetchInterval: 20_000 });
  if (!live) return null;
  const waiting = (tokens.data ?? []).filter((t) => t.status === "WAITING").length;
  return (
    <Button
      size="small" sx={{ mr: 1.5 }} startIcon={<QrCode2Rounded />}
      variant={waiting ? "contained" : "outlined"} color={waiting ? "warning" : "inherit"}
      onClick={() => navigate("/reception/abha-tokens")}
    >
      {waiting ? `${waiting} waiting at counter (ABHA)` : "ABHA tokens"}
    </Button>
  );
}
