import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Autocomplete, Box, Button, Chip, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
} from "@mui/material";
import { SendRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import PageHeader from "@/components/layout/PageHeader";
import ErrorState from "@/components/ErrorState";
import Mascot from "@/components/Mascot";
import DetailSkeleton from "@/components/skeletons/DetailSkeleton";
import { useToast } from "@/providers/ToastContext";
import { useHospitalAuth } from "@/providers/HospitalAuthContext";
import { hasAction } from "@/constants/roles";
import { getApiErrorMessage, apiErrorText } from "@/utils/apiError";
import { formatDateTime } from "@/utils/format";
import { SEMANTIC, NEUTRAL } from "@/styles/accents";

// Asking the branch's store room for something - a spare bed, a wheelchair,
// linen (backend storeRoom.service). Shared by the nurse and housekeeping
// panels. The store keeper issues it or says no; the answer shows here.

interface StoreOption { storeItemId: string; itemName: string; category: string; unit: string | null; tracking: string; inStore: number }
type Status = "PENDING" | "ISSUED" | "REJECTED" | "CANCELLED";
interface MyRequest {
  storeRequestId: string; itemName: string; unit: string | null; quantity: number; issuedQty: number; neededFor: string; note: string | null;
  status: Status; requestedAt: string; decidedAt: string | null; decisionNote: string | null; decidedByName: string | null;
  requestedByName?: string | null;
}

const STATUS: Record<Status, { label: string; color: string }> = {
  PENDING: { label: "Waiting", color: SEMANTIC.warning },
  ISSUED: { label: "Issued", color: SEMANTIC.success },
  REJECTED: { label: "Turned down", color: SEMANTIC.danger },
  CANCELLED: { label: "Withdrawn", color: NEUTRAL.muted },
};
const CATEGORY_LABEL: Record<string, string> = { BEDS_FURNITURE: "Beds & furniture", EQUIPMENT: "Medical equipment", LINEN: "Linen", OTHER: "Other" };
const headCell = { color: "text.secondary", fontWeight: 700, fontSize: "0.75rem", textTransform: "uppercase", borderColor: "divider" } as const;

export default function StoreRequestsPage() {
  const toast = useToast();
  const { user, activeBranchId } = useHospitalAuth();
  const noBranch = !activeBranchId;
  // A ward's in-charge (nursing administration: every ward) follows the ward's requests too.
  const followsWards = hasAction(user, "store.wardRequests");
  const { data: items = [], isLoading: loadingItems } = useQuery({
    queryKey: ["store-requestable", activeBranchId],
    enabled: !noBranch,
    queryFn: async () => (await axiosInstance.get("/store-requests/items")).data.data as StoreOption[],
  });
  const { data: places = [] } = useQuery({
    queryKey: ["store-request-places", activeBranchId],
    queryFn: async () => (await axiosInstance.get("/store-requests/places")).data.data as string[],
    staleTime: 5 * 60_000,
  });
  const { data: mine = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ["store-requests-mine"],
    queryFn: async () => (await axiosInstance.get("/store-requests/mine")).data.data as MyRequest[],
    refetchInterval: 60_000,
  });
  const { data: wardRows = [], refetch: refetchWards } = useQuery({
    queryKey: ["store-requests-wards", activeBranchId],
    enabled: followsWards,
    queryFn: async () => (await axiosInstance.get("/store-requests/wards")).data.data as MyRequest[],
    refetchInterval: 60_000,
  });
  const refreshAll = () => { refetch(); if (followsWards) refetchWards(); };

  const [itemId, setItemId] = useState("");
  const [q, setQ] = useState("1");
  const [place, setPlace] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const item = items.find((i) => i.storeItemId === itemId);
  const n = Number(q);
  const ok = !!item && Number.isInteger(n) && n >= 1 && n <= 1000 && !!place.trim();

  const send = async () => {
    setBusy(true);
    try {
      await axiosInstance.post("/store-requests", { storeItemId: itemId, quantity: n, neededFor: place.trim(), note: note.trim() || undefined });
      toast.success("Request sent to the store room");
      setItemId(""); setQ("1"); setNote("");
      refreshAll();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Could not send the request"));
    } finally {
      setBusy(false);
    }
  };
  const withdraw = async (id: string) => {
    try {
      await axiosInstance.post(`/store-requests/${id}/cancel`);
      toast.success("Request withdrawn");
      refreshAll();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Could not withdraw it"));
    }
  };

  if (isLoading) return <DetailSkeleton />;
  if (isError) return <ErrorState message={apiErrorText(error)} onRetry={() => refetch()} />;

  return (
    <Box>
      <PageHeader title="Store requests" subtitle="Ask the store room for spare beds, equipment or linen. Medicines and consumables go through Pharmacy." />

      <Paper elevation={0} sx={{ p: 2, mb: 3, borderRadius: 3, border: "1px solid", borderColor: "divider" }}>
        <Typography variant="subtitle2" sx={{ mb: 1.5 }}>New request</Typography>
        {noBranch ? (
          <Typography variant="body2" sx={{ color: "text.secondary" }}>Choose a branch in the top bar first - each branch has its own store room.</Typography>
        ) : !loadingItems && items.length === 0 ? (
          <Typography variant="body2" sx={{ color: "text.secondary" }}>The store room has nothing on its list yet.</Typography>
        ) : (
          <>
            <Stack direction={{ xs: "column", md: "row" }} spacing={1.5}>
              <TextField select size="small" label="Item" value={itemId} onChange={(e) => setItemId(e.target.value)} sx={{ flex: 2, minWidth: 240 }}>
                {items.map((i) => (
                  <MenuItem key={i.storeItemId} value={i.storeItemId}>
                    {i.itemName}
                    <Typography component="span" variant="caption" sx={{ ml: 1, color: i.inStore ? "text.secondary" : SEMANTIC.danger }}>
                      {CATEGORY_LABEL[i.category] ?? i.category} - {i.inStore} in store
                    </Typography>
                  </MenuItem>
                ))}
              </TextField>
              <TextField size="small" type="number" label="How many" value={q} onChange={(e) => setQ(e.target.value)} inputProps={{ min: 1, max: 1000 }} sx={{ width: 120 }}
                helperText={item && n > item.inStore ? `Store has ${item.inStore}` : item?.unit ?? " "} />
              <Autocomplete freeSolo options={places} inputValue={place} onInputChange={(_e, v) => setPlace(v)} sx={{ flex: 2, minWidth: 220 }}
                renderInput={(params) => <TextField {...params} size="small" required label="Needed for" placeholder="Ward, department or place" inputProps={{ ...params.inputProps, maxLength: 120 }} />} />
            </Stack>
            <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} sx={{ mt: 1, alignItems: { md: "center" } }}>
              <TextField size="small" label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} inputProps={{ maxLength: 500 }} sx={{ flex: 1 }} />
              <Button variant="contained" startIcon={<SendRounded />} disabled={!ok || busy} onClick={send} sx={{ textTransform: "none" }}>Send request</Button>
            </Stack>
          </>
        )}
      </Paper>


      <Paper elevation={0} sx={{ borderRadius: 3, border: "1px solid", borderColor: "divider" }}>
        <Typography variant="subtitle2" sx={{ p: 2, pb: 1 }}>My requests</Typography>
        {mine.length === 0
          ? <Mascot pose="nothing-here-yet" title="No requests yet" subtitle="What you ask the store room for shows here, with its answer." />
          : <RequestTable rows={mine} onWithdraw={withdraw} />}
      </Paper>

      {followsWards && (
        <Paper elevation={0} sx={{ mt: 3, borderRadius: 3, border: "1px solid", borderColor: "divider" }}>
          <Box sx={{ p: 2, pb: 1 }}>
            <Typography variant="subtitle2">My wards&apos; requests</Typography>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>Every request whose &quot;Needed for&quot; is a ward you run, whoever raised it.</Typography>
          </Box>
          {wardRows.length === 0
            ? <Typography variant="body2" sx={{ color: "text.secondary", px: 2, pb: 2 }}>No requests for your wards.</Typography>
            : <RequestTable rows={wardRows} showAsker onWithdraw={withdraw} />}
        </Paper>
      )}
    </Box>
  );
}

