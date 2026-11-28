import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, waitFor, fireEvent } from "@testing-library/react";
import { renderWithProviders } from "@/test/renderWithProviders";

const get = vi.fn();
const post = vi.fn();
vi.mock("@/api/axios", () => ({
  axiosInstance: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) },
  API_URL: "http://localhost:5000/api",
}));

import SetupImport from "./SetupImport";
import { ConfirmProvider } from "@/providers/ConfirmContext";

/**
 * The import screen: upload once, every sheet checked and listed in import
 * order, with what each would add, what needs fixing, and which sheets must go
 * in first. Nothing is imported by the upload itself.
 */
const sheet = (key: string, title: string, afterKeys: string[] = [], allowed = true) => ({
  key, title, sheetName: title, notes: [], after: afterKeys.map((k) => k), afterKeys, allowed, module: allowed ? null : "Pharmacy",
});
const counts = (add: number, skip: number, error: number) => ({ add, skip, error, pending: 0 });

describe("SetupImport", () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
    get.mockResolvedValue({ data: { data: [sheet("departments", "Departments"), sheet("wards", "Wards & Units", ["departments"]), sheet("medicines", "Pharmacy Items", [], false)] } });
    post.mockImplementation((url: string) => {
      if (url.endsWith("/check-all")) {
        return Promise.resolve({ data: { data: [
          { key: "departments", title: "Departments", present: true, allowed: true, problem: null, counts: counts(2, 1, 0), rows: [
            { row: 6, label: "Cardiology", status: "add", messages: [] }, { row: 7, label: "Ortho", status: "add", messages: [] }, { row: 8, label: "ENT", status: "skip", messages: ["Already there"] },
          ] },
          { key: "wards", title: "Wards & Units", present: true, allowed: true, problem: null, counts: counts(1, 0, 1), rows: [
            { row: 6, label: "ICU", status: "add", messages: [] }, { row: 7, label: "MW", status: "error", messages: ["Department Cardio not found"] },
          ] },
          { key: "medicines", title: "Pharmacy Items", present: false, allowed: false, problem: null, counts: counts(0, 0, 0), rows: [] },
        ] } });
      }
      return Promise.reject(new Error("unexpected " + url));
    });
  });

  it("checks the whole file on upload and lists each sheet with what it would do - nothing imported", async () => {
    const { container } = renderWithProviders(<ConfirmProvider><SetupImport /></ConfirmProvider>);
    expect(await screen.findByText("How it works")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Download template/ })).toHaveAttribute("href", expect.stringContaining("Dolphin_Hospital_Data_Template.xlsx"));

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["x"], "radhe.xlsx")] } });

    await waitFor(() => expect(screen.getByText("2 to add")).toBeInTheDocument());
    expect(screen.getByText("1 to fix")).toBeInTheDocument();
    expect(screen.getByText("Not in this file")).toBeInTheDocument();
    // Wards wait for Departments: its own Import is off until those are in.
    expect(screen.getByText(/Import Departments first/)).toBeInTheDocument();
    expect(screen.getByText(/2 sheets found: 3 rows ready to add, 1 need fixing/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Download problems/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /Import all sheets/ })).toBeEnabled();
    // Only the check was sent - no apply.
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe("/hospital/setup-import/check-all");
  });
});
