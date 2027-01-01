import { useState, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Box, Paper, Stack, Typography, Button, CircularProgress, Alert, AlertTitle,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow,
} from "@mui/material";
import {
  OpenInNewRounded, WorkspacePremiumRounded, ReceiptLongRounded, CheckCircleRounded,
  CreditCardRounded, AccountBalanceRounded,
} from "@mui/icons-material";
import PageHeader from "@/components/layout/PageHeader";
import PageContainer from "@/components/layout/PageContainer";
import { axiosInstance } from "@/api/axios";
import { getApiErrorMessage } from "@/utils/apiError";
import { usePrintWindow } from "@/utils/usePrintWindow";
import { getSiteMode } from "@/api/siteMode";
import ServerSubscription from "./ServerSubscription";
import { useToast } from "@/providers/ToastContext";
import SoftChip from "@/components/SoftChip";
import { formatINR } from "@/utils/format";
import { BRAND, SEMANTIC, NEUTRAL, alpha } from "@/styles/accents";

/**
 * What this hospital owes, and how to pay it.
 *
 * Before this screen the billing system was visible only to the platform, so a
 * tenant's first signal that payment was due was a 403 at login - for an
 * invoice they had never been shown, of an amount they had never seen. The
 * money could move (Razorpay emails a link) but nobody could go and look.
 */

type Health = "NO_PLAN" | "CURRENT" | "DUE" | "OVERDUE" | "SUSPENDED";

interface Invoice {
  subscriptionInvoiceId: string;
  invoiceNumber: string;
  planName: string;
  periodStart: string;
  periodEnd: string;
  amount: number;
  status: string;
  dueDate: string;
  paidAt: string | null;
  paymentLinkUrl: string | null;
  isOverdue: boolean;
}
interface Subscription {
  plan: { name: string; price: number | null } | null;
  billingCycle: string;
  health: Health;
  outstanding: number;
  unpaidCount: number;
  suspendsOn: string | null;
  daysUntilSuspended: number | null;
  graceDays: number;
  invoices: Invoice[];
}

const money = (n: number) => formatINR(n, 0);
const day = (s: string) => new Date(s).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const period = (a: string, b: string) =>
  `${new Date(a).toLocaleDateString(undefined, { day: "numeric", month: "short" })} – ${day(b)}`;

/** What the banner says, in the tenant's terms rather than the system's. */
function headline(d: Subscription): { severity: "success" | "info" | "warning" | "error"; title: string; body: string } | null {
  switch (d.health) {
    case "NO_PLAN":
      return { severity: "info", title: "No plan assigned", body: "Your provider has not put this hospital on a subscription plan, so nothing is being invoiced." };
    case "CURRENT":
      return null;
    case "DUE":
      return {
        severity: "info",
        title: `${money(d.outstanding)} due`,
        body: `${d.unpaidCount} invoice${d.unpaidCount === 1 ? "" : "s"} awaiting payment. Access continues as normal.`,
      };
    case "OVERDUE":
      return {
        severity: "warning",
        title: `${money(d.outstanding)} overdue`,
        body: d.daysUntilSuspended != null && d.daysUntilSuspended > 0
          ? `Access will be suspended in ${d.daysUntilSuspended} day${d.daysUntilSuspended === 1 ? "" : "s"} if this is not paid.`
          : "Access will be suspended shortly if this is not paid.",
      };
    case "SUSPENDED":
      return {
        severity: "error",
        title: "Access suspended",
        body: `${money(d.outstanding)} is outstanding. Paying it restores access for everyone at this hospital immediately.`,
      };
  }
}

/** The chip beside the plan name and the stripe along the top of its card. */
const STATUS: Record<Health, { label: string; color: string }> = {
  NO_PLAN: { label: "No plan", color: NEUTRAL.muted },
  CURRENT: { label: "Active", color: SEMANTIC.success },
  DUE: { label: "Payment due", color: SEMANTIC.info },
  OVERDUE: { label: "Overdue", color: SEMANTIC.warning },
  SUSPENDED: { label: "Suspended", color: SEMANTIC.danger },
};

const card = { border: `1px solid ${NEUTRAL.line}`, boxShadow: "none", borderRadius: 3 } as const;
const label = { fontSize: "0.75rem", fontWeight: 700, color: NEUTRAL.muted, textTransform: "uppercase", letterSpacing: "0.04em" } as const;

