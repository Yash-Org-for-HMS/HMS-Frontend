import { useState } from "react";
import { alpha, type Theme } from "@mui/material/styles";
import CredentialDialog from "@/components/CredentialDialog";
import { SEMANTIC, BRAND } from "@/styles/accents";
import { getApiErrorMessage, apiErrorText } from "@/utils/apiError";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Box,
  Typography,
  Button,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Chip,
  IconButton,
  Tooltip,
  Dialog,
  DialogContent,
  TextField,
  MenuItem,
  Avatar,
  InputAdornment,
} from "@mui/material";
import {
  AddRounded,
  EditRounded,
  BlockRounded,
  CheckCircleRounded,
  KeyRounded,
  LockResetRounded,
  PhonelinkEraseRounded,
  InfoOutlined,
  SearchRounded,
} from "@mui/icons-material";
import { useNavigate } from "react-router-dom";
import { axiosInstance } from "@/api/axios";
import Mascot from "@/components/Mascot";
import ErrorState from "@/components/ErrorState";
import { useToast } from "@/providers/ToastContext";
import { useConfirm } from "@/providers/ConfirmContext";
import PageHeader from "@/components/layout/PageHeader";
import { UserCapacityChip, UserLimitNotice } from "@/components/UserCapacity";
import { USER_CAPACITY_KEY } from "@/hooks/useUserCapacity";
import { TableRowsSkeleton } from "@/components/TableRowsSkeleton";
import { useTableSort } from "@/components/table/useTableSort";
import SortableHeadCell from "@/components/table/SortableHeadCell";
import { useClientPage } from "@/components/table/useClientPage";
import HeartbeatLoader from "@/components/HeartbeatLoader";

// Match the file's existing sentence-case header look (override SortableHeadCell's default uppercase/bold style).
const HEAD_SX = { textTransform: "none" as const, letterSpacing: "normal", fontWeight: 400, fontSize: "0.875rem", py: undefined };

import type { StaffUser } from "@/types";

interface User extends StaffUser {
  employeeCode: string;
  isActive: boolean;
  mustChangePassword?: boolean;
  role?: { roleName: string };
  /** Roles beside the main one (15_System_Roles), each at one facility or all. */
  additionalRoles?: { roleId: string; roleName: string; branchName: string | null }[];
  department?: { departmentName: string };
  branch?: { branchName: string };
  /** Every branch they work at - the home one and any others they may switch to. */
  worksAt?: { branchId: string; branchName: string }[];
  branchId?: string | null;
  /** When two-step login was set up; null = not set up. */
  mfaEnabledAt?: string | null;
}

// ── Reset Password Dialog ───────────────────────────────────────────────────
interface ResetPasswordDialogProps {
  open: boolean;
  user: User | null;
  onClose: () => void;
  onSuccess: (newPassword: string) => void;
}

