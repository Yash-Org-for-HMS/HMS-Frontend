import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Box, Typography, TextField, MenuItem, Button, Alert, CircularProgress, Dialog, DialogTitle, DialogContent, DialogActions,
} from "@mui/material";
import { ContentPasteRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { useToast } from "@/providers/ToastContext";
import { getApiErrorMessage } from "@/utils/apiError";
import SheetGrid, { type SheetColumn, type SheetChange } from "@/components/table/SheetGrid";
import { SaveBar, ReasonDialog } from "./SaveParts";
import type { RateList } from "./types";
import { chargeIndex, norm } from "./rateCardMatch";

/**
 * Price Book > Insurer rate cards: one insurer's whole card, every charge down
 * the side and every room class across the top, typed or pasted like a
 * spreadsheet. A cell holds the list's own price; an empty cell shows in grey
 * what the patient pays without it. Saved with one reason; nothing changes
 * until then.
 */

type CardRow = { chargeItemId: string; itemName: string; itemCode: string | null; categoryName: string; card: Record<string, number>; standard: Record<string, number> };
type Card = { list: RateList; roomClasses: { roomClassId: string; name: string }[]; rows: CardRow[] };

const EVERY = "";
const colKey = (roomClassId: string) => `rc:${roomClassId}`;
const classOf = (key: string) => key.slice(3);
/** "1,200" or "₹ 1200.00" as typed or pasted. */
const clean = (v: string) => v.replace(/[₹,\s]/g, "").replace(/^rs\.?/i, "");
const isPrice = (v: string) => v === "" || (/^\d+(\.\d{1,2})?$/.test(clean(v)) && Number(clean(v)) >= 0);

export default function RateCardView({ search, onDirty }: { search: string; onDirty: (n: number) => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { data: lists = [] } = useQuery<RateList[]>({
    queryKey: ["price-book-rate-lists"],
    queryFn: async () => (await axiosInstance.get("/claims/rate-lists")).data.data ?? [],
  });
  const [listId, setListId] = useState("");
  const activeList = listId || lists[0]?.rateListId || "";
  const { data: card, isLoading } = useQuery<Card>({
    queryKey: ["rate-card", activeList],
    queryFn: async () => (await axiosInstance.get("/hospital/soc/rate-card", { params: { rateListId: activeList } })).data.data,
    enabled: !!activeList,
  });
  // Typed values by "chargeItemId|roomClassId" ("" = remove the list's price).
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [saveOpen, setSaveOpen] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);

  const saved = (r: CardRow, c: string) => (r.card[c] != null ? String(r.card[c]) : "");
  const key = (r: CardRow, c: string) => `${r.chargeItemId}|${c}`;
  const shownValue = (r: CardRow, c: string) => edits[key(r, c)] ?? saved(r, c);
  const isChanged = (r: CardRow, c: string) => {
    const e = edits[key(r, c)];
    return e !== undefined && (e === "" ? saved(r, c) !== "" : !isPrice(e) || Number(clean(e)) !== r.card[c]);
  };
  const changes = (card?.rows ?? []).flatMap((r) =>
    [EVERY, ...card!.roomClasses.map((x) => x.roomClassId)].filter((c) => isChanged(r, c)).map((c) => ({ r, c, v: edits[key(r, c)] })));
  const bad = changes.filter((x) => !isPrice(x.v));
  useEffect(() => { onDirty(changes.length); }, [changes.length, onDirty]);

  const switchList = (id: string) => {
    if (changes.length && !window.confirm("You have unsaved prices on this card. Switch without saving?")) return;
    setEdits({}); setListId(id);
  };

  const q = norm(search);
  const rows = useMemo(() => (card?.rows ?? []).filter((r) => !q || norm(`${r.itemName} ${r.itemCode ?? ""} ${r.categoryName}`).includes(q)), [card, q]);
  const columns: SheetColumn[] = [
    { key: "name", label: "Charge", width: 300 },
    { key: "list", label: "List", width: 150 },
    { key: colKey(EVERY), label: "Every room", width: 120, editable: true, align: "right" },
    ...(card?.roomClasses ?? []).map((c) => ({ key: colKey(c.roomClassId), label: c.name, width: 120, editable: true, align: "right" as const })),
  ];
  const value = (r: CardRow, col: string) => (col === "name" ? r.itemName : col === "list" ? r.categoryName : shownValue(r, classOf(col)));
  // Empty cell: the list's every-room price, else the hospital's own (billing's order).
  const placeholder = (r: CardRow, col: string) => {
    if (!col.startsWith("rc:")) return "";
    const c = classOf(col);
    const every = c !== EVERY ? shownValue(r, EVERY) : "";
    return every !== "" && isPrice(every) ? clean(every) : String(r.standard[c] ?? r.standard[EVERY] ?? "");
  };
  const onChange = (cs: SheetChange[]) => setEdits((all) => {
    const next = { ...all };
    for (const ch of cs) next[key(rows[ch.row], classOf(ch.col))] = ch.value;
    return next;
  });

  const save = async (reason: string) => {
    try {
      const cells = changes.map((x) => ({ chargeItemId: x.r.chargeItemId, roomClassId: x.c, price: x.v === "" ? null : Number(clean(x.v)) }));
      const res = (await axiosInstance.put("/hospital/soc/rate-card", { rateListId: activeList, reason, cells })).data.data;
      toast.success(`Saved: ${res.added} added, ${res.changed} changed, ${res.removed} removed`);
      setEdits({}); setSaveOpen(false);
      await qc.invalidateQueries({ queryKey: ["rate-card", activeList] });
      qc.invalidateQueries({ queryKey: ["price-book-items"] });
    } catch (e) {
      throw new Error(getApiErrorMessage(e, "Could not save the card"), { cause: e });
    }
  };

  if (!lists.length) {
    return <Box sx={{ p: 3 }}><Alert severity="info">No insurer rate lists yet. Add one in Insurance &amp; TPA, then fill its card here.</Alert></Box>;
  }
  const className = (c: string) => (c === EVERY ? "every room" : card?.roomClasses.find((x) => x.roomClassId === c)?.name ?? "room");

  return (
    <Box sx={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      <Box sx={{ display: "flex", gap: 1.5, alignItems: "center", flexWrap: "wrap", px: 2, py: 1.25, borderBottom: "1px solid", borderColor: "divider" }}>
        <TextField select size="small" label="Insurer rate list" value={activeList} onChange={(e) => switchList(e.target.value)} sx={{ minWidth: 260 }}>
          {lists.map((l) => <MenuItem key={l.rateListId} value={l.rateListId}>{l.name}</MenuItem>)}
        </TextField>
        <Typography variant="caption" sx={{ color: "text.secondary", flex: "1 1 260px" }}>
          Click a cell and type, or paste a block copied from Excel. Grey = what the patient pays if the cell stays empty. Delete clears a cell. Same at every branch.
        </Typography>
        <Button size="small" variant="outlined" startIcon={<ContentPasteRounded />} onClick={() => setPasteOpen(true)} disabled={!card} sx={{ textTransform: "none" }}>
          Paste a card
        </Button>
      </Box>
      {bad.length > 0 && <Alert severity="error" sx={{ borderRadius: 0 }}>{bad.length} cell{bad.length === 1 ? " is" : "s are"} not a price (shown in red). Fix or clear {bad.length === 1 ? "it" : "them"} to save.</Alert>}
      {isLoading || !card ? (
        <Box sx={{ p: 4, textAlign: "center" }}><CircularProgress size={24} /></Box>
      ) : (
        <Box sx={{ flex: 1, minHeight: 0 }}>
          <SheetGrid columns={columns} rows={rows} value={value} placeholder={placeholder}
            changed={(r, col) => isChanged(r, classOf(col))} invalid={(r, col) => !isPrice(shownValue(r, classOf(col)))}
            onChange={onChange} height="100%" emptyText={search ? `Nothing matches "${search}".` : "No charges to price yet."} />
        </Box>
      )}
      <SaveBar count={changes.length} onUndo={() => setEdits({})} onSave={() => (bad.length ? toast.error("Fix the cells in red first") : setSaveOpen(true))} />
      {saveOpen && (
        <ReasonDialog title={`Save ${card?.list.name ?? "the card"}`} onClose={() => setSaveOpen(false)} onSave={save}
          note="Insured stays on this list are billed these prices from now on. Bills already made never change."
          lines={changes.slice(0, 200).map((x) => `${x.r.itemName}, ${className(x.c)}: ${x.v === "" ? "removed (normal price)" : clean(x.v)}`)
            .concat(changes.length > 200 ? [`... and ${changes.length - 200} more`] : [])} />
      )}
      {pasteOpen && card && (
        <PasteCardDialog card={card} onClose={() => setPasteOpen(false)}
          onApply={(cs) => { setEdits((all) => ({ ...all, ...cs })); setPasteOpen(false); toast.success(`${Object.keys(cs).length} prices placed - check them, then save`); }} />
      )}
    </Box>
  );
}

/**
 * A card pasted with its charge names: the first column is the charge (name or
 * code, as in the Schedule of Charges), the rest are prices, one column per room
 * class picked below. Only exact names match - a wrong match would bill the
 * wrong price - and the rest are listed so they can be fixed and pasted again.
 */
function PasteCardDialog({ card, onClose, onApply }: { card: Card; onClose: () => void; onApply: (edits: Record<string, string>) => void }) {
  const [text, setText] = useState("");
  const lines = useMemo(() => text.replace(/\r/g, "").split("\n").map((l) => l.split("\t")).filter((cells) => cells.some((c) => c.trim())), [text]);
  const width = Math.max(0, ...lines.map((l) => l.length)) - 1;
  const targets = [{ id: EVERY, name: "Every room" }, ...card.roomClasses.map((c) => ({ id: c.roomClassId, name: c.name }))];
  // A header row naming room classes sets the columns; otherwise they follow the card's order.
  const header = lines[0] && lines[0].slice(1).some((c) => targets.some((t) => norm(t.name) === norm(c))) ? lines[0] : null;
  const [mapping, setMapping] = useState<Record<number, string>>({});
  const targetFor = (j: number) => mapping[j] ?? (header
    ? targets.find((t) => norm(t.name) === norm(header[j + 1] ?? ""))?.id ?? "skip"
    : card.roomClasses[j]?.roomClassId ?? "skip");

  const byName = useMemo(() => chargeIndex(card.rows), [card]);
  const body = header ? lines.slice(1) : lines;
  const matched = body.map((l) => ({ l, row: byName.get(norm(l[0] ?? "")) ?? undefined, twice: byName.get(norm(l[0] ?? "")) === null }));
  const unmatched = matched.filter((m) => !m.row && !m.twice && (m.l[0] ?? "").trim());
  const ambiguous = matched.filter((m) => m.twice);
  const placed: Record<string, string> = {};
  let badCells = 0;
  for (const { l, row } of matched) {
    if (!row) continue;
    for (let j = 0; j < width; j++) {
      const t = targetFor(j), v = (l[j + 1] ?? "").trim();
      if (t === "skip" || v === "") continue;
      if (!isPrice(v)) { badCells++; continue; }
      placed[`${row.chargeItemId}|${t}`] = clean(v);
    }
  }

  return (
    <Dialog open onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>Paste a card</DialogTitle>
      <DialogContent dividers>
        <Typography variant="body2" sx={{ color: "text.secondary", mb: 1.5 }}>
          Copy from Excel and paste below: first column the charge name (or code) exactly as in the Schedule of Charges, then one column of prices per room. A first row with room names sets the columns.
        </Typography>
        <TextField multiline minRows={6} maxRows={12} fullWidth value={text} onChange={(e) => { setText(e.target.value); setMapping({}); }}
          placeholder={"Charge\tTwin Sharing\tPrivate\nECG\t350\t420"} inputProps={{ style: { fontFamily: "monospace", fontSize: 13 } }} />
        {width > 0 && (
          <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap", mt: 2 }}>
            {Array.from({ length: width }, (_, j) => (
              <TextField key={j} select size="small" label={`Column ${j + 2}${header?.[j + 1] ? ` (${header[j + 1]})` : ""}`} value={targetFor(j)}
                onChange={(e) => setMapping({ ...mapping, [j]: e.target.value })} sx={{ minWidth: 200 }}>
                <MenuItem value="skip"><em>Leave out</em></MenuItem>
                {targets.map((t) => <MenuItem key={t.id || "every"} value={t.id}>{t.name}</MenuItem>)}
              </TextField>
            ))}
          </Box>
        )}
        {body.length > 0 && (
          <Alert severity={unmatched.length || ambiguous.length || badCells ? "warning" : "success"} sx={{ mt: 2 }}>
            {matched.filter((m) => m.row).length} of {body.length} rows matched a charge; {Object.keys(placed).length} prices to place.
            {badCells > 0 && ` ${badCells} cell${badCells === 1 ? " is" : "s are"} not a price and left out.`}
            {unmatched.length > 0 && (
              <Box component="span" sx={{ display: "block", mt: 0.5 }}>
                Not found: {unmatched.slice(0, 12).map((m) => m.l[0].trim()).join(", ")}{unmatched.length > 12 ? ` and ${unmatched.length - 12} more` : ""}. Rename them to the Schedule of Charges name, or add those charges first.
              </Box>
            )}
            {ambiguous.length > 0 && (
              <Box component="span" sx={{ display: "block", mt: 0.5 }}>
                More than one charge is called: {ambiguous.slice(0, 12).map((m) => m.l[0].trim()).join(", ")}{ambiguous.length > 12 ? ` and ${ambiguous.length - 12} more` : ""}. Left out - use the charge code instead.
              </Box>
            )}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} color="inherit">Cancel</Button>
        <Button variant="contained" disabled={!Object.keys(placed).length} onClick={() => onApply(placed)}>Place {Object.keys(placed).length} prices</Button>
      </DialogActions>
    </Dialog>
  );
}
