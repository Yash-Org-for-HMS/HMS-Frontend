import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Stack, Switch, TextField, Tooltip, Typography,
} from "@mui/material";
import { DeleteRounded, EditRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import { getApiErrorMessage } from "@/utils/apiError";
import { useToast } from "@/providers/ToastContext";
import { useConfirm } from "@/providers/ConfirmContext";

type RoomClass = { roomClassId: string; name: string; code: string; sortOrder: number; isActive: boolean };

/**
 * Room classes (General, Private, Deluxe...): the one place they are added,
 * renamed, switched off or deleted - on Wards & beds, beside the beds that
 * use them. The Schedule of Charges prices a charge per class and Bed tariffs
 * prices the rent per class; both only read the list.
 */
export default function RoomClassesDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);

  const { data: roomClasses = [] } = useQuery<RoomClass[]>({
    queryKey: ["soc-room-classes"],
    queryFn: async () => (await axiosInstance.get("/hospital/soc/room-classes")).data.data,
  });
  // The class columns show on the charges list and the tariffs too.
  const changed = () => {
    void qc.invalidateQueries({ queryKey: ["soc-room-classes"] });
    void qc.invalidateQueries({ queryKey: ["bed-tariffs"] });
  };

  const add = async () => {
    if (!newName.trim()) return;
    setBusy(true);
    try { await axiosInstance.post("/hospital/soc/room-classes", { name: newName.trim() }); setNewName(""); changed(); toast.success("Room class added"); }
    catch (e) { toast.error(getApiErrorMessage(e, "Failed to add room class")); }
    finally { setBusy(false); }
  };
  const toggle = async (rc: RoomClass) => {
    try { await axiosInstance.put(`/hospital/soc/room-classes/${rc.roomClassId}`, { isActive: !rc.isActive }); changed(); }
    catch (e) { toast.error(getApiErrorMessage(e, "Failed to update")); }
  };
  const rename = async (rc: RoomClass) => {
    const name = window.prompt("Room class name", rc.name);
    if (name == null || !name.trim() || name.trim() === rc.name) return;
    try { await axiosInstance.put(`/hospital/soc/room-classes/${rc.roomClassId}`, { name: name.trim() }); changed(); }
    catch (e) { toast.error(getApiErrorMessage(e, "Failed to rename")); }
  };
  const remove = async (rc: RoomClass) => {
    const ok = await confirm({ title: "Delete room class?", message: `Delete "${rc.name}"? Any per-room prices set for this class will be removed (charges fall back to their base price).`, confirmText: "Delete", destructive: true });
    if (!ok) return;
    try { await axiosInstance.delete(`/hospital/soc/room-classes/${rc.roomClassId}`); changed(); toast.success("Room class deleted"); }
    catch (e) { toast.error(getApiErrorMessage(e, "Failed to delete")); }
  };

  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Room Classes</DialogTitle>
      <DialogContent>
        <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mb: 1.5 }}>
          Your IPD room tiers (e.g. General, Semi-Private, Private, Deluxe, ICU). Each bed gets one. Room rent and per-room charge prices are set per class; OPD bills use the base price.
        </Typography>
        <Box sx={{ display: "flex", gap: 1, mb: 2 }}>
          <TextField size="small" fullWidth placeholder="New room class name" value={newName}
            onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") add(); }} />
          <Button variant="contained" onClick={add} disabled={busy || !newName.trim()}>Add</Button>
        </Box>
        <Stack spacing={0.5}>
          {roomClasses.length === 0 && <Typography variant="body2" sx={{ color: "text.secondary", textAlign: "center", py: 2 }}>No room classes yet.</Typography>}
          {roomClasses.map((rc) => (
            <Box key={rc.roomClassId} sx={{ display: "flex", alignItems: "center", gap: 1, py: 0.5, borderBottom: "1px solid", borderColor: "divider" }}>
              <Typography sx={{ flex: 1, fontWeight: 600, color: rc.isActive ? "text.primary" : "text.disabled" }}>{rc.name}</Typography>
              {!rc.isActive && <Chip label="Inactive" size="small" sx={{ height: 18, fontSize: "0.625rem" }} />}
              <Tooltip title="Rename"><IconButton size="small" onClick={() => rename(rc)}><EditRounded fontSize="small" /></IconButton></Tooltip>
              <Switch size="small" checked={rc.isActive} onChange={() => toggle(rc)} />
              <Tooltip title="Delete"><IconButton size="small" onClick={() => remove(rc)}><DeleteRounded fontSize="small" sx={{ color: "error.main" }} /></IconButton></Tooltip>
            </Box>
          ))}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button variant="contained" onClick={onClose}>Done</Button>
      </DialogActions>
    </Dialog>
  );
}
