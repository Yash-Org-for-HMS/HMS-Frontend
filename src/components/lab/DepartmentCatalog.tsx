import { useState } from "react";
import { useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import {
  Box, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, InputAdornment,
  Button, Chip, IconButton, Tooltip, Dialog, DialogTitle, DialogContent, DialogActions, Stack, Typography,
  Switch, FormControlLabel, MenuItem, Pagination, Alert,
} from "@mui/material";
import { SearchRounded, EditRounded, HistoryRounded, AddRounded, ScienceRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { getApiErrorMessage, apiErrorText } from "@/utils/apiError";
import { formatINR, formatDateTime } from "@/utils/format";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useToast } from "@/providers/ToastContext";
import PageHeader from "@/components/layout/PageHeader";
import ErrorState from "@/components/ErrorState";
import Mascot from "@/components/Mascot";
import { ListSkeleton } from "@/components/TableRowsSkeleton";
import HeartbeatLoader from "@/components/HeartbeatLoader";
import LabStructureDialog from "@/components/soc/LabStructureDialog";

/**
 * The lab's / radiology's own list of tests or scans (Nov 28 2026). It is the
 * Schedule of Charges itself, so a change here is the rate card and every new
 * order at once. Anyone in the department renames (and, for the lab, sets the
 * unit and normal range); the department in-charge or the hospital admin adds
 * tests, changes prices - with a reason, kept on the price history - and
 * switches tests off. GST, insurer price lists and room-class prices stay with
 * the hospital admin in Schedule of Charges.
 */

type Kind = "LAB" | "RADIOLOGY";

interface Row {
  chargeItemId: string;
  itemName: string;
  itemCode: string | null;
  price: string | number;
  ipdPrice: string | number | null;
  priceAtBilling: boolean;
  ipdPriceAtBilling: boolean;
  isActive: boolean;
  categoryName: string | null;
  unit?: string | null;
  normalRange?: string | null;
  isProfile?: boolean;
}
interface HistoryRow { chargeItemPriceHistoryId: string; scope: string; oldPrice: string | null; newPrice: string | null; changeType: string; changedByName: string | null; reason: string | null; changedAt: string }

const WORD: Record<Kind, { one: string; many: string; incharge: string }> = {
  LAB: { one: "test", many: "Lab tests", incharge: "Lab In-charge" },
  RADIOLOGY: { one: "scan", many: "Scans", incharge: "Radiology In-charge" },
};

export default function DepartmentCatalog({ kind }: { kind: Kind }) {
  const base = kind === "LAB" ? "/lab/catalog" : "/lab/radiology-catalog";
  const w = WORD[kind];
  const toast = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim(), 300);
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [history, setHistory] = useState<Row | null>(null);
  const [structure, setStructure] = useState<Row | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery<{ data: Row[]; pagination: { totalPages: number; total: number }; canChangePrices: boolean }>({
    queryKey: ["dept-catalog", kind, q, page],
    queryFn: async () => (await axiosInstance.get(`${base}/items`, { params: { search: q || undefined, page, limit: 25 } })).data,
    placeholderData: keepPreviousData,
  });
  const rows = data?.data ?? [];
  const canPrice = !!data?.canChangePrices;
  const reload = () => { void qc.invalidateQueries({ queryKey: ["dept-catalog", kind] }); };
  const rupees = (v: string | number | null | undefined) => formatINR(Number(v ?? 0));

  return (
    <Box>
      <PageHeader
        title={kind === "LAB" ? "Lab Test Catalog" : "Radiology Catalog"}
        subtitle={canPrice
          ? `Your ${w.many.toLowerCase()} and their prices. Changes reach the rate card and every new order at once; each price change is logged with your reason.`
          : `Your ${w.many.toLowerCase()}. You can rename them${kind === "LAB" ? " and set units and normal ranges" : ""}; prices are changed by the ${w.incharge} or the hospital admin.`}
        actions={canPrice ? <Button variant="contained" startIcon={<AddRounded />} onClick={() => setEditing("new")} sx={{ textTransform: "none" }}>Add {w.one}</Button> : undefined}
      />
      <Paper elevation={0} sx={{ p: 2, borderRadius: 3, border: "1px solid", borderColor: "divider" }}>
        <TextField
          size="small" placeholder={`Search ${w.many.toLowerCase()} by name or code`} value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }} sx={{ mb: 2, width: { xs: "100%", sm: 360 } }}
          InputProps={{ startAdornment: <InputAdornment position="start"><SearchRounded fontSize="small" /></InputAdornment> }}
        />
        {isLoading ? <ListSkeleton rows={6} /> : isError ? <ErrorState message={apiErrorText(error)} onRetry={() => refetch()} /> : rows.length === 0 ? (
          <Mascot pose="nothing-here-yet" subtitle={q ? `No ${w.many.toLowerCase()} match "${q}".` : `No ${w.many.toLowerCase()} yet.`} size={110} />
        ) : (
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell sx={{ fontWeight: 700 }}>{kind === "LAB" ? "Test" : "Scan"}</TableCell>
                  <TableCell sx={{ fontWeight: 700 }}>Category</TableCell>
                  <TableCell align="right" sx={{ fontWeight: 700 }}>OPD price</TableCell>
                  <TableCell align="right" sx={{ fontWeight: 700 }}>IPD price</TableCell>
                  {kind === "LAB" && <TableCell sx={{ fontWeight: 700 }}>Unit / normal range</TableCell>}
                  <TableCell sx={{ fontWeight: 700 }}>Status</TableCell>
                  <TableCell align="right" sx={{ fontWeight: 700 }}>Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((r) => {
                  const missingSetup = kind === "LAB" && !r.isProfile && (!r.unit || !r.normalRange);
                  return (
                    <TableRow key={r.chargeItemId} hover sx={{ opacity: r.isActive ? 1 : 0.55 }}>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>{r.itemName}</Typography>
                        {r.itemCode && <Typography variant="caption" sx={{ color: "text.secondary" }}>{r.itemCode}</Typography>}
                      </TableCell>
                      <TableCell sx={{ color: "text.secondary" }}>{r.categoryName ?? "-"}</TableCell>
                      <TableCell align="right">{r.priceAtBilling ? <Chip size="small" label="Typed at billing" /> : rupees(r.price)}</TableCell>
                      <TableCell align="right" sx={{ color: r.ipdPrice == null && !r.ipdPriceAtBilling ? "text.secondary" : undefined }}>
                        {r.ipdPriceAtBilling ? <Chip size="small" label="Typed at billing" /> : r.ipdPrice == null ? "Same as OPD" : rupees(r.ipdPrice)}
                      </TableCell>
                      {kind === "LAB" && (
                        <TableCell>
                          {r.isProfile ? <Typography variant="body2" sx={{ color: "text.secondary" }}>Profile (several results)</Typography>
                            : missingSetup ? <Chip size="small" color="warning" variant="outlined" label="Unit / range missing" onClick={() => setStructure(r)} />
                              : <Typography variant="body2">{r.unit} · {r.normalRange}</Typography>}
                        </TableCell>
                      )}
                      <TableCell>{r.isActive ? <Chip size="small" color="success" variant="outlined" label="In use" /> : <Chip size="small" label="Switched off" />}</TableCell>
                      <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                        {kind === "LAB" && (
                          <Tooltip title="Unit, normal range, parameters">
                            <IconButton size="small" onClick={() => setStructure(r)}><ScienceRounded fontSize="small" /></IconButton>
                          </Tooltip>
                        )}
                        <Tooltip title={canPrice ? "Edit name, price, status" : "Edit name"}>
                          <IconButton size="small" onClick={() => setEditing(r)}><EditRounded fontSize="small" /></IconButton>
                        </Tooltip>
                        <Tooltip title="Price history">
                          <IconButton size="small" onClick={() => setHistory(r)}><HistoryRounded fontSize="small" /></IconButton>
                        </Tooltip>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
        {(data?.pagination.totalPages ?? 1) > 1 && (
          <Box sx={{ display: "flex", justifyContent: "flex-end", mt: 2 }}>
            <Pagination size="small" count={data!.pagination.totalPages} page={page} onChange={(_, p) => setPage(p)} />
          </Box>
        )}
      </Paper>

      {editing && (
        <EditDialog
          kind={kind} base={base} row={editing === "new" ? null : editing} canPrice={canPrice}
          onClose={() => setEditing(null)}
          onSaved={(msg) => { setEditing(null); toast.success(msg); reload(); }}
          onError={(e) => toast.error(getApiErrorMessage(e, "Couldn't save"))}
        />
      )}
      {history && <HistoryDialog base={base} row={history} onClose={() => setHistory(null)} />}
      {structure && <LabStructureDialog chargeItemId={structure.chargeItemId} itemName={structure.itemName} onClose={() => { setStructure(null); reload(); }} />}
    </Box>
  );
}

function EditDialog({ kind, base, row, canPrice, onClose, onSaved, onError }: {
  kind: Kind; base: string; row: Row | null; canPrice: boolean;
  onClose: () => void; onSaved: (msg: string) => void; onError: (e: unknown) => void;
}) {
  const w = WORD[kind];
  const [name, setName] = useState(row?.itemName ?? "");
  const [code, setCode] = useState(row?.itemCode ?? "");
  const [price, setPrice] = useState(row && !row.priceAtBilling ? String(Number(row.price)) : "");
  const [ipdPrice, setIpdPrice] = useState(row?.ipdPrice != null ? String(Number(row.ipdPrice)) : "");
  const [active, setActive] = useState(row?.isActive ?? true);
  const [categoryId, setCategoryId] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const { data: categories = [] } = useQuery<{ chargeCategoryId: string; categoryName: string; count: number }[]>({
    queryKey: ["dept-catalog-categories", kind],
    queryFn: async () => (await axiosInstance.get(`${base}/categories`)).data.data,
    enabled: !row,
  });
  const category = categoryId || categories[0]?.chargeCategoryId || "";

  // Did a price actually change? Then a reason is asked for (it goes on the history).
  const priceChanged = !!row && canPrice && (
    (!row.priceAtBilling && price !== "" && Number(price) !== Number(row.price))
    || (ipdPrice === "" ? row.ipdPrice != null : Number(ipdPrice) !== Number(row.ipdPrice ?? NaN))
  );
  const badPrice = price !== "" && !(Number(price) > 0);
  const canSave = name.trim().length > 0 && !badPrice && (!priceChanged || reason.trim().length >= 3) && (row || (Number(price) > 0 && category));

  const save = async () => {
    setSaving(true);
    try {
      if (!row) {
        await axiosInstance.post(`${base}/items`, { itemName: name.trim(), itemCode: code.trim() || undefined, chargeCategoryId: category, price: Number(price), ipdPrice: ipdPrice === "" ? null : Number(ipdPrice), reason: reason.trim() || undefined });
        onSaved(`${name.trim()} added - it can be ordered now`);
        return;
      }
      const body: Record<string, unknown> = {};
      if (name.trim() !== row.itemName) body.itemName = name.trim();
      if ((code.trim() || null) !== (row.itemCode || null)) body.itemCode = code.trim();
      if (canPrice) {
        if (!row.priceAtBilling && price !== "" && Number(price) !== Number(row.price)) body.price = Number(price);
        const ipdNow = ipdPrice === "" ? null : Number(ipdPrice);
        if (ipdNow !== (row.ipdPrice == null ? null : Number(row.ipdPrice))) body.ipdPrice = ipdNow;
        if (active !== row.isActive) body.isActive = active;
        if (priceChanged) body.reason = reason.trim();
      }
      if (!Object.keys(body).length) { onClose(); return; }
      await axiosInstance.put(`${base}/items/${row.chargeItemId}`, body);
      onSaved(priceChanged ? `Price changed - new orders are charged ${formatINR(Number(body.price ?? row.price))}` : "Saved");
    } catch (e) {
      onError(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onClose={saving ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{row ? `Edit ${w.one}` : `Add a ${w.one}`}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2.25} sx={{ pt: 0.5 }}>
          <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} fullWidth required autoFocus={!row} />
          <TextField label="Code (optional)" value={code} onChange={(e) => setCode(e.target.value)} fullWidth />
          {!row && (
            <TextField select label="Category" value={category} onChange={(e) => setCategoryId(e.target.value)} fullWidth
              helperText="Where it sits in the Schedule of Charges">
              {categories.map((c) => <MenuItem key={c.chargeCategoryId} value={c.chargeCategoryId}>{c.categoryName}{c.count ? ` (${c.count})` : ""}</MenuItem>)}
            </TextField>
          )}
          {canPrice ? (
            <>
              {row?.priceAtBilling ? (
                <Alert severity="info">This {w.one} is priced at billing (the price is typed each time). Change that in Schedule of Charges.</Alert>
              ) : (
                <TextField label="OPD price (₹)" type="number" value={price} onChange={(e) => setPrice(e.target.value)} fullWidth required
                  error={badPrice} helperText={badPrice ? "Must be more than 0" : "Out-patients - and in-patients too, unless an IPD price is given"} />
              )}
              <TextField label="IPD price (₹, optional)" type="number" value={ipdPrice} onChange={(e) => setIpdPrice(e.target.value)} fullWidth
                disabled={!!row?.ipdPriceAtBilling} helperText="Leave empty to charge in-patients the OPD price" />
              {row && <FormControlLabel control={<Switch checked={active} onChange={(e) => setActive(e.target.checked)} />} label={active ? "In use - can be ordered" : "Switched off - cannot be ordered"} />}
              {(priceChanged || !row) && (
                <TextField label={row ? "Reason for the price change" : "Note (optional)"} value={reason} onChange={(e) => setReason(e.target.value)} fullWidth required={!!row}
                  helperText={row ? "Kept on the price history with your name - e.g. \"New reagent cost\"" : undefined} />
              )}
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                Applies to new orders straight away; bills already made keep their price. GST and insurer price lists are set by the hospital admin.
              </Typography>
            </>
          ) : row ? (
            <Alert severity="info">
              OPD {row.priceAtBilling ? "typed at billing" : formatINR(Number(row.price))} · IPD {row.ipdPrice == null ? "same as OPD" : formatINR(Number(row.ipdPrice))}.
              Prices are changed by the {w.incharge} or the hospital admin.
            </Alert>
          ) : null}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button onClick={onClose} color="inherit" disabled={saving}>Cancel</Button>
        <Button variant="contained" onClick={save} disabled={saving || !canSave} startIcon={saving ? <HeartbeatLoader size={20} /> : undefined}>
          {row ? "Save" : `Add ${w.one}`}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function HistoryDialog({ base, row, onClose }: { base: string; row: Row; onClose: () => void }) {
  const { data = [], isLoading } = useQuery<HistoryRow[]>({
    queryKey: ["dept-catalog-history", base, row.chargeItemId],
    queryFn: async () => (await axiosInstance.get(`${base}/items/${row.chargeItemId}/history`)).data.data,
  });
  const show = (v: string | null) => (v == null ? "-" : formatINR(Number(v)));
  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Price history - {row.itemName}</DialogTitle>
      <DialogContent dividers>
        {isLoading ? <ListSkeleton rows={3} /> : data.length === 0 ? <Typography variant="body2">No price changes recorded.</Typography> : (
          <Stack spacing={1.25}>
            {data.map((h) => (
              <Box key={h.chargeItemPriceHistoryId} sx={{ borderBottom: "1px solid", borderColor: "divider", pb: 1 }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {h.scope}: {h.changeType === "CREATE" ? `set at ${show(h.newPrice)}` : h.changeType === "REMOVE" ? `removed (was ${show(h.oldPrice)})` : `${show(h.oldPrice)} → ${show(h.newPrice)}`}
                </Typography>
                <Typography variant="caption" sx={{ color: "text.secondary", display: "block" }}>
                  {formatDateTime(h.changedAt)}{h.changedByName ? ` · ${h.changedByName}` : ""}{h.reason ? ` · "${h.reason}"` : ""}
                </Typography>
              </Box>
            ))}
          </Stack>
        )}
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Close</Button></DialogActions>
    </Dialog>
  );
}
