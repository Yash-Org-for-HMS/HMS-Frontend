import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSocket } from "@/hooks/useSocket";
import { QUEUE_POLL_MS, QUEUE_LIVE_FALLBACK_MS } from "@/constants/intervals";
import { queueEventConcerns, refetchUnlessFresh } from "@/utils/liveRefresh";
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
  const qc = useQueryClient();
  // A scan is pushed as it lands (area "abha"), and a visit booked clears a
  // token ("opd"): the poll is only the fallback, as on the queue itself - a
  // fixed 20 s all day undid the socket-aware polling (Dec 31 audit, low).
  const onQueue = useCallback((p?: unknown) => {
    if (queueEventConcerns(p, "abha", "opd")) qc.invalidateQueries({ queryKey: ["abha-share-tokens"] });
  }, [qc]);
  const { connected } = useSocket({ QUEUE_UPDATED: onQueue, connect: () => refetchUnlessFresh(qc, ["abha-share-tokens"]) });
  const status = useQuery({ queryKey: ["abha-status"], queryFn: abhaApi.status, staleTime: 60_000 });
  const live = !!status.data?.enabled;
  const tokens = useQuery({ queryKey: ["abha-share-tokens"], queryFn: abhaShareApi.tokens, enabled: live, refetchInterval: connected ? QUEUE_LIVE_FALLBACK_MS : QUEUE_POLL_MS });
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
