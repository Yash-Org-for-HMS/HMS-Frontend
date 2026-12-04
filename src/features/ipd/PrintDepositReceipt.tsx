import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Box, Button } from "@mui/material";
import { PrintRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { formatDate, formatDateTime } from "@/utils/format";
import { amountInWords } from "@/utils/amountInWords";
import { getApiErrorMessage } from "@/utils/apiError";
import ErrorState from "@/components/ErrorState";
import DetailSkeleton from "@/components/skeletons/DetailSkeleton";
import { BillLetterhead, BillTitleBar, BillFooter, BillInfo } from "@/components/billing/BillDocument";
import { billAmount, billTable, billTh, billTd, billNum, billSubTd, INK } from "@/components/billing/billStyle";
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
        boxSizing: "border-box", fontFamily: "Arial, Helvetica, sans-serif",
        "@media screen": { boxShadow: "0 4px 16px rgba(0,0,0,0.12)" },
        "@media print": { boxShadow: "none", width: "100%", px: "12mm", py: "8mm" },
      }}>
        <BillLetterhead hospital={hospital} />
        <BillTitleBar title="Advance Receipt" />
        <BillInfo
          left={[
            { label: "Patient Name", value: r.patient?.name || "-" },
            { label: "UHID", value: r.patient?.uhid || "-" },
            { label: "Phone", value: r.patient?.phone || "-" },
            { label: "IP No.", value: r.admission.admissionNumber },
            { label: "Ward/Room/Bed", value: r.admission.bed || "-" },
          ]}
          right={[
            { label: "Receipt No.", value: r.receiptNumber },
            { label: "Receipt Date/Time", value: formatDateTime(r.paidAt) },
            { label: "Cashier Name", value: r.receivedBy || "-" },
            { label: "Admit Date", value: formatDate(r.admission.admissionDate) },
            { label: "Payment Mode", value: r.method ?? "Not recorded" },
          ]}
        />

        <table style={billTable}>
          <thead><tr>
            <th style={{ ...billTh, width: 24 }}>SI</th>
            <th style={billTh}>Description</th>
            <th style={{ ...billTh, ...billNum }}>Amount</th>
          </tr></thead>
          <tbody>
            <tr>
              <td style={billTd}>1</td>
              <td style={billTd}>
                Advance received against in-patient stay{r.advanceNumber > 1 ? ` (payment ${r.advanceNumber} for this stay)` : ""}
                {r.note && <div style={{ fontSize: 9.5 }}>{r.note}</div>}
              </td>
              <td style={{ ...billTd, ...billNum }}>{billAmount(r.amount)}</td>
            </tr>
            <tr>
              <td style={billSubTd} />
              <td style={{ ...billSubTd, textAlign: "right" }}>Total Received :</td>
              <td style={{ ...billSubTd, ...billNum }}>{billAmount(r.amount)}</td>
            </tr>
          </tbody>
        </table>
        <div style={{ marginTop: 8, fontSize: 10.5 }}><b>Amount in words :</b> {amountInWords(r.amount)}</div>
        {r.advanceNumber > 1 && (
          <div style={{ marginTop: 4, fontSize: 10.5 }}><b>Total advance for this stay :</b> {billAmount(r.advancesToDate)}</div>
        )}

        <BillFooter>
          This is an advance, not a bill. It is set against the final bill at discharge; any balance is refunded as per hospital policy.
          This is a computer generated receipt and hence no signature required.
        </BillFooter>
      </Box>
    </Box>
  );
}
