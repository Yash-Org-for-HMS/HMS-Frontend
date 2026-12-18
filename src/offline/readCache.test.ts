import { describe, it, expect, vi } from "vitest";

const { store } = vi.hoisted(() => ({ store: new Map<string, { key: string; userId: string; savedAt: number }>() }));
vi.mock("./idb", () => ({
  STORES: { cache: "cache" },
  idbAll: async () => [...store.values()],
  idbDelete: async (_s: string, key: string) => { store.delete(key); },
  idbGet: async (_s: string, key: string) => store.get(key),
  idbPut: async (_s: string, v: { key: string; userId: string; savedAt: number }) => { store.set(v.key, v); },
}));

import { forgetUnclaimedReads } from "./readCache";

describe("reads left in the browser", () => {
  it("opening with nobody signed in clears reads older than 15 minutes, keeps a live tab's", async () => {
    const now = 10_000_000;
    store.set("old", { key: "old", userId: "u1", savedAt: now - 16 * 60_000 });
    store.set("live", { key: "live", userId: "u2", savedAt: now - 2 * 60_000 });
    await forgetUnclaimedReads(now);
    expect([...store.keys()]).toEqual(["live"]);
  });
});
