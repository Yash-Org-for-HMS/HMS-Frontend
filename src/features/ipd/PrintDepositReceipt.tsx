import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Box, Button } from "@mui/material";
import { PrintRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { formatDate, formatDateTime, formatINR } from "@/utils/format";
import { amountInWords } from "@/utils/amountInWords";
import { getApiErrorMessage } from "@/utils/apiError";
import ErrorState from "@/components/ErrorState";
import DetailSkeleton from "@/components/skeletons/DetailSkeleton";
import { BillLetterhead, BillTitleBar, BillFooter } from "@/components/billing/BillDocument";
import { useLetterhead } from "@/hooks/useLetterhead";

/**
 * The receipt for one advance (deposit) paid on an in-patient stay - what the
 * family takes away from the desk for the money they handed over. Not a bill:
 * the advance is set against the discharge bill later.
 */

interface DepositReceipt {
  receiptNumber: string;
  paidAt: string;
  amount: number;
  method: string | null;
  note: string | null;
  receivedBy: string | null;
  advanceNumber: number;
  advancesToDate: number;
  admission: { admissionNumber: string; admissionDate: string; bed: string | null };
  patient: { name: string; uhid: string | null; phone: string | null } | null;
}

const INK = "#111827", SUB = "#6b7280", LINE = "#e5e7eb", ACCENT = "#0e7490";

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div style={{ display: "flex", gap: 10, fontSize: 12.5, marginBottom: 3 }}>
      <span style={{ color: SUB, minWidth: 104 }}>{k}</span>
      <span style={{ color: INK }}>{v ?? "-"}</span>
    </div>
  );
}

export default function PrintDepositReceipt() {
  const { entryId } = useParams();
  const hospital = useLetterhead();
  const { data: r, isLoading, isError, error, refetch } = useQuery<DepositReceipt>({
    queryKey: ["deposit-receipt", entryId],
    queryFn: async () => (await axiosInstance.get(`/ipd/deposits/${entryId}/receipt`)).data.data,
  });

  if (isLoading) return <DetailSkeleton />;
  if (isError || !r) return <ErrorState message={getApiErrorMessage(error, "Couldn't load this receipt")} onRetry={() => void refetch()} />;

  return (
    <Box sx={{ bgcolor: "#eef2f5", minHeight: "100vh", py: { xs: 0, sm: 3 }, "@media print": { bgcolor: "white", py: 0 } }}>
      <Box className="no-print" sx={{ maxWidth: "210mm", mx: "auto", mb: 1.5, px: 2, display: "flex", justifyContent: "flex-end", "@media print": { display: "none" } }}>
        <Button variant="contained" startIcon={<PrintRounded />} onClick={() => window.print()} sx={{ textTransform: "none" }}>Print</Button>
      </Box>

      <Box sx={{
        width: "210mm", mx: "auto", bgcolor: "white", color: INK, px: "16mm", py: "12mm",
        boxSizing: "border-box", fontFamily: "'Inter', Arial, sans-serif",
        "@media screen": { boxShadow: "0 4px 16px rgba(0,0,0,0.12)" },
        "@media print": { boxShadow: "none", width: "100%", px: "12mm", py: "8mm" },
      }}>
        <BillLetterhead hospital={hospital} />
        <BillTitleBar title="Advance Receipt" right={<>No. <b style={{ color: INK }}>{r.receiptNumber}</b></>} />

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginBottom: 14 }}>
          <div style={{ border: `1px solid ${LINE}`, borderRadius: 5, padding: "9px 11px" }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: ACCENT, letterSpacing: 0.6, marginBottom: 5 }}>RECEIVED FROM</div>
            <Row k="Patient" v={<b>{r.patient?.name}</b>} />
            <Row k="UHID / MRN" v={r.patient?.uhid} />
            <Row k="Phone" v={r.patient?.phone} />
          </div>
          <div style={{ border: `1px solid ${LINE}`, borderRadius: 5, padding: "9px 11px" }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: ACCENT, letterSpacing: 0.6, marginBottom: 5 }}>IN-PATIENT STAY</div>
            <Row k="IP No" v={r.admission.admissionNumber} />
            <Row k="Admitted" v={formatDate(r.admission.admissionDate)} />
            <Row k="Ward / Bed" v={r.admission.bed} />
          </div>
        </div>

        <div style={{ border: `1.5px solid ${INK}`, borderRadius: 6, padding: "12px 14px", marginBottom: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 16 }}>
            <div style={{ fontSize: 13 }}>
              Received as advance{r.advanceNumber > 1 ? ` (payment ${r.advanceNumber} for this stay)` : ""}
            </div>
            <div style={{ fontSize: 22, fontWeight: 800 }}>{formatINR(r.amount)}</div>
          </div>
          <div style={{ fontSize: 12.5, marginTop: 4, fontStyle: "italic" }}>{amountInWords(r.amount)}</div>
        </div>

        <Row k="Date & time" v={formatDateTime(r.paidAt)} />
        <Row k="Paid by" v={r.method ?? "Not recorded"} />
        {r.note && <Row k="Note" v={r.note} />}
        {r.advanceNumber > 1 && <Row k="Advance so far" v={<b>{formatINR(r.advancesToDate)}</b>} />}

        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 36 }}>
          <div style={{ textAlign: "center", minWidth: 200 }}>
            <div style={{ borderTop: "1px solid #94a3b8", paddingTop: 5, fontSize: 12.5, fontWeight: 700 }}>{r.receivedBy || "Cashier"}</div>
            <div style={{ fontSize: 11, color: SUB }}>Received by</div>
          </div>
        </div>

        <BillFooter>
          This is an advance, not a bill. It is set against the final bill at discharge; any balance is refunded as per hospital policy. Please keep this receipt.
        </BillFooter>
      </Box>
    </Box>
  );
}
