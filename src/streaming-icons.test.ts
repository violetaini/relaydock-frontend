import { describe, expect, it } from "vitest";
import { isPublicStreamingService, resolveStreamingRegion, sortStreamingServices } from "./streaming-icons";

describe("resolveStreamingRegion", () => {
  it("resolves 2-letter ISO codes directly", () => {
    expect(resolveStreamingRegion("US", "JP")).toEqual({ countryCode: "US", label: "US" });
    expect(resolveStreamingRegion("tw", "US")).toEqual({ countryCode: "TW", label: "TW" });
  });

  it("maps Chinese region names from Bilibili and localized probes to ISO flags", () => {
    expect(resolveStreamingRegion("美国", "US")).toEqual({ countryCode: "US", label: "US" });
    expect(resolveStreamingRegion("日本", "JP")).toEqual({ countryCode: "JP", label: "JP" });
    expect(resolveStreamingRegion("台湾", "TW")).toEqual({ countryCode: "TW", label: "TW" });
    expect(resolveStreamingRegion("香港", "HK")).toEqual({ countryCode: "HK", label: "HK" });
    expect(resolveStreamingRegion("中国", "CN")).toEqual({ countryCode: "CN", label: "CN" });
  });

  it("falls back to server country code as both flag and region code when unlocked without explicit region", () => {
    expect(resolveStreamingRegion("", "JP")).toEqual({ countryCode: "JP", label: "JP" });
    expect(resolveStreamingRegion(undefined, "TW")).toEqual({ countryCode: "TW", label: "TW" });
    expect(resolveStreamingRegion("", undefined)).toEqual({ countryCode: undefined, label: "解锁" });
  });

  it("extracts embedded ISO code from compound strings", () => {
    expect(resolveStreamingRegion("US (Native)", "HK")).toEqual({ countryCode: "US", label: "US" });
  });
});

describe("sortStreamingServices", () => {
  it("orders services canonically with Netflix first and Bilibili last", () => {
    const sorted = sortStreamingServices([
      { service: "bilibili" },
      { service: "chatgpt" },
      { service: "netflix" },
      { service: "disney" },
    ]);
    expect(sorted.map((s) => s.service)).toEqual(["netflix", "disney", "chatgpt", "bilibili"]);
  });
});

describe("isPublicStreamingService", () => {
  it("marks meta and instagram as admin-only while keeping public streaming platforms visible", () => {
    expect(isPublicStreamingService("meta")).toBe(false);
    expect(isPublicStreamingService("instagram")).toBe(false);
    expect(isPublicStreamingService("netflix")).toBe(true);
    expect(isPublicStreamingService("chatgpt")).toBe(true);
  });
});
