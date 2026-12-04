import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Box, Typography, Table, TableHead, TableRow, TableCell, TableBody, TableContainer, CircularProgress, Alert } from "@mui/material";
import { axiosInstance } from "@/api/axios";
import { useToast } from "@/providers/ToastContext";
import { getApiErrorMessage } from "@/utils/apiError";
import InlinePrice from "./InlinePrice";
import { SaveBar, ReasonDialog } from "./SaveParts";
import { shown, validPrice, HEAD, SCROLL_AREA } from "./types";

/**
 * Vaccine prices. The government schedule's vaccines are free and cannot be
 * priced; the hospital's own vaccines can (empty = free). Saved through the
 * vaccination module's own rule.
 */
type Vac = { vaccineId: string; vaccineName: string; price: string | number | null; isActive: boolean; isGlobal: boolean };

export default function VaccinesView({ search, onDirty }: { search: string; onDirty: (n: number) => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { data = [], isLoading, error } = useQuery<Vac[]>({
    queryKey: ["price-book-vaccines"],
    queryFn: async () => (await axiosInstance.get("/vaccination/admin/vaccines")).data.data,
  });
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [saveOpen, setSaveOpen] = useState(false);
  const own = (v: Vac) => (Number(v.price ?? 0) > 0 ? shown(v.price) : "");
  const changed = data.filter((v) => edits[v.vaccineId] !== undefined && edits[v.vaccineId] !== own(v));
  useEffect(() => { onDirty(changed.length); }, [changed.length, onDirty]);

  if (isLoading) return <Box sx={{ p: 3 }}><CircularProgress size={22} /></Box>;
  if (error) return <Alert severity="warning" sx={{ m: 2 }}>{getApiErrorMessage(error, "Couldn't load the vaccines")}</Alert>;
  const q = search.trim().toLowerCase();
  // The hospital's own first: they are the ones with a price.
  const rows = data.filter((v) => v.isActive && (!q || v.vaccineName.toLowerCase().includes(q))).sort((a, b) => Number(a.isGlobal) - Number(b.isGlobal));

  const save = async (reason: string) => {
    for (const v of changed) if (!validPrice(edits[v.vaccineId])) throw new Error(`${v.vaccineName}: a price must be a number`);
    let done = 0;
    try {
      for (const v of changed) {
        await axiosInstance.put(`/hospital/soc/price-book/vaccines/${v.vaccineId}`, { price: edits[v.vaccineId] === "" ? null : Number(edits[v.vaccineId]), reason });
        done++;
      }
    } catch (err) {
      if (done) qc.invalidateQueries({ queryKey: ["price-book-vaccines"] });
      throw new Error(`${done} saved, then: ${getApiErrorMessage(err, "a price could not be saved")}`, { cause: err });
    }
    setSaveOpen(false); setEdits({});
    qc.invalidateQueries({ queryKey: ["price-book-vaccines"] });
    toast.success(`${done} vaccine price change${done === 1 ? "" : "s"} saved`);
  };

  return (
    <>
      <TableContainer sx={SCROLL_AREA}>
        <Table size="small" stickyHeader sx={{ "& td": { py: 0.5 } }}>
          <TableHead>
            <TableRow>
              <TableCell sx={HEAD}>Vaccine</TableCell>
              <TableCell align="right" sx={HEAD}>Price</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.length === 0 && <TableRow><TableCell colSpan={2} sx={{ color: "text.secondary", py: 3 }}>{q ? `Nothing matches "${search}".` : "No vaccines yet."}</TableCell></TableRow>}
            {rows.map((v) => (
              <TableRow key={v.vaccineId} hover>
                <TableCell>
                  <Typography variant="body2" sx={{ fontWeight: 500 }}>{v.vaccineName}</Typography>
                  {v.isGlobal && <Typography variant="caption" sx={{ color: "text.secondary" }}>Government schedule - always free</Typography>}
                </TableCell>
                <TableCell align="right">
                  {v.isGlobal ? <Typography sx={{ color: "text.disabled", fontSize: 14, pr: 1 }}>free</Typography> : (
                    <InlinePrice value={edits[v.vaccineId] ?? own(v)} placeholder="free" onChange={(x) => setEdits((all) => ({ ...all, [v.vaccineId]: x }))}
                      label={`${v.vaccineName} price`} changed={edits[v.vaccineId] !== undefined && edits[v.vaccineId] !== own(v)} />
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <SaveBar count={changed.length} onUndo={() => setEdits({})} onSave={() => setSaveOpen(true)} />
      {saveOpen && (
        <ReasonDialog
          title={`Save ${changed.length} vaccine price change${changed.length === 1 ? "" : "s"}`}
          lines={changed.map((v) => `${v.vaccineName}: ${edits[v.vaccineId] === "" ? "free" : edits[v.vaccineId]}`)}
          onClose={() => setSaveOpen(false)} onSave={save}
        />
      )}
    </>
  );
}
