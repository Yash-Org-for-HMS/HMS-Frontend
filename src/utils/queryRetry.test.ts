import { describe, it, expect } from "vitest";
import { shouldRetryQuery } from "./queryRetry";

const httpError = (status: number) => ({ response: { status } });

describe("shouldRetryQuery", () => {
  it("never retries a refusal or a missing record", () => {
    for (const s of [401, 403, 404]) expect(shouldRetryQuery(0, httpError(s))).toBe(false);
  });

  it("retries a server error or a network failure once", () => {
    expect(shouldRetryQuery(0, httpError(500))).toBe(true);
    expect(shouldRetryQuery(0, new Error("Network Error"))).toBe(true);
    expect(shouldRetryQuery(1, httpError(503))).toBe(false);
  });
});
