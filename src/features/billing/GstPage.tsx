import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Box, Paper, Typography, TextField, MenuItem, Button, Chip, Alert, Switch, FormControlLabel,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, InputAdornment, Divider,
} from "@mui/material";
import { SearchRounded, SaveRounded, WarningAmberRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { apiErrorText, getApiErrorMessage } from "@/utils/apiError";
import ErrorState from "@/components/ErrorState";
import { ListSkeleton } from "@/components/TableRowsSkeleton";
import PageHeader from "@/components/layout/PageHeader";
import { useToast } from "@/providers/ToastContext";
import { useOptionalHospitalAuth } from "@/providers/HospitalAuthContext";
import { formatINR } from "@/utils/format";
import { SEMANTIC, alpha } from "@/styles/accents";
import PriceBookNav, { type NavGroup } from "@/features/hospitalAuth/settings/priceBook/PriceBookNav";
import CategoryGstDialog from "@/features/hospitalAuth/settings/priceBook/CategoryGstDialog";

type Row = {
  kind: "MEDICINE" | "CHARGE_ITEM";
  id: string;
  name: string;
  secondary: string | null;
  taxPercent: number;
  hsnCode: string | null;
  needsAttention: boolean;
  isPackage?: boolean;
  isActive?: boolean;
  categoryId?: string;
};
type Category = { id: string; name: string; parentId: string | null; listTaxPercent: number | null };
type Rooms = {
  enabled: boolean; taxPercent: number; dailyLimit: number; hsnCode: string | null;
  exemptWardTypes: string[]; roomClasses: { name: string; highestRent: number | null; inIcuWards?: "NONE" | "SOME" | "ALL" }[];
};
type Config = { gstin: string | null; medicines: Row[]; chargeItems: Row[]; categories: Category[]; rooms: Rooms };

// Same list as the server (pharmacy GST_RATES): old and post-Sept-2025 slabs.
const RATES = [0, 0.25, 3, 5, 12, 18, 28, 40];
const rateLabel = (x: number) => (x === 0 ? "No GST (0%)" : `${x}%`);

const ROOMS = "rooms";
const PACKAGES = "packages";
const MEDICINES = "medicines";
const NEVER = "never";

/**
 * The GST page (Jan 2027): every rate the hospital charges GST at, set in one
 * place. It replaced four screens that each edited the same rates (Price Book,
 * GST Report > Rates, Schedule of Charges, Medicine Catalogue) and the room
 * rule nobody could set. Bills, the Price Book and the GST return read what is
 * saved here. Lists on the left as in the Price Book; item edits are held and
 * saved together, the room rule saves on its own.
 */
export default function GstPage() {
  const canSave = !!useOptionalHospitalAuth()?.isOrgAdmin;
  const qc = useQueryClient();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [edits, setEdits] = useState<Record<string, { taxPercent?: number; hsnCode?: string }>>({});

  const { data, isLoading, isError, error, refetch } = useQuery<Config>({
    queryKey: ["gst-config"],
    queryFn: async () => (await axiosInstance.get("/billing/gst-config")).data.data,
  });

  const save = useMutation({
    mutationFn: async (rows: unknown[]) => (await axiosInstance.put("/billing/gst-config", { rows })).data.data,
    onSuccess: (res: { updated: number }) => {
      toast.success(`${res.updated} item${res.updated === 1 ? "" : "s"} updated.`);
      setEdits({});
      qc.invalidateQueries({ queryKey: ["gst-config"] });
      qc.invalidateQueries({ queryKey: ["gst-report"] });
      qc.invalidateQueries({ queryKey: ["price-book-items"] });
    },
    onError: (e) => toast.error(getApiErrorMessage(e, "Could not save")),
  });

  // The page fills the screen under the header, like the Price Book.
  const fillRef = useRef<HTMLDivElement>(null);
  const [fillTop, setFillTop] = useState(0);
  useEffect(() => {
    const el = fillRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setFillTop(Math.round(el.getBoundingClientRect().top + window.scrollY)));
    ro.observe(document.body);
    return () => ro.disconnect();
  }, []);

  const services = useMemo(() => (data?.chargeItems ?? []).filter((r) => !r.isPackage && r.isActive !== false), [data]);
  const packages = useMemo(() => (data?.chargeItems ?? []).filter((r) => r.isPackage), [data]);
  const groups = useMemo(() => (data ? navGroups(data, services, packages.length) : []), [data, services, packages.length]);
  const listKey = params.get("list");
  const known = !!listKey && groups.some((g) => g.items.some((i) => i.key === listKey));
  const active = known ? listKey! : ROOMS;
  const select = (key: string) => setParams({ list: key }, { replace: true });

  const rowsOf = (key: string): Row[] =>
    key === MEDICINES ? data?.medicines ?? [] : key === PACKAGES ? packages : services.filter((r) => r.categoryId === key);
  const valueOf = (r: Row) => ({ taxPercent: edits[r.id]?.taxPercent ?? r.taxPercent, hsnCode: edits[r.id]?.hsnCode ?? r.hsnCode ?? "" });
  const isGap = (r: Row) => { const v = valueOf(r); return v.taxPercent > 0 && !String(v.hsnCode).trim(); };
  const allRows = useMemo(() => [...(data?.medicines ?? []), ...services, ...packages], [data, services, packages]);
  const gapRows = allRows.filter(isGap);
  const firstGapList = gapRows[0] ? (gapRows[0].kind === "MEDICINE" ? MEDICINES : gapRows[0].isPackage ? PACKAGES : gapRows[0].categoryId!) : null;
  const edited = Object.keys(edits).length;

  // A link that asks for the gaps (the GST Report) opens the first list that has one.
  useEffect(() => {
    if (params.get("gaps") === "1" && !listKey && firstGapList) setParams({ list: firstGapList, gaps: "1" }, { replace: true });
  }, [params, listKey, firstGapList, setParams]);

  const submit = () => {
    const byId = new Map([...(data?.medicines ?? []), ...(data?.chargeItems ?? [])].map((r) => [r.id, r]));
    const rows = Object.entries(edits).map(([id, patch]) => ({ kind: byId.get(id)!.kind, id, ...patch }));
    if (rows.length) save.mutate(rows);
  };

  if (isLoading) return <ListSkeleton />;
  if (isError || !data) return <ErrorState message={apiErrorText(error)} onRetry={() => refetch()} />;

  const category = data.categories.find((c) => c.id === active);
  const title = active === ROOMS ? "Room rent" : active === MEDICINES ? "Medicines" : active === PACKAGES ? "Packages" : active === NEVER ? "Never taxed" : category?.name ?? "";

  return (
    <Box>
      <PageHeader
        title="GST"
        subtitle="Set GST once, here. Bills, the Price Book and the GST return all use these rates."
        actions={gapRows.length > 0 && firstGapList ? (
          <Chip
            icon={<WarningAmberRounded />} clickable onClick={() => setParams({ list: firstGapList, gaps: "1" }, { replace: true })}
            label={gapRows.length === 1 ? "1 taxed item needs an HSN code" : `${gapRows.length} taxed items need an HSN code`}
            sx={{ fontWeight: 700, color: SEMANTIC.danger, borderColor: alpha(SEMANTIC.danger, 0.5), bgcolor: alpha(SEMANTIC.danger, 0.06), "& .MuiChip-icon": { color: SEMANTIC.danger } }}
            variant="outlined"
          />
        ) : undefined}
      />

      <Box ref={fillRef} sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0,1fr)", md: "250px minmax(0,1fr)" }, gap: 2.5, alignItems: { xs: "start", md: "stretch" },
        height: { md: fillTop ? `max(440px, calc(100vh - ${fillTop}px - 24px))` : "auto" } }}>
        <PriceBookNav groups={groups} active={active} onSelect={select} />

        <Paper elevation={0} sx={{ borderRadius: 3, border: "1px solid", borderColor: "divider", overflow: "hidden", display: "flex", flexDirection: "column", minHeight: 0 }}>
          {active === ROOMS ? <RoomsView rooms={data.rooms} canSave={canSave} />
            : active === NEVER ? <NeverTaxed />
            : (
              <ItemsView
                key={active}
                title={title}
                hint={active === MEDICINES ? "The MRP already includes GST - the bill takes it out of the MRP." : "GST is added on top of the price."}
                rows={rowsOf(active)}
                category={category ?? null}
                canSave={canSave}
                initialSearch={params.get("q") ?? ""}
                initialGaps={params.get("gaps") === "1"}
                valueOf={valueOf}
                isGap={isGap}
                onEdit={(id, patch) => setEdits((e) => ({ ...e, [id]: { ...e[id], ...patch } }))}
                onListSaved={() => qc.invalidateQueries({ queryKey: ["gst-config"] })}
              />
            )}

          {active !== ROOMS && active !== NEVER && (
            <>
              <Divider />
              <Box sx={{ px: 2, py: 1.5, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, flexWrap: "wrap", flexShrink: 0 }}>
                <Typography variant="caption" sx={{ color: "text.secondary" }}>
                  {edited ? `${edited} unsaved change${edited === 1 ? "" : "s"} (in every list)` : "No unsaved changes"}
                </Typography>
                {canSave ? (
                  <Box sx={{ display: "flex", gap: 1.5 }}>
                    {edited > 0 && <Button type="button" onClick={() => setEdits({})} sx={{ textTransform: "none", color: "text.secondary" }}>Discard</Button>}
                    <Button type="button" variant="contained" startIcon={<SaveRounded />} disabled={!edited || save.isPending} onClick={submit} sx={{ textTransform: "none", fontWeight: 700 }}>
                      {save.isPending ? "Saving…" : `Save ${edited || ""}`.trim()}
                    </Button>
                  </Box>
                ) : <Typography variant="caption" sx={{ color: "text.secondary" }}>Only the hospital admin can change GST</Typography>}
              </Box>
            </>
          )}
        </Paper>
      </Box>
    </Box>
  );
}

