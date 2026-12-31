import { useState, useEffect, useRef } from "react";
import { formatDate } from "@/utils/format";
import { SEMANTIC, BRAND, NEUTRAL } from "@/styles/accents";
import { getApiErrorMessage } from "@/utils/apiError";
import {
  Box, Typography, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow,
  Button, useTheme, alpha, Tabs, Tab, MenuItem, Select, IconButton, Tooltip, TextField,
  InputAdornment, FormControlLabel, Switch, Chip
} from "@mui/material";
import { AddRounded, ShoppingCartRounded, CheckCircleRounded, EditRounded, SearchRounded, TuneRounded, PersonSearchRounded, AssignmentReturnRounded, SwapHorizRounded } from "@mui/icons-material";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useQuery } from "@tanstack/react-query";
import { axiosInstance } from "@/api/axios";
import Mascot from "@/components/Mascot";
import ErrorState from "@/components/ErrorState";
import { useToast } from "@/providers/ToastContext";
import { useHospitalAuth } from "@/providers/HospitalAuthContext";
import PharmacyPage, { PaginationBar, ROWS_PER_PAGE } from "./components/PharmacyPage";
import { ListSkeleton } from "@/components/TableRowsSkeleton";
import { useServerSort, useTableSort } from "@/components/table/useTableSort";
import SortableHeadCell from "@/components/table/SortableHeadCell";
import CreatePODialog from "@/components/pharmacy/CreatePODialog";
import AutoGeneratePODialog from "@/components/pharmacy/AutoGeneratePODialog";
import ReceivePODialog from "@/components/pharmacy/ReceivePODialog";
import EditBatchDialog from "@/components/pharmacy/EditBatchDialog";
import AdjustStockDialog from "@/components/pharmacy/AdjustStockDialog";
import BatchRecipientsDialog from "@/components/pharmacy/BatchRecipientsDialog";
import SupplierReturnDialog from "@/components/pharmacy/SupplierReturnDialog";
import SupplierReturnsTab from "@/components/pharmacy/SupplierReturnsTab";
import PurchaseOrderDetailDialog from "@/components/pharmacy/PurchaseOrderDetailDialog";
import StockTransfersTab from "@/components/pharmacy/transfers/StockTransfersTab";
import NewTransferDialog from "@/components/pharmacy/transfers/NewTransferDialog";
import BranchLevelsDialog from "@/components/pharmacy/transfers/BranchLevelsDialog";
import { useTransferBranches } from "@/components/pharmacy/transfers/transfers.types";

// Match the existing plain (non-uppercase) table-head look, overriding
// SortableHeadCell's default uppercase/secondary styling.
const HEAD_SX = {
  fontWeight: 700,
  textTransform: "none",
  letterSpacing: "normal",
  fontSize: "inherit",
  color: "inherit",
} as const;

const isExpired = (expiryDate: string | Date) => new Date(expiryDate) < new Date();

/**
 * Colour for a single batch's quantity - a property of that batch, not of the
 * medicine. Marks the exceptions and leaves a healthy batch neutral: an expired
 * batch is stock nobody may dispense, and a zero batch is spent rather than
 * alarming, so neither should wear the "in stock" green.
 */
function batchQtyColor(inv: { expiryDate: string | Date; availableQuantity: number }): string {
  if (isExpired(inv.expiryDate)) return "error.main";
  if (Number(inv.availableQuantity) <= 0) return "text.disabled";
  return "success.main";
}

/**
 * How each purchase-order status reads.
 *
 * A map, not a chain of ternaries, because the chain only tested `pending` and
 * `partial` and painted EVERYTHING ELSE green - so a CANCELLED order rendered
 * as a success pill, reading "done" when it means "abandoned". There are five
 * statuses (pending, partial, received, completed, cancelled) and the two the
 * chain forgot are the two that matter most on a list somebody scans for what
 * still needs receiving.
 */
const PO_STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: "Pending", tone: SEMANTIC.warning },
  partial: { label: "Part received", tone: SEMANTIC.info },
  received: { label: "Received", tone: SEMANTIC.success },
  completed: { label: "Completed", tone: SEMANTIC.success },
  cancelled: { label: "Cancelled", tone: NEUTRAL.muted },
};

/** One radius for every surface on this page, from the theme's own step. */
const CARD_RADIUS = 3;