function PayWay({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <Stack direction="row" spacing={1.5}>
      <Box sx={{
        width: 36, height: 36, borderRadius: 2, flexShrink: 0, display: "grid", placeItems: "center",
        bgcolor: alpha(BRAND.action, 0.08), color: BRAND.action,
      }}>
        {icon}
      </Box>
      <Box>
        <Typography variant="body2" sx={{ fontWeight: 700 }}>{title}</Typography>
        <Typography variant="body2" sx={{ color: NEUTRAL.textSecondary }}>{children}</Typography>
      </Box>
    </Stack>
  );
}

export default function MySubscription() {
  const toast = useToast();
  const openPrint = usePrintWindow();
  const qc = useQueryClient();
  const [opening, setOpening] = useState<string | null>(null);

  // On the hospital's own server the invoices are not here (they live in the
  // cloud): that page shows the licence instead (ServerSubscription).
  const site = useQuery({ queryKey: ["site-mode"], queryFn: getSiteMode, staleTime: Infinity });
  const onServer = site.data === "server";
  const { data, isLoading, error } = useQuery<Subscription>({
    queryKey: ["my-subscription"],
    queryFn: async () => (await axiosInstance.get("/hospital/subscription")).data.data,
    enabled: site.isFetched && !onServer,
  });

  const pay = useMutation({
    mutationFn: async (id: string) =>
      (await axiosInstance.post(`/hospital/subscription/invoices/${id}/link`)).data,
    onSuccess: (res) => {
      const url = res?.data?.url;
      if (!url) { toast.error("No payment link came back. Contact your provider."); return; }
      // A new tab, not a redirect: losing the page you were on to a payment
      // provider is how people end up unsure whether they paid.
      window.open(url, "_blank", "noopener");
      qc.invalidateQueries({ queryKey: ["my-subscription"] });
    },
    onError: (e) => toast.error(getApiErrorMessage(e, "Could not start the payment.")),
    onSettled: () => setOpening(null),
  });
  // Paid on Razorpay but still showing unpaid (the confirmation did not reach
  // us): ask Razorpay directly, and record it if it was paid.
  const check = useMutation({
    mutationFn: async (id: string) =>
      (await axiosInstance.post(`/hospital/subscription/invoices/${id}/check`)).data.data as { state: string },
    onSuccess: (r) => {
      if (r.state === "NOT_PAID") toast.info("Razorpay has no payment for this invoice yet. If you just paid, try again in a minute.");
      else toast.success("Payment found - this invoice is now paid");
      qc.invalidateQueries({ queryKey: ["my-subscription"] });
    },
    onError: (e) => toast.error(getApiErrorMessage(e, "Could not check the payment.")),
  });

  if (onServer) return <ServerSubscription />;
  if (!site.isFetched || isLoading) {
    return <PageContainer><Box sx={{ display: "flex", justifyContent: "center", py: 8 }}><CircularProgress /></Box></PageContainer>;
  }
  if (error || !data) {
    return <PageContainer><Alert severity="error">{getApiErrorMessage(error)}</Alert></PageContainer>;
  }

  const note = headline(data);
  const status = STATUS[data.health];
  const annual = data.billingCycle === "ANNUAL";
  // The oldest unpaid invoice is the one the big button pays; the rest are in the table.
  const nextUnpaid = data.invoices
    .filter((i) => i.status === "UNPAID")
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
  const startPay = (id: string) => { setOpening(id); pay.mutate(id); };

  return (
    <PageContainer>
      <PageHeader title="Subscription" subtitle="Your plan, invoices and payments" />

      {note && (
        <Alert severity={note.severity} sx={{ mb: 2.5 }}>
          <AlertTitle>{note.title}</AlertTitle>
          {note.body}
          {data.suspendsOn && data.health !== "SUSPENDED" && (
            <Typography variant="caption" sx={{ display: "block", mt: 0.5 }}>
              Suspension date: {day(data.suspendsOn)} ({data.graceDays} days after the due date).
            </Typography>
          )}
        </Alert>
      )}

      <Paper sx={{ ...card, mb: 2.5, overflow: "hidden" }}>
        <Box sx={{ height: 4, bgcolor: status.color }} />
        <Stack direction="row" alignItems="center" spacing={3} sx={{ p: 3 }} flexWrap="wrap" useFlexGap>
          <Box sx={{
            width: 56, height: 56, borderRadius: 2.5, flexShrink: 0, display: "grid", placeItems: "center",
            bgcolor: alpha(BRAND.action, 0.1), color: BRAND.action,
          }}>
            <WorkspacePremiumRounded sx={{ fontSize: 30 }} />
          </Box>

          <Box sx={{ flex: 1, minWidth: 220 }}>
            <Typography sx={label}>Current plan</Typography>
            <Stack direction="row" alignItems="center" spacing={1.25} sx={{ mt: 0.25 }}>
              <Typography sx={{ fontWeight: 800, fontSize: "1.5rem", letterSpacing: "-0.01em", lineHeight: 1.2 }}>
                {data.plan?.name ?? "No plan"}
              </Typography>
              <SoftChip label={status.label} color={status.color} bg={alpha(status.color, 0.12)} />
            </Stack>
            <Typography variant="body2" sx={{ color: NEUTRAL.textSecondary, mt: 0.5 }}>
              {data.plan?.price != null
                ? <><b style={{ color: NEUTRAL.textPrimary }}>{money(data.plan.price)}</b> {annual ? "a year, billed annually" : "a month, billed monthly"}</>
                : annual ? "Billed annually" : "Billed monthly"}
            </Typography>
          </Box>

          <Box sx={{ pl: 3, borderLeft: `1px solid ${NEUTRAL.line}`, minWidth: 200 }}>
            <Typography sx={label}>Outstanding</Typography>
            <Typography sx={{
              fontWeight: 800, fontSize: "1.5rem", lineHeight: 1.2, mt: 0.25, fontVariantNumeric: "tabular-nums",
              color: data.outstanding > 0 ? SEMANTIC.dangerDark : NEUTRAL.textPrimary,
            }}>
              {money(data.outstanding)}
            </Typography>
            {nextUnpaid ? (
              <Typography variant="body2" sx={{ color: nextUnpaid.isOverdue ? SEMANTIC.dangerDark : NEUTRAL.textSecondary, mt: 0.5 }}>
                {nextUnpaid.isOverdue ? "Was due" : "Due"} {day(nextUnpaid.dueDate)}
              </Typography>
            ) : (
              <Stack direction="row" alignItems="center" spacing={0.5} sx={{ mt: 0.5, color: SEMANTIC.successDark }}>
                <CheckCircleRounded sx={{ fontSize: 16 }} />
                <Typography variant="body2" sx={{ fontWeight: 600 }}>All paid up</Typography>
              </Stack>
            )}
          </Box>

          {nextUnpaid && (
            <Button
              variant="contained"
              size="large"
              endIcon={<OpenInNewRounded />}
              disabled={pay.isPending}
              onClick={() => startPay(nextUnpaid.subscriptionInvoiceId)}
            >
              {opening === nextUnpaid.subscriptionInvoiceId && pay.isPending ? "Opening…" : `Pay ${money(nextUnpaid.amount)}`}
            </Button>
          )}
        </Stack>
      </Paper>

      <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 320px", gap: 2.5, alignItems: "start" }}>
      <Paper sx={{ ...card, overflow: "hidden" }}>
        <Stack direction="row" alignItems="center" spacing={1} sx={{ px: 2.5, py: 2, borderBottom: `1px solid ${NEUTRAL.line}` }}>
          <ReceiptLongRounded sx={{ fontSize: 20, color: NEUTRAL.muted }} />
          <Typography sx={{ fontWeight: 700 }}>Invoices</Typography>
          {data.invoices.length > 0 && (
            <Typography variant="body2" sx={{ color: NEUTRAL.muted }}>· {data.invoices.length}</Typography>
          )}
        </Stack>
        {data.invoices.length === 0 ? (
          <Stack alignItems="center" spacing={1} sx={{ py: 6, px: 3, textAlign: "center" }}>
            <Box sx={{ width: 48, height: 48, borderRadius: "50%", display: "grid", placeItems: "center", bgcolor: NEUTRAL.subtle }}>
              <ReceiptLongRounded sx={{ color: NEUTRAL.muted }} />
            </Box>
            <Typography sx={{ fontWeight: 700 }}>No invoices yet</Typography>
            <Typography variant="body2" sx={{ color: NEUTRAL.muted, maxWidth: 360 }}>
              Your invoices will show here when your provider raises them. You can pay each one from this page.
            </Typography>
          </Stack>
        ) : (
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Invoice</TableCell>
                  <TableCell>Period</TableCell>
                  <TableCell>Due</TableCell>
                  <TableCell align="right">Amount</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell align="right">&nbsp;</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {data.invoices.map((inv) => {
                  const unpaid = inv.status === "UNPAID";
                  return (
                    <TableRow key={inv.subscriptionInvoiceId} hover>
                      <TableCell sx={{ fontWeight: 600, whiteSpace: "nowrap" }}>{inv.invoiceNumber}</TableCell>
                      <TableCell sx={{ color: NEUTRAL.muted, whiteSpace: "nowrap" }}>
                        {period(inv.periodStart, inv.periodEnd)}
                      </TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap", color: inv.isOverdue ? SEMANTIC.danger : "text.primary" }}>
                        {day(inv.dueDate)}
                      </TableCell>
                      <TableCell align="right" sx={{ fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>
                        {money(inv.amount)}
                      </TableCell>
                      <TableCell>
                        <SoftChip
                          label={inv.status === "PAID" ? "Paid" : inv.isOverdue ? "Overdue" : "Unpaid"}
                          color={inv.status === "PAID" ? SEMANTIC.success : inv.isOverdue ? SEMANTIC.danger : SEMANTIC.warning}
                          bg={alpha(inv.status === "PAID" ? SEMANTIC.success : inv.isOverdue ? SEMANTIC.danger : SEMANTIC.warning, 0.12)}
                        />
                      </TableCell>
                      <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                        {/* The A4 invoice in a new tab; the browser's print dialog saves it as PDF. */}
                        <Button
                          size="small"
                          startIcon={<ReceiptLongRounded sx={{ fontSize: 16 }} />}
                          onClick={() => openPrint(`/hospital/subscription/invoices/${inv.subscriptionInvoiceId}/print`)}
                          sx={{ mr: 1 }}
                        >
                          View / Download
                        </Button>
                        {unpaid && (
                          <Button
                            size="small"
                            variant={inv.isOverdue ? "contained" : "outlined"}
                            endIcon={<OpenInNewRounded sx={{ fontSize: 16 }} />}
                            disabled={pay.isPending}
                            onClick={() => startPay(inv.subscriptionInvoiceId)}
                          >
                            {opening === inv.subscriptionInvoiceId && pay.isPending ? "Opening…" : "Pay now"}
                          </Button>
                        )}
                        {unpaid && inv.paymentLinkUrl && (
                          <Button size="small" disabled={check.isPending} onClick={() => check.mutate(inv.subscriptionInvoiceId)} sx={{ ml: 1 }}>
                            {check.isPending && check.variables === inv.subscriptionInvoiceId ? "Checking…" : "I've paid - check"}
                          </Button>
                        )}
                        {inv.paidAt && (
                          <Typography variant="caption" sx={{ color: NEUTRAL.muted, whiteSpace: "nowrap" }}>
                            {day(inv.paidAt)}
                          </Typography>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Paper>

      <Paper sx={{ ...card, p: 2.5 }}>
        <Typography sx={{ fontWeight: 700, mb: 2 }}>How to pay</Typography>
        <Stack spacing={2}>
          <PayWay icon={<CreditCardRounded sx={{ fontSize: 20 }} />} title="Pay online">
            Press Pay on an invoice. Razorpay opens in a new tab for card, UPI or net banking.
          </PayWay>
          <PayWay icon={<AccountBalanceRounded sx={{ fontSize: 20 }} />} title="Bank transfer">
            If online payment is not switched on, pay by bank transfer. Your provider records it against the invoice.
          </PayWay>
        </Stack>
        {data.graceDays > 0 && (
          <Typography variant="caption" sx={{ display: "block", color: NEUTRAL.muted, mt: 2, pt: 2, borderTop: `1px solid ${NEUTRAL.line}` }}>
            Access continues for {data.graceDays} days after an invoice's due date.
          </Typography>
        )}
      </Paper>
      </Box>
    </PageContainer>
  );
}
