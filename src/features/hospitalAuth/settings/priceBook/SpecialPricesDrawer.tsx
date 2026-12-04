import { useState } from "react";
import { Drawer, Box, Typography, IconButton, Table, TableHead, TableRow, TableCell, TableBody, TableContainer, TextField, MenuItem, Button, Alert } from "@mui/material";
import { CloseRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { useToast } from "@/providers/ToastContext";
import { getApiErrorMessage } from "@/utils/apiError";
import { formatINR } from "@/utils/format";
import InlinePrice from "./InlinePrice";
import { type Item, type RoomClass, type RateList, shown, num, validPrice } from "./types";

/**
 * Special prices of one charge: who pays x room class. Fill only what is
 * different - an empty box shows, in grey, the price that applies (worked out
 * in the order billing uses: payer's list for the room, payer's list for any
 * room, branch / room-class price, IPD price, normal price).
 *
 * Saved through the existing endpoints: room-class prices (the charge itself,
 * with the reason on its price history), a branch's own room-class prices, and
 * each insurer / TPA rate list.
 */
const CASH = "CASH";

export default function SpecialPricesDrawer({ item, branchId, branchName, roomClasses, rateLists, onClose, onSaved }: {
  item: Item; branchId: string | null; branchName: string; roomClasses: RoomClass[]; rateLists: RateList[];
  onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const rooms = roomClasses.filter((r) => r.isActive);
  // Saved values, keyed `${row}|${roomClassId}` (row = CASH or a rateListId; "" = any room).
  const saved = new Map<string, string>();
  if (branchId) for (const p of item.branchPrices ?? []) { if (p.branchId === branchId && p.roomClassId) saved.set(`${CASH}|${p.roomClassId}`, shown(p.price)); }
  else for (const p of item.roomPrices ?? []) saved.set(`${CASH}|${p.roomClassId}`, shown(p.price));
  for (const p of item.listPrices ?? []) saved.set(`${p.rateListId}|${p.roomClassId}`, shown(p.price));

  const [edits, setEdits] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [qfList, setQfList] = useState(rateLists[0]?.rateListId ?? "");
  const [qfPct, setQfPct] = useState("10");
  const val = (k: string) => edits[k] ?? saved.get(k) ?? "";

  // What applies when a box is empty - display only; "Check a price" asks the server.
  const normalIpd = item.ipdPrice != null ? num(item.ipdPrice) : num(item.price);
  const groupClass = (rc: string) => item.roomPrices?.find((p) => p.roomClassId === rc)?.price;
  const cashFor = (rc: string) => {
    const own = val(`${CASH}|${rc}`);
    if (own !== "") return Number(own);
    if (branchId && groupClass(rc) != null) return num(groupClass(rc));
    return normalIpd;
  };
  const fallback = (row: string, rc: string): number => {
    if (row === CASH) return rc ? (branchId && groupClass(rc) != null ? num(groupClass(rc)) : normalIpd) : normalIpd;
    if (rc) { const any = val(`${row}|`); return any !== "" ? Number(any) : cashFor(rc); }
    return normalIpd;
  };
  const changedKeys = Object.keys(edits).filter((k) => (edits[k] ?? "") !== (saved.get(k) ?? ""));

  const quickFill = () => {
    if (!qfList) return;
    const pct = Number(qfPct);
    setEdits((e) => ({ ...e, [`${qfList}|`]: String(Math.round(normalIpd * (100 - pct)) / 100) }));
  };

  const save = async () => {
    if (!changedKeys.length) { onClose(); return; }
    if (reason.trim().length < 3) { toast.error("Write why these prices are changing"); return; }
    if (changedKeys.some((k) => !validPrice(edits[k]))) { toast.error("A price must be a number, like 450"); return; }
    setBusy(true);
    try {
      const cash = changedKeys.filter((k) => k.startsWith(`${CASH}|`));
      if (cash.length && branchId) {
        await axiosInstance.put(`/hospital/soc/items/${item.chargeItemId}/branch-prices`, {
          branchId, prices: cash.map((k) => ({ roomClassId: k.split("|")[1], price: edits[k] === "" ? null : Number(edits[k]) })),
        });
      } else if (cash.length) {
        // The room-class matrix is replaced whole: saved rows plus edits, empties dropped.
        const matrix = rooms.map((r) => ({ roomClassId: r.roomClassId, v: val(`${CASH}|${r.roomClassId}`) })).filter((x) => x.v !== "");
        await axiosInstance.put(`/hospital/soc/items/${item.chargeItemId}`, {
          roomPrices: matrix.map((x) => ({ roomClassId: x.roomClassId, price: Number(x.v) })), reason: reason.trim(),
        });
      }
      for (const list of rateLists) {
        const keys = changedKeys.filter((k) => k.startsWith(`${list.rateListId}|`));
        if (!keys.length) continue;
        await axiosInstance.put(`/hospital/soc/items/${item.chargeItemId}/list-prices`, {
          rateListId: list.rateListId, prices: keys.map((k) => ({ roomClassId: k.split("|")[1], price: edits[k] === "" ? null : Number(edits[k]) })),
        });
      }
      toast.success("Special prices saved");
      onSaved();
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Couldn't save the special prices"));
    } finally { setBusy(false); }
  };

  const typed = item.priceAtBilling || item.ipdPriceAtBilling;
  const rows = [{ id: CASH, name: branchId ? `Cash (${branchName})` : "Cash", sub: "the patient pays" }, ...rateLists.map((l) => ({ id: l.rateListId, name: l.name, sub: "insurer / TPA list" }))];

  return (
    <Drawer anchor="right" open onClose={busy ? undefined : onClose} PaperProps={{ sx: { width: { xs: "100%", sm: 720 }, p: 3, display: "flex", flexDirection: "column", gap: 2 } }}>
      <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1 }}>
        <Box sx={{ flex: 1 }}>
          <Typography variant="h6" sx={{ fontWeight: 700 }}>Special prices</Typography>
          <Typography variant="body2" sx={{ color: "text.secondary" }}>{item.itemName} - normal price {formatINR(num(item.price))}{item.ipdPrice != null ? `, IPD ${formatINR(num(item.ipdPrice))}` : ""}</Typography>
        </Box>
        <IconButton onClick={onClose} disabled={busy} aria-label="Close"><CloseRounded /></IconButton>
      </Box>

      {typed ? (
        <Alert severity="info">This charge is priced at billing, so it has no special prices. Give it a normal price first.</Alert>
      ) : (
        <>
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            Fill only what is <b>different</b>. An empty box uses the price shown in grey. These prices apply to <b>admitted patients</b>; OPD bills use the normal price.
          </Typography>
          <TableContainer sx={{ border: "1px solid", borderColor: "divider", borderRadius: 2 }}>
            <Table size="small" sx={{ "& td": { py: 0.5 } }}>
              <TableHead>
                <TableRow>
                  <TableCell sx={{ fontWeight: 600, position: "sticky", left: 0, bgcolor: "background.paper", minWidth: 150 }}>Room class</TableCell>
                  {rows.map((row) => (
                    <TableCell key={row.id} align="right" sx={{ minWidth: 110, verticalAlign: "bottom" }}>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>{row.name}</Typography>
                      <Typography variant="caption" sx={{ color: "text.secondary" }}>{row.sub}</Typography>
                    </TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {[{ id: "", name: "Any room" }, ...rooms.map((r) => ({ id: r.roomClassId, name: r.name }))].map((room) => (
                  <TableRow key={room.id || "any"}>
                    <TableCell sx={{ position: "sticky", left: 0, bgcolor: "background.paper", fontWeight: room.id ? 500 : 700 }}>{room.name}</TableCell>
                    {rows.map((row) => {
                      const k = `${row.id}|${room.id}`;
                      // Cash "any room" is the normal price, set in the main table.
                      if (row.id === CASH && room.id === "") return <TableCell key={k} align="right"><Typography variant="body2" sx={{ color: "text.disabled", pr: 1 }} title="The normal price - change it in the main list">{shown(normalIpd)}</Typography></TableCell>;
                      return (
                        <TableCell key={k} align="right">
                          <InlinePrice value={val(k)} placeholder={String(fallback(row.id, room.id))} onChange={(v) => setEdits((e) => ({ ...e, [k]: v }))}
                            label={`${row.name} ${room.name}`} changed={(edits[k] ?? saved.get(k) ?? "") !== (saved.get(k) ?? "")} width={90} />
                        </TableCell>
                      );
                    })}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          {rateLists.length === 0 && <Alert severity="info">No insurer / TPA rate lists yet - add them on the Insurance &amp; TPA page.</Alert>}
          {rateLists.length > 0 && (
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center" }}>
              <Typography variant="body2" sx={{ color: "text.secondary" }}>Quick fill:</Typography>
              <TextField select size="small" value={qfList} onChange={(e) => setQfList(e.target.value)} sx={{ minWidth: 180 }}>
                {rateLists.map((l) => <MenuItem key={l.rateListId} value={l.rateListId}>{l.name}</MenuItem>)}
              </TextField>
              <Typography variant="body2" sx={{ color: "text.secondary" }}>= normal price minus</Typography>
              <TextField select size="small" value={qfPct} onChange={(e) => setQfPct(e.target.value)} sx={{ width: 90 }}>
                {["5", "10", "15", "20", "25"].map((p) => <MenuItem key={p} value={p}>{p}%</MenuItem>)}
              </TextField>
              <Button size="small" variant="outlined" onClick={quickFill} sx={{ textTransform: "none" }}>Fill</Button>
            </Box>
          )}
          <TextField label="Why are these prices changing?" value={reason} onChange={(e) => setReason(e.target.value)} size="small" placeholder="e.g. New TPA agreement" />
          <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 1, mt: "auto" }}>
            <Button onClick={onClose} disabled={busy} color="inherit" sx={{ textTransform: "none" }}>Cancel</Button>
            <Button variant="contained" onClick={save} disabled={busy} sx={{ textTransform: "none" }}>{busy ? "Saving..." : changedKeys.length ? `Save ${changedKeys.length} change${changedKeys.length === 1 ? "" : "s"}` : "Done"}</Button>
          </Box>
        </>
      )}
    </Drawer>
  );
}
