import { Box, Typography, type TypographyProps } from "@mui/material";
import { sanitizeRichText } from "@/utils/sanitizeHtml";
import { isHtml } from "@/utils/reportHtml";

/**
 * A radiology report's text on screen. A formatted report (written in the
 * editor) is shown with its formatting, cleaned of anything but the editor's
 * own tags; an older plain-text report is shown exactly as before.
 */
export default function ReportText({ text, variant = "body2", sx }: { text: string; variant?: TypographyProps["variant"]; sx?: TypographyProps["sx"] }) {
  if (!isHtml(text)) return <Typography variant={variant} sx={{ whiteSpace: "pre-wrap", ...sx }}>{text}</Typography>;
  return (
    <Typography
      variant={variant}
      component="div"
      sx={{ "& p": { m: 0, mb: 0.5 }, "& ul, & ol": { my: 0.5, pl: 2.5 }, "& h1, & h2, & h3, & h4": { fontSize: "1em", fontWeight: 700, m: 0, mb: 0.5 }, ...sx }}
    >
      <Box dangerouslySetInnerHTML={{ __html: sanitizeRichText(text) }} />
    </Typography>
  );
}
