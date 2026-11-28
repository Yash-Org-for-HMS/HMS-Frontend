import { useQuery } from "@tanstack/react-query";
import { TextField, MenuItem } from "@mui/material";
import { axiosInstance } from "@/api/axios";
import { formatDate } from "@/utils/format";

/**
 * Which batch a medicine is given from. "Earliest expiry first" is the default
 * (what happens when nobody picks); a pharmacist can choose a box instead. If
 * the chosen batch has fewer than needed, the rest comes from the next
 * earliest-expiry batches, so the sale is never blocked. Expired batches are
 * never offered.
 */

export interface SellableBatch {
  inventoryId: string;
  batchNumber: string;
  expiryDate: string;
  availableQuantity: number;
}

export default function BatchSelect({ medicineId, branchId, value, onChange, quantity, disabled }: {
  medicineId: string;
  /** The stay's branch for a ward issue; none = the branch in use (the counter). */
  branchId?: string | null;
  value: string | null | undefined;
  onChange: (inventoryId: string | null) => void;
  /** Units needed, to say when the chosen batch cannot cover them alone. */
  quantity?: number;
  disabled?: boolean;
}) {
  const { data: batches = [], isLoading } = useQuery<SellableBatch[]>({
    queryKey: ["sellable-batches", medicineId, branchId ?? ""],
    queryFn: async () => (await axiosInstance.get(`/pharmacy/medicines/${medicineId}/batches`, { params: branchId ? { branchId } : {} })).data.data,
    staleTime: 30_000,
  });
  // A batch chosen earlier that has since run out or expired falls back to the default.
  const chosen = batches.find((b) => b.inventoryId === value);
  const short = chosen && quantity != null && quantity > chosen.availableQuantity;

  return (
    <TextField
      select size="small" fullWidth label="Batch" disabled={disabled || isLoading}
      value={chosen ? chosen.inventoryId : ""}
      onChange={(e) => onChange(e.target.value || null)}
      helperText={short ? `Only ${chosen!.availableQuantity} in this batch - the rest from the next batch` : undefined}
      // Show "Earliest expiry first" in the closed field too, not an empty box.
      SelectProps={{ displayEmpty: true }}
      InputLabelProps={{ shrink: true }}
      sx={{ minWidth: 200, "& .MuiFormHelperText-root": { color: "warning.main", mx: 0 } }}
    >
      <MenuItem value="">Earliest expiry first{batches[0] ? ` (${batches[0].batchNumber})` : ""}</MenuItem>
      {batches.map((b) => (
        <MenuItem key={b.inventoryId} value={b.inventoryId}>
          {b.batchNumber} · exp {formatDate(b.expiryDate)} · {b.availableQuantity} left
        </MenuItem>
      ))}
    </TextField>
  );
}
