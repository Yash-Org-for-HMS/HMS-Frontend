import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "@/test/renderWithProviders";

/**
 * Hospital > Subscription on a hospital's own server shows the licence and how
 * paying renews it - not the cloud's invoices (the server's copy is stale and
 * its Pay cannot work). In the cloud it is the invoice page as before.
 */

let mode: "cloud" | "server" = "cloud";
const urls: string[] = [];
const health = { internet: true, licence: { ok: true, validUntil: "2027-01-31T00:00:00Z", daysLeft: 30 }, updaterDesk: { available: false, lastSeenAt: null, ip: null } };
const subscription = {
  plan: { name: "FULL PLAN", price: 2099 }, billingCycle: "MONTHLY", health: "CURRENT", outstanding: 0, unpaidCount: 0,
  suspendsOn: null, daysUntilSuspended: null, graceDays: 7, invoices: [],
};

vi.mock("@/api/siteMode", () => ({ getSiteMode: async () => mode }));
vi.mock("@/api/axios", () => ({
  axiosInstance: {
    get: async (url: string) => {
      urls.push(url);
      return { data: { data: url.includes("server-health") ? health : subscription } };
    },
    post: vi.fn(),
  },
  API_URL: "http://localhost:5000/api",
}));

import MySubscription from "./MySubscription";

describe("Subscription page by where Dolphin runs", () => {
  beforeEach(() => { urls.length = 0; });

  it("on a hospital server: the licence and how paying renews it, no invoice call", async () => {
    mode = "server";
    renderWithProviders(<MySubscription />);
    expect(await screen.findByText(/Valid until/)).toBeInTheDocument();
    expect(screen.getByText(/renews by itself within a day/)).toBeInTheDocument();
    expect(urls.some((u) => u === "/hospital/subscription")).toBe(false);
  });

  it("in the cloud: the invoice page", async () => {
    mode = "cloud";
    renderWithProviders(<MySubscription />);
    expect(await screen.findByText("FULL PLAN")).toBeInTheDocument();
    expect(urls).toContain("/hospital/subscription");
    expect(urls.some((u) => u.includes("server-health"))).toBe(false);
  });
});