/**
 * How tall a table may grow before it scrolls inside its own container.
 *
 * Was `calc(100vh - 300px)` written out three times. The 300 was nobody's
 * measurement - at browser zoom, or on a 768px-tall laptop, it left the table a
 * couple of rows tall. Named once so the three tabs cannot drift apart, and
 * floored so it degrades to "short but usable" instead of "two rows".
 */
const TABLE_MAX_H = "max(320px, calc(100vh - 320px))";

/** The parts of a low-stock alert row the per-branch helpers read. */
interface AlertRow {
  medicineId: string;
  medicineName: string;
  branchId?: string | null;
  minStockLevel?: number;
  currentStock?: number;
  pendingStock?: number;
  inTransit?: number;
}

export default function InventoryManagement() {
  const theme = useTheme();
  const toast = useToast();
  const { activeBranchId, availableBranches } = useHospitalAuth();
  const [tabValue, setTabValue] = useState(0);
  // Stock between branches: only a hospital with more than one has any.
  const transferBranches = useTransferBranches();
  const canTransfer = (transferBranches.data?.branches.length ?? 0) > 1;
  // A medicine's reorder level at each branch the user runs.
  const [levelsFor, setLevelsFor] = useState<{ medicineId: string; medicineName: string } | null>(null);
  // Asking another branch for what is low here, straight from the alert list.
  const [askFromLow, setAskFromLow] = useState(false);
  // Writing off or recounting a batch - the only path that changes a quantity
  // without a sale or a delivery behind it.
  const [adjustItem, setAdjustItem] = useState<any>(null);
  // Re-dating or renaming a batch is the in-charge's or the admin's (Dec 31 audit M17).
  const { data: rights } = useQuery<{ canChangePrices: boolean }>({
    queryKey: ["medicine-price-rights"],
    queryFn: async () => (await axiosInstance.get("/pharmacy/medicines/price-rights")).data.data,
    staleTime: 5 * 60 * 1000,
  });
  const canCorrectBatch = !!rights?.canChangePrices;
  // Recall trace: which patients hold units from a batch.
  const [traceItem, setTraceItem] = useState<any>(null);
  // Sending a batch back to the supplier for credit, rather than writing it off.
  const [returnItem, setReturnItem] = useState<any>(null);
  // Depleted batches are hidden by default - nothing can be done with one but
  // read its history, and they accumulate for ever.
  const [hideDepleted, setHideDepleted] = useState(true);

  const [inventory, setInventory] = useState<any[]>([]);
  const [stockTotal, setStockTotal] = useState(0);
  const [purchaseOrders, setPurchaseOrders] = useState<any[]>([]);
  const [poTotal, setPoTotal] = useState(0);
  const [medicines, setMedicines] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [lowStockAlerts, setLowStockAlerts] = useState<any[]>([]);

  const [stockPage, setStockPage] = useState(1);
  const [poPage, setPoPage] = useState(1);
  const [alertPage, setAlertPage] = useState(1);

  // Current Stock search - a batch just received sorts wherever its expiry
  // date lands (default sort is expiry ascending), so a fresh top-up can end
  // up several pages in. Searching by medicine/batch finds it regardless of
  // page or sort, instead of the receiving pharmacist having to page through.
  const [stockSearch, setStockSearch] = useState("");
  const debouncedStockSearch = useDebouncedValue(stockSearch.trim(), 350);

  // Server-side sort for the two genuinely server-paginated tabs.
  const stockSort = useServerSort();
  const poSort = useServerSort();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const didMount = useRef(false);

  // Dialog triggers - each dialog owns its own form state internally.
  const [openPoDialog, setOpenPoDialog] = useState(false);
  const [openAutoDialog, setOpenAutoDialog] = useState(false);
  const [receivePo, setReceivePo] = useState<any>(null);
  const [editInvItem, setEditInvItem] = useState<any>(null);
  const [detailPoId, setDetailPoId] = useState<string | null>(null);

  // Reference data (full, not paginated) - used for name lookups and the
  // Create PO / Receive dialogs' dropdowns. Also includes low-stock alerts,
  // which are computed by a full scan and paginated client-side.
  const fetchReference = async () => {
    const [medRes, supRes, alertsRes] = await Promise.all([
      axiosInstance.get("/pharmacy/medicines"),
      axiosInstance.get("/pharmacy/suppliers"),
      axiosInstance.get("/pharmacy/low-stock-alerts"),
    ]);
    setMedicines(medRes.data.data || []);
    setSuppliers(supRes.data.data || []);
    setLowStockAlerts(alertsRes.data.data || []);
  };

  const fetchInventory = async (p = stockPage) => {
    const res = await axiosInstance.get("/pharmacy/inventory", {
      params: {
        page: p,
        limit: ROWS_PER_PAGE,
        search: debouncedStockSearch || undefined,
        sortBy: stockSort.orderBy || undefined,
        sortOrder: stockSort.order,
        hideDepleted: hideDepleted || undefined,
      },
    });
    setInventory(res.data.data || []);
    setStockTotal(res.data.pagination?.total ?? (res.data.data || []).length);
  };

  const fetchPurchaseOrders = async (p = poPage) => {
    const res = await axiosInstance.get("/pharmacy/purchase-orders", {
      params: {
        page: p,
        limit: ROWS_PER_PAGE,
        sortBy: poSort.orderBy || undefined,
        sortOrder: poSort.order,
      },
    });
    setPurchaseOrders(res.data.data || []);
    setPoTotal(res.data.pagination?.total ?? (res.data.data || []).length);
  };

  // Initial load (also re-run on branch switch). Suppress the page-change
  // effects while we reset pagination to 1, so the reset doesn't trigger a
  // duplicate fetch.
  const loadInitial = async () => {
    try {
      didMount.current = false;
      setLoading(true);
      setLoadError(null);
      setStockPage(1);
      setPoPage(1);
      setAlertPage(1);
      await Promise.all([fetchReference(), fetchInventory(1), fetchPurchaseOrders(1)]);
    } catch (err: unknown) {
      setLoadError(getApiErrorMessage(err, "Failed to load inventory data"));
    } finally {
      setLoading(false);
      didMount.current = true;
    }
  };

  // Reload when the active branch changes - this page fetches imperatively, so
  // BranchSwitcher's react-query invalidation doesn't cover it. The axios
  // interceptor already carries the new X-Branch-Id by the time this runs.
  useEffect(() => {
    loadInitial();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBranchId]);

  // Page changes fetch only the affected list (skipped on the initial mount).
  useEffect(() => {
    if (didMount.current) fetchInventory(stockPage).catch(err => toast.error(getApiErrorMessage(err, "Failed to load that page of inventory")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stockPage]);

  useEffect(() => {
    if (didMount.current) fetchPurchaseOrders(poPage).catch(err => toast.error(getApiErrorMessage(err, "Failed to load that page of purchase orders")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poPage]);

  // Sort changes reset to page 1 and refetch the affected list. We fetch page 1
  // directly here (rather than relying on the page-change effect) because setPage
  // is a no-op when already on page 1.
  useEffect(() => {
    if (!didMount.current) return;
    setStockPage(1);
    fetchInventory(1).catch(err => toast.error(getApiErrorMessage(err, "Failed to sort inventory")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stockSort.orderBy, stockSort.order]);

  // Same reset-to-page-1-and-refetch shape, for the (debounced) search box.
  useEffect(() => {
    if (!didMount.current) return;
    setStockPage(1);
    fetchInventory(1).catch(err => toast.error(getApiErrorMessage(err, "Failed to search inventory")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedStockSearch, hideDepleted]);

  useEffect(() => {
    if (!didMount.current) return;
    setPoPage(1);
    fetchPurchaseOrders(1).catch(err => toast.error(getApiErrorMessage(err, "Failed to sort purchase orders")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poSort.orderBy, poSort.order]);

  const getMedicineName = (id: string) => medicines.find(m => m.medicineId === id)?.medicineName || 'Unknown';
  const getSupplierName = (id: string) => suppliers.find(s => s.supplierId === id)?.supplierName || 'Unknown';

  // Which medicines are ACTUALLY low, per the same definition Low Stock Alerts
  // uses (total available across every batch vs. that medicine's own
  // minStockLevel) - not a single batch's own remaining quantity against the
  // fixed reorderLevel every batch is created with. A batch with 2 units left
  // isn't "low stock" if the medicine has 200 more sitting in a newer batch;
  // coloring by the per-batch number was flagging dozens of nearly-depleted
  // (but individually fine) batches as warnings while Low Stock Alerts -
  // correctly looking at the real total - showed nothing, which read as the
  // alert being broken.
  //
  // Low stock is per branch: an alert row names its branch, and a batch is
  // low only if ITS branch is short of the medicine. A row with no branch
  // (a hospital without branches) matches the medicine anywhere.
  const lowStockKeys = new Set(lowStockAlerts.map((a: AlertRow) => `${a.medicineId}|${a.branchId ?? ""}`));
  const isLow = (inv: { medicineId: string; branchId?: string | null }) => lowStockKeys.has(`${inv.medicineId}|${inv.branchId ?? ""}`) || lowStockKeys.has(`${inv.medicineId}|`);
  // Looking at several branches at once, each alert row is one branch's shelf.
  const alertsSpanBranches = new Set(lowStockAlerts.map((a: AlertRow) => a.branchId ?? "")).size > 1;
  // What to ask for: the same gap auto-ordering would fill, less what is coming.
  const askPrefill = lowStockAlerts.map((a: AlertRow) => ({
    medicineId: a.medicineId,
    medicineName: a.medicineName,
    quantity: String(Math.max((a.minStockLevel || 0) * 2 - (a.currentStock || 0) - (a.pendingStock || 0) - (a.inTransit || 0), 1)),
  }));

  const stockPageCount = Math.ceil(stockTotal / ROWS_PER_PAGE);
  const poPageCount = Math.ceil(poTotal / ROWS_PER_PAGE);

  // Low Stock Alerts are computed by a full scan and paginated client-side, so
  // we sort the full list in memory (client-side) before slicing the page.
  const { sorted: sortedAlerts, orderBy: alertOrderBy, order: alertOrder, onSort: onAlertSort } =
    useTableSort<any>(lowStockAlerts, {
      medicine: (a) => a.medicineName,
      minStock: (a) => a.minStockLevel,
      currentStock: (a) => a.currentStock,
      pendingStock: (a) => a.pendingStock || 0,
    });
  const alertPageCount = Math.ceil(sortedAlerts.length / ROWS_PER_PAGE);
  const paginatedAlerts = sortedAlerts.slice((alertPage - 1) * ROWS_PER_PAGE, alertPage * ROWS_PER_PAGE);

  // Client-side alert sort just reorders in memory; reset to the first page.
  useEffect(() => { setAlertPage(1); }, [alertOrderBy, alertOrder]);

  // Refresh helpers the dialogs call after a successful write.
  const afterPoCreated = async () => {
    // Newest PO lands on page 1 (ordered by date desc); jump there and refresh.
    setPoPage(1);
    await Promise.all([fetchPurchaseOrders(1), fetchReference()]);
  };
  const afterReceived = async () => {
    // Receiving changes stock, PO status, and alerts - refresh all three.
    await Promise.all([fetchInventory(stockPage), fetchPurchaseOrders(poPage), fetchReference()]);
  };

  return (
    <PharmacyPage
      title="Inventory & POs"
      subtitle="Manage stock levels, raise purchase orders, and receive goods."
      action={
        <Button
          variant="contained"
          startIcon={<AddRounded />}
          onClick={() => setOpenPoDialog(true)}
          sx={{ textTransform: "none", fontWeight: 600 }}
        >
          Create PO
        </Button>
      }
    >
      <Paper sx={{ borderRadius: CARD_RADIUS, overflow: 'hidden', border: '1px solid', borderColor: 'divider' }}>
        <Tabs value={tabValue} onChange={(e, v) => setTabValue(v)} sx={{ borderBottom: 1, borderColor: 'divider' }}>
          <Tab label="Current Stock" sx={{ fontWeight: 600 }} />
          <Tab label="Purchase Orders" sx={{ fontWeight: 600 }} />
          <Tab label="Supplier Returns" sx={{ fontWeight: 600 }} />
          <Tab value={3} label={
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              Low Stock Alerts
              {lowStockAlerts.length > 0 && (
                <Chip
                  size="small" label={lowStockAlerts.length}
                  sx={{
                    height: 20, minWidth: 20, fontWeight: 700, fontSize: "0.6875rem",
                    bgcolor: alpha(SEMANTIC.danger, 0.12), color: SEMANTIC.danger,
                    "& .MuiChip-label": { px: 0.75 },
                  }}
                />
              )}
            </Box>
          } sx={{ fontWeight: 600 }} />
          {canTransfer && <Tab value={4} label="Transfers" sx={{ fontWeight: 600 }} />}
        </Tabs>

        {/* Shared action bar - always rendered so height never shifts between tabs */}
        <Box sx={{
          px: 2, py: 1.5,
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          borderBottom: '1px solid', borderColor: 'divider',
          minHeight: 56
        }}>
          {tabValue === 0 ? (
            <TextField
              size="small"
              placeholder="Search by medicine or batch no..."
              value={stockSearch}
              onChange={(e) => setStockSearch(e.target.value)}
              sx={{ minWidth: 320 }}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchRounded fontSize="small" sx={{ color: 'text.secondary' }} />
                  </InputAdornment>
                ),
              }}
            />
          ) : <Box />}
          {/* Says what it is hiding rather than silently shortening the list. */}
          {tabValue === 0 && (
            <FormControlLabel
              control={<Switch size="small" checked={hideDepleted} onChange={(e) => { setHideDepleted(e.target.checked); setStockPage(1); }} />}
              label={<Typography variant="caption" sx={{ color: "text.secondary", fontWeight: 600 }}>Hide empty batches</Typography>}
              sx={{ ml: 1, mr: 0 }}
            />
          )}
          {tabValue === 3 && (
            <Box sx={{ display: 'flex', gap: 1 }}>
              {canTransfer && activeBranchId && !alertsSpanBranches && (
                <Button
                  variant="outlined"
                  startIcon={<SwapHorizRounded />}
                  disabled={lowStockAlerts.length === 0}
                  onClick={() => setAskFromLow(true)}
                  sx={{ fontWeight: 600, borderRadius: 2 }}
                >
                  Ask a branch
                </Button>
              )}
              {/* A purchase order is raised for one branch's shelf, so with
                  several branches in view there is no one shelf to order for. */}
              <Tooltip title={alertsSpanBranches ? "Switch to a branch to order for it" : ""}>
                <span>
                  <Button
                    variant="contained"
                    color="warning"
                    startIcon={<ShoppingCartRounded />}
                    disabled={lowStockAlerts.length === 0 || alertsSpanBranches}
                    onClick={() => setOpenAutoDialog(true)}
                    sx={{ fontWeight: 600, borderRadius: 2 }}
                  >
                    Auto-Generate POs
                  </Button>
                </span>
              </Tooltip>
            </Box>
          )}
        </Box>

        {loading ? (
          <Box sx={{ p: 2, minHeight: 400 }}>
            <ListSkeleton rows={6} />
          </Box>
        ) : loadError ? (
          <ErrorState message={loadError} onRetry={loadInitial} />
        ) : (
          <Box sx={{ minHeight: 400 }}>
            {/* Tab 0: Current Stock */}
            <Box role="tabpanel" hidden={tabValue !== 0}>
              <TableContainer sx={{ maxHeight: TABLE_MAX_H }}>
              <Table stickyHeader>
                <TableHead>
                  <TableRow sx={{ bgcolor: alpha(theme.palette.primary.main, 0.04) }}>
                    <TableCell sx={{ fontWeight: 700 }}>Medicine</TableCell>
                    <SortableHeadCell label="Batch No." sortKey="batch" orderBy={stockSort.orderBy} order={stockSort.order} onSort={stockSort.onSort} sx={HEAD_SX} />
                    <SortableHeadCell label="Expiry Date" sortKey="expiry" orderBy={stockSort.orderBy} order={stockSort.order} onSort={stockSort.onSort} sx={HEAD_SX} />
                    <SortableHeadCell label="Batch Qty" sortKey="quantity" orderBy={stockSort.orderBy} order={stockSort.order} onSort={stockSort.onSort} sx={HEAD_SX} />
                    <Tooltip title="This medicine's total usable stock across every non-expired batch - the number that goes up when you receive a PO into a new batch">
                      <TableCell sx={{ fontWeight: 700 }}>Total (all batches)</TableCell>
                    </Tooltip>
                    <TableCell sx={{ fontWeight: 700 }}>Supplier</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 700 }}>Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {inventory.length === 0 ? (
                    <TableRow><TableCell colSpan={7} sx={{ py: 3, border: 0 }}><Mascot pose="nothing-here-yet" subtitle="No stock available." size={110} /></TableCell></TableRow>
                  ) : inventory.map(inv => (
                    <TableRow key={inv.inventoryId} hover>
                      <TableCell sx={{ fontWeight: 600, color: BRAND.action }}>
                        {getMedicineName(inv.medicineId)}
                        {isLow(inv) && (
                          <Tooltip title="This medicine's total stock across all batches at this branch is at or below its reorder level">
                            <Box component="span" sx={{
                              ml: 1, px: 0.75, py: 0.1, borderRadius: 1.5, fontSize: '0.7rem', fontWeight: 700,
                              bgcolor: alpha(theme.palette.warning.main, 0.15), color: 'warning.dark',
                            }}>
                              Low stock
                            </Box>
                          </Tooltip>
                        )}
                      </TableCell>
                      <TableCell>{inv.batchNumber}</TableCell>
                      <TableCell sx={{ color: isExpired(inv.expiryDate) ? 'error.main' : 'inherit', whiteSpace: 'nowrap' }}>
                        {formatDate(inv.expiryDate)}
                        {/* A red date alone was easy to miss on a batch that
                            still holds units, which is exactly the batch nobody
                            should dispense from. */}
                        {isExpired(inv.expiryDate) && (
                          <Box component="span" sx={{
                            ml: 1, px: 0.75, py: 0.1, borderRadius: 1.5, fontSize: '0.7rem', fontWeight: 700,
                            bgcolor: alpha(theme.palette.error.main, 0.15), color: 'error.dark',
                          }}>
                            Expired
                          </Box>
                        )}
                      </TableCell>
                      {/* Batch-level quantity, so it is coloured by the BATCH.
                          It used to follow the medicine-level low-stock flag,
                          which painted a depleted 0-unit batch success-green
                          whenever the medicine was healthy overall. */}
                      <TableCell sx={{ fontWeight: 700, color: batchQtyColor(inv) }}>
                        {inv.availableQuantity}
                      </TableCell>
                      <TableCell sx={{ fontWeight: 700, color: isLow(inv) ? 'warning.main' : 'text.primary' }}>
                        {inv.medicineTotalStock ?? inv.availableQuantity}
                      </TableCell>
                      <TableCell>{getSupplierName(inv.supplierId)}</TableCell>
                      <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                        {canCorrectBatch && (
                        <Tooltip title="Correct batch no. / expiry date">
                          <IconButton size="small" onClick={() => setEditInvItem(inv)}>
                            <EditRounded fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        )}
                        <Tooltip title="Write off, recount, or see this batch history">
                          <IconButton size="small" onClick={() => setAdjustItem(inv)}>
                            <TuneRounded fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title="Who has this batch - recall trace">
                          <IconButton size="small" onClick={() => setTraceItem(inv)}>
                            <PersonSearchRounded fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        {inv.availableQuantity > 0 && (
                          <Tooltip title="Return to supplier for credit">
                            <IconButton size="small" onClick={() => setReturnItem(inv)}>
                              <AssignmentReturnRounded fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              </TableContainer>
              <PaginationBar page={stockPage} pageCount={stockPageCount} total={stockTotal} onChange={setStockPage} />
            </Box>

            {/* Tab 1: Purchase Orders */}
            <Box role="tabpanel" hidden={tabValue !== 1}>
              <TableContainer sx={{ maxHeight: TABLE_MAX_H }}>
              <Table stickyHeader>
                <TableHead>
                  <TableRow sx={{ bgcolor: alpha(theme.palette.primary.main, 0.04) }}>
                    <TableCell sx={{ fontWeight: 700 }}>PO Number</TableCell>
                    <TableCell sx={{ fontWeight: 700 }}>Supplier</TableCell>
                    <SortableHeadCell label="Date" sortKey="date" orderBy={poSort.orderBy} order={poSort.order} onSort={poSort.onSort} sx={HEAD_SX} />
                    <TableCell sx={{ fontWeight: 700 }}>Qty (received / ordered)</TableCell>
                    <SortableHeadCell label="Status" sortKey="status" orderBy={poSort.orderBy} order={poSort.order} onSort={poSort.onSort} sx={HEAD_SX} />
                    <TableCell align="right" sx={{ fontWeight: 700 }}>Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {purchaseOrders.length === 0 ? (
                    <TableRow><TableCell colSpan={6} sx={{ py: 3, border: 0 }}><Mascot pose="nothing-here-yet" subtitle="No purchase orders." size={110} /></TableCell></TableRow>
                  ) : purchaseOrders.map(po => {
                    // Not shown anywhere else on this list - without it, "did receiving
                    // actually add anything?" had no persistent answer once the
                    // post-receive toast faded, only the (unlabeled) status pill.
                    const totalOrdered = (po.items || []).reduce((s: number, i: any) => s + i.orderedQuantity, 0);
                    const totalReceived = (po.items || []).reduce((s: number, i: any) => s + i.receivedQuantity, 0);
                    return (
                    <TableRow key={po.purchaseOrderId} hover>
                      <TableCell sx={{ fontFamily: 'monospace' }}>{po.purchaseOrderId.split('-')[0].toUpperCase()}</TableCell>
                      <TableCell sx={{ fontWeight: 500 }}>{getSupplierName(po.supplierId)}</TableCell>
                      <TableCell>{formatDate(po.orderDate)}</TableCell>
                      <TableCell sx={{ fontWeight: 600, color: totalReceived === 0 ? 'text.secondary' : totalReceived >= totalOrdered ? 'success.main' : 'warning.main' }}>
                        {totalReceived} / {totalOrdered}
                      </TableCell>
                      <TableCell>
                        {(() => {
                          // An unknown status reads as unknown rather than
                          // inheriting the last branch of a ternary.
                          const s = PO_STATUS[String(po.status).toLowerCase()]
                            ?? { label: String(po.status), tone: NEUTRAL.muted };
                          return (
                            <Chip
                              size="small" label={s.label}
                              sx={{ fontWeight: 700, bgcolor: alpha(s.tone, 0.12), color: s.tone }}
                            />
                          );
                        })()}
                      </TableCell>
                      <TableCell align="right">
                        <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
                          <Button size="small" variant="text" onClick={() => setDetailPoId(po.purchaseOrderId)}>
                            Details
                          </Button>
                          {(po.status === 'pending' || po.status === 'partial') && (
                            <Button
                              size="small"
                              variant="outlined"
                              startIcon={<CheckCircleRounded />}
                              onClick={() => setReceivePo(po)}
                            >
                              Receive
                            </Button>
                          )}
                        </Box>
                      </TableCell>
                    </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              </TableContainer>
              <PaginationBar page={poPage} pageCount={poPageCount} total={poTotal} onChange={setPoPage} />
            </Box>

            {/* Tab 2: Supplier Returns - mounted only when open, so the
                register is not fetched on every visit to Current Stock. */}
            {tabValue === 2 && (
              <Box role="tabpanel">
                <SupplierReturnsTab />
              </Box>
            )}

            {/* Tab 3: Low Stock Alerts */}
            <Box role="tabpanel" hidden={tabValue !== 3}>
              <TableContainer sx={{ maxHeight: TABLE_MAX_H }}>
              <Table stickyHeader>
                <TableHead>
                  <TableRow sx={{ bgcolor: alpha(theme.palette.primary.main, 0.04) }}>
                    <SortableHeadCell label="Medicine" sortKey="medicine" orderBy={alertOrderBy} order={alertOrder} onSort={onAlertSort} sx={HEAD_SX} />
                    {alertsSpanBranches && <TableCell sx={{ fontWeight: 700 }}>Branch</TableCell>}
                    <SortableHeadCell label="Min Stock Level" sortKey="minStock" orderBy={alertOrderBy} order={alertOrder} onSort={onAlertSort} sx={HEAD_SX} />
                    <SortableHeadCell label="Current Stock" sortKey="currentStock" orderBy={alertOrderBy} order={alertOrder} onSort={onAlertSort} sx={HEAD_SX} />
                    <SortableHeadCell label="Pending (On the way)" sortKey="pendingStock" orderBy={alertOrderBy} order={alertOrder} onSort={onAlertSort} sx={HEAD_SX} />
                    <TableCell sx={{ fontWeight: 700 }}>Default Supplier</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {lowStockAlerts.length === 0 ? (
                    <TableRow><TableCell colSpan={alertsSpanBranches ? 6 : 5} sx={{ py: 3, border: 0 }}><Mascot pose="all-caught-up" subtitle="No low stock alerts - stock is healthy." size={110} /></TableCell></TableRow>
                  ) : paginatedAlerts.map(alert => (
                    <TableRow key={`${alert.medicineId}|${alert.branchId ?? ""}`} hover>
                      <TableCell sx={{ fontWeight: 600, color: BRAND.action }}>{alert.medicineName}</TableCell>
                      {alertsSpanBranches && <TableCell sx={{ whiteSpace: 'nowrap' }}>{alert.branchName ?? "-"}</TableCell>}
                      <TableCell sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                        {alert.minStockLevel}
                        {alert.ownLevel && (
                          <Typography component="span" variant="caption" sx={{ ml: 0.75, color: 'text.secondary' }}>this branch's</Typography>
                        )}
                        {availableBranches.length > 1 && (
                          <Tooltip title="Reorder level by branch">
                            <IconButton size="small" sx={{ ml: 0.5 }} aria-label={`Reorder level by branch for ${alert.medicineName}`} onClick={() => setLevelsFor({ medicineId: alert.medicineId, medicineName: alert.medicineName })}>
                              <TuneRounded sx={{ fontSize: 16 }} />
                            </IconButton>
                          </Tooltip>
                        )}
                      </TableCell>
                      <TableCell sx={{ fontWeight: 700, color: 'error.main' }}>{alert.currentStock}</TableCell>
                      <TableCell sx={{ fontWeight: 600, color: 'warning.main' }}>
                        {alert.pendingStock || 0}
                        {alert.inTransit > 0 && (
                          <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary' }}>+{alert.inTransit} from another branch</Typography>
                        )}
                      </TableCell>
                      <TableCell>
                        {alert.defaultSupplierId ? (
                          <Typography sx={{ color: 'text.secondary', fontSize: '0.875rem' }}>{getSupplierName(alert.defaultSupplierId)}</Typography>
                        ) : (
                          <Select
                            size="small"
                            displayEmpty
                            value=""
                            onChange={async (e) => {
                              if (e.target.value) {
                                try {
                                  await axiosInstance.put(`/pharmacy/medicines/${alert.medicineId}`, {
                                    defaultSupplierId: e.target.value
                                  });
                                  await fetchReference();
                                } catch(err) {
                                  toast.error(getApiErrorMessage(err, "Failed to assign default supplier"));
                                }
                              }
                            }}
                            sx={{ minWidth: 150, fontSize: '0.875rem' }}
                          >
                            <MenuItem value="" disabled>Assign Supplier</MenuItem>
                            {suppliers.map(sup => (
                              <MenuItem key={sup.supplierId} value={sup.supplierId}>{sup.supplierName}</MenuItem>
                            ))}
                          </Select>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              </TableContainer>
              <PaginationBar page={alertPage} pageCount={alertPageCount} total={lowStockAlerts.length} onChange={setAlertPage} />
            </Box>

            {/* Tab 4: Transfers between branches - mounted only when open. */}
            {tabValue === 4 && canTransfer && transferBranches.data && (
              <Box role="tabpanel">
                <StockTransfersTab
                  branches={transferBranches.data.branches}
                  shortReasons={transferBranches.data.shortReasons}
                  here={activeBranchId}
                  medicines={medicines}
                  onStockChanged={() => { fetchInventory(stockPage); fetchReference(); }}
                />
              </Box>
            )}
          </Box>
        )}
      </Paper>

      <CreatePODialog
        open={openPoDialog}
        onClose={() => setOpenPoDialog(false)}
        suppliers={suppliers}
        medicines={medicines}
        onCreated={afterPoCreated}
      />

      <AutoGeneratePODialog
        open={openAutoDialog}
        onClose={() => setOpenAutoDialog(false)}
        lowStockAlerts={lowStockAlerts}
        medicines={medicines}
        suppliers={suppliers}
        onGenerated={afterPoCreated}
      />

      {levelsFor && (
        <BranchLevelsDialog
          medicineId={levelsFor.medicineId}
          medicineName={levelsFor.medicineName}
          onClose={() => setLevelsFor(null)}
          onSaved={() => { setLevelsFor(null); fetchReference(); }}
        />
      )}

      {askFromLow && canTransfer && transferBranches.data && (
        <NewTransferDialog
          open
          onClose={() => setAskFromLow(false)}
          branches={transferBranches.data.branches}
          here={activeBranchId}
          medicines={medicines}
          prefill={askPrefill}
          onCreated={() => { setAskFromLow(false); setTabValue(4); }}
        />
      )}

      <PurchaseOrderDetailDialog
        purchaseOrderId={detailPoId}
        onClose={() => setDetailPoId(null)}
      />

      <ReceivePODialog
        po={receivePo}
        onClose={() => setReceivePo(null)}
        suppliers={suppliers}
        getMedicineName={getMedicineName}
        onReceived={afterReceived}
      />

      <EditBatchDialog
        item={editInvItem}
        onClose={() => setEditInvItem(null)}
        getMedicineName={getMedicineName}
        onSaved={() => fetchInventory(stockPage)}
      />

      {traceItem && (
        <BatchRecipientsDialog open inventoryId={traceItem.inventoryId} onClose={() => setTraceItem(null)} />
      )}

      {returnItem && (
        <SupplierReturnDialog
          open
          batch={{ ...returnItem, medicineName: getMedicineName(returnItem.medicineId) }}
          onClose={() => setReturnItem(null)}
          onDone={() => { setReturnItem(null); fetchInventory(stockPage); }}
        />
      )}

      {adjustItem && (
        <AdjustStockDialog
          open
          batch={{ ...adjustItem, medicineName: getMedicineName(adjustItem.medicineId) }}
          onClose={() => setAdjustItem(null)}
          onDone={() => { setAdjustItem(null); fetchInventory(stockPage); }}
        />
      )}
    </PharmacyPage>
  );
}
