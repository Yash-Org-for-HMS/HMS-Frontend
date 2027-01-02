import type { ReactNode } from "react";
import {
  DashboardRounded, LocalHospitalRounded, DomainRounded, GroupsRounded, PriceChangeRounded, ListAltRounded,
  PeopleRounded, LocalHotelRounded, ReceiptLongRounded, Inventory2Rounded, AssessmentRounded, ChecklistRounded,
} from "@mui/icons-material";
import { hospitalPageVisible, type RoleHolder } from "@/constants/roles";
import type { SidebarNavItem } from "@/components/layout/SidebarNav";

/** One page of the hospital admin menu and who it is offered to. */
export interface HospitalMenuPage {
  text: string;
  path: string;
  /** Admins only (org or branch). */
  adminOnly?: boolean;
  /** Only these roles: the server refuses everyone else. */
  needs?: string[];
  /** Plan module the page belongs to: shown with a lock when the plan lacks it. */
  module?: string;
}

export interface HospitalMenuEntry {
  text: string;
  icon: ReactNode;
  section: string;
  /** A page of its own ... */
  page?: HospitalMenuPage;
  /** ... or a category that opens to list its pages. */
  pages?: HospitalMenuPage[];
}

const SET_UP = "Set up";
const DAILY = "Daily work";
const REPORTS = "Reports";

/**
 * The hospital admin sidebar, one entry per category. The set-up categories
 * run in the order a hospital is set up, and so do the pages inside them:
 * profile, settings and modules first; departments before the wards, doctors
 * and staff that belong to them; wards, room classes and beds, then theatres;
 * the charges list after the wards (a charge can be priced by room class),
 * then the Price Book, which prices what exists but adds nothing. Each page
 * keeps its own address, page and access rule.
 */
