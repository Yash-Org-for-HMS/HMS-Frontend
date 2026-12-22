import { describe, it, expect } from "vitest";
import type { RoleHolder } from "@/constants/roles";
import { PEOPLE, FACILITY, CLINICAL_LISTS, visibleTabs } from "./setupGroups";

/**
 * Grouping pages into tabs must not change who sees what: each tab keeps the
 * rule its own sidebar entry had.
 */
const held = (code: string, pages: string[] | null = null) =>
  ({ code, name: code, branchId: null, branchName: null, primary: true, pages, home: null, actions: [] });
const as = (code: string, pages: string[] | null = null): RoleHolder => ({ role: code, roles: [held(code, pages)] });
const paths = (tabs: { path: string }[]) => tabs.map((t) => t.path);

describe("grouped setup pages keep each page's own access rule", () => {
  it("the hospital admin sees every tab", () => {
    const admin = as("H_ADMIN");
    expect(paths(visibleTabs(PEOPLE, admin))).toEqual(["/hospital/staff", "/hospital/organogram", "/hospital/users"]);
    expect(visibleTabs(FACILITY, admin)).toHaveLength(2);
    expect(visibleTabs(CLINICAL_LISTS, admin)).toHaveLength(5);
  });

  it("a branch admin gets the organisation chart but not staff or logins", () => {
    expect(paths(visibleTabs(PEOPLE, as("B_ADMIN")))).toEqual(["/hospital/organogram"]);
    expect(visibleTabs(CLINICAL_LISTS, as("B_ADMIN"))).toHaveLength(5);
  });

  it("an HR admin sees only the pages its role lists", () => {
    const hr = as("HR_ADMIN", ["/hospital/staff", "/hospital/organogram"]);
    expect(paths(visibleTabs(PEOPLE, hr))).toEqual(["/hospital/staff", "/hospital/organogram"]);
    expect(visibleTabs(CLINICAL_LISTS, hr)).toEqual([]);
  });
});
