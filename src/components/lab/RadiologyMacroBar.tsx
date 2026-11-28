import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button, Menu, MenuItem, ListItemText, IconButton, Divider,
  Dialog, DialogTitle, DialogContent, DialogActions, TextField, Box, Typography, Tooltip,
} from "@mui/material";
import {
  AutoAwesomeMotionRounded, AddRounded, DeleteOutlineRounded, KeyboardArrowDownRounded, EditRounded, TuneRounded,
} from "@mui/icons-material";
import RichTextEditor from "@/components/RichTextEditor";
import { textOf, toEditorHtml, editorValue } from "@/utils/reportHtml";
import { axiosInstance } from "@/api/axios";
import { getApiErrorMessage } from "@/utils/apiError";
import { useToast } from "@/providers/ToastContext";
import { useConfirm } from "@/providers/ConfirmContext";
import { ListSkeleton } from "@/components/TableRowsSkeleton";

export interface RadiologyMacro {
  macroId: string;
  title: string;
  content: string;
}

/**
 * Report templates for radiology, authored where they are used.
 *
 * Deliberately the same shape as the doctor's SOAP template bar: pick one to
 * paste it in, save what you have written as a new one, delete the ones that
 * stopped being useful. A radiologist writing the same "unremarkable" paragraph
 * for the tenth time should be able to keep it without leaving the report.
 *
 * Reading these already worked - the picker existed. Nothing could WRITE one,
 * so the table stayed empty and the picker never had anything to offer.
 *
 * Unlike SOAP templates, these belong to the hospital rather than one author: a
 * reporting standard for a CT abdomen is the department's.
 */
