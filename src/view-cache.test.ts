import { afterEach, describe, expect, it, vi } from "vitest";
import { __setViewCacheTestEnabled, getViewCache, invalidateViewCache, setViewCache } from "./view-cache";

afterEach(() => {
  __setViewCacheTestEnabled(false);
  vi.useRealTimers();
});

describe("view-cache", () => {
  it("stores, reads, expires, and invalidates cached view snapshots", () => {
    vi.useFakeTimers();
    __setViewCacheTestEnabled(true);

    setViewCache("nodes:admin", { count: 3 });
    expect(getViewCache<{ count: number }>("nodes:admin")).toEqual({ count: 3 });

    vi.advanceTimersByTime(60_000);
    expect(getViewCache<{ count: number }>("nodes:admin", 30_000)).toBeNull();

    setViewCache("a", 1);
    setViewCache("b", 2);
    invalidateViewCache("a");
    expect(getViewCache("a")).toBeNull();
    expect(getViewCache("b")).toBe(2);

    invalidateViewCache();
    expect(getViewCache("b")).toBeNull();
  });
});
