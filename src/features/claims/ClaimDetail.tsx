import { useState } from "react";
import { getApiErrorMessage, apiErrorText } from "@/utils/apiError";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import dayjs from "dayjs";
import {
  Box, Paper, Typography, Chip, Button, Grid, Stack, Divider, Alert,
  Dialog, DialogTitle, DialogContent, DialogActions, TextField, MenuItem,
} from "@mui/material";
import { ArrowBackRounded, EditRounded, TimelineRounded, ArrowForwardRounded, PaymentsRounded } from "@mui/icons-material";
import { ACCENTS, SEMANTIC, BRAND } from "@/styles/accents";
import { axiosInstance } from "@/api/axios";
import { formatINR } from "@/utils/format";
import { useToast } from "@/providers/ToastContext";
import PageHeader from "@/components/layout/PageHeader";
import DetailSkeleton from "@/components/skeletons/DetailSkeleton";
import ErrorState from "@/components/ErrorState";
import HeartbeatLoader from "@/components/HeartbeatLoader";
import ClaimDocumentsSection from "./ClaimDocumentsSection";
import DiagnosisPanel from "@/components/clinical/DiagnosisPanel";
import { statusMeta, CLAIM_DOC_CATALOG } from "./claimMeta";

/** Statuses in which the payer can pay - mirrors recordSettlement on the server. */
const SETTLEABLE = new Set(["CLAIM_SUBMITTED", "CLAIM_QUERIED", "PARTIALLY_SETTLED"]);

const ACCENT = BRAND.action;

function Field({ label, value }: { label: string; value: any }) {
  return (
    <Box sx={{ py: 0.75 }}>
      <Typography variant="caption" sx={{ color: "text.secondary", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, display: "block" }}>{label}</Typography>
      <Typography variant="body2" sx={{ mt: 0.3 }}>{value ?? "-"}</Typography>
    </Box>
  );
}