function RequestTable({ rows, showAsker = false, onWithdraw }: { rows: MyRequest[]; showAsker?: boolean; onWithdraw: (id: string) => void }) {
  return (
    <TableContainer>
      <Table size="small">
        <TableHead>
          <TableRow>
            {["Asked", "Item", "How many", "Needed for", ...(showAsker ? ["Asked by"] : []), "Status", "Store's answer", ""].map((h) => <TableCell key={h} sx={headCell}>{h}</TableCell>)}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.storeRequestId} hover>
              <TableCell sx={{ borderColor: "divider", whiteSpace: "nowrap" }}>{formatDateTime(r.requestedAt)}</TableCell>
              <TableCell sx={{ borderColor: "divider", fontWeight: 600 }}>
                {r.itemName}
                {r.note && <Typography variant="caption" sx={{ display: "block", color: "text.secondary" }}>{r.note}</Typography>}
              </TableCell>
              <TableCell sx={{ borderColor: "divider" }}>
                {r.status === "ISSUED" && r.issuedQty < r.quantity ? `${r.issuedQty} of ${r.quantity}` : r.quantity}{r.unit ? ` ${r.unit}` : ""}
              </TableCell>
              <TableCell sx={{ borderColor: "divider" }}>{r.neededFor}</TableCell>
              {showAsker && <TableCell sx={{ borderColor: "divider", color: "text.secondary" }}>{r.requestedByName ?? ""}</TableCell>}
              <TableCell sx={{ borderColor: "divider" }}>
                <Chip size="small" label={STATUS[r.status].label} sx={{ bgcolor: `${STATUS[r.status].color}1f`, color: STATUS[r.status].color, fontWeight: 700 }} />
              </TableCell>
              <TableCell sx={{ borderColor: "divider", color: "text.secondary" }}>
                {r.status !== "PENDING" && r.status !== "CANCELLED" && [r.decisionNote, r.decidedByName, r.decidedAt && formatDateTime(r.decidedAt)].filter(Boolean).join(" - ")}
              </TableCell>
              <TableCell align="right" sx={{ borderColor: "divider" }}>
                {r.status === "PENDING" && <Button size="small" color="inherit" onClick={() => onWithdraw(r.storeRequestId)} sx={{ textTransform: "none" }}>Withdraw</Button>}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
