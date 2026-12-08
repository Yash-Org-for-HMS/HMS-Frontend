import { useState } from "react";
import ReportText from "@/components/lab/ReportText";
import { SEMANTIC, BRAND } from "@/styles/accents";
import { getApiErrorMessage } from "@/utils/apiError";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import {
  Dialog, DialogTitle, DialogContent, DialogActions, Button, TextField,
  Stack, Typography, Box, IconButton, Tabs, Tab, MenuItem, Collapse, Link,
} from "@mui/material";
import {
  MonitorHeartRounded, AddRounded, DeleteOutlineRounded, HourglassTopRounded,
  CheckCircleRounded, PendingActionsRounded, ExpandMoreRounded, ExpandLessRounded, CameraAltRounded,
} from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { assetUrl } from "@/utils/assetUrl";
import { formatINR } from "@/utils/format";
import { testPrice } from "@/components/lab/testPrice";
import RadiologyTestPicker, { type PickedRadTest } from "@/components/lab/RadiologyTestPicker";
import { useToast } from "@/providers/ToastContext";
import { useConfirm } from "@/providers/ConfirmContext";
import HeartbeatLoader from "../HeartbeatLoader";
import SoftChip from "../SoftChip";

interface Props {
  open: boolean;
  onClose: () => void;
  admission: any; // { admissionId, patientName }
  /** A resident on the ward round: orders and reads, never cancels a scan. */
  orderOnly?: boolean;
}

const PRIORITIES = [
  { value: 1, label: "Routine" },
  { value: 2, label: "Urgent" },
  { value: 3, label: "STAT" },
];
const STATUS_CHIP: Record<string, any> = {
  PENDING: { label: "Pending", icon: <HourglassTopRounded sx={{ fontSize: 14 }} />, bg: "rgba(245,158,11,0.12)", color: "#b45309" },
  IN_PROGRESS: { label: "In progress", icon: <PendingActionsRounded sx={{ fontSize: 14 }} />, bg: "rgba(59,130,246,0.12)", color: SEMANTIC.infoDark },
  COMPLETED: { label: "Completed", icon: <CheckCircleRounded sx={{ fontSize: 14 }} />, bg: "rgba(16,185,129,0.12)", color: SEMANTIC.successDark },
};

