import { describe, it, expect } from "vitest";
import type { RoleHolder } from "@/constants/roles";
import { visibleHospitalMenu } from "./hospitalMenu";

/**
 * Grouping the menu by category must not change who sees which page: each page
 * keeps the rule its own sidebar entry had.
 */
const held = (code: string, pages: string[] | null = null) =>
  ({ code, name: code, branchId: null, branchName: null, primary: true, pages, home: null, actions: [] });
const as = (code: string, pages: string[] | null = null): RoleHolder => ({ role: code, roles: [held(code, pages)] });
const menu = (u: RoleHolder) =>
  Object.fromEntries(visibleHospitalMenu(u).map((e) => [e.text, e.children ? e.children.map((c) => c.path) : e.path]));

describe("the category menu keeps each page's own access rule", () => {
  it("the hospital admin gets every category and the pages it had", () => {
    const m = menu(as("H_ADMIN"));
    expect(Object.keys(m)).toEqual(["Dashboard", "Setup Center", "Hospital", "Facility", "People", "Pricing", "Catalogs", "Patients", "IPD", "Billing", "Store room", "Reports"]);
    expect(m.Hospital).toEqual(["/hospital/profile", "/hospital/settings", "/hospital/branches", "/hospital/module-access", "/hospital/subscription"]);
    expect(m.People).toEqual(["/hospital/staff", "/hospital/doctors", "/hospital/organogram", "/hospital/users"]);
    expect(m.Pricing).toContain("/hospital/insurance");
  });

  it("a branch admin keeps branch settings and the org chart, not hospital-only pages", () => {
    const m = menu(as("B_ADMIN"));
    expect(m["Setup Center"]).toBe("/hospital/setup-center");
    expect(m.Hospital).toEqual(["/hospital/branch-settings"]);
    expect(m.People).toEqual(["/hospital/doctors", "/hospital/organogram"]);
    expect(m.Pricing).toEqual(["/hospital/soc", "/hospital/price-book"]);
  });

  it("an HR admin sees only the pages its role lists", () => {
    const m = menu(as("HR_ADMIN", ["/hospital/dashboard", "/hospital/staff", "/hospital/organogram"]));
    expect(m).toEqual({ Dashboard: "/hospital/dashboard", People: ["/hospital/staff", "/hospital/organogram"] });
  });
});
