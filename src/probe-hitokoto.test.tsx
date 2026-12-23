import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BUILTIN_HITOKOTO_QUOTES, PublicProbeScreen, raceHitokotoQuotes, type PublicProbeState } from "./auth-screens";
import { BrandingProvider, DEFAULT_BRANDING } from "./brand";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const probe: PublicProbeState = {
  enabled: true, show_name: true, show_welcome: false,
  hitokoto_enabled: true, hitokoto_api: "https://api.example.test/yiyan?c=b",
  servers: [{ name: "Edge", online: true }],
};

function page() {
  return render(
    <BrandingProvider branding={DEFAULT_BRANDING}>
      <PublicProbeScreen probe={probe} onLogin={() => {}} />
    </BrandingProvider>,
  );
}

function jsonResponse(body: unknown, ok = true, status = 200) {
  return { ok, status, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) };
}

it("races configured API against official and uses first success", async () => {
  const fetchMock = vi.fn((url: string) => {
    if (url.includes("api.example.test")) return Promise.resolve(jsonResponse("", false, 522));
    return Promise.resolve(jsonResponse({ hitokoto: "官方一句", from: "冰菓" }));
  });
  vi.stubGlobal("fetch", fetchMock);
  await expect(raceHitokotoQuotes("https://api.example.test/yiyan?c=b"))
    .resolves.toEqual({ text: "官方一句", from: "冰菓" });
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    "https://api.example.test/yiyan?c=b",
    "https://v1.hitokoto.cn/?c=a",
  ]);
});

it("capsule always shows a built-in Kyoto Animation quote when both APIs fail, and rotates on click", async () => {
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("network down"))));
  const view = page();
  const capsule = () => view.container.querySelector(".public-probe-hitokoto");
  expect(capsule()).not.toBeNull();
  await waitFor(() => {
    expect(BUILTIN_HITOKOTO_QUOTES.some((q) => capsule()?.textContent?.includes(q.text))).toBe(true);
  });
  const first = capsule()?.textContent;
  fireEvent.click(capsule()!);
  await waitFor(() => expect(capsule()?.textContent).not.toBe(first));
  expect(capsule()?.textContent).toMatch(/—— 《.+》/);
});

it("capsule shows the winning API quote with its source", async () => {
  vi.stubGlobal("fetch", vi.fn((url: string) => {
    if (url.includes("api.example.test")) return new Promise(() => {});
    return Promise.resolve(jsonResponse({ hitokoto: "竞速胜出", from: "紫罗兰永恒花园" }));
  }));
  page();
  expect(await screen.findByText(/竞速胜出/)).toBeTruthy();
  expect(screen.getByText(/《紫罗兰永恒花园》/)).toBeTruthy();
});

it("ships 100 unique short built-in quotes with sources", () => {
  expect(BUILTIN_HITOKOTO_QUOTES).toHaveLength(100);
  expect(new Set(BUILTIN_HITOKOTO_QUOTES.map((q) => q.text)).size).toBe(100);
  for (const q of BUILTIN_HITOKOTO_QUOTES) {
    expect(q.text.length).toBeLessThanOrEqual(30);
    expect(q.from.length).toBeGreaterThan(0);
  }
});