export default function ClaimDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [advOpen, setAdvOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [settleOpen, setSettleOpen] = useState(false);

  /**
   * The claims screen admits nurses as well as the desk, but the API only lets
   * the desk (and admins) code a claim - a diagnosis is otherwise a clinician's
   * entry. Reading the role here keeps a nurse from being shown an Add button
   * that would come back 403.
   */
  let userRole = "";
  try {
    const hospitalUserStr = sessionStorage.getItem("hospitalUser");
    if (hospitalUserStr) userRole = JSON.parse(hospitalUserStr).role?.toLowerCase() || "";
  } catch { /* ignore */ }
  const canCode = userRole.includes("reception") || userRole.includes("admin") || userRole.includes("doctor");

  const { data: claim, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["claim", id],
    queryFn: async () => (await axiosInstance.get(`/claims/${id}`)).data.data,
  });

  if (isLoading) return <DetailSkeleton />;
  if (isError || !claim) return <ErrorState message={apiErrorText(error)} onRetry={() => refetch()} />;

  const m = statusMeta(claim.status);
  const settleBlocked = !claim.invoice ? "Link the bill first"
    : SETTLEABLE.has(claim.status) ? null
    : ["SETTLED", "REJECTED", "CLOSED"].includes(claim.status) ? `This claim is ${m.label.toLowerCase()} - no more payments to record`
    : "Submit the claim to the payer first (Advance status → Claim Submitted)";
  const inr = (v: any) => (v != null ? formatINR(Number(v)) : "-");

  return (
    <Box>
      <PageHeader
        title={claim.claimNumber}
        subtitle={`${claim.patientName} · ${claim.uhid}`}
        actions={
          <Stack direction="row" spacing={1}>
            <Button variant="outlined" startIcon={<EditRounded />} onClick={() => navigate(`/reception/claims/${id}/edit`)} sx={{ borderColor: "divider", color: "text.primary" }}>Edit</Button>
            {(claim.allowedTransitions?.length > 0) && (
              <Button variant="contained" startIcon={<ArrowForwardRounded />} onClick={() => setAdvOpen(true)}>Advance status</Button>
            )}
          </Stack>
        }
      />

      <Button startIcon={<ArrowBackRounded />} onClick={() => navigate("/reception/claims")} sx={{ color: "text.secondary", textTransform: "none", mb: 1 }}>Back to claims</Button>

      <Grid container spacing={2}>
        <Grid size={{ xs: 12, md: 8 }} >
          <Paper elevation={0} sx={{ p: 2.5, borderRadius: 3, border: "1px solid", borderColor: "divider", mb: 2 }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, mb: 2 }}>
              <Chip label={m.label} sx={{ bgcolor: `${m.color}22`, color: m.color, fontWeight: 700 }} />
              <Typography variant="body2" sx={{ color: "text.secondary" }}>{claim.payer?.payerName || "No payer set"}{claim.payer?.portalName ? ` · ${claim.payer.portalName}` : ""}</Typography>
            </Box>
            <Grid container>
              <Grid size={{ xs: 12, sm: 6 }} ><Field label="Scheme" value={claim.schemeType} /></Grid>
              <Grid size={{ xs: 12, sm: 6 }} ><Field label="Policy / MAA card #" value={claim.policyOrCardNumber} /></Grid>
              <Grid size={{ xs: 12, sm: 6 }} ><Field label="TPA" value={claim.tpaName} /></Grid>
              <Grid size={{ xs: 12, sm: 6 }} ><Field label="Patient relation" value={claim.patientRelation} /></Grid>
              <Grid size={{ xs: 12, sm: 6 }} ><Field label="Portal reference (CCN)" value={claim.portalReference} /></Grid>
              <Grid size={{ xs: 12, sm: 6 }} ><Field label="Registered" value={claim.registeredAt ? dayjs(claim.registeredAt).format("DD MMM YYYY, hh:mm A") : "-"} /></Grid>
              {claim.dayCase && (
                <Grid size={12} >
                  <Field label="Day-care case" value={`${claim.dayCase.procedureName} · ${dayjs(claim.dayCase.surgeryDate || claim.dayCase.scheduledStart || undefined).format("DD MMM YYYY")}`} />
                </Grid>
              )}
              {claim.remarks && <Grid size={12} ><Field label="Remarks" value={claim.remarks} /></Grid>}
            </Grid>
          </Paper>

          {/*
            The condition the claim is raised for. A claim without a diagnosis
            is not a claim any payer will process, and until now there was
            nowhere to put one - the field simply did not exist on the record.
            Placed above Financials deliberately: what was treated comes before
            what it cost.
          */}
          <Paper elevation={0} sx={{ p: 2.5, borderRadius: 3, border: "1px solid", borderColor: "divider", mb: 2 }}>
            <DiagnosisPanel
              encounter={{ encounterType: "CLAIM", claimId: id! }}
              readOnly={!canCode}
              label="Diagnosis on this claim"
            />
          </Paper>

          <Paper elevation={0} sx={{ p: 2.5, borderRadius: 3, border: "1px solid", borderColor: "divider" }}>
            <Box sx={{ display: "flex", alignItems: "center", mb: 1.5, flexWrap: "wrap", gap: 1 }}>
              <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>Financials</Typography>
              <Box sx={{ flex: 1 }} />
              <Button size="small" onClick={() => setLinkOpen(true)} sx={{ textTransform: "none", color: ACCENT }}>
                {claim.invoice ? `Bill: ${claim.invoice.invoiceNumber}` : "Link bill"}
              </Button>
              {/* A settlement is booked against the bill, so it needs one linked (an IPD claim gets the discharge bill at discharge),
                  and the payer can only pay a claim that was sent to it - the same statuses the server accepts. The span carries
                  the hint, since a disabled button shows no tooltip of its own. */}
              <span title={settleBlocked ?? undefined}>
                <Button size="small" variant="outlined" startIcon={<PaymentsRounded fontSize="small" />} onClick={() => setSettleOpen(true)} disabled={!!settleBlocked} sx={{ borderColor: "divider", color: "text.primary" }}>
                  Record settlement
                </Button>
              </span>
            </Box>
            {/* Reconciliation - what the payer owes vs what the patient must cover. */}
            <Grid container spacing={1.5} sx={{ mb: 1 }}>
              {[
                // Not "Billed": this is finalClaimedAmount, falling back to the
                // linked bill's net until a figure has been formally claimed. The
                // reports use finalClaimedAmount alone, so the same word meant two
                // different numbers across the module.
                ["Claim value", claim.reconciliation?.billed, BRAND.action],
                ["Approved", claim.reconciliation?.approved, SEMANTIC.info],
                ["Settled", claim.reconciliation?.settled, SEMANTIC.success],
                ["Patient pays", claim.reconciliation?.patientResponsibility, SEMANTIC.danger],
                ["Payer balance", claim.reconciliation?.balanceFromPayer, SEMANTIC.warning],
                // Insurer deductions - shown once any was recorded. TDS and write-offs
                // are settled on the bill without being cash or patient dues; a
                // disallowed amount passed to the patient is inside "Patient pays".
                ...(Number(claim.reconciliation?.tds) > 0 ? [["TDS deducted", claim.reconciliation?.tds, SEMANTIC.info]] : []),
                ...(Number(claim.reconciliation?.writeOff) > 0 ? [["Written off", claim.reconciliation?.writeOff, SEMANTIC.warning]] : []),
                ...(Number(claim.reconciliation?.disallowed) > 0 ? [["Disallowed to patient", claim.reconciliation?.disallowed, SEMANTIC.danger]] : []),
              ].map(([label, val, color]) => (
                <Grid size={{ xs: 6, sm: 4 }} key={label as string}>
                  <Typography variant="caption" sx={{ color: "text.secondary", display: "block" }}>{label as string}</Typography>
                  <Typography variant="body1" sx={{ fontWeight: 800, color: color as string }}>{inr(val)}</Typography>
                </Grid>
              ))}
            </Grid>
            <Divider sx={{ my: 1.5 }} />
            <Grid container spacing={1}>
              {[
                ["Estimated cost", claim.estimatedCost],
                ["Pre-auth requested", claim.preAuthRequestedAmount],
                ["Pre-auth approved", claim.preAuthApprovedAmount],
                ["Final claimed", claim.finalClaimedAmount],
                ["Room rent limit / day", claim.roomRentLimit],
                ["Sum insured", claim.sumInsured],
              ].map(([label, val]) => (
                <Grid size={{ xs: 6, sm: 3 }} key={label as string}>
                  <Typography variant="caption" sx={{ color: "text.secondary", display: "block" }}>{label as string}</Typography>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>{inr(val)}</Typography>
                </Grid>
              ))}
            </Grid>
            {/* The room against the policy's room-rent limit (server: claims/roomEligibility). */}
            {claim.roomEligibility && (
              claim.roomEligibility.over > 0 ? (
                <Alert severity="warning" sx={{ mt: 1.5 }}>
                  The room{claim.roomEligibility.roomClassName ? ` (${claim.roomEligibility.roomClassName})` : ""} is {inr(claim.roomEligibility.rent)} a day,
                  {" "}{inr(claim.roomEligibility.over)} over the policy's limit of {inr(claim.roomEligibility.limit)}. The insurer may cut the
                  whole claim in the same proportion - offer a room within the limit, or tell the patient before it is billed.
                </Alert>
              ) : (
                <Alert severity="success" sx={{ mt: 1.5 }}>
                  The room ({inr(claim.roomEligibility.rent)} a day) is within the policy's limit of {inr(claim.roomEligibility.limit)}.
                </Alert>
              )
            )}
            {/* The case's latest figure against the policy's cover: the linked bill once
                there is one, else the amount claimed, asked for, or estimated. */}
            {(() => {
              if (claim.sumInsured == null) return null;
              const cover = Number(claim.sumInsured);
              const [label, raw] = claim.invoice ? ["The linked bill", claim.invoice.netAmount]
                : claim.finalClaimedAmount != null ? ["The amount claimed", claim.finalClaimedAmount]
                : claim.preAuthRequestedAmount != null ? ["The pre-auth asked for", claim.preAuthRequestedAmount]
                : ["The estimated cost", claim.estimatedCost];
              if (raw == null) return null;
              const figure = Number(raw);
              return figure > cover ? (
                <Alert severity="warning" sx={{ mt: 1.5 }}>
                  {label} ({inr(figure)}) is {inr(figure - cover)} over the sum insured of {inr(cover)}. The payer will not pay past the
                  cover - tell the patient what they will owe, or take an advance for it.
                </Alert>
              ) : (
                <Alert severity="success" sx={{ mt: 1.5 }}>
                  {label} ({inr(figure)}) is within the sum insured of {inr(cover)}.
                </Alert>
              );
            })()}
          </Paper>
        </Grid>

        <Grid size={{ xs: 12, md: 4 }} >
          <Paper elevation={0} sx={{ p: 2.5, borderRadius: 3, border: "1px solid", borderColor: "divider" }}>
            <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 2, display: "flex", alignItems: "center", gap: 1 }}><TimelineRounded fontSize="small" sx={{ color: ACCENT }} /> Timeline</Typography>
            <Stack spacing={0}>
              {(claim.events || []).map((e: any, i: number) => {
                const em = statusMeta(e.toStatus);
                return (
                  <Box key={e.claimEventId} sx={{ display: "flex", gap: 1.5, pb: i === claim.events.length - 1 ? 0 : 2 }}>
                    <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                      <Box sx={{ width: 10, height: 10, borderRadius: "50%", bgcolor: em.color, mt: 0.5 }} />
                      {i !== claim.events.length - 1 && <Box sx={{ flex: 1, width: 2, bgcolor: "divider", my: 0.5 }} />}
                    </Box>
                    <Box sx={{ pb: 1 }}>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>{em.label}</Typography>
                      {e.note && <Typography variant="caption" sx={{ color: "text.secondary", display: "block" }}>{e.note}</Typography>}
                      <Typography variant="caption" sx={{ color: "text.disabled" }}>{dayjs(e.createdAt).format("DD MMM, hh:mm A")} · {e.actorName}</Typography>
                    </Box>
                  </Box>
                );
              })}
            </Stack>
          </Paper>
        </Grid>
      </Grid>

      <ClaimDocumentsSection claimId={id!} />

      <LinkInvoiceDialog open={linkOpen} onClose={() => setLinkOpen(false)} claimId={id!} currentInvoiceId={claim.invoiceId || ""} onDone={() => { setLinkOpen(false); refetch(); }} />
      <RecordSettlementDialog open={settleOpen} onClose={() => setSettleOpen(false)} claimId={id!} onDone={() => { setSettleOpen(false); refetch(); }} />

      <AdvanceStatusDialog
        open={advOpen}
        onClose={() => setAdvOpen(false)}
        options={claim.allowedTransitions || []}
        onDone={() => { setAdvOpen(false); refetch(); }}
        claimId={id!}
        claim={claim}
      />
    </Box>
  );
}

