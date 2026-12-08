import { describe, it, expect } from "vitest";
import { realmForUrl, timeoutFor, REQUEST_TIMEOUT_MS } from "./axios";

// A hospital mount missing from realmForUrl sends no token at all, and the page
// shows "Missing or malformed Authorization header" (the store room did).
describe("realmForUrl", () => {
  it("sends hospital-portal calls with the hospital login", () => {
    for (const url of ["/store-room/items", "/store-requests/items", "/ipd/bed-tariffs", "/mrd/registers", "/ward-indents", "/hospital/staff", "/certificates/to-sign"]) {
      expect(realmForUrl(url)).toBe("hospital");
    }
  });
  it("leaves the platform's own calls to the super admin login", () => {
    expect(realmForUrl("/hospitals")).toBe("admin");
    expect(realmForUrl("/store-roomy")).toBe("admin");
  });
});

// Reports add up a period and get longer; the GST report and the finance
// analytics are reports too, though their addresses do not say "/reports/".
describe("timeoutFor", () => {
  it("gives reports two minutes", () => {
    for (const url of ["/ipd/reports/discharges", "/billing/gst-report", "/billing/analytics?days=30", "/reception/reports/collection"]) {
      expect(timeoutFor(url, undefined, undefined), url).toBe(2 * 60_000);
    }
  });
  it("keeps ordinary calls at the normal limit", () => {
    for (const url of ["/billing/gst-config", "/store-room/items", "/reception/patients"]) {
      expect(timeoutFor(url, undefined, undefined), url).toBe(REQUEST_TIMEOUT_MS);
    }
  });
});
