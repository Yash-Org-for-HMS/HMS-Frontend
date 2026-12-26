import { useState } from "react";
import { FORM_PAGE_WIDTH } from "@/components/layout/pageWidth";
import { SEMANTIC, BRAND } from "@/styles/accents";
import { getApiErrorMessage, apiErrorText } from "@/utils/apiError";
import { useQuery } from "@tanstack/react-query";
import {
  Box,
  Paper,
  Grid,
  MenuItem,
  TextField,
  Button,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  IconButton,
  Chip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Tooltip,
  Checkbox,
  FormControlLabel,
  Autocomplete,
  Typography,
} from "@mui/material";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { AddRounded, EditRounded, PowerSettingsNewRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import Mascot from "@/components/Mascot";
import ErrorState from "@/components/ErrorState";
import { useToast } from "@/providers/ToastContext";
import { useConfirm } from "@/providers/ConfirmContext";
import PageHeader from "@/components/layout/PageHeader";
import { TableRowsSkeleton } from "@/components/TableRowsSkeleton";
import { useTableSort } from "@/components/table/useTableSort";
import SortableHeadCell from "@/components/table/SortableHeadCell";

// Specializations were removed (Sept 2026): a doctor's other departments are
// now kept on their staff record - "Also works in" on the doctor form, from the
// hospital's own department list - as HMS_Platform_Master_Data.xlsx models it.
// The table stays; nothing reads it for new work.
//
// Department Types went the same way (Oct 2026): a department's group now
// comes from the platform master list (Medical Specialties, Surgical…), and
// the Add Department form no longer asks for a type. The table and its rows
// stay; this page no longer offers them.
const LOOKUP_CONFIGS: Record<string, any> = {
  documentType: {
    label: "Document Types",
    idField: "documentTypeId",
    columns: [
      { field: "typeCode", label: "Type Code" },
      { field: "typeName", label: "Type Name" },
      // ABDM: only clinical papers may go to the patient's ABHA. Never ID proofs (Aadhaar, PAN).
      {
        field: "abdmShare",
        label: "Share with ABDM",
        type: "boolean",
        help: "Documents of this type (lab reports, old discharge papers) are offered to the patient's ABHA. Never tick it for ID proofs such as Aadhaar or PAN.",
      },
    ],
  },
  surgeryGrade: {
    label: "Surgery Grades",
    idField: "surgeryGradeId",
    columns: [
      { field: "gradeCode", label: "Grade Code" },
      { field: "gradeName", label: "Grade Name" },
      {
        field: "feeLines", label: "Fees priced", readOnly: true,
        value: (item: Record<string, unknown>) => GRADE_LINES.filter((l) => item[l.field]).length,
        render: (item: Record<string, unknown>) => `${GRADE_LINES.filter((l) => item[l.field]).length} of ${GRADE_LINES.length}`,
      },
    ],
  },
  // NOTE: Appointment Statuses were removed here - they are a SYSTEM state
  // machine (code depends on globally-unique status codes), not per-hospital
  // master data, so they are no longer hospital-editable.
};

type ChargeLine = { chargeItemId: string; itemName: string };

// A surgery grade's fees, each priced by its own Schedule of Charges line (with
// that line's room-class and insurer list prices). Unset = the standard OT line.
const GRADE_LINES = [
  { field: "surgeonFeeItemId", rel: "surgeonFeeItem", label: "Surgeon fee", hint: "surgeon" },
  { field: "assistantFeeItemId", rel: "assistantFeeItem", label: "Assistant surgeon fee", hint: "assistant" },
  { field: "anaesthetistFeeItemId", rel: "anaesthetistFeeItem", label: "Anaesthetist fee", hint: "anaesthet" },
  { field: "otChargeItemId", rel: "otChargeItem", label: "Theatre charge (one amount per case)", hint: "theatre" },
] as const;

function ChargeLinePicker({ label, hint, value, onChange }: { label: string; hint: string; value: ChargeLine | null; onChange: (v: ChargeLine | null) => void }) {
  const [input, setInput] = useState("");
  const term = useDebouncedValue(input, 250);
  const { data: options = [] } = useQuery<ChargeLine[]>({
    queryKey: ["grade-line-search", term.trim() || hint],
    queryFn: async () => (await axiosInstance.get("/hospital/soc/search", { params: { q: term.trim() || hint } })).data.data.items,
  });
  return (
    <Autocomplete
      options={options}
      value={value}
      onChange={(_, v) => onChange(v)}
      inputValue={input}
      onInputChange={(_, v) => setInput(v)}
      filterOptions={(x) => x}
      getOptionLabel={(o) => o.itemName}
      isOptionEqualToValue={(o, v) => o.chargeItemId === v.chargeItemId}
      renderInput={(params) => <TextField {...params} size="small" label={label} placeholder="Search the Schedule of Charges" />}
      sx={{ mb: 2 }}
    />
  );
}

export default function LookupManager() {
  const [selectedType, setSelectedType] = useState("documentType");
  const toast = useToast();
  const confirm = useConfirm();
  const [modalOpen, setModalOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [formData, setFormData] = useState<any>({});
  const [editingId, setEditingId] = useState<number | null>(null);

  const config = LOOKUP_CONFIGS[selectedType];

  const { data = [], isLoading: loading, isError, error, refetch } = useQuery<any[]>({
    queryKey: ["hospital-lookups", selectedType],
    queryFn: async () => (await axiosInstance.get(`/hospital/lookups?type=${selectedType}`)).data.data,
  });

  const sortAccessors: Record<string, (item: any) => any> = {
    status: (item) => (item.isActive ? "Active" : "Inactive"),
  };
  for (const col of config.columns) {
    sortAccessors[col.field] = col.value ?? ((item: any) => item[col.field]);
  }
  const { sorted, orderBy, order, onSort } = useTableSort(data, sortAccessors);

  const handleOpenAdd = () => {
    setFormData({});
    setIsEditing(false);
    setEditingId(null);
    setModalOpen(true);
  };

  const handleOpenEdit = (item: any) => {
    setFormData({ ...item });
    setIsEditing(true);
    setEditingId(item[config.idField]);
    setModalOpen(true);
  };

  const handleClose = () => {
    setModalOpen(false);
    setFormData({});
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async () => {
    try {
      if (isEditing && editingId) {
        await axiosInstance.put(`/hospital/lookups/${editingId}?type=${selectedType}`, formData);
      } else {
        await axiosInstance.post(`/hospital/lookups?type=${selectedType}`, formData);
      }
      handleClose();
      refetch();
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Failed to save"));
    }
  };

  const handleToggleStatus = async (item: any) => {
    const activating = !item.isActive;
    const label = config.label.slice(0, -1);
    const ok = await confirm({
      title: activating ? `Activate ${label}` : `Deactivate ${label}`,
      message: activating
        ? `Reactivate this ${label.toLowerCase()}? It will become available again wherever it's used.`
        : `Deactivate this ${label.toLowerCase()}? It will be hidden from dropdowns wherever it's used.`,
      confirmText: activating ? "Activate" : "Deactivate",
      destructive: !activating,
    });
    if (!ok) return;
    try {
      const id = item[config.idField];
      await axiosInstance.put(`/hospital/lookups/${id}/status?type=${selectedType}`, {
        isActive: !item.isActive
      });
      refetch();
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Failed to toggle status"));
    }
  };

  return (
    <Box sx={{ maxWidth: FORM_PAGE_WIDTH, mx: "auto", width: "100%" }}>
      <PageHeader
        title="Dropdown lists"
        subtitle="Choices for patient documents and surgery grades. Add, rename, or switch one off to hide it."
      />

      <Paper sx={{ p: 3, mb: 4, bgcolor: "background.paper", backgroundImage: "none", borderRadius: 2 }}>
        <Grid container spacing={3} alignItems="center">
          <Grid size={{ xs: 12, md: 6 }}>
            <TextField
              select
              fullWidth
              label="List"
              value={selectedType}
              onChange={(e) => setSelectedType(e.target.value)}
              InputLabelProps={{ style: { color: "text.secondary" } }}
              sx={{
                "& .MuiOutlinedInput-root": {
                  color: "text.primary",
                  "& fieldset": { borderColor: "divider" },
                  "&:hover fieldset": { borderColor: "divider" },
                  "&.Mui-focused fieldset": { borderColor: BRAND.action }
                },
              }}
            >
              {Object.entries(LOOKUP_CONFIGS).map(([key, c]) => (
                <MenuItem key={key} value={key}>{c.label}</MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid size={{ xs: 12, md: 6 }} sx={{ textAlign: "right" }}>
            <Button
              variant="contained"
              startIcon={<AddRounded />}
              onClick={handleOpenAdd}
              sx={{ py: 1.5, px: 3, fontWeight: 600 }}
            >
              Add New Record
            </Button>
          </Grid>
        </Grid>
      </Paper>
<TableContainer component={Paper} sx={{ width: "100%", bgcolor: "background.paper", backgroundImage: "none", borderRadius: 2, height: "calc(100vh - 320px)" }}>
          <Table stickyHeader sx={{ width: "100%", tableLayout: "fixed" }}>
            <TableHead>
              <TableRow>
                {config.columns.map((col: any) => (
                  <SortableHeadCell
                    key={col.field}
                    label={col.label}
                    sortKey={col.field}
                    orderBy={orderBy}
                    order={order}
                    onSort={onSort}
                    sx={{ color: "text.secondary", textTransform: "none", letterSpacing: 0, fontSize: "0.875rem", fontWeight: 600, py: 2, bgcolor: "background.paper" }}
                  />
                ))}
                <SortableHeadCell
                  label="Status"
                  sortKey="status"
                  orderBy={orderBy}
                  order={order}
                  onSort={onSort}
                  sx={{ color: "text.secondary", textTransform: "none", letterSpacing: 0, fontSize: "0.875rem", fontWeight: 600, py: 2, bgcolor: "background.paper" }}
                />
                <TableCell align="right" sx={{ color: "text.secondary", borderBottom: "1px solid", borderColor: "divider", fontWeight: 600, bgcolor: "background.paper" }}>
                  Actions
                </TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {loading ? (
                <TableRowsSkeleton rows={8} columns={config.columns.length + 2} />
              ) : isError ? (
                <TableRow>
                  <TableCell colSpan={config.columns.length + 2} sx={{ py: 3, borderBottom: "none" }}>
                    <ErrorState message={apiErrorText(error)} onRetry={() => refetch()} />
                  </TableCell>
                </TableRow>
              ) : sorted.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={config.columns.length + 2} sx={{ py: 3, borderBottom: "none" }}>
                    <Mascot pose="nothing-here-yet" subtitle={`No records found for ${config.label}.`} size={120} />
                  </TableCell>
                </TableRow>
              ) : (
                sorted.map((item) => (
                  <TableRow key={item[config.idField]} hover sx={{ "&:last-child td, &:last-child th": { border: 0 } }}>
                    {config.columns.map((col: any) => (
                      <TableCell key={col.field} sx={{ color: "text.primary", borderBottom: "1px solid", borderColor: "divider" }}>
                        {col.render ? col.render(item) : col.type === "boolean" ? (item[col.field] ? "Yes" : "No") : item[col.field]}
                      </TableCell>
                    ))}
                    <TableCell sx={{ borderBottom: "1px solid", borderColor: "divider" }}>
                      <Chip
                        label={item.isActive ? "Active" : "Inactive"}
                        size="small"
                        sx={{
                          bgcolor: item.isActive ? "rgba(16, 185, 129, 0.1)" : "rgba(239, 68, 68, 0.1)",
                          color: item.isActive ? SEMANTIC.successLight : SEMANTIC.dangerLight,
                          fontWeight: 600
                        }}
                      />
                    </TableCell>
                    <TableCell align="right" sx={{ borderBottom: "1px solid", borderColor: "divider" }}>
                      <Tooltip title="Edit Record">
                        <IconButton
                          size="small"
                          onClick={() => handleOpenEdit(item)}
                          sx={{ color: "#38bdf8", mr: 1, "&:hover": { bgcolor: "rgba(56, 189, 248, 0.1)" } }}
                        >
                          <EditRounded fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title={item.isActive ? "Deactivate" : "Activate"}>
                        <IconButton
                          size="small"
                          onClick={() => handleToggleStatus(item)}
                          sx={{
                            color: item.isActive ? SEMANTIC.dangerLight : SEMANTIC.success,
                            "&:hover": { bgcolor: item.isActive ? "rgba(239, 68, 68, 0.1)" : "rgba(16, 185, 129, 0.1)" }
                          }}
                        >
                          <PowerSettingsNewRounded fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableContainer>

      {/* Dynamic Modal */}
      <Dialog open={modalOpen} onClose={handleClose} PaperProps={{ sx: { bgcolor: "background.paper", color: "text.primary", width: "400px" } }}>
        <DialogTitle sx={{ borderBottom: "1px solid", borderColor: "divider", mb: 2 }}>
          {isEditing ? `Edit ${config.label.slice(0, -1)}` : `Add ${config.label.slice(0, -1)}`}
        </DialogTitle>
        <DialogContent>
          <Box sx={{ mt: 1 }}>
            {config.columns.filter((col: { readOnly?: boolean }) => !col.readOnly).map((col: any) => col.type === "boolean" ? (
              <Box key={col.field} sx={{ mb: 2 }}>
                <FormControlLabel
                  control={<Checkbox checked={!!formData[col.field]} onChange={(e) => setFormData({ ...formData, [col.field]: e.target.checked })} />}
                  label={col.label}
                />
                {col.help && <Typography variant="caption" color="text.secondary" sx={{ display: "block", ml: 4 }}>{col.help}</Typography>}
              </Box>
            ) : (
              <TextField
                key={col.field}
                fullWidth
                label={col.label}
                name={col.field}
                value={formData[col.field] || ""}
                onChange={handleChange}
                sx={{
                  mb: 3,
                  "& .MuiOutlinedInput-root": {
                    color: "text.primary",
                    "& fieldset": { borderColor: "divider" },
                    "&:hover fieldset": { borderColor: "divider" },
                    "&.Mui-focused fieldset": { borderColor: BRAND.action },
                  },
                  "& .MuiInputLabel-root": { color: "text.secondary" }
                }}
              />
            ))}
            {selectedType === "surgeryGrade" && (
              <>
                <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>
                  The charge line each fee of this grade is billed by. Set its prices per room class and per insurer list in the Schedule of Charges. Leave one empty to use the standard theatre rate.
                </Typography>
                {GRADE_LINES.map((l) => (
                  <ChargeLinePicker key={l.field} label={l.label} hint={l.hint}
                    value={formData[l.rel] ?? null}
                    onChange={(v) => setFormData({ ...formData, [l.rel]: v, [l.field]: v?.chargeItemId ?? null })} />
                ))}
              </>
            )}
          </Box>
        </DialogContent>
        <DialogActions sx={{ p: 3, pt: 0 }}>
          <Button onClick={handleClose} sx={{ color: "text.secondary" }}>Cancel</Button>
          <Button onClick={handleSubmit} variant="contained">
            Save
          </Button>
        </DialogActions>
      </Dialog>

    </Box>
  );
}
