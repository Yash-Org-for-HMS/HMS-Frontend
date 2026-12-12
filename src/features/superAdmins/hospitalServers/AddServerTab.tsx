import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Box, Paper, Typography, TextField, Button, Autocomplete, Alert } from "@mui/material";
import { KeyRounded, DownloadRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { useToast } from "@/providers/ToastContext";
import { getApiErrorMessage } from "@/utils/apiError";

type HospitalOption = { hospitalId: string; hospitalName: string; hospitalCode: string };

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: "28px minmax(0, 1fr)", gap: 1.5 }}>
      <Box sx={{ width: 24, height: 24, borderRadius: "50%", bgcolor: "primary.main", color: "primary.contrastText", display: "grid", placeItems: "center", fontSize: 13, fontWeight: 700 }}>{n}</Box>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>{title}</Typography>
        <Box sx={{ mt: 0.5 }}>{children}</Box>
      </Box>
    </Box>
  );
}

function Cmd({ text, onCopy }: { text: string; onCopy: (text: string) => void }) {
  return (
    <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start", mt: 0.5 }}>
      <Box component="code" sx={{ flex: 1, minWidth: 0, p: 1, borderRadius: 1, bgcolor: "action.hover", fontSize: 12, fontFamily: "monospace", overflowWrap: "anywhere" }}>{text}</Box>
      <Button size="small" onClick={() => onCopy(text)} sx={{ textTransform: "none" }}>Copy</Button>
    </Box>
  );
}

/**
 * Connect a hospital's own server: make the key it reports with, then the
 * steps on the cloud and on the server. The key is shown once; the cloud keeps
 * only its fingerprint.
 */
