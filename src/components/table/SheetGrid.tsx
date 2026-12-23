import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ClipboardEvent } from "react";
import { Box } from "@mui/material";
import { alpha } from "@mui/material/styles";
import { BRAND, SEMANTIC } from "@/styles/accents";

/**
 * A spreadsheet-like grid for long lists (Price Book rate cards, set-up lists):
 * click or arrow to a cell, type to change it, paste a block copied from Excel.
 *
 * Only the rows in view are drawn, and only the cell being typed in is an input:
 * an input per row froze big tables before (see MUI inputs in long lists). The
 * grid keeps no data of its own - it shows what `value` says and reports every
 * change (a paste is one call) through `onChange`.
 */

export type SheetColumn = {
  key: string;
  label: string;
  width: number;
  /** Cells the user can type in. */
  editable?: boolean;
  align?: "left" | "right";
};

export type SheetChange = { row: number; col: string; value: string };

const ROW_H = 34;
const HEAD_H = 38;
const OVERSCAN = 8;

export default function SheetGrid<R>({ columns, rows, value, placeholder, changed, invalid, onChange, height, emptyText, grow }: {
  columns: SheetColumn[];
  rows: R[];
  /** The text a cell shows (with unsaved changes applied). */
  value: (row: R, col: string, index: number) => string;
  /** Grey text shown in an empty cell: what applies when it stays empty. */
  placeholder?: (row: R, col: string, index: number) => string;
  /** Unsaved change: tinted. */
  changed?: (row: R, col: string, index: number) => boolean;
  /** Not acceptable as typed: red. */
  invalid?: (row: R, col: string, index: number) => boolean;
  onChange: (changes: SheetChange[]) => void;
  /** Height of the grid area (rows scroll inside it). */
  height: number | string;
  emptyText?: string;
  /** A paste may run past the last row: the changes name rows that do not exist yet, for the caller to add. */
  grow?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewH, setViewH] = useState(600);
  const editable = useMemo(() => columns.map((c, i) => (c.editable ? i : -1)).filter((i) => i >= 0), [columns]);
  const [at, setAt] = useState<{ r: number; c: number }>({ r: 0, c: editable[0] ?? 0 });
  const [editing, setEditing] = useState<string | null>(null);
  // A shorter list (search) must not leave the cursor past its end.
  const atR = Math.min(at.r, Math.max(0, rows.length - 1));
  const template = columns.map((c) => `${c.width}px`).join(" ");
  const totalW = columns.reduce((t, c) => t + c.width, 0);

  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setViewH(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const first = Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN);
  const last = Math.min(rows.length, Math.ceil((scrollTop + viewH) / ROW_H) + OVERSCAN);

  /** Keep the cursor's row in view. */
  const reveal = (r: number) => {
    const el = box.current;
    if (!el) return;
    const top = r * ROW_H, bottom = top + ROW_H + HEAD_H;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (bottom > el.scrollTop + el.clientHeight) el.scrollTop = bottom - el.clientHeight;
  };
  const move = (dr: number, dc: number) => {
    setAt((a) => {
      const r = Math.min(Math.max(0, Math.min(a.r, rows.length - 1) + dr), Math.max(0, rows.length - 1));
      let c = a.c;
      if (dc) {
        const i = editable.indexOf(c);
        c = editable[Math.min(Math.max(0, (i < 0 ? 0 : i) + dc), editable.length - 1)] ?? c;
      }
      reveal(r);
      return { r, c };
    });
  };
  const focusGrid = () => box.current?.focus({ preventScroll: true });
  const commit = (text: string) => {
    const row = rows[atR];
    if (row !== undefined && text !== value(row, columns[at.c].key, atR)) onChange([{ row: atR, col: columns[at.c].key, value: text }]);
    setEditing(null);
  };

  const onKey = (e: KeyboardEvent) => {
    if (editing !== null || !rows.length) return;
    const col = columns[at.c];
    if (e.key === "ArrowDown" || e.key === "Enter") { e.preventDefault(); move(1, 0); }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(-1, 0); }
    else if (e.key === "ArrowRight" || (e.key === "Tab" && !e.shiftKey)) { e.preventDefault(); move(0, 1); }
    else if (e.key === "ArrowLeft" || (e.key === "Tab" && e.shiftKey)) { e.preventDefault(); move(0, -1); }
    else if (e.key === "F2" && col?.editable) { e.preventDefault(); setEditing(value(rows[atR], col.key, atR)); }
    else if ((e.key === "Delete" || e.key === "Backspace") && col?.editable) { e.preventDefault(); onChange([{ row: atR, col: col.key, value: "" }]); }
    else if (e.key === "c" && (e.ctrlKey || e.metaKey) && col) { navigator.clipboard?.writeText(value(rows[atR], col.key, atR)).catch(() => undefined); }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && col?.editable) { e.preventDefault(); setEditing(e.key); }
  };

  // A block copied from Excel: rows by line, cells by tab, laid down from the
  // cursor across the editable columns; whatever runs past the edge is left out.
  const onPaste = (e: ClipboardEvent) => {
    if (editing !== null) return;
    const text = e.clipboardData.getData("text/plain");
    if (!text) return;
    e.preventDefault();
    const lines = text.replace(/\r/g, "").split("\n");
    if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
    const start = Math.max(0, editable.indexOf(at.c));
    const out: SheetChange[] = [];
    lines.forEach((line, i) => {
      const r = atR + i;
      if (r >= rows.length && !grow) return;
      line.split("\t").forEach((cell, j) => {
        const c = editable[start + j];
        if (c !== undefined) out.push({ row: r, col: columns[c].key, value: cell.trim() });
      });
    });
    if (out.length) onChange(out);
  };

  const cellSx = (ci: number) => ({
    px: 1, display: "flex", alignItems: "center", justifyContent: columns[ci].align === "right" ? "flex-end" : "flex-start",
    borderRight: "1px solid", borderColor: "divider", overflow: "hidden", whiteSpace: "nowrap" as const, textOverflow: "ellipsis",
    fontSize: 13.5, fontVariantNumeric: "tabular-nums",
    ...(ci === 0 ? { position: "sticky" as const, left: 0, zIndex: 1, bgcolor: "background.paper" } : {}),
  });

  return (
    <Box ref={box} tabIndex={0} onKeyDown={onKey} onPaste={onPaste} role="grid" aria-rowcount={rows.length}
      onScroll={(e) => setScrollTop((e.target as HTMLDivElement).scrollTop)}
      sx={{ height, overflow: "auto", position: "relative", outline: "none", "&:focus-visible": { boxShadow: `inset 0 0 0 2px ${alpha(BRAND.action, 0.35)}` } }}>
      <Box sx={{ width: totalW, minWidth: "100%" }}>
        <Box role="row" sx={{ display: "grid", gridTemplateColumns: template, height: HEAD_H, position: "sticky", top: 0, zIndex: 2, bgcolor: "background.paper", borderBottom: "1px solid", borderColor: "divider" }}>
          {columns.map((c, ci) => (
            <Box key={c.key} role="columnheader" title={c.label}
              sx={{ ...cellSx(ci), zIndex: ci === 0 ? 3 : undefined, fontWeight: 600, color: "text.secondary", fontSize: 12, textTransform: "uppercase", letterSpacing: 0.4 }}>
              {c.label}
            </Box>
          ))}
        </Box>
        {!rows.length && <Box sx={{ p: 3, color: "text.secondary", fontSize: 14 }}>{emptyText ?? "Nothing to show."}</Box>}
        <Box sx={{ height: rows.length * ROW_H, position: "relative" }}>
          {rows.slice(first, last).map((row, k) => {
            const r = first + k;
            return (
              <Box key={r} role="row" sx={{ display: "grid", gridTemplateColumns: template, height: ROW_H, position: "absolute", top: r * ROW_H, left: 0, right: 0, borderBottom: "1px solid", borderColor: "divider" }}>
                {columns.map((c, ci) => {
                  const isAt = atR === r && at.c === ci;
                  const v = value(row, c.key, r);
                  const bad = invalid?.(row, c.key, r);
                  const dirty = changed?.(row, c.key, r);
                  return (
                    <Box key={c.key} role="gridcell" aria-selected={isAt} title={v.length > 24 ? v : undefined}
                      onMouseDown={(e) => { if (editing === null || !isAt) { e.preventDefault(); if (editing !== null) commitFromInput(); setAt({ r, c: ci }); focusGrid(); } }}
                      onDoubleClick={() => { if (c.editable) setEditing(v); }}
                      sx={{
                        ...cellSx(ci),
                        cursor: c.editable ? "cell" : "default",
                        ...(dirty ? { bgcolor: alpha(SEMANTIC.warning, 0.16) } : {}),
                        ...(bad ? { bgcolor: alpha(SEMANTIC.danger, 0.14), color: SEMANTIC.danger } : {}),
                        ...(isAt ? { boxShadow: `inset 0 0 0 2px ${BRAND.action}` } : {}),
                      }}>
                      {isAt && editing !== null ? (
                        <input autoFocus defaultValue={editing} aria-label={c.label}
                          onFocus={(e) => { const n = e.target.value.length; e.target.setSelectionRange(n, n); }}
                          onBlur={(e) => commit(e.target.value.trim())}
                          onKeyDown={(e) => {
                            const t = (e.target as HTMLInputElement).value.trim();
                            if (e.key === "Enter") { e.preventDefault(); commit(t); move(1, 0); focusGrid(); }
                            else if (e.key === "Tab") { e.preventDefault(); commit(t); move(0, e.shiftKey ? -1 : 1); focusGrid(); }
                            else if (e.key === "Escape") { e.preventDefault(); setEditing(null); focusGrid(); }
                            e.stopPropagation();
                          }}
                          style={{ width: "100%", border: 0, outline: 0, background: "transparent", font: "inherit", textAlign: c.align === "right" ? "right" : "left", padding: 0 }} />
                      ) : v !== "" ? v : (
                        <Box component="span" sx={{ color: "text.disabled" }}>{placeholder?.(row, c.key, r) ?? ""}</Box>
                      )}
                    </Box>
                  );
                })}
              </Box>
            );
          })}
        </Box>
      </Box>
    </Box>
  );

  // Clicking another cell while typing keeps what was typed.
  function commitFromInput() {
    const input = box.current?.querySelector("input");
    if (input) commit(input.value.trim());
  }
}
