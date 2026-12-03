import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Paper, Box, Typography, Chip, Button } from "@mui/material";
import { DnsRounded, ErrorRounded, WarningAmberRounded, CheckCircleRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";

type Alert = { level: "critical" | "warning"; code: string; message: string };
type Flagged = { hospitalServerId: string; name: string; hospital: { hospitalId: string; hospitalName: string; hospitalCode: string }; alerts: Alert[] };
type Data = { servers: number; needAttention: number; critical: number; flagged: Flagged[] };

/**
 * Hospitals that run on their own server: anything that needs a person (a
 * failed disk or backup, a server gone silent, a licence or certificate not
 * renewing, an update that failed). Worked out from each server's last
 * heartbeat. Renders nothing while no hospital has its own server.
 */
export default function ServerAlertsCard({ compact = false }: { compact?: boolean }) {
  const navigate = useNavigate();
  const q = useQuery({
    queryKey: ["server-releases", "alerts"],
    queryFn: async () => (await axiosInstance.get("/server-releases/alerts")).data.data as Data,
    refetchInterval: 60_000,
  });
  const d = q.data;
  if (!d || d.servers === 0) return null;

  // On the dashboard: one line when something needs a person, nothing otherwise.
  if (compact) {
    if (d.needAttention === 0) return null;
    return (
      <Paper variant="outlined" sx={{ px: 2, py: 1.25, mb: 3, borderRadius: 3, borderColor: d.critical ? "error.main" : "warning.main", display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap" }}>
        {d.critical ? <ErrorRounded color="error" /> : <WarningAmberRounded color="warning" />}
        <Typography variant="body2" sx={{ fontWeight: 600, flex: 1, minWidth: 0 }}>
          {d.needAttention} hospital server{d.needAttention === 1 ? " needs" : "s need"} attention{d.critical ? ` (${d.critical} urgent)` : ""}:{" "}
          <Typography component="span" variant="body2">{d.flagged[0].hospital.hospitalName} - {d.flagged[0].alerts[0].message}{d.needAttention > 1 ? " and more" : ""}</Typography>
        </Typography>
        <Button size="small" variant="contained" color={d.critical ? "error" : "warning"} onClick={() => navigate("/hospital-servers")} sx={{ textTransform: "none" }}>
          Open Hospital servers
        </Button>
      </Paper>
    );
  }

  if (d.needAttention === 0) {
    return (
      <Paper variant="outlined" sx={{ p: 2, mb: 3, borderRadius: 3, display: "flex", alignItems: "center", gap: 1.5 }}>
        <CheckCircleRounded color="success" />
        <Typography variant="body2">
          All {d.servers} hospital server{d.servers === 1 ? "" : "s"} fine: reporting, backed up, disks healthy.
        </Typography>
      </Paper>
    );
  }

  const tone = d.critical ? "error" : "warning";
  return (
    <Paper variant="outlined" sx={{ p: 2.5, mb: 3, borderRadius: 3, borderColor: `${tone}.main`, borderWidth: 2 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1.5, flexWrap: "wrap" }}>
        <DnsRounded color={tone} />
        <Typography sx={{ fontWeight: 700 }}>
          {d.needAttention} hospital server{d.needAttention === 1 ? " needs" : "s need"} attention
        </Typography>
        {d.critical > 0 && <Chip size="small" color="error" label={`${d.critical} urgent`} />}
      </Box>
      <Box sx={{ display: "grid", gap: 1.5 }}>
        {d.flagged.map((s) => (
          <Box key={s.hospitalServerId} sx={{ display: "flex", gap: 2, justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap" }}>
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {s.hospital.hospitalName} <Typography component="span" variant="caption" sx={{ color: "text.secondary" }}>{s.hospital.hospitalCode} - {s.name}</Typography>
              </Typography>
              {s.alerts.map((a) => (
                <Box key={a.code} sx={{ display: "flex", alignItems: "center", gap: 0.75, mt: 0.5 }}>
                  {a.level === "critical" ? <ErrorRounded color="error" sx={{ fontSize: 18 }} /> : <WarningAmberRounded color="warning" sx={{ fontSize: 18 }} />}
                  <Typography variant="body2" sx={{ color: a.level === "critical" ? "error.main" : "text.primary" }}>{a.message}</Typography>
                </Box>
              ))}
            </Box>
            <Button size="small" onClick={() => navigate(`/hospitals/${s.hospital.hospitalId}`)} sx={{ textTransform: "none" }}>
              Open hospital
            </Button>
          </Box>
        ))}
      </Box>
    </Paper>
  );
}
