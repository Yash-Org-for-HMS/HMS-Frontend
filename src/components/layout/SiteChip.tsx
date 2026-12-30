import { useEffect, useState } from "react";
import { Chip, Tooltip } from "@mui/material";
import { DnsRounded } from "@mui/icons-material";
import { API_URL } from "@/api/axios";
import ServerHealthDialog from "./ServerHealthDialog";

type SiteInfo =
  | { mode: "cloud" }
  | {
      mode: "server";
      internet: boolean;
      /** Kept off the internet on purpose (USB or updater desk): no warning for that. */
      offline?: boolean;
      licence: { ok: boolean; daysLeft?: number; validUntil?: string | null; reason?: string };
    };

async function fetchSite(): Promise<SiteInfo | null> {
  try {
    const r = await fetch(`${API_URL}/health/site`, { cache: "no-store" });
    return r.ok ? ((await r.json()) as SiteInfo) : null;
  } catch {
    return null;
  }
}

// Asked once per page load. In the cloud that single answer is the end of it.
let first: Promise<SiteInfo | null> | null = null;

/**
 * "Hospital server" in the top bar, only when Dolphin runs on the hospital's
 * own server (backend lib/site.ts). Says when the internet is off, so staff
 * know everything inside still works, and warns a week before the licence
 * would run out. In the cloud it renders nothing.
 */
export default function SiteChip() {
  const [info, setInfo] = useState<SiteInfo | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    if (!first) first = fetchSite();
    void first.then((i) => alive && setInfo(i));
    const t = window.setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      const start = await first;
      if (!start || start.mode !== "server") return; // cloud: never polls
      const i = await fetchSite();
      if (i && alive) setInfo(i);
    }, 60_000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, []);

  if (!info || info.mode !== "server") return null;

  const lic = info.licence;
  const lowLicence = lic.ok && (lic.daysLeft ?? 99) <= 7;
  const ends = lic.validUntil ? new Date(lic.validUntil).toLocaleDateString("en-IN") : "";

  let label = "Hospital server";
  let tip = "Dolphin runs on this hospital's own server. Internet: connected.";
  if (info.offline && lowLicence) {
    label = `Hospital server - licence ${lic.daysLeft} day${lic.daysLeft === 1 ? "" : "s"}`;
    tip = `The licence ends on ${ends}. Ask Dolphin support for a new licence file, or check the updater desk PC is on.`;
  } else if (info.offline) {
    label = "Hospital server - offline";
    tip = "This server is kept off the internet on purpose. Updates and the licence come by USB stick or the updater desk.";
  } else if (!info.internet) {
    label = "Hospital server - internet off";
    tip = "Everything inside the hospital keeps working. Waiting for the internet: SMS, AI suggestions, updates and the licence renewal.";
  } else if (lowLicence) {
    label = `Hospital server - licence ${lic.daysLeft} day${lic.daysLeft === 1 ? "" : "s"}`;
    tip = `The licence renews by itself while the server has internet. It ends on ${ends}. If it does not renew, contact Dolphin support.`;
  }
  const warn = lowLicence || (!info.internet && !info.offline);

  return (
    <>
      <Tooltip title={tip}>
        <Chip
          size="small"
          icon={<DnsRounded />}
          label={label}
          color={warn ? "warning" : "success"}
          variant="outlined"
          onClick={() => setOpen(true)}
          sx={{ mr: 1, fontWeight: 600 }}
        />
      </Tooltip>
      {open && <ServerHealthDialog onClose={() => setOpen(false)} />}
    </>
  );
}
