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

it("tries configured API first and only falls back to official when it fails", async () => {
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

it("uses configured API result directly without calling official when custom succeeds", async () => {
  const fetchMock = vi.fn((_url: string) => Promise.resolve(jsonResponse({ hitokoto: "漫画一句", from: "轻音少女" })));
  vi.stubGlobal("fetch", fetchMock);
  await expect(raceHitokotoQuotes("https://api.example.test/yiyan?c=b"))
    .resolves.toEqual({ text: "漫画一句", from: "轻音少女" });
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    "https://api.example.test/yiyan?c=b",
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

it("capsule prefers the configured API quote with its source", async () => {
  vi.stubGlobal("fetch", vi.fn((url: string) => {
    if (url.includes("api.example.test")) return Promise.resolve(jsonResponse({ hitokoto: "自定义胜出", from: "紫罗兰永恒花园" }));
    return Promise.resolve(jsonResponse({ hitokoto: "官方兜底", from: "冰菓" }));
  }));
  page();
  expect(await screen.findByText(/自定义胜出/)).toBeTruthy();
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
