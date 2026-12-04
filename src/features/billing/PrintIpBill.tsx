import { useEffect, useState } from "react";
import { getApiErrorMessage } from "@/utils/apiError";
import ErrorState from "@/components/ErrorState";
import { useParams } from "react-router-dom";
import { Box, Typography, ToggleButton, ToggleButtonGroup, Button } from "@mui/material";
import { PrintRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import DetailSkeleton from "@/components/skeletons/DetailSkeleton";
import IpBillDocument from "@/components/billing/IpBillDocument";
import { INK } from "@/components/billing/billStyle";

/**
 * The in-patient final bill on an A4 sheet, ready to print. The bill itself is
 * IpBillDocument (also shown in the bill window). A screen-only Summary view
 * collapses the lines to one per department.
 */
export default function PrintIpBill() {
  const { invoiceId } = useParams();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [inv, setInv] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [mode, setMode] = useState<"detailed" | "summary">("detailed");

  useEffect(() => {
    (async () => {
      try {
        const res = await axiosInstance.get(`/reception/billing/invoices/${invoiceId}/detail`);
        setInv(res.data.data);
      } catch (err: unknown) {
        setError(getApiErrorMessage(err, "Failed to load this bill"));
      } finally { setLoading(false); }
    })();
  }, [invoiceId, attempt]);

  if (loading) return <DetailSkeleton />;
  const retry = () => { setError(null); setLoading(true); setAttempt((a) => a + 1); };
  if (error) return <ErrorState message={error} onRetry={retry} />;
  if (!inv) return <Typography sx={{ p: 4 }}>Bill not found</Typography>;

  return (
    <Box sx={{ bgcolor: "#eef2f5", minHeight: "100vh", py: { xs: 0, sm: 3 }, "@media print": { bgcolor: "white", py: 0 } }}>
      {/* Screen-only controls */}
      <Box className="no-print" sx={{ maxWidth: "210mm", mx: "auto", mb: 1.5, px: 2, display: "flex", justifyContent: "space-between", alignItems: "center", "@media print": { display: "none" } }}>
        <ToggleButtonGroup size="small" exclusive value={mode} onChange={(_, v) => v && setMode(v)}>
          <ToggleButton value="detailed" sx={{ textTransform: "none" }}>Detailed</ToggleButton>
          <ToggleButton value="summary" sx={{ textTransform: "none" }}>Summary</ToggleButton>
        </ToggleButtonGroup>
        <Button variant="contained" startIcon={<PrintRounded />} onClick={() => window.print()} sx={{ textTransform: "none" }}>Print</Button>
      </Box>

      <Box sx={{
        width: "210mm", minHeight: "297mm", mx: "auto", bgcolor: "white", color: INK, px: "12mm", py: "10mm",
        boxSizing: "border-box", fontFamily: "Arial, Helvetica, sans-serif",
        "@media screen": { boxShadow: "0 4px 16px rgba(0,0,0,0.12)" },
        "@media print": { boxShadow: "none", width: "100%", px: 0, py: 0 },
      }}>
        <IpBillDocument inv={inv} mode={mode} />
      </Box>
    </Box>
  );
}