/** The amounts the status dialog prefills from. */
interface ClaimAmounts {
  preAuthApprovedAmount?: string | number | null;
  preAuthRequestedAmount?: string | number | null;
  finalClaimedAmount?: string | number | null;
  invoice?: { netAmount?: string | number | null } | null;
}

function AdvanceStatusDialog({ open, onClose, options, onDone, claimId, claim }: { open: boolean; onClose: () => void; options: string[]; onDone: () => void; claimId: string; claim: ClaimAmounts }) {
  const toast = useToast();
  const [toStatus, setToStatus] = useState("");
  const [note, setNote] = useState("");
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);
  // Approval records what the payer approved; submission records what is claimed.
  const amountLabel = toStatus === "PREAUTH_APPROVED" ? "Amount approved by the payer (₹)" : toStatus === "CLAIM_SUBMITTED" ? "Final amount claimed (₹)" : "";
  const pickStatus = (v: string) => {
    setToStatus(v);
    const prefill = v === "PREAUTH_APPROVED" ? (claim?.preAuthApprovedAmount ?? claim?.preAuthRequestedAmount)
      : v === "CLAIM_SUBMITTED" ? (claim?.finalClaimedAmount ?? claim?.invoice?.netAmount) : null;
    setAmount(prefill != null ? String(Number(prefill)) : "");
  };
  // Pre-auth papers still missing: a warning, not a block (some payers take them later).
  const { data: docs = [] } = useQuery({
    queryKey: ["claim-docs", claimId],
    queryFn: async () => (await axiosInstance.get(`/claims/${claimId}/documents`)).data.data as { docType: string }[],
    enabled: open && toStatus === "PREAUTH_SUBMITTED",
  });
  const missingDocs = toStatus === "PREAUTH_SUBMITTED"
    ? CLAIM_DOC_CATALOG.filter((d) => d.stage === "PREAUTH" && d.required && !docs.some((x) => x.docType === d.code)).map((d) => d.label)
    : [];
  const submit = async () => {
    if (!toStatus) { toast.error("Pick a status"); return; }
    if (amountLabel && !(Number(amount) > 0)) { toast.error(`Enter the ${toStatus === "PREAUTH_APPROVED" ? "approved" : "claimed"} amount`); return; }
    setSaving(true);
    try {
      await axiosInstance.post(`/claims/${claimId}/transition`, { toStatus, note: note || undefined, ...(amountLabel ? { amount: Number(amount) } : {}) });
      toast.success("Status updated");
      setToStatus(""); setNote(""); setAmount("");
      onDone();
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Failed to update status"));
    } finally { setSaving(false); }
  };
  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Advance claim status</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <TextField select label="Move to" value={toStatus} onChange={(e) => pickStatus(e.target.value)} fullWidth>
            {options.map((s) => <MenuItem key={s} value={s}>{statusMeta(s).label}</MenuItem>)}
          </TextField>
          {amountLabel && (
            <TextField label={amountLabel} type="number" value={amount} onChange={(e) => setAmount(e.target.value)} fullWidth required />
          )}
          {missingDocs.length > 0 && (
            <Alert severity="warning">Required pre-auth papers not uploaded yet: {missingDocs.join(", ")}. The payer may query the pre-auth without them.</Alert>
          )}
          <TextField label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} fullWidth multiline rows={2} placeholder="e.g. Pre-auth approved for ₹40,000; query on discharge summary…" />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button color="inherit" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button variant="contained" onClick={submit} disabled={saving} startIcon={saving ? <HeartbeatLoader size={22} /> : undefined} sx={{ bgcolor: ACCENT }}>Update</Button>
      </DialogActions>
    </Dialog>
  );
}

