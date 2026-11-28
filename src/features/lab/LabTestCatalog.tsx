import DepartmentCatalog from "@/components/lab/DepartmentCatalog";

/**
 * The lab's own list of tests: rename, units and normal ranges for everyone in
 * the lab; prices, new tests and switching off for the Lab In-charge (or the
 * hospital admin). It is the Schedule of Charges itself - see DepartmentCatalog.
 */
export default function LabTestCatalog() {
  return <DepartmentCatalog kind="LAB" />;
}
