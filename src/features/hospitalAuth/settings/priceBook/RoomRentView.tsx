import { todayLocal } from "@/utils/format";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Box, Typography, Table, TableHead, TableRow, TableCell, TableBody, TableContainer, Button, Chip, Drawer, IconButton,
  Dialog, DialogTitle, DialogContent, DialogActions, TextField, Alert, CircularProgress,
} from "@mui/material";
import { CloseRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { useToast } from "@/providers/ToastContext";
import { getApiErrorMessage } from "@/utils/apiError";
import InlinePrice from "./InlinePrice";
import { shown, validPrice, SCROLL_AREA } from "./types";

/**
 * Room rent and nursing per day, per room class - the Price Book's view of the
 * bed tariffs (the only place room rent is priced; bills read it from there).
 * The main row is what a cash patient pays; "Special prices" holds the rates for
 * insurance, corporate and government patients and each insurer / TPA list.
 *
 * Saved through the bed tariffs endpoint with a start date (today or later):
 * past days are never repriced. A branch view sets that branch's own tariffs.
 */
type Tariff = { roomClassId: string; payerType: string; rateListId: string | null; roomRent: string | number; nursingCharge: string | number };
type TariffData = {
  payerTypes: { code: string; label: string }[];
  rateLists: { rateListId: string; name: string }[];
  roomClasses: { roomClassId: string; name: string; isActive: boolean }[];
  current: Tariff[];
  groupCurrent: Tariff[];
};
/** A payer row: a payer type, or a rate list (insured stays of its payers). */
type PayerRow = { key: string; payerType: string; rateListId: string | null; name: string };
type Cell = { rent?: string; nursing?: string };

const keyOf = (payerType: string, rateListId: string | null) => (rateListId ? `L:${rateListId}` : `T:${payerType}`);

export default function RoomRentView({ branchId, branchName }: { branchId: string | null; branchName: string }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery<TariffData>({
    queryKey: ["price-book-tariffs", branchId],
    queryFn: async () => (await axiosInstance.get("/ipd/bed-tariffs", { params: branchId ? { branchId } : {} })).data.data,
  });
  // Edits keyed `${roomClassId}|${payerKey}`.
  const [edits, setEdits] = useState<Record<string, Cell>>({});
  const [specialFor, setSpecialFor] = useState<string | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);

  if (isLoading) return <Box sx={{ p: 3 }}><CircularProgress size={22} /></Box>;
  if (error || !data) return <Alert severity="warning" sx={{ m: 2 }}>{getApiErrorMessage(error, "Room rent needs the IPD module")}</Alert>;

  const rooms = data.roomClasses.filter((r) => r.isActive);
  const payerRows: PayerRow[] = [
    ...data.payerTypes.filter((p) => p.code !== "CASH").map((p) => ({ key: keyOf(p.code, null), payerType: p.code, rateListId: null, name: p.label })),
    ...data.rateLists.map((l) => ({ key: keyOf("INSURANCE", l.rateListId), payerType: "INSURANCE", rateListId: l.rateListId, name: l.name })),
  ];
  const find = (rows: Tariff[], rc: string, payerType: string, list: string | null) =>
    rows.find((t) => t.roomClassId === rc && (list ? t.rateListId === list : t.payerType === payerType && !t.rateListId));
  const own = (rc: string, payerType: string, list: string | null) => find(data.current, rc, payerType, list);
  // What applies in this view when a row has no rate of its own (billing's order:
  // the list's rate, the payer type's, then cash; a branch's own before the group's).
  const inForce = (rc: string, payerType: string, list: string | null): Tariff | undefined =>
    own(rc, payerType, list) ?? (branchId ? find(data.groupCurrent, rc, payerType, list) : undefined);
  const value = (rc: string, payerType: string, list: string | null, f: "rent" | "nursing"): string => {
    const e = edits[`${rc}|${keyOf(payerType, list)}`]?.[f];
    if (e !== undefined) return e;
    const t = own(rc, payerType, list);
    return t ? shown(f === "rent" ? t.roomRent : t.nursingCharge) : "";
  };
  const applies = (rc: string, payerType: string, list: string | null, f: "rent" | "nursing"): string => {
    const chain: [string, string | null][] = list ? [["INSURANCE", list], ["INSURANCE", null], ["CASH", null]] : payerType === "CASH" ? [["CASH", null]] : [[payerType, null], ["CASH", null]];
    for (const [p, l] of chain) {
      const v = value(rc, p, l, f);
      if (v !== "") return v;
      const t = inForce(rc, p, l);
      if (t) return shown(f === "rent" ? t.roomRent : t.nursingCharge);
    }
    return "";
  };
  const setCell = (rc: string, payerKey: string, patch: Cell) => setEdits((e) => ({ ...e, [`${rc}|${payerKey}`]: { ...e[`${rc}|${payerKey}`], ...patch } }));
  const changed = Object.entries(edits).filter(([k, c]) => {
    const [rc, pk] = k.split("|");
    const row = pk.startsWith("L:") ? { p: "INSURANCE", l: pk.slice(2) } : { p: pk.slice(2), l: null };
    const t = own(rc, row.p, row.l);
    const was = { rent: t ? shown(t.roomRent) : "", nursing: t ? shown(t.nursingCharge) : "" };
    return (c.rent !== undefined && c.rent !== was.rent) || (c.nursing !== undefined && c.nursing !== was.nursing);
  });
  const specialCount = (rc: string) => payerRows.filter((p) => own(rc, p.payerType, p.rateListId)).length;
  const specialRoom = rooms.find((r) => r.roomClassId === specialFor);

  return (
    <>
      <TableContainer sx={SCROLL_AREA}>
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow>
              <TableCell sx={{ fontWeight: 600 }}>Room class</TableCell>
              <TableCell align="right" sx={{ fontWeight: 600 }}>Room rent / day</TableCell>
              <TableCell align="right" sx={{ fontWeight: 600 }}>Nursing / day</TableCell>
              <TableCell sx={{ fontWeight: 600 }}>Special prices</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rooms.length === 0 && <TableRow><TableCell colSpan={4} sx={{ color: "text.secondary", py: 3 }}>No room classes yet - add them in Ward &amp; Bed Setup.</TableCell></TableRow>}
            {rooms.map((r) => {
              const k = `${r.roomClassId}|${keyOf("CASH", null)}`;
              const n = specialCount(r.roomClassId);
              return (
                <TableRow key={r.roomClassId} hover>
                  <TableCell><Typography variant="body2" sx={{ fontWeight: 600 }}>{r.name}</Typography></TableCell>
                  {(["rent", "nursing"] as const).map((f) => (
                    <TableCell key={f} align="right">
                      <InlinePrice value={value(r.roomClassId, "CASH", null, f)} placeholder={branchId ? applies(r.roomClassId, "CASH", null, f) || "not set" : "not set"}
                        onChange={(v) => setCell(r.roomClassId, keyOf("CASH", null), { [f]: v })} label={`${r.name} ${f === "rent" ? "room rent" : "nursing"}`}
                        changed={edits[k]?.[f] !== undefined} />
                    </TableCell>
                  ))}
                  <TableCell>
                    {n > 0 && <Chip size="small" label={`${n} special`} sx={{ mr: 1, bgcolor: "rgba(245, 158, 11, 0.15)", color: "warning.dark", fontWeight: 600 }} />}
                    <Button size="small" onClick={() => setSpecialFor(r.roomClassId)} sx={{ textTransform: "none", minWidth: 0, p: 0.5 }}>{n ? "Edit" : "Add"}</Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>

      {changed.length > 0 && (
        <Box sx={{ position: "sticky", bottom: 0, display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center", p: 1.5, bgcolor: "rgba(245, 158, 11, 0.14)", borderTop: "1px solid", borderColor: "divider" }}>
          <Typography sx={{ fontWeight: 700, flex: "1 1 200px" }}>{changed.length} room rate{changed.length === 1 ? "" : "s"} changed, not saved yet</Typography>
          <Button onClick={() => setEdits({})} color="inherit" sx={{ textTransform: "none" }}>Undo all</Button>
          <Button variant="contained" onClick={() => setSaveOpen(true)} sx={{ textTransform: "none" }}>Save changes</Button>
        </Box>
      )}

      {specialRoom && (
        <Drawer anchor="right" open onClose={() => setSpecialFor(null)} PaperProps={{ sx: { width: { xs: "100%", sm: 560 }, p: 3, display: "flex", flexDirection: "column", gap: 2 } }}>
          <Box sx={{ display: "flex", alignItems: "flex-start" }}>
            <Box sx={{ flex: 1 }}>
              <Typography variant="h6" sx={{ fontWeight: 700 }}>Special prices - {specialRoom.name}</Typography>
              <Typography variant="body2" sx={{ color: "text.secondary" }}>Room rent and nursing per day, for patients who do not pay cash. Empty = the price in grey applies.</Typography>
            </Box>
            <IconButton onClick={() => setSpecialFor(null)} aria-label="Close"><CloseRounded /></IconButton>
          </Box>
          <TableContainer sx={{ border: "1px solid", borderColor: "divider", borderRadius: 2 }}>
            <Table size="small">
              <TableHead><TableRow>
                <TableCell sx={{ fontWeight: 600 }}>Who pays</TableCell>
                <TableCell align="right" sx={{ fontWeight: 600 }}>Rent / day</TableCell>
                <TableCell align="right" sx={{ fontWeight: 600 }}>Nursing / day</TableCell>
              </TableRow></TableHead>
              <TableBody>
                {payerRows.map((p) => (
                  <TableRow key={p.key}>
                    <TableCell><Typography variant="body2" sx={{ fontWeight: 600 }}>{p.name}</Typography><Typography variant="caption" sx={{ color: "text.secondary" }}>{p.rateListId ? "insurer / TPA list" : "payer type"}</Typography></TableCell>
                    {(["rent", "nursing"] as const).map((f) => {
                      const ownV = value(specialRoom.roomClassId, p.payerType, p.rateListId, f);
                      return (
                        <TableCell key={f} align="right">
                          <InlinePrice value={ownV} placeholder={applies(specialRoom.roomClassId, p.payerType === "INSURANCE" && p.rateListId ? "INSURANCE" : "CASH", null, f) || "not set"}
                            onChange={(v) => setCell(specialRoom.roomClassId, p.key, { [f]: v })} label={`${p.name} ${f}`}
                            changed={edits[`${specialRoom.roomClassId}|${p.key}`]?.[f] !== undefined} width={88} />
                        </TableCell>
                      );
                    })}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          <Box sx={{ display: "flex", justifyContent: "flex-end", mt: "auto" }}>
            <Button variant="contained" onClick={() => setSpecialFor(null)} sx={{ textTransform: "none" }}>Done</Button>
          </Box>
        </Drawer>
      )}

      {saveOpen && (
        <SaveTariffs
          branchId={branchId} branchName={branchName}
          rows={changed.map(([k, c]) => {
            const [rc, pk] = k.split("|");
            const row = pk.startsWith("L:") ? { payerType: "INSURANCE", rateListId: pk.slice(2) } : { payerType: pk.slice(2), rateListId: null };
            const t = own(rc, row.payerType, row.rateListId);
            return {
              roomClassId: rc, roomName: rooms.find((r) => r.roomClassId === rc)?.name ?? "",
              payerName: payerRows.find((p) => p.key === pk)?.name ?? "Cash", ...row,
              rent: c.rent ?? (t ? shown(t.roomRent) : ""), nursing: c.nursing ?? (t ? shown(t.nursingCharge) : ""),
            };
          })}
          onClose={() => setSaveOpen(false)}
          onSaved={() => { setSaveOpen(false); setEdits({}); qc.invalidateQueries({ queryKey: ["price-book-tariffs"] }); toast.success("Room rates saved"); }}
        />
      )}
    </>
  );
}

type SaveRow = { roomClassId: string; roomName: string; payerName: string; payerType: string; rateListId: string | null; rent: string; nursing: string };

/** Room rates start on a date (today or later), so days already spent keep their rate. */
function SaveTariffs({ rows, branchId, branchName, onClose, onSaved }: { rows: SaveRow[]; branchId: string | null; branchName: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  // Local, as the server checks it: UTC refused a save before 05:30 IST (Dec 31 audit, low).
  const today = todayLocal();
  const [from, setFrom] = useState(today);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    for (const r of rows) {
      if (r.rent === "") { toast.error(`${r.roomName} - ${r.payerName}: a room rent is needed (it cannot be removed here)`); return; }
      if (!validPrice(r.rent) || !validPrice(r.nursing)) { toast.error(`${r.roomName} - ${r.payerName}: a price must be a number`); return; }
    }
    setBusy(true);
    try {
      await axiosInstance.put("/ipd/bed-tariffs", {
        effectiveFrom: from, ...(branchId ? { branchId } : {}),
        rows: rows.map((r) => ({ roomClassId: r.roomClassId, payerType: r.payerType, rateListId: r.rateListId, roomRent: Number(r.rent), nursingCharge: r.nursing === "" ? 0 : Number(r.nursing) })),
      });
      onSaved();
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Couldn't save the room rates"));
    } finally { setBusy(false); }
  };
  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Save {rows.length} room rate{rows.length === 1 ? "" : "s"}{branchId ? ` for ${branchName}` : ""}</DialogTitle>
      <DialogContent dividers>
        <Box component="ul" sx={{ m: 0, pl: 2.5, mb: 2 }}>
          {rows.map((r) => <li key={`${r.roomClassId}${r.payerType}${r.rateListId}`}><Typography variant="body2"><b>{r.roomName}</b>, {r.payerName}: rent {r.rent || "-"}, nursing {r.nursing || "0"} per day</Typography></li>)}
        </Box>
        <TextField type="date" label="Starts from" value={from} onChange={(e) => setFrom(e.target.value)} inputProps={{ min: today }} InputLabelProps={{ shrink: true }} />
        <Alert severity="info" sx={{ mt: 2 }}>Days before this date keep the old rate. Patients already admitted pay the new rate from this date.</Alert>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy} color="inherit">Cancel</Button>
        <Button variant="contained" onClick={save} disabled={busy}>{busy ? "Saving..." : "Save"}</Button>
      </DialogActions>
    </Dialog>
  );
}
