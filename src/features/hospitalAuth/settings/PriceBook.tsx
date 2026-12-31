import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Box, Paper, Typography, Chip, TextField, MenuItem, Button, Table, TableHead,
  TableRow, TableCell, TableBody, TableContainer, Dialog, DialogTitle, DialogContent, DialogActions, Alert,
  InputAdornment, Autocomplete, CircularProgress, Select, Input, TablePagination,
} from "@mui/material";
import { SearchRounded, FactCheckRounded, TableViewRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import PageHeader from "@/components/layout/PageHeader";
import { useHospitalAuth } from "@/providers/HospitalAuthContext";
import { useToast } from "@/providers/ToastContext";
import { getApiErrorMessage } from "@/utils/apiError";
import ErrorState from "@/components/ErrorState";
import { formatINR } from "@/utils/format";
import InlinePrice from "./priceBook/InlinePrice";
import SpecialPricesDrawer from "./priceBook/SpecialPricesDrawer";
import RoomRentView from "./priceBook/RoomRentView";
import DoctorFeesView from "./priceBook/DoctorFeesView";
import MedicinesView from "./priceBook/MedicinesView";
import VaccinesView from "./priceBook/VaccinesView";
import RateCardView from "./priceBook/RateCardView";
import ExcelDialog from "./priceBook/ExcelDialog";
import CategoryGstDialog from "./priceBook/CategoryGstDialog";
import PriceBookNav, { type NavGroup } from "./priceBook/PriceBookNav";
import { type Category, type Item, type Branch, type RoomClass, type RateList, type Payer, type Edit, ROOM_RENT_ID, PRICE_BOOK_VIEW, HEAD, SCROLL_AREA, num, shown, validPrice } from "./priceBook/types";

/**
 * The Price Book (Dec 2026): every price the hospital charges, in one place.
 * One compact table per category - OPD price, IPD price (grey = same as OPD),
 * GST - with the special prices (room class x who pays) in a side drawer, room
 * rent and nursing in their own list, and "Check a price", which asks the server
 * what a bill would charge and why (billing's own rule, not a copy).
 *
 * Saves go through the same endpoints and rules as the Schedule of Charges and
 * Bed tariffs; every change carries a reason. Doctors, medicines and vaccines
 * come in a later step.
 */

type CheckResult = { itemName: string; side: string; typed: boolean; price?: number; taxPercent?: number; tax?: number; total?: number; why: string; notes: string[] };

const GST_SLABS = [0, 5, 12, 18, 28];
const PAGE_SIZE = 50;
const head = HEAD;
// Lists that are not Schedule of Charges categories.
const DOCTORS_ID = PRICE_BOOK_VIEW.doctors;
const MEDICINES_ID = PRICE_BOOK_VIEW.medicines;
const VACCINES_ID = PRICE_BOOK_VIEW.vaccines;
const RATE_CARDS_ID = PRICE_BOOK_VIEW.rateCards;
const OWN_VIEWS: Record<string, { name: string; hint: (branch: string) => string }> = {
  [ROOM_RENT_ID]: { name: "Room rent & nursing", hint: () => "Per day, per room class. New rates start from a date you pick." },
  [DOCTORS_ID]: { name: "Doctor fees", hint: (b) => (b ? `Grey = the doctor's own fee. Type one only where ${b} charges differently.` : "OPD consultation and IPD ward-visit fee of each doctor.") },
  [MEDICINES_ID]: { name: "Medicines", hint: () => "The MRP already includes GST. Same price at every branch." },
  [VACCINES_ID]: { name: "Vaccines", hint: () => "Your own vaccines. Government schedule vaccines are always free." },
  [RATE_CARDS_ID]: { name: "Insurer rate cards", hint: () => "One insurer's prices for every charge and room class, like their printed card. Used for insured stays." },
};

/** Charges grouped by their parent category, with rooms, doctors, medicines and vaccines around them. */
function navGroups(cats: Category[], withRateCards: boolean): NavGroup[] {
  const kids = new Map<string, Category[]>();
  for (const c of cats) if (c.parentId) kids.set(c.parentId, [...(kids.get(c.parentId) ?? []), c]);
  const priced = (c: Category) => c.isActive && (c._count?.items ?? 0) > 0;
  const under = (c: Category): Category[] => (kids.get(c.chargeCategoryId) ?? []).flatMap((k) => [...(priced(k) ? [k] : []), ...under(k)]);
  const item = (c: Category) => ({ key: c.chargeCategoryId, label: c.categoryName, count: c._count?.items });
  const groups: NavGroup[] = [{ heading: "Rooms & doctors", items: [{ key: ROOM_RENT_ID, label: "Room rent & nursing" }, { key: DOCTORS_ID, label: "Doctor fees" }] }];
  // A whole insurer card at once (hospital admin: list prices are group-wide).
  if (withRateCards) groups.push({ heading: "Insurers", items: [{ key: RATE_CARDS_ID, label: "Insurer rate cards" }] });
  const loose: Category[] = [];
  const known = new Set(cats.map((c) => c.chargeCategoryId));
  for (const top of cats.filter((c) => c.isActive && (!c.parentId || !known.has(c.parentId)))) {
    const inside = under(top);
    if (inside.length) groups.push({ heading: top.categoryName, items: [...(priced(top) ? [top] : []), ...inside].map(item) });
    else if (priced(top)) loose.push(top);
  }
  if (loose.length) groups.splice(1, 0, { heading: "Services", items: loose.map(item) });
  groups.push({ heading: "Medicines & vaccines", items: [{ key: MEDICINES_ID, label: "Medicines" }, { key: VACCINES_ID, label: "Vaccines" }] });
  return groups;
}

export default function PriceBook() {
  const toast = useToast();
  const qc = useQueryClient();
  // ?view= opens one list (the old price screens link here): a category id or a list id.
  const [params, setParams] = useSearchParams();
  const catId = params.get("view");
  const setCatId = (id: string) => setParams({ view: id }, { replace: true });
  const [branchId, setBranchId] = useState("ALL");
  const [search, setSearch] = useState("");
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [saveOpen, setSaveOpen] = useState(false);
  const [checkOpen, setCheckOpen] = useState(false);
  const [specialItem, setSpecialItem] = useState<Item | null>(null);
  const [excelOpen, setExcelOpen] = useState(false);
  const [gstOpen, setGstOpen] = useState(false);
  // Excel saves group prices: the hospital admin's.
  const { isOrgAdmin } = useHospitalAuth();
  // Unsaved changes inside the doctors / medicines / vaccines lists (they keep their own).
  const [childDirty, setChildDirty] = useState(0);
  const onChildDirty = useCallback((n: number) => setChildDirty(n), []);
  // The book fills the screen under the page header, like a spreadsheet: the
  // menu and the rows scroll on their own, while the list title, the column
  // titles, the page controls and the save bar stay in view.
  const fillRef = useRef<HTMLDivElement>(null);
  const [fillTop, setFillTop] = useState(0);
  useEffect(() => {
    const el = fillRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setFillTop(Math.round(el.getBoundingClientRect().top + window.scrollY)));
    ro.observe(document.body);
    return () => ro.disconnect();
  }, []);

  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ["price-book-categories"],
    queryFn: async () => (await axiosInstance.get("/hospital/soc/categories")).data.data,
  });
  const groups = useMemo(() => navGroups(categories, isOrgAdmin), [categories, isOrgAdmin]);
  const known = !!catId && groups.some((g) => g.items.some((i) => i.key === catId));
  const activeCat = (known ? catId : null) ?? groups.find((g) => g.items.some((i) => !OWN_VIEWS[i.key]))?.items[0]?.key ?? ROOM_RENT_ID;
  const ownView = OWN_VIEWS[activeCat] ? activeCat : null;
  const roomRentOpen = ownView !== null;
  const { data: branchData } = useQuery<{ branches: Branch[] }>({
    queryKey: ["price-book-branches"],
    queryFn: async () => (await axiosInstance.get("/hospital/branches")).data.data,
  });
  const branches = (branchData?.branches ?? []).filter((b) => (b.status ?? "active") === "active");
  const { data: items = [], isLoading, isError: itemsFailed, error: itemsError, refetch: refetchItems } = useQuery<Item[]>({
    queryKey: ["price-book-items", activeCat],
    queryFn: async () => (await axiosInstance.get(`/hospital/soc/categories/${activeCat}/items`)).data.data,
    enabled: !!activeCat && !roomRentOpen,
  });
  const { data: roomClasses = [] } = useQuery<RoomClass[]>({
    queryKey: ["soc-room-classes"],
    queryFn: async () => (await axiosInstance.get("/hospital/soc/room-classes")).data.data,
  });
  const { data: rateLists = [] } = useQuery<RateList[]>({
    queryKey: ["price-book-rate-lists"],
    queryFn: async () => (await axiosInstance.get("/claims/rate-lists")).data.data ?? [],
    retry: false,
  });

  const branchMode = branchId !== "ALL";
  const branchName = branches.find((b) => b.branchId === branchId)?.branchName ?? "";
  const rows = useMemo(() => items.filter((i) => i.isActive && i.itemName.toLowerCase().includes(search.trim().toLowerCase())), [items, search]);
  // 50 rows a page: a long list (X-Ray has hundreds) stays quick. Unsaved edits are kept across pages.
  const [page, setPage] = useState(0);
  const pageRows = rows.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
  const dirtyCount = Object.values(edits).filter((e) => Object.keys(e).length).length;

  const setEdit = (id: string, patch: Edit) => setEdits((all) => ({ ...all, [id]: { ...all[id], ...patch } }));
  const confirmLeave = () => !(dirtyCount + childDirty) || window.confirm("You have unsaved changes. Leave without saving?");
  const switchCategory = (id: string) => { if (!confirmLeave()) return; setEdits({}); setChildDirty(0); setSearch(""); setPage(0); setCatId(id); };
  const switchBranch = (id: string) => { if (!confirmLeave()) return; setEdits({}); setChildDirty(0); setBranchId(id); };
  const activeCategory = ownView ? undefined : categories.find((c) => c.chargeCategoryId === activeCat);
  const catName = ownView ? OWN_VIEWS[ownView].name : activeCategory?.categoryName ?? "";
  // Medicines and vaccines have one price for every branch.
  const sameEverywhere = ownView === MEDICINES_ID || ownView === VACCINES_ID || ownView === RATE_CARDS_ID;

  return (
    <Box>
      <PageHeader
        title="Price Book"
        subtitle="Every price in one place. Click a price to change it - nothing changes until you save."
        actions={(
          <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
            {branches.length > 1 && (
              <TextField select size="small" value={branchId} onChange={(e) => switchBranch(e.target.value)} sx={{ minWidth: 190 }} label="Prices for">
                <MenuItem value="ALL">All branches</MenuItem>
                {branches.map((b) => <MenuItem key={b.branchId} value={b.branchId}>{b.branchName} only</MenuItem>)}
              </TextField>
            )}
            <Button variant="outlined" startIcon={<FactCheckRounded />} onClick={() => setCheckOpen(true)} sx={{ textTransform: "none" }}>Check a price</Button>
            {isOrgAdmin && <Button variant="outlined" startIcon={<TableViewRounded />} onClick={() => setExcelOpen(true)} sx={{ textTransform: "none" }}>Excel</Button>}
          </Box>
        )}
      />

      <Box ref={fillRef} sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0,1fr)", md: "250px minmax(0,1fr)" }, gap: 2.5, alignItems: { xs: "start", md: "stretch" },
        height: { md: fillTop ? `max(440px, calc(100vh - ${fillTop}px - 24px))` : "auto" } }}>
        <PriceBookNav groups={groups} active={activeCat} onSelect={switchCategory} />

        <Paper elevation={0} sx={{ borderRadius: 3, border: "1px solid", borderColor: "divider", overflow: "hidden", display: "flex", flexDirection: "column", minHeight: 0 }}>
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1.5, alignItems: "center", px: 2, py: 1.5, borderBottom: "1px solid", borderColor: "divider", flexShrink: 0 }}>
            <Box sx={{ flex: "1 1 220px" }}>
              <Typography sx={{ fontWeight: 700, fontSize: 17 }}>{catName}{branchMode && !sameEverywhere ? ` - ${branchName}` : ""}</Typography>
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                {ownView
                  ? OWN_VIEWS[ownView].hint(branchMode ? branchName : "")
                  : branchMode
                    ? `Grey = the normal price. Type a price only where ${branchName} charges differently.`
                    : "GST is added on top. Grey IPD price = same as OPD."}
              </Typography>
            </Box>
            {!ownView && !branchMode && isOrgAdmin && activeCategory && (
              <Button size="small" variant="outlined" onClick={() => setGstOpen(true)} sx={{ textTransform: "none", whiteSpace: "nowrap" }}>
                {activeCategory.defaultTaxPercent != null ? `List GST: ${num(activeCategory.defaultTaxPercent)}%` : "Set list GST"}
              </Button>
            )}
            {ownView !== ROOM_RENT_ID && (
              <TextField size="small" placeholder="Search this list" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} sx={{ flex: "0 1 260px" }}
                InputProps={{ startAdornment: <InputAdornment position="start"><SearchRounded fontSize="small" /></InputAdornment> }} />
            )}
          </Box>

          {ownView === ROOM_RENT_ID ? (
            <RoomRentView branchId={branchMode ? branchId : null} branchName={branchName} />
          ) : ownView === DOCTORS_ID ? (
            <DoctorFeesView key={branchId} branchId={branchMode ? branchId : null} branchName={branchName} search={search} onDirty={onChildDirty} />
          ) : ownView === MEDICINES_ID ? (
            <MedicinesView search={search} onDirty={onChildDirty} />
          ) : ownView === VACCINES_ID ? (
            <VaccinesView search={search} onDirty={onChildDirty} />
          ) : ownView === RATE_CARDS_ID ? (
            <RateCardView search={search} onDirty={onChildDirty} />
          ) : (
            <>
              <TableContainer sx={SCROLL_AREA}>
                <Table size="small" stickyHeader sx={{ "& td, & th": { borderColor: "divider", px: 1.5 }, "& td": { py: 0.5 } }}>
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ ...head, width: "50%" }}>Name</TableCell>
                      <TableCell align="right" sx={{ ...head, width: 130 }}>{branchMode ? "Branch price" : "OPD price"}</TableCell>
                      {!branchMode && <TableCell align="right" sx={{ ...head, width: 130 }}>IPD price</TableCell>}
                      {!branchMode && <TableCell sx={{ ...head, width: 90 }}>GST</TableCell>}
                      <TableCell sx={{ ...head, width: 150 }}>Special prices</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {isLoading && <TableRow><TableCell colSpan={5} align="center" sx={{ py: 3 }}><CircularProgress size={22} /></TableCell></TableRow>}
                    {/* A failed load read "No items in this list", and charges were re-created (Dec 31 audit M25). */}
                    {itemsFailed && <TableRow><TableCell colSpan={5}><ErrorState title="Could not load this list" message={getApiErrorMessage(itemsError)} onRetry={() => refetchItems()} /></TableCell></TableRow>}
                    {!isLoading && !itemsFailed && rows.length === 0 && <TableRow><TableCell colSpan={5} sx={{ color: "text.secondary", py: 3 }}>{search ? `Nothing matches "${search}".` : "No items in this list."}</TableCell></TableRow>}
                    {pageRows.map((it) => (
                      <PriceRow key={it.chargeItemId} item={it} edit={edits[it.chargeItemId] ?? {}} branchId={branchMode ? branchId : null}
                        onEdit={(p) => setEdit(it.chargeItemId, p)} onSpecial={() => setSpecialItem(it)} onRoomRent={() => switchCategory(ROOM_RENT_ID)} />
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
              {rows.length > PAGE_SIZE && (
                <TablePagination component="div" count={rows.length} page={Math.min(page, Math.floor((rows.length - 1) / PAGE_SIZE))} onPageChange={(_, p) => setPage(p)}
                  rowsPerPage={PAGE_SIZE} rowsPerPageOptions={[PAGE_SIZE]} />
              )}
              {dirtyCount > 0 && (
                <Box sx={{ position: "sticky", bottom: 0, display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center", px: 2, py: 1.25, bgcolor: "rgba(245, 158, 11, 0.14)", borderTop: "1px solid", borderColor: "divider" }}>
                  <Typography sx={{ fontWeight: 700, flex: "1 1 200px" }}>{dirtyCount} change{dirtyCount === 1 ? "" : "s"} not saved yet</Typography>
                  <Button onClick={() => setEdits({})} sx={{ textTransform: "none" }} color="inherit">Undo all</Button>
                  <Button variant="contained" onClick={() => setSaveOpen(true)} sx={{ textTransform: "none" }}>Save changes</Button>
                </Box>
              )}
            </>
          )}
        </Paper>
      </Box>

      {saveOpen && (
        <SaveDialog
          items={items} edits={edits} branchId={branchMode ? branchId : null} branchName={branchName}
          onClose={() => setSaveOpen(false)}
          onSaved={(n) => {
            setSaveOpen(false); setEdits({});
            qc.invalidateQueries({ queryKey: ["price-book-items"] });
            toast.success(`${n} price change${n === 1 ? "" : "s"} saved`);
          }}
        />
      )}
      {specialItem && (
        <SpecialPricesDrawer
          item={specialItem} branchId={branchMode ? branchId : null} branchName={branchName} roomClasses={roomClasses} rateLists={rateLists}
          onClose={() => setSpecialItem(null)}
          onSaved={() => { setSpecialItem(null); qc.invalidateQueries({ queryKey: ["price-book-items"] }); }}
        />
      )}
      {checkOpen && <CheckPriceDialog branches={branches} onClose={() => setCheckOpen(false)} />}
      {excelOpen && <ExcelDialog onClose={() => setExcelOpen(false)} />}
      {gstOpen && activeCategory && (
        <CategoryGstDialog categoryId={activeCategory.chargeCategoryId} categoryName={activeCategory.categoryName}
          current={activeCategory.defaultTaxPercent != null ? num(activeCategory.defaultTaxPercent) : null} items={items}
          onClose={() => setGstOpen(false)}
          onSaved={(msg) => { setGstOpen(false); qc.invalidateQueries({ queryKey: ["price-book-categories"] }); qc.invalidateQueries({ queryKey: ["price-book-items"] }); toast.success(msg); }} />
      )}
    </Box>
  );
}

/** One row of inline prices. A grey value is the price that applies when the box is left empty. */
function PriceRow({ item, edit, branchId, onEdit, onSpecial, onRoomRent }: {
  item: Item; edit: Edit; branchId: string | null; onEdit: (p: Edit) => void; onSpecial: () => void; onRoomRent: () => void;
}) {
  const roomRent = item.itemType === "BED";
  const typed = !!item.priceAtBilling;
  const branchOwn = branchId ? item.branchPrices?.find((p) => p.branchId === branchId && p.roomClassId === "") : undefined;
  // Special prices that matter in this view: the room-class grid (group or this branch) and the TPA lists.
  const specials = (branchId
    ? (item.branchPrices ?? []).filter((p) => p.branchId === branchId && p.roomClassId).length
    : (item.roomPrices?.length ?? 0)) + (item.listPrices?.length ?? 0);
  const opd = edit.price ?? shown(item.price);
  const muted = { color: "text.secondary", fontSize: 13 } as const;

  return (
    <TableRow hover sx={{ bgcolor: Object.keys(edit).length ? "rgba(245, 158, 11, 0.06)" : undefined }}>
      <TableCell>
        <Typography variant="body2" sx={{ fontWeight: 500 }}>{item.itemName}</Typography>
      </TableCell>

      {roomRent ? (
        <TableCell colSpan={branchId ? 2 : 4}>
          <Button size="small" onClick={onRoomRent} sx={{ textTransform: "none", p: 0.25 }}>Priced in Room rent &amp; nursing</Button>
        </TableCell>
      ) : (
        <>
          <TableCell align="right">
            {typed && branchId ? (
              <Typography sx={muted}>typed at billing</Typography>
            ) : branchId ? (
              <InlinePrice value={edit.price ?? (branchOwn ? shown(branchOwn.price) : "")} placeholder={shown(item.price)}
                onChange={(v) => onEdit({ price: v })} label={`${item.itemName} branch price`} changed={edit.price !== undefined} />
            ) : (
              <InlinePrice value={typed ? edit.price ?? "" : opd} placeholder={typed ? "typed at billing" : ""} width={typed ? 130 : 96}
                onChange={(v) => onEdit({ price: v })} label={`${item.itemName} OPD price`} changed={edit.price !== undefined} />
            )}
          </TableCell>
          {!branchId && (
            <TableCell align="right">
              {typed ? null : item.ipdPriceAtBilling ? <Typography sx={muted}>typed at billing</Typography> : (
                <InlinePrice value={edit.ipd ?? shown(item.ipdPrice)} placeholder={opd} onChange={(v) => onEdit({ ipd: v })}
                  label={`${item.itemName} IPD price`} changed={edit.ipd !== undefined} />
              )}
            </TableCell>
          )}
          {!branchId && (
            <TableCell>
              <Select input={<Input disableUnderline disableInjectingGlobalStyles />} value={edit.tax ?? String(num(item.taxPercent))} onChange={(e) => onEdit({ tax: e.target.value })}
                inputProps={{ "aria-label": `${item.itemName} GST` }}
                sx={{ fontSize: 14, px: 0.75, borderRadius: 1.5, bgcolor: edit.tax !== undefined ? "rgba(245, 158, 11, 0.14)" : "transparent", "&:hover": { bgcolor: "action.hover" } }}>
                {[...new Set([...GST_SLABS, num(item.taxPercent)])].sort((a, b) => a - b).map((g) => <MenuItem key={g} value={String(g)}>{g}%</MenuItem>)}
              </Select>
            </TableCell>
          )}
          <TableCell>
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
              {specials > 0 && <Chip size="small" label={`${specials} special`} sx={{ height: 22, bgcolor: "rgba(245, 158, 11, 0.15)", color: "warning.dark", fontWeight: 600 }} />}
              <Button size="small" onClick={onSpecial} sx={{ textTransform: "none", minWidth: 0, px: 0.75 }}>{specials > 0 ? "Edit" : "Add"}</Button>
            </Box>
          </TableCell>
        </>
      )}
    </TableRow>
  );
}

/** Save every changed row with one reason; each goes through the same endpoint the Schedule of Charges uses. */
function SaveDialog({ items, edits, branchId, branchName, onClose, onSaved }: {
  items: Item[]; edits: Record<string, Edit>; branchId: string | null; branchName: string; onClose: () => void; onSaved: (n: number) => void;
}) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const changes = items.filter((i) => Object.keys(edits[i.chargeItemId] ?? {}).length);

  const save = async () => {
    if (reason.trim().length < 3) { toast.error("Write why the prices are changing"); return; }
    // Check every row before sending any, so a typo never leaves half the list saved.
    for (const it of changes) {
      const e = edits[it.chargeItemId];
      for (const v of [e.price, e.ipd]) {
        if (v !== undefined && !validPrice(v)) { toast.error(`${it.itemName}: "${v}" is not a price`); return; }
      }
      if (!branchId && e.price === "" && !it.priceAtBilling) { toast.error(`${it.itemName}: the OPD price cannot be empty`); return; }
    }
    setBusy(true);
    let done = 0;
    try {
      for (const it of changes) {
        const e = edits[it.chargeItemId];
        if (branchId) {
          // A branch's own price (room class "" = its base); empty = back to the normal price.
          await axiosInstance.put(`/hospital/soc/items/${it.chargeItemId}/branch-prices`, {
            branchId, prices: [{ roomClassId: "", price: e.price === undefined || e.price === "" ? null : Number(e.price) }],
          });
        } else {
          const body: Record<string, unknown> = { reason: reason.trim() };
          if (e.price !== undefined && e.price !== "") {
            body.price = Number(e.price);
            if (it.priceAtBilling) body.priceAtBilling = false; // a price typed in: stop asking for it at billing
          }
          if (e.ipd !== undefined) body.ipdPrice = e.ipd === "" || Number(e.ipd) === Number(body.price ?? it.price) ? null : Number(e.ipd);
          if (e.tax !== undefined) body.taxPercent = Number(e.tax);
          await axiosInstance.put(`/hospital/soc/items/${it.chargeItemId}`, body);
        }
        done++;
      }
      onSaved(done);
    } catch (err: unknown) {
      toast.error(`${done} saved, then: ${getApiErrorMessage(err, "a change could not be saved")}`);
      if (done) onSaved(done);
    } finally { setBusy(false); }
  };

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Save {changes.length} change{changes.length === 1 ? "" : "s"}{branchId ? ` for ${branchName}` : ""}</DialogTitle>
      <DialogContent dividers>
        <Box component="ul" sx={{ m: 0, pl: 2.5, mb: 2, maxHeight: 220, overflow: "auto" }}>
          {changes.map((it) => {
            const e = edits[it.chargeItemId];
            const parts = [
              e.price !== undefined ? `${branchId ? "branch price" : "OPD"} ${e.price === "" ? "back to normal" : formatINR(Number(e.price))}` : null,
              e.ipd !== undefined ? `IPD ${e.ipd === "" ? "same as OPD" : formatINR(Number(e.ipd))}` : null,
              e.tax !== undefined ? `GST ${e.tax}%` : null,
            ].filter(Boolean).join(", ");
            return <li key={it.chargeItemId}><Typography variant="body2"><b>{it.itemName}</b>: {parts}</Typography></li>;
          })}
        </Box>
        <TextField label="Why are the prices changing?" value={reason} onChange={(e) => setReason(e.target.value)} fullWidth autoFocus
          placeholder="e.g. Annual price revision" helperText="Kept in the price history of each item." />
        <Alert severity="info" sx={{ mt: 2 }}>New prices apply to bills made from now on. Bills already made never change.</Alert>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy} color="inherit">Cancel</Button>
        <Button variant="contained" onClick={save} disabled={busy}>{busy ? "Saving..." : "Save"}</Button>
      </DialogActions>
    </Dialog>
  );
}

