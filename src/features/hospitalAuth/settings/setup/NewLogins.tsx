import { Alert, Box, Button, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from "@mui/material";
import { DownloadRounded } from "@mui/icons-material";
import { formulaSafe, noteExport } from "@/utils/exportAudit";

/** A login made while setting up: signed in to with its email or its login ID. */
export interface NewLogin { name: string; email: string | null; loginId?: string | null; temporaryPassword: string }

/** The logins as a CSV file the admin keeps: the passwords are never shown again. */
function downloadLogins(logins: NewLogin[]) {
  const cell = (s: string) => `"${formulaSafe(s).replace(/"/g, '""')}"`;
  const csv = ["Name,Login ID,Login email,Temporary password", ...logins.map((l) => [l.name, l.loginId ?? "", l.email ?? "", l.temporaryPassword].map(cell).join(","))].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = "dolphin-new-logins.csv";
  a.click();
  URL.revokeObjectURL(a.href);
  noteExport("New logins with temporary passwords", "csv", logins.length);
}

/** Logins made by an import or a Setup Center grid, with their temporary passwords - shown this once. */
export function NewLoginsPanel({ logins }: { logins: NewLogin[] }) {
  if (!logins.length) return null;
  return (
    <Paper sx={{ p: 3, mb: 3, borderRadius: 2, border: "1px solid", borderColor: "warning.main", backgroundImage: "none" }}>
      <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mb: 1.5 }}>
        <Typography sx={{ fontWeight: 700 }}>{logins.length} new logins</Typography>
        <Box sx={{ flex: 1 }} />
        <Button variant="contained" startIcon={<DownloadRounded />} onClick={() => downloadLogins(logins)} sx={{ textTransform: "none" }}>Download as CSV</Button>
      </Stack>
      <Alert severity="warning" sx={{ mb: 2 }}>These temporary passwords are shown only now. Download them before leaving this page; each person sets their own password at first sign-in.</Alert>
      <TableContainer sx={{ maxHeight: 320 }}>
        <Table size="small" stickyHeader>
          <TableHead><TableRow><TableCell>Name</TableCell><TableCell>Signs in with</TableCell><TableCell>Temporary password</TableCell></TableRow></TableHead>
          <TableBody>
            {logins.map((l) => (
              <TableRow key={l.loginId || l.email || l.name}><TableCell>{l.name}</TableCell><TableCell>{l.loginId || l.email}</TableCell><TableCell sx={{ fontFamily: "monospace" }}>{l.temporaryPassword}</TableCell></TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Paper>
  );
}