export default function AddServerTab() {
  const toast = useToast();
  const qc = useQueryClient();
  const [hospital, setHospital] = useState<HospitalOption | null>(null);
  const [name, setName] = useState("Main server");
  const [made, setMade] = useState<{ key: string; hospitalServerId: string; hospital: HospitalOption } | null>(null);
  const [kitBusy, setKitBusy] = useState(false);

  const { data: hospitals = [] } = useQuery({
    queryKey: ["hospital-server-options"],
    queryFn: async () => (await axiosInstance.get("/hospitals", { params: { limit: 500 } })).data.data as HospitalOption[],
  });

  const make = useMutation({
    mutationFn: async () => (await axiosInstance.post(`/hospitals/${hospital!.hospitalId}/servers`, { name })).data.data as { key: string; hospitalServerId: string },
    onSuccess: (d) => {
      setMade({ key: d.key, hospitalServerId: d.hospitalServerId, hospital: hospital! });
      qc.invalidateQueries({ queryKey: ["server-releases"] });
      qc.invalidateQueries({ queryKey: ["hospital-servers"] });
    },
    onError: (e: unknown) => toast.error(getApiErrorMessage(e, "Couldn't make a server key")),
  });

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${what} copied`);
    } catch {
      toast.error("Couldn't copy - select the text and copy it by hand");
    }
  };

  // The kit: newest release + its signature + public key + link bundle + setup.sh (never the key).
  const downloadKit = async () => {
    if (!made) return;
    setKitBusy(true);
    try {
      const res = await axiosInstance.get(`/hospitals/${made.hospital.hospitalId}/servers/${made.hospitalServerId}/setup-kit`, { responseType: "blob" });
      const url = URL.createObjectURL(res.data as Blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `dolphin-setup-${made.hospital.hospitalCode}.tar.gz`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Setup kit downloaded - it holds secrets, delete it after the setup");
    } catch (e: unknown) {
      // A refused download arrives as a Blob: read the server's words out of it.
      const data = (e as { response?: { data?: unknown } })?.response?.data;
      let message = getApiErrorMessage(e, "Couldn't make the setup kit");
      if (data instanceof Blob) {
        try {
          message = (JSON.parse(await data.text()) as { message?: string }).message || message;
        } catch {
          /* keep the general words */
        }
      }
      toast.error(message);
    } finally {
      setKitBusy(false);
    }
  };
  const code = made?.hospital.hospitalCode ?? "CODE";
  const domain = `${code.toLowerCase()}.dolphinhms.com`;
  const cloudCmd = `sudo bash deploy/cloud/add-hospital.sh --code ${code} --domain ${domain} --tunnel-ip 10.77.0.N --hub-endpoint web.dolphinhms.com:51820 --letsencrypt`;
  const serverCmd = `tar -xzf dolphin-setup-${code}.tar.gz && sudo bash dolphin-setup-${code}/setup.sh --link-key ${made ? "<the key above>" : "<key>"} [--data-disks /dev/sdb,/dev/sdc]`;

  return (
    <Box sx={{ display: "grid", gap: 2.5, maxWidth: 900 }}>
      <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3, border: "1px solid", borderColor: "divider" }}>
        <Typography sx={{ fontWeight: 600, mb: 1.5 }}>1. Make the server's key</Typography>
        <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap", alignItems: "center" }}>
          <Autocomplete
            sx={{ minWidth: 300, flex: 1 }}
            options={hospitals}
            value={hospital}
            onChange={(_e, v) => { setHospital(v); setMade(null); }}
            getOptionLabel={(h) => `${h.hospitalName} (${h.hospitalCode})`}
            isOptionEqualToValue={(a, b) => a.hospitalId === b.hospitalId}
            renderInput={(p) => <TextField {...p} id="server-hospital" label="Hospital" size="small" />}
          />
          <TextField id="server-name" label="Server name" size="small" value={name} onChange={(e) => setName(e.target.value)} inputProps={{ maxLength: 60 }} sx={{ width: 200 }} />
          <Button variant="contained" startIcon={<KeyRounded />} disabled={!hospital || !name.trim() || make.isPending} onClick={() => make.mutate()} sx={{ textTransform: "none" }}>
            Make key
          </Button>
        </Box>
        {made && (
          <Box sx={{ mt: 2, display: "grid", gap: 1 }}>
            <Alert severity="warning" sx={{ borderRadius: 2 }}>
              Shown once only - copy it now. If it is lost, make a new key and revoke this one (Overview tab).
            </Alert>
            <Box sx={{ display: "flex", gap: 1 }}>
              <TextField id="server-key" value={made.key} fullWidth size="small" slotProps={{ input: { readOnly: true, sx: { fontFamily: "monospace", fontSize: 13 } } }} />
              <Button variant="contained" onClick={() => copy(made.key, "Key")} sx={{ textTransform: "none" }}>Copy</Button>
            </Box>
          </Box>
        )}
      </Paper>

      <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3, border: "1px solid", borderColor: "divider", display: "grid", gap: 2 }}>
        <Typography sx={{ fontWeight: 600 }}>2. Then, step by step{made ? ` for ${made.hospital.hospitalName}` : ""}</Typography>
        <Step n={1} title={`Address: point ${domain} at the cloud`}>
          <Typography variant="body2" sx={{ color: "text.secondary" }}>One A record in the domain's DNS settings, the same as web.dolphinhms.com.</Typography>
        </Step>
        <Step n={2} title="On the cloud: connect the hospital (tunnel, outside address, certificate)">
          <Typography variant="body2" sx={{ color: "text.secondary" }}>Pick an unused tunnel number N (2 to 254). It makes the link bundle, which the setup kit in step 3 then includes.</Typography>
          <Cmd text={cloudCmd} onCopy={(t) => copy(t, "Command")} />
        </Step>
        <Step n={3} title="On the hospital server: install from the setup kit and the key">
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            The kit is one file: the newest release (sealed), the public key, the link bundle from step 2 and a ready setup
            script. Carry it on a USB drive. It holds secrets: delete it after the setup.
          </Typography>
          <Box sx={{ mt: 1 }}>
            <Button variant="outlined" size="small" startIcon={<DownloadRounded />} disabled={!made || kitBusy} onClick={downloadKit} sx={{ textTransform: "none" }}>
              {kitBusy ? "Making the kit..." : "Download setup kit"}
            </Button>
          </Box>
          <Cmd text={serverCmd} onCopy={(t) => copy(t, "Command")} />
          <Typography variant="body2" sx={{ color: "text.secondary", mt: 0.5 }}>Within 5 minutes it appears on the Overview tab, and its real certificate arrives by itself.</Typography>
        </Step>
        <Step n={4} title="On the cloud: start the live copy">
          <Cmd text={`sudo bash deploy/cloud/start-copy.sh --code ${code}`} onCopy={(t) => copy(t, "Command")} />
        </Step>
        <Step n={5} title="Switch night: move the hospital's data">
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            Follow deploy/SWITCH-NIGHT.md. It ends with "Move to own server" on the hospital's page.
          </Typography>
        </Step>
      </Paper>
    </Box>
  );
}
