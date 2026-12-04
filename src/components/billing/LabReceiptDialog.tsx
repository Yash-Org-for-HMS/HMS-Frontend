import { useRef } from "react";
import { printHtml } from "@/utils/printHtml";
import {
  Dialog, DialogTitle, DialogContent, DialogActions, Button, Box,
} from "@mui/material";
import { CloseRounded, PrintRounded } from "@mui/icons-material";
import { useQuery } from "@tanstack/react-query";
import { axiosInstance } from "@/api/axios";

import StandardInvoiceBill from "@/components/billing/StandardInvoiceBill";
import { ListSkeleton } from "@/components/TableRowsSkeleton";
import ErrorState from "@/components/ErrorState";
import { apiErrorText } from "@/utils/apiError";
import { SEMANTIC } from "@/styles/accents";

interface Props {
  open: boolean;
  /** The source order id (labOrderId / radiologyOrderId) whose receipt to reprint. */
  serviceId: string;
  onClose: () => void;
}

/**
 * Read-only receipt reprint for a paid lab / radiology order. Uses the
 * lab-authorised /billing/receipt/:serviceId endpoint (the reception invoice
 * endpoints are off-limits to a LAB_TECH) and renders the shared <BillDocument>.
 */
export default function LabReceiptDialog({ open, serviceId, onClose }: Props) {
  const receiptRef = useRef<HTMLDivElement>(null);

  const { data: invoice, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["lab-receipt", serviceId],
    queryFn: async () => (await axiosInstance.get(`/billing/receipt/${serviceId}`)).data.data,
    enabled: open && !!serviceId,
  });

  const print = () => {
    if (!receiptRef.current) return;
    printHtml(receiptRef.current.innerHTML, { title: invoice?.invoiceNumber || "Bill" });
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        Receipt {invoice?.invoiceNumber || ""}
        <Button onClick={onClose} sx={{ minWidth: 0, p: 1, color: "text.secondary" }}><CloseRounded /></Button>
      </DialogTitle>
      <DialogContent dividers>
        {isLoading ? <ListSkeleton />
          : isError ? <ErrorState message={apiErrorText(error)} onRetry={() => refetch()} />
          : invoice ? (
            <Box ref={receiptRef}>
              <StandardInvoiceBill invoice={invoice} />
            </Box>
          ) : null}
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button onClick={onClose} color="inherit">Close</Button>
        <Button variant="contained" startIcon={<PrintRounded />} disabled={!invoice} onClick={print} sx={{ bgcolor: SEMANTIC.success, "&:hover": { bgcolor: SEMANTIC.successDark } }}>Print</Button>
      </DialogActions>
    </Dialog>
  );
}
