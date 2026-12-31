import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Box, Typography, Button, Alert, Table, TableHead, TableRow, TableCell, TableBody, IconButton, Tooltip } from "@mui/material";
import { DownloadRounded, LinkRounded, ContentCopyRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { useToast } from "@/providers/ToastContext";
import { getApiErrorMessage } from "@/utils/apiError";
import ErrorState from "@/components/ErrorState";
import { releaseInfo, headSx, bodySx } from "./types";
import { IntroStrip, SectionCard, StatusPill } from "./parts";

type Setup = { serverSetupId: string; name: string; version: string; releaseName: string; sha256: string; sizeBytes: number; createdAt: string };
type Link = { code: string; expiresAt: string; setup: Setup };

const mb = (b: number) => `${Math.round(b / 1024 ** 2)} MB`;
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
const linkUrl = (code: string) => `${window.location.origin}/api/get/${code}`;

/**
 * Dolphin-Setup.exe for Windows hospital servers. The office PC builds each one
 * from a release the cloud signed and uploads it here (publish-windows-release.ps1
 * -MakeSetup -Upload). At the hospital, make a one-time link on your own phone or
 * laptop and type it on the hospital PC: no super admin password is ever typed
 * there. A link works once, for 24 hours.
 */
export default function DownloadsTab() {
  const toast = useToast();
  const [link, setLink] = useState<Link | null>(null);
  const setups = useQuery({ queryKey: ["server-setups"], queryFn: async () => (await axiosInstance.get("/server-releases/setups")).data.data as Setup[] });

  const makeLink = useMutation({
    mutationFn: async (v: { serverSetupId: string; now: boolean }) =>
      ({ ...((await axiosInstance.post("/server-releases/setups/link", { serverSetupId: v.serverSetupId })).data.data as Link), now: v.now }),
    onSuccess: (d) => {
      if (d.now) window.location.href = linkUrl(d.code);   // this device: the link is used at once
      else setLink(d);
    },
    onError: (e: unknown) => toast.error(getApiErrorMessage(e, "Couldn't make a download link")),
  });

  const rows = setups.data ?? [];
  const latest = rows[0];

  return (
    <Box sx={{ display: "grid", gap: 2.5 }}>
      <IntroStrip>
        The installer for Windows hospital servers (online, updater desk and fully offline). It holds no secret: the hospital
        still needs its server key or licence file from you. At the hospital, make a <b>one-time link</b> here on your own
        phone or laptop and type it on the hospital PC, so you never sign in as super admin on their computer. A fully
        offline PC has no internet: use <b>Download here</b> and carry the Setup on a USB stick.
      </IntroStrip>

      {link && (
        <Alert severity="success" sx={{ borderRadius: 3 }} onClose={() => setLink(null)}>
          <Typography sx={{ fontWeight: 600 }}>Type this on the hospital PC (works once, until {when(link.expiresAt)})</Typography>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, mt: 1, flexWrap: "wrap" }}>
            <Typography sx={{ fontFamily: "monospace", fontSize: 18, fontWeight: 600, overflowWrap: "anywhere" }}>{linkUrl(link.code)}</Typography>
            <Tooltip title="Copy">
              <IconButton size="small" aria-label="Copy the link" onClick={() => { void navigator.clipboard?.writeText(linkUrl(link.code)); toast.success("Link copied"); }}>
                <ContentCopyRounded fontSize="small" />
              </IconButton>
            </Tooltip>
          </Box>
          <Typography variant="body2" sx={{ mt: 1 }}>
            Code <b style={{ fontFamily: "monospace" }}>{link.code}</b> for {link.setup.name}. It is shown only now.
          </Typography>
        </Alert>
      )}

      <SectionCard title="Dolphin-Setup.exe" sub="The office PC makes a new one after each live deploy; the last 3 are kept. Windows warns &quot;unknown publisher&quot; until the Setup is code-signed.">
        {setups.isLoading ? (
          <Typography variant="body2" sx={{ color: "text.secondary" }}>Loading...</Typography>
        ) : setups.isError ? (
          // A failed load is not "none here": say so, with a way to try again.
          <ErrorState title="Couldn't load the Setups" message={getApiErrorMessage(setups.error, "The list did not load. Check you are still signed in, then try again.")} onRetry={() => setups.refetch()} />
        ) : !latest ? (
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            None here yet. The office PC uploads one after each deploy (its hourly Auto Setup, or publish-windows-release.ps1 -Scope none -MakeSetup -Upload).
          </Typography>
        ) : (
          <Box sx={{ overflowX: "auto" }}>
            <Table size="small">
              <TableHead sx={headSx}>
                <TableRow><TableCell>Setup</TableCell><TableCell>Size</TableCell><TableCell>Made</TableCell><TableCell>Fingerprint (SHA-256)</TableCell><TableCell /></TableRow>
              </TableHead>
              <TableBody sx={bodySx}>
                {rows.map((s, i) => {
                  const info = releaseInfo(s.releaseName);
                  return (
                    <TableRow key={s.serverSetupId} hover>
                      <TableCell sx={{ minWidth: 260 }}>
                        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                          <Typography variant="body2" sx={{ fontWeight: 600 }}>Dolphin Setup {s.version}</Typography>
                          {i === 0 && <StatusPill tone="ok" label="Latest" />}
                        </Box>
                        <Tooltip title={`${s.name} · ${s.releaseName}`}>
                          <Typography variant="caption" sx={{ display: "block", color: "text.secondary" }}>
                            {info.built ? `${info.platform} build ${info.built}` : s.releaseName}
                          </Typography>
                        </Tooltip>
                      </TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>{mb(s.sizeBytes)}</TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>{when(s.createdAt)}</TableCell>
                      <TableCell>
                        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                          <Tooltip title={s.sha256}>
                            <Typography sx={{ fontFamily: "monospace", fontSize: 12, color: "text.secondary" }}>{s.sha256.slice(0, 12)}...</Typography>
                          </Tooltip>
                          <Tooltip title="Copy the full fingerprint">
                            <IconButton size="small" aria-label="Copy the fingerprint" onClick={() => { void navigator.clipboard?.writeText(s.sha256); toast.success("Fingerprint copied"); }}>
                              <ContentCopyRounded sx={{ fontSize: 15 }} />
                            </IconButton>
                          </Tooltip>
                        </Box>
                      </TableCell>
                      <TableCell align="right">
                        <Box sx={{ display: "inline-flex", gap: 1 }}>
                          <Button size="small" variant="contained" disableElevation startIcon={<LinkRounded />} disabled={makeLink.isPending}
                            onClick={() => makeLink.mutate({ serverSetupId: s.serverSetupId, now: false })} sx={{ textTransform: "none", fontWeight: 600, borderRadius: 2, whiteSpace: "nowrap" }}>
                            Get a download link
                          </Button>
                          <Button size="small" variant="outlined" startIcon={<DownloadRounded />} disabled={makeLink.isPending}
                            onClick={() => makeLink.mutate({ serverSetupId: s.serverSetupId, now: true })} sx={{ textTransform: "none", fontWeight: 600, borderRadius: 2, whiteSpace: "nowrap" }}>
                            Download here
                          </Button>
                        </Box>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Box>
        )}
      </SectionCard>
    </Box>
  );
}
