import BatchSelect from "@/components/pharmacy/BatchSelect";
import { useState, useEffect, useMemo } from "react";
import { formatDate, formatINR } from "@/utils/format";
import { prescriptionToCart } from "./prescriptionToCart";
import type {
  MedicineCatalogRow, MedicineInventoryRow, DispensableMedicine, PendingPrescription,
  CartLine, PharmacyOrder, PharmacyOrderLine,
} from "@/types";
import { SEMANTIC } from "@/styles/accents";
import { getApiErrorMessage } from "@/utils/apiError";
import ErrorState from "@/components/ErrorState";
import { useLocation } from "react-router-dom";
import { 
  Box, Typography, Paper, Table, TableBody, TableCell, TableHead, TableRow,
  Button, TextField, IconButton, useTheme, Autocomplete, alpha, createFilterOptions,
  List, ListItem, ListItemButton, Chip, Pagination, Select, MenuItem, Tooltip, Alert
} from "@mui/material";
import { PointOfSaleRounded, AddCircleRounded, RemoveCircleRounded, DeleteRounded, PaymentRounded, LocalPharmacyRounded, DownloadRounded, CancelRounded, CheckCircleOutlineRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import Mascot from "@/components/Mascot";
import DashboardSkeleton from "@/components/skeletons/DashboardSkeleton";
import PointOfCarePOS from "@/components/billing/PointOfCarePOS";
import OfflineCollectDialog from "@/components/billing/OfflineCollectDialog";
import { getOfflineState } from "@/offline/offlineState";
import ReasonDialog from "@/components/ReasonDialog";
import { useSocket } from "@/hooks/useSocket";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import PharmacyPage, { ROWS_PER_PAGE } from "./components/PharmacyPage";
import { useToast } from "@/providers/ToastContext";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useConfirm } from "@/providers/ConfirmContext";
import { useHospitalAuth } from "@/providers/HospitalAuthContext";
import { QUEUE_POLL_MS, QUEUE_LIVE_FALLBACK_MS, LIVE_DASHBOARD_FALLBACK_MS } from "@/constants/intervals";
import { refetchUnlessFresh, queueEventConcerns } from "@/utils/liveRefresh";

/** Medicine search: name, generic or code, at most 50 shown (the catalogue is ~1,400). */
const medicineFilter = createFilterOptions<DispensableMedicine>({
  limit: 50,
  stringify: (o) => `${o.medicineName ?? ""} ${o.genericName ?? ""} ${o.medicineCode ?? ""}`,
});

/** Both top panels fit the window (header above them is ~210px), so the total
 *  and Complete Sale sit on screen at 1366x768 instead of below the fold. */
const POS_PANEL_HEIGHT = { xs: "650px", md: "clamp(460px, calc(100vh - 220px), 650px)" };

