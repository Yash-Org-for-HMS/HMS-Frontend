import { useEffect, useState } from "react";
import { useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { Box, Typography, Table, TableHead, TableRow, TableCell, TableBody, TableContainer, CircularProgress, Alert, Select, MenuItem, TablePagination, Input } from "@mui/material";
import { axiosInstance } from "@/api/axios";
import { useToast } from "@/providers/ToastContext";
import { getApiErrorMessage } from "@/utils/apiError";
import InlinePrice from "./InlinePrice";
import { SaveBar, ReasonDialog } from "./SaveParts";
import { shown, validPrice, HEAD, SCROLL_AREA } from "./types";

/**
 * Medicine prices: the MRP (GST included - the bill takes the GST out of it)
 * and the GST rate. Saved through the pharmacy's own update, so the change and
 * its reason land on the medicine's price history. Same at every branch.
 * Medicines from the shared catalogue are read-only.
 */
type Med = { medicineId: string; hospitalId: string | null; medicineCode: string; medicineName: string | null; genericName: string; sellingPrice: string | number; gstPercent: string | number };
type Edit = { mrp?: string; gst?: string };
const GST = [0, 5, 12, 18, 28];
const PAGE = 50;

export default function MedicinesView({ search, onDirty }: { search: string; onDirty: (n: number) => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [page, setPage] = useState(0);
  const [q, setQ] = useState(search);
  // Search as the user stops typing, from the first page.
  useEffect(() => { const t = setTimeout(() => { setQ(search); setPage(0); }, 300); return () => clearTimeout(t); }, [search]);
  const { data, isLoading, error } = useQuery<{ data: Med[]; pagination: { total: number } }>({
    queryKey: ["price-book-medicines", q, page],
    queryFn: async () => (await axiosInstance.get("/pharmacy/medicines", { params: { page: page + 1, limit: PAGE, search: q.trim() || undefined } })).data,
    placeholderData: keepPreviousData,
  });
  // Edits survive paging: keyed by medicine, with the row kept for the save list.
  const [edits, setEdits] = useState<Record<string, { med: Med; e: Edit }>>({});
  const [saveOpen, setSaveOpen] = useState(false);
  const isChanged = (m: Med, e: Edit) => (e.mrp !== undefined && e.mrp !== shown(m.sellingPrice)) || (e.gst !== undefined && Number(e.gst) !== Number(m.gstPercent));
  const changed = Object.values(edits).filter((x) => isChanged(x.med, x.e));
  useEffect(() => { onDirty(changed.length); }, [changed.length, onDirty]);
  const setEdit = (m: Med, patch: Edit) => setEdits((all) => ({ ...all, [m.medicineId]: { med: m, e: { ...all[m.medicineId]?.e, ...patch } } }));

  if (isLoading) return <Box sx={{ p: 3 }}><CircularProgress size={22} /></Box>;
  if (error) return <Alert severity="warning" sx={{ m: 2 }}>{getApiErrorMessage(error, "Medicine prices need the Pharmacy module")}</Alert>;
  const rows = data?.data ?? [];
  const name = (m: Med) => m.medicineName || m.genericName;

  const save = async (reason: string) => {
    for (const { med, e } of changed) if (e.mrp !== undefined && (e.mrp === "" || !validPrice(e.mrp))) throw new Error(`${name(med)}: the MRP must be a number`);
    let done = 0;
    try {
      for (const { med, e } of changed) {
        await axiosInstance.put(`/pharmacy/medicines/${med.medicineId}`, {
          ...(e.mrp !== undefined ? { sellingPrice: Number(e.mrp) } : {}),
          ...(e.gst !== undefined ? { gstPercent: Number(e.gst) } : {}),
          reason,
        });
        done++;
      }
    } catch (err) {
      if (done) qc.invalidateQueries({ queryKey: ["price-book-medicines"] });
      throw new Error(`${done} saved, then: ${getApiErrorMessage(err, "a price could not be saved")}`, { cause: err });
    }
    setSaveOpen(false); setEdits({});
    qc.invalidateQueries({ queryKey: ["price-book-medicines"] });
    toast.success(`${done} medicine price change${done === 1 ? "" : "s"} saved`);
  };

  return (
    <>
      <TableContainer sx={SCROLL_AREA}>
        <Table size="small" stickyHeader sx={{ "& td": { py: 0.5 } }}>
          <TableHead>
            <TableRow>
              <TableCell sx={HEAD}>Medicine</TableCell>
              <TableCell align="right" sx={HEAD}>MRP (GST incl.)</TableCell>
              <TableCell sx={{ ...HEAD, width: 90 }}>GST</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.length === 0 && <TableRow><TableCell colSpan={3} sx={{ color: "text.secondary", py: 3 }}>{q ? `Nothing matches "${q}".` : "No medicines yet."}</TableCell></TableRow>}
            {rows.map((m) => {
              const e = edits[m.medicineId]?.e ?? {};
              const shared = !m.hospitalId;
              return (
                <TableRow key={m.medicineId} hover>
                  <TableCell>
                    <Typography variant="body2" sx={{ fontWeight: 500 }}>{name(m)}</Typography>
                    <Typography variant="caption" sx={{ color: "text.secondary" }}>{[m.medicineName && m.genericName !== m.medicineName ? m.genericName : null, m.medicineCode, shared ? "shared catalogue - read only" : null].filter(Boolean).join(" · ")}</Typography>
                  </TableCell>
                  <TableCell align="right">
                    <InlinePrice value={e.mrp ?? shown(m.sellingPrice)} onChange={(v) => setEdit(m, { mrp: v })} disabled={shared}
                      label={`${name(m)} MRP`} changed={e.mrp !== undefined && e.mrp !== shown(m.sellingPrice)} />
                  </TableCell>
                  <TableCell>
                    <Select input={<Input disableUnderline disableInjectingGlobalStyles />} disabled={shared} value={e.gst ?? String(Number(m.gstPercent))} onChange={(ev) => setEdit(m, { gst: ev.target.value })}
                      inputProps={{ "aria-label": `${name(m)} GST` }}
                      sx={{ fontSize: 14, px: 0.75, borderRadius: 1.5, bgcolor: e.gst !== undefined && Number(e.gst) !== Number(m.gstPercent) ? "rgba(245, 158, 11, 0.14)" : "transparent" }}>
                      {[...new Set([...GST, Number(m.gstPercent)])].sort((a, b) => a - b).map((g) => <MenuItem key={g} value={String(g)}>{g}%</MenuItem>)}
                    </Select>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>
      <TablePagination component="div" count={data?.pagination?.total ?? 0} page={page} onPageChange={(_, p) => setPage(p)} rowsPerPage={PAGE} rowsPerPageOptions={[PAGE]} />
      <SaveBar count={changed.length} onUndo={() => setEdits({})} onSave={() => setSaveOpen(true)} />
      {saveOpen && (
        <ReasonDialog
          title={`Save ${changed.length} medicine price change${changed.length === 1 ? "" : "s"}`}
          lines={changed.map(({ med, e }) => `${name(med)}: ${[e.mrp !== undefined && e.mrp !== shown(med.sellingPrice) ? `MRP ${e.mrp}` : null, e.gst !== undefined && Number(e.gst) !== Number(med.gstPercent) ? `GST ${e.gst}%` : null].filter(Boolean).join(", ")}`)}
          note="New prices apply to medicines sold from now on, at every branch. The reason is kept on each medicine's price history."
          onClose={() => setSaveOpen(false)} onSave={save}
        />
      )}
    </>
  );
}