/** Rooms first, then service lists grouped as in the Price Book, then packages, medicines, and what is never taxed. */
function navGroups(data: Config, services: Row[], packageCount: number): NavGroup[] {
  const count = new Map<string, number>();
  for (const r of services) if (r.categoryId) count.set(r.categoryId, (count.get(r.categoryId) ?? 0) + 1);
  const known = new Set(data.categories.map((c) => c.id));
  const kids = new Map<string, Category[]>();
  for (const c of data.categories) if (c.parentId && known.has(c.parentId)) kids.set(c.parentId, [...(kids.get(c.parentId) ?? []), c]);
  const under = (c: Category): Category[] => (kids.get(c.id) ?? []).flatMap((k) => [...(count.get(k.id) ? [k] : []), ...under(k)]);
  const item = (c: Category) => ({ key: c.id, label: c.name, count: count.get(c.id) });

  const groups: NavGroup[] = [{ heading: "Rooms", items: [{ key: ROOMS, label: "Room rent" }] }];
  const loose: Category[] = [];
  for (const top of data.categories.filter((c) => !c.parentId || !known.has(c.parentId))) {
    const inside = under(top);
    if (inside.length) groups.push({ heading: top.name, items: [...(count.get(top.id) ? [top] : []), ...inside].map(item) });
    else if (count.get(top.id)) loose.push(top);
  }
  if (loose.length) groups.splice(1, 0, { heading: "Services", items: loose.map(item) });
  groups.push({ heading: "Packages & medicines", items: [{ key: PACKAGES, label: "Packages", count: packageCount }, { key: MEDICINES, label: "Medicines", count: data.medicines.length }] });
  groups.push({ heading: "Never taxed", items: [{ key: NEVER, label: "Doctor fees, nursing, vaccines" }] });
  return groups;
}

