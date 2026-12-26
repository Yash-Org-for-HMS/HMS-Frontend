import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert, Box, Button, Chip, List, ListItemButton, ListItemText, Paper, Stack, ToggleButton, ToggleButtonGroup, Typography,
} from "@mui/material";
import { CheckCircleRounded, ErrorOutlineRounded, RadioButtonUncheckedRounded, OpenInNewRounded, UploadFileRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import PageHeader from "@/components/layout/PageHeader";
import ErrorState from "@/components/ErrorState";
import { apiErrorText } from "@/utils/apiError";
import { SEMANTIC } from "@/styles/accents";
import ListGrid from "./ListGrid";
import { NewLoginsPanel, type NewLogin } from "./NewLogins";

/**
 * The Setup Center (Dec 2026): everything a hospital needs before its first
 * patient, step by step in the order it is set up, each with where it stands
 * (counts, and the gaps that would block billing) and its lists as grids to
 * type or paste many rows into at once. Replaces filling the Excel workbook;
 * a workbook already filled can still be uploaded.
 *
 * Existing rows are changed on each list's own screen (linked from its step);
 * prices for many rows at once in the Price Book.
 */

type Status = { key: string; counts: { label: string; value: number }[]; gaps: string[]; notes?: string[]; state: "done" | "partly" | "empty" };
type SheetInfo = { key: string; title: string; notes: string[]; allowed: boolean; module: string | null };
type Step = { key: string; title: string; what: string; links: { label: string; to: string }[]; sheets: string[] };

const STEPS: Step[] = [
  { key: "hospital", title: "Hospital & branches", what: "Name, address, registration and logo, and the branches.",
    links: [{ label: "Organisation profile", to: "/hospital/profile" }, { label: "Branches", to: "/hospital/branches" }], sheets: [] },
  { key: "departments", title: "Departments", what: "Clinical and other departments at each branch.",
    links: [{ label: "Departments", to: "/hospital/departments" }], sheets: ["departments"] },
  { key: "facility", title: "Wards, rooms & beds", what: "Floors, then wards and units, then every room and bed.",
    links: [{ label: "Wards & beds", to: "/hospital/facility-setup" }], sheets: ["floors", "wards", "beds"] },
  { key: "roomRent", title: "Room rent", what: "Rent and nursing per room class, for cash patients and on insurer lists.",
    links: [{ label: "Room rent in the Price Book", to: "/hospital/price-book?view=__ROOM_RENT__" }], sheets: ["roomRent", "rateListRent"] },
  { key: "staff", title: "Staff & logins", what: "Everyone who works here; a login for those who use Dolphin.",
    links: [{ label: "Staff Directory", to: "/hospital/staff" }, { label: "Logins & roles", to: "/hospital/users" }], sheets: ["staff"] },
  { key: "doctors", title: "Doctor fees", what: "Each doctor's OPD and ward-visit fee and OPD days.",
    links: [{ label: "Doctors", to: "/hospital/doctors" }, { label: "Doctor fees in the Price Book", to: "/hospital/price-book?view=__DOCTORS__" }], sheets: ["doctorFees"] },
  { key: "charges", title: "Services & charges", what: "Procedures, consumables, lab tests and scans, with prices.",
    links: [{ label: "Schedule of Charges", to: "/hospital/soc" }, { label: "Price Book", to: "/hospital/price-book" }], sheets: ["rateCard", "labTests", "radiology", "surgeryGrades"] },
  { key: "insurance", title: "Insurance & TPA", what: "Insurers, TPAs and schemes, and the rate card each bills by.",
    links: [{ label: "Insurance & TPA", to: "/hospital/insurance" }, { label: "Insurer rate cards", to: "/hospital/price-book?view=__RATE_CARDS__" }], sheets: ["payers", "rateListPrices"] },
  { key: "pharmacy", title: "Medicines & stock", what: "Suppliers, the medicine list with prices, and stock on the shelf today.",
    links: [{ label: "Medicines", to: "/hospital/medicines" }], sheets: ["suppliers", "medicines", "openingStock"] },
  { key: "packages", title: "Packages", what: "What each package includes (the package itself is a charge).",
    links: [{ label: "Schedule of Charges", to: "/hospital/soc" }], sheets: ["packages"] },
];

const STATE = {
  done: { label: "Done", icon: <CheckCircleRounded sx={{ fontSize: 18, color: SEMANTIC.success }} /> },
  partly: { label: "Needs attention", icon: <ErrorOutlineRounded sx={{ fontSize: 18, color: SEMANTIC.warning }} /> },
  empty: { label: "Not started", icon: <RadioButtonUncheckedRounded sx={{ fontSize: 18, color: "text.disabled" }} /> },
} as const;

export default function SetupCenter() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const stepKey = STEPS.some((s) => s.key === params.get("step")) ? params.get("step")! : STEPS[0].key;
  const step = STEPS.find((s) => s.key === stepKey)!;
  const [sheetPick, setSheetPick] = useState<Record<string, string>>({});
  const [logins, setLogins] = useState<NewLogin[]>([]);

  const statusQ = useQuery<Status[]>({ queryKey: ["setup-status"], queryFn: async () => (await axiosInstance.get("/hospital/setup-import/status")).data.data });
  const { data: sheets = [] } = useQuery<SheetInfo[]>({ queryKey: ["setup-import-sheets"], queryFn: async () => (await axiosInstance.get("/hospital/setup-import/sheets")).data.data });
  const statusOf = (k: string) => statusQ.data?.find((s) => s.key === k);
  const st = statusOf(step.key);
  const stepSheets = step.sheets.map((k) => sheets.find((s) => s.key === k)).filter(Boolean) as SheetInfo[];
  const usable = stepSheets.filter((s) => s.allowed);
  const sheet = usable.find((s) => s.key === sheetPick[step.key]) ?? usable[0];
  const done = (statusQ.data ?? []).filter((s) => s.state === "done").length;

  return (
    <Box>
      <PageHeader
        title="Setup Center"
        subtitle={statusQ.data ? `${done} of ${STEPS.length} steps done. Work down the list: type or paste many rows at once, and fix what is marked.` : "Everything the hospital needs before its first patient, step by step."}
        actions={<Button variant="outlined" startIcon={<UploadFileRounded />} onClick={() => navigate("/hospital/setup-import")} sx={{ textTransform: "none" }}>Upload a filled workbook</Button>}
      />
      <NewLoginsPanel logins={logins} />
      {statusQ.isError && <ErrorState message={apiErrorText(statusQ.error)} onRetry={() => statusQ.refetch()} />}

      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0,1fr)", md: "280px minmax(0,1fr)" }, gap: 2.5, alignItems: "start" }}>
        <Paper elevation={0} sx={{ borderRadius: 3, border: "1px solid", borderColor: "divider", overflow: "hidden" }}>
          <List disablePadding>
            {STEPS.map((s, i) => {
              const ss = statusOf(s.key);
              const state = ss ? STATE[ss.state] : null;
              return (
                <ListItemButton key={s.key} selected={s.key === stepKey} onClick={() => setParams({ step: s.key }, { replace: true })}
                  sx={{ py: 1.25, gap: 1.25, borderBottom: "1px solid", borderColor: "divider" }}>
                  <Typography sx={{ width: 20, color: "text.secondary", fontWeight: 700, fontSize: 13 }}>{i + 1}</Typography>
                  <ListItemText primary={s.title} secondary={ss ? ss.counts.map((c) => `${c.value} ${c.label.toLowerCase()}`).join(" · ") : " "}
                    primaryTypographyProps={{ fontWeight: 600, fontSize: 14 }} secondaryTypographyProps={{ fontSize: 12 }} />
                  {state && <Box title={state.label} sx={{ display: "flex" }}>{state.icon}</Box>}
                </ListItemButton>
              );
            })}
          </List>
        </Paper>

        <Paper elevation={0} sx={{ borderRadius: 3, border: "1px solid", borderColor: "divider", p: 2.5, minWidth: 0 }}>
          <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" useFlexGap>
            <Typography sx={{ fontWeight: 700, fontSize: 19, flex: "1 1 auto" }}>{step.title}</Typography>
            {st && <Chip size="small" icon={STATE[st.state].icon} label={STATE[st.state].label} variant="outlined" />}
          </Stack>
          <Typography variant="body2" sx={{ color: "text.secondary", mt: 0.5 }}>{step.what}</Typography>

          {st && (
            <Stack direction="row" spacing={1} sx={{ mt: 1.5 }} flexWrap="wrap" useFlexGap>
              {st.counts.map((c) => <Chip key={c.label} label={`${c.label}: ${c.value}`} size="small" />)}
            </Stack>
          )}
          {st && st.gaps.length > 0 && (
            <Alert severity="warning" sx={{ mt: 1.5 }}>
              <Box component="ul" sx={{ m: 0, pl: 2 }}>{st.gaps.map((g) => <li key={g}>{g}</li>)}</Box>
            </Alert>
          )}
          {st?.notes && st.notes.length > 0 && (
            <Alert severity="info" sx={{ mt: 1.5 }}>
              <Box component="ul" sx={{ m: 0, pl: 2 }}>{st.notes.map((g) => <li key={g}>{g}</li>)}</Box>
            </Alert>
          )}
          <Stack direction="row" spacing={1} sx={{ mt: 1.5 }} flexWrap="wrap" useFlexGap>
            {step.links.map((l) => (
              <Button key={l.to} size="small" variant="outlined" endIcon={<OpenInNewRounded sx={{ fontSize: 16 }} />} onClick={() => navigate(l.to)} sx={{ textTransform: "none" }}>{l.label}</Button>
            ))}
          </Stack>

          {step.sheets.length > 0 && (
            <Box sx={{ mt: 3 }}>
              <Typography sx={{ fontWeight: 700, mb: 1 }}>Add many at once</Typography>
              {stepSheets.length > 1 && (
                <ToggleButtonGroup exclusive size="small" value={sheet?.key ?? ""} onChange={(_, v) => v && setSheetPick({ ...sheetPick, [step.key]: v })} sx={{ mb: 1.5, flexWrap: "wrap" }}>
                  {stepSheets.map((s) => (
                    <ToggleButton key={s.key} value={s.key} disabled={!s.allowed} sx={{ textTransform: "none", px: 1.75 }}>{s.title}</ToggleButton>
                  ))}
                </ToggleButtonGroup>
              )}
              {sheet ? (
                <ListGrid key={sheet.key} sheetKey={sheet.key} title={sheet.title} notes={sheet.notes}
                  onAdded={() => { qc.invalidateQueries({ queryKey: ["setup-status"] }); }}
                  onLogins={(l) => setLogins((all) => [...all, ...l])} />
              ) : (
                <Alert severity="info">
                  {stepSheets.length ? `Only ${stepSheets[0].module ? `hospitals with the ${stepSheets[0].module} module, and ` : ""}the hospital admin can add these lists.` : "Loading..."}
                </Alert>
              )}
            </Box>
          )}
        </Paper>
      </Box>
    </Box>
  );
}