export const HOSPITAL_MENU: HospitalMenuEntry[] = [
  { text: "Dashboard", icon: <DashboardRounded />, section: "Overview", page: { text: "Dashboard", path: "/hospital/dashboard" } },

  // Every set-up step with where it stands, and its lists as grids (backend: H_ADMIN/B_ADMIN).
  // A filled workbook is still uploaded from there.
  { text: "Setup Center", icon: <ChecklistRounded />, section: SET_UP, page: { text: "Setup Center", path: "/hospital/setup-center", adminOnly: true, needs: ["H_ADMIN", "B_ADMIN"] } },

  { text: "Hospital", icon: <LocalHospitalRounded />, section: SET_UP, pages: [
    { text: "Organisation profile", path: "/hospital/profile", adminOnly: true, needs: ["H_ADMIN"] },
    { text: "Settings", path: "/hospital/settings", adminOnly: true, needs: ["H_ADMIN"] },
    { text: "Branches", path: "/hospital/branches", adminOnly: true, needs: ["H_ADMIN"] },
    { text: "Modules", path: "/hospital/module-access", adminOnly: true, needs: ["H_ADMIN"] },
    // The plan, its bills and Pay now. The server serves it to H_ADMIN only.
    { text: "Subscription", path: "/hospital/subscription", adminOnly: true, needs: ["H_ADMIN"] },
    { text: "Branch settings", path: "/hospital/branch-settings", adminOnly: true, needs: ["B_ADMIN"] },
  ] },
  // Backend restricts wards and theatres strictly to H_ADMIN/B_ADMIN (requireRole,
  // no permission-code bypass) - adminOnly matches that exactly.
  { text: "Facility", icon: <DomainRounded />, section: SET_UP, pages: [
    { text: "Departments", path: "/hospital/departments", adminOnly: true },
    { text: "Wards & beds", path: "/hospital/facility-setup", adminOnly: true, module: "IPD" },
    { text: "Operating Theatres", path: "/hospital/theatres", adminOnly: true, module: "IPD" },
  ] },
  // Staff Directory is the one place a person is added; Logins & roles manages
  // the logins themselves.
  { text: "People", icon: <GroupsRounded />, section: SET_UP, pages: [
    { text: "Staff Directory", path: "/hospital/staff", adminOnly: true, needs: ["H_ADMIN", "HR_ADMIN"] },
    { text: "Doctors", path: "/hospital/doctors", adminOnly: true },
    { text: "Organisation chart", path: "/hospital/organogram", adminOnly: true, needs: ["H_ADMIN", "HR_ADMIN", "B_ADMIN"] },
    { text: "Logins & roles", path: "/hospital/users", adminOnly: true, needs: ["H_ADMIN"] },
  ] },
  { text: "Pricing", icon: <PriceChangeRounded />, section: SET_UP, pages: [
    { text: "Schedule of Charges", path: "/hospital/soc", adminOnly: true },
    { text: "Price Book", path: "/hospital/price-book", adminOnly: true },
    { text: "GST", path: "/hospital/gst", adminOnly: true },
    // Insurers, TPAs and schemes, and the rate list each bills by (backend: hospital admin only).
    { text: "Insurance & TPA", path: "/hospital/insurance", adminOnly: true, needs: ["H_ADMIN"] },
  ] },
  { text: "Catalogs", icon: <ListAltRounded />, section: SET_UP, pages: [
    { text: "Medicines", path: "/hospital/medicines", adminOnly: true, module: "Pharmacy" },
    { text: "Vaccines", path: "/hospital/vaccines", adminOnly: true },
    { text: "Ward chart", path: "/hospital/ward-chart", adminOnly: true, module: "IPD" },
    { text: "Form Builder", path: "/hospital/form-builder", adminOnly: true },
    { text: "Dropdown lists", path: "/hospital/lookups", adminOnly: true },
  ] },

  // Hospital-wide, read-oriented windows into day-to-day activity. Admin-only
  // (mirrors the backend org-wide data view); these reuse the reception/IPD
  // pages, mounted under the admin shell.
  { text: "Patients", icon: <PeopleRounded />, section: DAILY, pages: [
    { text: "All Patients", path: "/hospital/patients", adminOnly: true },
    { text: "Appointments", path: "/hospital/appointments", adminOnly: true },
    { text: "Patient Queue", path: "/hospital/queue", adminOnly: true },
  ] },
  { text: "IPD", icon: <LocalHotelRounded />, section: DAILY, pages: [
    { text: "Admissions", path: "/hospital/ipd/admissions", adminOnly: true, module: "IPD" },
    { text: "Bed Board", path: "/hospital/ipd/beds", adminOnly: true, module: "IPD" },
    { text: "Operating List", path: "/hospital/ipd/ot-schedule", adminOnly: true, module: "IPD" },
  ] },
  { text: "Billing", icon: <ReceiptLongRounded />, section: DAILY, pages: [
    { text: "Billing Overview", path: "/hospital/billing", adminOnly: true, module: "Billing" },
    // Admin-only by design: raising a refund and approving it have to be
    // different people, so this never appears for the desk that raises them.
    { text: "Refund Approvals", path: "/hospital/refund-approvals", adminOnly: true, module: "Billing" },
    // The store raises these on Ward Stock; admins decide here.
    { text: "Stock write-offs", path: "/hospital/stock-write-offs", adminOnly: true, module: "IPD" },
  ] },
  { text: "Store room", icon: <Inventory2Rounded />, section: DAILY, page: { text: "Store room", path: "/hospital/store-room", adminOnly: true } },

  { text: "Reports", icon: <AssessmentRounded />, section: REPORTS, pages: [
    { text: "Reports", path: "/hospital/reports" },
    // Admin-only: its endpoint (/billing/analytics) is admin-gated.
    { text: "Financial Analytics", path: "/hospital/financials", adminOnly: true, module: "Billing" },
    { text: "GST Report", path: "/hospital/gst-report", adminOnly: true, module: "Billing" },
    { text: "Audit Logs", path: "/hospital/audit-logs", adminOnly: true },
  ] },
];