/* ── Rooms ─────────────────────────────────────────────────────────────── */

function RoomsView({ rooms, canSave }: { rooms: Rooms; canSave: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({ enabled: rooms.enabled, taxPercent: rooms.taxPercent, dailyLimit: String(rooms.dailyLimit), hsnCode: rooms.hsnCode ?? "" });
  const dirty = form.enabled !== rooms.enabled || form.taxPercent !== rooms.taxPercent || Number(form.dailyLimit) !== rooms.dailyLimit || form.hsnCode.trim() !== (rooms.hsnCode ?? "");
  const limit = Number(form.dailyLimit);

  const save = useMutation({
    mutationFn: async () => (await axiosInstance.put("/billing/gst-config/rooms", { ...form, dailyLimit: limit, hsnCode: form.hsnCode.trim() })).data.data,
    onSuccess: () => { toast.success("Room GST saved. The next discharge bill uses it."); qc.invalidateQueries({ queryKey: ["gst-config"] }); },
    onError: (e) => toast.error(getApiErrorMessage(e, "Could not save")),
  });

  return (
    <Box sx={{ overflow: "auto", p: 2.5 }}>
      <Typography sx={{ fontWeight: 700, fontSize: 17 }}>Room rent</Typography>
      <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>
        {form.enabled
          ? <>A room that costs more than <b>{formatINR(Number.isFinite(limit) ? limit : 0, 0)}</b> a day pays <b>{form.taxPercent}% GST</b> on its room rent. Nursing never pays GST.</>
          : <>Rooms are billed without GST.</>}
      </Typography>

      <FormControlLabel
        control={<Switch checked={form.enabled} disabled={!canSave} onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))} />}
        label={form.enabled ? "GST on expensive rooms is on" : "GST on rooms is off"}
        sx={{ mb: 1.5 }}
      />
      {form.enabled && (
        <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap", mb: 1 }}>
          <TextField select size="small" label="GST rate" value={form.taxPercent} disabled={!canSave} sx={{ width: 150 }}
            onChange={(e) => setForm((f) => ({ ...f, taxPercent: Number(e.target.value) }))}>
            {RATES.filter((x) => x > 0).map((x) => <MenuItem key={x} value={x}>{x}%</MenuItem>)}
          </TextField>
          <TextField size="small" label="When the room costs more than" value={form.dailyLimit} disabled={!canSave} sx={{ width: 240 }}
            onChange={(e) => setForm((f) => ({ ...f, dailyLimit: e.target.value.replace(/[^\d.]/g, "") }))}
            slotProps={{ input: { startAdornment: <InputAdornment position="start">₹</InputAdornment>, endAdornment: <InputAdornment position="end">a day</InputAdornment> } }} />
          <TextField size="small" label="HSN / SAC code" value={form.hsnCode} disabled={!canSave} sx={{ width: 170 }}
            onChange={(e) => setForm((f) => ({ ...f, hsnCode: e.target.value.replace(/\D/g, "").slice(0, 8) }))}
            error={!form.hsnCode.trim()} />
        </Box>
      )}
      <Typography variant="caption" sx={{ display: "block", color: "text.secondary", mb: 2 }}>
        The law today: 5% on rooms over ₹5,000 a day, ICU-type rooms exempt. Change these only if the law changes. Bills already made never change.
      </Typography>

      {canSave && (
        <Box sx={{ display: "flex", gap: 1.5, mb: 3 }}>
          <Button variant="contained" startIcon={<SaveRounded />} disabled={!dirty || save.isPending} onClick={() => save.mutate()} sx={{ textTransform: "none", fontWeight: 700 }}>
            {save.isPending ? "Saving…" : "Save room GST"}
          </Button>
          {dirty && <Button onClick={() => setForm({ enabled: rooms.enabled, taxPercent: rooms.taxPercent, dailyLimit: String(rooms.dailyLimit), hsnCode: rooms.hsnCode ?? "" })} sx={{ textTransform: "none", color: "text.secondary" }}>Discard</Button>}
        </Box>
      )}

      <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>Your rooms today</Typography>
      <TableContainer sx={{ border: "1px solid", borderColor: "divider", borderRadius: 2, mb: 2 }}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell sx={{ fontWeight: 700 }}>Room class</TableCell>
              <TableCell sx={{ fontWeight: 700 }} align="right">Highest rent a day</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>GST</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rooms.roomClasses.length === 0 ? (
              <TableRow><TableCell colSpan={3} sx={{ color: "text.secondary" }}>No room classes yet - add them in Facility.</TableCell></TableRow>
            ) : rooms.roomClasses.map((c) => {
              const icuOnly = c.inIcuWards === "ALL";
              const taxed = form.enabled && !icuOnly && c.highestRent != null && c.highestRent > limit;
              return (
                <TableRow key={c.name}>
                  <TableCell>{c.name}</TableCell>
                  <TableCell align="right" sx={{ fontVariantNumeric: "tabular-nums" }}>{c.highestRent == null ? "No rent set" : formatINR(c.highestRent, 0)}</TableCell>
                  <TableCell sx={{ color: taxed ? SEMANTIC.warning : "text.secondary", fontWeight: taxed ? 700 : 400 }}>
                    {icuOnly ? "None (ICU ward)"
                      : taxed ? `${form.taxPercent}% (${formatINR((c.highestRent! * form.taxPercent) / 100)} a day)${c.inIcuWards === "SOME" ? ", not in ICU wards" : ""}`
                      : "None"}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>
      <Typography variant="body2" sx={{ color: "text.secondary" }}>
        <b>Never pays GST:</b> {rooms.exemptWardTypes.length ? rooms.exemptWardTypes.join(", ") : "no critical-care wards set up"} (critical-care wards), and rooms charged by the hour, session or visit.
        An ICU room stays free of GST whatever its class.
      </Typography>
    </Box>
  );
}

/* ── A list of items: services, packages or medicines ──────────────────── */

function ItemsView({ title, hint, rows, category, canSave, initialSearch, initialGaps, valueOf, isGap, onEdit, onListSaved }: {
  title: string; hint: string; rows: Row[]; category: Category | null; canSave: boolean; initialSearch: string; initialGaps: boolean;
  valueOf: (r: Row) => { taxPercent: number; hsnCode: string }; isGap: (r: Row) => boolean;
  onEdit: (id: string, patch: { taxPercent?: number; hsnCode?: string }) => void; onListSaved: () => void;
}) {
  const toast = useToast();
  const [search, setSearch] = useState(initialSearch);
  const [onlyGaps, setOnlyGaps] = useState(initialGaps);
  const [listOpen, setListOpen] = useState(false);
  const [page, setPage] = useState(0);

  const gaps = rows.filter(isGap).length;
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => (!onlyGaps || isGap(r)) && (!q || `${r.name} ${r.secondary ?? ""} ${r.hsnCode ?? ""}`.toLowerCase().includes(q)));
  }, [rows, search, onlyGaps, isGap]);

  // Only the rendering is paged (every row holds two inputs); counts and Apply-to-all use the whole list.
  const PAGE = 25;
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const safePage = Math.min(page, pages - 1);
  const pageRows = shown.slice(safePage * PAGE, safePage * PAGE + PAGE);

  return (
    <>
      <Box sx={{ px: 2, py: 1.5, borderBottom: "1px solid", borderColor: "divider", display: "flex", gap: 1.5, alignItems: "center", flexWrap: "wrap", flexShrink: 0 }}>
        <Box sx={{ flex: "1 1 220px" }}>
          <Typography sx={{ fontWeight: 700, fontSize: 17 }}>{title}</Typography>
          <Typography variant="caption" sx={{ color: "text.secondary" }}>{hint}</Typography>
        </Box>
        {category && canSave && (
          <Button size="small" variant="outlined" onClick={() => setListOpen(true)} sx={{ textTransform: "none", whiteSpace: "nowrap" }}>
            {category.listTaxPercent != null ? `Whole list: ${category.listTaxPercent}%` : "Set GST for the whole list"}
          </Button>
        )}
        <TextField size="small" placeholder="Search…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} sx={{ width: 200 }}
          slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchRounded fontSize="small" sx={{ color: "text.secondary" }} /></InputAdornment> } }} />
        {(gaps > 0 || onlyGaps) && (
          <Chip
            clickable onClick={() => { setOnlyGaps((v) => !v); setPage(0); }} variant={onlyGaps ? "filled" : "outlined"}
            label={onlyGaps ? "Showing only items missing a code" : `${gaps} missing an HSN code`}
            sx={{ fontWeight: 700, color: SEMANTIC.danger, borderColor: alpha(SEMANTIC.danger, 0.5), ...(onlyGaps ? { bgcolor: alpha(SEMANTIC.danger, 0.12) } : {}) }}
          />
        )}
      </Box>

      {canSave && shown.length > 1 && <BulkBar count={shown.length} onApply={(hsnCode, taxPercent) => {
        for (const r of shown) onEdit(r.id, { ...(hsnCode ? { hsnCode } : {}), ...(taxPercent != null ? { taxPercent } : {}) });
      }} />}

      <TableContainer sx={{ flex: 1, minHeight: 0 }}>
        <Table stickyHeader size="small">
          <TableHead>
            <TableRow>
              <TableCell sx={{ fontWeight: 700 }}>Item</TableCell>
              <TableCell sx={{ fontWeight: 700, width: 170 }}>GST rate</TableCell>
              <TableCell sx={{ fontWeight: 700, width: 170 }}>HSN / SAC code</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {shown.length === 0 ? (
              <TableRow><TableCell colSpan={3}>
                <Typography variant="body2" sx={{ color: "text.secondary", textAlign: "center", py: 4 }}>{rows.length ? "Nothing matches." : "Nothing in this list yet."}</Typography>
              </TableCell></TableRow>
            ) : pageRows.map((r) => {
              const v = valueOf(r);
              const gap = isGap(r);
              const changed = v.taxPercent !== r.taxPercent || v.hsnCode !== (r.hsnCode ?? "");
              return (
                <TableRow key={r.id} hover sx={{ ...(changed ? { bgcolor: alpha(SEMANTIC.info, 0.05) } : null), "& td": { verticalAlign: "middle" } }}>
                  <TableCell>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>{r.name}</Typography>
                    {r.secondary && <Typography variant="caption" sx={{ color: "text.secondary" }}>{r.secondary}</Typography>}
                  </TableCell>
                  <TableCell>
                    <TextField select size="small" fullWidth value={v.taxPercent} disabled={!canSave} inputProps={{ "aria-label": `${r.name} GST rate` }}
                      onChange={(e) => onEdit(r.id, { taxPercent: Number(e.target.value) })}>
                      {[...new Set([...RATES, r.taxPercent])].sort((a, b) => a - b).map((x) => <MenuItem key={x} value={x}>{rateLabel(x)}</MenuItem>)}
                    </TextField>
                  </TableCell>
                  <TableCell>
                    <TextField size="small" fullWidth value={v.hsnCode} disabled={!canSave} inputProps={{ "aria-label": `${r.name} HSN code` }}
                      placeholder={gap ? "Needs a code" : v.taxPercent > 0 ? "e.g. 3004" : "Not needed"} error={gap}
                      title={gap ? "This item pays GST, so the return needs its HSN/SAC code" : undefined}
                      onChange={(e) => onEdit(r.id, { hsnCode: e.target.value })} />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>
      {pages > 1 && (
        <Box sx={{ px: 2, py: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 1.5, borderTop: "1px solid", borderColor: "divider", flexShrink: 0 }}>
          <Button size="small" disabled={safePage === 0} onClick={() => setPage(safePage - 1)} sx={{ textTransform: "none" }}>Previous</Button>
          <Typography variant="caption" sx={{ color: "text.secondary", fontVariantNumeric: "tabular-nums" }}>
            {safePage * PAGE + 1}–{Math.min((safePage + 1) * PAGE, shown.length)} of {shown.length}
          </Typography>
          <Button size="small" disabled={safePage >= pages - 1} onClick={() => setPage(safePage + 1)} sx={{ textTransform: "none" }}>Next</Button>
        </Box>
      )}

      {listOpen && category && (
        <CategoryGstDialog
          categoryId={category.id} categoryName={category.name} current={category.listTaxPercent}
          items={rows.map((r) => ({ isActive: r.isActive !== false, itemType: undefined, taxPercent: r.taxPercent }))}
          onClose={() => setListOpen(false)}
          onSaved={(msg) => { setListOpen(false); toast.success(msg); onListSaved(); }}
        />
      )}
    </>
  );
}

/** One rate and/or code for every row the search shows - staged, saved with the rest. */
function BulkBar({ count, onApply }: { count: number; onApply: (hsn: string, rate: number | null) => void }) {
  const [hsn, setHsn] = useState("");
  const [rate, setRate] = useState("");
  return (
    <Box sx={{ px: 2, py: 1.25, display: "flex", gap: 1.5, alignItems: "center", flexWrap: "wrap", bgcolor: "action.hover", flexShrink: 0 }}>
      <Typography variant="caption" sx={{ fontWeight: 700, color: "text.secondary" }}>Change all {count} shown:</Typography>
      <TextField select size="small" label="Rate" value={rate} onChange={(e) => setRate(e.target.value)} sx={{ width: 150 }}>
        <MenuItem value="">Keep as is</MenuItem>
        {RATES.map((x) => <MenuItem key={x} value={String(x)}>{rateLabel(x)}</MenuItem>)}
      </TextField>
      <TextField size="small" label="HSN / SAC" value={hsn} onChange={(e) => setHsn(e.target.value)} placeholder="Keep as is" sx={{ width: 150 }} />
      <Button size="small" variant="outlined" disabled={!hsn.trim() && rate === ""} sx={{ textTransform: "none", fontWeight: 600 }}
        onClick={() => { onApply(hsn.trim(), rate === "" ? null : Number(rate)); setHsn(""); setRate(""); }}>
        Apply
      </Button>
      <Typography variant="caption" sx={{ color: "text.secondary" }}>Nothing is saved until you press Save.</Typography>
    </Box>
  );
}

/* ── What never takes GST ──────────────────────────────────────────────── */

const NEVER_TAXED: [string, string][] = [
  ["Doctor fees (consultations and visits)", "A doctor's healthcare service is exempt from GST."],
  ["Nursing charges", "Nursing is a healthcare service. Only room rent can pay GST (see Room rent)."],
  ["Vaccines", "Vaccines are billed without GST."],
];

function NeverTaxed() {
  return (
    <Box sx={{ overflow: "auto", p: 2.5 }}>
      <Typography sx={{ fontWeight: 700, fontSize: 17 }}>Never taxed</Typography>
      <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>These are always billed without GST. There is nothing to set.</Typography>
      <Alert severity="info" sx={{ mb: 2, borderRadius: 2 }}>
        Simple rule: healthcare services are exempt (0%). Goods sold to a patient - medicines, implants, consumables - pay GST and need an HSN code.
      </Alert>
      <Table size="small">
        <TableBody>
          {NEVER_TAXED.map(([what, why]) => (
            <TableRow key={what} sx={{ "& td": { verticalAlign: "top" } }}>
              <TableCell sx={{ fontWeight: 600, width: 300 }}>{what}</TableCell>
              <TableCell sx={{ color: "text.secondary" }}>{why}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  );
}
