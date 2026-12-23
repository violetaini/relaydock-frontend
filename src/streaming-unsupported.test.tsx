import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const getMock = vi.hoisted(() => vi.fn());

vi.mock("./api", () => ({
  api: { get: getMock, put: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn(), clearCache: vi.fn() },
  ApiError: class ApiError extends Error {},
  setToken: vi.fn(),
  getToken: () => "",
  request: vi.fn(),
  openDashboardSocket: vi.fn(),
}));

import { normalizePublicProbeState } from "./auth-screens";
import { ProbeStreamingGrid, ProbeStreamingModal, type ProbeStreamingEntry } from "./probe-streaming-modal";
import { StreamingPanel } from "./streaming-panel";

afterEach(() => {
  cleanup();
  getMock.mockReset();
});

// TikTok / Prime Video / Bilibili endpoints have no AAAA record: the agent
// reports their IPv6 result as "unsupported" while IPv4 unlocks fine.
const SERVICES = [
  "netflix",
  "disney",
  "youtube",
  "chatgpt",
  "spotify",
  "tiktok",
  "max",
  "primevideo",
  "appletv",
  "bilibili",
];
const NO_IPV6 = new Set(["tiktok", "primevideo", "bilibili"]);

function entries(): ProbeStreamingEntry[] {
  return SERVICES.map((service) => ({
    service,
    status: "unlocked",
    region: "HK",
    ipv4: { status: "unlocked", region: "HK" },
    ipv6: NO_IPV6.has(service)
      ? { status: "unsupported", detail: "no AAAA record" }
      : { status: "unlocked", region: "HK" },
  }));
}

it("node detail grid shows 无 IPv6 in neutral grey and excludes it from the denominator", () => {
  const view = render(<ProbeStreamingGrid streaming={entries()} variant="panel" stackMode="dual" />);
  expect(view.container).toHaveTextContent("已解锁 10 / 10");

  const slider = view.container.querySelector('[aria-label="协议栈切换"]') as HTMLElement;
  fireEvent.click(within(slider).getByRole("button", { name: "IPv6" }));

  // 7 supported platforms all unlocked: 7/7, not 7/10.
  expect(view.container).toHaveTextContent("已解锁 7 / 7");
  expect(view.container.querySelector(".probe-detail-streaming-summary.is-full")).not.toBeNull();
  const unsupportedTiles = view.container.querySelectorAll(".probe-stream-tile.is-unsupported");
  expect(unsupportedTiles.length).toBe(3);
  for (const tile of unsupportedTiles) {
    expect(tile).toHaveTextContent("无 IPv6");
    expect(tile.querySelector(".probe-stream-tile-pill.is-unsupported")).not.toBeNull();
  }
  expect(view.container.querySelectorAll(".probe-stream-tile.is-blocked").length).toBe(0);
  expect(view.container.querySelectorAll(".probe-stream-tile.is-unavailable").length).toBe(0);

  fireEvent.click(within(slider).getByRole("button", { name: "IPv4" }));
  expect(view.container).toHaveTextContent("已解锁 10 / 10");
  expect(view.container.querySelectorAll(".is-unsupported").length).toBe(0);
});

it("compact node detail items use the same unsupported tone", () => {
  const view = render(<ProbeStreamingGrid streaming={entries()} variant="compact" stackMode="dual" />);
  const slider = view.container.querySelector('[aria-label="协议栈切换"]') as HTMLElement;
  fireEvent.click(within(slider).getByRole("button", { name: "IPv6" }));
  expect(view.container).toHaveTextContent("已解锁 7 / 7");
  const items = view.container.querySelectorAll(".probe-detail-streaming-item.is-unsupported");
  expect(items.length).toBe(3);
  for (const item of items) {
    expect(item.querySelector(".probe-detail-streaming-state.is-unsupported")).toHaveTextContent("无 IPv6");
  }
});

it("public matrix (desktop + mobile) pairs 无 IPv6 in dual view and excludes it per view", () => {
  const view = render(
    <ProbeStreamingModal
      servers={[{ name: "Edge HK", country_code: "HK", online: true, streaming: entries() }]}
      showName
      stackMode="dual"
      onClose={() => {}}
    />,
  );
  const dialog = screen.getByRole("dialog", { name: "流媒体解锁" });

  // Dual view: IPv4 unlocks everything, IPv6 无 IPv6 shown as a grey second pill.
  expect(within(dialog).getAllByText("10/10").length).toBe(2);
  expect(dialog.querySelectorAll(".probe-stream-pill.is-unsupported").length).toBe(3);
  expect(dialog.querySelectorAll(".probe-detail-streaming-state.is-unsupported").length).toBe(3);
  expect(dialog).toHaveTextContent("无 IPv6（平台无 AAAA，不计入分母）");

  fireEvent.click(within(dialog).getByRole("button", { name: "IPv6" }));
  expect(within(dialog).getAllByText("7/7").length).toBe(2);
  expect(dialog.querySelectorAll(".probe-stream-pill.is-unsupported").length).toBe(3);
  expect(dialog.querySelectorAll(".probe-stream-pill.is-blocked").length).toBe(0);
  expect(dialog.querySelectorAll(".probe-detail-streaming-item.is-unsupported").length).toBe(3);

  fireEvent.click(within(dialog).getByRole("button", { name: "IPv4" }));
  expect(within(dialog).getAllByText("10/10").length).toBe(2);
  expect(dialog.querySelectorAll(".is-unsupported").length).toBe(1); // legend dot only
  view.unmount();
});

