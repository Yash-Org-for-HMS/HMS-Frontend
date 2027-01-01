import { useState, type ReactNode } from "react";
import {
  Box, Collapse, List, ListItem, ListItemButton, ListItemIcon, ListItemText, Typography, Badge,
} from "@mui/material";
import type { SxProps, Theme } from "@mui/material";
import { LockRounded, ExpandMoreRounded } from "@mui/icons-material";
import { SEMANTIC, NEUTRAL, alpha, BRAND } from "@/styles/accents";
import { isNavItemActive } from "./navActive";
import ScrollFade from "./ScrollFade";

export interface SidebarNavItem {
  text: string;
  icon: ReactNode;
  path: string;
  /** Other addresses this entry stands for (a page whose tabs keep their own paths). */
  alsoActiveFor?: string[];
  /** Group heading this entry sits under. */
  section: string;
  /** Count shown on the icon; 0 or absent renders nothing. */
  badge?: number;
  /** Module this entry belongs to - locked when the tenant lacks it. */
  module?: string;
  /**
   * Pages listed under this entry, which then opens and closes instead of
   * navigating (path is ignored). It opens by itself while one of them is current.
   */
  children?: SidebarNavChild[];
}

export interface SidebarNavChild {
  text: string;
  path: string;
  module?: string;
}

const isOn = (currentPath: string, item: { path: string; alsoActiveFor?: string[] }) =>
  isNavItemActive(currentPath, item.path) || !!item.alsoActiveFor?.some((p) => isNavItemActive(currentPath, p));

/**
 * The panel sidebar's navigation list: section headings, active state, module
 * locks and badges.
 *
 * Was five copies (doctor, nurse, lab, pharmacy, hospital-admin) that had
 * drifted - active tint 0.08 in three and 0.12 in two - and needed the same
 * one-line edit pasted into all five twice. Settled here on the majority.
 *
 * Reception and the platform console keep their own rendering: one draws a
 * selection indicator this has no concept of, the other reads a different auth
 * context. Both still use the shared active-path rule.
 */
export default function SidebarNav({
  items,
  currentPath,
  onNavigate,
  isLocked,
  openAll = false,
  sx,
}: {
  items: SidebarNavItem[];
  /** Usually `location.pathname`. */
  currentPath: string;
  onNavigate: (path: string) => void;
  /** Whether this entry's module is unavailable to the tenant. */
  isLocked?: (item: SidebarNavItem) => boolean;
  /** Every group open (the hospital admin's find box, showing what matched). */
  openAll?: boolean;
  /** Extra styling for the <List> - panels differ only in padding. */
  sx?: SxProps<Theme>;
}) {
  // A group the user opened or closed stays that way; one they have not touched
  // is open while it holds the current page.
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const activeGroup = items.find((i) => i.children?.some((c) => isOn(currentPath, c)))?.text;
  const isGroupOpen = (text: string) => openAll || (chosen[text] ?? text === activeGroup);
  const toggle = (text: string) => setChosen((prev) => ({ ...prev, [text]: !isGroupOpen(text) }));

  return (
    // ScrollFade owns the scrolling and the flex sizing; the List just draws.
    <ScrollFade>
      <List sx={{ px: 2, pt: 2, ...sx }}>
      {items.map((item, idx, arr) => {
        const group = !!item.children?.length;
        const isOpen = group && isGroupOpen(item.text);
        // A group is never the current page itself; holding it only tints the row.
        const isActive = !group && isOn(currentPath, item);
        const lit = isActive || (group && activeGroup === item.text);
        const locked = isLocked?.(item) ?? false;
        // First row of its section, not merely a change from the previous row -
        // so an entry listed away from its group cannot print the heading twice.
        const startsSection = arr.findIndex((m) => m.section === item.section) === idx;
        return (
          <Box key={item.text}>
            {startsSection && (
              <Typography
                variant="caption"
                sx={{
                  display: "block", color: "text.secondary", fontWeight: 700, letterSpacing: 0.8,
                  textTransform: "uppercase", fontSize: "0.75rem", px: 1.5, pt: idx === 0 ? 0 : 1.75, pb: 0.5,
                }}
              >
                {item.section}
              </Typography>
            )}
            <ListItem disablePadding sx={{ mb: 0.5 }}>
              <ListItemButton
                onClick={() => (group ? toggle(item.text) : onNavigate(item.path))}
                aria-expanded={group ? isOpen : undefined}
                sx={{
                  borderRadius: 2,
                  bgcolor: isActive ? alpha(BRAND.action, 0.08) : "transparent",
                  "&:hover": { bgcolor: "action.hover" },
                  transition: "background-color 0.15s ease",
                }}
              >
                <ListItemIcon sx={{ minWidth: 40, color: lit ? BRAND.action : NEUTRAL.muted, opacity: locked ? 0.55 : 1 }}>
                  {/* Badge only where a panel supplies one; a zero renders nothing. */}
                  {item.badge ? (
                    <Badge badgeContent={locked ? 0 : item.badge} color="error" max={99} overlap="circular">
                      {item.icon}
                    </Badge>
                  ) : (
                    item.icon
                  )}
                </ListItemIcon>
                <ListItemText
                  primary={item.text}
                  primaryTypographyProps={{
                    fontSize: "0.875rem",
                    // 600/700, not 500/600: Segoe UI on Windows 10 has no 500 face, so
                    // "medium" fell back to Regular there while Windows 11 drew it
                    // heavier, and the same sidebar looked thin on one machine and
                    // bold on the other. Semibold and Bold exist on both.
                    fontWeight: lit ? 700 : 600,
                    color: lit ? BRAND.action : NEUTRAL.muted,
                    sx: { opacity: locked ? 0.6 : 1 },
                  }}
                />
                {locked && <LockRounded sx={{ fontSize: 15, color: SEMANTIC.warning, ml: 1, flexShrink: 0 }} />}
                {group && (
                  <ExpandMoreRounded
                    sx={{ fontSize: 20, color: NEUTRAL.muted, ml: 1, flexShrink: 0, transition: "transform 0.15s ease", transform: isOpen ? "rotate(180deg)" : "none" }}
                  />
                )}
              </ListItemButton>
            </ListItem>
            {group && (
              <Collapse in={isOpen} timeout="auto" unmountOnExit>
                <List disablePadding sx={{ ml: 3.25, pl: 1.25, mb: 0.5, borderLeft: "1px solid", borderColor: "divider" }}>
                  {item.children!.map((child) => {
                    const on = isOn(currentPath, child);
                    const childLocked = isLocked?.({ ...child, icon: null, section: item.section }) ?? false;
                    return (
                      <ListItem key={child.path} disablePadding sx={{ mb: 0.25 }}>
                        <ListItemButton
                          onClick={() => onNavigate(child.path)}
                          sx={{ borderRadius: 2, py: 0.6, bgcolor: on ? alpha(BRAND.action, 0.08) : "transparent", "&:hover": { bgcolor: "action.hover" } }}
                        >
                          <ListItemText
                            primary={child.text}
                            primaryTypographyProps={{
                              fontSize: "0.84rem",
                              fontWeight: on ? 700 : 600,
                              color: on ? BRAND.action : NEUTRAL.muted,
                              sx: { opacity: childLocked ? 0.6 : 1 },
                            }}
                          />
                          {childLocked && <LockRounded sx={{ fontSize: 14, color: SEMANTIC.warning, ml: 1, flexShrink: 0 }} />}
                        </ListItemButton>
                      </ListItem>
                    );
                  })}
                </List>
              </Collapse>
            )}
          </Box>
        );
      })}
      </List>
    </ScrollFade>
  );
}