function LinkInvoiceDialog({ open, onClose, claimId, currentInvoiceId, onDone }: { open: boolean; onClose: () => void; claimId: string; currentInvoiceId: string; onDone: () => void }) {
  const toast = useToast();
  const [invoiceId, setInvoiceId] = useState(currentInvoiceId);
  const [saving, setSaving] = useState(false);
  const { data: invoices = [] } = useQuery({
    queryKey: ["claim-invoices", claimId],
    queryFn: async () => (await axiosInstance.get(`/claims/${claimId}/invoices`)).data.data as any[],
    enabled: open,
  });
  const save = async () => {
    setSaving(true);
    try {
      await axiosInstance.put(`/claims/${claimId}`, { invoiceId: invoiceId || null });
      toast.success(invoiceId ? "Bill linked" : "Bill unlinked");
      onDone();
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Failed to link bill"));
    } finally { setSaving(false); }
  };
  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Link hospital bill</DialogTitle>
      <DialogContent>
        <TextField select label="Invoice" value={invoiceId} onChange={(e) => setInvoiceId(e.target.value)} fullWidth sx={{ mt: 1 }}>
          <MenuItem value="">- Not linked -</MenuItem>
          {invoices.map((i) => (
            <MenuItem key={i.invoiceId} value={i.invoiceId}>{i.invoiceNumber} · {formatINR(Number(i.netAmount))} · {dayjs(i.invoiceDate).format("DD MMM YYYY")}</MenuItem>
          ))}
        </TextField>
        {invoices.length === 0 && <Typography variant="caption" sx={{ color: "text.secondary", mt: 1, display: "block" }}>No bills found for this patient yet.</Typography>}
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button color="inherit" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button variant="contained" onClick={save} disabled={saving} sx={{ bgcolor: ACCENT }}>Save</Button>
      </DialogActions>
    </Dialog>
  );
}

