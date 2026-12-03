import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, waitFor, fireEvent } from "@testing-library/react";
import { renderWithProviders } from "@/test/renderWithProviders";

/**
 * The duty roster, paper-chart style (Dec 1 2026): one box per nurse per day.
 * A planner taps the box and picks the shift in words; a shift the nurse works
 * on another ward cannot be picked; someone only looking sees the chart with
 * nothing to press.
 */

const auth = vi.hoisted(() => ({ user: null as unknown }));
vi.mock("@/providers/HospitalAuthContext", () => ({ useHospitalAuth: () => ({ user: auth.user }) }));
const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn() }));
vi.mock("@/api/axios", () => ({
  axiosInstance: { get: (...a: unknown[]) => api.get(...a), put: (...a: unknown[]) => api.put(...a), post: (...a: unknown[]) => api.post(...a) },
  API_URL: "http://localhost:5000/api",
}));

import DutyRoster from "./DutyRoster";

const plannerRole = (code: string, actions: string[]) => ({ role: code, roles: [{ code, name: code, branchId: null, branchName: null, primary: true, pages: null, home: null, actions }] });
const shifts = [{ name: "Morning", startTime: "08:00", endTime: "14:00" }, { name: "Evening", startTime: "14:00", endTime: "20:00" }, { name: "Night", startTime: "20:00", endTime: "08:00" }];

function week(canPlan: boolean) {
  return {
    ward: { wardId: "w1", wardName: "General" }, canPlan, shifts,
    days: ["2030-03-04", "2030-03-05", "2030-03-06", "2030-03-07", "2030-03-08", "2030-03-09", "2030-03-10"],
    occupied: 4, plannedRatio: "1:2", neededPerShift: 2,
    nurses: [{ staffId: "n1", name: "Asha K", posted: true, status: "ACTIVE" }],
    duties: [{ staffId: "n1", dutyDate: "2030-03-04", shiftName: "Morning" }],
    elsewhere: [{ staffId: "n1", dutyDate: "2030-03-04", shiftName: "Evening", wardName: "ICU" }],
  };
}

function serve(canPlan: boolean) {
  api.get.mockImplementation(async (url: string) => {
    if (url === "/roster/wards") return { data: { data: [{ wardId: "w1", wardName: "General", wardCode: "GEN", canPlan }] } };
    if (url === "/roster/nurses") return { data: { data: [] } };
    return { data: { data: week(canPlan) } };
  });
}

beforeEach(() => {
  api.get.mockReset();
  api.put.mockReset();
  api.post.mockReset();
  api.put.mockResolvedValue({ data: { data: { on: true, changed: true } } });
});

describe("Duty roster", () => {
  it("a planner taps a day and picks the shift in words; a shift on another ward cannot be picked", async () => {
    auth.user = plannerRole("NURSE_INCHARGE", ["nurse.roster"]);
    serve(true);
    renderWithProviders(<DutyRoster />);
    const monday = await screen.findByRole("button", { name: "Asha K, Mon 4 Mar: Morning" });
    expect(screen.getByRole("button", { name: "Asha K, Tue 5 Mar: Off" })).toBeInTheDocument();
    expect(screen.getByText(/4 patients now, so 2 nurses needed on each shift/)).toBeInTheDocument();
    expect(screen.getByText(/Not enough nurses/)).toBeInTheDocument();

    fireEvent.click(monday);
    expect(await screen.findByRole("menuitem", { name: /^Evening/ })).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(screen.getByRole("menuitem", { name: /^Night/ }));
    // The new shift goes on first, then the old one comes off - one shift for the day.
    await waitFor(() => expect(api.put).toHaveBeenNthCalledWith(1, "/roster/duty", { wardId: "w1", staffId: "n1", dutyDate: "2030-03-04", shiftName: "Night", on: true }));
    await waitFor(() => expect(api.put).toHaveBeenNthCalledWith(2, "/roster/duty", { wardId: "w1", staffId: "n1", dutyDate: "2030-03-04", shiftName: "Morning", on: false }));
  });

  it("Off takes the nurse off that day", async () => {
    auth.user = plannerRole("NURSE_INCHARGE", ["nurse.roster"]);
    serve(true);
    renderWithProviders(<DutyRoster />);
    fireEvent.click(await screen.findByRole("button", { name: "Asha K, Mon 4 Mar: Morning" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /^Off/ }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/roster/duty", { wardId: "w1", staffId: "n1", dutyDate: "2030-03-04", shiftName: "Morning", on: false }));
    expect(api.put).toHaveBeenCalledTimes(1);
  });

  it("someone only looking sees the chart with nothing to press", async () => {
    auth.user = plannerRole("NURSE", []);
    serve(false);
    renderWithProviders(<DutyRoster />);
    expect(await screen.findByLabelText("Asha K, Mon 4 Mar: Morning")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Asha K/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Copy last week/ })).not.toBeInTheDocument();
  });
});
