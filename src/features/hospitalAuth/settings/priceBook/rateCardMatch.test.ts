import { describe, it, expect } from "vitest";
import { chargeIndex, norm } from "./rateCardMatch";

const row = (chargeItemId: string, itemName: string, itemCode: string | null = null) => ({ chargeItemId, itemName, itemCode });

describe("pasted rate card matching", () => {
  it("matches a charge by name or code, loosely", () => {
    const m = chargeIndex([row("a", "ECG", "LAB-ECG"), row("b", "CBC")]);
    expect(m.get(norm("ecg"))?.chargeItemId).toBe("a");
    expect(m.get(norm("lab ecg"))?.chargeItemId).toBe("a");
    expect(m.get(norm("CBC"))?.chargeItemId).toBe("b");
  });

  it("a name two charges share matches neither, so no price lands on the wrong one", () => {
    const m = chargeIndex([row("a", "X-Ray (Chest)", "XR1"), row("b", "X Ray Chest", "XR2")]);
    expect(m.get(norm("X-Ray Chest"))).toBeNull();
    // Each code still finds its own charge.
    expect(m.get(norm("XR1"))?.chargeItemId).toBe("a");
    expect(m.get(norm("XR2"))?.chargeItemId).toBe("b");
  });

  it("a charge whose code equals its own name is not ambiguous", () => {
    expect(chargeIndex([row("a", "ECG", "ECG")]).get("ecg")?.chargeItemId).toBe("a");
  });
});
