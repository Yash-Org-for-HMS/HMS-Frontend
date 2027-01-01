import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert, Autocomplete, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, InputAdornment,
  MenuItem, Paper, Stack, Switch, Tab, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tabs, TextField, Tooltip, Typography,
} from "@mui/material";
import { AddRounded, EditRounded, Inventory2Rounded, RemoveCircleOutlineRounded, SearchRounded, FactCheckRounded, OutboxRounded, AssignmentReturnRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import PageHeader from "@/components/layout/PageHeader";
import ErrorState from "@/components/ErrorState";
import Mascot from "@/components/Mascot";
import DetailSkeleton from "@/components/skeletons/DetailSkeleton";
import { useToast } from "@/providers/ToastContext";
import { useHospitalAuth } from "@/providers/HospitalAuthContext";
import { hasRole } from "@/constants/roles";
import { getApiErrorMessage, apiErrorText } from "@/utils/apiError";
import { formatDateTime } from "@/utils/format";
import { SEMANTIC } from "@/styles/accents";
import { RequestsWaiting, type WaitingRequest } from "./StoreRequestsWaiting";

// The store room (backend storeRoom.service): what a branch keeps that is not
// used up and is not medicine - spare beds, equipment, linen. Counted items are
// a number; tagged items are counted by their units, each with an asset tag.
// Stock lent to a ward is "out" until it comes back or is written off there.

type Category = "BEDS_FURNITURE" | "EQUIPMENT" | "LINEN" | "OTHER";
type Condition = "WORKING" | "NEEDS_REPAIR" | "CONDEMNED";
type Reason = "DAMAGED" | "CONDEMNED" | "LOST" | "MOVED_OUT" | "OTHER";
interface Item {
  storeItemId: string; itemName: string; category: Category; tracking: "COUNT" | "TAGGED"; unit: string | null; notes: string | null;
  quantity: number; isActive: boolean; branchId: string; branchName?: string | null; inStore: number; needsRepair?: number;
  reorderLevel: number | null; out: number; low?: boolean;
}
interface Unit { storeAssetId: string; assetTag: string; serialNumber: string | null; condition: Condition; status: "IN_STORE" | "ISSUED" | "REMOVED"; notes: string | null; removedAt: string | null }
interface Movement { storeMovementId: string; kind: "ADD" | "REMOVE" | "COUNT" | "CONDITION" | "ISSUE" | "RETURN" | "NOT_BACK"; change: number; quantityAfter: number; reason: string | null; note: string | null; place: string | null; createdAt: string; byName: string | null; assetTag: string | null }
interface Loan {
  storeLoanId: string; storeItemId: string; storeAssetId: string | null; assetTag: string | null; issuedTo: string; receivedBy: string | null;
  quantity: number; returnedQty: number; notBackQty: number; outstanding: number; note: string | null; issuedAt: string;
  itemName?: string; unit?: string | null; issuedByName?: string | null; branchName?: string | null;
}
interface ItemDetail extends Item { units: Unit[]; movements: Movement[]; loans: Loan[] }

const CATEGORY_LABEL: Record<Category, string> = { BEDS_FURNITURE: "Beds & furniture", EQUIPMENT: "Medical equipment", LINEN: "Linen", OTHER: "Other" };
const CONDITION_LABEL: Record<Condition, string> = { WORKING: "Working", NEEDS_REPAIR: "Needs repair", CONDEMNED: "Condemned" };
const REASON_LABEL: Record<string, string> = { DAMAGED: "Damaged", CONDEMNED: "Condemned", LOST: "Lost", MOVED_OUT: "Moved out", OTHER: "Other", WORKING: "Working", NEEDS_REPAIR: "Needs repair" };
const KIND_LABEL: Record<Movement["kind"], string> = { ADD: "Added", REMOVE: "Removed", COUNT: "Counted", CONDITION: "Condition", ISSUE: "Issued", RETURN: "Returned", NOT_BACK: "Not back" };
const daysSince = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
const daysText = (iso: string) => { const d = daysSince(iso); return d === 0 ? "today" : d === 1 ? "1 day" : `${d} days`; };
const conditionColor = (c: Condition) => (c === "WORKING" ? SEMANTIC.success : c === "NEEDS_REPAIR" ? SEMANTIC.warning : SEMANTIC.danger);
const headCell = { color: "text.secondary", fontWeight: 700, fontSize: "0.75rem", textTransform: "uppercase", borderColor: "divider" } as const;

export default function StoreRoomPage() {
  const { user, activeBranchId } = useHospitalAuth();
  const canEdit = hasRole(user, "STORE_KEEPER", "H_ADMIN", "B_ADMIN");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<Category | "">("");
  const [showOff, setShowOff] = useState(false);
  const [lowOnly, setLowOnly] = useState(false);
  const [view, setView] = useState<"items" | "out" | "requests">("items");
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const { data: items = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ["store-items", activeBranchId ?? "all", showOff],
    queryFn: async () => (await axiosInstance.get("/store-room/items", { params: showOff ? { includeInactive: "true" } : {} })).data.data as Item[],
  });
  const { data: loans = [], refetch: refetchLoans, isError: loansFailed, error: loansError } = useQuery({
    queryKey: ["store-loans", activeBranchId ?? "all"],
    queryFn: async () => (await axiosInstance.get("/store-room/loans")).data.data as Loan[],
  });
  // A failed load says so: an empty list read as "No requests waiting" (Dec 31 audit, low).
  const { data: requests = [], refetch: refetchRequests, isError: requestsFailed, error: requestsError } = useQuery({
    queryKey: ["store-requests-waiting", activeBranchId ?? "all"],
    queryFn: async () => (await axiosInstance.get("/store-room/requests")).data.data as WaitingRequest[],
    refetchInterval: 60_000,
  });
  const lowCount = items.filter((i) => i.low).length;
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((i) => (!category || i.category === category) && (!lowOnly || i.low) && (!q || i.itemName.toLowerCase().includes(q)));
  }, [items, search, category, lowOnly]);
  const refreshAll = () => { refetch(); refetchLoans(); refetchRequests(); };
  const allBranches = !activeBranchId;

  if (isLoading) return <DetailSkeleton />;
  if (isError) return <ErrorState message={apiErrorText(error)} onRetry={() => refetch()} />;

  return (
    <Box>
      <PageHeader
        title="Store room"
        subtitle="Spare beds, equipment and linen kept in this branch's store room. Medicines and consumables are kept in Pharmacy."
        actions={canEdit && (
          <Tooltip title={allBranches ? "Choose a branch in the top bar first" : ""}>
            <span><Button variant="contained" startIcon={<AddRounded />} disabled={allBranches} onClick={() => setAdding(true)} sx={{ textTransform: "none" }}>Add item</Button></span>
          </Tooltip>
        )}
      />
      {allBranches && <Alert severity="info" sx={{ mb: 2 }}>Showing every branch. Choose a branch in the top bar to add or change stock.</Alert>}

      <Tabs value={view} onChange={(_e, v) => setView(v)} sx={{ mb: 2 }}>
        <Tab value="items" label="Items" sx={{ textTransform: "none" }} />
        <Tab value="out" label={`Out on issue (${loansFailed ? "?" : loans.length})`} sx={{ textTransform: "none" }} />
        <Tab value="requests" label={`Requests (${requestsFailed ? "?" : requests.length})`} sx={{ textTransform: "none", ...(requests.length ? { color: SEMANTIC.warning, fontWeight: 700 } : {}) }} />
      </Tabs>

      {view === "requests" ? (requestsFailed ? <ErrorState message={apiErrorText(requestsError)} onRetry={() => refetchRequests()} /> : <RequestsWaiting requests={requests} canEdit={canEdit} allBranches={allBranches} onChanged={refreshAll} />) :
      view === "out" ? (loansFailed ? <ErrorState message={apiErrorText(loansError)} onRetry={() => refetchLoans()} /> : <OutNow loans={loans} canEdit={canEdit} allBranches={allBranches} onChanged={refreshAll} />) : (
      <Paper elevation={0} sx={{ borderRadius: 3, border: "1px solid", borderColor: "divider" }}>
        <Stack direction={{ xs: "column", md: "row" }} spacing={2} sx={{ p: 2, alignItems: { md: "center" }, borderBottom: "1px solid", borderColor: "divider" }}>
          <TextField size="small" placeholder="Search items..." value={search} onChange={(e) => setSearch(e.target.value)} sx={{ minWidth: 280 }}
            InputProps={{ startAdornment: <InputAdornment position="start"><SearchRounded fontSize="small" sx={{ color: "text.secondary" }} /></InputAdornment> }} />
          <TextField select size="small" label="Category" value={category} onChange={(e) => setCategory(e.target.value as Category | "")} sx={{ minWidth: 200 }}>
            <MenuItem value="">All categories</MenuItem>
            {(Object.keys(CATEGORY_LABEL) as Category[]).map((c) => <MenuItem key={c} value={c}>{CATEGORY_LABEL[c]}</MenuItem>)}
          </TextField>
          <Chip label={`Low stock (${lowCount})`} clickable onClick={() => setLowOnly(!lowOnly)} color={lowOnly ? "warning" : "default"} variant={lowOnly ? "filled" : "outlined"} sx={{ fontWeight: 600 }} />
          <FormControlLabel control={<Switch checked={showOff} onChange={(e) => setShowOff(e.target.checked)} />} label="Show items taken off the list" />
          <Box sx={{ flex: 1 }} />
          <Typography variant="caption" sx={{ color: "text.secondary" }}>{shown.length} item{shown.length === 1 ? "" : "s"}</Typography>
        </Stack>
        {items.length === 0 ? (
          <Mascot pose="nothing-here-yet" title="The store room is empty" subtitle={canEdit ? "Use Add item for spare beds, equipment or linen." : undefined} />
        ) : (
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  {["Item", "Category", "Kept as", "In store", "Out on issue", "Needs repair", ...(allBranches ? ["Branch"] : []), ""].map((h) => <TableCell key={h} sx={headCell}>{h}</TableCell>)}
                </TableRow>
              </TableHead>
              <TableBody>
                {shown.length === 0 && (
                  <TableRow><TableCell colSpan={8} sx={{ border: 0, py: 3 }}><Mascot pose="nothing-here-yet" subtitle="No items match." size={110} /></TableCell></TableRow>
                )}
                {shown.map((i) => (
                  <TableRow key={i.storeItemId} hover onClick={() => setOpenId(i.storeItemId)} sx={{ cursor: "pointer", opacity: i.isActive ? 1 : 0.55 }}>
                    <TableCell sx={{ borderColor: "divider", fontWeight: 600 }}>{i.itemName}{!i.isActive && <Chip size="small" label="Off the list" sx={{ ml: 1 }} />}</TableCell>
                    <TableCell sx={{ borderColor: "divider" }}>{CATEGORY_LABEL[i.category]}</TableCell>
                    <TableCell sx={{ borderColor: "divider", color: "text.secondary" }}>{i.tracking === "TAGGED" ? "Tagged units" : "Count"}</TableCell>
                    <TableCell sx={{ borderColor: "divider", fontWeight: 700 }}>
                      {i.inStore}{i.unit ? <Typography component="span" variant="body2" sx={{ color: "text.secondary", ml: 0.5 }}>{i.unit}</Typography> : null}
                      {i.low && <Tooltip title={`At or below the low-stock level of ${i.reorderLevel}`}><Chip size="small" label="Low" sx={{ ml: 1, bgcolor: `${SEMANTIC.warning}1f`, color: SEMANTIC.warning, fontWeight: 700 }} /></Tooltip>}
                    </TableCell>
                    <TableCell sx={{ borderColor: "divider" }}>{i.out ? i.out : <Typography variant="body2" sx={{ color: "text.disabled" }}>-</Typography>}</TableCell>
                    <TableCell sx={{ borderColor: "divider" }}>
                      {i.needsRepair ? <Chip size="small" label={i.needsRepair} sx={{ bgcolor: `${SEMANTIC.warning}1f`, color: SEMANTIC.warning, fontWeight: 700 }} /> : <Typography variant="body2" sx={{ color: "text.disabled" }}>-</Typography>}
                    </TableCell>
                    {allBranches && <TableCell sx={{ borderColor: "divider" }}>{i.branchName}</TableCell>}
                    <TableCell align="right" sx={{ borderColor: "divider" }}><Inventory2Rounded fontSize="small" sx={{ color: "text.disabled" }} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Paper>
      )}

      {adding && <AddItemDialog onClose={() => setAdding(false)} onDone={() => { setAdding(false); refetch(); }} />}
      {openId && <ItemDialog id={openId} canEdit={canEdit} onClose={() => setOpenId(null)} onChanged={refreshAll} />}
    </Box>
  );
}

function AddItemDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ itemName: "", category: "BEDS_FURNITURE" as Category, tracking: "COUNT" as "COUNT" | "TAGGED", unit: "", quantity: "", reorderLevel: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    setBusy(true);
    try {
      await axiosInstance.post("/store-room/items", { ...f, quantity: f.tracking === "COUNT" && f.quantity ? Number(f.quantity) : undefined, reorderLevel: f.reorderLevel === "" ? undefined : Number(f.reorderLevel) });
      toast.success("Item added");
      onDone();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Could not add the item"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Add store item</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField label="Item name" required value={f.itemName} onChange={set("itemName")} inputProps={{ maxLength: 120 }} placeholder="e.g. Extra bed, Cardiac monitor, Bedsheet" />
          <TextField select label="Category" value={f.category} onChange={set("category")}>
            {(Object.keys(CATEGORY_LABEL) as Category[]).map((c) => <MenuItem key={c} value={c}>{CATEGORY_LABEL[c]}</MenuItem>)}
          </TextField>
          <TextField select label="Keep as" value={f.tracking} onChange={set("tracking")}
            helperText={f.tracking === "COUNT" ? "Just a number - for beds, stands, linen." : "Each unit gets its own asset tag - for monitors, pumps, ventilators. Add the units after saving."}>
            <MenuItem value="COUNT">Count</MenuItem>
            <MenuItem value="TAGGED">Tagged units</MenuItem>
          </TextField>
          <Stack direction="row" spacing={2}>
            <TextField label="Unit (optional)" value={f.unit} onChange={set("unit")} inputProps={{ maxLength: 30 }} placeholder="e.g. bed, piece, set" sx={{ flex: 1 }} />
            {f.tracking === "COUNT" && <TextField label="In store now" type="number" value={f.quantity} onChange={set("quantity")} inputProps={{ min: 0 }} sx={{ flex: 1 }} />}
          </Stack>
          <TextField label="Low-stock warning at (optional)" type="number" value={f.reorderLevel} onChange={set("reorderLevel")} inputProps={{ min: 0 }}
            helperText="Marked Low when what is in the store falls to this number or below." />
          <TextField label="Notes (optional)" value={f.notes} onChange={set("notes")} multiline minRows={2} inputProps={{ maxLength: 500 }} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} sx={{ textTransform: "none" }}>Cancel</Button>
        <Button variant="contained" disabled={busy || !f.itemName.trim()} onClick={save} sx={{ textTransform: "none" }}>Add item</Button>
      </DialogActions>
    </Dialog>
  );
}

function ItemDialog({ id, canEdit, onClose, onChanged }: { id: string; canEdit: boolean; onClose: () => void; onChanged: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [tab, setTab] = useState(0);
  const [action, setAction] = useState<"add" | "remove" | "count" | "unit" | "edit" | "issue" | null>(null);
  const [issuing, setIssuing] = useState<Unit | null>(null);
  const [returning, setReturning] = useState<Loan | null>(null);
  const { data: item, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["store-item", id],
    queryFn: async () => (await axiosInstance.get(`/store-room/items/${id}`)).data.data as ItemDetail,
  });
  const done = (msg: string) => {
    toast.success(msg);
    setAction(null);
    refetch();
    onChanged();
    qc.invalidateQueries({ queryKey: ["store-items"] });
  };
  const run = async (call: () => Promise<unknown>, msg: string, failMsg: string) => {
    try {
      await call();
      done(msg);
    } catch (err) {
      toast.error(getApiErrorMessage(err, failMsg));
    }
  };

  const unitsIn = item?.units.filter((u) => u.status === "IN_STORE") ?? [];
  const unitsIssued = item?.units.filter((u) => u.status === "ISSUED") ?? [];
  const unitsOut = item?.units.filter((u) => u.status === "REMOVED") ?? [];
  const loanOf = new Map((item?.loans ?? []).filter((l) => l.storeAssetId).map((l) => [l.storeAssetId!, l]));

  return (
    <Dialog open onClose={onClose} maxWidth="md" fullWidth>
      {isLoading || !item ? (
        <DialogContent>{isError ? <ErrorState message={apiErrorText(error)} onRetry={() => refetch()} /> : <DetailSkeleton />}</DialogContent>
      ) : (
        <>
          <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
            {item.itemName}
            <Chip size="small" label={CATEGORY_LABEL[item.category]} />
            <Chip size="small" label={`${item.inStore}${item.unit ? ` ${item.unit}` : ""} in store`} color="primary" variant="outlined" />
            {item.out > 0 && <Chip size="small" label={`${item.out} out on issue`} variant="outlined" />}
            {!item.isActive && <Chip size="small" label="Off the list" />}
            <Box sx={{ flex: 1 }} />
            {canEdit && <Tooltip title="Edit item"><IconButton size="small" onClick={() => setAction("edit")}><EditRounded fontSize="small" /></IconButton></Tooltip>}
          </DialogTitle>
          <DialogContent>
            {item.notes && <Typography variant="body2" sx={{ color: "text.secondary", mb: 1.5 }}>{item.notes}</Typography>}
            {canEdit && item.isActive && (
              <Stack direction="row" spacing={1} sx={{ mb: 2, flexWrap: "wrap", gap: 1 }}>
                {item.tracking === "COUNT" ? (
                  <>
                    <Button size="small" variant="contained" startIcon={<OutboxRounded />} disabled={item.quantity === 0} onClick={() => setAction("issue")} sx={{ textTransform: "none" }}>Issue to a ward</Button>
                    <Button size="small" variant="outlined" startIcon={<AddRounded />} onClick={() => setAction("add")} sx={{ textTransform: "none" }}>Add stock</Button>
                    <Button size="small" variant="outlined" startIcon={<RemoveCircleOutlineRounded />} disabled={item.quantity === 0} onClick={() => setAction("remove")} sx={{ textTransform: "none" }}>Remove</Button>
                    <Button size="small" variant="outlined" startIcon={<FactCheckRounded />} onClick={() => setAction("count")} sx={{ textTransform: "none" }}>Set count after a check</Button>
                  </>
                ) : (
                  <Button size="small" variant="contained" startIcon={<AddRounded />} onClick={() => setAction("unit")} sx={{ textTransform: "none" }}>Add unit</Button>
                )}
              </Stack>
            )}
            {action === "add" && <CountForm title="Add stock" label="How many to add" onCancel={() => setAction(null)}
              onSave={(q, _r, note) => run(() => axiosInstance.post(`/store-room/items/${id}/add`, { quantity: q, note }), "Stock added", "Could not add stock")} />}
            {action === "remove" && <CountForm title="Remove from the store" label="How many to remove" max={item.quantity} withReason onCancel={() => setAction(null)}
              onSave={(q, reason, note) => run(() => axiosInstance.post(`/store-room/items/${id}/remove`, { quantity: q, reason, note }), "Removed", "Could not remove")} />}
            {action === "count" && <CountForm title="Set the count after a physical check" label="How many are actually there" min={0} booksSay={item.quantity} onCancel={() => setAction(null)}
              onSave={(q, _r, note) => run(() => axiosInstance.post(`/store-room/items/${id}/count`, { quantity: q, note }), "Count saved", "Could not save the count")} />}
            {action === "issue" && <IssueForm max={item.quantity} onCancel={() => setAction(null)}
              onSave={(body) => run(() => axiosInstance.post(`/store-room/items/${id}/issue`, body), "Issued", "Could not issue")} />}
            {issuing && <IssueForm title={`Issue ${issuing.assetTag}`} onCancel={() => setIssuing(null)}
              onSave={(body) => run(async () => { await axiosInstance.post(`/store-room/units/${issuing.storeAssetId}/issue`, body); setIssuing(null); }, `${issuing.assetTag} issued`, "Could not issue")} />}
            {item.tracking === "COUNT" && item.loans.length > 0 && (
              <Paper variant="outlined" sx={{ p: 1.5, mb: 2, borderRadius: 2 }}>
                <Typography variant="subtitle2" sx={{ mb: 1 }}>Out on issue</Typography>
                <Stack spacing={1}>
                  {item.loans.map((l) => (
                    <Stack key={l.storeLoanId} direction="row" spacing={1.5} sx={{ alignItems: "center", flexWrap: "wrap" }}>
                      <Typography variant="body2" sx={{ fontWeight: 700 }}>{l.outstanding}</Typography>
                      <Typography variant="body2">at {l.issuedTo}{l.receivedBy ? ` (${l.receivedBy})` : ""}</Typography>
                      <Typography variant="caption" sx={{ color: "text.secondary" }}>since {formatDateTime(l.issuedAt)}, {daysText(l.issuedAt)}</Typography>
                      <Box sx={{ flex: 1 }} />
                      {canEdit && <Button size="small" startIcon={<AssignmentReturnRounded />} onClick={() => setReturning(l)} sx={{ textTransform: "none" }}>Take back</Button>}
                    </Stack>
                  ))}
                </Stack>
              </Paper>
            )}
            {returning && <ReturnDialog loan={{ ...returning, itemName: item.itemName, unit: item.unit }} onClose={() => setReturning(null)}
              onSave={(body) => run(async () => { await axiosInstance.post(`/store-room/loans/${returning.storeLoanId}/return`, body); setReturning(null); }, "Taken back", "Could not take it back")} />}
            {action === "unit" && <UnitForm onCancel={() => setAction(null)}
              onSave={(body) => run(() => axiosInstance.post(`/store-room/items/${id}/units`, body), "Unit added", "Could not add the unit")} />}
            {action === "edit" && <EditItemForm item={item} onCancel={() => setAction(null)}
              onSave={(body) => run(() => axiosInstance.patch(`/store-room/items/${id}`, body), "Item saved", "Could not save the item")} />}

            {item.tracking === "TAGGED" && (
              <Tabs value={tab} onChange={(_e, v) => setTab(v)} sx={{ mb: 1 }}>
                <Tab label={`Units in store (${unitsIn.length})`} sx={{ textTransform: "none" }} />
                <Tab label={`Out on issue (${unitsIssued.length})`} sx={{ textTransform: "none" }} />
                <Tab label={`Left the store (${unitsOut.length})`} sx={{ textTransform: "none" }} />
                <Tab label="History" sx={{ textTransform: "none" }} />
              </Tabs>
            )}
            {item.tracking === "TAGGED" && tab === 1 ? (
              <IssuedUnits units={unitsIssued} loanOf={loanOf} canEdit={canEdit} onReturn={setReturning} />
            ) : item.tracking === "TAGGED" && tab !== 3 ? (
              <UnitsTable units={tab === 0 ? unitsIn : unitsOut} canEdit={canEdit && tab === 0 && item.isActive}
                onIssue={(u) => { setAction(null); setIssuing(u); }}
                onCondition={(u, condition) => run(() => axiosInstance.patch(`/store-room/units/${u.storeAssetId}`, { condition }), "Condition saved", "Could not save the condition")}
                onRemove={(u, reason, note) => run(() => axiosInstance.post(`/store-room/units/${u.storeAssetId}/remove`, { reason, note }), `${u.assetTag} removed`, "Could not remove the unit")} />
            ) : (
              <History movements={item.movements} />
            )}
          </DialogContent>
          <DialogActions><Button onClick={onClose} sx={{ textTransform: "none" }}>Close</Button></DialogActions>
        </>
      )}
    </Dialog>
  );
}

function ReasonSelect({ value, onChange }: { value: Reason | ""; onChange: (r: Reason) => void }) {
  return (
    <TextField select size="small" label="Why" required value={value} onChange={(e) => onChange(e.target.value as Reason)} sx={{ minWidth: 160 }}>
      {(["DAMAGED", "CONDEMNED", "LOST", "MOVED_OUT", "OTHER"] as Reason[]).map((r) => <MenuItem key={r} value={r}>{REASON_LABEL[r]}</MenuItem>)}
    </TextField>
  );
}

function CountForm({ title, label, min = 1, max, withReason, booksSay, onCancel, onSave }: {
  title: string; label: string; min?: number; max?: number; withReason?: boolean;
  /** For a physical count: the store's figure, so a shortfall can ask for a note. */
  booksSay?: number; onCancel: () => void;
  onSave: (quantity: number, reason: Reason | undefined, note: string | undefined) => Promise<void>;
}) {
  const [q, setQ] = useState("");
  const [reason, setReason] = useState<Reason | "">("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const n = Number(q);
  const short = booksSay !== undefined && q !== "" && n < booksSay;
  const ok = q !== "" && Number.isInteger(n) && n >= min && (max === undefined || n <= max) && (!withReason || !!reason)
    && (!short || note.trim().length >= 3);
  return (
    <Paper variant="outlined" sx={{ p: 2, mb: 2, borderRadius: 2 }}>
      <Typography variant="subtitle2" sx={{ mb: 1.5 }}>{title}</Typography>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
        <TextField size="small" type="number" label={label} value={q} onChange={(e) => setQ(e.target.value)} inputProps={{ min, max }} sx={{ minWidth: 200 }}
          helperText={max !== undefined ? `${max} in the store` : undefined} />
        {withReason && <ReasonSelect value={reason} onChange={setReason} />}
        <TextField size="small" label={short ? `Why ${booksSay! - n} short? (required)` : "Note (optional)"} value={note} onChange={(e) => setNote(e.target.value)} inputProps={{ maxLength: 500 }} sx={{ flex: 1 }} />
      </Stack>
      <Stack direction="row" spacing={1} sx={{ mt: 1.5, justifyContent: "flex-end" }}>
        <Button size="small" onClick={onCancel} sx={{ textTransform: "none" }}>Cancel</Button>
        <Button size="small" variant="contained" disabled={!ok || busy} sx={{ textTransform: "none" }}
          onClick={async () => { setBusy(true); await onSave(n, reason || undefined, note.trim() || undefined); setBusy(false); }}>Save</Button>
      </Stack>
    </Paper>
  );
}

function UnitForm({ onCancel, onSave }: { onCancel: () => void; onSave: (body: { assetTag: string; serialNumber?: string; condition: Condition; notes?: string }) => Promise<void> }) {
  const [f, setF] = useState({ assetTag: "", serialNumber: "", condition: "WORKING" as Condition, notes: "" });
  const [busy, setBusy] = useState(false);
  return (
    <Paper variant="outlined" sx={{ p: 2, mb: 2, borderRadius: 2 }}>
      <Typography variant="subtitle2" sx={{ mb: 1.5 }}>Add a unit</Typography>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
        <TextField size="small" label="Asset tag" required value={f.assetTag} onChange={(e) => setF({ ...f, assetTag: e.target.value })} inputProps={{ maxLength: 60 }} helperText="Unique in the hospital" />
        <TextField size="small" label="Serial no. (optional)" value={f.serialNumber} onChange={(e) => setF({ ...f, serialNumber: e.target.value })} inputProps={{ maxLength: 100 }} />
        <TextField select size="small" label="Condition" value={f.condition} onChange={(e) => setF({ ...f, condition: e.target.value as Condition })} sx={{ minWidth: 150 }}>
          {(["WORKING", "NEEDS_REPAIR"] as Condition[]).map((c) => <MenuItem key={c} value={c}>{CONDITION_LABEL[c]}</MenuItem>)}
        </TextField>
        <TextField size="small" label="Note (optional)" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} inputProps={{ maxLength: 500 }} sx={{ flex: 1 }} />
      </Stack>
      <Stack direction="row" spacing={1} sx={{ mt: 1.5, justifyContent: "flex-end" }}>
        <Button size="small" onClick={onCancel} sx={{ textTransform: "none" }}>Cancel</Button>
        <Button size="small" variant="contained" disabled={!f.assetTag.trim() || busy} sx={{ textTransform: "none" }}
          onClick={async () => { setBusy(true); await onSave({ assetTag: f.assetTag.trim(), serialNumber: f.serialNumber.trim() || undefined, condition: f.condition, notes: f.notes.trim() || undefined }); setBusy(false); }}>Add unit</Button>
      </Stack>
    </Paper>
  );
}

function EditItemForm({ item, onCancel, onSave }: { item: ItemDetail; onCancel: () => void; onSave: (body: Record<string, unknown>) => Promise<void> }) {
  const [f, setF] = useState({ itemName: item.itemName, category: item.category, unit: item.unit ?? "", reorderLevel: item.reorderLevel === null ? "" : String(item.reorderLevel), notes: item.notes ?? "" });
  const [busy, setBusy] = useState(false);
  const save = async (extra: Record<string, unknown> = {}) => { setBusy(true); await onSave({ ...f, reorderLevel: f.reorderLevel === "" ? null : Number(f.reorderLevel), ...extra }); setBusy(false); };
  return (
    <Paper variant="outlined" sx={{ p: 2, mb: 2, borderRadius: 2 }}>
      <Typography variant="subtitle2" sx={{ mb: 1.5 }}>Edit item</Typography>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
        <TextField size="small" label="Item name" value={f.itemName} onChange={(e) => setF({ ...f, itemName: e.target.value })} inputProps={{ maxLength: 120 }} sx={{ flex: 1 }} />
        <TextField select size="small" label="Category" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as Category })} sx={{ minWidth: 180 }}>
          {(Object.keys(CATEGORY_LABEL) as Category[]).map((c) => <MenuItem key={c} value={c}>{CATEGORY_LABEL[c]}</MenuItem>)}
        </TextField>
        <TextField size="small" label="Unit" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} inputProps={{ maxLength: 30 }} sx={{ width: 120 }} />
        <TextField size="small" type="number" label="Low-stock at" value={f.reorderLevel} onChange={(e) => setF({ ...f, reorderLevel: e.target.value })} inputProps={{ min: 0 }} sx={{ width: 130 }} />
      </Stack>
      <TextField size="small" label="Notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} inputProps={{ maxLength: 500 }} fullWidth multiline sx={{ mt: 1.5 }} />
      <Stack direction="row" spacing={1} sx={{ mt: 1.5, alignItems: "center" }}>
        <Tooltip title={item.isActive && item.inStore > 0 ? "Remove everything from the store first" : ""}>
          <span>
            <Button size="small" color={item.isActive ? "error" : "primary"} disabled={busy || (item.isActive && item.inStore > 0)} onClick={() => save({ isActive: !item.isActive })} sx={{ textTransform: "none" }}>
              {item.isActive ? "Take off the list" : "Put back on the list"}
            </Button>
          </span>
        </Tooltip>
        <Box sx={{ flex: 1 }} />
        <Button size="small" onClick={onCancel} sx={{ textTransform: "none" }}>Cancel</Button>
        <Button size="small" variant="contained" disabled={busy || !f.itemName.trim()} onClick={() => save()} sx={{ textTransform: "none" }}>Save</Button>
      </Stack>
    </Paper>
  );
}