/** "Check a price": the server prices it with billing's own rule and says which rule applied. */
function CheckPriceDialog({ branches, onClose }: { branches: Branch[]; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [item, setItem] = useState<{ chargeItemId: string; itemName: string } | null>(null);
  const [side, setSide] = useState<"OPD" | "IPD">("OPD");
  const [payerId, setPayerId] = useState("");
  const [roomClassId, setRoomClassId] = useState("");
  const [branchId, setBranchId] = useState(branches[0]?.branchId ?? "");

  const { data: found = [] } = useQuery<{ chargeItemId: string; itemName: string }[]>({
    queryKey: ["price-book-search", q],
    // The search answers { categories, items }: the items are what can be priced.
    queryFn: async () => (await axiosInstance.get("/hospital/soc/search", { params: { q } })).data.data?.items ?? [],
    enabled: q.trim().length >= 2,
  });
  const { data: payers = [] } = useQuery<Payer[]>({ queryKey: ["claim-payers"], queryFn: async () => (await axiosInstance.get("/claims/payers")).data.data, retry: false });
  const { data: rooms = [] } = useQuery<RoomClass[]>({ queryKey: ["soc-room-classes"], queryFn: async () => (await axiosInstance.get("/hospital/soc/room-classes")).data.data });
  const { data: result, isFetching, error } = useQuery<CheckResult>({
    queryKey: ["price-check", item?.chargeItemId, side, payerId, roomClassId, branchId],
    queryFn: async () => (await axiosInstance.get(`/hospital/soc/items/${item!.chargeItemId}/price-check`, {
      params: { side, payerId: payerId || undefined, roomClassId: roomClassId || undefined, branchId: branchId || undefined },
    })).data.data,
    enabled: !!item,
  });

  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Check a price</DialogTitle>
      <DialogContent dividers>
        <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>Pick the patient's situation - see exactly what the bill will charge, and why.</Typography>
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 2 }}>
          <Autocomplete
            sx={{ gridColumn: "1 / -1" }} options={found} value={item} onChange={(_, v) => setItem(v)}
            inputValue={q} onInputChange={(_, v) => setQ(v)} getOptionLabel={(o) => o.itemName}
            isOptionEqualToValue={(a, b) => a.chargeItemId === b.chargeItemId} filterOptions={(x) => x}
            noOptionsText={q.trim().length < 2 ? "Type 2 letters of the item" : "No item found"}
            renderInput={(p) => <TextField {...p} label="Item" />}
          />
          <TextField select label="Patient visit" value={side} onChange={(e) => setSide(e.target.value as "OPD" | "IPD")}>
            <MenuItem value="OPD">OPD</MenuItem><MenuItem value="IPD">IPD (admitted)</MenuItem>
          </TextField>
          {branches.length > 1 && (
            <TextField select label="Branch" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              {branches.map((b) => <MenuItem key={b.branchId} value={b.branchId}>{b.branchName}</MenuItem>)}
            </TextField>
          )}
          {side === "IPD" && (
            <TextField select label="Who pays" value={payerId} onChange={(e) => setPayerId(e.target.value)}>
              <MenuItem value="">Cash (the patient)</MenuItem>
              {payers.map((p) => <MenuItem key={p.payerId} value={p.payerId}>{p.payerName}</MenuItem>)}
            </TextField>
          )}
          {side === "IPD" && (
            <TextField select label="Room class" value={roomClassId} onChange={(e) => setRoomClassId(e.target.value)}>
              <MenuItem value="">Any / not known</MenuItem>
              {rooms.filter((r) => r.isActive).map((r) => <MenuItem key={r.roomClassId} value={r.roomClassId}>{r.name}</MenuItem>)}
            </TextField>
          )}
        </Box>
        {item && (
          <Paper variant="outlined" sx={{ mt: 2.5, p: 2, borderRadius: 2, borderColor: "primary.main", borderWidth: 2 }}>
            {isFetching ? <CircularProgress size={22} /> : error ? <Alert severity="error">{getApiErrorMessage(error, "Couldn't check this price")}</Alert> : result ? (
              result.typed ? (
                <><Typography variant="h5" sx={{ fontWeight: 700 }}>Typed at billing</Typography><Typography variant="body2" sx={{ mt: 1 }}>{result.why}</Typography></>
              ) : (
                <>
                  <Typography variant="body2" sx={{ color: "text.secondary" }}>The bill will charge</Typography>
                  <Typography variant="h4" sx={{ fontWeight: 700 }}>{formatINR(result.total ?? 0)}</Typography>
                  <Box sx={{ display: "flex", justifyContent: "space-between", mt: 1 }}><span>Price</span><span>{formatINR(result.price ?? 0)}</span></Box>
                  <Box sx={{ display: "flex", justifyContent: "space-between" }}><span>GST {result.taxPercent}% (added)</span><span>{formatINR(result.tax ?? 0)}</span></Box>
                  <Alert severity="info" icon={false} sx={{ mt: 1.5 }}><b>Why:</b> {result.why}</Alert>
                </>
              )
            ) : null}
            {result?.notes?.map((n) => <Alert key={n} severity="warning" sx={{ mt: 1 }}>{n}</Alert>)}
          </Paper>
        )}
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Close</Button></DialogActions>
    </Dialog>
  );
}
