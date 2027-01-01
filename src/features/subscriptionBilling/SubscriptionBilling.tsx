import { useState } from "react";
import { usePrintWindow } from "@/utils/usePrintWindow";
import { SEMANTIC, BRAND } from "@/styles/accents";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Box, Grid, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tabs, Tab,
  Chip, Button, TextField, MenuItem, Pagination, Dialog, DialogTitle, DialogContent,
  DialogActions, Tooltip, IconButton, Typography,
} from "@mui/material";
import {
  AutorenewRounded, PaymentsRounded, BlockRounded, TrendingUpRounded,
  AccountBalanceWalletRounded, PendingActionsRounded, WarningAmberRounded, PrintRounded, SettingsRounded, EventRepeatRounded,
  ManageSearchRounded, LinkRounded,
} from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { getApiErrorMessage, apiErrorText } from "@/utils/apiError";
import { formatINR, formatDate } from "@/utils/format";
import { useToast } from "@/providers/ToastContext";
import { useConfirm } from "@/providers/ConfirmContext";
import PageContainer from "@/components/layout/PageContainer";
import PageHeader from "@/components/layout/PageHeader";
import ActionButton from "@/components/layout/ActionButton";
import StatCard from "@/components/StatCard";
import ErrorState from "@/components/ErrorState";
import { TableRowsSkeleton } from "@/components/TableRowsSkeleton";
import PaymentsRegister from "./PaymentsRegister";
import SubscriptionInvoiceDialog from "./SubscriptionInvoiceDialog";
import { graceText } from "./grace";
import type { SubscriptionInvoiceListRow } from "./subscriptionBilling.types";

const PAY_METHODS = ["Cash", "Bank Transfer", "UPI", "Card", "Cheque", "Other"];
const STATUS_FILTERS = [
  { value: "", label: "All" },
  { value: "UNPAID", label: "Unpaid" },
  { value: "overdue", label: "Overdue" },
  { value: "PAID", label: "Paid" },
  { value: "VOID", label: "Void" },
];

const PHASE_COLOR: Record<string, "default" | "success" | "warning" | "error" | "secondary"> = {
  PAID: "success", PENDING: "default", OVERDUE: "warning", SUSPENDED: "error", VOID: "secondary",
};
const PHASE_LABEL: Record<string, string> = {
  PAID: "Paid", PENDING: "Pending", OVERDUE: "Overdue", SUSPENDED: "Suspended", VOID: "Void",
};

const headSx = { color: "text.secondary", fontWeight: 600, fontSize: "0.875rem", bgcolor: "background.paper" } as const;

