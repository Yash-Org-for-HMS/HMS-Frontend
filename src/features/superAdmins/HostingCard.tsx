import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import {
  Paper, Box, Typography, Chip, Button, Dialog, DialogTitle, DialogContent, DialogActions, Alert, TextField,
} from "@mui/material";
import { CloudRounded, DnsRounded, KeyRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { useToast } from "@/providers/ToastContext";
import { getApiErrorMessage } from "@/utils/apiError";
import HospitalServers from "./HospitalServers";

type Mode = "CLOUD" | "OWN_SERVER";

/**
 * Where one hospital's data is saved: our cloud, or its own hospital server.
 *
 * Moving is a planned, switch-night job; this card only flips the label the
 * cloud acts on (OWN_SERVER ends every session here and refuses new logins),
 * and signs the licence the hospital server runs on.
 */
export default function HostingCard({ hospitalId, hospitalName }: { hospitalId: string; hospitalName: string }) {
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState<Mode | null>(null);
  const [licence, setLicence] = useState<{ licence: string; validUntil: string } | null>(null);

  const { data: mode } = useQuery({
    queryKey: ["hospital-hosting", hospitalId],
    queryFn: async () => ((await axiosInstance.get(`/hospitals/${hospitalId}`)).data.data?.hostingMode ?? "CLOUD") as Mode,
  });

  const move = useMutation({
    mutationFn: async (to: Mode) => (await axiosInstance.put(`/hospitals/${hospitalId}/hosting-mode`, { hostingMode: to })).data.data,
    onSuccess: (_d, to) => {
      toast.success(to === "OWN_SERVER" ? "Marked as running on its own server" : "Marked as running in the cloud");
      qc.invalidateQueries({ queryKey: ["hospital-hosting", hospitalId] });
      setConfirm(null);
    },
    onError: (err: unknown) => toast.error(getApiErrorMessage(err, "Couldn't change where this hospital runs")),
  });

  const issue = useMutation({
    mutationFn: async () => (await axiosInstance.post(`/hospitals/${hospitalId}/licence`)).data.data as { licence: string; validUntil: string },
    onSuccess: (d) => setLicence(d),
    onError: (err: unknown) => toast.error(getApiErrorMessage(err, "Couldn't issue a licence")),
  });

  const copy = async () => {
    if (!licence) return;
    try {
      await navigator.clipboard.writeText(licence.licence);
      toast.success("Licence copied");
    } catch {
      toast.error("Couldn't copy - select the text and copy it by hand");
    }
  };

  const own = mode === "OWN_SERVER";

  return (
    <Paper variant="outlined" sx={{ p: 2.5, mt: 2, borderRadius: 3 }}>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 2, alignItems: "center", justifyContent: "space-between" }}>
        <Box sx={{ minWidth: 0 }}>
          <Box sx={{ display: "flex", gap: 1, alignItems: "center", mb: 0.5 }}>
            <Typography sx={{ fontWeight: 700 }}>Where this hospital runs</Typography>
            {mode && (
              <Chip size="small" icon={own ? <DnsRounded /> : <CloudRounded />} label={own ? "Own server" : "Cloud"} color={own ? "success" : "default"} variant="outlined" />
            )}
          </Box>
          <Typography variant="body2" sx={{ color: "text.secondary", maxWidth: 640 }}>
            {own
              ? "Its data is saved on the hospital's own server. The cloud refuses its logins, so nothing is ever saved in two places."
              : "Its data is saved here in the cloud. Move it to its own server only on the planned switch night, after its data has been moved."}
          </Typography>
        </Box>
        <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
          <Button size="small" variant="outlined" startIcon={<KeyRounded />} disabled={issue.isPending} onClick={() => issue.mutate()} sx={{ textTransform: "none" }}>
            Issue licence
          </Button>
          {mode && (
            <Button size="small" variant="outlined" color={own ? "primary" : "warning"} onClick={() => setConfirm(own ? "CLOUD" : "OWN_SERVER")} sx={{ textTransform: "none" }}>
              {own ? "Move back to cloud" : "Move to own server"}
            </Button>
          )}
        </Box>
      </Box>

      <HospitalServers hospitalId={hospitalId} />
      <Button size="small" onClick={() => navigate("/hospital-servers")} sx={{ textTransform: "none", mt: 1 }}>
        All hospital servers, updates and new servers: Hospital servers page
      </Button>

      {confirm && (
        <Dialog open onClose={() => setConfirm(null)} maxWidth="sm" fullWidth>
          <DialogTitle sx={{ fontWeight: 700 }}>
            {confirm === "OWN_SERVER" ? `Move ${hospitalName} to its own server?` : `Move ${hospitalName} back to the cloud?`}
          </DialogTitle>
          <DialogContent sx={{ display: "grid", gap: 1.5 }}>
            {confirm === "OWN_SERVER" ? (
              <Alert severity="warning" sx={{ borderRadius: 2 }}>
                Everyone at this hospital is signed out of the cloud now, and the cloud will refuse its logins from now on. Do this only after its data has been moved to its own server.
              </Alert>
            ) : (
              <Alert severity="info" sx={{ borderRadius: 2 }}>
                Its staff can sign in to the cloud again. Do this only after its data has been brought back from its server, and the server has stopped saving.
              </Alert>
            )}
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setConfirm(null)} sx={{ textTransform: "none" }}>Cancel</Button>
            <Button variant="contained" color={confirm === "OWN_SERVER" ? "warning" : "primary"} disabled={move.isPending} onClick={() => move.mutate(confirm)} sx={{ textTransform: "none", fontWeight: 600 }}>
              {confirm === "OWN_SERVER" ? "Move to own server" : "Move back to cloud"}
            </Button>
          </DialogActions>
        </Dialog>
      )}

      {licence && (
        <Dialog open onClose={() => setLicence(null)} maxWidth="sm" fullWidth>
          <DialogTitle sx={{ fontWeight: 700 }}>Licence for {hospitalName}</DialogTitle>
          <DialogContent sx={{ display: "grid", gap: 1.5, pt: "8px !important" }}>
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
              Valid until {new Date(licence.validUntil).toLocaleDateString("en-IN")}. Put this text in the hospital server's licence file.
            </Typography>
            <TextField id="licence-text" value={licence.licence} multiline minRows={4} fullWidth size="small"
              slotProps={{ input: { readOnly: true, sx: { fontFamily: "monospace", fontSize: 13, wordBreak: "break-all" } } }} />
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setLicence(null)} sx={{ textTransform: "none" }}>Close</Button>
            <Button variant="contained" onClick={copy} sx={{ textTransform: "none", fontWeight: 600 }}>Copy</Button>
          </DialogActions>
        </Dialog>
      )}
    </Paper>
  );
}
