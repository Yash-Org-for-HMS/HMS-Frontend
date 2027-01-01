import { Box } from "@mui/material";
import PageHeader from "@/components/layout/PageHeader";
import { WriteOffsWaiting } from "./StoreWriteOffs";

/**
 * The admin's place to decide central store write-offs (Dec 31 audit M19). The
 * store raises them on Ward Stock, which is not in the admin menu; without this
 * page an admin was told one waits and had nowhere to open it.
 */
export default function StockWriteOffApprovals() {
  return (
    <Box>
      <PageHeader
        title="Stock write-offs"
        subtitle="Expired, damaged or lost stock the central store wants to write off, over the approval limit. The stock stays until you approve."
      />
      <WriteOffsWaiting onDecided={() => undefined} showEmpty />
    </Box>
  );
}
