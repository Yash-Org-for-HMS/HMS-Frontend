import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Box, Paper, Typography, Button, Alert, Table, TableHead, TableRow, TableCell, TableBody, Chip, IconButton, Tooltip } from "@mui/material";
import { DownloadRounded, LinkRounded, ContentCopyRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { useToast } from "@/providers/ToastContext";
import { getApiErrorMessage } from "@/utils/apiError";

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
      <Typography variant="body2" sx={{ color: "text.secondary", maxWidth: 780 }}>
        The installer for Windows hospital servers (online, updater desk and USB-only). It holds no secret: the hospital still
        needs its server key or licence file from you. At the hospital, make a <b>one-time link</b> here on your own phone or
        laptop and type it on the hospital PC, so you never sign in as super admin on their computer.
      </Typography>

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

      <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3, border: "1px solid", borderColor: "divider" }}>
        <Typography sx={{ fontWeight: 600, mb: 1 }}>Dolphin-Setup.exe</Typography>
        {setups.isLoading ? (
          <Typography variant="body2" sx={{ color: "text.secondary" }}>Loading...</Typography>
        ) : !latest ? (
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            None here yet. The office PC uploads one after each deploy (publish-windows-release.ps1 -Scope none -MakeSetup -Upload).
          </Typography>
        ) : (
          <Box sx={{ overflowX: "auto" }}>
            <Table size="small">
              <TableHead>
                <TableRow><TableCell>Setup</TableCell><TableCell>Size</TableCell><TableCell>Made</TableCell><TableCell>Fingerprint (SHA-256)</TableCell><TableCell /></TableRow>
              </TableHead>
              <TableBody>
                {rows.map((s, i) => (
                  <TableRow key={s.serverSetupId}>
                    <TableCell>
                      <Typography sx={{ fontFamily: "monospace", fontSize: 13 }}>{s.name}</Typography>
                      {i === 0 && <Chip size="small" color="success" variant="outlined" label="Latest" sx={{ mt: 0.5 }} />}
                      <Typography variant="caption" sx={{ display: "block", color: "text.secondary", overflowWrap: "anywhere" }}>{s.releaseName}</Typography>
                    </TableCell>
                    <TableCell sx={{ whiteSpace: "nowrap" }}>{mb(s.sizeBytes)}</TableCell>
                    <TableCell sx={{ whiteSpace: "nowrap" }}>{when(s.createdAt)}</TableCell>
                    <TableCell sx={{ fontFamily: "monospace", fontSize: 12 }}>{s.sha256.slice(0, 16)}...</TableCell>
                    <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                      <Button size="small" startIcon={<LinkRounded />} disabled={makeLink.isPending} onClick={() => makeLink.mutate({ serverSetupId: s.serverSetupId, now: false })} sx={{ textTransform: "none" }}>
                        Get a download link
                      </Button>
                      <Button size="small" startIcon={<DownloadRounded />} disabled={makeLink.isPending} onClick={() => makeLink.mutate({ serverSetupId: s.serverSetupId, now: true })} sx={{ textTransform: "none" }}>
                        Download here
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Box>
        )}
      </Paper>

      <Alert severity="info" sx={{ borderRadius: 3 }}>
        A USB-only hospital PC has no internet: download the Setup here onto a USB stick instead. Windows warns
        &quot;unknown publisher&quot; until the Setup is code-signed.
      </Alert>
    </Box>
  );
}
