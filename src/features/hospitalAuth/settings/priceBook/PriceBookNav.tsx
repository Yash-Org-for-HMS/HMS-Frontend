import { useState } from "react";
import { Box, Paper, List, ListItemButton, ListItemText, Collapse, Divider, Chip, Typography } from "@mui/material";
import { ExpandLessRounded, ExpandMoreRounded } from "@mui/icons-material";
import { BRAND } from "@/styles/accents";

/**
 * The Price Book's list picker: groups that open and close, in the same look as
 * the reports pages' picker (ReportNavLayout). A group holding the open list
 * starts open; a closed group holding it keeps a dot.
 */
export type NavItem = { key: string; label: string; count?: number };
export type NavGroup = { heading: string; items: NavItem[] };

export default function PriceBookNav({ groups, active, onSelect, accent = BRAND.action }: { groups: NavGroup[]; active: string | null; onSelect: (key: string) => void; accent?: string }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  return (
    <Paper elevation={0} sx={{ borderRadius: 3, border: "1px solid", borderColor: "divider", overflow: "auto", height: { md: "100%" } }}>
      <List dense disablePadding>
        {groups.map((g, gi) => {
          const hasActive = g.items.some((i) => i.key === active);
          const isOpen = open[g.heading] ?? hasActive;
          return (
            <Box key={g.heading}>
              {gi > 0 && <Divider />}
              <ListItemButton onClick={() => setOpen((o) => ({ ...o, [g.heading]: !isOpen }))} sx={{ py: 0.75, "&:hover": { bgcolor: "action.hover" } }}>
                <ListItemText primary={g.heading} primaryTypographyProps={{ fontWeight: 800, fontSize: "0.6875rem", letterSpacing: 0.5, textTransform: "uppercase", color: hasActive && !isOpen ? accent : "text.secondary" }} />
                {!isOpen && hasActive && (
                  <Chip size="small" label="•" sx={{ height: 16, width: 16, mr: 0.5, bgcolor: `${accent}22`, color: accent, "& .MuiChip-label": { p: 0, fontWeight: 900 } }} />
                )}
                {isOpen ? <ExpandLessRounded fontSize="small" sx={{ color: "text.secondary" }} /> : <ExpandMoreRounded fontSize="small" sx={{ color: "text.secondary" }} />}
              </ListItemButton>
              <Collapse in={isOpen} timeout="auto" unmountOnExit>
                {g.items.map((it) => {
                  const on = active === it.key;
                  return (
                    <ListItemButton key={it.key} selected={on} onClick={() => onSelect(it.key)}
                      sx={{ py: 0.75, pl: 2.5, "&.Mui-selected": { bgcolor: `${accent}14`, borderRight: `3px solid ${accent}` }, "&.Mui-selected:hover": { bgcolor: `${accent}22` } }}>
                      <ListItemText primary={it.label} primaryTypographyProps={{ fontSize: "0.875rem", fontWeight: on ? 700 : 500, color: on ? accent : "text.primary" }} />
                      {it.count != null && <Typography variant="caption" sx={{ color: "text.disabled" }}>{it.count}</Typography>}
                    </ListItemButton>
                  );
                })}
              </Collapse>
            </Box>
          );
        })}
      </List>
    </Paper>
  );
}
