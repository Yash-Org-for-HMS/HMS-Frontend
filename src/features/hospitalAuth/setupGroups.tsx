import { lazy, type ComponentType, type ReactElement } from "react";
import {
  AccountTreeRounded, SchemaRounded, BadgeRounded, HotelRounded, MedicalServicesRounded,
  MedicationRounded, VaccinesRounded, MonitorHeartRounded, DynamicFormRounded, DatasetRounded,
} from "@mui/icons-material";
import { hospitalPageVisible } from "@/constants/roles";

export interface SetupGroupTab {
  path: string;
  label: string;
  icon: ReactElement;
  /** The page, loaded when its tab first opens. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each page has its own props
  Page: ComponentType<any>;
  props?: Record<string, unknown>;
  /** Plan module the page needs; the tab stays, the page shows the upgrade note. */
  module?: string;
  feature?: string;
  needs?: string[];
  adminOnly?: boolean;
}

export interface SetupGroupDef { title: string; tabs: SetupGroupTab[] }

// Each group is one sidebar entry; every tab keeps its old address, access rule
// and page (header and buttons included), so links and bookmarks still work.
export const PEOPLE: SetupGroupDef = {
  title: "People",
  tabs: [
    { path: "/hospital/staff", label: "Staff Directory", icon: <AccountTreeRounded fontSize="small" />, Page: lazy(() => import("./staff/StaffDirectory")), adminOnly: true, needs: ["H_ADMIN", "HR_ADMIN"] },
    { path: "/hospital/organogram", label: "Organisation chart", icon: <SchemaRounded fontSize="small" />, Page: lazy(() => import("./staff/Organogram")), adminOnly: true, needs: ["H_ADMIN", "HR_ADMIN", "B_ADMIN"] },
    { path: "/hospital/users", label: "Logins & roles", icon: <BadgeRounded fontSize="small" />, Page: lazy(() => import("./users/UsersList")), adminOnly: true, needs: ["H_ADMIN"] },
  ],
};

export const FACILITY: SetupGroupDef = {
  title: "Wards & theatres",
  tabs: [
    { path: "/hospital/facility-setup", label: "Ward & Bed Setup", icon: <HotelRounded fontSize="small" />, Page: lazy(() => import("./settings/FacilitySetup")), adminOnly: true, module: "IPD", feature: "Ward & Bed Setup" },
    { path: "/hospital/theatres", label: "Operating Theatres", icon: <MedicalServicesRounded fontSize="small" />, Page: lazy(() => import("@/features/ipd/TheatreBoard")), props: { manage: true }, adminOnly: true, module: "IPD", feature: "Operating Theatres" },
  ],
};

export const CLINICAL_LISTS: SetupGroupDef = {
  title: "Clinical lists",
  tabs: [
    { path: "/hospital/medicines", label: "Medicine Catalog", icon: <MedicationRounded fontSize="small" />, Page: lazy(() => import("@/features/pharmacy/MedicineCatalog")), adminOnly: true, module: "Pharmacy", feature: "Medicine Catalog" },
    { path: "/hospital/vaccines", label: "Vaccine Catalog", icon: <VaccinesRounded fontSize="small" />, Page: lazy(() => import("./settings/VaccineCatalog")), adminOnly: true },
    { path: "/hospital/ward-chart", label: "Ward Chart Settings", icon: <MonitorHeartRounded fontSize="small" />, Page: lazy(() => import("./settings/WardChartSettings")), adminOnly: true, module: "IPD", feature: "Ward Chart Settings" },
    { path: "/hospital/form-builder", label: "Form Builder", icon: <DynamicFormRounded fontSize="small" />, Page: lazy(() => import("./formBuilder/FormTemplatesList")), adminOnly: true },
    { path: "/hospital/lookups", label: "Dropdown lists", icon: <DatasetRounded fontSize="small" />, Page: lazy(() => import("./settings/LookupManager")), adminOnly: true },
  ],
};

/** The tabs of a group this login may see. */
export function visibleTabs(group: SetupGroupDef, user: Parameters<typeof hospitalPageVisible>[0]): SetupGroupTab[] {
  return group.tabs.filter((t) => hospitalPageVisible(user, t));
}
