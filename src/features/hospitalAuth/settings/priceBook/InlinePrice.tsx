import { InputBase } from "@mui/material";

/**
 * A price that reads as plain text and becomes a box on hover / click. Empty
 * shows, in grey, the price that applies when it is left empty (the normal
 * price, "same as OPD"...). A changed value is tinted until it is saved.
 *
 * disableInjectingGlobalStyles: every MUI input otherwise adds its own global
 * <style> (autofill keyframes) when it mounts. A list with hundreds of price
 * boxes then adds hundreds of style sheets, each restyling the whole page - a
 * 500-row list took over a minute. The page's other inputs inject them once.
 */
export default function InlinePrice({ value, placeholder, onChange, label, changed, disabled, width = 96 }: {
  value: string; placeholder?: string; onChange: (v: string) => void; label: string; changed?: boolean; disabled?: boolean; width?: number;
}) {
  return (
    <InputBase
      disableInjectingGlobalStyles
      value={value}
      placeholder={placeholder}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ""))}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
      inputProps={{ inputMode: "decimal", "aria-label": label, title: placeholder && !value ? `Empty: ${placeholder} applies` : undefined }}
      sx={{
        width, px: 1, py: 0.25, borderRadius: 1.5, border: "1px solid transparent", fontSize: 14.5, fontVariantNumeric: "tabular-nums",
        bgcolor: changed ? "rgba(245, 158, 11, 0.14)" : "transparent",
        "&:hover": { borderColor: disabled ? "transparent" : "divider" },
        "&.Mui-focused": { borderColor: "primary.main", bgcolor: "background.paper" },
        "& input": { textAlign: "right", p: 0.5 },
        "& input::placeholder": { color: "text.disabled", opacity: 1 },
      }}
    />
  );
}
