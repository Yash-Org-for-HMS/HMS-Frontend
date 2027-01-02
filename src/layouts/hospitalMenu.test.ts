import { describe, it, expect } from "vitest";
import type { RoleHolder } from "@/constants/roles";
import { visibleHospitalMenu, filterHospitalMenu } from "./hospitalMenu";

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
    expect(m.Pricing).toContain("/hospital/gst");
  });

  it("a branch admin keeps branch settings and the org chart, not hospital-only pages", () => {
    const m = menu(as("B_ADMIN"));
    expect(m["Setup Center"]).toBe("/hospital/setup-center");
    expect(m.Hospital).toEqual(["/hospital/branch-settings"]);
    expect(m.People).toEqual(["/hospital/doctors", "/hospital/organogram"]);
    expect(m.Pricing).toEqual(["/hospital/soc", "/hospital/price-book", "/hospital/gst"]);
  });

  it("an HR admin sees only the pages its role lists", () => {
    const m = menu(as("HR_ADMIN", ["/hospital/dashboard", "/hospital/staff", "/hospital/organogram"]));
    expect(m).toEqual({ Dashboard: "/hospital/dashboard", People: ["/hospital/staff", "/hospital/organogram"] });
  });
});

describe("the sidebar find box", () => {
  const all = visibleHospitalMenu(as("H_ADMIN"));
  const found = (typed: string) => Object.fromEntries(filterHospitalMenu(all, typed).map((e) => [e.text, e.children ? e.children.map((c) => c.text) : e.path]));

  it("shows only matching pages, each under its group", () => {
    expect(found("subs")).toEqual({ Hospital: ["Subscription"] });
    expect(found("REFUND")).toEqual({ Billing: ["Refund Approvals"] });
  });

  it("finds by address too, and a group name keeps all its pages", () => {
    expect(found("soc")).toEqual({ Pricing: ["Schedule of Charges"] });
    expect(Object.keys(found("people"))).toEqual(["People"]);
    expect((found("people").People as string[]).length).toBe(all.find((e) => e.text === "People")!.children!.length);
  });

  it("empty shows the whole menu, nothing matching shows nothing", () => {
    expect(filterHospitalMenu(all, "  ")).toBe(all);
    expect(filterHospitalMenu(all, "zzzz")).toEqual([]);
  });
});

describe("the sidebar find box knows everyday words", () => {
  const all = visibleHospitalMenu(as("H_ADMIN"));
  const names = (typed: string) => filterHospitalMenu(all, typed).flatMap((e) => (e.children ? e.children.map((c) => c.text) : [e.text]));

  it("finds pages by what people call them", () => {
    expect(names("rate")).toEqual(expect.arrayContaining(["Schedule of Charges", "Price Book", "Insurance & TPA"]));
    expect(names("password")).toEqual(["Logins & roles"]);
    expect(names("expired")).toEqual(["Stock write-offs"]);
  });
});