export default function IpdRadiologyOrdersDialog({ open, onClose, admission, orderOnly = false }: Props) {
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const [tab, setTab] = useState<"order" | "results">("order");
  const [selectedTest, setSelectedTest] = useState<PickedRadTest | null>(null); // current pick
  const [pickerOpen, setPickerOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const [basket, setBasket] = useState<{ chargeItemId: string; scanType: string; notes: string; price: number | null; priceAtBilling?: boolean }[]>([]);
  const [priorityId, setPriorityId] = useState(1);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  const { data: orders = [], isFetching, refetch } = useQuery<any[]>({
    queryKey: ["ipd-admission-radiology", admission?.admissionId],
    queryFn: async () => (await axiosInstance.get(`/ipd/admissions/${admission.admissionId}/radiology-orders`)).data.data,
    enabled: open && !!admission?.admissionId,
  });

  const lineFor = (t: PickedRadTest) => ({ chargeItemId: t.chargeItemId, scanType: t.testName, notes: notes.trim(), price: Number(t.price), priceAtBilling: t.priceAtBilling });

  const addToBasket = () => {
    if (!selectedTest) return;
    setBasket([...basket, lineFor(selectedTest)]);
    setSelectedTest(null);
    setNotes("");
  };
  const removeFromBasket = (idx: number) => setBasket(basket.filter((_, i) => i !== idx));

  // A scan chosen in the picker but not yet "added" still counts - so ordering a
  // single scan needs no extra Add click. Add stays useful for stacking several.
  const effectiveScans = selectedTest ? [...basket, lineFor(selectedTest)] : basket;
  const estTotal = effectiveScans.reduce((s, x) => s + (x.price || 0), 0);

  const afterChange = () => {
    refetch();
    qc.invalidateQueries({ queryKey: ["ipd-admission", admission?.admissionId] });
  };

  const submit = async () => {
    if (!effectiveScans.length) return;
    setSaving(true);
    try {
      await axiosInstance.post(`/ipd/admissions/${admission.admissionId}/radiology-orders`, { priorityId, scans: effectiveScans });
      toast.success(`${effectiveScans.length} scan${effectiveScans.length === 1 ? "" : "s"} sent to radiology`);
      setBasket([]);
      setSelectedTest(null);
      setNotes("");
      afterChange();
      setTab("results");
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Failed to order scans"));
    } finally {
      setSaving(false);
    }
  };

  const cancelOrder = async (o: any) => {
    const ok = await confirm({
      title: "Cancel scan",
      message: `Cancel the ${o.scanType} order? This is only possible before the radiologist starts.`,
      confirmText: "Cancel scan",
      destructive: true,
    });
    if (!ok) return;
    setBusyId(o.radiologyOrderId);
    try {
      await axiosInstance.delete(`/ipd/admissions/${admission.admissionId}/radiology-orders/${o.radiologyOrderId}`);
      toast.success("Scan cancelled");
      afterChange();
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Failed to cancel"));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} maxWidth="md" fullWidth>
      <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        <MonitorHeartRounded sx={{ color: BRAND.action }} /> Radiology / Imaging
        {isFetching && <HeartbeatLoader size={18} />}
      </DialogTitle>
      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ px: 2, borderBottom: "1px solid", borderColor: "divider", "& .Mui-selected": { color: "#7c3aed !important" }, "& .MuiTabs-indicator": { bgcolor: BRAND.action } }}>
        <Tab value="order" label="Order Scans" sx={{ textTransform: "none", fontWeight: 600 }} />
        <Tab value="results" label={`Scans & Reports${orders.length ? ` (${orders.length})` : ""}`} sx={{ textTransform: "none", fontWeight: 600 }} />
      </Tabs>
      <DialogContent dividers>
        <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>
          {admission?.patientName} - ordering a scan sends it to the radiology queue; once reported, the charge rolls onto the discharge bill.
        </Typography>

        {tab === "order" ? (
          <Stack spacing={2}>
            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1.2fr 2fr auto" }, gap: 2, alignItems: "start" }}>
              <Box>
                <Button variant="outlined" fullWidth startIcon={<CameraAltRounded />} onClick={() => setPickerOpen(true)} sx={{ textTransform: "none", justifyContent: "flex-start" }}>
                  {selectedTest ? selectedTest.testName : "Select radiology test"}
                </Button>
                {selectedTest && <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mt: 0.5 }}>{testPrice(selectedTest)}</Typography>}
              </Box>
              <TextField label="Clinical note (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. R/O chest infection" />
              <Button onClick={addToBasket} disabled={!selectedTest} startIcon={<AddRounded />} sx={{ textTransform: "none", mt: 0.5, color: BRAND.action }}>Add</Button>
            </Box>

            {basket.length > 0 && (
              <Box sx={{ border: "1px solid", borderColor: "divider", borderRadius: 2, p: 1.5 }}>
                <Stack spacing={1}>
                  {basket.map((s, i) => (
                    <Box key={i} sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>{s.scanType}</Typography>
                        {s.notes && <Typography variant="caption" sx={{ color: "text.secondary" }}>{s.notes}</Typography>}
                      </Box>
                      {s.price != null && <Typography variant="caption" sx={{ color: "text.secondary" }}>{testPrice(s)}</Typography>}
                      <IconButton size="small" onClick={() => removeFromBasket(i)} sx={{ color: SEMANTIC.danger }}><DeleteOutlineRounded fontSize="small" /></IconButton>
                    </Box>
                  ))}
                </Stack>
                {estTotal > 0 && <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mt: 1 }}>Estimated <strong>{formatINR(estTotal)}</strong></Typography>}
              </Box>
            )}

            <TextField select label="Priority" value={priorityId} onChange={(e) => setPriorityId(Number(e.target.value))} sx={{ maxWidth: 220 }}>
              {PRIORITIES.map((p) => <MenuItem key={p.value} value={p.value}>{p.label}</MenuItem>)}
            </TextField>
          </Stack>
        ) : orders.length === 0 ? (
          <Typography variant="body2" sx={{ color: "text.secondary", py: 3, textAlign: "center" }}>No scans ordered yet for this admission.</Typography>
        ) : (
          <Stack spacing={1.5}>
            {orders.map((o) => {
              const sc = STATUS_CHIP[o.status] || STATUS_CHIP.PENDING;
              const isOpen = expanded === o.radiologyOrderId;
              const report = o.reports?.[0];
              const hasReport = !!(o.radiologistNotes || o.reportUrl || report?.findings || report?.impression);
              return (
                <Box key={o.radiologyOrderId} sx={{ border: "1px solid", borderColor: "divider", borderRadius: 2 }}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1, p: 1.5 }}>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>{o.scanType}</Typography>
                      <Typography variant="caption" sx={{ color: "text.secondary" }}>
                        {o.orderDate ? dayjs(o.orderDate).format("DD MMM YYYY, h:mm A") : "-"}
                      </Typography>
                    </Box>
                    <SoftChip {...sc} />
                    {o.status === "PENDING" && !orderOnly && (
                      <IconButton size="small" disabled={busyId === o.radiologyOrderId} onClick={() => cancelOrder(o)} sx={{ color: SEMANTIC.danger }} title="Cancel scan">
                        <DeleteOutlineRounded fontSize="small" />
                      </IconButton>
                    )}
                    <IconButton size="small" onClick={() => setExpanded(isOpen ? null : o.radiologyOrderId)}>
                      {isOpen ? <ExpandLessRounded /> : <ExpandMoreRounded />}
                    </IconButton>
                  </Box>
                  <Collapse in={isOpen}>
                    <Box sx={{ borderTop: "1px solid", borderColor: "divider", p: 1.5 }}>
                      {hasReport ? (
                        <Stack spacing={0.75}>
                          {(report?.findings || o.radiologistNotes) && (
                            <Box>
                              <Typography variant="caption" sx={{ fontWeight: 700, color: "text.secondary", textTransform: "uppercase" }}>Findings</Typography>
                              <ReportText text={report?.findings || o.radiologistNotes || ""} />
                            </Box>
                          )}
                          {report?.impression && (
                            <Box>
                              <Typography variant="caption" sx={{ fontWeight: 700, color: "text.secondary", textTransform: "uppercase" }}>Impression</Typography>
                              <Typography variant="body2">{report.impression}</Typography>
                            </Box>
                          )}
                          {(o.reportUrl || report?.reportUrl) && (
                            <Link href={assetUrl(o.reportUrl || report?.reportUrl)} target="_blank" rel="noopener noreferrer" sx={{ fontSize: "0.875rem", color: BRAND.action }}>View report file</Link>
                          )}
                        </Stack>
                      ) : (
                        <Typography variant="body2" sx={{ color: "text.secondary" }}>Report not available yet.</Typography>
                      )}
                    </Box>
                  </Collapse>
                </Box>
              );
            })}
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button onClick={onClose} color="inherit" disabled={saving}>Close</Button>
        {tab === "order" && (
          <Button variant="contained" onClick={submit} disabled={saving || effectiveScans.length === 0}
            startIcon={saving ? <HeartbeatLoader size={22} /> : <AddRounded />}
>
            Order {effectiveScans.length || ""} scan{effectiveScans.length === 1 ? "" : "s"}
          </Button>
        )}
      </DialogActions>
      <RadiologyTestPicker
        side="IPD"
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={(t) => setSelectedTest(t)}
        catalogUrl="/ipd/radiology-catalog"
        accent={BRAND.action}
      />
    </Dialog>
  );
}
