import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Box, Typography, Button, Dialog, DialogTitle, DialogContent, DialogActions, TextField, Table, TableHead,
  TableRow, TableCell, TableBody, TableContainer, Alert, Collapse, Chip,
  MenuItem, Autocomplete,
} from "@mui/material";
import { PaymentsRounded, HistoryRounded, AddRounded, ListAltRounded, DeleteOutlineRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { useHospitalAuth } from "@/providers/HospitalAuthContext";
import { useToast } from "@/providers/ToastContext";
import { getApiErrorMessage } from "@/utils/apiError";
import { ListSkeleton } from "@/components/TableRowsSkeleton";
import { BRAND } from "@/styles/accents";
import EditInPriceBook from "./priceBook/EditInPriceBook";
import { PRICE_BOOK_VIEW } from "./priceBook/types";

/**
 * Bed tariffs: what a bed-day costs, per room class and payer type - room rent
 * plus a nursing charge - from a date (workbook data model: bed_tariffs).
 *
 * Saving never overwrites a price: the tariff in force is closed the day the
 * new one starts, so a stay is billed at the rate of each of its days. With no
 * tariff for a payer, the cash tariff applies; with no tariff at all, a bed's
 * own daily charge - exactly how billing worked before tariffs existed.
 *
 * Replaces the old per-class "room rent" box: a cash rent saved here is also
 * the Schedule-of-Charges room rent and each bed's daily charge.
 *
 * Payer rate lists (e.g. "Paramount TPA Rates") are columns of their own: an
 * insured stay whose claim's payer is on a list is billed the list's rent,
 * else the Insurance column's. The hospital admin names the lists and puts
 * the payers on them under "Rate lists".
 */

interface Tariff { tariffId: string; roomClassId: string; payerType: string; rateListId?: string | null; roomRent: string | number; nursingCharge: string | number; effectiveFrom: string; effectiveTo: string | null }
interface TariffsResponse {
  payerTypes: { code: string; label: string }[];
  rateLists: RateList[];
  payers: { payerId: string; payerName: string; payerType: string }[];
  roomClasses: { roomClassId: string; name: string; isActive: boolean }[];
  current: Tariff[];
  upcoming: Tariff[];
  history: Tariff[];
  /** For a branch: the group's tariffs in force, which it follows where it has none. */
  groupCurrent?: Tariff[];
}
interface RateList { rateListId: string; name: string; payerIds: string[] }
const key = (rc: string, p: string) => `${rc}|${p}`;
/** A column: a payer type, or a rate list ("RL:" + its id). */
const colOf = (t: { payerType: string; rateListId?: string | null }) => (t.rateListId ? `RL:${t.rateListId}` : t.payerType);
const short = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export default function BedTariffsDialog({ onClose }: { onClose: () => void; onDone?: () => void }) {
  const toast = useToast();
  const [showHistory, setShowHistory] = useState(false);
  const [newClass, setNewClass] = useState("");
  const [listsOpen, setListsOpen] = useState(false);
  // "" = the group's tariffs (every branch without its own); else one branch's.
  const { availableBranches, isOrgAdmin, activeBranchId } = useHospitalAuth();
  const multiBranch = availableBranches.length > 1;
  const [branchId, setBranchId] = useState<string>(isOrgAdmin ? "" : activeBranchId ?? "");

  const { data, isLoading, refetch } = useQuery<TariffsResponse>({
    queryKey: ["bed-tariffs", branchId],
    queryFn: async () => (await axiosInstance.get("/ipd/bed-tariffs", { params: branchId ? { branchId } : {} })).data.data,
  });
  const group = new Map((data?.groupCurrent ?? []).map((t) => [key(t.roomClassId, colOf(t)), t]));
  const current = new Map((data?.current ?? []).map((t) => [key(t.roomClassId, colOf(t)), t]));
  const upcoming = new Map((data?.upcoming ?? []).map((t) => [key(t.roomClassId, colOf(t)), t]));
  const columns = [
    ...(data?.payerTypes ?? []).map((p) => ({ code: p.code, label: p.label, rateListId: null as string | null })),
    ...(data?.rateLists ?? []).map((l) => ({ code: `RL:${l.rateListId}`, label: l.name, rateListId: l.rateListId as string | null })),
  ];

  const addClass = async () => {
    if (!newClass.trim()) return;
    try {
      await axiosInstance.post("/hospital/soc/room-classes", { name: newClass.trim() });
      setNewClass("");
      refetch();
    } catch (e) {
      toast.error(getApiErrorMessage(e, "Couldn't add that room class"));
    }
  };

  const name = (id: string) => data?.roomClasses.find((c) => c.roomClassId === id)?.name ?? "Room class";
  const payer = (t: Tariff) => (t.rateListId ? data?.rateLists?.find((l) => l.rateListId === t.rateListId)?.name : data?.payerTypes.find((p) => p.code === t.payerType)?.label) ?? t.payerType;
  const rate = (t: Tariff) => `₹${Number(t.roomRent)} + ₹${Number(t.nursingCharge)}`;

  return (
    <Dialog open onClose={onClose} maxWidth="lg" fullWidth>
      <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        <PaymentsRounded sx={{ color: BRAND.action }} /> Bed tariffs - room rent and nursing
      </DialogTitle>
      <DialogContent dividers>
        {isLoading || !data ? <ListSkeleton rows={4} /> : (
          <>
            <Box sx={{ mb: 2 }}><EditInPriceBook view={PRICE_BOOK_VIEW.roomRent} text="Room rent and nursing are changed in the Price Book, from a date you pick. Here you see what is in force." /></Box>
            <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>
              Each rate is per the ward's billing unit: per day in most wards, per hour in recovery and observation, per session in daycare and dialysis, per visit in emergency.
            </Typography>
            {multiBranch && (
              <TextField id="tariff-scope" select size="small" label="Tariffs for" value={branchId} sx={{ mb: 2, minWidth: 280 }}
                onChange={(e) => setBranchId(e.target.value)} SelectProps={{ displayEmpty: true }} InputLabelProps={{ shrink: true }}>
                {isOrgAdmin && <MenuItem value="">The group (every branch without its own)</MenuItem>}
                {availableBranches.map((b) => <MenuItem key={b.branchId} value={b.branchId}>{b.branchName}</MenuItem>)}
              </TextField>
            )}
            {isOrgAdmin && !branchId && (
              <Box sx={{ mb: 2 }}>
                <Button size="small" startIcon={<ListAltRounded />} onClick={() => setListsOpen((v) => !v)} sx={{ textTransform: "none" }}>
                  Rate lists ({data.rateLists?.length ?? 0})
                </Button>
                <Collapse in={listsOpen} unmountOnExit>
                  <RateListsEditor rateLists={data.rateLists ?? []} payers={data.payers ?? []} onSaved={() => { setListsOpen(false); refetch(); }} />
                </Collapse>
              </Box>
            )}
            {data.roomClasses.length === 0 ? (
              <Alert severity="info" sx={{ mb: 2 }}>No room classes switched on yet. Add one below, or switch on a standard bed category in Schedule of Charges → Room classes.</Alert>
            ) : (
              <TableContainer sx={{ mb: 1 }}>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ fontWeight: 700 }}>Room class</TableCell>
                      {columns.map((p) => <TableCell key={p.code} sx={{ fontWeight: 700 }}>{p.label}</TableCell>)}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {data.roomClasses.map((rc) => (
                      <TableRow key={rc.roomClassId}>
                        <TableCell sx={{ fontWeight: 600 }}>
                          {rc.name}{!rc.isActive && <Chip label="switched off" size="small" sx={{ ml: 1, height: 18 }} />}
                        </TableCell>
                        {columns.map((p) => {
                          const k = key(rc.roomClassId, p.code);
                          const t = current.get(k);
                          const g = group.get(k);
                          const next = upcoming.get(k);
                          return (
                            <TableCell key={p.code}>
                              {t ? rate(t) : <Typography component="span" variant="body2" sx={{ color: "text.disabled" }}>{g ? `${rate(g)} (group)` : "-"}</Typography>}
                              {next && <Typography variant="caption" sx={{ color: "text.secondary", display: "block" }}>From {short(next.effectiveFrom)}: {rate(next)}</Typography>}
                            </TableCell>
                          );
                        })}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
            <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mb: 2 }}>
              Rent + nursing. A dash bills at the cash rate (an insurer / TPA list falls back to Insurance first).
            </Typography>

            <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
              <TextField size="small" placeholder="Add a room class (e.g. Deluxe)" value={newClass} onChange={(e) => setNewClass(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addClass(); } }} sx={{ width: 240 }} />
              <Button startIcon={<AddRounded />} onClick={addClass} disabled={!newClass.trim()} sx={{ textTransform: "none" }}>Add</Button>
            </Box>

            {data.history.length > 0 && (
              <Box sx={{ mt: 2 }}>
                <Button size="small" startIcon={<HistoryRounded />} onClick={() => setShowHistory((v) => !v)} sx={{ textTransform: "none" }}>
                  {showHistory ? "Hide" : "Show"} earlier tariffs ({data.history.length})
                </Button>
                <Collapse in={showHistory}>
                  <Table size="small" sx={{ mt: 1 }}>
                    <TableBody>
                      {data.history.map((t) => (
                        <TableRow key={t.tariffId}>
                          <TableCell>{name(t.roomClassId)}</TableCell>
                          <TableCell>{payer(t)}</TableCell>
                          <TableCell>₹{Number(t.roomRent)} + ₹{Number(t.nursingCharge)} nursing</TableCell>
                          <TableCell sx={{ color: "text.secondary" }}>{short(t.effectiveFrom)} – {t.effectiveTo ? short(t.effectiveTo) : "…"}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Collapse>
              </Box>
            )}
          </>
        )}
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button variant="contained" onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * The hospital admin's rate lists and the payers on each, saved whole. A payer
 * is on one list at most; a list with rents cannot be removed (the server says so).
 */
// Also on the Insurance & TPA page.
export function RateListsEditor({ rateLists, payers, onSaved }: { rateLists: RateList[]; payers: TariffsResponse["payers"]; onSaved: () => void }) {
  const toast = useToast();
  const [lists, setLists] = useState<{ rateListId: string | null; name: string; payerIds: string[] }[]>(() => rateLists.map((l) => ({ ...l })));
  const [saving, setSaving] = useState(false);
  const byId = new Map(payers.map((p) => [p.payerId, p]));
  const taken = (i: number) => new Set(lists.flatMap((l, j) => (j === i ? [] : l.payerIds)));
  const set = (i: number, patch: Partial<(typeof lists)[number]>) => setLists((prev) => prev.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const save = async () => {
    setSaving(true);
    try {
      await axiosInstance.put("/ipd/bed-tariffs/rate-lists", { rateLists: lists.map((l) => ({ ...l, name: l.name.trim() })) });
      toast.success("Rate lists saved");
      onSaved();
    } catch (e) {
      toast.error(getApiErrorMessage(e, "Couldn't save the rate lists"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Box sx={{ mt: 1, p: 2, border: 1, borderColor: "divider", borderRadius: 1 }}>
      <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>
        A rate list is the room rent an insurer or TPA has agreed with the hospital. Put each payer on the list it bills by; a payer on no list is billed the Insurance rent.
      </Typography>
      {lists.map((l, i) => (
        <Box key={l.rateListId ?? `new-${i}`} sx={{ display: "flex", gap: 1, alignItems: "flex-start", mb: 1.5 }}>
          <TextField size="small" label="Rate list" value={l.name} onChange={(e) => set(i, { name: e.target.value })} slotProps={{ htmlInput: { maxLength: 80 } }} sx={{ width: 220 }} />
          <Autocomplete multiple size="small" sx={{ flex: 1 }}
            options={payers.filter((p) => !taken(i).has(p.payerId)).map((p) => p.payerId)}
            value={l.payerIds.filter((id) => byId.has(id))}
            getOptionLabel={(id) => byId.get(id)?.payerName ?? id}
            onChange={(_, v) => set(i, { payerIds: v })}
            renderInput={(params) => <TextField {...params} label="Payers on this list" />} />
          <Button color="inherit" onClick={() => setLists((prev) => prev.filter((_, j) => j !== i))} aria-label={`Remove ${l.name || "rate list"}`} sx={{ minWidth: 0, mt: 0.5 }}>
            <DeleteOutlineRounded fontSize="small" />
          </Button>
        </Box>
      ))}
      <Box sx={{ display: "flex", gap: 1 }}>
        <Button size="small" startIcon={<AddRounded />} onClick={() => setLists((prev) => [...prev, { rateListId: null, name: "", payerIds: [] }])} sx={{ textTransform: "none" }}>Add a rate list</Button>
        <Button size="small" variant="contained" onClick={save} disabled={saving || lists.some((l) => !l.name.trim())} sx={{ ml: "auto" }}>
          {saving ? "Saving…" : "Save rate lists"}
        </Button>
      </Box>
    </Box>
  );
}
