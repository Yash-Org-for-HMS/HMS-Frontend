import { describe, it, expect, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/renderWithProviders";

/**
 * The GST page: rooms open first and say in plain words which rooms pay GST;
 * a taxed item with no HSN code is counted at the top and can be filtered to.
 */

const med = (id: string, name: string, taxPercent: number, hsnCode: string | null) => ({
  kind: "MEDICINE" as const, id, name, secondary: null, taxPercent, hsnCode, needsAttention: taxPercent > 0 && !hsnCode,
});

const config = {
  gstin: "27AABCC1234M1Z5",
  medicines: [med("m1", "Paracetamol", 12, null), med("m2", "Amoxicillin", 12, null), med("m3", "Telma 40", 12, "3004")],
  chargeItems: [],
  categories: [],
  rooms: {
    enabled: true, taxPercent: 5, dailyLimit: 5000, hsnCode: "999311", exemptWardTypes: ["ICU", "NICU"],
    roomClasses: [{ name: "Private", highestRent: 6000 }, { name: "General", highestRent: 1500 }],
  },
};

vi.mock("@/api/axios", () => ({
  axiosInstance: { get: vi.fn(async () => ({ data: { data: config } })), put: vi.fn(async () => ({ data: { data: { updated: 0 } } })) },
  API_URL: "http://localhost:5000/api",
}));
vi.mock("@/providers/HospitalAuthContext", () => ({ useOptionalHospitalAuth: () => ({ isOrgAdmin: true }) }));

import GstPage from "./GstPage";

describe("GST page", () => {
  it("opens on rooms and says which rooms pay GST", async () => {
    renderWithProviders(<GstPage />);
    expect((await screen.findByText(/A room that costs more than/, {}, { timeout: 3000 })).closest("p")).toHaveTextContent("A room that costs more than ₹5,000 a day pays 5% GST on its room rent.");
    const table = screen.getByRole("table");
    expect(within(table).getByText("Private").closest("tr")).toHaveTextContent("5% (₹300.00 a day)");
    expect(within(table).getByText("General").closest("tr")).toHaveTextContent("None");
    expect(screen.getByText(/ICU, NICU/)).toBeInTheDocument();
  });

  it("counts taxed items missing an HSN code and filters to them", async () => {
    renderWithProviders(<GstPage />);
    await userEvent.click(await screen.findByText("2 taxed items need an HSN code", {}, { timeout: 3000 }));
    // The chip opens the medicines list with only the gaps showing.
    expect(await screen.findByText("Showing only items missing a code")).toBeInTheDocument();
    expect(screen.getByText("Paracetamol")).toBeInTheDocument();
    expect(screen.queryByText("Telma 40")).not.toBeInTheDocument();
  });
});
