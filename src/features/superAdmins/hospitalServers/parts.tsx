import type { ReactNode } from "react";
import { Box, Paper, Typography, Tooltip } from "@mui/material";
import { alpha } from "@mui/material/styles";
import { InfoOutlined } from "@mui/icons-material";
import { SEMANTIC } from "@/styles/accents";

/** The shared look of the Hospital servers tabs: one card, one intro strip, one status pill. */

export type Tone = "ok" | "warn" | "bad" | "info" | "none";
const TONE: Record<Tone, string> = {
  ok: SEMANTIC.success,
  warn: SEMANTIC.warning,
  bad: SEMANTIC.danger,
  info: SEMANTIC.info,
  none: "#94A3B8",
};

/** A short line of help at the top of a tab, full width like the cards under it. */
export function IntroStrip({ children }: { children: ReactNode }) {
  return (
    <Box sx={{ display: "flex", gap: 1.25, alignItems: "flex-start", px: 2, py: 1.5, borderRadius: 3, bgcolor: alpha(SEMANTIC.info, 0.06), border: "1px solid", borderColor: alpha(SEMANTIC.info, 0.18) }}>
      <InfoOutlined sx={{ fontSize: 18, color: SEMANTIC.info, mt: "2px" }} />
      <Typography variant="body2" sx={{ color: "text.secondary", lineHeight: 1.6 }}>{children}</Typography>
    </Box>
  );
}

/** A titled card; `action` sits at the right of the title row. */
export function SectionCard({ title, sub, action, children }: { title: string; sub?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <Paper elevation={0} sx={{ p: 2.5, borderRadius: 3, border: "1px solid", borderColor: "divider" }}>
      <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 2, mb: 2 }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontWeight: 700 }}>{title}</Typography>
          {sub && <Typography variant="body2" sx={{ color: "text.secondary", mt: 0.25 }}>{sub}</Typography>}
        </Box>
        {action}
      </Box>
      {children}
    </Paper>
  );
}

/** A soft pill with a dot: the one way a state is shown on these tabs. */
export function StatusPill({ tone, label, title }: { tone: Tone; label: string; title?: string }) {
  const c = TONE[tone];
  const pill = (
    <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 0.75, px: 1, py: 0.25, borderRadius: 999, bgcolor: alpha(c, 0.1), color: tone === "none" ? "text.secondary" : c, fontSize: 12, fontWeight: 600, lineHeight: 1.6, whiteSpace: "nowrap" }}>
      <Box component="span" sx={{ width: 6, height: 6, borderRadius: "50%", bgcolor: c, flexShrink: 0 }} />
      {label}
    </Box>
  );
  return title ? <Tooltip title={title}>{pill}</Tooltip> : pill;
}

/** A value with a small dot in front (health cells), and an optional grey line under it. */
export function DotValue({ tone, value, sub }: { tone: Tone; value: ReactNode; sub?: ReactNode }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, whiteSpace: "nowrap" }}>
        <Box component="span" sx={{ width: 7, height: 7, borderRadius: "50%", bgcolor: TONE[tone], flexShrink: 0 }} />
        <Typography variant="body2" sx={{ fontWeight: 500, color: tone === "bad" ? TONE.bad : "text.primary" }}>{value}</Typography>
      </Box>
      {sub && <Typography variant="caption" sx={{ display: "block", color: "text.secondary", pl: "13px", whiteSpace: "nowrap" }}>{sub}</Typography>}
    </Box>
  );
}

/** A small icon badge with its meaning on hover (server flags: test, on hold, offline...). */
export function FlagIcon({ icon, title, tone = "none" }: { icon: ReactNode; title: string; tone?: Tone }) {
  const c = TONE[tone];
  return (
    <Tooltip title={title}>
      <Box aria-label={title} sx={{ width: 26, height: 26, borderRadius: 1.5, display: "inline-grid", placeItems: "center", bgcolor: alpha(c, 0.1), color: tone === "none" ? "text.secondary" : c, "& svg": { fontSize: 16 } }}>
        {icon}
      </Box>
    </Tooltip>
  );
}

/** Hospital name in bold, with a grey line under it (code, server name...). */
export function TwoLine({ main, sub, mono }: { main: ReactNode; sub?: ReactNode; mono?: boolean }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="body2" sx={{ fontWeight: 600 }}>{main}</Typography>
      {sub && (
        <Typography variant="caption" sx={{ display: "block", color: "text.secondary", fontFamily: mono ? "monospace" : undefined, overflowWrap: "anywhere" }}>
          {sub}
        </Typography>
      )}
    </Box>
  );
}