function UnitsTable({ units, canEdit, onIssue, onCondition, onRemove }: {
  units: Unit[]; canEdit: boolean; onIssue: (u: Unit) => void; onCondition: (u: Unit, c: Condition) => void; onRemove: (u: Unit, reason: Reason, note?: string) => Promise<void>;
}) {
  const [removing, setRemoving] = useState<Unit | null>(null);
  const [reason, setReason] = useState<Reason | "">("");
  const [note, setNote] = useState("");
  if (!units.length) return <Typography variant="body2" sx={{ color: "text.secondary", py: 2 }}>None.</Typography>;
  return (
    <>
      <TableContainer>
        <Table size="small">
          <TableHead><TableRow>{["Asset tag", "Serial no.", "Condition", "Note", ""].map((h) => <TableCell key={h} sx={headCell}>{h}</TableCell>)}</TableRow></TableHead>
          <TableBody>
            {units.map((u) => (
              <TableRow key={u.storeAssetId}>
                <TableCell sx={{ borderColor: "divider", fontFamily: "monospace", fontWeight: 600 }}>{u.assetTag}</TableCell>
                <TableCell sx={{ borderColor: "divider", color: "text.secondary" }}>{u.serialNumber ?? "-"}</TableCell>
                <TableCell sx={{ borderColor: "divider" }}>
                  {canEdit ? (
                    <TextField select size="small" variant="standard" value={u.condition} onChange={(e) => onCondition(u, e.target.value as Condition)}>
                      {(["WORKING", "NEEDS_REPAIR"] as Condition[]).map((c) => <MenuItem key={c} value={c}>{CONDITION_LABEL[c]}</MenuItem>)}
                    </TextField>
                  ) : (
                    <Chip size="small" label={CONDITION_LABEL[u.condition]} sx={{ bgcolor: `${conditionColor(u.condition)}1f`, color: conditionColor(u.condition), fontWeight: 700 }} />
                  )}
                </TableCell>
                <TableCell sx={{ borderColor: "divider", color: "text.secondary" }}>{u.notes ?? ""}{u.removedAt ? ` (left ${formatDateTime(u.removedAt)})` : ""}</TableCell>
                <TableCell align="right" sx={{ borderColor: "divider" }}>
                  {canEdit && (
                    <Tooltip title={u.condition !== "WORKING" ? "Only working units can be issued" : ""}>
                      <span><Button size="small" disabled={u.condition !== "WORKING"} onClick={() => onIssue(u)} sx={{ textTransform: "none" }}>Issue</Button></span>
                    </Tooltip>
                  )}
                  {canEdit && <Button size="small" color="error" onClick={() => { setRemoving(u); setReason(""); setNote(""); }} sx={{ textTransform: "none" }}>Remove</Button>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      {removing && (
        <Dialog open onClose={() => setRemoving(null)} maxWidth="xs" fullWidth>
          <DialogTitle>Remove {removing.assetTag}</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ mt: 1 }}>
              <ReasonSelect value={reason} onChange={setReason} />
              <TextField size="small" label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} inputProps={{ maxLength: 500 }} />
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setRemoving(null)} sx={{ textTransform: "none" }}>Cancel</Button>
            <Button variant="contained" color="error" disabled={!reason} sx={{ textTransform: "none" }}
              onClick={async () => { await onRemove(removing, reason as Reason, note.trim() || undefined); setRemoving(null); }}>Remove</Button>
          </DialogActions>
        </Dialog>
      )}
    </>
  );
}

