import { describe, it, expect } from "vitest";
import { actionBuckets } from "./actionNeeded";

const hospital = (id: string, o: Partial<{ status: string; subscriptionState: string; officialPhone: string; addressLine1: string; registrationNumber: string }> = {}) => ({
  hospitalId: id,
  status: o.status ?? "active",
  subscriptionState: o.subscriptionState,
  // Complete by default; a test opts into missing fields explicitly.
  officialPhone: "officialPhone" in o ? o.officialPhone : "9999999999",
  addressLine1: "addressLine1" in o ? o.addressLine1 : "1 Main St",
  registrationNumber: "registrationNumber" in o ? o.registrationNumber : "REG-1",
});

describe("tenant buckets", () => {
  it("catches a tenant suspended only by computed state", () => {
    // The DB column flips lazily, so status can still read "active".
    const r = actionBuckets([hospital("h1", { status: "active", subscriptionState: "suspended" })]);
    expect(r.suspended.map((h) => h.hospitalId)).toEqual(["h1"]);
  });

  it("does not list a suspended tenant as merely overdue", () => {
    const r = actionBuckets([hospital("h1", { status: "suspended", subscriptionState: "overdue" })]);
    expect(r.suspended.map((h) => h.hospitalId)).toEqual(["h1"]);
    expect(r.overdue).toEqual([]);
  });

  it("flags an incomplete profile on any one missing field", () => {
    const r = actionBuckets([
      hospital("noPhone", { officialPhone: "" }),
      hospital("noAddr", { addressLine1: "" }),
      hospital("noReg", { registrationNumber: "" }),
      hospital("complete"),
    ]);
    expect(r.incomplete.map((h) => h.hospitalId).sort()).toEqual(["noAddr", "noPhone", "noReg"]);
  });
});

describe("distinct counting", () => {
  // One tenant, two problems, was counted twice.
  it("counts a tenant once when it is both suspended and incomplete", () => {
    const r = actionBuckets([hospital("h1", { status: "active", subscriptionState: "suspended", officialPhone: "" })]);
    expect(r.suspended).toHaveLength(1);
    expect(r.incomplete).toHaveLength(1);
    // The naive sum would be 2.
    expect(r.total).toBe(1);
  });

  it("counts a tenant once when it is both overdue and incomplete", () => {
    const r = actionBuckets([hospital("h1", { status: "active", subscriptionState: "overdue", addressLine1: "" })]);
    expect(r.overdue).toHaveLength(1);
    expect(r.incomplete).toHaveLength(1);
    expect(r.total).toBe(1);
  });

  it("still counts genuinely separate tenants separately", () => {
    const r = actionBuckets([
      hospital("h1", { status: "suspended" }),
      hospital("h2", { status: "active", subscriptionState: "overdue" }),
      hospital("h3", { status: "active", registrationNumber: "" }),
    ]);
    expect(r.total).toBe(3);
  });

  // The total gates the "All clear" panel, so a false non-zero would hide it.
  it("is zero when nothing needs attention", () => {
    expect(actionBuckets([hospital("h1")]).total).toBe(0);
  });
});
