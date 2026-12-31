import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Box, Typography, TextField, Button, Autocomplete, Alert, Accordion, AccordionSummary, AccordionDetails } from "@mui/material";
import { alpha } from "@mui/material/styles";
import {
  KeyRounded, DownloadRounded, ContentCopyRounded, CloudDoneRounded, SyncAltRounded, UsbRounded, ExpandMoreRounded, CheckCircleRounded,
} from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { useToast } from "@/providers/ToastContext";
import { getApiErrorMessage } from "@/utils/apiError";
import { BRAND } from "@/styles/accents";
import { IntroStrip, SectionCard } from "./parts";

type HospitalOption = { hospitalId: string; hospitalName: string; hospitalCode: string };
type Mode = "online" | "desk" | "offline";

/** The three ways a Windows server can run - the same three choices its setup page offers. */
const MODES: { key: Mode; title: string; line: string; icon: React.ReactNode; prepare: string[]; records: string }[] = [
  {
    key: "online",
    title: "Online",
    line: "The server PC has internet for its licence, updates and SMS. No patient records leave the hospital.",
    icon: <CloudDoneRounded />,
    prepare: ["The server key from step 1 - typed on the setup page."],
    records: "from Dolphin cloud on the day, Overview > ... > Allow data download (works once, within 24 hours). Or a USB stick with the hospital's move-file.",
  },
  {
    key: "desk",
    title: "Updater desk",
    line: "The server PC stays off the internet. One desk PC that has internet carries its updates and licence.",
    icon: <SyncAltRounded />,
    prepare: [
      "A licence file for the server PC: its setup page shows a PC code - make the file in Overview > ... > Offline licence (30 days; the desk renews it).",
      "An updater key for the desk PC: Overview > ... > Updater key.",
    ],
    records: "a USB stick with the hospital's move-file.",
  },
  {
    key: "offline",
    title: "Fully offline",
    line: "The server never talks to the internet. The licence and every update come on a USB stick.",
    icon: <UsbRounded />,
    prepare: [
      "A licence file for the server PC: its setup page shows a PC code - make the file in Overview > ... > Offline licence (1 year).",
      "The Setup on a USB stick (Downloads tab > Download here).",
    ],
    records: "a USB stick with the hospital's move-file.",
  },
];

function Num({ n, done }: { n: number; done?: boolean }) {
  return (
    <Box sx={{ width: 26, height: 26, borderRadius: "50%", flexShrink: 0, display: "grid", placeItems: "center", fontSize: 13, fontWeight: 700,
      bgcolor: done ? "success.main" : alpha(BRAND.action, 0.12), color: done ? "common.white" : BRAND.action }}>
      {done ? <CheckCircleRounded sx={{ fontSize: 18 }} /> : n}
    </Box>
  );
}

