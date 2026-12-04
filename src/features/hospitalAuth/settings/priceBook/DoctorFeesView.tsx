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
 * Doctor fees: OPD consultation and IPD ward visit, per doctor. Saved on the
 * doctor (the Price Book's own endpoint changes the fees and nothing else). In a
 * branch view: the doctor's fee at that branch, grey = the doctor's own fee.
 */
type Doc = { doctorId: string; name: string; department: string | null; consultationFee: number; ipdVisitCharge: number; branch: { consultationFee: number | null; ipdVisitCharge: number | null } | null };
type Field = "consultationFee" | "ipdVisitCharge";
const FIELDS: { key: Field; label: string }[] = [{ key: "consultationFee", label: "OPD consultation" }, { key: "ipdVisitCharge", label: "IPD ward visit" }];

export default function DoctorFeesView({ branchId, branchName, search, onDirty }: { branchId: string | null; branchName: string; search: string; onDirty: (n: number) => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { data = [], isLoading, error } = useQuery<Doc[]>({
    queryKey: ["price-book-doctors", branchId],
    queryFn: async () => (await axiosInstance.get("/hospital/soc/price-book/doctors", { params: branchId ? { branchId } : {} })).data.data,
  });
  const [edits, setEdits] = useState<Record<string, Partial<Record<Field, string>>>>({});
  const [saveOpen, setSaveOpen] = useState(false);
  const own = (d: Doc, f: Field) => (branchId ? shown(d.branch?.[f]) : shown(d[f]));
  const changed = data.filter((d) => FIELDS.some((f) => edits[d.doctorId]?.[f.key] !== undefined && edits[d.doctorId]?.[f.key] !== own(d, f.key)));
  useEffect(() => { onDirty(changed.length); }, [changed.length, onDirty]);

  if (isLoading) return <Box sx={{ p: 3 }}><CircularProgress size={22} /></Box>;
  if (error) return <Alert severity="warning" sx={{ m: 2 }}>{getApiErrorMessage(error, "Couldn't load the doctors")}</Alert>;
  const q = search.trim().toLowerCase();
  const rows = data.filter((d) => !q || d.name.toLowerCase().includes(q) || (d.department ?? "").toLowerCase().includes(q));

  const save = async (reason: string) => {
    for (const d of changed) for (const f of FIELDS) {
      const v = edits[d.doctorId]?.[f.key];
      if (v === undefined) continue;
      if (!validPrice(v) || (!branchId && !(Number(v) > 0))) throw new Error(`${d.name}: ${f.label} fee must be a number above 0`);
    }
    let done = 0;
    try {
      for (const d of changed) {
        const e = edits[d.doctorId] ?? {};
        const body: Record<string, unknown> = { reason, ...(branchId ? { branchId } : {}) };
        for (const f of FIELDS) if (e[f.key] !== undefined && e[f.key] !== own(d, f.key)) body[f.key] = e[f.key] === "" ? null : Number(e[f.key]);
        await axiosInstance.put(`/hospital/soc/price-book/doctors/${d.doctorId}`, body);
        done++;
      }
    } catch (err) {
      if (done) qc.invalidateQueries({ queryKey: ["price-book-doctors"] });
      throw new Error(`${done} saved, then: ${getApiErrorMessage(err, "a fee could not be saved")}`, { cause: err });
    }
    setSaveOpen(false); setEdits({});
    qc.invalidateQueries({ queryKey: ["price-book-doctors"] });
    toast.success(`${done} doctor fee change${done === 1 ? "" : "s"} saved`);
  };

  return (
    <>
      <TableContainer sx={SCROLL_AREA}>
        <Table size="small" stickyHeader sx={{ "& td": { py: 0.5 } }}>
          <TableHead>
            <TableRow>
              <TableCell sx={HEAD}>Doctor</TableCell>
              {FIELDS.map((f) => <TableCell key={f.key} align="right" sx={HEAD}>{f.label}</TableCell>)}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.length === 0 && <TableRow><TableCell colSpan={3} sx={{ color: "text.secondary", py: 3 }}>{q ? `Nothing matches "${search}".` : branchId ? `No doctors work at ${branchName}.` : "No doctors yet."}</TableCell></TableRow>}
            {rows.map((d) => (
              <TableRow key={d.doctorId} hover>
                <TableCell>
                  <Typography variant="body2" sx={{ fontWeight: 500 }}>{d.name}</Typography>
                  {d.department && <Typography variant="caption" sx={{ color: "text.secondary" }}>{d.department}</Typography>}
                </TableCell>
                {FIELDS.map((f) => (
                  <TableCell key={f.key} align="right">
                    <InlinePrice value={edits[d.doctorId]?.[f.key] ?? own(d, f.key)} placeholder={branchId ? shown(d[f.key]) : ""}
                      onChange={(v) => setEdits((all) => ({ ...all, [d.doctorId]: { ...all[d.doctorId], [f.key]: v } }))}
                      label={`${d.name} ${f.label} fee`} changed={edits[d.doctorId]?.[f.key] !== undefined && edits[d.doctorId]?.[f.key] !== own(d, f.key)} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <SaveBar count={changed.length} onUndo={() => setEdits({})} onSave={() => setSaveOpen(true)} />
      {saveOpen && (
        <ReasonDialog
          title={`Save ${changed.length} doctor fee change${changed.length === 1 ? "" : "s"}${branchId ? ` for ${branchName}` : ""}`}
          lines={changed.map((d) => `${d.name}: ${FIELDS.filter((f) => edits[d.doctorId]?.[f.key] !== undefined && edits[d.doctorId]?.[f.key] !== own(d, f.key))
            .map((f) => `${f.label} ${edits[d.doctorId]?.[f.key] === "" ? "back to the doctor's own fee" : edits[d.doctorId]?.[f.key]}`).join(", ")}`)}
          note="New fees apply to visits billed from now on. Bills already made never change."
          onClose={() => setSaveOpen(false)} onSave={save}
        />
      )}
    </>
  );
}