function History({ movements }: { movements: Movement[] }) {
  if (!movements.length) return <Typography variant="body2" sx={{ color: "text.secondary", py: 2 }}>Nothing recorded yet.</Typography>;
  return (
    <TableContainer sx={{ maxHeight: 360 }}>
      <Table size="small" stickyHeader>
        <TableHead><TableRow>{["When", "What", "Change", "After", "Reason", "Note", "By"].map((h) => <TableCell key={h} sx={headCell}>{h}</TableCell>)}</TableRow></TableHead>
        <TableBody>
          {movements.map((m) => (
            <TableRow key={m.storeMovementId}>
              <TableCell sx={{ borderColor: "divider", whiteSpace: "nowrap" }}>{formatDateTime(m.createdAt)}</TableCell>
              <TableCell sx={{ borderColor: "divider" }}>{KIND_LABEL[m.kind]}{m.assetTag ? ` ${m.assetTag}` : ""}{m.place ? ` (${m.place})` : ""}</TableCell>
              <TableCell sx={{ borderColor: "divider", fontWeight: 700, color: m.change > 0 ? SEMANTIC.success : m.change < 0 ? SEMANTIC.danger : "text.secondary" }}>{m.change > 0 ? `+${m.change}` : m.change}</TableCell>
              <TableCell sx={{ borderColor: "divider" }}>{m.quantityAfter}</TableCell>
              <TableCell sx={{ borderColor: "divider" }}>{m.reason ? REASON_LABEL[m.reason] ?? m.reason : ""}</TableCell>
              <TableCell sx={{ borderColor: "divider", color: "text.secondary" }}>{m.note ?? ""}</TableCell>
              <TableCell sx={{ borderColor: "divider", color: "text.secondary" }}>{m.byName ?? ""}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

type IssueBody = { quantity?: number; issuedTo: string; receivedBy?: string; note?: string };

/** Where it goes (a ward or department from the list, or anything typed), who took it, and how many. */
function IssueForm({ title = "Issue to a ward or department", max, onCancel, onSave }: {
  title?: string; /** Counted items only: how many are in the store. */ max?: number; onCancel: () => void; onSave: (body: IssueBody) => Promise<void>;
}) {
  const { data: places = [] } = useQuery({
    queryKey: ["store-places"],
    queryFn: async () => (await axiosInstance.get("/store-room/places")).data.data as string[],
    staleTime: 5 * 60_000,
  });
  const [to, setTo] = useState("");
  const [q, setQ] = useState(max !== undefined ? "1" : "");
  const [by, setBy] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const n = Number(q);
  const ok = !!to.trim() && (max === undefined || (Number.isInteger(n) && n >= 1 && n <= max));
  return (
    <Paper variant="outlined" sx={{ p: 2, mb: 2, borderRadius: 2 }}>
      <Typography variant="subtitle2" sx={{ mb: 1.5 }}>{title}</Typography>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
        {max !== undefined && (
          <TextField size="small" type="number" label="How many" value={q} onChange={(e) => setQ(e.target.value)} inputProps={{ min: 1, max }} sx={{ width: 130 }} helperText={`${max} in the store`} />
        )}
        <Autocomplete freeSolo options={places} inputValue={to} onInputChange={(_e, v) => setTo(v)} sx={{ flex: 1, minWidth: 220 }}
          renderInput={(params) => <TextField {...params} size="small" required label="Issued to" placeholder="Ward, department or place" inputProps={{ ...params.inputProps, maxLength: 120 }} />} />
        <TextField size="small" label="Received by (optional)" value={by} onChange={(e) => setBy(e.target.value)} inputProps={{ maxLength: 120 }} sx={{ flex: 1 }} />
      </Stack>
      <TextField size="small" label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} inputProps={{ maxLength: 500 }} fullWidth sx={{ mt: 1.5 }} />
      <Stack direction="row" spacing={1} sx={{ mt: 1.5, justifyContent: "flex-end" }}>
        <Button size="small" onClick={onCancel} sx={{ textTransform: "none" }}>Cancel</Button>
        <Button size="small" variant="contained" disabled={!ok || busy} sx={{ textTransform: "none" }}
          onClick={async () => {
            setBusy(true);
            await onSave({ ...(max !== undefined ? { quantity: n } : {}), issuedTo: to.trim(), receivedBy: by.trim() || undefined, note: note.trim() || undefined });
            setBusy(false);
          }}>Issue</Button>
      </Stack>
    </Paper>
  );
}

type NotBackReason = "LOST" | "DAMAGED" | "CONDEMNED";
type ReturnBody = { returned: number; notBack: number; reason?: NotBackReason; condition?: "WORKING" | "NEEDS_REPAIR"; note?: string };

/** Take issued stock back: all or part of it, and say what is not coming back. */
function ReturnDialog({ loan, onClose, onSave }: { loan: Loan; onClose: () => void; onSave: (body: ReturnBody) => Promise<void> }) {
  const unit = !!loan.storeAssetId;
  const [back, setBack] = useState(String(loan.outstanding));
  const [lost, setLost] = useState("");
  const [mode, setMode] = useState<"back" | "notBack">("back");
  const [condition, setCondition] = useState<"WORKING" | "NEEDS_REPAIR">("WORKING");
  const [reason, setReason] = useState<NotBackReason | "">("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const returned = unit ? (mode === "back" ? 1 : 0) : Number(back || 0);
  const notBack = unit ? (mode === "notBack" ? 1 : 0) : Number(lost || 0);
  const ok = Number.isInteger(returned) && Number.isInteger(notBack) && returned >= 0 && notBack >= 0
    && returned + notBack >= 1 && returned + notBack <= loan.outstanding && (notBack === 0 || !!reason);
  const what = `${loan.itemName ?? "Item"}${loan.assetTag ? ` ${loan.assetTag}` : ""}`;
  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Take back {what}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>
          {loan.outstanding}{loan.unit ? ` ${loan.unit}` : ""} out at {loan.issuedTo} since {formatDateTime(loan.issuedAt)}.
        </Typography>
        <Stack spacing={2}>
          {unit ? (
            <>
              <TextField select size="small" label="What happened" value={mode} onChange={(e) => setMode(e.target.value as "back" | "notBack")}>
                <MenuItem value="back">Came back to the store</MenuItem>
                <MenuItem value="notBack">Not coming back</MenuItem>
              </TextField>
              {mode === "back" && (
                <TextField select size="small" label="Condition" value={condition} onChange={(e) => setCondition(e.target.value as "WORKING" | "NEEDS_REPAIR")}>
                  <MenuItem value="WORKING">Working</MenuItem>
                  <MenuItem value="NEEDS_REPAIR">Needs repair</MenuItem>
                </TextField>
              )}
            </>
          ) : (
            <Stack direction="row" spacing={1.5}>
              <TextField size="small" type="number" label="Came back" value={back} onChange={(e) => setBack(e.target.value)} inputProps={{ min: 0, max: loan.outstanding }} sx={{ flex: 1 }} />
              <TextField size="small" type="number" label="Not coming back" value={lost} onChange={(e) => setLost(e.target.value)} inputProps={{ min: 0, max: loan.outstanding }} sx={{ flex: 1 }} />
            </Stack>
          )}
          {notBack > 0 && (
            <TextField select size="small" required label="Why not coming back" value={reason} onChange={(e) => setReason(e.target.value as NotBackReason)}>
              <MenuItem value="LOST">Lost</MenuItem>
              <MenuItem value="DAMAGED">Damaged</MenuItem>
              <MenuItem value="CONDEMNED">Condemned</MenuItem>
            </TextField>
          )}
          <TextField size="small" label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} inputProps={{ maxLength: 500 }} />
          {!unit && returned + notBack > 0 && returned + notBack < loan.outstanding && (
            <Typography variant="caption" sx={{ color: "text.secondary" }}>{loan.outstanding - returned - notBack} will stay out at {loan.issuedTo}.</Typography>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} sx={{ textTransform: "none" }}>Cancel</Button>
        <Button variant="contained" disabled={!ok || busy} sx={{ textTransform: "none" }}
          onClick={async () => {
            setBusy(true);
            await onSave({ returned, notBack, reason: notBack ? (reason as NotBackReason) : undefined, condition: unit && returned ? condition : undefined, note: note.trim() || undefined });
            setBusy(false);
          }}>Save</Button>
      </DialogActions>
    </Dialog>
  );
}

/** Everything out on issue, oldest first, so what has been away longest is seen first. */
function OutNow({ loans, canEdit, allBranches, onChanged }: { loans: Loan[]; canEdit: boolean; allBranches: boolean; onChanged: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [returning, setReturning] = useState<Loan | null>(null);
  const q = search.trim().toLowerCase();
  const shown = loans.filter((l) => !q || [l.itemName, l.assetTag, l.issuedTo, l.receivedBy].some((v) => v?.toLowerCase().includes(q)));
  return (
    <Paper elevation={0} sx={{ borderRadius: 3, border: "1px solid", borderColor: "divider" }}>
      <Stack direction={{ xs: "column", md: "row" }} spacing={2} sx={{ p: 2, alignItems: { md: "center" }, borderBottom: "1px solid", borderColor: "divider" }}>
        <TextField size="small" placeholder="Search item, tag, ward or person..." value={search} onChange={(e) => setSearch(e.target.value)} sx={{ minWidth: 320 }}
          InputProps={{ startAdornment: <InputAdornment position="start"><SearchRounded fontSize="small" sx={{ color: "text.secondary" }} /></InputAdornment> }} />
        <Box sx={{ flex: 1 }} />
        <Typography variant="caption" sx={{ color: "text.secondary" }}>{shown.length} out</Typography>
      </Stack>
      {loans.length === 0 ? (
        <Mascot pose="nothing-here-yet" title="Nothing is out on issue" subtitle="Open an item and use Issue to a ward to lend it out." />
      ) : (
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                {["Item", "Out", "Issued to", "Received by", "Since", "Issued by", ...(allBranches ? ["Branch"] : []), ""].map((h) => <TableCell key={h} sx={headCell}>{h}</TableCell>)}
              </TableRow>
            </TableHead>
            <TableBody>
              {shown.map((l) => (
                <TableRow key={l.storeLoanId} hover>
                  <TableCell sx={{ borderColor: "divider", fontWeight: 600 }}>
                    {l.itemName}{l.assetTag && <Typography component="span" variant="body2" sx={{ fontFamily: "monospace", color: "text.secondary", ml: 1 }}>{l.assetTag}</Typography>}
                  </TableCell>
                  <TableCell sx={{ borderColor: "divider", fontWeight: 700 }}>{l.outstanding}{l.unit ? <Typography component="span" variant="body2" sx={{ color: "text.secondary", ml: 0.5 }}>{l.unit}</Typography> : null}</TableCell>
                  <TableCell sx={{ borderColor: "divider" }}>{l.issuedTo}</TableCell>
                  <TableCell sx={{ borderColor: "divider", color: "text.secondary" }}>{l.receivedBy ?? "-"}</TableCell>
                  <TableCell sx={{ borderColor: "divider", whiteSpace: "nowrap" }}>
                    {formatDateTime(l.issuedAt)}
                    <Typography variant="caption" sx={{ display: "block", color: daysSince(l.issuedAt) >= 7 ? SEMANTIC.warning : "text.secondary", fontWeight: daysSince(l.issuedAt) >= 7 ? 700 : 400 }}>{daysText(l.issuedAt)}</Typography>
                  </TableCell>
                  <TableCell sx={{ borderColor: "divider", color: "text.secondary" }}>{l.issuedByName ?? ""}</TableCell>
                  {allBranches && <TableCell sx={{ borderColor: "divider" }}>{l.branchName}</TableCell>}
                  <TableCell align="right" sx={{ borderColor: "divider" }}>
                    {canEdit && <Button size="small" startIcon={<AssignmentReturnRounded />} onClick={() => setReturning(l)} sx={{ textTransform: "none" }}>Take back</Button>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      {returning && (
        <ReturnDialog loan={returning} onClose={() => setReturning(null)} onSave={async (body) => {
          try {
            await axiosInstance.post(`/store-room/loans/${returning.storeLoanId}/return`, body);
            toast.success("Taken back");
            setReturning(null);
            onChanged();
            qc.invalidateQueries({ queryKey: ["store-item"] });
          } catch (err) {
            toast.error(getApiErrorMessage(err, "Could not take it back"));
          }
        }} />
      )}
    </Paper>
  );
}

function IssuedUnits({ units, loanOf, canEdit, onReturn }: { units: Unit[]; loanOf: Map<string, Loan>; canEdit: boolean; onReturn: (l: Loan) => void }) {
  if (!units.length) return <Typography variant="body2" sx={{ color: "text.secondary", py: 2 }}>None.</Typography>;
  return (
    <TableContainer>
      <Table size="small">
        <TableHead><TableRow>{["Asset tag", "Serial no.", "Issued to", "Since", ""].map((h) => <TableCell key={h} sx={headCell}>{h}</TableCell>)}</TableRow></TableHead>
        <TableBody>
          {units.map((u) => {
            const l = loanOf.get(u.storeAssetId);
            return (
              <TableRow key={u.storeAssetId}>
                <TableCell sx={{ borderColor: "divider", fontFamily: "monospace", fontWeight: 600 }}>{u.assetTag}</TableCell>
                <TableCell sx={{ borderColor: "divider", color: "text.secondary" }}>{u.serialNumber ?? "-"}</TableCell>
                <TableCell sx={{ borderColor: "divider" }}>{l ? `${l.issuedTo}${l.receivedBy ? ` (${l.receivedBy})` : ""}` : "-"}</TableCell>
                <TableCell sx={{ borderColor: "divider", whiteSpace: "nowrap" }}>{l ? `${formatDateTime(l.issuedAt)}, ${daysText(l.issuedAt)}` : ""}</TableCell>
                <TableCell align="right" sx={{ borderColor: "divider" }}>
                  {canEdit && l && <Button size="small" startIcon={<AssignmentReturnRounded />} onClick={() => onReturn({ ...l, assetTag: u.assetTag })} sx={{ textTransform: "none" }}>Take back</Button>}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
