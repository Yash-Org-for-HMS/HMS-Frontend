import { useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { QRCodeSVG } from "qrcode.react";
import {
  Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Paper, Stack, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, TextField, Typography,
} from "@mui/material";
import { PrintRounded, QrCode2Rounded } from "@mui/icons-material";
import PageHeader from "@/components/layout/PageHeader";
import { TableRowsSkeleton } from "@/components/TableRowsSkeleton";
import { useToast } from "@/providers/ToastContext";
import { getApiErrorMessage } from "@/utils/apiError";
import ErrorState from "@/components/ErrorState";
import { abhaApi, abhaShareApi, type ShareToken } from "./abhaApi";
import { useSocket } from "@/hooks/useSocket";
import { QUEUE_POLL_MS, QUEUE_LIVE_FALLBACK_MS } from "@/constants/intervals";
import { queueEventConcerns, refetchUnlessFresh } from "@/utils/liveRefresh";

/**
 * ABDM Scan and Register (M1): patients scan the counter's QR in their ABHA
 * app, share their profile and get a token. This is reception's list of
 * today's tokens at this branch, and where the counter QR is printed.
 */
const COUNTER = /^[A-Za-z0-9]{1,20}$/;
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });

export default function AbhaTokensPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const [qrOpen, setQrOpen] = useState(false);
  // A scan is pushed as it lands (area "abha"), and a visit booked clears a
  // token ("opd"): the poll is only the fallback, as on the queue itself - a
  // fixed 20 s all day undid the socket-aware polling (Dec 31 audit, low).
  const onQueue = useCallback((p?: unknown) => {
    if (queueEventConcerns(p, "abha", "opd")) qc.invalidateQueries({ queryKey: ["abha-share-tokens"] });
  }, [qc]);
  const { connected } = useSocket({ QUEUE_UPDATED: onQueue, connect: () => refetchUnlessFresh(qc, ["abha-share-tokens"]) });

  const status = useQuery({ queryKey: ["abha-status"], queryFn: abhaApi.status, staleTime: 60_000 });
  const live = !!status.data?.enabled;
  const tokens = useQuery({
    queryKey: ["abha-share-tokens"],
    queryFn: abhaShareApi.tokens,
    enabled: live,
    // A scan lands without anyone clicking: pushed live, polled as the fallback.
    refetchInterval: connected ? QUEUE_LIVE_FALLBACK_MS : QUEUE_POLL_MS,
  });
  const seen = useMutation({
    mutationFn: (id: string) => abhaShareApi.markSeen(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["abha-share-tokens"] }),
    onError: (e) => toast.error(getApiErrorMessage(e)),
  });

  const rows = tokens.data ?? [];
  const waiting = rows.filter((r) => r.status === "WAITING").length;

  return (
    <Box>
      <PageHeader
        title="ABHA tokens"
        subtitle="Patients who scanned the counter QR with their ABHA app today"
        actions={live ? <Button variant="outlined" startIcon={<QrCode2Rounded />} onClick={() => setQrOpen(true)}>Counter QR</Button> : undefined}
      />
      {status.data && !live ? (
        <Paper variant="outlined" sx={{ p: 3 }}>
          <Typography variant="body2" color="text.secondary">ABDM is not switched on for this hospital yet, so patients cannot scan to register here.</Typography>
        </Paper>
      ) : (
        <Paper variant="outlined">
          <Box sx={{ px: 2, py: 1.5, display: "flex", alignItems: "center", gap: 1 }}>
            <Typography variant="subtitle2">Today</Typography>
            <Chip size="small" label={`${waiting} waiting`} color={waiting ? "warning" : "default"} variant="outlined" />
            {status.data?.env === "sandbox" && <Chip size="small" color="warning" variant="outlined" label="Sandbox" />}
          </Box>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Token</TableCell>
                  <TableCell>Time</TableCell>
                  <TableCell>Patient</TableCell>
                  <TableCell>Record</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell align="right" />
                </TableRow>
              </TableHead>
              <TableBody>
                {status.isError || tokens.isError ? (
                  // A failed load said "No scans yet today" while patients who scanned waited unseen (Dec 31 audit M25).
                  <TableRow>
                    <TableCell colSpan={6}>
                      <ErrorState title="Could not load the scans" message={getApiErrorMessage(status.error ?? tokens.error)} onRetry={() => { status.refetch(); tokens.refetch(); }} />
                    </TableCell>
                  </TableRow>
                ) : tokens.isLoading ? (
                  <TableRowsSkeleton rows={4} columns={6} />
                ) : rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6}>
                      <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>No scans yet today. Print the counter QR and place it at the OPD counter.</Typography>
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((r: ShareToken) => (
                    <TableRow key={r.shareTokenId} hover>
                      <TableCell sx={{ fontWeight: 700 }}>{r.counterId}-{r.tokenNumber}</TableCell>
                      <TableCell>{time(r.createdAt)}</TableCell>
                      <TableCell>
                        <Typography variant="body2" fontWeight={600}>{r.patient?.name ?? "-"}</Typography>
                        <Typography variant="caption" color="text.secondary">{r.patient?.uhidNumber ?? ""} · {r.abhaAddress}</Typography>
                      </TableCell>
                      <TableCell>
                        <Chip size="small" variant="outlined" label={r.newPatient ? "New patient" : "Returning"} color={r.newPatient ? "info" : "default"} />
                      </TableCell>
                      <TableCell>
                        <Chip size="small" label={r.status === "WAITING" ? "Waiting" : `Seen ${r.seenAt ? time(r.seenAt) : ""}`} color={r.status === "WAITING" ? "warning" : "success"} variant={r.status === "WAITING" ? "filled" : "outlined"} />
                      </TableCell>
                      <TableCell align="right">
                        <Stack direction="row" spacing={1} justifyContent="flex-end">
                          {r.patient && <Button size="small" onClick={() => navigate(`/reception/patients/${r.patient!.patientId}`)}>Open patient</Button>}
                          {r.status === "WAITING" && <Button size="small" variant="contained" disabled={seen.isPending} onClick={() => seen.mutate(r.shareTokenId)}>Mark seen</Button>}
                        </Stack>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>
      )}
      {qrOpen && <CounterQrDialog onClose={() => setQrOpen(false)} />}
    </Box>
  );
}

function CounterQrDialog({ onClose }: { onClose: () => void }) {
  const [counter, setCounter] = useState("OPD1");
  const ok = COUNTER.test(counter);
  const qr = useQuery({ queryKey: ["abha-share-qr", counter], queryFn: () => abhaShareApi.qr(counter), enabled: ok, retry: false });

  const print = () => {
    const svg = document.getElementById("abha-counter-qr")?.outerHTML;
    const w = window.open("", "_blank", "width=480,height=640");
    if (!svg || !w) return;
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
    w.document.write(`<html><head><title>ABHA counter QR</title></head><body style="font-family:sans-serif;text-align:center;padding:24px">
      <h2 style="margin:0 0 4px">Scan with your ABHA app</h2>
      <div style="margin-bottom:16px">to register and get your token</div>${svg}
      <div style="margin-top:12px;font-size:20px;font-weight:700">${esc(qr.data?.branchName ?? "")} · Counter ${esc(counter)}</div>
      <script>window.onload=function(){window.print()}</script></body></html>`);
    w.document.close();
  };

  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Counter QR</DialogTitle>
      <DialogContent>
        <TextField
          label="Counter" size="small" fullWidth sx={{ mt: 1 }} value={counter}
          onChange={(e) => setCounter(e.target.value.trim())}
          error={!ok} helperText={ok ? "One QR per counter, e.g. OPD1. Each counter keeps its own token numbers." : "1 to 20 letters and digits, e.g. OPD1"}
        />
        <Box sx={{ display: "flex", justifyContent: "center", py: 2, minHeight: 230 }}>
          {qr.data ? (
            <QRCodeSVG id="abha-counter-qr" value={qr.data.url} size={210} level="M" />
          ) : (
            <Typography variant="body2" color={qr.error ? "error" : "text.secondary"} sx={{ alignSelf: "center" }}>
              {qr.error ? getApiErrorMessage(qr.error) : ok ? "Loading..." : ""}
            </Typography>
          )}
        </Box>
        {qr.data?.sandbox && <Typography variant="caption" color="warning.main">Sandbox QR: for testing with NHA's test app only.</Typography>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
        <Button variant="contained" startIcon={<PrintRounded />} disabled={!qr.data} onClick={print}>Print</Button>
      </DialogActions>
    </Dialog>
  );
}