it("dual denominator only drops services with no testable stack", () => {
  const mixed: ProbeStreamingEntry[] = [
    // IPv4 errored (testable stack failed) + IPv6 unsupported: still counts.
    {
      service: "netflix",
      status: "error",
      ipv4: { status: "error", detail: "no egress" },
      ipv6: { status: "unsupported" },
    },
    // IPv4 blocked + IPv6 unsupported: counts, shows blocked + 无 IPv6 pair.
    {
      service: "disney",
      status: "blocked",
      region: "HK",
      ipv4: { status: "blocked", region: "HK" },
      ipv6: { status: "unsupported" },
    },
    // No testable stack at all: drops out of the dual denominator.
    {
      service: "youtube",
      status: "unsupported",
      ipv4: { status: "unsupported" },
      ipv6: { status: "unsupported" },
    },
  ];
  render(
    <ProbeStreamingModal
      servers={[{ name: "Edge", online: true, streaming: mixed }]}
      showName
      stackMode="dual"
      onClose={() => {}}
    />,
  );
  const dialog = screen.getByRole("dialog", { name: "流媒体解锁" });
  expect(within(dialog).getAllByText("0/2").length).toBe(2);
  // Netflix shows 无 IPv6 rather than a bare —, Disney pairs blocked with it.
  expect(dialog.querySelectorAll(".probe-stream-pill.is-unsupported").length).toBe(3);
  expect(dialog.querySelectorAll(".probe-stream-pill.is-blocked").length).toBe(1);
  expect(dialog.querySelectorAll(".probe-stream-pill.is-unavailable").length).toBe(0);

  // IPv6-only view: every platform is unsupported, so 0/0 (never NaN/red).
  fireEvent.click(within(dialog).getByRole("button", { name: "IPv6" }));
  expect(within(dialog).getAllByText("0/0").length).toBe(2);
  expect(dialog.querySelectorAll(".probe-stream-pill.is-blocked").length).toBe(0);
});

it("admin matrix shows 无 IPv6 and excludes it from the score denominator", async () => {
  const latest = SERVICES.flatMap((service) => [
    { server_id: 1, service, stack: "ipv4", status: "unlocked", region: "HK", at: 1_700_000_000 },
    NO_IPV6.has(service)
      ? { server_id: 1, service, stack: "ipv6", status: "unsupported", detail: "no AAAA record", at: 1_700_000_000 }
      : { server_id: 1, service, stack: "ipv6", status: "unlocked", region: "HK", at: 1_700_000_000 },
  ]);
  getMock.mockResolvedValue({
    config: { enabled: true, interval_sec: 3600, stack_mode: "dual", services: SERVICES, server_ids: [1], public: true },
    services: SERVICES,
    servers: [{ id: 1, name: "Edge HK", country_code: "HK" }],
    latest,
  });
  const view = render(<StreamingPanel />);
  expect(await screen.findByText("Edge HK")).toBeInTheDocument();

  // Dual view: 10/10 with grey 无 IPv6 second pills and a legend entry.
  expect(view.container.querySelector(".streaming-score-badge")).toHaveTextContent("10/10");
  expect(view.container.querySelectorAll(".streaming-pill.is-unsupported").length).toBe(3);
  expect(view.container).toHaveTextContent("灰底「无 IPv6」= 平台端点无 AAAA 记录，不计入解锁分母");

  const viewSwitch = screen.getByRole("group", { name: "协议栈视图" });
  fireEvent.click(within(viewSwitch).getByRole("button", { name: "仅 IPv6" }));
  const badge = view.container.querySelector(".streaming-score-badge");
  expect(badge).toHaveTextContent("7/7");
  expect(badge).toHaveAttribute("title", "已解锁 7 / 7 项（3 项无 IPv6 不计入）");
  expect(view.container.querySelectorAll(".streaming-pill.is-unsupported").length).toBe(3);
  expect(view.container.querySelectorAll(".streaming-pill.is-blocked").length).toBe(0);
  expect(view.container.querySelectorAll(".streaming-pill.is-unavailable").length).toBe(0);
  for (const pill of view.container.querySelectorAll(".streaming-pill.is-unsupported")) {
    expect(pill).toHaveTextContent("无 IPv6");
    expect(pill.getAttribute("title")).toContain("不计入解锁分母");
  }

  fireEvent.click(within(viewSwitch).getByRole("button", { name: "仅 IPv4" }));
  expect(view.container.querySelector(".streaming-score-badge")).toHaveTextContent("10/10");
  expect(view.container.querySelectorAll(".streaming-pill.is-unsupported").length).toBe(0);
});

it("public probe normalization keeps the unsupported status", () => {
  const normalized = normalizePublicProbeState({
    enabled: true,
    show_name: true,
    streaming_stack_mode: "dual",
    servers: [{ name: "Edge", online: true, streaming: entries() }],
  });
  const tiktok = normalized?.servers?.[0]?.streaming?.find((item) => item.service === "tiktok");
  expect(tiktok?.ipv6?.status).toBe("unsupported");
  expect(tiktok?.ipv4?.status).toBe("unlocked");
});