/**
 * The menu this login gets: each page by its own rule (hospitalPageVisible); a
 * category shows when at least one of its pages does, listing only those.
 */
export function visibleHospitalMenu(user: RoleHolder | null | undefined, menu: HospitalMenuEntry[] = HOSPITAL_MENU): SidebarNavItem[] {
  return menu.flatMap((e): SidebarNavItem[] => {
    if (e.page) {
      return hospitalPageVisible(user, e.page) ? [{ text: e.text, icon: e.icon, section: e.section, path: e.page.path, module: e.page.module }] : [];
    }
    const shown = (e.pages ?? []).filter((p) => hospitalPageVisible(user, p));
    if (!shown.length) return [];
    return [{
      text: e.text, icon: e.icon, section: e.section, path: shown[0].path,
      children: shown.map((p) => ({ text: p.text, path: p.path, module: p.module })),
    }];
  });
}

/**
 * The sidebar's find box: only the pages whose name (or address, so "soc" or
 * "gst" finds them too) has what was typed, each under its category. A typed
 * category name keeps all of its pages. Empty = the menu as it is.
 */
/** Words people use for a page that its name does not say ("rates" for the price lists). */
const FIND_WORDS: Record<string, string> = {
  "/hospital/profile": "hospital name address gst logo registration licence",
  "/hospital/settings": "sms messages timings tax hospital settings",
  "/hospital/module-access": "features plan",
  "/hospital/subscription": "plan invoice payment pay dolphin bill renew licence",
  "/hospital/departments": "speciality specialty opd",
  "/hospital/facility-setup": "beds rooms floors wards building icu",
  "/hospital/theatres": "ot operation theatre surgery",
  "/hospital/staff": "employees nurses add staff people hr",
  "/hospital/doctors": "consultant fees opd hours schedule",
  "/hospital/users": "login password user access roles permissions",
  "/hospital/soc": "rates prices charges tariff services lab radiology fees",
  "/hospital/price-book": "rates prices tariff",
  "/hospital/gst": "gst tax hsn sac rate room rent",
  "/hospital/insurance": "tpa insurer rate list cashless claims corporate cghs",
  "/hospital/medicines": "drugs pharmacy formulary",
  "/hospital/vaccines": "immunisation immunization",
  "/hospital/form-builder": "forms templates",
  "/hospital/lookups": "dropdown options lists masters",
  "/hospital/appointments": "booking opd visits",
  "/hospital/queue": "token waiting",
  "/hospital/ipd/admissions": "inpatient admit discharge ipd",
  "/hospital/ipd/beds": "occupancy beds ward",
  "/hospital/ipd/ot-schedule": "surgery theatre ot",
  "/hospital/billing": "invoices bills payments collections",
  "/hospital/refund-approvals": "refunds void approve",
  "/hospital/stock-write-offs": "expired damaged stock approve",
  "/hospital/store-room": "stores inventory consumables indent",
  "/hospital/financials": "revenue income analytics money",
  "/hospital/gst-report": "tax gstr",
  "/hospital/audit-logs": "history who changed activity log",
};

export function filterHospitalMenu(items: SidebarNavItem[], typed: string): SidebarNavItem[] {
  const q = typed.trim().toLowerCase();
  if (!q) return items;
  const hit = (x: { text: string; path: string }) =>
    x.text.toLowerCase().includes(q) || x.path.toLowerCase().includes(q) || (FIND_WORDS[x.path] ?? "").includes(q);
  return items.flatMap((item): SidebarNavItem[] => {
    if (!item.children?.length) return hit(item) ? [item] : [];
    const kids = item.text.toLowerCase().includes(q) ? item.children : item.children.filter(hit);
    return kids.length ? [{ ...item, children: kids }] : [];
  });
}
