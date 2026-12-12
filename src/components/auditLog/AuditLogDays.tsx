import type { ReactNode } from "react";
import { Box, Typography } from "@mui/material";
import { alpha } from "@mui/material/styles";
import { ChevronRightRounded } from "@mui/icons-material";
import { BRAND } from "@/styles/accents";
import { labelOf, toneOf, whoOf, type AuditLogEntry } from "./auditLogFormat";

// The audit trail as a log: a day at a time, one line per entry, newest first.
// Shared by the hospital admin's and the super admin's audit pages.

/** "02:12:05 pm" - a log line wants the seconds; the day sits in the group header above it. */
const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });

/** "Today", "Yesterday", or "Mon, 7 Dec 2026". */
function dayLabel(key: string): string {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (key === today.toLocaleDateString("en-CA")) return "Today";
  if (key === yesterday.toLocaleDateString("en-CA")) return "Yesterday";
  return new Date(`${key}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

/** Consecutive entries of the same local day, in the order they came. */
function groupByDay<T extends AuditLogEntry>(logs: T[]): { key: string; entries: T[] }[] {
  const days: { key: string; entries: T[] }[] = [];
  for (const log of logs) {
    const key = new Date(log.createdAt).toLocaleDateString("en-CA");
    const last = days[days.length - 1];
    if (last?.key === key) last.entries.push(log);
    else days.push({ key, entries: [log] });
  }
  return days;
}

/** One entry as one line: time, what, (where from), who, where, IP. The whole line opens its detail. */
function LogLine<T extends AuditLogEntry>({ log, onOpen, prefix }: { log: T; onOpen: () => void; prefix?: ReactNode }) {
  const tone = toneOf(log.actionType);
  return (
    <Box
      role="button" tabIndex={0} onClick={onOpen}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); } }}
      sx={{
        display: "grid", gridTemplateColumns: { xs: "86px 1fr", md: "96px 136px minmax(0, 1fr) 130px 20px" },
        alignItems: "center", columnGap: 1.5, px: 2.5, py: 0.6, cursor: "pointer", fontSize: "0.8125rem",
        borderBottom: "1px solid", borderColor: "divider", borderLeft: "3px solid", borderLeftColor: alpha(tone, 0.6),
        "&:hover": { bgcolor: "action.hover" }, "&:focus-visible": { outline: `2px solid ${BRAND.action}`, outlineOffset: -2 },
      }}
    >
      <Box component="span" sx={{ fontFamily: "monospace", color: "text.secondary", whiteSpace: "nowrap" }}>{timeOf(log.createdAt)}</Box>
      <Box component="span" sx={{ display: { xs: "none", md: "block" }, color: tone, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
        {labelOf(log.actionType)}
      </Box>
      <Box component="span" sx={{ minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
        <Box component="span" sx={{ display: { md: "none" }, color: tone, fontWeight: 700 }}>{labelOf(log.actionType)} · </Box>
        {prefix}
        <Box component="span" sx={{ fontWeight: 600, color: "text.primary" }}>{whoOf(log)}</Box>
        <Box component="span" sx={{ color: "text.secondary" }}> in </Box>
        <Box component="span" sx={{ fontWeight: 600, color: "text.primary" }}>{log.moduleName}</Box>
        {log.tableName && <Box component="span" sx={{ color: "text.secondary" }}> · {log.tableName}</Box>}
      </Box>
      <Box component="span" sx={{ display: { xs: "none", md: "block" }, fontFamily: "monospace", fontSize: "0.75rem", color: "text.secondary", textAlign: "right", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
        {log.ipAddress || "-"}
      </Box>
      <ChevronRightRounded sx={{ display: { xs: "none", md: "block" }, fontSize: 18, color: "text.disabled" }} />
    </Box>
  );
}

/**
 * The entries of one page, under a header per day. `paged` says the page is one
 * of several, so a day's count reads "on this page". `prefix` puts something in
 * front of the name (the super admin's list shows which hospital).
 */
export default function AuditLogDays<T extends AuditLogEntry>({ entries, paged, onOpen, prefix }: {
  entries: T[]; paged: boolean; onOpen: (log: T) => void; prefix?: (log: T) => ReactNode;
}) {
  return (
    <>
      {groupByDay(entries).map((day) => (
        <Box key={day.key}>
          <Box sx={{ px: 2.5, py: 0.75, display: "flex", alignItems: "baseline", gap: 1, bgcolor: alpha(BRAND.action, 0.05), borderBottom: "1px solid", borderColor: "divider" }}>
            <Typography variant="subtitle2" sx={{ fontWeight: 700, color: "text.primary" }}>{dayLabel(day.key)}</Typography>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              {day.entries.length} entr{day.entries.length === 1 ? "y" : "ies"}{paged ? " on this page" : ""}
            </Typography>
          </Box>
          {day.entries.map((log) => <LogLine key={log.auditLogId} log={log} onOpen={() => onOpen(log)} prefix={prefix?.(log)} />)}
        </Box>
      ))}
    </>
  );
}
