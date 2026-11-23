import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button, Menu, MenuItem, ListItemText, Typography } from "@mui/material";
import { SmsRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { getApiErrorMessage } from "@/utils/apiError";
import { useToast } from "@/providers/ToastContext";
import { formatDateTime } from "@/utils/format";
import HeartbeatLoader from "@/components/HeartbeatLoader";
import type { LastSent, SmsKind } from "./useLastSent";
import { useEnabledModules } from "@/hooks/useEnabledModules";

/**
 * One labelled "SMS" button for a patient: what can be sent from here, and when
 * each was last sent - so nobody hunts for a small icon, or sends the same
 * message twice. The wording of each message is DLT-approved and fixed.
 */

export interface SmsOption {
  kind: SmsKind;
  label: string;
  /** The reception endpoint that sends it, e.g. /reception/notifications/appointments/:id/reminder. */
  path: string;
}

export default function SmsButton({ patientId, options, lastSent, size = "small" }: {
  patientId: string | null | undefined;
  options: SmsOption[];
  lastSent?: LastSent;
  size?: "small" | "medium";
}) {
  const toast = useToast();
  const qc = useQueryClient();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [sending, setSending] = useState<SmsKind | null>(null);
  // A second click before the first finishes must not send a second (paid) SMS.
  const inFlight = useRef(false);
  // SMS switched off in Hospital settings: no button at all.
  const { smsEnabled } = useEnabledModules();
  if (!smsEnabled || !patientId || options.length === 0) return null;
  const mine = lastSent?.[patientId] ?? {};

  const send = async (o: SmsOption) => {
    setAnchor(null);
    if (inFlight.current) return;
    inFlight.current = true;
    setSending(o.kind);
    try {
      const res = await axiosInstance.post(o.path);
      toast.success(res.data?.message || `${o.label} sent`);
      await qc.invalidateQueries({ queryKey: ["sms-last-sent"] });
    } catch (e) {
      toast.error(getApiErrorMessage(e, `Couldn't send the ${o.label.toLowerCase()}`));
    } finally {
      inFlight.current = false;
      setSending(null);
    }
  };

  return (
    <>
      <Button
        size={size} variant="outlined" disabled={!!sending}
        startIcon={sending ? <HeartbeatLoader size={16} /> : <SmsRounded fontSize="small" />}
        onClick={(e) => (options.length === 1 && !mine[options[0].kind] ? void send(options[0]) : setAnchor(e.currentTarget))}
        sx={{ textTransform: "none", whiteSpace: "nowrap", minWidth: 0 }}
      >
        SMS
      </Button>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
        {options.map((o) => {
          const last = mine[o.kind];
          return (
            <MenuItem key={o.kind} onClick={() => void send(o)}>
              <ListItemText
                primary={last ? `Send ${o.label.toLowerCase()} again` : `Send ${o.label.toLowerCase()}`}
                secondary={
                  <Typography component="span" variant="caption" sx={{ color: last ? "success.main" : "text.secondary" }}>
                    {last ? `Last sent ${formatDateTime(last.at)}` : "Not sent yet"}
                  </Typography>
                }
              />
            </MenuItem>
          );
        })}
      </Menu>
    </>
  );
}
