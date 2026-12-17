import { describe, it, expect } from "vitest";
import { invoiceMeta } from "./billMeta";

describe("invoiceMeta: the ABHA line (ABDM step 4)", () => {
  const labels = (p: Record<string, unknown>) => invoiceMeta({ patient: p }).metaLeft.map((m) => m.label);

  it("prints the ABHA right under the UHID when the patient has one", () => {
    const left = invoiceMeta({ patient: { uhidNumber: "SNJV-1", abhaNumber: "91-2208-6631-4470", abhaAddress: "sunita.rao@sbx" } }).metaLeft;
    expect(left.map((m) => m.label).slice(0, 3)).toEqual(["Patient Name", "UHID", "ABHA"]);
    expect(left[2]!.value).toBe("91-2208-6631-4470 - sunita.rao@sbx");
    expect(invoiceMeta({ patient: { abhaAddress: "sunita.rao@sbx" } }).metaLeft[2]!.value).toBe("sunita.rao@sbx");
  });

  it("leaves the bill exactly as before when there is no ABHA", () => {
    expect(labels({ uhidNumber: "SNJV-1" })).not.toContain("ABHA");
    expect(labels({ uhidNumber: "SNJV-1", abhaNumber: null, abhaAddress: null })).not.toContain("ABHA");
  });
});