export default function RadiologyMacroBar({
  content, onApply,
}: {
  /** The notes as they stand - what "Save current report" would store. */
  content: string;
  onApply: (m: RadiologyMacro) => void;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  // Manage templates: a list to edit / delete, and a form for a new or edited one.
  const [manageOpen, setManageOpen] = useState(false);
  const [editing, setEditing] = useState<{ macroId: string | null; title: string; content: string } | null>(null);

  const { data: macros = [], isLoading } = useQuery<RadiologyMacro[]>({
    queryKey: ["radiology-macros"],
    queryFn: async () => (await axiosInstance.get("/lab/radiology-macros")).data?.data ?? [],
    // Reference data: the report macros (edits here invalidate it). Re-downloaded on every open before.
    staleTime: 5 * 60_000,
  });

  const apply = (m: RadiologyMacro) => {
    onApply(m);
    setAnchorEl(null);
  };

  const remove = async (e: React.MouseEvent, m: RadiologyMacro) => {
    e.stopPropagation();
    const yes = await confirm({
      title: "Delete template",
      message: `Delete template "${m.title}"? Reports already written keep their text.`,
      confirmText: "Delete",
      destructive: true,
    });
    if (!yes) return;
    try {
      await axiosInstance.delete(`/lab/radiology-macros/${m.macroId}`);
      toast.success("Template deleted");
      await qc.invalidateQueries({ queryKey: ["radiology-macros"] });
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Could not delete the template"));
    }
  };

  const save = async () => {
    if (!name.trim() || !textOf(content)) return;
    setSaving(true);
    try {
      await axiosInstance.post("/lab/radiology-macros", { title: name.trim(), content: editorValue(content) });
      toast.success("Template saved");
      setSaveOpen(false);
      setName("");
      await qc.invalidateQueries({ queryKey: ["radiology-macros"] });
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Could not save the template"));
    } finally {
      setSaving(false);
    }
  };

  const saveEditing = async () => {
    if (!editing || !editing.title.trim() || !textOf(editing.content)) return;
    setSaving(true);
    try {
      const body = { title: editing.title.trim(), content: editorValue(editing.content) };
      if (editing.macroId) await axiosInstance.put(`/lab/radiology-macros/${editing.macroId}`, body);
      else await axiosInstance.post("/lab/radiology-macros", body);
      toast.success("Template saved");
      setEditing(null);
      await qc.invalidateQueries({ queryKey: ["radiology-macros"] });
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Could not save the template"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button
        size="small"
        variant="outlined"
        startIcon={<AutoAwesomeMotionRounded />}
        endIcon={<KeyboardArrowDownRounded />}
        onClick={(e) => setAnchorEl(e.currentTarget)}
        sx={{ textTransform: "none", fontWeight: 600, borderColor: "divider", color: "text.primary" }}
      >
        Templates
      </Button>

      <Menu anchorEl={anchorEl} open={!!anchorEl} onClose={() => setAnchorEl(null)} PaperProps={{ sx: { minWidth: 280, maxHeight: 380 } }}>
        {isLoading ? (
          <ListSkeleton />
        ) : macros.length === 0 ? (
          <Box sx={{ px: 2, py: 1.5, maxWidth: 260 }}>
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
              No templates yet. Write a report, then save it as one to reuse.
            </Typography>
          </Box>
        ) : (
          macros.map((m) => (
            <MenuItem key={m.macroId} onClick={() => apply(m)} sx={{ pr: 1 }}>
              <ListItemText
                primary={m.title}
                secondary={textOf(m.content)}
                primaryTypographyProps={{ fontWeight: 600 }}
                secondaryTypographyProps={{ noWrap: true, fontSize: "0.75rem" }}
              />
              <Tooltip title="Delete">
                <IconButton size="small" onClick={(e) => remove(e, m)} sx={{ ml: 1 }}>
                  <DeleteOutlineRounded fontSize="small" />
                </IconButton>
              </Tooltip>
            </MenuItem>
          ))
        )}

        <Divider />
        <MenuItem
          onClick={() => { setAnchorEl(null); setSaveOpen(true); }}
          disabled={!textOf(content)}
        >
          <AddRounded fontSize="small" style={{ marginRight: 8 }} />
          <ListItemText
            primary="Save current report as template"
            secondary={textOf(content) ? undefined : "Write the report first"}
            primaryTypographyProps={{ fontWeight: 600 }}
            secondaryTypographyProps={{ fontSize: "0.75rem" }}
          />
        </MenuItem>
        <MenuItem onClick={() => { setAnchorEl(null); setManageOpen(true); }}>
          <TuneRounded fontSize="small" style={{ marginRight: 8 }} />
          <ListItemText primary="Manage templates" secondary="Write new ones, edit or delete" primaryTypographyProps={{ fontWeight: 600 }} secondaryTypographyProps={{ fontSize: "0.75rem" }} />
        </MenuItem>
      </Menu>

      {/* Manage templates: the list, and the form for a new or edited one. */}
      <Dialog open={manageOpen && !editing} onClose={() => setManageOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 800 }}>Report templates</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>
            Shared by everyone reporting in this hospital. Write them like a Word document - or paste one from Word - and pick them while reporting.
          </Typography>
          {macros.length === 0 && <Typography variant="body2" sx={{ color: "text.secondary" }}>No templates yet.</Typography>}
          {macros.map((m) => (
            <Box key={m.macroId} sx={{ display: "flex", alignItems: "center", gap: 1, py: 1, borderBottom: "1px solid", borderColor: "divider" }}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>{m.title}</Typography>
                <Typography variant="caption" sx={{ color: "text.secondary", display: "block" }} noWrap>{textOf(m.content)}</Typography>
              </Box>
              <Tooltip title="Edit">
                <IconButton size="small" onClick={() => setEditing({ macroId: m.macroId, title: m.title, content: toEditorHtml(m.content) })}><EditRounded fontSize="small" /></IconButton>
              </Tooltip>
              <Tooltip title="Delete">
                <IconButton size="small" onClick={(e) => remove(e, m)}><DeleteOutlineRounded fontSize="small" /></IconButton>
              </Tooltip>
            </Box>
          ))}
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button startIcon={<AddRounded />} onClick={() => setEditing({ macroId: null, title: "", content: "" })} sx={{ mr: "auto", textTransform: "none", fontWeight: 700 }}>New template</Button>
          <Button onClick={() => setManageOpen(false)} color="inherit">Close</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={!!editing} onClose={() => setEditing(null)} maxWidth="md" fullWidth>
        <DialogTitle sx={{ fontWeight: 800 }}>{editing?.macroId ? "Edit template" : "New template"}</DialogTitle>
        <DialogContent dividers>
          <TextField
            autoFocus fullWidth size="small" label="Template name" sx={{ mb: 2 }}
            placeholder="e.g. USG Abdomen - normal study"
            value={editing?.title ?? ""} onChange={(e) => setEditing((x) => (x ? { ...x, title: e.target.value } : x))}
          />
          <RichTextEditor
            value={editing?.content ?? ""} onChange={(v) => setEditing((x) => (x ? { ...x, content: v } : x))}
            placeholder="Write the template, or paste it from Word" minHeight={260}
          />
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setEditing(null)} color="inherit">Cancel</Button>
          <Button
            variant="contained" disabled={saving || !editing?.title.trim() || !textOf(editing?.content)}
            onClick={saveEditing} sx={{ textTransform: "none", fontWeight: 700 }}
          >
            {saving ? "Saving..." : "Save template"}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={saveOpen} onClose={() => setSaveOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 800 }}>Save as template</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>
            The report text as it stands is stored under this name, for anyone reporting in this hospital.
          </Typography>
          <TextField
            autoFocus fullWidth size="small" label="Template name"
            placeholder="e.g. CT Abdomen - normal study"
            value={name} onChange={(e) => setName(e.target.value)}
          />
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setSaveOpen(false)} color="inherit">Cancel</Button>
          <Button
            variant="contained" onClick={save}
            disabled={saving || !name.trim()}
            sx={{ textTransform: "none", fontWeight: 700 }}
          >
            {saving ? "Saving…" : "Save template"}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