function RecordSettlementDialog({ open, onClose, claimId, onDone }: { open: boolean; onClose: () => void; claimId: string; onDone: () => void }) {
  const toast = useToast();
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [methodId, setMethodId] = useState("");
  const [reference, setReference] = useState("");
  // Insurer deductions, each with its reason.
  const [tds, setTds] = useState(""); const [tdsReason, setTdsReason] = useState("");
  const [writeOff, setWriteOff] = useState(""); const [writeOffReason, setWriteOffReason] = useState("");
  const [disallowed, setDisallowed] = useState(""); const [disallowedReason, setDisallowedReason] = useState("");
  const [disallowedTo, setDisallowedTo] = useState<"PATIENT" | "WRITE_OFF">("PATIENT");
  const [saving, setSaving] = useState(false);
  const { data: methods = [] } = useQuery<{ paymentMethodId: number; methodName: string }[]>({
    queryKey: ["billing-lookups-methods"],
    queryFn: async () => (await axiosInstance.get("/reception/billing/lookups")).data?.data?.methods ?? [],
    enabled: open,
  });
  const submit = async () => {
    const n = (v: string) => (Number(v) > 0 ? Number(v) : 0);
    if (n(amount) + n(tds) + n(writeOff) + n(disallowed) <= 0) { toast.error("Enter a settlement amount"); return; }
    for (const [v, r, label] of [[tds, tdsReason, "TDS"], [writeOff, writeOffReason, "write-off"], [disallowed, disallowedReason, "disallowed amount"]]) {
      if (n(v) > 0 && !r.trim()) { toast.error(`Give a reason for the ${label}`); return; }
    }
    setSaving(true);
    try {
      await axiosInstance.post(`/claims/${claimId}/settlement`, {
        amount: n(amount), note: note || undefined,
        paymentMethodId: methodId === "" ? null : Number(methodId), referenceNumber: reference.trim() || null,
        tds: n(tds) > 0 ? { amount: n(tds), reason: tdsReason.trim() } : null,
        writeOff: n(writeOff) > 0 ? { amount: n(writeOff), reason: writeOffReason.trim() } : null,
        disallowed: n(disallowed) > 0 ? { amount: n(disallowed), reason: disallowedReason.trim(), to: disallowedTo } : null,
      });
      toast.success("Settlement recorded");
      setAmount(""); setNote(""); setMethodId(""); setReference("");
      setTds(""); setTdsReason(""); setWriteOff(""); setWriteOffReason(""); setDisallowed(""); setDisallowedReason(""); setDisallowedTo("PATIENT");
      onDone();
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Failed to record settlement"));
    } finally { setSaving(false); }
  };
  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Record payer settlement</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <TextField label="Amount received (₹)" type="number" value={amount} onChange={(e) => setAmount(e.target.value)} fullWidth autoFocus />
          <TextField select label="Received by (optional)" value={methodId} onChange={(e) => setMethodId(e.target.value)} fullWidth>
            <MenuItem value="">- Not recorded -</MenuItem>
            {methods.map((m) => <MenuItem key={m.paymentMethodId} value={String(m.paymentMethodId)}>{m.methodName}</MenuItem>)}
          </TextField>
          <TextField label="UTR / reference (optional)" value={reference} onChange={(e) => setReference(e.target.value)} fullWidth inputProps={{ maxLength: 80 }} />
          <Divider />
          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>Deductions by the payer (optional)</Typography>
          <Stack direction="row" spacing={1}>
            <TextField label="TDS deducted (₹)" type="number" value={tds} onChange={(e) => setTds(e.target.value)} sx={{ width: 150 }} />
            <TextField label="Reason" value={tdsReason} onChange={(e) => setTdsReason(e.target.value)} fullWidth inputProps={{ maxLength: 200 }} placeholder="e.g. section 194J" />
          </Stack>
          <Stack direction="row" spacing={1}>
            <TextField label="Disallowed (₹)" type="number" value={disallowed} onChange={(e) => setDisallowed(e.target.value)} sx={{ width: 150 }} />
            <TextField label="Reason" value={disallowedReason} onChange={(e) => setDisallowedReason(e.target.value)} fullWidth inputProps={{ maxLength: 200 }} placeholder="e.g. consumables not payable" />
          </Stack>
          {Number(disallowed) > 0 && (
            <TextField select label="Disallowed amount" value={disallowedTo} onChange={(e) => setDisallowedTo(e.target.value as "PATIENT" | "WRITE_OFF")} fullWidth>
              <MenuItem value="PATIENT">Passed to the patient (stays on the bill to collect)</MenuItem>
              <MenuItem value="WRITE_OFF">Written off by the hospital</MenuItem>
            </TextField>
          )}
          <Stack direction="row" spacing={1}>
            <TextField label="Write-off (₹)" type="number" value={writeOff} onChange={(e) => setWriteOff(e.target.value)} sx={{ width: 150 }} />
            <TextField label="Reason" value={writeOffReason} onChange={(e) => setWriteOffReason(e.target.value)} fullWidth inputProps={{ maxLength: 200 }} />
          </Stack>
          <TextField label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} fullWidth multiline rows={2} placeholder="e.g. part settlement" />
          <Typography variant="caption" sx={{ color: "text.secondary" }}>Recorded against the linked bill. TDS and write-offs settle the bill but are not cash and not patient dues; a disallowed amount passed to the patient stays on the bill. The claim moves to (Partially) Settled automatically.</Typography>
        </Stack>
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button color="inherit" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button variant="contained" onClick={submit} disabled={saving} startIcon={saving ? <HeartbeatLoader size={22} /> : <PaymentsRounded />} sx={{ bgcolor: ACCENT }}>Record</Button>
      </DialogActions>
    </Dialog>
  );
}
