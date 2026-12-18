import { describe, it, expect, vi, beforeEach } from "vitest";

const { post } = vi.hoisted(() => ({ post: vi.fn<(url: string, body: unknown) => Promise<unknown>>(() => Promise.resolve({})) }));
vi.mock("@/api/axios", () => ({ axiosInstance: { post }, realmForUrl: () => "admin" }));

import { exportTableToExcel } from "./exportExcel";
import { formulaSafe } from "./exportAudit";

/** Read back what the download would have held. */
let saved = "";
beforeEach(() => {
  saved = "";
  post.mockClear();
  globalThis.URL.createObjectURL = vi.fn((b: Blob) => {
    void b.text().then((t) => { saved = t; });
    return "blob:x";
  }) as never;
  globalThis.URL.revokeObjectURL = vi.fn();
});

describe("report exports", () => {
  it("never lets a cell run as an Excel formula, and keeps numbers numbers", async () => {
    exportTableToExcel("Patients", ["Name", "Amount"], [
      ["=HYPERLINK(\"http://x\",\"y\")", "₹1,600"],
      ["+91 98", -12.5],
      ["@SUM(A1)", "-3"],
      ["Asha, Kale", "abc"],
    ]);
    await vi.waitFor(() => expect(saved).not.toBe(""));
    const lines = saved.replace(new RegExp(`^${String.fromCharCode(0xfeff)}`), "").split("\r\n");
    expect(lines[1]).toBe(`"'=HYPERLINK(""http://x"",""y"")",1600`);
    expect(lines[2]).toBe("'+91 98,-12.5");
    expect(lines[3]).toBe("'@SUM(A1),-3");
    expect(lines[4]).toBe(`"Asha, Kale",abc`);
  });

  it("tells the server, for the audit trail", () => {
    exportTableToExcel("Day book", ["A"], [["1"], ["2"]]);
    expect(post).toHaveBeenCalledWith("/audit/export", expect.objectContaining({ what: "Day book", format: "excel", rows: 2 }));
  });

  it("leaves ordinary text alone", () => {
    expect(formulaSafe("Ramesh")).toBe("Ramesh");
    expect(formulaSafe("-")).toBe("-");
    expect(formulaSafe("-x")).toBe("'-x");
    expect(formulaSafe("\tx")).toBe("'\tx");
  });
});
