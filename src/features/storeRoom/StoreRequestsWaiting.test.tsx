import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * The Issue window shares its cache entry with the item window, which keeps the
 * whole item there. Opening the item first and then Issue used to read that
 * item as a list of units and crash the page ("units.filter is not a function").
 */

const get = vi.fn();
vi.mock("@/api/axios", () => ({ axiosInstance: { get: (...a: unknown[]) => get(...a), post: vi.fn() }, API_URL: "http://localhost:5000/api" }));
vi.mock("@/providers/ToastContext", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));

import { RequestsWaiting, type WaitingRequest } from "./StoreRequestsWaiting";

const request: WaitingRequest = {
  storeRequestId: "r1", storeItemId: "i1", itemName: "Spare bed", unit: null, tracking: "TAGGED", quantity: 1, inStore: 1,
  neededFor: "3rd Floor Rooms", note: null, requestedAt: "2026-12-08T08:42:00Z", requestedByName: "A Nurse", branchName: null,
};

describe("Issue window for a tagged item", () => {
  it("lists the working units when the item window already loaded the item", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    // What the item window (StoreRoomPage ItemDialog) keeps under the same key.
    qc.setQueryData(["store-item", "i1"], {
      storeItemId: "i1", name: "Spare bed",
      units: [
        { storeAssetId: "a1", assetTag: "BED-01", condition: "WORKING", status: "IN_STORE" },
        { storeAssetId: "a2", assetTag: "BED-02", condition: "NEEDS_REPAIR", status: "IN_STORE" },
      ],
    });
    render(<QueryClientProvider client={qc}><RequestsWaiting requests={[request]} canEdit allBranches={false} onChanged={() => {}} /></QueryClientProvider>);
    fireEvent.click(screen.getByRole("button", { name: /issue/i }));
    expect(screen.getByText("BED-01")).toBeTruthy();
    expect(screen.queryByText("BED-02")).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });
});