export default function DispensaryPOS() {
  const theme = useTheme();
  const location = useLocation();
  const toast = useToast();
  const confirm = useConfirm();
  // A pharmacy sale is stamped to one branch. Org admins viewing "All branches"
  // (consolidated) have no active branch, so the backend rejects the sale - guide
  // them to pick a concrete branch here instead of failing at checkout.
  const { activeBranchId, availableBranches, setActiveBranch } = useHospitalAuth();
  // Real-time updates: the pharmacy's own work - a prescription written or
  // changed, a sale or stock movement at another counter, a sale paid for and
  // dispensed at reception. Lab work, outpatient flow and lab payments change
  // nothing here. A reconnect re-asks, since changes may have been missed while
  // it was down; the first connect does not, the screen has only just asked.
  const queryClient = useQueryClient();
  const { connected: live } = useSocket({
    QUEUE_UPDATED: (payload?: unknown) => {
      if (!queueEventConcerns(payload, "pharmacy")) return;
      queryClient.invalidateQueries({ queryKey: ["dispensary-pos-work"] });
      queryClient.invalidateQueries({ queryKey: ["dispensary-pos-stock"] });
    },
    connect: () => {
      refetchUnlessFresh(queryClient, ["dispensary-pos-work"]);
      refetchUnlessFresh(queryClient, ["dispensary-pos-stock"]);
    },
  });

  // What the counter sells from - the whole catalogue (the medicine picker
  // searches all of it) and the stock on hand. It moves with sales and stock
  // receipts, which are announced, so while live it is re-read only as a
  // safety net; every 30s as before while not.
  const { data: stock, isLoading: stockLoading, error: stockError, refetch: refetchStock } = useQuery({
    queryKey: ["dispensary-pos-stock"],
    queryFn: async () => {
      const [medRes, invRes] = await Promise.all([
        axiosInstance.get(`/pharmacy/medicines`),
        // Batches with stock only: the counter sums them per medicine, so an
        // empty batch adds nothing - and every batch ever received is a list that
        // only grows.
        axiosInstance.get(`/pharmacy/inventory`, { params: { hideDepleted: true } }),
      ]);
      return { medicines: medRes.data.data || [], inventory: invRes.data.data || [] };
    },
    refetchInterval: live ? LIVE_DASHBOARD_FALLBACK_MS : QUEUE_POLL_MS,
  });

  // The counter's work: prescriptions waiting, and today's sales.
  const { data: work, isLoading: workLoading, error: workError, refetch: refetchWork } = useQuery({
    queryKey: ["dispensary-pos-work"],
    queryFn: async () => {
      /**
       * Today only, asked for as today.
       *
       * This used to fetch every pharmacy order ever taken - 2,233 of them with
       * all 4,181 line items nested, 2.2 MB - and filter to the day in the
       * browser, keeping two. On a thirty-second poll, plus every queue event,
       * plus every socket reconnect, and with a cache-busting `t` so none of it
       * could ever be reused. That is what made this screen crawl.
       *
       * The other three are small (23 KB, 6 KB, and the pending list) and are
       * genuinely all needed: the medicine picker searches the whole catalogue.
       */
      const since = new Date();
      since.setHours(0, 0, 0, 0);
      const [presRes, salesRes] = await Promise.all([
        axiosInstance.get(`/pharmacy/prescriptions/pending`),
        axiosInstance.get(`/pharmacy/orders?from=${encodeURIComponent(since.toISOString())}`)
      ]);
      return {
        pendingPrescriptions: presRes.data.data || [],
        sales: salesRes.data.data || []
      };
    },
    refetchInterval: live ? QUEUE_LIVE_FALLBACK_MS : QUEUE_POLL_MS,
  });
  const loading = stockLoading || workLoading;
  // After this counter's own sale, cancellation or payment: both halves.
  const fetchData = () => Promise.all([refetchStock(), refetchWork()]);

  const medicines: MedicineCatalogRow[] = stock?.medicines || [];
  const inventory: MedicineInventoryRow[] = stock?.inventory || [];
  const pendingPrescriptions = work?.pendingPrescriptions || [];
  const sales = work?.sales || [];

  // Cart state
  const [cart, setCart] = useState<CartLine[]>([]);
  const [patientId, setPatientId] = useState("");
  // Who the sale is for, picked by name / UHID / phone: the counter asked for a
  // raw patient id to be typed, so a sale for anyone without a prescription
  // loaded could not be billed ("not a billable item for this patient").
  const [patientPick, setPatientPick] = useState<{ patientId: string; name: string; uhid?: string | null } | null>(null);
  const [patientQuery, setPatientQuery] = useState("");
  const debouncedPatientQuery = useDebouncedValue(patientQuery);
  const { data: patientOptions = [], isFetching: searchingPatients } = useQuery<{ patientId: string; firstName?: string; lastName?: string | null; uhidNumber?: string | null; phone?: string | null }[]>({
    queryKey: ["pharmacy-patient-search", debouncedPatientQuery],
    queryFn: async () => (await axiosInstance.get("/pharmacy/patients", { params: { search: debouncedPatientQuery, page: 1, limit: 20 } })).data.data || [],
    enabled: debouncedPatientQuery.trim().length >= 2,
  });
  const choosePatient = (p: { patientId: string; name: string; uhid?: string | null } | null) => {
    setPatientPick(p);
    setPatientId(p?.patientId ?? "");
  };
  const [selectedPrescriptionId, setSelectedPrescriptionId] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  // No network at checkout: the sale and its payment are one save, kept on this computer.
  const [offlineCollect, setOfflineCollect] = useState(false);
  const [showPOS, setShowPOS] = useState(false);
  const [createdOrder, setCreatedOrder] = useState<PharmacyOrder | null>(null);
  
  // Pagination for Today's Orders
  const [page, setPage] = useState(1);
  const itemsPerPage = ROWS_PER_PAGE;

  // Kept as a belt-and-braces filter now that the server is asked for today
  // only: it costs nothing over a handful of rows, and it keeps the screen
  // correct if the tab is left open across midnight, when the server's floor is
  // yesterday's but the heading still says "today".
  const todaysOrders = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return sales.filter((s: PharmacyOrder) => new Date(s.createdAt) >= today);
  }, [sales]);

  const pageCount = Math.ceil(todaysOrders.length / itemsPerPage);
  const paginatedOrders = useMemo(() => {
    const start = (page - 1) * itemsPerPage;
    return todaysOrders.slice(start, start + itemsPerPage);
  }, [todaysOrders, page]);

  // Reason-dialog targets (each dialog owns its own reason form + submit state).
  const [orderToCancel, setOrderToCancel] = useState<PharmacyOrder | null>(null);
  const [prescriptionToDismiss, setPrescriptionToDismiss] = useState<PendingPrescription | null>(null);


  // When the screen opened: batches expired by then are not stock on offer.
  const [openedAt] = useState(() => Date.now());

  // Map inventory to medicines to see what's actually in stock
  const medicineStock = useMemo(() => {
    const stockMap: Record<string, number> = {};
    inventory.forEach((inv: MedicineInventoryRow) => {
      // An expired batch is never sold, so it is not stock on offer.
      if (inv.expiryDate && new Date(inv.expiryDate).getTime() <= openedAt) return;
      stockMap[inv.medicineId] = (stockMap[inv.medicineId] || 0) + inv.availableQuantity;
    });
    return stockMap;
  }, [inventory, openedAt]);

  const availableMedicines = useMemo(() => {
    return medicines.map((med: MedicineCatalogRow): DispensableMedicine => ({
      ...med,
      inStock: medicineStock[med.medicineId] || 0,
      label: `${med.medicineName} (${med.genericName}) - ${formatINR(Number(med.sellingPrice))}`
    }));
  }, [medicines, medicineStock]);

  const handleEditOrder = async (order: PharmacyOrder) => {
    const ok = await confirm({
      title: "Edit order",
      message: "Editing an order will cancel it and create a new one in the POS. Proceed?",
      confirmText: "Proceed",
    });
    if (ok) {
      try {
        await axiosInstance.put(`/pharmacy/orders/${order.pharmacyOrderId}/cancel`, { reason: "Editing Order" });

        // Load items into cart
        const initialCart: CartLine[] = [];
        (order.items ?? []).forEach((item: PharmacyOrderLine) => {
          const match = availableMedicines.find((m) => m.medicineId === item.medicineId);
          if (match) {
            initialCart.push({
              ...match,
              quantity: item.quantity,
              // Coerce to a number - an existing order's unitPrice arrives from
              // the API as a Decimal string, which would crash item.unitPrice.toFixed().
              unitPrice: Number(item.unitPrice) || Number(match.sellingPrice),
              inventoryId: (item as { inventoryId?: string | null }).inventoryId ?? null,
            });
          }
        });
        setCart(initialCart);
      } catch (err: unknown) {
        toast.error(getApiErrorMessage(err, "Failed to cancel order for editing"));
      } finally {
        fetchData();
      }
    }
  };

  useEffect(() => {
    if (location.state?.editItems && availableMedicines.length > 0 && cart.length === 0) {
      const editItems = location.state.editItems;
      const initialCart: CartLine[] = [];
      const missingItems: string[] = [];
      
      editItems.forEach((item: PharmacyOrderLine) => {
        const match = availableMedicines.find((m) => m.medicineId === item.medicineId);
        if (match) {
          initialCart.push({
            ...match,
            quantity: item.quantity,
            unitPrice: Number(item.unitPrice) || Number(match.sellingPrice),
          });
        } else {
          missingItems.push(item.medicineId);
        }
      });
      
      setCart(initialCart);
      
      if (missingItems.length > 0) {
        toast.warning(`Some items from the edited order were not found: ${missingItems.join(', ')}`);
      }
      
      // Clear state so it doesn't trigger again on refresh
      window.history.replaceState({}, document.title);
    }
  }, [availableMedicines, location.state]);

  const addToCart = (medicine: DispensableMedicine | null, quantity: number = 1) => {
    if (!medicine) return;
    if (medicine.inStock <= 0) {
      toast.error("Item is out of stock!");
      return;
    }
    if (quantity <= 0) {
      toast.error("Quantity must be greater than 0.");
      return;
    }
    const existing = cart.find(item => item.medicineId === medicine.medicineId);
    if (existing) {
      if (existing.quantity + quantity > medicine.inStock) {
        toast.error(`Cannot exceed available stock for ${medicine.medicineName}!`);
        return;
      }
      setCart(cart.map(item => item.medicineId === medicine.medicineId ? { ...item, quantity: item.quantity + quantity } : item));
    } else {
      if (medicine.inStock < quantity) {
        toast.error(`Not enough stock for ${medicine.medicineName}!`);
        return;
      }
      setCart(prev => [...prev, {
        ...medicine,
        quantity: quantity,
        // sellingPrice arrives as a Decimal STRING; Number() keeps the cart's
        // unitPrice numeric so the arithmetic below can't concatenate.
        unitPrice: Number(medicine.sellingPrice),
      }]);
    }
  };

  // Close a prescription that was already fulfilled (e.g. dispensed via a manual
  // walk-in sale rather than the linked "load prescription" flow, which clears it
  // automatically). Marks it DISPENSED - not cancelled - so the records are right.
  const handleMarkDispensed = async (p: PendingPrescription) => {
    const ok = await confirm({
      title: "Mark as dispensed",
      message: "Mark this prescription as already dispensed? It will leave the pending queue. Use this only if you've already given the patient these medicines.",
      confirmText: "Mark dispensed",
    });
    if (!ok) return;
    try {
      await axiosInstance.put(`/pharmacy/prescriptions/${p.prescriptionId}/status`, { status: "dispensed", reason: "Fulfilled manually" });
      toast.success("Prescription marked as dispensed");
      fetchData();
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Failed to update prescription"));
    }
  };

  const loadPrescription = (prescription: PendingPrescription) => {
    setSelectedPrescriptionId(prescription.prescriptionId);
    choosePatient(prescription.patientId ? { patientId: prescription.patientId, name: prescription.patientName || "Patient", uhid: prescription.uhidNumber } : null);
    
    // The matching and quantity rules live in prescriptionToCart so they can be
    // tested directly - this is the step that decides how much of a drug leaves
    // the pharmacy. Here we only turn its result into UI.
    const { cart: newCart, missing, outOfStock } = prescriptionToCart(prescription.items, availableMedicines);

    setCart(newCart);

    for (const s of outOfStock) {
      toast.error(`Not enough stock for ${s.medicineName}! Available: ${s.available}`);
    }
    if (missing.length > 0) {
      toast.warning(`Some prescribed items were not found in stock/catalog: ${missing.join(', ')}. Add a generic substitute manually.`);
    }
  };

  const updateQuantity = (id: string, delta: number) => {
    setCart(cart.map(item => {
      if (item.medicineId === id) {
        const newQty = item.quantity + delta;
        if (newQty <= 0) return item;
        if (newQty > item.inStock) {
          toast.error("Cannot exceed available stock!");
          return item;
        }
        return { ...item, quantity: newQty };
      }
      return item;
    }));
  };

  const removeFromCart = (id: string) => {
    setCart(cart.filter(item => item.medicineId !== id));
  };

  // A medicine's price includes its GST (MRP is GST-inclusive): the patient pays
  // the prices, and the GST shown is what is inside them, at each medicine's rate.
  const cartGrandTotal = cart.reduce((sum, item) => sum + (item.quantity * item.unitPrice), 0);
  const cartTax = cart.reduce((sum, item) => {
    const rate = Number(item.gstPercent || 0);
    return sum + Math.round((item.quantity * item.unitPrice) * rate / (100 + rate) * 100) / 100;
  }, 0);
  const cartTotal = cartGrandTotal - cartTax;

  const salePayload = () => ({
    patientId: patientId || null,
    prescriptionId: selectedPrescriptionId,
    totalAmount: cartGrandTotal,
    items: cart.map(item => ({ medicineId: item.medicineId, quantity: item.quantity, unitPrice: item.unitPrice, inventoryId: item.inventoryId ?? null })),
  });

  // Offline: sell and collect in one save (POST /pharmacy/orders with its payment).
  const collectOffline = async (m: { value: string }) => {
    try {
      await axiosInstance.post("/pharmacy/orders", { ...salePayload(), payment: { paymentMethod: m.value, expectedTotal: Math.round(cartGrandTotal * 100) / 100 } });
      setCart([]);
      choosePatient(null);
      setSelectedPrescriptionId(null);
      return true;
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Failed to process sale"));
      return false;
    }
  };

  const handleCheckout = async () => {
    if (cart.length === 0) return;
    if (!activeBranchId) {
      toast.error("Select a branch before processing a sale.");
      return;
    }
    if (!getOfflineState().online) {
      setOfflineCollect(true);
      return;
    }
    try {
      setProcessing(true);
      const payload = {
        patientId: patientId || null,
        prescriptionId: selectedPrescriptionId,
        totalAmount: cartGrandTotal,
        items: cart.map(item => ({
          medicineId: item.medicineId,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          inventoryId: item.inventoryId ?? null,
        }))
      };
      const res = await axiosInstance.post("/pharmacy/orders", payload);
      // The network dropped as it was sent: the sale waits on this computer with
      // no payment - take payment from Today's Orders once it is through.
      if (res.data?.queued) {
        setCart([]);
        choosePatient(null);
        setSelectedPrescriptionId(null);
        return;
      }
      setCreatedOrder(res.data.data);
      setShowPOS(true);
    } catch (err: unknown) {
      console.error(err);
      // Surface the real backend reason (e.g. "Select a branch before performing
      // this action", "Insufficient stock to complete this sale.") instead of a
      // generic message that hides what actually went wrong.
      toast.error(getApiErrorMessage(err, "Failed to process sale"));
    } finally {
      setProcessing(false);
    }
  };

  const handlePOSSuccess = () => {
    toast.success("Sale completed and paid successfully!");
    setCart([]);
    choosePatient(null);
    setSelectedPrescriptionId(null);
    setShowPOS(false);
    fetchData(); // refresh stock and pending prescriptions
  };

  const handlePOSClose = async () => {
    // If they cancel payment, we should automatically cancel the order to return stock
    try {
      if (createdOrder) {
        await axiosInstance.put(`/pharmacy/orders/${createdOrder.pharmacyOrderId}/cancel`, { reason: "Payment aborted" });
        toast.info("Payment cancelled. The draft order was automatically removed and inventory restored.");
      }
    } catch (err) {
      console.error(err);
      toast.warning("Payment cancelled, but failed to automatically remove the order. You may need to cancel it from Order History.");
    }
    
    setCart([]);
    choosePatient(null);
    setSelectedPrescriptionId(null);
    setShowPOS(false);
    fetchData(); 
  };

  return (
    <PharmacyPage
      title="Dispensary & POS"
      subtitle="Process sales, auto-load prescriptions, and auto-deduct inventory."
      action={
        <Button variant="outlined" onClick={() => { setCart([]); setSelectedPrescriptionId(null); choosePatient(null); }}>
          Clear Cart
        </Button>
      }
    >
      {loading ? (
        <DashboardSkeleton />
      ) : (stockError && !stock) || (workError && !work) ? (
        <ErrorState message={getApiErrorMessage(stockError ?? workError, "The dispensary could not be loaded.")} onRetry={() => fetchData()} />
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 4 }}>

          {/* Branch required: a sale must be recorded against a specific branch.
              Shown when operating in consolidated / no-branch mode. */}
          {!activeBranchId && (
            <Alert
              severity="warning"
              action={
                availableBranches.length > 0 ? (
                  <Select
                    size="small"
                    displayEmpty
                    value=""
                    onChange={(e) => {
                      setActiveBranch(e.target.value);
                      // Reload so every query re-runs scoped to the chosen branch.
                      window.location.reload();
                    }}
                    sx={{ minWidth: 200, bgcolor: 'background.paper' }}
                  >
                    <MenuItem value="" disabled>Select a branch…</MenuItem>
                    {availableBranches.map((b) => (
                      <MenuItem key={b.branchId} value={b.branchId}>{b.branchName}</MenuItem>
                    ))}
                  </Select>
                ) : undefined
              }
            >
              Select a branch to process sales. Pharmacy sales are recorded against a specific branch and can't be created in the consolidated "All branches" view.
            </Alert>
          )}

          {/* Top Row: Prescriptions + POS Area */}
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '300px minmax(0, 1fr)' }, gap: 4 }}>
            
            {/* Top Left: Prescriptions Queue */}
            <Paper sx={{ borderRadius: 4, border: '1px solid', borderColor: 'divider', height: POS_PANEL_HEIGHT, overflow: 'hidden', display: 'flex', flexDirection: 'column', minWidth: 0 }}>
              <Box sx={{ p: 2, bgcolor: alpha(theme.palette.primary.main, 0.04), borderBottom: '1px solid', borderColor: 'divider', flexShrink: 0, minWidth: 0 }}>
                <Typography variant="h6" fontWeight="700" display="flex" alignItems="center" gap={1}>
                  <LocalPharmacyRounded color="primary" /> Pending Prescriptions
                </Typography>
              </Box>
              <Box sx={{ flexGrow: 1, overflow: 'auto', minHeight: 0 }}>
                {pendingPrescriptions.length === 0 ? (
                  <Box sx={{ p: 2 }}>
                    <Mascot pose="nothing-here-yet" subtitle="No pending prescriptions." size={110} />
                  </Box>
                ) : (
                  <List disablePadding>
                    {pendingPrescriptions.map((p: PendingPrescription) => (
                      <ListItem 
                        key={p.prescriptionId} 
                        disablePadding 
                        divider
                        secondaryAction={
                          <Box sx={{ display: 'flex', gap: 0.5 }}>
                            {/* Grey, not green: this skips billing, so it must not look
                                like the main "go" action. The confirmation stays. */}
                            <Tooltip title="Already given without billing - remove from queue">
                              <IconButton
                                edge="end"
                                size="small"
                                aria-label="Already given without billing - remove from queue"
                                sx={{ color: "text.disabled", "&:hover": { color: "text.secondary" } }}
                                onClick={(e) => { e.stopPropagation(); handleMarkDispensed(p); }}
                              >
                                <CheckCircleOutlineRounded fontSize="small" />
                              </IconButton>
                            </Tooltip>
                            <Tooltip title="Dismiss (not dispensed)">
                              <IconButton
                                edge="end"
                                size="small"
                                color="error"
                                onClick={(e) => { e.stopPropagation(); setPrescriptionToDismiss(p); }}
                              >
                                <CancelRounded fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          </Box>
                        }
                      >
                          <ListItemButton 
                            selected={selectedPrescriptionId === p.prescriptionId}
                            onClick={() => loadPrescription(p)}
                            sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', p: 2, pr: 6 }}
                          >
                            <Box sx={{ display: 'flex', justifyContent: 'space-between', width: '100%', mb: 1 }}>
                              <Typography fontWeight="700" variant="body2">{p.patientName || p.patientId || "Unknown Patient"}</Typography>
                              <Chip size="small" label={`${p.items.length} ${p.items.length === 1 ? "item" : "items"}`} color="primary" variant="outlined" />
                            </Box>
                            {p.uhidNumber && (
                              <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 0.5 }}>
                                UHID: {p.uhidNumber}
                              </Typography>
                            )}
                            <Typography variant="caption" color="text.secondary">
                              Date: {formatDate(p.prescriptionDate)}
                            </Typography>
                            <Button size="small" startIcon={<DownloadRounded />} sx={{ mt: 1, textTransform: 'none' }}>
                              Load to POS
                            </Button>
                          </ListItemButton>
                      </ListItem>
                    ))}
                  </List>
                )}
              </Box>
            </Paper>

            {/* Top Right: POS Workspace (Merged Cart + Checkout) */}
            <Paper sx={{ p: { xs: 3, md: 2.5 }, borderRadius: 4, border: '1px solid', borderColor: 'divider', display: 'flex', flexDirection: 'column', overflow: 'hidden', height: POS_PANEL_HEIGHT, minWidth: 0 }}>
              <Typography variant="h6" fontWeight="700" mb={2} flexShrink={0}>Cart Items</Typography>

              <Box sx={{ display: 'flex', gap: 2, mb: 2, flexDirection: { xs: 'column', md: 'row' }, flexShrink: 0 }}>
                <Autocomplete
                  options={availableMedicines}
                  // The first 50 matches, not all ~1,400 medicines drawn on every open -
                  // that made the box slow to open. Typing narrows it (name, generic, code).
                  filterOptions={medicineFilter}
                  getOptionLabel={(option: DispensableMedicine) => option.label}
                  onChange={(e, newValue) => addToCart(newValue)}
                  renderOption={({ key, ...props }, option: DispensableMedicine) => (
                    // MUI puts `key` inside props; React warns when a key is
                    // spread rather than passed, so it is split out here.
                    <Box component="li" key={key} {...props} sx={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
                      <Box>
                        <Typography variant="body1" fontWeight={600}>{option.medicineName}</Typography>
                        <Typography variant="caption" color="text.secondary">{option.genericName}</Typography>
                      </Box>
                      <Box textAlign="right">
                        <Typography variant="body2" fontWeight={600} color={SEMANTIC.success}>{formatINR(Number(option.sellingPrice))}</Typography>
                        <Typography variant="caption" color={option.inStock > 0 ? "text.secondary" : "error"}>
                          Stock: {option.inStock}
                        </Typography>
                      </Box>
                    </Box>
                  )}
                  renderInput={(params) => (
                    <TextField 
                      {...params} 
                      label="Search Medicine (Manual Add)..." 
                      variant="outlined" 
                      fullWidth 
                      size="small"
                    />
                  )}
                  sx={{ flexGrow: 1 }}
                  clearOnBlur
                />
                
                {/* Required, despite reading "Optional" for a long time: the
                    sale is settled through /billing/poc-payment, which needs a
                    patient to raise the invoice against. Without one the order
                    was created and the payment then failed, stranding an
                    unpaid order the pharmacist had to go back and fix. */}
                <Autocomplete
                  size="small"
                  sx={{ width: { xs: '100%', md: '280px' } }}
                  options={patientOptions.map((p) => ({ patientId: p.patientId, name: `${p.firstName ?? ""} ${p.lastName ?? ""}`.trim() || "Patient", uhid: p.uhidNumber }))}
                  value={patientPick}
                  loading={searchingPatients}
                  disabled={!!selectedPrescriptionId}
                  filterOptions={(x) => x}
                  getOptionLabel={(p) => (p.uhid ? `${p.name} (${p.uhid})` : p.name)}
                  isOptionEqualToValue={(o, v) => o.patientId === v.patientId}
                  // Only typing searches: picking sets the text to its label (reason "reset").
                  onInputChange={(_, v, reason) => { if (reason === "input") setPatientQuery(v); else if (reason === "clear") setPatientQuery(""); }}
                  onChange={(_, v) => choosePatient(v)}
                  noOptionsText={patientQuery.trim().length < 2 ? "Type at least 2 characters" : "No matching patient - register them at reception"}
                  renderInput={(params) => (
                    <TextField {...params} label="Patient" required placeholder="Name, UHID or phone"
                      helperText={selectedPrescriptionId ? "From the prescription" : "Needed to bill the sale"} />
                  )}
                />
              </Box>

              <Box sx={{ flexGrow: 1, overflow: 'auto', border: '1px solid', borderColor: 'divider', borderRadius: 2, mb: 2, minHeight: 0, minWidth: 0 }}>
                <Table stickyHeader sx={{ tableLayout: 'fixed', width: '100%' }}>
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ width: '40%', fontWeight: 700, bgcolor: alpha(theme.palette.primary.main, 0.04) }}>Item</TableCell>
                      <TableCell sx={{ width: '15%', fontWeight: 700, bgcolor: alpha(theme.palette.primary.main, 0.04) }}>Price</TableCell>
                      <TableCell sx={{ width: '20%', fontWeight: 700, align: 'center', bgcolor: alpha(theme.palette.primary.main, 0.04) }}>Qty</TableCell>
                      <TableCell sx={{ width: '15%', fontWeight: 700, align: 'right', bgcolor: alpha(theme.palette.primary.main, 0.04) }}>Total</TableCell>
                      <TableCell sx={{ width: '10%', fontWeight: 700, align: 'right', bgcolor: alpha(theme.palette.primary.main, 0.04) }}></TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {cart.length === 0 ? (
                      <TableRow><TableCell colSpan={5} sx={{ py: 3, border: 0 }}><Mascot pose="nothing-here-yet" subtitle="Cart is empty - add items or load a prescription." size={110} /></TableCell></TableRow>
                    ) : cart.map((item) => (
                      <TableRow key={item.medicineId}>
                        <TableCell>
                          <Typography variant="body1" fontWeight={700} color="text.primary">{item.medicineName}</Typography>
                          <Typography variant="caption" color="text.secondary">{item.genericName}</Typography>
                          {/* Which box it is given from - earliest expiry unless the pharmacist picks one. */}
                          <Box sx={{ mt: 1, maxWidth: 300 }}>
                            <BatchSelect
                              medicineId={item.medicineId} quantity={item.quantity} value={item.inventoryId}
                              onChange={(inventoryId) => setCart((prev) => prev.map((c) => c.medicineId === item.medicineId ? { ...c, inventoryId } : c))}
                            />
                          </Box>
                        </TableCell>
                        <TableCell sx={{ fontWeight: 600, color: "text.secondary" }}>{formatINR(item.unitPrice)}</TableCell>
                        <TableCell>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <IconButton size="small" onClick={() => updateQuantity(item.medicineId, -1)}><RemoveCircleRounded fontSize="small" /></IconButton>
                            <Typography fontWeight={700} sx={{ width: 28, textAlign: 'center', fontSize: '1.1rem' }}>{item.quantity}</Typography>
                            <IconButton size="small" onClick={() => updateQuantity(item.medicineId, 1)} color="primary"><AddCircleRounded fontSize="small" /></IconButton>
                          </Box>
                        </TableCell>
                        <TableCell align="right" sx={{ fontWeight: 800, color: SEMANTIC.success, fontSize: '1.1rem' }}>{formatINR((item.quantity * item.unitPrice))}</TableCell>
                        <TableCell align="right">
                          <IconButton size="small" color="error" onClick={() => removeFromCart(item.medicineId)}>
                            <DeleteRounded fontSize="small" />
                          </IconButton>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Box>

              {/* Merged Checkout Footer */}
              <Box sx={{ flexShrink: 0, p: 1.5, bgcolor: alpha(theme.palette.primary.main, 0.02), borderRadius: 2, border: '1px solid', borderColor: 'divider', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4, flexDirection: { xs: 'column', md: 'row' } }}>
                <Box>
                  <Typography color="text.secondary" variant="body2" sx={{ mb: 0.5 }}>
                    Taxable: {formatINR(cartTotal)} | GST included: {formatINR(cartTax)}
                  </Typography>
                  <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
                    <Typography variant="h5" fontWeight={800}>Total:</Typography>
                    <Typography variant="h4" fontWeight={800} color={SEMANTIC.success}>{formatINR(cartGrandTotal)}</Typography>
                  </Box>
                </Box>
                
                <Button
                  variant="contained"
                  size="large"
                  startIcon={<PaymentRounded />}
                  onClick={handleCheckout}
                  disabled={cart.length === 0 || processing || !activeBranchId || !patientId.trim()}
                  sx={{
                    px: { xs: 4, md: 6 },
                    py: 1.5,
                    borderRadius: 2,
                    fontWeight: 700,
                    fontSize: '1.1rem',
                    boxShadow: cart.length > 0 ? '0 8px 16px -4px rgba(16, 185, 129, 0.4)' : 'none',
                    minWidth: { xs: '100%', md: '250px' }
                  }}
                >
                  {processing ? "Processing..." : "Complete Sale"}
                </Button>
              </Box>
            </Paper>
          </Box>

          {/* Bottom Row: Today's Orders (Horizontal Wide Table Format) */}
          <Paper sx={{ borderRadius: 4, border: '1px solid', borderColor: 'divider', overflow: 'hidden' }}>
            <Box sx={{ p: 2, bgcolor: alpha(theme.palette.success.main, 0.04), borderBottom: '1px solid', borderColor: 'divider', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Typography variant="h6" fontWeight="700" display="flex" alignItems="center" gap={1}>
                <PointOfSaleRounded color="success" /> Today's Orders
              </Typography>
              {pageCount > 1 && (
                <Pagination count={pageCount} page={page} onChange={(e, v) => setPage(v)} size="small" color="primary" />
              )}
            </Box>

            <Box sx={{ overflowX: 'auto' }}>
              <Table>
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ fontWeight: 700 }}>Order ID</TableCell>
                    <TableCell sx={{ fontWeight: 700 }}>Time</TableCell>
                    <TableCell sx={{ fontWeight: 700 }}>Status</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 700 }}>Total</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 700 }}>Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {todaysOrders.length === 0 ? (
                    <TableRow><TableCell colSpan={5} sx={{ py: 3, border: 0 }}><Mascot pose="nothing-here-yet" subtitle="No orders today." size={110} /></TableCell></TableRow>
                  ) : paginatedOrders.map((sale: PharmacyOrder) => (
                    <TableRow key={sale.pharmacyOrderId} sx={{ opacity: sale.status === 'cancelled' ? 0.6 : 1 }}>
                      <TableCell sx={{ fontFamily: 'monospace', fontWeight: 700 }}>
                        {sale.pharmacyOrderId.split('-')[0].toUpperCase()}
                      </TableCell>
                      <TableCell>{new Date(sale.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</TableCell>
                      <TableCell>
                        {sale.status === 'cancelled' ? (
                          <Tooltip title={sale.cancellationReason || "Cancelled"}>
                            <Chip size="small" label="Cancelled" color="error" variant="outlined" />
                          </Tooltip>
                        ) : sale.status === 'completed' ? (
                          <Chip size="small" label="Completed" color="success" variant="outlined" />
                        ) : (
                          <Tooltip title="Draft sale - payment not yet collected">
                            <Chip size="small" label="Unpaid" color="warning" variant="outlined" />
                          </Tooltip>
                        )}
                      </TableCell>
                      <TableCell align="right" sx={{ fontWeight: 800, color: SEMANTIC.success }}>
                        {formatINR(Number(sale.totalAmount))}
                      </TableCell>
                      <TableCell align="right">
                        {/* Only UNPAID drafts can be edited/cancelled here. A paid+
                            dispensed sale is final - reversing it is a refund, not an
                            in-place edit (which would double-charge). */}
                        {sale.status !== 'completed' && sale.status !== 'cancelled' && (
                          <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1 }}>
                            <Button size="small" variant="outlined" color="primary" onClick={() => handleEditOrder(sale)}>Edit</Button>
                            <Button size="small" variant="outlined" color="error" onClick={() => setOrderToCancel(sale)}>Cancel</Button>
                          </Box>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>
          </Paper>
        </Box>
      )}

      <ReasonDialog
        open={!!orderToCancel}
        title="Cancel Draft Order"
        description="This discards an unpaid draft order. No payment was taken and no inventory was dispensed, so nothing is refunded or restored."
        reasonLabel="Reason for cancellation"
        reasons={["Out of stock", "Data entry error", "Patient refused", "Other"]}
        confirmLabel="Cancel Order"
        busyLabel="Cancelling..."
        onClose={() => setOrderToCancel(null)}
        onConfirm={async (reason) => {
          if (!orderToCancel) return false;
          try {
            await axiosInstance.put(`/pharmacy/orders/${orderToCancel.pharmacyOrderId}/cancel`, { reason });
            fetchData();
            return true;
          } catch (err) {
            console.error(err);
            toast.error(getApiErrorMessage(err, "Failed to cancel order"));
            return false;
          }
        }}
      />

      <ReasonDialog
        open={!!prescriptionToDismiss}
        title="Dismiss Pending Prescription"
        description="Dismissing this prescription will remove it from the pending queue permanently."
        reasonLabel="Reason for dismissal"
        reasons={["Patient no-show", "Patient refused purchase", "Sent to different pharmacy", "Other"]}
        confirmLabel="Dismiss Prescription"
        busyLabel="Dismissing..."
        onClose={() => setPrescriptionToDismiss(null)}
        onConfirm={async (reason) => {
          if (!prescriptionToDismiss) return false;
          try {
            await axiosInstance.put(`/pharmacy/prescriptions/${prescriptionToDismiss.prescriptionId}/status`, { status: 'cancelled', reason });
            fetchData();
            return true;
          } catch (err) {
            console.error(err);
            toast.error(getApiErrorMessage(err, "Failed to dismiss prescription"));
            return false;
          }
        }}
      />

      {offlineCollect && (
        <OfflineCollectDialog
          open
          onClose={() => setOfflineCollect(false)}
          title="Sell without network"
          patientName={patientPick?.name ?? "Walk-in Patient"}
          lines={cart.map((c: CartLine) => ({ name: `${c.medicineName} x ${c.quantity}`, amount: c.quantity * c.unitPrice }))}
          total={Math.round(cartGrandTotal * 100) / 100}
          methods={[{ label: "Cash", value: "Cash" }, { label: "Credit Card", value: "Credit Card" }, { label: "UPI / Mobile App", value: "UPI" }]}
          onCollect={collectOffline}
        />
      )}

      {showPOS && createdOrder && (
        <PointOfCarePOS
          open={showPOS}
          onClose={handlePOSClose}
          onSuccess={handlePOSSuccess}
          // Refresh the till the moment the money lands, not after the receipt
          // animation - otherwise Today's Orders shows the sale as unpaid.
          onPaid={() => fetchData()}
          patientId={createdOrder.patientId || patientId || "Walk-in"}
          patientName={patientPick?.name ?? "Walk-in Patient"}
          uhid={patientPick?.uhid}
          item={{
            id: createdOrder.pharmacyOrderId,
            type: "PHARMACY",
            description: `Pharmacy Sale: ${cart.map((c: CartLine) => c.medicineName).join(', ')}`,
            // The taxable value: the payment dialog adds the GST inside the prices back on.
            amount: Number(createdOrder.totalAmount) - cartTax,
            taxAmount: cartTax,
            date: createdOrder.createdAt || new Date(),
            // Each medicine by its order line, at its price (GST inside), so one can be lowered.
            medicines: (createdOrder.items ?? []).flatMap((line) => {
              const c = cart.find((x: CartLine) => x.medicineId === line.medicineId);
              return line.pharmacyOrderItemId && c ? [{ lineId: line.pharmacyOrderItemId, description: c.medicineName ?? "Medicine", quantity: line.quantity, mrp: Number(line.unitPrice), taxPercent: Number(c.gstPercent || 0) }] : [];
            }),
          }}
        />
      )}
    </PharmacyPage>
  );
}