export default function SubscriptionBilling() {
  const openPrint = usePrintWindow();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();

  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [payTarget, setPayTarget] = useState<any | null>(null);
  const [payMethod, setPayMethod] = useState("Cash");
  const [payReference, setPayReference] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsForm, setSettingsForm] = useState<Record<string, string>>({});

  const params: Record<string, unknown> = { page, limit: 20 };
  if (statusFilter === "overdue") params.overdue = true;
  else if (statusFilter) params.status = statusFilter;

  const { data: metrics } = useQuery({
    queryKey: ["subscription-metrics"],
    queryFn: async () => (await axiosInstance.get("/subscription-billing/metrics")).data.data,
  });

  const { data: resp, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["subscription-invoices", statusFilter, page],
    queryFn: async () => (await axiosInstance.get("/subscription-billing/invoices", { params })).data,
  });
  const invoices: SubscriptionInvoiceListRow[] = resp?.data || [];
  const pagination = resp?.pagination as { totalPages: number } | undefined;

  const refreshAll = () => {
    qc.invalidateQueries({ queryKey: ["subscription-invoices"] });
    qc.invalidateQueries({ queryKey: ["subscription-metrics"] });
  };

  const generateMutation = useMutation({
    mutationFn: () => axiosInstance.post("/subscription-billing/generate"),
    onSuccess: (r) => {
      const d = r.data.data;
      toast.success(d.generated > 0 ? `Generated ${d.generated} invoice(s) for ${d.hospitals} hospital(s).` : "No new invoices were due.");
      refreshAll();
    },
    onError: (err) => toast.error(getApiErrorMessage(err, "Failed to generate invoices")),
  });

  const payMutation = useMutation({
    mutationFn: (vars: { id: string; method: string; reference: string }) =>
      axiosInstance.post(`/subscription-billing/invoices/${vars.id}/pay`, { method: vars.method, reference: vars.reference || undefined }),
    onSuccess: () => {
      toast.success("Payment recorded");
      setPayTarget(null);
      setPayReference("");
      refreshAll();
    },
    onError: (err) => toast.error(getApiErrorMessage(err, "Failed to record payment")),
  });

  // Move an unpaid invoice's due date later (a hospital asked for more time).
  // Its grace days move with it, so access is cut later too.
  const [dueTarget, setDueTarget] = useState<SubscriptionInvoiceListRow | null>(null);
  const [newDue, setNewDue] = useState("");
  const [dueReason, setDueReason] = useState("");
  const dueMutation = useMutation({
    mutationFn: () => axiosInstance.post(`/subscription-billing/invoices/${dueTarget!.subscriptionInvoiceId}/due-date`, { dueDate: newDue, reason: dueReason.trim() }),
    onSuccess: () => { toast.success("Due date moved - its grace period moves with it"); setDueTarget(null); refreshAll(); },
    onError: (err) => toast.error(getApiErrorMessage(err, "Couldn't move the due date")),
  });
  const dayAfter = (d: string | Date) => { const x = new Date(d); x.setDate(x.getDate() + 1); return new Date(x.getTime() - x.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };

  const voidMutation = useMutation({
    mutationFn: (id: string) => axiosInstance.post(`/subscription-billing/invoices/${id}/void`),
    onSuccess: () => { toast.success("Invoice voided"); refreshAll(); },
    onError: (err) => toast.error(getApiErrorMessage(err, "Failed to void invoice")),
  });
  // A Razorpay link to send by WhatsApp or email: how a hospital on its own
  // server (which cannot reach this billing) pays online. Same link every time.
  const [linkFor, setLinkFor] = useState<{ invoiceNumber: string; hospitalName: string; url: string } | null>(null);
  const linkMutation = useMutation({
    mutationFn: async (inv: SubscriptionInvoiceListRow) =>
      ({ inv, url: (await axiosInstance.post(`/payment-gateway/invoices/${inv.subscriptionInvoiceId}/link`)).data.data?.url as string }),
    onSuccess: ({ inv, url }) => {
      if (!url) { toast.error("No payment link came back"); return; }
      setLinkFor({ invoiceNumber: inv.invoiceNumber, hospitalName: inv.hospitalName, url });
      refreshAll();
    },
    onError: (err) => toast.error(getApiErrorMessage(err, "Could not make a payment link")),
  });
  const copyLink = async () => {
    if (!linkFor) return;
    try { await navigator.clipboard.writeText(linkFor.url); toast.success("Payment link copied"); }
    catch { toast.info("Select the link and copy it"); }
  };
  // A payment the webhook missed: ask Razorpay, and record it if it was paid.
  const checkMutation = useMutation({
    mutationFn: async (id: string) => (await axiosInstance.post(`/payment-gateway/invoices/${id}/check`)).data.data as { state: string; linkStatus?: string },
    onSuccess: (r) => {
      if (r.state === "NOT_PAID") toast.info(`Not paid at Razorpay yet (link ${r.linkStatus || "open"})`);
      else { toast.success(r.state === "PAID_NOW" ? "Paid at Razorpay - recorded now" : "Already paid"); refreshAll(); }
    },
    onError: (err) => toast.error(getApiErrorMessage(err, "Could not check with Razorpay")),
  });

  const openSettings = async () => {
    setSettingsOpen(true);
    try {
      const s = (await axiosInstance.get("/subscription-billing/settings")).data.data || {};
      setSettingsForm({
        companyName: s.companyName || "", addressLine1: s.addressLine1 || "", addressLine2: s.addressLine2 || "",
        postalCode: s.postalCode || "", email: s.email || "", phone: s.phone || "", gstNumber: s.gstNumber || "",
        subscriptionDueDays: String(s.subscriptionDueDays ?? 7), subscriptionGraceDays: String(s.subscriptionGraceDays ?? 7),
      });
    } catch { /* dialog still opens with blanks */ }
  };
  const settingsMutation = useMutation({
    mutationFn: () => axiosInstance.put("/subscription-billing/settings", settingsForm),
    onSuccess: () => { toast.success("Billing settings saved"); setSettingsOpen(false); },
    onError: (err) => toast.error(getApiErrorMessage(err, "Failed to save settings")),
  });

  // Invoices are what was billed; payments are what arrived. Reconciling a bank
  // statement needs the second list, and it cannot be derived from the first.
  const [tab, setTab] = useState<"invoices" | "payments">("invoices");
  const [detailFor, setDetailFor] = useState<string | null>(null);

  const handleVoid = async (inv: SubscriptionInvoiceListRow) => {
    const yes = await confirm({ title: "Void invoice", message: `Void ${inv.invoiceNumber}? This cannot be undone.`, confirmText: "Void", destructive: true });
    if (yes) voidMutation.mutate(inv.subscriptionInvoiceId);
  };

  return (
    <PageContainer>
      <PageHeader
        title="Subscription Billing"
        subtitle="Bill tenants for their plans, record payments, and track platform revenue."
        actions={
          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            <Tooltip title="Billing identity (seller info on invoices)">
              <IconButton onClick={openSettings} sx={{ color: "text.secondary" }}><SettingsRounded /></IconButton>
            </Tooltip>
            <ActionButton
              accentFrom={BRAND.action}
              accentTo={BRAND.actionDark}
              startIcon={<AutorenewRounded />}
              onClick={() => generateMutation.mutate()}
              disabled={generateMutation.isPending}
            >
              {generateMutation.isPending ? "Generating…" : "Generate Due Invoices"}
            </ActionButton>
          </Box>
        }
      />

      {/* Metrics */}
      <Grid container spacing={2.5} sx={{ mb: 3 }}>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <StatCard label="MRR" info="Monthly recurring revenue: each hospital's plan price per month added up (an annual plan counts as its yearly price divided by 12). Hospitals with no plan are left out. Below: the same times 12 (ARR)." value={metrics ? formatINR(metrics.mrr) : "-"} icon={<TrendingUpRounded sx={{ color: BRAND.action }} />} color={BRAND.action} sub={metrics ? `${formatINR(metrics.arr)} ARR` : undefined} />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <StatCard label="Collected" info="Total of all subscription invoices marked paid, ever, for hospitals that still exist." value={metrics ? formatINR(metrics.collected) : "-"} icon={<AccountBalanceWalletRounded sx={{ color: SEMANTIC.success }} />} color={SEMANTIC.success} />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <StatCard label="Outstanding" info="Total of subscription invoices not paid yet, for hospitals that still exist. Below: how many such invoices." value={metrics ? formatINR(metrics.outstanding) : "-"} icon={<PendingActionsRounded sx={{ color: SEMANTIC.warning }} />} color={SEMANTIC.warning} sub={metrics ? `${metrics.unpaidCount} unpaid` : undefined} />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <StatCard label="Overdue" info="Unpaid subscription invoices whose due date has passed." value={metrics ? metrics.overdueCount : "-"} icon={<WarningAmberRounded sx={{ color: SEMANTIC.danger }} />} color={SEMANTIC.danger} />
        </Grid>
      </Grid>

      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 2, borderBottom: 1, borderColor: "divider" }}>
        <Tab value="invoices" label="Invoices" sx={{ textTransform: "none", fontWeight: 700 }} />
        <Tab value="payments" label="Payments received" sx={{ textTransform: "none", fontWeight: 700 }} />
      </Tabs>

      {tab === "payments" ? <PaymentsRegister /> : (
      <>
      {/* Filter */}
      <Box sx={{ mb: 2 }}>
        <TextField
          select size="small" label="Status" value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
          sx={{ minWidth: 180 }}
        >
          {STATUS_FILTERS.map((s) => <MenuItem key={s.value} value={s.value}>{s.label}</MenuItem>)}
        </TextField>
      </Box>

      <Paper elevation={2} sx={{ bgcolor: "background.paper", border: "1px solid", borderColor: "divider", borderRadius: 3, overflow: "hidden" }}>
        <TableContainer sx={{ maxHeight: "calc(100vh - 420px)" }}>
          <Table stickyHeader>
            <TableHead>
              <TableRow sx={{ bgcolor: "background.paper" }}>
                <TableCell sx={headSx}>Invoice #</TableCell>
                <TableCell sx={headSx}>Hospital</TableCell>
                <TableCell sx={headSx}>Plan</TableCell>
                <TableCell sx={headSx}>Period</TableCell>
                <TableCell sx={headSx} align="right">Amount</TableCell>
                <TableCell sx={headSx}>Status</TableCell>
                <TableCell sx={headSx}>Due</TableCell>
                <TableCell sx={headSx} align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {isLoading ? (
                <TableRowsSkeleton rows={6} columns={8} />
              ) : isError ? (
                <TableRow><TableCell colSpan={8} sx={{ py: 4, border: 0 }}><ErrorState message={apiErrorText(error)} onRetry={() => refetch()} /></TableCell></TableRow>
              ) : invoices.length === 0 ? (
                <TableRow><TableCell colSpan={8} align="center" sx={{ py: 8, color: "text.secondary" }}>No subscription invoices yet. Click “Generate Due Invoices” to bill the current period.</TableCell></TableRow>
              ) : (
                invoices.map((inv) => (
                  <TableRow
                    key={inv.subscriptionInvoiceId}
                    hover
                    onClick={() => setDetailFor(inv.subscriptionInvoiceId)}
                    sx={{ cursor: "pointer" }}
                  >
                    <TableCell sx={{ fontFamily: "monospace", fontWeight: 600 }}>{inv.invoiceNumber}</TableCell>
                    <TableCell sx={{ fontWeight: 500 }}>{inv.hospitalName}</TableCell>
                    <TableCell>{inv.planName} <Chip label={inv.billingCycle === "ANNUAL" ? "Yr" : "Mo"} size="small" sx={{ ml: 0.5, height: 18, fontSize: "0.625rem" }} /></TableCell>
                    <TableCell sx={{ color: "text.secondary", fontSize: "0.75rem" }}>{formatDate(inv.periodStart)} – {formatDate(inv.periodEnd)}</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 600 }}>{formatINR(inv.amount)}</TableCell>
                    <TableCell><Chip label={PHASE_LABEL[inv.phase] || inv.status} color={PHASE_COLOR[inv.phase] || "default"} size="small" /></TableCell>
                    <TableCell sx={{ color: "text.secondary", fontSize: "0.75rem" }}>
                      {formatDate(inv.dueDate)}
                      {inv.graceDaysLeft != null && (
                        <Box component="span" sx={{ display: "block", fontWeight: 700, color: inv.graceDaysLeft <= 2 ? SEMANTIC.danger : SEMANTIC.warning }}>
                          {graceText(inv.graceDaysLeft)}
                        </Box>
                      )}
                    </TableCell>
                    <TableCell align="right" onClick={(e) => e.stopPropagation()}>
                      <Box sx={{ display: "flex", gap: 0.5, justifyContent: "flex-end", alignItems: "center" }}>
                        <Tooltip title="Print / download invoice">
                          <IconButton size="small" onClick={() => openPrint(`/subscription-billing/invoices/${inv.subscriptionInvoiceId}/print`)}><PrintRounded fontSize="small" /></IconButton>
                        </Tooltip>
                        {inv.status === "UNPAID" ? (
                          <>
                            <Button size="small" variant="contained" startIcon={<PaymentsRounded />} onClick={() => { setPayTarget(inv); setPayMethod("Cash"); setPayReference(""); }} sx={{ bgcolor: SEMANTIC.success, "&:hover": { bgcolor: SEMANTIC.successDark } }}>
                              Pay
                            </Button>
                            <Tooltip title="Payment link - to send to the hospital">
                              <span>
                                <IconButton size="small" disabled={linkMutation.isPending} onClick={() => linkMutation.mutate(inv)}>
                                  <LinkRounded fontSize="small" />
                                </IconButton>
                              </span>
                            </Tooltip>
                            {inv.paymentLinkId && (
                              <Tooltip title="Check with Razorpay - records it if the hospital paid online">
                                <span>
                                  <IconButton size="small" disabled={checkMutation.isPending} onClick={() => checkMutation.mutate(inv.subscriptionInvoiceId)}>
                                    <ManageSearchRounded fontSize="small" />
                                  </IconButton>
                                </span>
                              </Tooltip>
                            )}
                            <Tooltip title="Move due date (more time to pay)">
                              <IconButton size="small" onClick={() => { setDueTarget(inv); setNewDue(dayAfter(inv.dueDate)); setDueReason(""); }}><EventRepeatRounded fontSize="small" /></IconButton>
                            </Tooltip>
                            <Tooltip title="Void">
                              <IconButton size="small" color="error" onClick={() => handleVoid(inv)}><BlockRounded fontSize="small" /></IconButton>
                            </Tooltip>
                          </>
                        ) : (
                          <Chip label={inv.status === "PAID" ? "Paid" : "Void"} size="small" variant="outlined" color={inv.status === "PAID" ? "success" : "default"} />
                        )}
                      </Box>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableContainer>
        {pagination && pagination.totalPages > 1 && (
          <Box sx={{ display: "flex", justifyContent: "center", py: 1.5, borderTop: "1px solid", borderColor: "divider" }}>
            <Pagination count={pagination.totalPages} page={page} onChange={(_, v) => setPage(v)} color="primary" shape="rounded" size="small" />
          </Box>
        )}
      </Paper>
      </>
      )}

      {/* Invoice detail - what was billed and, for a paid one, exactly how it
          was paid. Reachable from the row so checking a reference does not mean
          opening a print tab. */}
      <SubscriptionInvoiceDialog invoiceId={detailFor} open={!!detailFor} onClose={() => setDetailFor(null)} />

      {/* Payment link to send to the hospital */}
      <Dialog open={!!linkFor} onClose={() => setLinkFor(null)} maxWidth="sm" fullWidth>
        <DialogTitle>Payment link - {linkFor?.invoiceNumber}</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" sx={{ mb: 1.5 }}>
            Send this to {linkFor?.hospitalName} by WhatsApp or email. They pay by card, UPI or net banking, and the invoice turns Paid here by itself. A hospital on its own server gets its licence renewed on its next check-in.
          </Typography>
          <TextField fullWidth size="small" value={linkFor?.url ?? ""} slotProps={{ input: { readOnly: true } }} onFocus={(e) => e.target.select()} />
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setLinkFor(null)} color="inherit">Close</Button>
          <Button variant="contained" startIcon={<LinkRounded />} onClick={copyLink}>Copy link</Button>
        </DialogActions>
      </Dialog>

      {/* Record payment dialog */}
      <Dialog open={!!payTarget} onClose={() => setPayTarget(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Record Payment</DialogTitle>
        <DialogContent dividers>
          {payTarget && (
            <Box sx={{ mb: 2 }}>
              <Box sx={{ display: "flex", justifyContent: "space-between", fontSize: "0.875rem" }}>
                <span>{payTarget.hospitalName}</span><strong>{formatINR(payTarget.amount)}</strong>
              </Box>
              <Box sx={{ color: "text.secondary", fontSize: "0.75rem", fontFamily: "monospace" }}>{payTarget.invoiceNumber}</Box>
            </Box>
          )}
          <TextField select fullWidth size="small" label="Method" value={payMethod} onChange={(e) => setPayMethod(e.target.value)} sx={{ mb: 2 }}>
            {PAY_METHODS.map((m) => <MenuItem key={m} value={m}>{m}</MenuItem>)}
          </TextField>
          <TextField fullWidth size="small" label="Reference (optional)" value={payReference} onChange={(e) => setPayReference(e.target.value)} placeholder="Txn / cheque no." />
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setPayTarget(null)} color="inherit">Cancel</Button>
          <Button
            variant="contained"
            disabled={payMutation.isPending}
            onClick={() => payTarget && payMutation.mutate({ id: payTarget.subscriptionInvoiceId, method: payMethod, reference: payReference })}
            sx={{ bgcolor: SEMANTIC.success, "&:hover": { bgcolor: SEMANTIC.successDark } }}
          >
            {payMutation.isPending ? "Recording…" : `Record ${payTarget ? formatINR(payTarget.amount) : ""}`}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Move an unpaid invoice's due date */}
      <Dialog open={!!dueTarget} onClose={() => setDueTarget(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Move due date - {dueTarget?.invoiceNumber}</DialogTitle>
        <DialogContent dividers>
          <Box sx={{ color: "text.secondary", fontSize: "0.875rem", mb: 2 }}>
            Due now {dueTarget ? formatDate(dueTarget.dueDate) : ""}. The grace days move with it, so access stops later too - from the hospital's next sign-in.
          </Box>
          <TextField fullWidth size="small" type="date" label="New due date" value={newDue} onChange={(e) => setNewDue(e.target.value)}
            InputLabelProps={{ shrink: true }} inputProps={{ min: dueTarget ? dayAfter(dueTarget.dueDate) : undefined }} sx={{ mb: 2 }} />
          <TextField fullWidth size="small" label="Reason" value={dueReason} onChange={(e) => setDueReason(e.target.value)}
            placeholder="e.g. Cheque on its way" helperText="Kept in the audit log" />
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setDueTarget(null)} color="inherit">Cancel</Button>
          <Button variant="contained" disabled={dueMutation.isPending || !newDue || dueReason.trim().length < 3} onClick={() => dueMutation.mutate()}>
            {dueMutation.isPending ? "Saving..." : "Move due date"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Billing identity (seller info on invoices) */}
      <Dialog open={settingsOpen} onClose={() => setSettingsOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Billing identity and payment terms</DialogTitle>
        <DialogContent dividers>
          <Box sx={{ color: "text.secondary", fontSize: "0.875rem", mb: 2 }}>
            Your company's details - printed as the seller at the top of every subscription invoice.
          </Box>
          <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 2 }}>
            {([
              ["companyName", "Company name", true],
              ["addressLine1", "Address line 1", true],
              ["addressLine2", "Address line 2", true],
              ["postalCode", "Postal code", false],
              ["gstNumber", "GST number", false],
              ["email", "Email", false],
              ["phone", "Phone", false],
            ] as [string, string, boolean][]).map(([key, label, full]) => (
              <TextField
                key={key}
                size="small"
                label={label}
                sx={full ? { gridColumn: "1 / -1" } : undefined}
                value={settingsForm[key] || ""}
                onChange={(e) => setSettingsForm((f) => ({ ...f, [key]: e.target.value }))}
              />
            ))}
          </Box>
          <Box sx={{ color: "text.secondary", fontSize: "0.875rem", mt: 3, mb: 2 }}>
            Payment terms for invoices issued from now on (a hospital can have its own, on its overview). Invoices already issued keep theirs.
          </Box>
          <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 2 }}>
            <TextField size="small" type="number" label="Days to pay" value={settingsForm.subscriptionDueDays ?? ""}
              onChange={(e) => setSettingsForm((f) => ({ ...f, subscriptionDueDays: e.target.value }))}
              inputProps={{ min: 0, max: 90 }} helperText="Due this many days after the period starts" />
            <TextField size="small" type="number" label="Grace days" value={settingsForm.subscriptionGraceDays ?? ""}
              onChange={(e) => setSettingsForm((f) => ({ ...f, subscriptionGraceDays: e.target.value }))}
              inputProps={{ min: 0, max: 90 }} helperText="After the due date, before access stops" />
          </Box>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setSettingsOpen(false)} color="inherit">Cancel</Button>
          <Button variant="contained" disabled={settingsMutation.isPending} onClick={() => settingsMutation.mutate()}>
            {settingsMutation.isPending ? "Saving…" : "Save"}
          </Button>
        </DialogActions>
      </Dialog>
    </PageContainer>
  );
}
