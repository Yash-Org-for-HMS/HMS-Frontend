import { useState } from "react";
import { SEMANTIC } from "@/styles/accents";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  Box,
  Typography,
  Paper,
  MenuItem,
  TextField,
  InputAdornment,
  Pagination,
  IconButton,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  FormControlLabel,
  Switch,
} from "@mui/material";
import { SearchRounded, CloseRounded } from "@mui/icons-material";
import Grid from "@mui/material/Grid";
import { axiosInstance } from "@/api/axios";
import ErrorState from "@/components/ErrorState";
import PageContainer from "@/components/layout/PageContainer";
import PageHeader from "@/components/layout/PageHeader";
import FilterBar from "@/components/layout/FilterBar";
import { ListSkeleton } from "@/components/TableRowsSkeleton";
import { useAuth } from "@/providers/AuthContext";
import { apiErrorText } from "@/utils/apiError";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import AuditLogDays from "@/components/auditLog/AuditLogDays";
import { AUDIT_PAGE_SIZES, type AuditLogEntry } from "@/components/auditLog/auditLogFormat";

/** A platform-wide entry also says which hospital it happened in. */
type PlatformLogEntry = AuditLogEntry & { hospitalId: string; hospital?: { hospitalName: string } | null };

export default function AuditLogsList() {
  const { t } = useTranslation();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(AUDIT_PAGE_SIZES[0]);
  const [search, setSearch] = useState("");

  const { user } = useAuth();
  const [selectedLog, setSelectedLog] = useState<PlatformLogEntry | null>(null);
  // The list leaves out each entry's before/after (up to 12 KB apiece); the
  // entry opened asks for its own. An audit entry never changes.
  const detail = useQuery({
    queryKey: ["audit-log", selectedLog?.auditLogId],
    queryFn: async () => (await axiosInstance.get(`/audit-logs/${selectedLog?.auditLogId}`)).data.data,
    enabled: Boolean(selectedLog?.auditLogId),
    staleTime: Infinity,
  });
  const entry = detail.data;
  const [showMyActions, setShowMyActions] = useState(false);

  // The request waits until typing pauses - it fired on every keystroke.
  const debouncedSearch = useDebouncedValue(search);
  const { data, isLoading: loading, isError, error, refetch } = useQuery({
    // Newest first, a day at a time - a log, not a table to sort.
    queryKey: ["audit-logs", page, pageSize, debouncedSearch, showMyActions, user?.id],
    queryFn: async () => {
      const params: Record<string, string | number | undefined> = { page, limit: pageSize, search: debouncedSearch };
      if (showMyActions && user?.id) params.userId = user.id;
      return (await axiosInstance.get("/audit-logs", { params })).data;
    },
  });
  const logs: PlatformLogEntry[] = data?.data ?? [];
  const totalPages: number = data?.pagination?.totalPages ?? 1;
  const total: number = data?.pagination?.total ?? 0;
  const firstShown = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const lastShown = Math.min(page * pageSize, total);

  return (
    <PageContainer>
      <PageHeader
        title={t("auditLogs.title", "System Audit Logs")}
        subtitle={t("auditLogs.subtitle", "Track all sensitive actions across the platform")}
      />

      {/* Filters */}
      <FilterBar>
        <TextField
          placeholder={t("auditLogs.searchPlaceholder", "Search by user or table...")}
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          size="small"
          
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchRounded sx={{ color: "text.secondary" }} />
              </InputAdornment>
            ),
          }}
        />
        
        <FormControlLabel
          control={
            <Switch 
              checked={showMyActions} 
              onChange={(e) => { setShowMyActions(e.target.checked); setPage(1); }}
              color="primary"
            />
          }
          label={<Typography variant="body2" sx={{ fontWeight: 600, color: "text.primary" }}>My Actions Only</Typography>}
          sx={{ ml: 2 }}
        />
      </FilterBar>

      <Paper
        elevation={2}
        sx={{
          bgcolor: "background.paper",
          backdropFilter: "blur(10px)",
          border: "1px solid", borderColor: "divider",
          borderRadius: 3,
          overflow: "hidden",
        }}
      >
        <Box sx={{ px: 2.5, py: 1, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, flexWrap: "wrap", borderBottom: "1px solid", borderColor: "divider" }}>
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            {total === 0 ? "No entries" : `${firstShown.toLocaleString()}-${lastShown.toLocaleString()} of ${total.toLocaleString()} entr${total === 1 ? "y" : "ies"}`}
          </Typography>
          <TextField select size="small" label="Per page" value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }} sx={{ width: 110 }}>
            {AUDIT_PAGE_SIZES.map((n) => <MenuItem key={n} value={n}>{n}</MenuItem>)}
          </TextField>
        </Box>

        {loading ? (
          <Box sx={{ p: 3 }}><ListSkeleton rows={8} /></Box>
        ) : isError ? (
          <Box sx={{ p: 3 }}><ErrorState message={apiErrorText(error)} onRetry={() => refetch()} /></Box>
        ) : logs.length === 0 ? (
          <Typography sx={{ py: 8, textAlign: "center", color: "text.secondary" }}>{t("common.noData")}</Typography>
        ) : (
          <AuditLogDays
            entries={logs} paged={totalPages > 1} onOpen={setSelectedLog}
            prefix={(log) => (
              <Box component="span" sx={{ color: "text.secondary" }}>
                {log.hospitalId === "PLATFORM" ? "Platform" : log.hospital?.hospitalName || log.hospitalId} ·{" "}
              </Box>
            )}
          />
        )}

        {totalPages > 1 && (
          <Box sx={{ display: "flex", justifyContent: "center", p: 2, borderTop: "1px solid", borderColor: "divider" }}>
            <Pagination 
              count={totalPages} 
              page={page} 
              onChange={(_, value) => setPage(value)} 
              color="primary"
              sx={{
                "& .MuiPaginationItem-root": { color: "text.primary" },
                "& .Mui-selected": { bgcolor: "rgba(12, 115, 181, 0.16) !important", color: "#0C73B5" }
              }}
            />
          </Box>
        )}
      </Paper>

      {/* Detail Dialog */}
      <Dialog 
        open={Boolean(selectedLog)} 
        onClose={() => setSelectedLog(null)}
        maxWidth="md"
        fullWidth
        PaperProps={{
          sx: {
            bgcolor: "background.paper",
            color: "text.primary",
            borderRadius: 3,
            border: "1px solid", borderColor: "divider"
          }
        }}
      >
        <DialogTitle sx={{ borderBottom: "1px solid", borderColor: "divider", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          Audit Log Details
          <IconButton onClick={() => setSelectedLog(null)} sx={{ color: "text.secondary" }}><CloseRounded /></IconButton>
        </DialogTitle>
        <DialogContent sx={{ p: 3, mt: 2 }}>
          {selectedLog && (
            <Grid container spacing={3}>
              <Grid size={{ xs: 12, md: 6 }}>
                <Typography variant="overline" sx={{ color: "text.secondary" }}>Module / Table</Typography>
                <Typography sx={{ mb: 2 }}>{selectedLog.moduleName} / {selectedLog.tableName}</Typography>
                
                <Typography variant="overline" sx={{ color: "text.secondary" }}>Action Type</Typography>
                <Typography sx={{ mb: 2 }}>{selectedLog.actionType}</Typography>
              </Grid>
              <Grid size={{ xs: 12, md: 6 }}>
                <Typography variant="overline" sx={{ color: "text.secondary" }}>User ID</Typography>
                <Typography sx={{ mb: 2, fontFamily: "monospace", color: "text.primary" }}>{selectedLog.userId}</Typography>
                
                <Typography variant="overline" sx={{ color: "text.secondary" }}>Device Info</Typography>
                <Typography sx={{ mb: 2, fontSize: "0.875rem", color: "text.secondary" }}>{selectedLog.deviceInfo || "-"}</Typography>
              </Grid>
              
              {detail.isLoading && (
                <Grid size={{ xs: 12 }}><Typography variant="body2" sx={{ color: "text.secondary" }}>Loading the change…</Typography></Grid>
              )}
              {detail.isError && (
                <Grid size={{ xs: 12 }}><Typography variant="body2" sx={{ color: SEMANTIC.dangerLight }}>Couldn't load this entry's details. Close and open it again.</Typography></Grid>
              )}
              {(entry?.oldValueJson || entry?.newValueJson) && (
                <Grid size={{ xs: 12 }}>
                  <Box sx={{ display: "flex", gap: 2, flexDirection: { xs: "column", md: "row" } }}>
                    {entry.oldValueJson && (
                      <Box sx={{ flex: 1 }}>
                        <Typography variant="overline" sx={{ color: SEMANTIC.dangerLight }}>Old Value</Typography>
                        <Box sx={{ p: 2, bgcolor: "background.paper", borderRadius: 2, border: "1px solid rgba(239,68,68,0.2)", overflowX: "auto" }}>
                          <pre style={{ margin: 0, color: "text.primary", fontSize: "0.875rem" }}>
                            {JSON.stringify(entry.oldValueJson, null, 2)}
                          </pre>
                        </Box>
                      </Box>
                    )}
                    {entry.newValueJson && (
                      <Box sx={{ flex: 1 }}>
                        <Typography variant="overline" sx={{ color: SEMANTIC.successLight }}>New Value</Typography>
                        <Box sx={{ p: 2, bgcolor: "background.paper", borderRadius: 2, border: "1px solid rgba(16,185,129,0.2)", overflowX: "auto" }}>
                          <pre style={{ margin: 0, color: "text.primary", fontSize: "0.875rem" }}>
                            {JSON.stringify(entry.newValueJson, null, 2)}
                          </pre>
                        </Box>
                      </Box>
                    )}
                  </Box>
                </Grid>
              )}
            </Grid>
          )}
        </DialogContent>
        <DialogActions sx={{ borderTop: "1px solid", borderColor: "divider", p: 2 }}>
          <Button onClick={() => setSelectedLog(null)} sx={{ color: "text.primary" }}>Close</Button>
        </DialogActions>
      </Dialog>
    </PageContainer>
  );
}

