import { useQuery } from "@tanstack/react-query";
import { Alert, AlertTitle, Box, CircularProgress, Paper, Stack, Typography } from "@mui/material";
import { VerifiedUserRounded, ReceiptLongRounded } from "@mui/icons-material";
import PageHeader from "@/components/layout/PageHeader";
import PageContainer from "@/components/layout/PageContainer";
import { axiosInstance } from "@/api/axios";
import { getApiErrorMessage } from "@/utils/apiError";
import { BRAND, SEMANTIC, NEUTRAL } from "@/styles/accents";

/**
 * Hospital > Subscription on the hospital's own server (types 2-4).
 *
 * Invoices and payments live in Dolphin's cloud; the server holds only its own
 * copy of the hospital's data, so showing "invoices" here would show stale ones
 * and a Pay button that cannot work. What the server does know is its licence,
 * which the cloud issues by the subscription (paid: renewed; overdue: ends
 * with the grace; suspended: none). So: the licence, and how paying renews it.
 */

interface Health {
  internet: boolean;
  licence: { ok: boolean; validUntil?: string | null; daysLeft?: number; reason?: string };
  updaterDesk?: { available: boolean; lastSeenAt: string | null; ip: string | null };
}

const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "-");

export default function ServerSubscription() {
  const { data, isLoading, error } = useQuery({
    queryKey: ["server-health"],
    queryFn: async () => (await axiosInstance.get("/hospital/server-health")).data.data as Health,
  });

  if (isLoading) {
    return <PageContainer><Box sx={{ display: "flex", justifyContent: "center", py: 8 }}><CircularProgress /></Box></PageContainer>;
  }
  if (error || !data) {
    return <PageContainer><Alert severity="error">{getApiErrorMessage(error)}</Alert></PageContainer>;
  }

  const lic = data.licence;
  const low = lic.ok && (lic.daysLeft ?? 99) <= 7;
  const tone = !lic.ok ? SEMANTIC.danger : low ? SEMANTIC.warning : SEMANTIC.success;
  // How a payment reaches this server: which kind of server it is.
  const renews = data.updaterDesk?.available
    ? "the next time your updater desk runs (it brings the new licence to this server)."
    : data.internet
      ? "by itself within a day - this server collects its licence from Dolphin every day."
      : "when Dolphin support sends you a new licence file to load from the USB stick.";

  return (
    <PageContainer>
      <PageHeader title="Subscription" subtitle="This hospital runs on its own server" />

      <Paper variant="outlined" sx={{ p: 2.5, mb: 2.5, borderRadius: 3, borderTop: `4px solid ${tone}` }}>
        <Stack direction="row" spacing={2} alignItems="center">
          <VerifiedUserRounded sx={{ color: tone, fontSize: 36 }} />
          <Box>
            <Typography variant="overline" sx={{ color: NEUTRAL.muted }}>Server licence</Typography>
            <Typography variant="h6" sx={{ fontWeight: 800 }}>
              {lic.ok ? `Valid until ${when(lic.validUntil)}` : "Not valid"}
            </Typography>
            <Typography variant="body2" sx={{ color: NEUTRAL.muted }}>
              {lic.ok ? `${lic.daysLeft} days left` : "Contact Dolphin support"}
            </Typography>
          </Box>
        </Stack>
      </Paper>

      <Alert severity="info" icon={<ReceiptLongRounded sx={{ color: BRAND.action }} />} sx={{ borderRadius: 3 }}>
        <AlertTitle sx={{ fontWeight: 700 }}>Invoices and payment</AlertTitle>
        Your subscription invoices come from Dolphin. Dolphin sends you a payment link by WhatsApp or email - pay it by card, UPI or net banking - or pay by bank transfer.
        <Box component="span" sx={{ display: "block", mt: 1 }}>
          Once paid, this server's licence renews {renews}
        </Box>
      </Alert>
    </PageContainer>
  );
}
