import { Alert, Button } from "@mui/material";
import { Link as RouterLink } from "react-router-dom";
import { PriceChangeRounded } from "@mui/icons-material";

/**
 * Prices are changed in one place: the Price Book. Old screens show their
 * prices read-only and point here, opening the right list (`view` = a category
 * id or a Price Book list id).
 */

export default function EditInPriceBook({ view, text = "Prices are changed in the Price Book." }: { view?: string; text?: string }) {
  return (
    <Alert severity="info" icon={<PriceChangeRounded fontSize="small" />} sx={{ alignItems: "center", py: 0.25 }}
      action={(
        <Button component={RouterLink} to={`/hospital/price-book${view ? `?view=${encodeURIComponent(view)}` : ""}`} size="small" sx={{ textTransform: "none", fontWeight: 700, whiteSpace: "nowrap" }}>
          Edit in Price Book
        </Button>
      )}>
      {text}
    </Alert>
  );
}
