import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Paper, Stack, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, TextField, Typography,
} from "@mui/material";
import { OutboxRounded, BlockRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import Mascot from "@/components/Mascot";
import { useToast } from "@/providers/ToastContext";
import { getApiErrorMessage } from "@/utils/apiError";
import { formatDateTime } from "@/utils/format";
import { SEMANTIC } from "@/styles/accents";

// Requests from wards, housekeeping, reception and lab (backend storeRoom.service): the store
// keeper sends them through the usual issue, so they show under Out on issue
// and come back the usual way - or says no, with a reason the person who asked sees.

export interface WaitingRequest {
  storeRequestId: string; storeItemId: string; itemName: string; unit: string | null; tracking: "COUNT" | "TAGGED";
  quantity: number; inStore: number; neededFor: string; note: string | null; requestedAt: string;
  requestedByName: string | null; branchName: string | null;
}
interface UnitRow { storeAssetId: string; assetTag: string; condition: string; status: string }

const headCell = { color: "text.secondary", fontWeight: 700, fontSize: "0.75rem", textTransform: "uppercase", borderColor: "divider" } as const;

export function RequestsWaiting({ requests, canEdit, allBranches, onChanged }: { requests: WaitingRequest[]; canEdit: boolean; allBranches: boolean; onChanged: () => void }) {
  const [issuing, setIssuing] = useState<WaitingRequest | null>(null);
  const [refusing, setRefusing] = useState<WaitingRequest | null>(null);
  return (
    <Paper elevation={0} sx={{ borderRadius: 3, border: "1px solid", borderColor: "divider" }}>
      {requests.length === 0 ? (
        <Mascot pose="nothing-here-yet" title="No requests waiting" subtitle="Nurses, housekeeping, reception and lab ask for items from their Store requests page." />
      ) : (
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                {["Asked", "Item", "How many", "In store", "Needed for", "Asked by", ...(allBranches ? ["Branch"] : []), ""].map((h) => <TableCell key={h} sx={headCell}>{h}</TableCell>)}
              </TableRow>
            </TableHead>
            <TableBody>
              {requests.map((r) => (
                <TableRow key={r.storeRequestId} hover>
                  <TableCell sx={{ borderColor: "divider", whiteSpace: "nowrap" }}>{formatDateTime(r.requestedAt)}</TableCell>
                  <TableCell sx={{ borderColor: "divider", fontWeight: 600 }}>
                    {r.itemName}
                    {r.note && <Typography variant="caption" sx={{ display: "block", color: "text.secondary" }}>{r.note}</Typography>}
                  </TableCell>
                  <TableCell sx={{ borderColor: "divider", fontWeight: 700 }}>{r.quantity}{r.unit ? ` ${r.unit}` : ""}</TableCell>
                  <TableCell sx={{ borderColor: "divider", fontWeight: 700, color: r.inStore >= r.quantity ? SEMANTIC.success : r.inStore > 0 ? SEMANTIC.warning : SEMANTIC.danger }}>{r.inStore}</TableCell>
                  <TableCell sx={{ borderColor: "divider" }}>{r.neededFor}</TableCell>
                  <TableCell sx={{ borderColor: "divider", color: "text.secondary" }}>{r.requestedByName ?? ""}</TableCell>
                  {allBranches && <TableCell sx={{ borderColor: "divider" }}>{r.branchName}</TableCell>}
                  <TableCell align="right" sx={{ borderColor: "divider", whiteSpace: "nowrap" }}>
                    {canEdit && (
                      <>
                        <Button size="small" startIcon={<OutboxRounded />} disabled={r.inStore === 0} onClick={() => setIssuing(r)} sx={{ textTransform: "none" }}>Issue</Button>
                        <Button size="small" color="error" startIcon={<BlockRounded />} onClick={() => setRefusing(r)} sx={{ textTransform: "none" }}>Say no</Button>
                      </>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      {issuing && <IssueRequestDialog r={issuing} onClose={() => setIssuing(null)} onDone={() => { setIssuing(null); onChanged(); }} />}
      {refusing && <RefuseDialog r={refusing} onClose={() => setRefusing(null)} onDone={() => { setRefusing(null); onChanged(); }} />}
    </Paper>
  );
}

/** Send what was asked (or what there is): a number for a counted item, the chosen units for a tagged one. */
function IssueRequestDialog({ r, onClose, onDone }: { r: WaitingRequest; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const tagged = r.tracking === "TAGGED";
  // Same key as the item window, so the cache holds the whole item: pick the units out.
  const { data: units = [] } = useQuery({
    queryKey: ["store-item", r.storeItemId],
    enabled: tagged,
    queryFn: async () => (await axiosInstance.get(`/store-room/items/${r.storeItemId}`)).data.data as { units: UnitRow[] },
    select: (item) => item.units,
  });
  const ready = units.filter((u) => u.status === "IN_STORE" && u.condition === "WORKING");
  const most = Math.min(r.quantity, r.inStore);
  const [q, setQ] = useState(String(most));
  const [picked, setPicked] = useState<string[]>([]);
  const [by, setBy] = useState(r.requestedByName ?? "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const n = Number(q);
  const ok = tagged ? picked.length >= 1 && picked.length <= r.quantity : Number.isInteger(n) && n >= 1 && n <= most;
  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Issue {r.itemName} to {r.neededFor}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>
          Asked for {r.quantity}{r.unit ? ` ${r.unit}` : ""}; {r.inStore} in the store{tagged ? " (working)" : ""}.
        </Typography>
        <Stack spacing={2}>
          {tagged ? (
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 0.5 }}>Units to send ({picked.length} of {r.quantity})</Typography>
              {ready.map((u) => (
                <FormControlLabel key={u.storeAssetId} sx={{ display: "flex" }}
                  control={<Checkbox size="small" checked={picked.includes(u.storeAssetId)} disabled={!picked.includes(u.storeAssetId) && picked.length >= r.quantity}
                    onChange={(e) => setPicked(e.target.checked ? [...picked, u.storeAssetId] : picked.filter((x) => x !== u.storeAssetId))} />}
                  label={<Typography variant="body2" sx={{ fontFamily: "monospace" }}>{u.assetTag}</Typography>} />
              ))}
            </Box>
          ) : (
            <TextField size="small" type="number" label="How many to send" value={q} onChange={(e) => setQ(e.target.value)} inputProps={{ min: 1, max: most }}
              helperText={most < r.quantity ? `Only ${most} can go now; the request closes with what is sent` : undefined} />
          )}
          <TextField size="small" label="Received by (optional)" value={by} onChange={(e) => setBy(e.target.value)} inputProps={{ maxLength: 120 }} />
          <TextField size="small" label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} inputProps={{ maxLength: 500 }} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} sx={{ textTransform: "none" }}>Cancel</Button>
        <Button variant="contained" disabled={!ok || busy} sx={{ textTransform: "none" }}
          onClick={async () => {
            setBusy(true);
            try {
              await axiosInstance.post(`/store-room/requests/${r.storeRequestId}/issue`, {
                ...(tagged ? { unitIds: picked } : { quantity: n }), receivedBy: by.trim() || undefined, note: note.trim() || undefined,
              });
              toast.success("Issued");
              onDone();
            } catch (err) {
              toast.error(getApiErrorMessage(err, "Could not issue it"));
            } finally {
              setBusy(false);
            }
          }}>Issue</Button>
      </DialogActions>
    </Dialog>
  );
}

function RefuseDialog({ r, onClose, onDone }: { r: WaitingRequest; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Say no to {r.itemName} for {r.neededFor}</DialogTitle>
      <DialogContent>
        <TextField autoFocus fullWidth size="small" required label="Reason (the person who asked sees this)" value={note} onChange={(e) => setNote(e.target.value)} inputProps={{ maxLength: 500 }} sx={{ mt: 1 }} />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} sx={{ textTransform: "none" }}>Cancel</Button>
        <Button variant="contained" color="error" disabled={!note.trim() || busy} sx={{ textTransform: "none" }}
          onClick={async () => {
            setBusy(true);
            try {
              await axiosInstance.post(`/store-room/requests/${r.storeRequestId}/reject`, { note: note.trim() });
              toast.success("Request turned down");
              onDone();
            } catch (err) {
              toast.error(getApiErrorMessage(err, "Could not save"));
            } finally {
              setBusy(false);
            }
          }}>Say no</Button>
      </DialogActions>
    </Dialog>
  );
}
