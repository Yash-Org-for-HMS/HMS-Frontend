import DepartmentCatalog from "@/components/lab/DepartmentCatalog";

/**
 * Radiology's own list of scans: renaming for the team; prices, new scans and
 * switching off for the Radiology In-charge (or the hospital admin). It is the
 * Schedule of Charges itself - see DepartmentCatalog.
 */
export default function RadiologyCatalog() {
  return <DepartmentCatalog kind="RADIOLOGY" />;
}