// A reset always issues a generated temporary password (Dec 1 2026): the admin
// never chooses a staff member's password; they set their own at next sign-in.
function ResetPasswordDialog({ open, user, onClose, onSuccess }: ResetPasswordDialogProps) {
  const [loading, setLoading] = useState(false);
  const toast = useToast();

  const handleClose = () => {
    onClose();
  };

  const handleReset = async () => {
    setLoading(true);
    try {
      const res = await axiosInstance.post(`/hospital/users/${user?.userId}/reset-password`, {});
      const finalPassword = res.data.temporaryPassword;
      onSuccess(finalPassword);
      handleClose();
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Failed to reset password"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      maxWidth="sm"
      fullWidth
      PaperProps={{
        sx: {
          bgcolor: "background.paper",
          border: "1px solid rgba(234, 179, 8, 0.2)",
          borderRadius: 3,
          backgroundImage: "none",
          overflow: "hidden",
        },
      }}
    >
      <Box sx={{ height: 4, background: "linear-gradient(90deg, #f59e0b, #eab308)" }} />
      <DialogContent sx={{ p: 4 }}>
        {/* Header */}
        <Box sx={{ display: "flex", alignItems: "center", gap: 2, mb: 3 }}>
          <Box
            sx={{
              width: 48,
              height: 48,
              borderRadius: "50%",
              bgcolor: "rgba(234, 179, 8, 0.1)",
              border: "2px solid rgba(234, 179, 8, 0.3)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <LockResetRounded sx={{ color: SEMANTIC.warningLight, fontSize: 24 }} />
          </Box>
          <Box>
            <Typography variant="h6" sx={{ color: "text.primary", fontWeight: 700 }}>
              Reset Password
            </Typography>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              For:{" "}
              <Box component="span" sx={{ color: "text.secondary", fontWeight: 600 }}>
                {user?.firstName} {user?.lastName}
              </Box>
              {" · "}
              <Box component="span" sx={{ color: "text.secondary" }}>
                {user?.loginId || user?.email}
              </Box>
            </Typography>
          </Box>
        </Box>
{/* The only option: a generated temporary password, shown next. */}
        <Box sx={{ p: 2, mb: 3, borderRadius: 2, bgcolor: "rgba(234,179,8,0.08)", border: "1px solid rgba(234,179,8,0.3)" }}>
          <Typography variant="body2" sx={{ color: "text.primary", fontWeight: 600 }}>
            A temporary password will be generated
          </Typography>
          <Typography variant="caption" sx={{ color: "text.secondary" }}>
            It is shown to you once, next. Give it to the staff member; their current sign-ins end now.
          </Typography>
        </Box>

        {/* Info banner */}
        <Box
          sx={{
            display: "flex",
            alignItems: "flex-start",
            gap: 1,
            p: 1.5,
            borderRadius: 1.5,
            bgcolor: ((t: Theme) => alpha(t.palette.primary.main, 0.04)),
            border: (t: Theme) => `1px solid ${alpha(t.palette.primary.main, 0.12)}`,
            mb: 3,
          }}
        >
          <InfoOutlined sx={{ color: "primary.main", fontSize: 16, mt: 0.1, flexShrink: 0 }} />
          <Typography variant="caption" sx={{ color: "text.secondary", lineHeight: 1.6 }}>
            The staff member will be required to change this password on their next login.
          </Typography>
        </Box>

        <Box sx={{ display: "flex", gap: 2 }}>
          <Button
            fullWidth
            variant="outlined"
            onClick={handleClose}
            sx={{ color: "text.secondary", borderColor: "divider", textTransform: "none" }}
          >
            Cancel
          </Button>
          <Button
            fullWidth
            variant="contained"
            onClick={handleReset}
            disabled={loading}
            startIcon={loading ? <HeartbeatLoader size={22} /> : <LockResetRounded />}
            sx={{
              bgcolor: SEMANTIC.warningDark,
              "&:hover": { bgcolor: "#b45309" },
              textTransform: "none",
              fontWeight: 600,
            }}
          >
            {loading ? "Resetting..." : "Reset Password"}
          </Button>
        </Box>
      </DialogContent>
    </Dialog>
  );
}

// ── Credentials Success Dialog (after reset) ────────────────────────────────
// ── Main UsersList ──────────────────────────────────────────────────────────
export default function UsersList() {
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const confirm = useConfirm();

  // Reset password dialog
  const [resetDialog, setResetDialog] = useState<{ open: boolean; user: User | null }>({ open: false, user: null });
  const [successDialog, setSuccessDialog] = useState<{ open: boolean; user: User | null; password: string }>({
    open: false,
    user: null,
    password: "",
  });

  // Filtered on the server: the list is paged, so narrowing in the browser
  // would only ever filter the page already fetched and quietly hide the rest.
  const [roleFilter, setRoleFilter] = useState("");

  const { data: roleOptions = [] } = useQuery<{ roleId: string; roleName: string }[]>({
    queryKey: ["hospital-user-roles"],
    queryFn: async () => (await axiosInstance.get("/hospital/users/dropdowns", { params: { part: "roles" } })).data.data.roles,
    // The roles are defined in code - they do not change while the panel is open.
    staleTime: 10 * 60_000,
  });

  const { data: users = [], isLoading, isError, error, refetch } = useQuery<User[]>({
    queryKey: ["hospital-users-list", roleFilter],
    queryFn: async () => (await axiosInstance.get("/hospital/users", {
      // Every login: the table sorts in the browser and has no pages, so the
      // API default of 50 hid everyone after the fiftieth. 1000 is the API cap.
      params: { roleId: roleFilter || undefined, limit: 1000 },
    })).data.data,
  });

  // Every login is already loaded (limit 1000 above), so the name search narrows in the browser.
  const [search, setSearch] = useState("");
  const q = search.trim().toLowerCase();
  const matching = q
    ? users.filter((u) =>
        [`${u.firstName ?? ""} ${u.lastName ?? ""}`, u.email, u.loginId, u.employeeCode]
          .some((v) => (v ?? "").toLowerCase().includes(q)))
    : users;

  const { sorted, orderBy, order, onSort } = useTableSort(matching, {
    name: (u) => `${u.firstName} ${u.lastName}`.trim(),
    role: (u) => u.role?.roleName ?? null,
    department: (u) => u.department?.departmentName ?? null,
    branch: (u) => u.branch?.branchName ?? null,
    status: (u) => (u.isActive ? "Active" : "Inactive"),
  });
  // Paged in the browser: sorting still covers every login, the count above uses the full list.
  const { shown, pager } = useClientPage(sorted, { size: 25, resetKey: [roleFilter, q, orderBy, order] });

  const handleToggleStatus = async (user: User) => {
    const activating = !user.isActive;
    const ok = await confirm({
      title: activating ? "Activate user" : "Deactivate user",
      message: activating
        ? `Reactivate ${user.firstName} ${user.lastName}? They will be able to log in again.`
        : `Deactivate ${user.firstName} ${user.lastName}? They will no longer be able to log in.`,
      confirmText: activating ? "Activate" : "Deactivate",
      destructive: !activating,
    });
    if (!ok) return;
    try {
      await axiosInstance.put(`/hospital/users/${user.userId}/deactivate`, { isActive: !user.isActive });
      refetch();
      // Switching a login on or off takes or frees a seat.
      void queryClient.invalidateQueries({ queryKey: USER_CAPACITY_KEY });
    } catch (error) {
      toast.error(getApiErrorMessage(error, "Failed to update user status"));
    }
  };

  // Lost phone: two-step login off, set up again at the next sign-in. A hospital
  // admin's own is reset by Dolphin support (the server refuses it here).
  const handleResetTwoStep = async (user: User) => {
    const ok = await confirm({
      title: "Reset two-step login",
      message: `Reset two-step login for ${user.firstName} ${user.lastName}? Use this when their phone is lost. They are signed out, and set up the authenticator app again at their next sign-in.`,
      confirmText: "Reset two-step login",
      destructive: true,
    });
    if (!ok) return;
    try {
      await axiosInstance.post(`/hospital/users/${user.userId}/reset-two-step`);
      toast.success("Two-step login reset. They set it up again at their next sign-in.");
      refetch();
    } catch (error) {
      toast.error(getApiErrorMessage(error, "Failed to reset two-step login"));
    }
  };

  return (
    <>
      <Box>
        <PageHeader
          title="Logins & roles"
          subtitle="Who can sign in, with which roles and at which branches - reset a password, add a role, switch a login off. People are added in the Staff Directory."
          actions={
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
            <UserCapacityChip />
            <Button
              variant="contained"
              startIcon={<AddRounded />}
              onClick={() => navigate("/hospital/staff?add=login")}
              sx={{
                textTransform: "none",
                fontWeight: 600,
                px: 3,
              }}
            >
              Add staff member
            </Button>
            </Box>
          }
        />
        <UserLimitNotice />

        <Box sx={{ display: "flex", gap: 1.5, mb: 2, flexWrap: "wrap", alignItems: "center" }}>
          <TextField
            size="small" placeholder="Search name, email or login ID" value={search}
            onChange={(e) => setSearch(e.target.value)}
            sx={{ minWidth: 280 }}
            slotProps={{ input: { startAdornment: (<InputAdornment position="start"><SearchRounded sx={{ color: "text.secondary", fontSize: 20 }} /></InputAdornment>) } }}
          />
          <TextField
            select size="small" label="Role" value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            sx={{ minWidth: 220 }}
          >
            <MenuItem value="">All roles</MenuItem>
            {roleOptions.map((r) => (
              <MenuItem key={r.roleId} value={r.roleId}>{r.roleName}</MenuItem>
            ))}
          </TextField>
          {roleFilter && (
            <Button size="small" onClick={() => setRoleFilter("")} sx={{ textTransform: "none" }}>
              Clear
            </Button>
          )}
          {/* Nothing while loading: "0 people" read as "there is nobody". */}
          {!isLoading && !isError && (
            <Typography variant="body2" sx={{ color: "text.secondary", ml: "auto" }}>
              {q ? `${matching.length} of ${users.length}` : users.length} {users.length === 1 ? "person" : "people"}
            </Typography>
          )}
        </Box>

        <TableContainer
          component={Paper}
          sx={{ bgcolor: "background.paper", backgroundImage: "none", borderRadius: 2, maxHeight: "calc(100vh - 300px)" }}
        >
          <Table stickyHeader>
            <TableHead>
              <TableRow>
                <SortableHeadCell label="Staff Member" sortKey="name" orderBy={orderBy} order={order} onSort={onSort} sx={HEAD_SX} />
                <SortableHeadCell label="Role" sortKey="role" orderBy={orderBy} order={order} onSort={onSort} sx={HEAD_SX} />
                <SortableHeadCell label="Department" sortKey="department" orderBy={orderBy} order={order} onSort={onSort} sx={HEAD_SX} />
                <SortableHeadCell label="Branch" sortKey="branch" orderBy={orderBy} order={order} onSort={onSort} sx={HEAD_SX} />
                <SortableHeadCell label="Status" sortKey="status" orderBy={orderBy} order={order} onSort={onSort} sx={HEAD_SX} />
                <TableCell align="right" sx={{ color: "text.secondary", borderBottom: "1px solid", borderColor: "divider", bgcolor: "background.default" }}>Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {isLoading ? (
                <TableRowsSkeleton rows={6} columns={6} />
              ) : isError ? (
                <TableRow>
                  <TableCell colSpan={6} sx={{ py: 3, borderBottom: "none" }}>
                    <ErrorState message={apiErrorText(error)} onRetry={() => refetch()} />
                  </TableCell>
                </TableRow>
              ) : sorted.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} sx={{ py: 3, borderBottom: "none" }}>
                    <Mascot pose="nothing-here-yet" subtitle={q ? "No login matches that search." : roleFilter ? "No staff in this role." : "No staff members found."} size={120} />
                  </TableCell>
                </TableRow>
              ) : (
                shown.map((user) => (
                  <TableRow key={user.userId} hover sx={{ "&:last-child td, &:last-child th": { border: 0 } }}>
                    <TableCell sx={{ borderBottom: "1px solid", borderColor: "divider" }}>
                      <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                        <Avatar
                          sx={{
                            width: 34,
                            height: 34,
                            fontSize: "0.875rem",
                            fontWeight: 700,
                          }}
                        >
                          {user.firstName?.charAt(0)}{user.lastName?.charAt(0)}
                        </Avatar>
                        <Box>
                          <Typography variant="body2" sx={{ color: "text.primary", fontWeight: 500 }}>
                            {user.firstName} {user.lastName}
                          </Typography>
                          <Typography variant="caption" sx={{ color: "text.secondary" }}>
                            {user.loginId || user.email}
                            {user.employeeCode && ` · ${user.employeeCode}`}
                          </Typography>
                          {user.mustChangePassword && (
                            <Chip
                              label="Must change password"
                              size="small"
                              sx={{ bgcolor: "rgba(245,158,11,0.1)", color: SEMANTIC.warningLight, height: 16, fontSize: "0.75rem", ml: 0.5 }}
                            />
                          )}
                        </Box>
                      </Box>
                    </TableCell>
                    <TableCell sx={{ color: "text.primary", borderBottom: "1px solid", borderColor: "divider" }}>
                      {user.role?.roleName || "-"}
                      {!!user.additionalRoles?.length && (
                        <Typography variant="caption" sx={{ color: "text.secondary", display: "block" }}>
                          also {user.additionalRoles.map((r) => r.branchName ? `${r.roleName} (${r.branchName})` : r.roleName).join(", ")}
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell sx={{ color: "text.primary", borderBottom: "1px solid", borderColor: "divider" }}>
                      {user.department?.departmentName || "-"}
                    </TableCell>
                    <TableCell sx={{ color: "text.primary", borderBottom: "1px solid", borderColor: "divider" }}>
                      {user.branch?.branchName || "-"}
                      {/* Where else they work, beside their home branch. */}
                      {(user.worksAt ?? []).some((w) => w.branchId !== user.branchId) && (
                        <Typography variant="caption" sx={{ color: "text.secondary", display: "block" }}>
                          also {(user.worksAt ?? []).filter((w) => w.branchId !== user.branchId).map((w) => w.branchName).join(", ")}
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell sx={{ borderBottom: "1px solid", borderColor: "divider" }}>
                      <Chip
                        label={user.isActive ? "Active" : "Inactive"}
                        size="small"
                        sx={{
                          bgcolor: user.isActive ? "rgba(16,185,129,0.1)" : "rgba(239,68,68,0.1)",
                          color: user.isActive ? SEMANTIC.successLight : SEMANTIC.dangerLight,
                          fontWeight: 600,
                        }}
                      />
                    </TableCell>
                    <TableCell align="right" sx={{ borderBottom: "1px solid", borderColor: "divider" }}>
                      <Tooltip title="Reset Password">
                        <IconButton
                          size="small"
                          onClick={() => setResetDialog({ open: true, user })}
                          sx={{ color: "text.secondary", "&:hover": { color: SEMANTIC.warningLight, bgcolor: "rgba(234,179,8,0.1)" } }}
                        >
                          <KeyRounded fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      {user.mfaEnabledAt && (
                        <Tooltip title="Reset two-step login (lost phone)">
                          <IconButton
                            size="small"
                            onClick={() => handleResetTwoStep(user)}
                            sx={{ color: "text.secondary", "&:hover": { color: SEMANTIC.warningLight, bgcolor: "rgba(234,179,8,0.1)" } }}
                          >
                            <PhonelinkEraseRounded fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      )}
                      <Tooltip title="Edit Staff">
                        <IconButton
                          size="small"
                          onClick={() => navigate(`/hospital/users/${user.userId}/edit`)}
                          sx={{ color: "text.secondary", "&:hover": { color: BRAND.action, bgcolor: "rgba(12, 115, 181, 0.1)" } }}
                        >
                          <EditRounded fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title={user.isActive ? "Deactivate" : "Activate"}>
                        <IconButton
                          size="small"
                          onClick={() => handleToggleStatus(user)}
                          sx={{
                            color: "text.secondary",
                            "&:hover": {
                              color: user.isActive ? SEMANTIC.dangerLight : SEMANTIC.successLight,
                              bgcolor: user.isActive ? "rgba(239,68,68,0.1)" : "rgba(16,185,129,0.1)",
                            },
                          }}
                        >
                          {user.isActive ? <BlockRounded fontSize="small" /> : <CheckCircleRounded fontSize="small" />}
                        </IconButton>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableContainer>
        {pager}
      </Box>

      {/* Reset Password Dialog */}
      <ResetPasswordDialog
        open={resetDialog.open}
        user={resetDialog.user}
        onClose={() => setResetDialog({ open: false, user: null })}
        onSuccess={(pwd) => {
          setSuccessDialog({ open: true, user: resetDialog.user, password: pwd });
          setResetDialog({ open: false, user: null });
          refetch();
        }}
      />

      {/* The local version of this had a single Copy button that took the
          email and password together, so there was no way to copy just the
          password - the thing you most often need on its own. */}
      <CredentialDialog
        open={successDialog.open}
        title="Password reset"
        email={successDialog.user?.loginId || successDialog.user?.email || ""}
        password={successDialog.password}
        name={successDialog.user ? `${successDialog.user.firstName} ${successDialog.user.lastName || ""}`.trim() : undefined}
        note="They will be required to change this password on their next login. Share it securely."
        onClose={() => setSuccessDialog({ open: false, user: null, password: "" })}
      />
    </>
  );
}