function Step({ n, title, children }: { n: number; title: string; children?: React.ReactNode }) {
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: "26px minmax(0, 1fr)", columnGap: 1.5, alignItems: "start" }}>
      <Num n={n} />
      <Box sx={{ minWidth: 0, pt: "3px" }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>{title}</Typography>
        {children && <Typography variant="body2" component="div" sx={{ color: "text.secondary", mt: 0.25 }}>{children}</Typography>}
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
 * Connect a hospital's own Windows server: make the key it reports with, pick
 * how it will run (online, updater desk, fully offline - the setup page's own
 * three choices), and follow the steps at the hospital with Dolphin-Setup.exe.
 * The key is shown once; the cloud keeps only its fingerprint. The older Linux
 * way (setup kit + shell commands) stays at the bottom, folded away.
 */
export default function AddServerTab() {
  const toast = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [hospital, setHospital] = useState<HospitalOption | null>(null);
  const [name, setName] = useState("Main server");
  const [made, setMade] = useState<{ key: string; hospitalServerId: string; hospital: HospitalOption } | null>(null);
  const [mode, setMode] = useState<Mode>("online");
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

  // Linux only - the kit: newest release + its signature + public key + link bundle + setup.sh (never the key).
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
  const picked = MODES.find((m) => m.key === mode)!;

  return (
    <Box sx={{ display: "grid", gap: 2.5 }}>
      <IntroStrip>
        A hospital that runs Dolphin on its own Windows PC. Set the hospital up in the cloud first (as for any hospital),
        then make its server key here, pick how the server will run, and install it at the hospital with
        <b> Dolphin-Setup.exe</b>.
      </IntroStrip>

      <SectionCard title="1. Make the server's key" sub="Every server has its own key. It is shown once; we keep only its fingerprint.">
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
          <TextField id="server-name" label="Server name" size="small" value={name} onChange={(e) => setName(e.target.value)} slotProps={{ htmlInput: { maxLength: 60 } }} sx={{ width: 220 }} />
          <Button variant="contained" disableElevation startIcon={<KeyRounded />} disabled={!hospital || !name.trim() || make.isPending} onClick={() => make.mutate()}
            sx={{ textTransform: "none", fontWeight: 600, borderRadius: 2, height: 40 }}>
            Make key
          </Button>
        </Box>
        {made && (
          <Box sx={{ mt: 2, display: "grid", gap: 1 }}>
            <Alert severity="warning" sx={{ borderRadius: 2 }}>
              Key for <b>{made.hospital.hospitalName}</b> - shown once only, copy it now. If it is lost, make a new key and revoke this one (Overview tab).
            </Alert>
            <Box sx={{ display: "flex", gap: 1 }}>
              <TextField id="server-key" value={made.key} fullWidth size="small" slotProps={{ input: { readOnly: true, sx: { fontFamily: "monospace", fontSize: 13 } } }} />
              <Button variant="contained" disableElevation startIcon={<ContentCopyRounded />} onClick={() => copy(made.key, "Key")} sx={{ textTransform: "none", fontWeight: 600, borderRadius: 2 }}>Copy</Button>
            </Box>
          </Box>
        )}
      </SectionCard>

      <SectionCard title="2. How will this server work?" sub="The same three choices its setup page asks. Daily work never needs the internet - this is only about updates, the licence and SMS.">
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3, 1fr)" }, gap: 1.5 }}>
          {MODES.map((m) => {
            const on = m.key === mode;
            return (
              <Box key={m.key} component="button" type="button" onClick={() => setMode(m.key)} aria-pressed={on}
                sx={{ textAlign: "left", font: "inherit", cursor: "pointer", p: 2, borderRadius: 2.5, border: "1.5px solid",
                  borderColor: on ? BRAND.action : "divider", bgcolor: on ? alpha(BRAND.action, 0.05) : "background.paper",
                  display: "flex", gap: 1.5, alignItems: "flex-start", transition: "border-color .15s, background-color .15s",
                  "&:hover": { borderColor: on ? BRAND.action : "text.disabled" } }}>
                <Box sx={{ width: 36, height: 36, borderRadius: 2, flexShrink: 0, display: "grid", placeItems: "center", bgcolor: alpha(BRAND.action, on ? 0.15 : 0.08), color: BRAND.action }}>
                  {m.icon}
                </Box>
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="body2" sx={{ fontWeight: 700, color: "text.primary" }}>{m.title}</Typography>
                  <Typography variant="caption" sx={{ display: "block", color: "text.secondary", mt: 0.25, lineHeight: 1.5 }}>{m.line}</Typography>
                </Box>
              </Box>
            );
          })}
        </Box>
        <Box sx={{ mt: 2, p: 2, borderRadius: 2, bgcolor: "action.hover", display: "grid", gap: 1 }}>
          <Typography variant="caption" sx={{ fontWeight: 700, letterSpacing: 0.4, textTransform: "uppercase", color: "text.secondary" }}>What to take to the hospital</Typography>
          <Box component="ul" sx={{ m: 0, pl: 2.5, display: "grid", gap: 0.5 }}>
            {picked.prepare.map((p) => <Typography key={p} component="li" variant="body2">{p}</Typography>)}
            <Typography component="li" variant="body2">The hospital's records - {picked.records}</Typography>
            <Typography component="li" variant="body2">A USB drive named DOLPHIN-USB for backups, and a separate stick for the recovery key.</Typography>
          </Box>
        </Box>
      </SectionCard>

      <SectionCard title="3. At the hospital" sub="On the server PC, in this order. Each step is a page of the Dolphin setup.">
        <Box sx={{ display: "grid", gap: 2 }}>
          <Step n={1} title="Get Dolphin-Setup.exe onto the server PC">
            {mode === "offline"
              ? "Copy it from the USB stick."
              : "On your own phone or laptop, open the Downloads tab and make a one-time link, then type it on the server PC."}
            <Box sx={{ mt: 1 }}>
              <Button size="small" variant="outlined" startIcon={<DownloadRounded />} onClick={() => navigate("/hospital-servers?tab=downloads")} sx={{ textTransform: "none", fontWeight: 600, borderRadius: 2 }}>
                Open Downloads
              </Button>
            </Box>
          </Step>
          <Step n={2} title="Run Dolphin-Setup.exe">It checks the PC first and stops if the PC is too weak.</Step>
          <Step n={3} title="Open Dolphin setup from the Start menu" />
          <Step n={4} title={`How will this server work: choose "${mode === "online" ? "Online" : mode === "desk" ? "Offline, updates through an updater desk" : "Offline, updates on a USB stick"}"`} />
          <Step n={5} title="Connect to your hospital">
            {mode === "online"
              ? "Type the server key from step 1 (it starts with dsk_)."
              : "It shows the PC code. Make the licence file for that code (Overview > ... > Offline licence), put it on a USB stick and load it."}
          </Step>
          <Step n={6} title="Bring in the hospital's records">{mode === "online" ? "From Dolphin cloud (allow it first) or from the USB stick." : "From the USB stick."}</Step>
          <Step n={7} title="Backups and recovery key">Save the recovery key on its own stick. Plug in the DOLPHIN-USB drive.</Step>
          <Step n={8} title="Address and desk PCs">Fix the server's address so every desk always finds it.</Step>
          <Step n={9} title="Final checks, then Finish">
            {mode === "online"
              ? "Within 5 minutes the server shows on the Overview tab."
              : mode === "desk"
                ? "Install the Dolphin updater on the desk PC with the updater key; the server then shows on the Overview tab."
                : "An offline server never reports here: check it on visits."}
            {" "}Last, open the hospital's page and choose <b>Move to own server</b>.
          </Step>
        </Box>
      </SectionCard>

      <Accordion disableGutters elevation={0} sx={{ borderRadius: "12px !important", border: "1px solid", borderColor: "divider", "&:before": { display: "none" } }}>
        <AccordionSummary expandIcon={<ExpandMoreRounded />}>
          <Box>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>Linux server (older way)</Typography>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>Setup kit and shell commands. Only for a hospital that runs Dolphin on Linux.</Typography>
          </Box>
        </AccordionSummary>
        <AccordionDetails sx={{ display: "grid", gap: 2 }}>
          <Step n={1} title={`Address: point ${domain} at the cloud`}>One A record in the domain's DNS settings, the same as web.dolphinhms.com.</Step>
          <Step n={2} title="On the cloud: connect the hospital (tunnel, outside address, certificate)">
            Pick an unused tunnel number N (2 to 254). It makes the link bundle, which the setup kit in step 3 then includes.
            <Cmd text={cloudCmd} onCopy={(t) => copy(t, "Command")} />
          </Step>
          <Step n={3} title="On the hospital server: install from the setup kit and the key">
            The kit is one file: the newest release (sealed), the public key, the link bundle from step 2 and a ready setup
            script. Carry it on a USB drive. It holds secrets: delete it after the setup.
            <Box sx={{ mt: 1 }}>
              <Button variant="outlined" size="small" startIcon={<DownloadRounded />} disabled={!made || kitBusy} onClick={downloadKit} sx={{ textTransform: "none" }}>
                {kitBusy ? "Making the kit..." : made ? "Download setup kit" : "Download setup kit (make the key first)"}
              </Button>
            </Box>
            <Cmd text={serverCmd} onCopy={(t) => copy(t, "Command")} />
          </Step>
          <Step n={4} title="On the cloud: start the live copy">
            <Cmd text={`sudo bash deploy/cloud/start-copy.sh --code ${code}`} onCopy={(t) => copy(t, "Command")} />
          </Step>
          <Step n={5} title="Switch night: move the hospital's data">Follow deploy/SWITCH-NIGHT.md. It ends with "Move to own server" on the hospital's page.</Step>
        </AccordionDetails>
      </Accordion>
    </Box>
  );
}
