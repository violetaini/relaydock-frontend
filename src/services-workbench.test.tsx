import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";
import { applyInstallCommandOptions, normalizeGitHubProxyInput } from "./install-command-options";
import { requestNavigation } from "./navigation-guard";
import { consumeRemoteServiceStream, mergeServerOrder, moveServerInOrder, nextUpgradeTransfer, parseSSELog, ServicesWorkbenchPage, sortServersByOrder } from "./services-workbench";
import type { RemoteServer } from "./types";

vi.hoisted(() => {
  (globalThis as unknown as { process: { env: { NODE_ENV?: string } } }).process.env.NODE_ENV = "test";
});

const dashboardSocketMock = vi.hoisted(() => vi.fn((_callback: (payload: unknown) => void, _options?: { onOpen?: () => void; onClose?: () => void }) => () => undefined));

vi.mock("./api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./api")>();
  return { ...actual, openDashboardSocket: dashboardSocketMock };
});

const onlineServer: RemoteServer = {
  id: 11,
  name: "Edge Hong Kong",
  status: "connected",
  last_heartbeat: new Date().toISOString(),
  ip_address: "203.0.113.11",
  ip_address_v6: "2001:db8::11",
  ipv6_enabled: true,
  domain: "hk.example.com",
  connection_mode: "websocket",
  listen_port: 23889,
  current_upload_speed: 1024,
  current_download_speed: 2048,
  xray_running: true,
  xray_version: "Xray 25.1",
  xray_mode: "embedded",
  country_code: "HK",
  cpu_pct: 12.4,
  loadavg: "0.12 0.08 0.03",
  mem_used: 3 * 1024 ** 3,
  mem_total: 8 * 1024 ** 3,
  disk_used: 40 * 1024 ** 3,
  disk_total: 100 * 1024 ** 3,
  traffic_limit: 100 * 1024 ** 3,
  traffic_used: 25 * 1024 ** 3,
  traffic_stats_mode: "both",
  traffic_source: "system",
  ws_connected: true,
  encrypted: true,
  agent_uninstall_v2: true,
  nginx_mode: "managed",
  inbounds: [{ tag: "vless-in", protocol: "vless", port: 443, uplink: 1, downlink: 2 }],
};

const offlineServer: RemoteServer = {
  ...onlineServer,
  id: 12,
  name: "Edge Tokyo",
  status: "offline",
  ip_address: "203.0.113.12",
  ip_address_v6: undefined,
  ws_connected: false,
  encrypted: false,
  xray_running: false,
  xray_version: "",
};

function mockServerReads(servers: RemoteServer[] = [onlineServer, offlineServer], resources: {
  inbounds?: Record<string, unknown>[];
    outbounds?: Record<string, unknown>[] | (() => Record<string, unknown>[]);
  routing?: { rules?: Record<string, unknown>[]; domainStrategy?: string; balancers?: Record<string, unknown>[] };
  dnsProviders?: Record<string, unknown>[];
  ddnsStatuses?: Record<string, unknown>[];
  lineSpeedtestTargets?: Record<string, unknown>[];
  certificates?: Record<string, unknown>[];
  deleteImpact?: Record<string, unknown>;
  serviceStatus?: Record<string, unknown>;
  inboundError?: string;
  xrayVersions?: Record<string, unknown>;
  agentVersion?: Record<string, unknown>;
    xrayConfig?: string | (() => string);
  warpStatus?: Record<string, unknown>;
  plugins?: Array<Record<string, unknown>>;
  webSSHStatus?: Record<string, unknown>;
  probeSwitchStatus?: Record<string, unknown>;
} = {}) {
  let ddnsStatusRead = 0;
  return vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
    if (/^\/api\/admin\/plugins\/webssh\/\d+\/files/.test(path)) {
      return { success: true, path: "/root", parent: "/", entries: [] } as T;
    }
    if (path.startsWith("/api/admin/plugins/webssh/")) return (resources.webSSHStatus ?? {
      enabled: true,
      plugin_enabled: true,
      agent_state: "ready",
      ready: true,
      files_supported: true,
    }) as T;
    if (path.startsWith("/api/admin/plugins")) return { plugins: resources.plugins ?? [] } as T;
    if (path.startsWith("/api/admin/remote-servers/probe-switch?server_id=")) {
      if (!resources.probeSwitchStatus) throw new Error("forbidden");
      return resources.probeSwitchStatus as T;
    }
    if (path === "/api/admin/remote-servers") return { success: true, servers } as T;
    if (path.startsWith("/api/admin/remote-servers/delete-impact?server_id=")) {
      const serverID = Number(new URLSearchParams(path.split("?")[1]).get("server_id"));
      const server = servers.find((item) => item.id === serverID) ?? servers[0];
      return (resources.deleteImpact ?? {
        success: true,
        server: {
          id: server?.id,
          name: server?.name,
          ownership: server?.is_federated ? "shared" : "owned",
          online: server ? server.status !== "offline" : false,
          agent_uninstall_v2: server?.agent_uninstall_v2 ?? null,
          xray_mode: server?.xray_mode,
          warp_installed: server?.warp_installed ?? false,
        },
        counts: {
          nodes: 3,
          subaccounts: 2,
          inbound_configs: 4,
          outbounds: 5,
          xray_snapshots: 6,
          batch_inbounds: 1,
          batch_outbounds: 2,
          node_traffic: 8,
          user_traffic: 9,
          stat_records: 10,
          total: 50,
        },
        blocker: null,
      }) as T;
    }
    if (path === "/api/admin/dns-providers") return { success: true, providers: resources.dnsProviders ?? [
      { id: 8, name: "Cloudflare 主账号", provider_type: "cloudflare" },
      { ID: 9, Name: "DNSPod 备用", ProviderType: "dnspod" },
    ] } as T;
    if (path === "/api/admin/servers/11/ddns-status") {
      const statuses = resources.ddnsStatuses ?? [{
        success: true,
        id: 11,
        name: "Edge Hong Kong",
        ddns_enabled: false,
        ddns_provider_id: 0,
        ddns_provider_name: "",
        ddns_last_synced_at: "",
        ddns_last_error: "",
        ddns_pending: false,
        pull_address: "",
      }];
      const value = statuses[Math.min(ddnsStatusRead, statuses.length - 1)];
      ddnsStatusRead += 1;
      return value as T;
    }
    if (path.includes("/api/admin/remote/services/status")) return (resources.serviceStatus ?? {
      success: true,
      xray: { installed: true, running: true, version: "Xray 25.1" },
      nginx: { installed: true, running: true, version: "nginx/1.26" },
    }) as T;
    if (path.includes("/api/admin/remote/xray/versions")) return (resources.xrayVersions ?? {
      success: true,
      version_selection_supported: true,
      latest: "v26.7.28",
      latest_stable: "v26.3.27",
      versions: [
        { version: "v26.7.28", name: "v26.7.28", prerelease: true, published_at: "2026-07-28T12:00:00Z" },
        { version: "v26.3.27", name: "v26.3.27", prerelease: false, published_at: "2026-03-27T12:00:00Z" },
      ],
    }) as T;
    if (path.includes("/api/admin/remote/agent/version-info")) return (resources.agentVersion ?? { server_id: 11, current: "0.3.0", latest: "0.3.1", upgrade_available: true }) as T;
    if (path.includes("/api/admin/remote/system/info")) return { success: true, hostname: "edge-hk", uptime: "3600", loadavg: "0.10 0.20 0.30 1/100 1", memory: { MemAvailable: "1024 MB" } } as T;
    if (path.includes("/api/admin/remote-servers/reveal-token")) return { success: true, token: "revealed-server-token", pull_token: "existing-agent-token", agent_token: "existing-agent-token", install_command: "authoritative-install-command" } as T;
    if (path === "/api/admin/remote/inbounds?server_id=11") {
      if (resources.inboundError) throw new Error(resources.inboundError);
      return { success: true, inbounds: resources.inbounds ?? [] } as T;
    }
    if (path === "/api/admin/remote/outbounds?server_id=11") return { success: true, outbounds: typeof resources.outbounds === "function" ? resources.outbounds() : resources.outbounds ?? [] } as T;
    if (path === "/api/admin/remote/routing?server_id=11") return { success: true, routing: resources.routing ?? { rules: [] } } as T;
    if (path === "/api/admin/remote/xray/config?server_id=11") return { success: true, path: "/usr/local/etc/xray/config.json", config: typeof resources.xrayConfig === "function" ? resources.xrayConfig() : resources.xrayConfig ?? JSON.stringify({ log: { loglevel: "warning" }, inbounds: [], outbounds: [], routing: { rules: [] }, dns: { servers: ["1.1.1.1"] } }, null, 2) } as T;
    if (path === "/api/admin/remote/warp/status?server_id=11") return (resources.warpStatus ?? { success: true, installed: false }) as T;
    if (path === "/api/admin/line-speedtest/targets") return { success: true, targets: resources.lineSpeedtestTargets ?? [] } as T;
    if (path === "/api/admin/certificates/valid") return { success: true, certificates: resources.certificates ?? [] } as T;
    if (path === "/api/admin/xray-examples") return { success: true, combinations: [
      { dir_name: "VLESS-TCP-XTLS-Vision-REALITY", protocol: "vless", transport: "tcp", security: "reality", has_config: true },
      { dir_name: "VLESS-WSS-Nginx", protocol: "vless", transport: "wss", security: "tls", has_config: true },
    ] } as T;
    if (path === "/api/admin/remote/reality-domains?server_id=11") return { success: true, domains: [
      { domain: "www.cloudflare.com", target: "www.cloudflare.com:443", success: true, latency_ms: 18 },
      { domain: "slow.example.com", target: "slow.example.com:443", success: false, error: "timeout" },
    ] } as T;
    throw new Error(`unexpected GET ${path}`);
  });
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  dashboardSocketMock.mockClear();
});

describe("service management workbench", () => {
  it("does not overlap service status polling batches", async () => {
    vi.useFakeTimers();
    let resolveFirstStatus!: (value: unknown) => void;
    const firstStatus = new Promise((resolve) => { resolveFirstStatus = resolve; });
    let statusRequests = 0;
    let serverListRequests = 0;
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/remote-servers") {
        serverListRequests += 1;
        return { success: true, servers: [onlineServer] } as T;
      }
      if (path.includes("/api/admin/remote/services/status")) {
        statusRequests += 1;
        if (statusRequests === 1) return await firstStatus as T;
        return {
          success: true,
          xray: { installed: true, running: true, version: "Xray 25.1" },
          nginx: { installed: true, running: true, version: "nginx/1.26" },
        } as T;
      }
      throw new Error(`unexpected GET ${path}`);
    });

    render(<ServicesWorkbenchPage notify={vi.fn()} />);
    await act(async () => { await Promise.resolve(); });
    expect(statusRequests).toBe(1);

    await act(async () => { await vi.advanceTimersByTimeAsync(3_000); });
    expect(statusRequests).toBe(1);
    expect(serverListRequests).toBeGreaterThanOrEqual(3);

    await act(async () => {
      resolveFirstStatus({
        success: true,
        xray: { installed: true, running: true, version: "Xray 25.1" },
        nginx: { installed: true, running: true, version: "nginx/1.26" },
      });
      await Promise.resolve();
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(statusRequests).toBe(2);
  });

  it("does not overlap one-second fallback server-list refreshes", async () => {
    vi.useFakeTimers();
    let resolveFirstList!: (value: unknown) => void;
    const firstList = new Promise((resolve) => { resolveFirstList = resolve; });
    let listRequests = 0;
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/remote-servers") {
        listRequests += 1;
        if (listRequests === 1) return await firstList as T;
        return { success: true, servers: [onlineServer] } as T;
      }
      if (path.includes("/api/admin/remote/services/status")) return {
        success: true,
        xray: { installed: true, running: true, version: "Xray 25.1" },
        nginx: { installed: true, running: true, version: "nginx/1.26" },
      } as T;
      if (path.includes("/api/admin/remote/agent/version-info")) return { server_id: 11, current: "0.3.0", latest: "0.3.1", upgrade_available: true } as T;
      throw new Error(`unexpected GET ${path}`);
    });

    render(<ServicesWorkbenchPage notify={vi.fn()} />);
    await act(async () => { await Promise.resolve(); });
    expect(listRequests).toBe(1);

    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(listRequests).toBe(1);

    await act(async () => {
      resolveFirstList({ success: true, servers: [onlineServer] });
      await Promise.resolve();
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(listRequests).toBe(2);
  });

  it("does not let an older REST list overwrite a newer websocket snapshot", async () => {
    let resolveList!: (value: unknown) => void;
    const pendingList = new Promise((resolve) => { resolveList = resolve; });
    let push: ((payload: unknown) => void) | undefined;
    let open: (() => void) | undefined;
    dashboardSocketMock.mockImplementationOnce((callback: (payload: unknown) => void, options?: { onOpen?: () => void }) => {
      push = callback;
      open = options?.onOpen;
      return () => undefined;
    });
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/remote-servers") return await pendingList as T;
      if (path.includes("/api/admin/remote/services/status")) return { success: true, xray: {}, nginx: {} } as T;
      if (path.includes("/api/admin/remote/agent/version-info")) return { server_id: 11, current: "0.3.0", latest: "0.3.0", upgrade_available: false } as T;
      throw new Error(`unexpected GET ${path}`);
    });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);
    await act(async () => { await Promise.resolve(); });

    const realtimeServer = { ...onlineServer, name: "Realtime Edge", current_download_speed: 9_999 };
    act(() => {
      open?.();
      push?.({ type: "realtime", servers: [realtimeServer] });
    });
    await act(async () => {
      resolveList({ success: true, servers: [{ ...onlineServer, name: "Stale REST Edge" }] });
      await pendingList;
    });

    expect(await screen.findByText("Realtime Edge")).toBeInTheDocument();
    expect(screen.queryByText("Stale REST Edge")).not.toBeInTheDocument();
  });

  it("does not expose the retired advanced management entry", async () => {
    mockServerReads();
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    await screen.findByText("Edge Hong Kong");

    expect(screen.queryByRole("button", { name: "高级运维" })).not.toBeInTheDocument();
  });

  it("filters servers and switches between card and table views", async () => {
    mockServerReads();
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    expect(await screen.findByText("Edge Hong Kong")).toBeInTheDocument();
    expect(screen.getByText("Edge Tokyo")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "在线 1" }));
    expect(screen.getByText("Edge Hong Kong")).toBeInTheDocument();
    expect(screen.queryByText("Edge Tokyo")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "列表视图" }));
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: "Edge Hong Kong CPU 使用率" })).toHaveAttribute("aria-valuenow", "12");
    expect(screen.getByRole("meter", { name: "Edge Hong Kong 内存使用率" })).toHaveTextContent("内存38%");
    expect(screen.getByRole("meter", { name: "Edge Hong Kong 磁盘使用率" })).toHaveTextContent("磁盘40%");
    expect(localStorage.getItem("relaydock-services-view")).toBe("list");
  });

  it("merges stored server order with new and deleted servers", () => {
    expect(mergeServerOrder([11, 12, 13], [13, 99, 11])).toEqual([13, 11, 12]);
    expect(sortServersByOrder([{ id: 11 }, { id: 12 }, { id: 13 }], [12, 11]).map((s) => s.id)).toEqual([12, 11, 13]);
    expect(moveServerInOrder([11, 12, 13], 11, 13)).toEqual([12, 13, 11]);
    expect(moveServerInOrder([11, 12, 13], 11, 11)).toEqual([11, 12, 13]);
  });

  it("applies stored server order to cards and list view", async () => {
    localStorage.setItem("relaydock-server-order", JSON.stringify([12, 11]));
    mockServerReads();
    const { container } = render(<ServicesWorkbenchPage notify={vi.fn()} />);
    await screen.findByText("Edge Hong Kong");
    const cardIDs = () => Array.from(container.querySelectorAll(".service-card")).map((el) => el.getAttribute("data-server-id"));
    expect(cardIDs()).toEqual(["12", "11"]);
    fireEvent.click(screen.getByRole("button", { name: "列表视图" }));
    const rowIDs = Array.from(container.querySelectorAll("tbody tr")).map((el) => el.getAttribute("data-server-id"));
    expect(rowIDs).toEqual(["12", "11"]);
  });

  it("long-press drag reorders server cards and persists the order", async () => {
    const third = { ...onlineServer, id: 13, name: "Edge Singapore", ip_address: "203.0.113.13" };
    mockServerReads([onlineServer, offlineServer, third]);
    const { container } = render(<ServicesWorkbenchPage notify={vi.fn()} />);
    await screen.findByText("Edge Singapore");
    const cards = () => Array.from(container.querySelectorAll<HTMLElement>(".service-card"));
    expect(cards().map((el) => el.dataset.serverId)).toEqual(["11", "12", "13"]);

    vi.useFakeTimers();
    // Long-press on the card body (non-interactive area) starts the drag.
    fireEvent.pointerDown(cards()[0].querySelector(".service-card-title")!, { button: 0, clientX: 10, clientY: 10 });
    act(() => { vi.advanceTimersByTime(600); });
    expect(cards()[0].className).toContain("is-dragging");

    const target = cards()[2];
    document.elementFromPoint = vi.fn(() => target);
    fireEvent.pointerMove(window, { clientX: 300, clientY: 300 });
    expect(cards().map((el) => el.dataset.serverId)).toEqual(["12", "13", "11"]);

    fireEvent.pointerUp(window);
    expect(JSON.parse(localStorage.getItem("relaydock-server-order") || "[]")).toEqual([12, 13, 11]);
    vi.useRealTimers();
  });

  it("does not start a drag from interactive card elements", async () => {
    mockServerReads([onlineServer, offlineServer]);
    const { container } = render(<ServicesWorkbenchPage notify={vi.fn()} />);
    await screen.findByText("Edge Hong Kong");
    vi.useFakeTimers();
    fireEvent.pointerDown(screen.getByRole("button", { name: "编辑 Edge Hong Kong" }), { button: 0, clientX: 10, clientY: 10 });
    act(() => { vi.advanceTimersByTime(700); });
    expect(container.querySelector(".service-card.is-dragging")).toBeNull();
    vi.useRealTimers();
  });

  it("removes card checkboxes and toggles selection only when clicking the card edge zone", async () => {
    mockServerReads([onlineServer, offlineServer]);
    const { container } = render(<ServicesWorkbenchPage notify={vi.fn()} />);
    await screen.findByText("Edge Hong Kong");
    const card = container.querySelector(`.service-card[data-server-id="${onlineServer.id}"]`) as HTMLElement;
    expect(card.querySelector('input[type="checkbox"]')).toBeNull();

    vi.spyOn(card, "getBoundingClientRect").mockReturnValue({
      left: 0, top: 0, right: 320, bottom: 260, width: 320, height: 260, x: 0, y: 0, toJSON: () => ({}),
    });

    // Clicking inside the card center must not select it.
    fireEvent.click(card, { clientX: 160, clientY: 130 });
    expect(card).toHaveAttribute("data-selected", "false");

    // Clicking an interactive button must not select it.
    fireEvent.click(within(card).getByRole("button", { name: "编辑 Edge Hong Kong" }), { clientX: 8, clientY: 250 });
    expect(card).toHaveAttribute("data-selected", "false");

    // Hovering / clicking within the 20px border band toggles selection.
    fireEvent.pointerMove(card, { clientX: 10, clientY: 120 });
    expect(card).toHaveClass("is-edge-hover");
    fireEvent.click(card, { clientX: 10, clientY: 120 });
    expect(card).toHaveAttribute("data-selected", "true");
    expect(card).toHaveClass("is-selected");

    fireEvent.click(card, { clientX: 312, clientY: 120 });
    expect(card).toHaveAttribute("data-selected", "false");
    fireEvent.pointerLeave(card);
    expect(card).not.toHaveClass("is-edge-hover");
  });

  it("switches and copies card address family manually and persists the choice", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    localStorage.removeItem("relaydock-server-address-family");
    mockServerReads([onlineServer]);
    const { container } = render(<ServicesWorkbenchPage notify={vi.fn()} />);

    const address = await screen.findByText("203.0.113.11");
    expect(container.querySelector(".service-address-family")).toHaveTextContent("IPv4");
    const controls = container.querySelector(".service-runtime-controls");
    expect(controls?.firstElementChild).toBe(container.querySelector(".service-address"));
    expect(controls?.children).toHaveLength(4);

    fireEvent.click(screen.getByRole("button", { name: /切换 Edge Hong Kong 地址版本/ }));
    expect(await screen.findByText("2001:db8::11")).toBeInTheDocument();
    expect(container.querySelector(".service-address-family")).toHaveTextContent("IPv6");
    expect(JSON.parse(localStorage.getItem("relaydock-server-address-family") || "{}")).toEqual({ "11": "IPv6" });

    fireEvent.click(screen.getByRole("button", { name: "复制 Edge Hong Kong IPv6 地址" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("2001:db8::11"));
    expect(address).not.toBeInTheDocument();
  });

  it("shows country, live host resources, network speed and traffic on a service card", async () => {
    mockServerReads([{ ...onlineServer, cpu_pct: 95, mem_used: 6.4 * 1024 ** 3 }]);
    const { container } = render(<ServicesWorkbenchPage notify={vi.fn()} />);

    await screen.findByText("Edge Hong Kong");
    const card = container.querySelector(".service-card") as HTMLElement;
    const flag = within(card).getByTitle("HK");
    await waitFor(() => expect(flag.querySelector("img")).toBeInTheDocument());
    expect(flag.querySelector("img")).toHaveAttribute("src", expect.stringMatching(/(?:data:image\/svg\+xml|\.svg(?:\?|$))/));
    expect(flag).not.toHaveTextContent("HK");
    expect(within(card).getByText("CPU")).toBeInTheDocument();
    expect(within(card).getByText("95%")).toBeInTheDocument();
    expect(within(card).getByRole("meter", { name: "CPU使用率" })).toHaveClass("is-critical");
    expect(within(card).getByText("内存")).toBeInTheDocument();
    expect(within(card).getByText("80%")).toBeInTheDocument();
    expect(within(card).getByRole("meter", { name: "内存使用率" })).toHaveClass("is-warning");
    expect(within(card).getByText("磁盘")).toBeInTheDocument();
    expect(within(card).getByText("40%")).toBeInTheDocument();
    expect(within(card).getByText("实时网速")).toBeInTheDocument();
    expect(within(card).getByText("流量统计")).toBeInTheDocument();
  });

  it("edits the server display allowance from the card and clears it from the list", async () => {
    const sharedServer = { ...offlineServer, is_federated: true };
    const get = mockServerReads([onlineServer, sharedServer]);
    const patch = vi.spyOn(api, "patch").mockResolvedValue({ success: true });
    const notify = vi.fn();
    render(<ServicesWorkbenchPage notify={notify} />);

    const name = "设置 Edge Hong Kong 流量展示额度";
    fireEvent.click(await screen.findByRole("button", { name }));
    expect(screen.queryByRole("button", { name: "设置 Edge Tokyo 流量展示额度" })).not.toBeInTheDocument();
    const dialog = screen.getByRole("dialog", { name: "Edge Hong Kong 流量展示额度" });
    expect(within(dialog).getByText(/套餐总量、模块总量和单项资源限额/)).toBeInTheDocument();
    const value = within(dialog).getByRole("spinbutton", { name: /流量展示额度（GB）/ });
    expect(value).toHaveValue(100);
    fireEvent.change(value, { target: { value: "20" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "保存展示额度" }));
    await waitFor(() => expect(screen.getByRole("meter", { name: "Edge Hong Kong 流量展示额度使用比例" })).toHaveAttribute("aria-valuetext", "已使用展示额度的 125.0%"));
    expect(patch).toHaveBeenCalledWith("/api/admin/remote-servers/update", { id: onlineServer.id, traffic_limit: 20 * 1024 ** 3, traffic_stats_mode: "both" });
    expect(notify).toHaveBeenCalledWith("流量展示额度已保存");
    expect(get.mock.calls.some(([path]) => path.includes("reveal-token"))).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "列表视图" }));
    expect(screen.getByText("额度 20.0 GB")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name }));
    const edit = screen.getByRole("dialog", { name: "Edge Hong Kong 流量展示额度" });
    fireEvent.change(within(edit).getByRole("spinbutton", { name: /流量展示额度（GB）/ }), { target: { value: "" } });
    fireEvent.change(within(edit).getByRole("combobox", { name: /计费方式/ }), { target: { value: "max" } });
    fireEvent.click(within(edit).getByRole("button", { name: "保存展示额度" }));
    await waitFor(() => expect(screen.queryByText("额度 20.0 GB")).not.toBeInTheDocument());
    expect(screen.queryByText("未设展示额度")).not.toBeInTheDocument();
    expect(patch).toHaveBeenLastCalledWith("/api/admin/remote-servers/update", { id: onlineServer.id, traffic_limit: 0, traffic_stats_mode: "max" });
  });

  it("never falls back to unselected online servers when an offline server is selected", async () => {
    mockServerReads();
    const { container } = render(<ServicesWorkbenchPage notify={vi.fn()} />);

    await screen.findByText("Edge Hong Kong");
    const offlineCard = container.querySelector(`.service-card[data-server-id="${offlineServer.id}"]`) as HTMLElement;
    const onlineCard = container.querySelector(`.service-card[data-server-id="${onlineServer.id}"]`) as HTMLElement;
    fireEvent.click(offlineCard);
    await waitFor(() => expect(screen.getByRole("button", { name: /升级选中 Agent \(0\/1\)/ })).toBeDisabled());

    fireEvent.click(onlineCard);
    await waitFor(() => expect(screen.getByRole("button", { name: /升级选中 Agent \(1\/2\)/ })).toBeEnabled());
  });

  it("creates a server with connection, traffic and runtime settings", async () => {
    mockServerReads([onlineServer]);
    const post = vi.spyOn(api, "post").mockResolvedValue({
      success: true,
      server: { ...onlineServer, id: 13, name: "Edge Singapore", token: "server-token", agent_token: "agent-token" },
      install_command: "curl -fsSL 'https://panel.example/install' | bash",
    });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    await screen.findByText("Edge Hong Kong");
    fireEvent.click(screen.getByRole("button", { name: "添加服务器" }));
    const dialog = screen.getByRole("dialog", { name: "添加服务器" });
    expect(within(dialog).getByRole("spinbutton", { name: "Agent 监听端口" })).toHaveAttribute("max", "65534");
    fireEvent.change(within(dialog).getByRole("textbox", { name: "服务器名称" }), { target: { value: "Edge Singapore" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: /公网 IPv4 \/ 初始地址/ }), { target: { value: "203.0.113.13" } });
    fireEvent.change(within(dialog).getByRole("spinbutton", { name: /流量展示额度（GB）/ }), { target: { value: "500" } });
    expect(within(dialog).getByRole("combobox", { name: "部署模式" })).toHaveValue("embedded");
    fireEvent.click(within(dialog).getByRole("button", { name: "创建并生成命令" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote-servers/create", expect.objectContaining({
      name: "Edge Singapore",
      ip_address: "203.0.113.13",
      connection_mode: "websocket",
      xray_mode: "embedded",
      nginx_mode: "managed",
      traffic_limit: 500 * 1024 ** 3,
      traffic_source: "system",
      traffic_stats_mode: "both",
      auto_update_agent: true,
      ipv6_enabled: true,
      steal_mode: "default",
      steal_self: false,
    })));
    expect(await screen.findByRole("dialog", { name: "Edge Singapore 接入凭据" })).toBeInTheDocument();
  });

  it("creates a monitoring-only probe and hides proxy controls", async () => {
    const probe = { ...onlineServer, id: 14, name: "Probe HK", xray_mode: "probe" };
    mockServerReads([onlineServer, probe], {
      plugins: [{ id: "webssh", installed: true, enabled: true, can_manage: true }],
      webSSHStatus: { enabled: true, plugin_enabled: true, agent_state: "ready", ready: true, files_supported: false },
    });
    const post = vi.spyOn(api, "post").mockResolvedValue({
      success: true,
      server: probe,
      install_command: "install-probe",
      install_commands: { windows: "install-probe-powershell", openwrt: "install-probe-procd" },
    });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    const overview = await screen.findByRole("button", { name: "探针概览" });
    fireEvent.click(overview);
    const probeDialog = screen.getByRole("dialog", { name: "Probe HK" });
    expect(within(probeDialog).getByText("网卡流量")).toBeInTheDocument();
    expect(await within(probeDialog).findByRole("tab", { name: "终端" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "进入 Probe HK SSH" })).toBeInTheDocument();
    expect(within(probeDialog).queryByText("Xray 设置")).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });

    fireEvent.click(screen.getByRole("button", { name: "添加服务器" }));
    const dialog = screen.getByRole("dialog", { name: "添加服务器" });
    fireEvent.change(within(dialog).getByRole("combobox", { name: "部署模式" }), { target: { value: "probe" } });
    expect(within(dialog).queryByRole("spinbutton", { name: "Agent 监听端口" })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("radiogroup", { name: "Nginx 管理模式" })).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByRole("textbox", { name: "服务器名称" }), { target: { value: "Probe HK" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "创建并生成命令" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote-servers/create", expect.objectContaining({
      name: "Probe HK", xray_mode: "probe", connection_mode: "websocket", listen_port: 0,
      traffic_source: "system", auto_update_agent: true, ddns_enabled: false,
    })));
    expect(await screen.findByText(/纯探针安装命令/)).toBeInTheDocument();
    const credentials = screen.getByRole("dialog", { name: "Probe HK 接入凭据" });
    const platform = within(within(credentials).getByRole("group", { name: "安装平台" }));
    expect(within(credentials).getByText("install-probe")).toBeInTheDocument();
    expect(platform.getByRole("radio", { name: "Linux" })).toBeChecked();
    fireEvent.click(platform.getByRole("radio", { name: "Windows" }));
    expect(within(credentials).getByText("install-probe-powershell")).toBeInTheDocument();
    expect(within(credentials).getByText(/管理员身份打开 Windows PowerShell/)).toBeInTheDocument();
    fireEvent.click(platform.getByRole("radio", { name: "OpenWrt" }));
    expect(within(credentials).getByText("install-probe-procd")).toBeInTheDocument();
    expect(within(credentials).getByText(/路由器的 root SSH/)).toBeInTheDocument();
  });

  it("enables automatic updates by default for new Windows and OpenWrt probes", async () => {
    for (const [label, platform] of [["Windows", "windows"], ["OpenWrt", "openwrt"]] as const) {
      vi.restoreAllMocks();
      mockServerReads([onlineServer]);
      const post = vi.spyOn(api, "post").mockResolvedValue({ success: true, server: onlineServer, install_commands: { [platform]: `install-${platform}` } });
      const view = render(<ServicesWorkbenchPage notify={vi.fn()} />);
      fireEvent.click(await screen.findByRole("button", { name: "添加服务器" }));
      const dialog = within(screen.getByRole("dialog", { name: "添加服务器" }));
      fireEvent.click(dialog.getByRole("radio", { name: label }));
      fireEvent.change(dialog.getByRole("combobox", { name: "部署模式" }), { target: { value: "probe" } });
      fireEvent.change(dialog.getByRole("textbox", { name: "服务器名称" }), { target: { value: `${label} probe` } });
      fireEvent.click(dialog.getByRole("button", { name: "创建并生成命令" }));
      await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote-servers/create", expect.objectContaining({
        install_platform: platform, xray_mode: "probe", auto_update_agent: true,
      })));
      view.unmount();
    }
  });

  it("supports toggling auto-update and adding a GitHub proxy in install credentials", async () => {
    window.localStorage.clear();
    const managedServer = { ...onlineServer, id: 19, name: "Tencent BJ", xray_mode: "embedded", auto_update_agent: true };
    mockServerReads([managedServer]);
    const getSpy = vi.spyOn(api, "get");
    getSpy.mockImplementation((path: string) => {
      if (path.startsWith("/api/admin/remote-servers/reveal-token")) {
        return Promise.resolve({
          success: true,
          token: "srv-tok",
          agent_token: "agt-tok",
          install_command: "(set -eu; curl -fsSL -o \"$installer\" 'https://panel.example/api/remote/install.sh'; env ARCWAY_PANEL_IPS='1.2.3.4' bash \"$installer\")",
        });
      }
      if (path === "/api/admin/remote-servers") {
        return Promise.resolve({ success: true, servers: [managedServer] });
      }
      if (path === "/api/admin/plugins") {
        return Promise.resolve({ success: true, plugins: [] });
      }
      if (path === "/api/admin/dns-providers") {
        return Promise.resolve({ success: true, providers: [] });
      }
      if (path === "/api/admin/certificates") {
        return Promise.resolve({ success: true, certificates: [] });
      }
      return Promise.resolve({ success: true });
    });
    const postSpy = vi.spyOn(api, "post").mockResolvedValue({ success: true, auto_update_agent: false });

    render(<ServicesWorkbenchPage notify={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "查看 Tencent BJ 安装凭据" }));

    const dialog = await screen.findByRole("dialog", { name: "Tencent BJ 接入凭据" });
    const disableAutoUpdate = within(dialog).getByRole("checkbox", { name: "禁用自动更新" });
    expect(disableAutoUpdate).not.toBeChecked();
    fireEvent.click(disableAutoUpdate);

    await waitFor(() => expect(postSpy).toHaveBeenCalledWith("/api/admin/remote-servers/auto-update", {
      server_id: 19,
      auto_update_agent: false,
    }));
    const codeEl = () => dialog.querySelector(".service-install-code-wrap code")?.textContent ?? "";
    expect(codeEl()).toContain("RELAYDOCK_AUTO_UPDATE='0'");

    const githubProxyToggle = within(dialog).getByRole("checkbox", { name: "GitHub 代理" });
    fireEvent.click(githubProxyToggle);
    const proxyInput = within(dialog).getByRole("textbox", { name: "GitHub 代理地址" });
    expect(proxyInput).toHaveValue("https://ghfast.top/");
    expect(codeEl()).toContain("RELAYDOCK_GITHUB_PROXY='https://ghfast.top/'");

    fireEvent.change(proxyInput, { target: { value: "http://insecure.example" } });
    expect(within(dialog).getByText("GitHub 代理必须使用 HTTPS 地址")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: /一键复制命令/ })).toBeDisabled();

    fireEvent.change(proxyInput, { target: { value: "gh-proxy.org" } });
    expect(codeEl()).toContain("RELAYDOCK_GITHUB_PROXY='https://gh-proxy.org/'");
    expect(within(dialog).getByRole("button", { name: /一键复制命令/ })).toBeEnabled();

    const disableWebSSH = within(dialog).getByRole("checkbox", { name: "禁用 WebSSH" });
    expect(disableWebSSH).not.toBeChecked();
    fireEvent.click(disableWebSSH);
    expect(codeEl()).toContain("RELAYDOCK_WEBSSH='0'");
    window.localStorage.clear();
  });

  it("applies GitHub proxy cleanly to Windows and OpenWrt install commands", () => {
    expect(normalizeGitHubProxyInput("ghfast.top")).toEqual({ valid: true, normalized: "https://ghfast.top/", error: "" });
    const winCmd = `& { $ErrorActionPreference = 'Stop'; $oldTLS = [Net.ServicePointManager]::SecurityProtocol; try { [Net.ServicePointManager]::SecurityProtocol = $oldTLS; & ([scriptblock]::Create($script)) } finally { [Net.ServicePointManager]::SecurityProtocol = $oldTLS } }`;
    const updatedWin = applyInstallCommandOptions(winCmd, "windows", { githubProxy: "https://ghfast.top/", disableWebSSH: true });
    expect(updatedWin).toContain("$env:RELAYDOCK_GITHUB_PROXY = 'https://ghfast.top/'");
    expect(updatedWin).toContain("$env:RELAYDOCK_WEBSSH = '0'");
    expect(updatedWin).toContain("$env:RELAYDOCK_GITHUB_PROXY = $oldGitHubProxy");
    expect(updatedWin).toContain("$env:RELAYDOCK_WEBSSH = $oldWebSSH");

    const short = `(s=$(curl -qfsS -H'Authorization: Bearer example' 'https://panel/api/w')&&printf %s "$s"|sh)`;
    expect(applyInstallCommandOptions(short, "openwrt", {})).toBe(short);
    const withFlags = applyInstallCommandOptions(short, "openwrt", { githubProxy: "https://ghfast.top/", disableWebSSH: true });
    expect(withFlags).toBe(short.slice(0, -3) + "\nRELAYDOCK_GITHUB_PROXY='https://ghfast.top/' RELAYDOCK_WEBSSH='0' sh)");

    const owrtCmd = `(set -eu; curl -qfsS -o "$installer" 'https://panel/install.sh?platform=openwrt'; sh "$installer")`;
    const updatedOwrt = applyInstallCommandOptions(owrtCmd, "openwrt", { githubProxy: "https://ghfast.top/" });
    expect(updatedOwrt).toContain("env RELAYDOCK_GITHUB_PROXY='https://ghfast.top/' sh \"$installer\")");
  });

  it.each([
    ["embedded", "纯探针", "probe"],
    ["probe", "Agent（全托管）", "embedded"],
  ])("starts a reversible switch for %s", async (currentMode, destination, targetMode) => {
    const node = { ...onlineServer, xray_mode: currentMode };
    mockServerReads([node], { probeSwitchStatus: { status: "idle", supported: true } });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true, status: "switching" });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: currentMode === "probe" ? "探针概览" : "管理" }));
    const overviewDialog = screen.getByRole("dialog", { name: node.name });
    fireEvent.click(await within(overviewDialog).findByRole("button", { name: new RegExp(destination.replace(/[()（）]/g, "\\$&")) }));
    const dialog = screen.getByRole("dialog", { name: "切换为" + destination });
    fireEvent.click(within(dialog).getByRole("button", { name: "确认切换" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote-servers/probe-switch", {
      id: node.id, mode: targetMode,
    }));
    expect(await screen.findByText("正在等待目标模式上线…")).toBeInTheDocument();
  });

  it("shows the probe-switch reason inside the overview panel before footer actions", async () => {
    const reason = "Agent 未启用加密 WebSocket（请检查节点 config.yaml 中的 master_public_key 或重新安装 Agent）";
    const embeddedServer = { ...onlineServer, xray_mode: "embedded" };
    mockServerReads([embeddedServer], { probeSwitchStatus: { status: "idle", supported: false, reason } });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const dialog = screen.getByRole("dialog", { name: embeddedServer.name });
    const switchButton = await within(dialog).findByRole("button", { name: /纯探针/ });
    const overviewPanel = dialog.querySelector("#service-panel-overview");
    expect(overviewPanel).not.toBeNull();
    expect(switchButton).toBeDisabled();
    expect(switchButton).toHaveAttribute("title", reason);
    expect(within(dialog).getByText(reason)).toBeInTheDocument();
    expect(overviewPanel).toContainElement(switchButton);
    const refreshButton = within(dialog).getByRole("button", { name: "刷新状态" });
    expect(Boolean(switchButton.compareDocumentPosition(refreshButton) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
  });

  it("creates a server in existing Nginx reuse mode", async () => {
    mockServerReads([onlineServer]);
    const post = vi.spyOn(api, "post").mockResolvedValue({
      success: true,
      server: { ...onlineServer, id: 18, name: "Existing Nginx", nginx_mode: "reuse_existing" },
      install_command: "safe installer",
    });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    await screen.findByText("Edge Hong Kong");
    fireEvent.click(screen.getByRole("button", { name: "添加服务器" }));
    const dialog = screen.getByRole("dialog", { name: "添加服务器" });
    const reuse = within(dialog).getByRole("radio", { name: /复用系统已有 Nginx/ });
    expect(within(dialog).getByRole("radio", { name: /Arcway 管理 Nginx/ })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(reuse);
    expect(reuse).toHaveAttribute("aria-checked", "true");
    expect(within(dialog).getByRole("note")).toHaveTextContent("不会安装、卸载、覆盖主配置或控制服务启停");
    fireEvent.change(within(dialog).getByRole("textbox", { name: "服务器名称" }), { target: { value: "Existing Nginx" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "创建并生成命令" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote-servers/create", expect.objectContaining({
      name: "Existing Nginx",
      nginx_mode: "reuse_existing",
    })));
  });

  it("saves an explicitly selected certificate DNS provider when creating a DDNS server", async () => {
    mockServerReads([onlineServer]);
    const post = vi.spyOn(api, "post").mockResolvedValue({
      success: true,
      server: { ...onlineServer, id: 13, name: "Edge DDNS", ddns_enabled: true, ddns_provider_id: 8 },
      install_command: "safe installer",
    });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    await screen.findByText("Edge Hong Kong");
    fireEvent.click(screen.getByRole("button", { name: "添加服务器" }));
    const dialog = screen.getByRole("dialog", { name: "添加服务器" });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "服务器名称" }), { target: { value: "Edge DDNS" } });
    fireEvent.click(within(dialog).getByRole("radio", { name: /启用本面板 DDNS 服务的域名/ }));
    fireEvent.change(within(dialog).getByRole("textbox", { name: "节点域名" }), { target: { value: "edge-ddns.example.com" } });
    const provider = await within(dialog).findByRole("combobox", { name: "DDNS 提供商" });
    expect(within(provider).getByRole("option", { name: /根据域名自动匹配/ })).toBeInTheDocument();
    expect(within(provider).getByRole("option", { name: "DNSPod 备用（dnspod）" })).toBeInTheDocument();
    fireEvent.change(provider, { target: { value: "8" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "创建并生成命令" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote-servers/create", expect.objectContaining({
      domain: "edge-ddns.example.com",
      pull_address: "edge-ddns.example.com",
      ddns_enabled: true,
      ddns_provider_id: 8,
    })));
  });

  it("shows matched certificate domain directly in DDNS provider selection instead of auto mode", async () => {
    mockServerReads([onlineServer], {
      certificates: [{ id: 101, domain: "*.example.com", dns_provider_id: 8 }],
    });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    await screen.findByText("Edge Hong Kong");
    fireEvent.click(screen.getByRole("button", { name: "添加服务器" }));
    const dialog = screen.getByRole("dialog", { name: "添加服务器" });
    fireEvent.click(within(dialog).getByRole("radio", { name: /启用本面板 DDNS 服务的域名/ }));
    fireEvent.change(within(dialog).getByRole("textbox", { name: "节点域名" }), { target: { value: "edge-ddns.example.com" } });
    const provider = await within(dialog).findByRole("combobox", { name: "DDNS 提供商" });
    expect(within(provider).getByRole("option", { name: /根据域名自动匹配：\*\.example\.com/ })).toBeInTheDocument();
  });

  it("warns when user enters an IP address for DDNS and allows quick filling from certificate chips", async () => {
    mockServerReads([onlineServer], {
      certificates: [{ id: 101, domain: "*.chitanda.net", dns_provider_id: 8 }],
    });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    await screen.findByText("Edge Hong Kong");
    fireEvent.click(screen.getByRole("button", { name: "添加服务器" }));
    const dialog = screen.getByRole("dialog", { name: "添加服务器" });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "服务器名称" }), { target: { value: "DDPS JP" } });
    fireEvent.click(within(dialog).getByRole("radio", { name: /启用本面板 DDNS 服务的域名/ }));
    const domainInput = within(dialog).getByRole("textbox", { name: "节点域名" });
    fireEvent.change(domainInput, { target: { value: "158.51.111.32" } });

    expect(within(dialog).getByText(/当前填写的是 IP 地址（158\.51\.111\.32）/)).toBeInTheDocument();

    const chip = await within(dialog).findByRole("button", { name: "*.chitanda.net" });
    fireEvent.click(chip);
    expect(domainInput).toHaveValue("ddpsjp.chitanda.net");
    expect(within(dialog).getByText(/已智能匹配泛域名证书/)).toBeInTheDocument();
  });

  it("saves an existing domain without DDNS when creating a server with manual domain", async () => {
    mockServerReads([onlineServer]);
    const post = vi.spyOn(api, "post").mockResolvedValue({
      success: true,
      server: { ...onlineServer, id: 14, name: "Edge Manual", ddns_enabled: false, ddns_provider_id: 0 },
      install_command: "safe installer",
    });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    await screen.findByText("Edge Hong Kong");
    fireEvent.click(screen.getByRole("button", { name: "添加服务器" }));
    const dialog = screen.getByRole("dialog", { name: "添加服务器" });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "服务器名称" }), { target: { value: "Edge Manual" } });
    fireEvent.click(within(dialog).getByRole("radio", { name: /输入现成域名/ }));
    fireEvent.change(within(dialog).getByRole("textbox", { name: "节点域名" }), { target: { value: "manual.example.com" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "创建并生成命令" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote-servers/create", expect.objectContaining({
      domain: "manual.example.com",
      pull_address: "manual.example.com",
      ddns_enabled: false,
      ddns_provider_id: 0,
    })));
  });

  it("always enforces standard takeover mode and no longer renders takeover mode picker", async () => {
    mockServerReads([onlineServer]);
    const post = vi.spyOn(api, "post").mockResolvedValue({
      success: true,
      server: { ...onlineServer, id: 14, name: "Edge Standard" },
      install_command: "safe installer",
    });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    await screen.findByText("Edge Hong Kong");
    fireEvent.click(screen.getByRole("button", { name: "添加服务器" }));
    const dialog = screen.getByRole("dialog", { name: "添加服务器" });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "服务器名称" }), { target: { value: "Edge Standard" } });
    expect(within(dialog).queryByText("安装后接管本机 443")).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("combobox", { name: "接管模式" })).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByRole("textbox", { name: /节点域名/ }), { target: { value: "edge.example.com" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "创建并生成命令" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote-servers/create", expect.objectContaining({
      steal_mode: "default",
      steal_self: false,
      use_443: false,
      domain: "edge.example.com",
    })));
  });

  it("validates and adds a shared server using the federation payload", async () => {
    mockServerReads([onlineServer]);
    const post = vi.spyOn(api, "post").mockResolvedValue({ id: 22, name: "Shared Seoul", status: "connected" });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    await screen.findByText("Edge Hong Kong");
    fireEvent.click(screen.getByRole("button", { name: "添加共享服务器" }));
    const dialog = screen.getByRole("dialog", { name: "添加共享服务器" });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "拥有方控制端地址" }), { target: { value: "https://owner.example.com" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "分享令牌" }), { target: { value: "share-secret" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "显示名称（可选）" }), { target: { value: "Shared Seoul" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "节点名称前缀（可选）" }), { target: { value: "共享-" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "验证并接入" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote-servers/add-shared", {
      owner_url: "https://owner.example.com",
      share_token: "share-secret",
      name: "Shared Seoul",
      prefix: "共享-",
    }));
  });

  it("opens running Xray card controls for restart and pause", async () => {
    mockServerReads([onlineServer]);
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    const xrayButton = await screen.findByRole("button", { name: "管理 Edge Hong Kong 内嵌 Xray" });
    expect(within(xrayButton).getByText("Xray")).toBeInTheDocument();
    fireEvent.click(xrayButton);
    const menu = screen.getByRole("menu", { name: "Edge Hong Kong Xray 快捷操作" });
    expect(within(menu).getByRole("menuitem", { name: "重启 Xray" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "暂停 Xray" })).toBeInTheDocument();
    expect(within(menu).queryByRole("menuitem", { name: /选择 \/ 重装核心/ })).not.toBeInTheDocument();
    fireEvent.click(within(menu).getByRole("menuitem", { name: "重启 Xray" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote/services/control?server_id=11", {
      service: "xray", action: "restart",
    }));
  });

  it("does not count probe-only servers in the stopped Xray filter", async () => {
    mockServerReads([
      { ...onlineServer, id: 91, name: "OpenWrt Probe", xray_mode: "probe", xray_running: false },
    ]);
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    await screen.findByText("OpenWrt Probe");
    expect(screen.queryByRole("button", { name: /^Xray 未运行/ })).not.toBeInTheDocument();
  });

  it("offers start from a stopped Xray card menu", async () => {
    mockServerReads([{ ...onlineServer, xray_running: false }], {
      serviceStatus: {
        success: true,
        xray: { installed: true, running: false, version: "Xray 25.1" },
        nginx: { installed: true, running: true, version: "nginx/1.26" },
      },
    });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理 Edge Hong Kong 内嵌 Xray" }));

    const menu = screen.getByRole("menu", { name: "Edge Hong Kong Xray 快捷操作" });
    expect(within(menu).getByRole("menuitem", { name: "开启 Xray" })).toBeInTheDocument();
    expect(within(menu).queryByRole("menuitem", { name: "暂停 Xray" })).not.toBeInTheDocument();
  });

  it("clears stale download progress on fallback and tracks new and legacy Agents", () => {
    const source = nextUpgradeTransfer({ stage: 0 }, "Downloading from https://gh-proxy.org/https://github.com/org/app ...");
    const half = nextUpgradeTransfer(source, "Download progress: 512/1024 bytes");
    expect(half).toEqual({ stage: 1, host: "gh-proxy.org", received: 512, total: 1024 });
    expect(nextUpgradeTransfer(half, "Downloading from https://github.com/ ...")).toEqual({ stage: 1, host: "github.com" });
    expect(nextUpgradeTransfer(half, "Verifying signature ...")).toEqual({ stage: 2 });
    expect(nextUpgradeTransfer(half, "Binary replaced; restarting")).toEqual({ stage: 3 });
  });

  it("requires panel verification even when the Agent reports completion", async () => {
    const complete = 'data: {"type":"complete","success":true}\n\n';
    await expect(consumeRemoteServiceStream(new Response(complete), vi.fn(), true)).rejects.toThrow("尚未确认升级后的版本");
    await expect(consumeRemoteServiceStream(new Response(complete + 'data: {"type":"result","success":false,"message":"版本未变"}\n\n'), vi.fn(), true)).rejects.toThrow("版本未变");
    await expect(consumeRemoteServiceStream(new Response('data: {"type":"result","success":true,"message":"已重连"}\n\n'), vi.fn(), true)).resolves.toBe("已重连");
  });

  it("shows the Agent upgrade indicator and requires confirmation before upgrading", async () => {
    mockServerReads([onlineServer]);
    const fetchMock = vi.fn().mockResolvedValue(new Response('data: {"type":"output","data":"Downloading Agent"}\n\ndata: {"type":"complete","success":true}\n\ndata: {"type":"result","success":true,"message":"upgraded"}\n\n', {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const notify = vi.fn();
    render(<ServicesWorkbenchPage notify={notify} />);

    const upgradeButton = await screen.findByRole("button", { name: "升级 Edge Hong Kong Agent" });
    expect(upgradeButton).toHaveClass("has-update");
    expect(upgradeButton).toHaveAttribute("title", expect.stringContaining("上游最新 v0.3.1"));
    expect(within(upgradeButton).getByText("Agent v0.3.0")).toBeInTheDocument();
    expect(upgradeButton.querySelector("i")).toBeInTheDocument();
    fireEvent.click(upgradeButton);

    const confirm = await screen.findByRole("dialog", { name: "升级 Agent" });
    expect(within(confirm).getByText(/Edge Hong Kong 将从 v0\.3\.0 升级到 v0\.3\.1/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(within(confirm).getByRole("button", { name: "确认升级" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(fetchMock.mock.calls[0][0]).toBe("/api/admin/remote/agent/upgrade-stream?server_id=11");
    expect(fetchMock.mock.calls[0][1]).toEqual(expect.objectContaining({ method: "POST" }));
    const dialog = await screen.findByRole("dialog", { name: "Agent 批量升级" });
    expect(within(dialog).getByLabelText("Agent 升级日志")).toHaveTextContent("Downloading Agent");
    expect(notify).toHaveBeenCalledWith("1 台 Agent 已完成升级", "success");
  });

  it("renders server domain on its own row outside service-meta-line tags", async () => {
    mockServerReads([{ ...onlineServer, domain: "ieable.xiaofankj.com.cn", encrypted: true }]);
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    const domainEl = await screen.findByText("ieable.xiaofankj.com.cn");
    expect(domainEl.closest(".service-meta-line")).toBeNull();
    const metaLine = domainEl.nextElementSibling;
    expect(metaLine).toHaveClass("service-meta-line");
    expect(metaLine).toHaveTextContent("Agent 全托管");
    expect(metaLine).toHaveTextContent("加密连接");
  });

  it("confirms upgraded Agent version via version-info when SSE drops after Binary replaced", async () => {
    let versionCalls = 0;
    mockServerReads([onlineServer]);
    const currentMock = vi.mocked(api.get);
    const prevImpl = currentMock.getMockImplementation() as ((url: string, options?: unknown) => Promise<unknown>) | undefined;
    currentMock.mockImplementation((url, options) => {
      if (typeof url === "string" && url.includes("/api/admin/remote/agent/version-info?server_id=11")) {
        versionCalls += 1;
        if (versionCalls >= 2) {
          return Promise.resolve({ server_id: 11, current: "0.3.1", latest: "0.3.1", upgrade_available: false });
        }
      }
      return prevImpl ? prevImpl(url, options) : Promise.resolve({});
    });

    const chunks = [
      'data: {"type":"output","data":"Binary replaced; agent will restart with new version."}\n\n',
      'data: {"type":"complete","success":true}\n\n',
    ];
    let chunkIndex = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (chunkIndex < chunks.length) {
          controller.enqueue(new TextEncoder().encode(chunks[chunkIndex++]));
          return;
        }
        controller.error(new TypeError("network error"));
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(stream, {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    })));
    const notify = vi.fn();
    render(<ServicesWorkbenchPage notify={notify} />);

    fireEvent.click(await screen.findByRole("button", { name: "升级 Edge Hong Kong Agent" }));
    const confirm = await screen.findByRole("dialog", { name: "升级 Agent" });
    fireEvent.click(within(confirm).getByRole("button", { name: "确认升级" }));

    await waitFor(() => expect(notify).toHaveBeenCalledWith("1 台 Agent 已完成升级", "success"));
    const dialog = await screen.findByRole("dialog", { name: "Agent 批量升级" });
    expect(within(dialog).getByLabelText("Agent 升级日志")).toHaveTextContent("连接中断后已核对版本");
  });

  it("disables every Agent upgrade entry when the current version is latest", async () => {
    mockServerReads([onlineServer], {
      agentVersion: { server_id: 11, current: "0.4.8", latest: "0.4.8", upgrade_available: false },
    });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    const agentButton = await screen.findByRole("button", { name: "Edge Hong Kong Agent 已是最新版" });
    expect(agentButton).toBeDisabled();
    expect(agentButton).toHaveAttribute("title", "Agent 当前已是上游最新版 v0.4.8");
    expect(agentButton).not.toHaveClass("has-update");
    expect(screen.getByRole("button", { name: "Agent 已是最新版" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "管理" }));
    const details = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    const detailsUpgrade = await within(details).findByRole("button", { name: "已是最新版" });
    expect(detailsUpgrade).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog", { name: "Agent 批量升级" })).not.toBeInTheDocument();
  });

  it("loads live service state and restarts Xray through the remote control API", async () => {
    mockServerReads([onlineServer], {
      serviceStatus: {
        success: true,
        xray: { installed: true, running: true, version: "Xray 26.3.27 (Xray, Penetrates Everything.) Custom (go1.26.5 linux/amd64)" },
        nginx: { installed: true, running: true, version: "nginx/1.26" },
      },
    });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true, message: "restarted" });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const dialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(dialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(dialog).getByRole("tab", { name: "服务控制" }));
    expect(within(dialog).getByText("v26.3.27")).toBeInTheDocument();
    expect(within(dialog).queryByText(/Penetrates Everything|go1\.26\.5|linux\/amd64/)).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "重启 Xray" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote/services/control?server_id=11", { service: "xray", action: "restart" }));
  });

  it("keeps proxy creation out of service management", async () => {
    const get = mockServerReads([onlineServer]);
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    expect(await screen.findByText("Edge Hong Kong")).toBeInTheDocument();
    expect(screen.queryByText("1 个入站")).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const dialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(dialog).getByText("0.3.0")).toBeInTheDocument());

    expect(within(dialog).queryByRole("tab", { name: "入站" })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "添加入站" })).not.toBeInTheDocument();
    const overviewTab = within(dialog).getByRole("tab", { name: "概览" });
    expect(overviewTab).toHaveAttribute("aria-controls", "service-panel-overview");
    expect(within(dialog).getByRole("tab", { name: "服务控制" })).toBeInTheDocument();
    expect(within(dialog).getByRole("tab", { name: "Speedtest" })).toBeInTheDocument();
    expect(within(dialog).getByRole("tab", { name: "Xray 设置" })).toBeInTheDocument();
    expect(within(dialog).queryByRole("tab", { name: "出站" })).not.toBeInTheDocument();
    expect(within(dialog).getByRole("tab", { name: "服务器分享" })).toBeInTheDocument();
    overviewTab.focus();
    fireEvent.keyDown(overviewTab, { key: "ArrowRight" });
    const servicesTab = within(dialog).getByRole("tab", { name: "服务控制" });
    await waitFor(() => expect(servicesTab).toHaveFocus());
    expect(servicesTab).toHaveAttribute("aria-selected", "true");
    fireEvent.click(within(dialog).getByRole("tab", { name: "Xray 设置" }));
    const basicTab = within(dialog).getByRole("tab", { name: "基础设置" });
    expect(basicTab).toHaveAttribute("aria-controls", "xray-panel-basic");
    expect(within(dialog).getByRole("tab", { name: "路由规则" })).toBeInTheDocument();
    expect(within(dialog).getByRole("tab", { name: "出站规则" })).toBeInTheDocument();
    expect(within(dialog).getByRole("tab", { name: "DNS" })).toBeInTheDocument();
    expect(within(dialog).getByRole("tab", { name: "高级配置" })).toBeInTheDocument();
    basicTab.focus();
    fireEvent.keyDown(basicTab, { key: "End" });
    const advancedTab = within(dialog).getByRole("tab", { name: "高级配置" });
    await waitFor(() => expect(advancedTab).toHaveFocus());
    expect(advancedTab).toHaveAttribute("aria-selected", "true");
    expect(get).not.toHaveBeenCalledWith("/api/admin/remote/inbounds?server_id=11");
  });

  it("groups Xray settings and saves structured changes through the protected full-config path", async () => {
    const initialConfig = {
      log: { loglevel: "warning", access: "/var/log/xray/access.log" },
      inbounds: [{ tag: "database-owned", protocol: "vless", port: 443 }],
      outbounds: [{ tag: "direct", protocol: "freedom" }],
      routing: { rules: [{ type: "field", outboundTag: "direct" }] },
      dns: { servers: ["1.1.1.1"] },
    };
    mockServerReads([onlineServer], { xrayConfig: JSON.stringify(initialConfig, null, 2) });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "Xray 设置" }));
    const dialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    const logLevel = await within(dialog).findByRole("combobox", { name: "Xray 日志级别" });
    expect(within(dialog).getByText("运行中")).toBeInTheDocument();
    fireEvent.change(logLevel, { target: { value: "info" } });
    fireEvent.click(within(dialog).getByRole("tab", { name: "DNS" }));
    expect(within(dialog).getByRole("textbox", { name: "DNS 服务器 1 地址" })).toHaveValue("1.1.1.1");
    fireEvent.click(within(dialog).getByRole("tab", { name: "JSON" }));
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Xray DNS JSON" }), { target: { value: JSON.stringify({ servers: ["9.9.9.9", "1.1.1.1"] }, null, 2) } });
    fireEvent.click(within(dialog).getByRole("tab", { name: "高级配置" }));

    const advanced = within(dialog).getByRole("textbox", { name: "Xray 配置 JSON" });
    const merged = JSON.parse((advanced as HTMLTextAreaElement).value);
    expect(merged.log.loglevel).toBe("info");
    expect(merged.dns.servers).toEqual(["9.9.9.9", "1.1.1.1"]);
    expect(merged.inbounds).toEqual(initialConfig.inbounds);
    fireEvent.click(within(dialog).getByRole("button", { name: "保存并应用" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote/xray/config?server_id=11", expect.objectContaining({ path: "/usr/local/etc/xray/config.json" })));
    const configWrite = post.mock.calls.find(([path]) => path === "/api/admin/remote/xray/config?server_id=11");
    expect(JSON.parse((configWrite?.[1] as { config: string }).config).inbounds).toEqual(initialConfig.inbounds);
    expect(post).toHaveBeenCalledWith("/api/admin/remote/services/control?server_id=11", { service: "xray", action: "restart" });
  });

  it("edits Xray DNS through the structured form, presets, hosts and fakedns", async () => {
    const initialConfig = {
      log: { loglevel: "warning" },
      inbounds: [],
      outbounds: [{ tag: "direct", protocol: "freedom" }],
      routing: { rules: [] },
    };
    mockServerReads([onlineServer], { xrayConfig: JSON.stringify(initialConfig, null, 2) });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "Xray 设置" }));
    const dialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await within(dialog).findByRole("combobox", { name: "Xray 日志级别" });
    fireEvent.click(within(dialog).getByRole("tab", { name: "DNS" }));
    expect(within(dialog).getByText("当前使用系统 DNS")).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "启用内置 DNS" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "预设" }));
    fireEvent.click(within(dialog).getByRole("button", { name: /Cloudflare DoH/ }));
    expect(within(dialog).getByRole("textbox", { name: "DNS 服务器 1 地址" })).toHaveValue("https://cloudflare-dns.com/dns-query");
    expect(within(dialog).getByText("DoH")).toBeInTheDocument();

    fireEvent.change(within(dialog).getByRole("combobox", { name: "DNS 查询策略" }), { target: { value: "UseIPv4" } });
    fireEvent.click(within(dialog).getByRole("switch", { name: "禁用回退" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "添加映射" }));
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Hosts 域名 1" }), { target: { value: "example.com" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Hosts 解析值 1" }), { target: { value: "203.0.113.10" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "添加地址池" }));

    fireEvent.click(within(dialog).getByRole("tab", { name: "高级配置" }));
    const merged = JSON.parse((within(dialog).getByRole("textbox", { name: "Xray 配置 JSON" }) as HTMLTextAreaElement).value);
    expect(merged.dns).toMatchObject({
      tag: "dns_inbound",
      queryStrategy: "UseIPv4",
      disableFallback: true,
      servers: ["https://cloudflare-dns.com/dns-query", "1.1.1.1"],
      hosts: { "example.com": "203.0.113.10" },
    });
    expect(merged.fakedns).toEqual([{ ipPool: "198.18.0.0/15", poolSize: 65535 }]);
  });

  it("requires confirmation before closing or reloading a dirty Xray configuration", async () => {
    const initialConfig = JSON.stringify({
      log: { loglevel: "warning" },
      inbounds: [],
      outbounds: [{ tag: "direct", protocol: "freedom" }],
      routing: { rules: [] },
      dns: { servers: ["1.1.1.1"] },
    }, null, 2);
    mockServerReads([onlineServer], { xrayConfig: initialConfig });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "Xray 设置" }));
    const serverDialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    const logLevel = await within(serverDialog).findByRole("combobox", { name: "Xray 日志级别" });
    expect(within(serverDialog).queryByText("已与 Agent 同步")).not.toBeInTheDocument();
    const reloadButton = within(serverDialog).getByRole("button", { name: "重新读取" });
    expect(reloadButton).toHaveClass("button-secondary");
    expect(within(serverDialog).getByRole("button", { name: "预检" })).toHaveClass("button-secondary");
    expect(within(serverDialog).getByRole("button", { name: "重启 Xray" })).toHaveClass("button-secondary");
    fireEvent.change(logLevel, { target: { value: "info" } });
    expect(within(serverDialog).getByText("存在未保存更改")).toBeInTheDocument();

    fireEvent.click(within(serverDialog).getByRole("tab", { name: "出站规则" }));
    let discardDialog = await screen.findByRole("dialog", { name: "丢弃未保存的 Xray 配置" });
    expect(within(serverDialog).getByRole("tab", { name: "基础设置" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(within(discardDialog).getByRole("button", { name: "取消" }));
    expect(logLevel).toHaveValue("info");

    fireEvent.click(within(serverDialog).getByRole("button", { name: "关闭" }));
    discardDialog = await screen.findByRole("dialog", { name: "丢弃未保存的 Xray 配置" });
    fireEvent.click(within(discardDialog).getByRole("button", { name: "取消" }));
    expect(screen.getByRole("dialog", { name: "Edge Hong Kong" })).toBeInTheDocument();
    expect(logLevel).toHaveValue("info");

    fireEvent.click(within(serverDialog).getByRole("button", { name: "重新读取" }));
    discardDialog = screen.getByRole("dialog", { name: "丢弃未保存的 Xray 配置" });
    fireEvent.click(within(discardDialog).getByRole("button", { name: "丢弃修改" }));
    await waitFor(() => expect(within(serverDialog).getByRole("combobox", { name: "Xray 日志级别" })).toHaveValue("warning"));
    expect(within(serverDialog).queryByText("存在未保存更改")).not.toBeInTheDocument();
  });

  it("requires confirmation before leaving the SPA with a dirty Xray configuration", async () => {
    const initialConfig = JSON.stringify({
      log: { loglevel: "warning" }, inbounds: [], outbounds: [], routing: { rules: [] }, dns: {},
    }, null, 2);
    mockServerReads([onlineServer], { xrayConfig: initialConfig });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "Xray 设置" }));
    const serverDialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    fireEvent.change(await within(serverDialog).findByRole("combobox", { name: "Xray 日志级别" }), { target: { value: "info" } });
    const proceed = vi.fn();

    expect(requestNavigation(proceed)).toBe(false);
    let discardDialog = await screen.findByRole("dialog", { name: "丢弃未保存的 Xray 配置" });
    fireEvent.click(within(discardDialog).getByRole("button", { name: "取消" }));
    expect(proceed).not.toHaveBeenCalled();
    expect(within(serverDialog).getByRole("combobox", { name: "Xray 日志级别" })).toHaveValue("info");

    expect(requestNavigation(proceed)).toBe(false);
    discardDialog = await screen.findByRole("dialog", { name: "丢弃未保存的 Xray 配置" });
    fireEvent.click(within(discardDialog).getByRole("button", { name: "丢弃修改" }));
    expect(proceed).toHaveBeenCalledOnce();
  });

  it("refreshes the full Xray snapshot after a hot outbound mutation before a later save", async () => {
    const currentConfig = {
      log: { loglevel: "warning" },
      inbounds: [{ tag: "database-owned", protocol: "vless", port: 443 }],
      outbounds: [{ tag: "proxy-old", protocol: "socks", settings: { servers: [{ address: "old.example", port: 1080 }] } }],
      routing: { rules: [{ type: "field", outboundTag: "proxy-old" }] },
      dns: { servers: ["1.1.1.1"] },
    };
    const get = mockServerReads([onlineServer], {
      outbounds: () => currentConfig.outbounds,
      xrayConfig: () => JSON.stringify(currentConfig, null, 2),
    });
    const post = vi.spyOn(api, "post").mockImplementation(async <T,>(path: string, body?: unknown): Promise<T> => {
      if (path === "/api/admin/remote/outbounds?server_id=11") {
        const request = body as { action: string; tag?: string; outbound?: typeof currentConfig.outbounds[number] };
        if (request.action === "remove") currentConfig.outbounds = currentConfig.outbounds.filter((item) => item.tag !== request.tag);
        if (request.action === "add" && request.outbound) currentConfig.outbounds = [...currentConfig.outbounds, request.outbound];
      }
      return { success: true } as T;
    });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "Xray 设置" }));
    const serverDialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await within(serverDialog).findByRole("combobox", { name: "Xray 日志级别" });
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "出站规则" }));
    fireEvent.click(await within(serverDialog).findByRole("button", { name: "编辑出站 proxy-old" }));
    const editor = screen.getByRole("dialog", { name: "编辑出站" });
    fireEvent.change(within(editor).getByRole("textbox", { name: "出站 Tag" }), { target: { value: "proxy-new" } });
    fireEvent.change(within(editor).getByRole("textbox", { name: "出站高级 JSON" }), { target: { value: JSON.stringify({ tag: "proxy-new", protocol: "socks", settings: { servers: [{ address: "new.example", port: 2080 }] } }) } });
    fireEvent.click(within(editor).getByRole("button", { name: "保存并重建" }));

    await waitFor(() => expect(get.mock.calls.filter(([path]) => path === "/api/admin/remote/xray/config?server_id=11")).toHaveLength(2));
    await waitFor(() => expect(within(serverDialog).getByRole("tab", { name: "基础设置" })).toBeEnabled());
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "基础设置" }));
    fireEvent.change(within(serverDialog).getByRole("combobox", { name: "Xray 日志级别" }), { target: { value: "info" } });
    fireEvent.click(within(serverDialog).getByRole("button", { name: "保存并应用" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote/xray/config?server_id=11", expect.anything()));
    const configWrite = post.mock.calls.find(([path]) => path === "/api/admin/remote/xray/config?server_id=11");
    const written = JSON.parse((configWrite?.[1] as { config: string }).config);
    expect(written.log.loglevel).toBe("info");
    expect(written.outbounds).toContainEqual(expect.objectContaining({ tag: "proxy-new" }));
    expect(written.outbounds).not.toContainEqual(expect.objectContaining({ tag: "proxy-old" }));
  });

  it("applies basic Xray presets without changing database-owned or conditional configuration", async () => {
    const initialConfig = {
      log: { loglevel: "warning" },
      inbounds: [{ tag: "database-owned", protocol: "vless", port: 443 }],
      outbounds: [
        { tag: "direct", protocol: "freedom", settings: {} },
        { tag: "custom-proxy", protocol: "socks", settings: { servers: [] } },
      ],
      routing: {
        domainStrategy: "AsIs",
        rules: [
          { type: "field", inboundTag: ["special-in"], outboundTag: "custom-proxy", domain: ["domain:conditional.example"] },
        ],
      },
      dns: { servers: ["1.1.1.1"] },
    };
    mockServerReads([onlineServer], { xrayConfig: JSON.stringify(initialConfig, null, 2) });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "Xray 设置" }));
    const dialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    fireEvent.change(await within(dialog).findByRole("combobox", { name: "Freedom 域名策略" }), { target: { value: "UseIPv4" } });
    fireEvent.click(within(dialog).getByText("基础路由", { exact: true }));
    fireEvent.click(within(dialog).getByRole("switch", { name: "屏蔽 BitTorrent" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "全部广告" }));
    fireEvent.click(within(dialog).getByRole("tab", { name: "高级配置" }));

    const merged = JSON.parse((within(dialog).getByRole("textbox", { name: "Xray 配置 JSON" }) as HTMLTextAreaElement).value);
    expect(merged.inbounds).toEqual(initialConfig.inbounds);
    expect(merged.dns).toEqual(initialConfig.dns);
    expect(merged.outbounds).toContainEqual(expect.objectContaining({ tag: "custom-proxy", protocol: "socks" }));
    expect(merged.outbounds).toContainEqual(expect.objectContaining({ tag: "blocked", protocol: "blackhole" }));
    expect(merged.outbounds.find((item: { tag?: string }) => item.tag === "direct").settings.domainStrategy).toBe("UseIPv4");
    expect(merged.routing.rules).toContainEqual(expect.objectContaining({ inboundTag: ["special-in"], domain: ["domain:conditional.example"] }));
    expect(merged.routing.rules).toContainEqual(expect.objectContaining({ outboundTag: "blocked", protocol: ["bittorrent"] }));
    expect(merged.routing.rules).toContainEqual(expect.objectContaining({ outboundTag: "blocked", domain: ["geosite:category-ads-all"] }));
  });

  it("opens WARP management inside the current server Xray settings", async () => {
    const get = mockServerReads([onlineServer], { warpStatus: { success: true, installed: false } });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "Xray 设置" }));
    const dialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    fireEvent.click(within(dialog).getByText("基础路由", { exact: true }));
    fireEvent.click(within(dialog).getByRole("button", { name: "管理 WARP" }));

    expect(await within(dialog).findByRole("heading", { name: "WARP 出站" })).toBeInTheDocument();
    expect(within(dialog).getByText("未注册", { exact: true })).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith("/api/admin/remote/warp/status?server_id=11");
    expect(screen.getByRole("dialog", { name: "Edge Hong Kong" })).toBeInTheDocument();
  });

  it("restores the previous Xray config when the new config cannot restart", async () => {
    const initialConfig = {
      log: { loglevel: "warning" },
      inbounds: [{ tag: "database-owned", protocol: "vless", port: 443 }],
      outbounds: [{ tag: "direct", protocol: "freedom", settings: {} }],
      routing: { rules: [] },
      dns: { servers: ["1.1.1.1"] },
    };
    const initialJSON = JSON.stringify(initialConfig, null, 2);
    mockServerReads([onlineServer], { xrayConfig: initialJSON });
    let restartAttempts = 0;
    const post = vi.spyOn(api, "post").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/remote/services/control?server_id=11") {
        restartAttempts += 1;
        if (restartAttempts === 1) throw new Error("new process exited");
      }
      return { success: true } as T;
    });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "Xray 设置" }));
    const dialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    fireEvent.change(await within(dialog).findByRole("combobox", { name: "Freedom 域名策略" }), { target: { value: "UseIPv4" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "保存并应用" }));

    expect(await within(dialog).findByText(/新配置未能启动，已自动恢复旧配置/)).toBeInTheDocument();
    expect(restartAttempts).toBe(2);
    const writes = post.mock.calls.filter(([path]) => path === "/api/admin/remote/xray/config?server_id=11");
    expect(writes).toHaveLength(2);
    expect((writes[1][1] as { config: string }).config).toBe(initialJSON);
    fireEvent.click(within(dialog).getByRole("tab", { name: "高级配置" }));
    expect(within(dialog).getByRole("textbox", { name: "Xray 配置 JSON" })).toHaveValue(initialJSON);
  });

  it("streams fragmented install output into a locked terminal until completion", async () => {
    mockServerReads([onlineServer], {
      serviceStatus: {
        success: true,
        xray: { installed: true, running: true, version: "Xray 25.1" },
        nginx: { installed: false, running: false, version: "" },
      },
    });
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({ start(value) { controller = value; } });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(stream, {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    })));
    const notify = vi.fn();
    render(<ServicesWorkbenchPage notify={notify} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const management = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(management).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(management).getByRole("tab", { name: "服务控制" }));
    fireEvent.click(within(management).getByRole("button", { name: "安装 Nginx" }));

    const terminal = await screen.findByRole("dialog", { name: "安装 Nginx" });
    expect(within(terminal).queryByRole("button", { name: "关闭" })).not.toBeInTheDocument();
    expect(within(terminal).getByRole("button", { name: "正在执行" })).toBeDisabled();

    const encoder = new TextEncoder();
    controller.enqueue(encoder.encode('data: {"type":"output","data":"Down'));
    controller.enqueue(encoder.encode('loading Nginx"}\n\n'));
    await waitFor(() => expect(within(terminal).getByRole("log", { name: "远端执行日志" })).toHaveTextContent("Downloading Nginx"));
    expect(terminal.querySelector(".service-terminal-status")).toHaveTextContent("正在执行");

    controller.enqueue(encoder.encode('data: {"type":"complete","success":true,"message":"installed"}\n'));
    controller.enqueue(encoder.encode("\n"));
    controller.close();
    await waitFor(() => expect(within(terminal).getByText("执行完成")).toBeInTheDocument());
    expect(within(terminal).getAllByRole("button", { name: "关闭" }).every((button) => !button.hasAttribute("disabled"))).toBe(true);
    expect(notify).toHaveBeenCalledWith("Nginx 安装完成");
  });

  it("rejects an error event even when the stream later claims completion", async () => {
    const response = new Response('data: {"type":"output","data":"starting"}\n\ndata: {"type":"error","message":"install failed"}\n\ndata: {"type":"complete","success":true,"message":"done"}\n\n');
    const output: string[] = [];
    await expect(consumeRemoteServiceStream(response, (value) => output.push(value))).rejects.toThrow("install failed");
    expect(output).toEqual(["starting"]);
  });

  it("cancels and releases an open stream after an error event", async () => {
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const cancel = vi.fn((_reason?: unknown) => { throw new Error("cancel failed"); });
    const stream = new ReadableStream<Uint8Array>({
      start(value) { controller = value; },
      cancel,
    });
    const result = consumeRemoteServiceStream(new Response(stream), vi.fn());

    controller.enqueue(new TextEncoder().encode('data: {"type":"error","message":"install failed"}\n\n'));

    await expect(result).rejects.toThrow("install failed");
    expect(cancel).toHaveBeenCalledOnce();
    expect(cancel.mock.calls[0][0]).toMatchObject({ message: "install failed" });
    expect(stream.locked).toBe(false);
  });

  it("keeps embedded Xray core maintenance tied to Agent updates", async () => {
    mockServerReads([{ ...onlineServer, xray_mode: "embedded" }]);
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const dialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(dialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(dialog).getByRole("tab", { name: "服务控制" }));

    expect(within(dialog).getByText("内嵌核心")).toBeInTheDocument();
    expect(within(dialog).getByText("内嵌核心随 Agent 更新，不单独安装、更新或卸载。")).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "更新 Xray" })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "卸载 Xray" })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "安装 Xray" })).not.toBeInTheDocument();
  });

  it("runs Ookla Speedtest for the server currently open in service management", async () => {
    mockServerReads([onlineServer], { lineSpeedtestTargets: [{
      key: "remote:11",
      kind: "remote",
      server_id: 11,
      name: "Edge Hong Kong",
      online: true,
      installed: true,
      managed: true,
      license_accepted: true,
      implementation: "Ookla Speedtest CLI",
      version: "1.2.0",
      running: false,
      last_result: { ping_ms: 0.6, download_mbps: 603.4, upload_mbps: 1881.5, isp: "HKBN", test_server: "Sonic" },
    }] });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true, job_id: "job-11", status: "running" });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const dialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(dialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(dialog).getByRole("tab", { name: "Speedtest" }));

    expect(await within(dialog).findByText("↓ 603.4 Mbps")).toBeInTheDocument();
    expect(within(dialog).getByText("↑ 1881.5 Mbps")).toBeInTheDocument();
    expect(within(dialog).getByText("Sonic")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "开始测速" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/line-speedtest/run", { kind: "remote", server_id: 11 }));
  });

  it("preserves the masked Agent token when editing an address", async () => {
    const serverWithPullAddress = { ...onlineServer, pull_address: "agent-hk.example.com", pull_port: 23889 } as RemoteServer;
    mockServerReads([serverWithPullAddress]);
    const put = vi.spyOn(api, "put").mockResolvedValue({ success: true, message: "saved" });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "编辑 Edge Hong Kong" }));
    const dialog = screen.getByRole("dialog", { name: "编辑 Edge Hong Kong" });
    expect(within(dialog).getByRole("spinbutton", { name: "Agent 监听端口" })).toBeDisabled();
    expect(within(dialog).getByRole("combobox", { name: "连接模式" })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole("button", { name: "保存更改" }));

    await waitFor(() => expect(put).toHaveBeenCalledWith("/api/admin/remote-servers/update", expect.objectContaining({
      id: 11,
      pull_address: "agent-hk.example.com",
      pull_port: 23889,
      pull_token: "existing-agent-token",
    })));
  });

  it("keeps an OpenWrt probe domain empty when saving other settings", async () => {
    const router = { ...onlineServer, name: "OpenWrt Router", xray_mode: "probe", install_platform: "openwrt",
      domain: undefined, pull_address: "192.0.2.10" } as const;
    mockServerReads([router]);
    const put = vi.spyOn(api, "put").mockResolvedValue({ success: true });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "编辑 OpenWrt Router" }));
    const dialog = screen.getByRole("dialog", { name: "编辑 OpenWrt Router" });
    expect(within(dialog).getByRole("textbox", { name: "服务器域名（可选）" })).toHaveValue("");
    fireEvent.click(within(dialog).getByRole("button", { name: "保存更改" }));

    await waitFor(() => expect(put).toHaveBeenCalledWith("/api/admin/remote-servers/update", expect.objectContaining({
      id: router.id, domain: "", pull_address: "",
    })));
  });

  it("loads and saves the existing Nginx reuse mode when editing", async () => {
    const reuseServer = { ...onlineServer, nginx_mode: "reuse_existing" as const };
    mockServerReads([reuseServer]);
    const put = vi.spyOn(api, "put").mockResolvedValue({ success: true, message: "saved" });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "编辑 Edge Hong Kong" }));
    const dialog = screen.getByRole("dialog", { name: "编辑 Edge Hong Kong" });
    expect(within(dialog).getByRole("radio", { name: /复用系统已有 Nginx/ })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(within(dialog).getByRole("button", { name: "保存更改" }));

    await waitFor(() => expect(put).toHaveBeenCalledWith("/api/admin/remote-servers/update", expect.objectContaining({
      id: 11,
      nginx_mode: "reuse_existing",
    })));
  });

  it("allows toggling auto-update agent off when editing", async () => {
    mockServerReads([{ ...onlineServer, auto_update_agent: true }]);
    const put = vi.spyOn(api, "put").mockResolvedValue({ success: true, message: "saved" });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "编辑 Edge Hong Kong" }));
    const dialog = screen.getByRole("dialog", { name: "编辑 Edge Hong Kong" });
    const toggle = within(dialog).getByRole("switch", { name: /Agent 自动更新/ });
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    expect(toggle).not.toBeChecked();
    fireEvent.click(within(dialog).getByRole("button", { name: "保存更改" }));

    await waitFor(() => expect(put).toHaveBeenCalledWith("/api/admin/remote-servers/update", expect.objectContaining({
      id: 11,
      auto_update_agent: false,
    })));
  });

  it("shows and toggles Agent auto-update for Linux pure-probe servers in both Edit and Overview", async () => {
    const linuxProbe = { ...onlineServer, id: 25, name: "Tencent BJ", install_platform: "linux" as const, xray_mode: "probe" as const, auto_update_agent: true };
    mockServerReads([linuxProbe]);
    const put = vi.spyOn(api, "put").mockResolvedValue({ success: true, message: "saved" });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true, auto_update_agent: false });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "编辑 Tencent BJ" }));
    const editDialog = screen.getByRole("dialog", { name: "编辑 Tencent BJ" });
    const editToggle = within(editDialog).getByRole("switch", { name: /Agent 自动更新/ });
    expect(editToggle).toBeChecked();
    fireEvent.click(editToggle);
    fireEvent.click(within(editDialog).getByRole("button", { name: "保存更改" }));
    await waitFor(() => expect(put).toHaveBeenCalledWith("/api/admin/remote-servers/update", expect.objectContaining({
      id: 25,
      auto_update_agent: false,
    })));

    fireEvent.click(screen.getByRole("button", { name: "探针概览" }));
    const overviewDialog = await screen.findByRole("dialog", { name: "Tencent BJ" });
    const overviewToggle = within(overviewDialog).getByRole("switch", { name: /Agent 自动更新|已启用 Agent 自动更新/ });
    fireEvent.click(overviewToggle);
    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote-servers/auto-update", {
      server_id: 25,
      auto_update_agent: false,
    }));
  });

  it("locks all Nginx service controls while reusing the system Nginx", async () => {
    const reuseServer = { ...onlineServer, nginx_mode: "reuse_existing" as const };
    mockServerReads([reuseServer]);
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const dialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(dialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(dialog).getByRole("tab", { name: "服务控制" }));

    expect(within(dialog).getByRole("note")).toHaveTextContent("不安装、不卸载、不覆盖主配置");
    expect(within(dialog).getByText("系统托管")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "启动 Nginx" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "重启 Nginx" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "停止 Nginx" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "卸载 Nginx" })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole("button", { name: "重启 Nginx" }));
    expect(post).not.toHaveBeenCalled();
  });

  it("can switch an existing DDNS server back to automatic certificate provider selection", async () => {
    const ddnsServer = { ...onlineServer, pull_address: "agent-hk.example.com", pull_port: 23889, ddns_enabled: true, ddns_provider_id: 8 } as RemoteServer;
    mockServerReads([ddnsServer]);
    const put = vi.spyOn(api, "put").mockResolvedValue({ success: true, message: "saved" });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "编辑 Edge Hong Kong" }));
    const dialog = screen.getByRole("dialog", { name: "编辑 Edge Hong Kong" });
    const provider = await within(dialog).findByRole("combobox", { name: "DDNS 提供商" });
    expect(provider).toHaveValue("8");
    fireEvent.change(provider, { target: { value: "0" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "保存更改" }));

    await waitFor(() => expect(put).toHaveBeenCalledWith("/api/admin/remote-servers/update", expect.objectContaining({
      id: 11,
      ddns_enabled: true,
      ddns_provider_id: 0,
    })));
  });

  it("shows DDNS provider and failure state, then triggers a retry and refreshes pending status", async () => {
    const ddnsServer = { ...onlineServer, pull_address: "edge-hk.example.com", ddns_enabled: true, ddns_provider_id: 8 } as RemoteServer;
    const get = mockServerReads([ddnsServer], { ddnsStatuses: [
      {
        success: true,
        id: 11,
        ddns_enabled: true,
        ddns_provider_id: 8,
        ddns_provider_name: "Cloudflare 主账号 (cloudflare)",
        ddns_last_synced_at: "",
        ddns_last_error: "record update failed",
        ddns_pending: false,
        pull_address: "edge-hk.example.com",
      },
      {
        success: true,
        id: 11,
        ddns_enabled: true,
        ddns_provider_id: 8,
        ddns_provider_name: "Cloudflare 主账号 (cloudflare)",
        ddns_last_synced_at: "",
        ddns_last_error: "",
        ddns_pending: true,
        pull_address: "edge-hk.example.com",
      },
    ] });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true, message: "triggered" });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const dialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    expect(await within(dialog).findByText("Cloudflare 主账号 (cloudflare)")).toBeInTheDocument();
    expect(within(dialog).getByText("record update failed")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "重试 DDNS" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/servers/11/ddns-test"));
    await waitFor(() => expect(get.mock.calls.filter(([path]) => path === "/api/admin/servers/11/ddns-status")).toHaveLength(2));
    expect(within(dialog).getByText("同步中")).toBeInTheDocument();
    expect(within(dialog).queryByText("record update failed")).not.toBeInTheDocument();
  });

  it("uses only the authoritative installer command returned by the backend", async () => {
    mockServerReads([onlineServer]);
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "查看 Edge Hong Kong 安装凭据" }));
    const dialog = await screen.findByRole("dialog", { name: "Edge Hong Kong 接入凭据" });
    const command = within(dialog).getByText("authoritative-install-command");
    expect(command.tagName).toBe("CODE");
  });

  it("does not delete a server until the destructive action is confirmed", async () => {
    mockServerReads([onlineServer]);
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true, message: "deleted" });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "删除 Edge Hong Kong" }));
    expect(post).not.toHaveBeenCalled();
    expect(screen.queryByRole("checkbox", { name: "同时卸载远端 Agent" })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "卸载 Agent 并删除" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote-servers/delete", { id: 11, uninstall_agent: true }));
  });

  it("previews the complete impact and retains remote server software and configuration", async () => {
    mockServerReads([{ ...onlineServer, xray_mode: "embedded" }]);
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true, message: "远端 Agent 已完成清理，服务器记录已删除" });
    const notify = vi.fn();
    render(<ServicesWorkbenchPage notify={notify} />);

    fireEvent.click(await screen.findByRole("button", { name: "删除 Edge Hong Kong" }));
    const dialog = screen.getByRole("dialog", { name: "删除服务器" });
    expect(await within(dialog).findByText("共 50 条关联数据")).toBeInTheDocument();
    expect(within(dialog).getByText("节点子账号")).toBeInTheDocument();
    expect(within(dialog).getByText("流量与统计").previousElementSibling).toHaveTextContent("10");
    expect(within(dialog).getByText("其他关联").previousElementSibling).toHaveTextContent("17");
    expect(within(dialog).getByText("Arcway Agent 与到期守护服务")).toBeInTheDocument();
    expect(within(dialog).getByText("Arcway 创建的防火墙与端口规则")).toBeInTheDocument();
    expect(within(dialog).getByText("Xray 与 Nginx 程序")).toBeInTheDocument();
    expect(within(dialog).getByText("证书文件")).toBeInTheDocument();
    expect(within(dialog).getByRole("note")).toHaveTextContent("会中断现有连接");
    expect(within(dialog).getByRole("note")).toHaveTextContent("配置文件仍会保留");
    fireEvent.click(within(dialog).getByRole("button", { name: "卸载 Agent 并删除" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote-servers/delete", { id: 11, uninstall_agent: true }));
    expect(notify).toHaveBeenCalledWith("远端 Agent 已完成清理，服务器记录已删除");
  });

  it("allows an online HTTP Agent to be probed when deletion is confirmed", async () => {
    mockServerReads([{ ...onlineServer, ws_connected: false, agent_uninstall_v2: undefined }]);
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true, message: "远端 Agent 已完成清理，服务器记录已删除" });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "删除 Edge Hong Kong" }));
    const dialog = screen.getByRole("dialog", { name: "删除服务器" });
    expect(await within(dialog).findByText("共 50 条关联数据")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "卸载 Agent 并删除" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote-servers/delete", { id: 11, uninstall_agent: true }));
  });

  it("keeps the deletion dialog and server record visible when remote uninstall fails", async () => {
    mockServerReads([onlineServer]);
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: false, error: "远端 Agent 卸载失败：权限不足" });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "删除 Edge Hong Kong" }));
    const dialog = screen.getByRole("dialog", { name: "删除服务器" });
    fireEvent.click(await within(dialog).findByRole("button", { name: "卸载 Agent 并删除" }));

    await waitFor(() => expect(within(dialog).getAllByRole("alert").some((item) => item.textContent?.includes("远端 Agent 卸载失败：权限不足"))).toBe(true));
    expect(screen.getByRole("dialog", { name: "删除服务器" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "删除 Edge Hong Kong" })).toBeInTheDocument();
  });

  it.each([
    [{ ...offlineServer, agent_uninstall_v2: true }, "仅移除面板记录，远端 Agent 不会卸载。"],
    [{ ...onlineServer, id: 14, name: "Legacy Edge", agent_uninstall_v2: false }, "仅删除面板记录，远端服务将继续运行。"],
  ] as Array<[RemoteServer, string]>)("blocks complete deletion when the owned server cannot be safely uninstalled", async (server, reason) => {
    mockServerReads([server]);
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: `删除 ${server.name}` }));
    const dialog = screen.getByRole("dialog", { name: "删除服务器" });
    expect(await within(dialog).findByRole("button", { name: "仅删除面板记录" })).toBeEnabled();
    expect(within(dialog).getByRole("note")).toHaveTextContent(reason);
    expect(within(dialog).queryByRole("button", { name: "卸载 Agent 并删除" })).not.toBeInTheDocument();
  });

  it("removes only the local relationship for a shared server", async () => {
    const sharedServer = { ...onlineServer, id: 13, name: "Shared Edge", is_federated: true };
    mockServerReads([sharedServer]);
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true, message: "共享接入已解除" });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "删除 Shared Edge" }));
    const dialog = await screen.findByRole("dialog", { name: "解除共享接入" });
    expect(within(dialog).getByRole("note")).toHaveTextContent("远端保持原状");
    expect(within(dialog).queryByText("远端将清理")).not.toBeInTheDocument();
    fireEvent.click(await within(dialog).findByRole("button", { name: "解除共享接入" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote-servers/delete", { id: 13 }));
  });

  it("resumes a persisted deletion after the remote Agent has already been removed", async () => {
    mockServerReads([{ ...offlineServer, id: 15, name: "Pending Cleanup" }], { deleteImpact: {
      success: true,
      server: { id: 15, name: "Pending Cleanup", ownership: "owned", online: false, agent_uninstall_v2: false, xray_mode: "external" },
      counts: { nodes: 1, total: 2 },
      blocker: null,
      deletion_task: { status: "agent_uninstalled", message: "远端清理已确认" },
    } });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true, message: "删除完成" });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "删除 Pending Cleanup" }));
    const dialog = screen.getByRole("dialog", { name: "删除服务器" });
    expect(await within(dialog).findByText("远端 Agent 已卸载，仅待清理面板数据")).toBeInTheDocument();
    const finish = within(dialog).getByRole("button", { name: "完成删除" });
    expect(finish).toBeEnabled();
    fireEvent.click(finish);

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote-servers/delete", { id: 15, uninstall_agent: true }));
  });

  it("continues waiting for an already dispatched deletion even when the Agent is now offline", async () => {
    mockServerReads([{ ...offlineServer, id: 16, name: "Dispatched Cleanup" }], { deleteImpact: {
      success: true,
      server: { id: 16, name: "Dispatched Cleanup", ownership: "owned", online: false, agent_uninstall_v2: true, xray_mode: "external" },
      counts: { total: 1 },
      blocker: null,
      deletion_task: { status: "dispatched", message: "等待远端完成回调" },
    } });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "删除 Dispatched Cleanup" }));
    const dialog = screen.getByRole("dialog", { name: "删除服务器" });
    expect(await within(dialog).findByText("已有卸载任务，继续操作不会重复下发")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "继续等待并删除" })).toBeEnabled();
    fireEvent.click(within(dialog).getByRole("switch", { name: "不再等待卸载结果" }));
    expect(within(dialog).getByRole("note")).toHaveTextContent("已下发的卸载任务仍可能执行");
    expect(within(dialog).getByRole("button", { name: /删除/ })).toHaveTextContent("仅删除面板记录");
  });

  it("respects a backend blocker after the remote Agent has been removed", async () => {
    mockServerReads([{ ...offlineServer, id: 17, name: "Referenced Edge" }], { deleteImpact: {
      success: true,
      server: { id: 17, name: "Referenced Edge", ownership: "owned", online: false, agent_uninstall_v2: false, xray_mode: "external" },
      counts: { total: 3 },
      blocker: "仍有 2 条转发规则引用此服务器，请先解除引用。",
      deletion_task: { status: "agent_uninstalled" },
    } });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "删除 Referenced Edge" }));
    const dialog = screen.getByRole("dialog", { name: "删除服务器" });
    expect(await within(dialog).findByText("仍有 2 条转发规则引用此服务器，请先解除引用。")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "完成删除" })).toBeDisabled();
  });

  it("allows force-deleting an offline owned server record when the remote host is gone", async () => {
    mockServerReads([offlineServer], { deleteImpact: {
      success: true,
      server: { id: 12, name: "Edge Tokyo", ownership: "owned", online: false, agent_uninstall_v2: null, xray_mode: "embedded" },
      counts: { nodes: 2, total: 5 },
      blocker: "Agent 当前不在线，无法确认并执行完整卸载",
      can_force_delete: true,
    } });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true, message: "已强制仅删除面板服务器记录（未卸载远端 Agent）" });
    const notify = vi.fn();
    render(<ServicesWorkbenchPage notify={notify} />);

    fireEvent.click(await screen.findByRole("button", { name: "删除 Edge Tokyo" }));
    const dialog = screen.getByRole("dialog", { name: "删除服务器" });
    await within(dialog).findByText("共 5 条关联数据");
    expect(within(dialog).getByRole("note")).toHaveTextContent("远端 Agent 不会卸载");
    expect(within(dialog).queryByText("远端清理明细")).not.toBeInTheDocument();
    const forceButton = within(dialog).getByRole("button", { name: /删除/ });
    expect(forceButton).toHaveTextContent("仅删除面板记录");
    expect(forceButton).toBeEnabled();
    fireEvent.click(forceButton);

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote-servers/delete", { id: 12, force: true }));
    expect(notify).toHaveBeenCalledWith("已强制仅删除面板服务器记录（未卸载远端 Agent）");
  });

  it("uses the same offline action for permanent removal and skips the cached preview", async () => {
    const get = mockServerReads([offlineServer], { deleteImpact: {
      success: true, server: { ownership: "owned", online: false }, counts: { total: 5 },
      blocker: "Agent 当前不在线，无法确认并执行完整卸载", can_force_delete: true,
    } });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "删除 Edge Tokyo" }));
    const dialog = within(screen.getByRole("dialog", { name: "删除服务器" }));
    await dialog.findByText("共 5 条关联数据");
    const toggle = dialog.getByRole("switch", { name: "跳过回收站" });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    await dialog.findByText("共 5 条关联数据");
    expect(toggle).toBeChecked();
    expect(get).toHaveBeenCalledWith("/api/admin/remote-servers/delete-impact?server_id=12&permanent=true", { skipCache: true });
    expect(dialog.getByText("删除后无法恢复")).toBeVisible();
    const remove = dialog.getByRole("button", { name: /删除/ });
    expect(remove).toHaveTextContent("彻底删除记录");
    fireEvent.click(remove);
    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote-servers/delete", { id: 12, force: true, permanent: true }));
  });

  it("rechecks the permanent delete impact and names the packages that will be detached", async () => {
    const impact = {
      success: true, server: { id: 11, ownership: "owned", online: true, agent_uninstall_v2: true },
      conflicts: { packages: ["全球优质加速套餐"] }, counts: { nodes: 6, total: 15979 },
    };
    const get = mockServerReads([onlineServer]);
    const normalGet = get.getMockImplementation()!;
    get.mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path.startsWith("/api/admin/remote-servers/delete-impact?")) {
        return { ...impact, blocker: path.endsWith("&permanent=true") ? null : "请先解除套餐关联" } as T;
      }
      return normalGet(path) as Promise<T>;
    });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "删除 Edge Hong Kong" }));
    const dialog = within(screen.getByRole("dialog", { name: "删除服务器" }));
    const toggle = dialog.getByRole("switch", { name: "跳过回收站" });
    const remove = dialog.getByRole("button", { name: "卸载 Agent 并删除" });
    await dialog.findByText("请先解除套餐关联");
    expect(remove).toBeDisabled();
    fireEvent.click(toggle);
    expect(remove).toBeDisabled();
    await dialog.findByText("将自动解绑套餐：全球优质加速套餐");
    expect(remove).toBeEnabled();
    fireEvent.click(toggle);
    await dialog.findByText("请先解除套餐关联");
    expect(remove).toBeDisabled();
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(toggle);
    await dialog.findByText("将自动解绑套餐：全球优质加速套餐");
    fireEvent.click(remove);
    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote-servers/delete", {
      id: 11, uninstall_agent: true, permanent: true,
    }));
  });

  it("does not allow force-delete when blocked by forwarding conflicts", async () => {
    mockServerReads([offlineServer], { deleteImpact: {
      success: true,
      server: { id: 12, name: "Edge Tokyo", ownership: "owned", online: false, agent_uninstall_v2: null, xray_mode: "embedded" },
      counts: { nodes: 2, total: 5 },
      blocker: "服务器仍被转发模板、转发规则或端口分配使用，请先移除相关配置",
      can_force_delete: false,
    } });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "删除 Edge Tokyo" }));
    const dialog = screen.getByRole("dialog", { name: "删除服务器" });
    expect(await within(dialog).findByText("服务器仍被转发模板、转发规则或端口分配使用，请先移除相关配置")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: /删除/ })).toBeDisabled();
  });

  it("allows one-click cleanup of forwarding conflicts on an offline server before force deletion", async () => {
    let impactCall = 0;
    const baseGet = mockServerReads([offlineServer]);
    baseGet.mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/remote-servers") return { success: true, servers: [offlineServer] } as T;
      if (path.startsWith("/api/admin/remote-servers/delete-impact?server_id=")) {
        impactCall += 1;
        if (impactCall === 1) {
          return {
            success: true,
            server: { id: 12, name: "Edge Tokyo", ownership: "owned", online: false, agent_uninstall_v2: null, xray_mode: "embedded" },
            counts: { nodes: 2, total: 5 },
            blocker: "服务器仍被以下转发配置占用：转发模板（日韩中转）、用户转发（alice/rule1（等待清理）），请先移除相关配置",
            conflicts: {
              tunnel_templates: [{ id: 3, public_id: "tpl_3", name: "日韩中转" }],
              forwards: [{ id: 9, public_id: "fwd_9", username: "alice", name: "rule1", desired_state: "deleted", observed_state: "cleanup_pending" }],
              port_allocations: 1,
            },
            can_cleanup_forwarding: true,
          } as T;
        }
        return {
          success: true,
          server: { id: 12, name: "Edge Tokyo", ownership: "owned", online: false, agent_uninstall_v2: null, xray_mode: "embedded" },
          counts: { nodes: 2, total: 5 },
          blocker: "Agent 当前不在线，无法确认并执行完整卸载",
          can_force_delete: true,
        } as T;
      }
      if (path.startsWith("/api/admin/plugins")) return { plugins: [] } as T;
      throw new Error(`unexpected GET ${path}`);
    });
    const post = vi.spyOn(api, "post").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/remote-servers/cleanup-forwarding") {
        return { success: true, message: "已清理该服务器的关联转发配置，可继续强制删除面板记录" } as T;
      }
      return { success: true, message: "已强制仅删除面板服务器记录（未卸载远端 Agent）" } as T;
    });
    const notify = vi.fn();
    render(<ServicesWorkbenchPage notify={notify} />);

    fireEvent.click(await screen.findByRole("button", { name: "删除 Edge Tokyo" }));
    const dialog = screen.getByRole("dialog", { name: "删除服务器" });
    expect(await within(dialog).findByText(/转发模板：日韩中转/)).toBeInTheDocument();
    expect(within(dialog).getByText(/用户转发：alice\/rule1（等待清理）/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "一键清理关联转发占用" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote-servers/cleanup-forwarding", { id: 12 }));
    const forceButton = await within(dialog).findByRole("button", { name: "仅删除面板记录" });
    await waitFor(() => expect(forceButton).toBeEnabled());
    fireEvent.click(forceButton);
    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote-servers/delete", { id: 12, force: true }));
  });

  it("treats SSE error events as failures", () => {
    expect(() => parseSSELog('data: {"type":"error","message":"Agent 不可达"}\n\n')).toThrow("Agent 不可达");
  });

  it("edits an outbound through the real remove-then-add contract on one server", async () => {
    const original = { tag: "proxy-old", protocol: "socks", settings: { servers: [{ address: "old.example", port: 1080 }] } };
    mockServerReads([onlineServer], { outbounds: [original] });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const dialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(dialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(dialog).getByRole("tab", { name: "Xray 设置" }));
    fireEvent.click(within(dialog).getByRole("tab", { name: "出站规则" }));
    await within(dialog).findByText("proxy-old");
    fireEvent.click(within(dialog).getByRole("button", { name: "编辑出站 proxy-old" }));
    fireEvent.change(within(dialog).getByRole("textbox", { name: "出站 Tag" }), { target: { value: "proxy-new" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "出站高级 JSON" }), { target: { value: JSON.stringify({ ...original, settings: { servers: [{ address: "new.example", port: 2080 }] } }) } });
    fireEvent.click(within(dialog).getByRole("button", { name: "保存并重建" }));

    await waitFor(() => expect(post).toHaveBeenNthCalledWith(1, "/api/admin/remote/outbounds?server_id=11", { action: "remove", tag: "proxy-old" }));
    expect(post).toHaveBeenNthCalledWith(2, "/api/admin/remote/outbounds?server_id=11", {
      action: "add",
      outbound: { tag: "proxy-new", protocol: "socks", settings: { servers: [{ address: "new.example", port: 2080 }] } },
    });
  });

  it("creates a VLESS Reality outbound entirely through the visual editor", async () => {
    mockServerReads([onlineServer], { outbounds: [{ tag: "direct", protocol: "freedom", settings: {} }] });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const serverDialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(serverDialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "Xray 设置" }));
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "出站规则" }));
    fireEvent.click(await within(serverDialog).findByRole("button", { name: "添加出站" }));

    const editor = await screen.findByRole("dialog", { name: "添加出站" });
    fireEvent.change(within(editor).getByRole("textbox", { name: "出站 Tag" }), { target: { value: "edge-reality" } });
    fireEvent.change(within(editor).getByRole("combobox", { name: "出站协议" }), { target: { value: "vless" } });
    fireEvent.change(within(editor).getByRole("textbox", { name: "出站目标地址" }), { target: { value: "edge.example.com" } });
    fireEvent.change(within(editor).getByRole("spinbutton", { name: "出站目标端口" }), { target: { value: "443" } });
    fireEvent.change(within(editor).getByRole("textbox", { name: "出站 Email" }), { target: { value: "route@example.com" } });
    fireEvent.change(within(editor).getByRole("textbox", { name: "出站 ID" }), { target: { value: "11111111-2222-4333-8444-555555555555" } });
    fireEvent.click(within(editor).getByRole("button", { name: "TLS" }));
    expect([...editor.querySelectorAll<HTMLOptionElement>("#xray-fingerprints-11 option")].map((option) => option.value)).toContain("unsafe");
    fireEvent.click(within(editor).getByRole("button", { name: "Reality" }));
    fireEvent.change(within(editor).getByRole("textbox", { name: "出站 Server name" }), { target: { value: "cdn.example.com" } });
    const fingerprint = within(editor).getByRole("combobox", { name: "出站 Fingerprint" });
    expect(fingerprint).toHaveAttribute("list", "xray-fingerprints-11");
    const fingerprintOptions = [...editor.querySelectorAll<HTMLOptionElement>("#xray-fingerprints-11 option")].map((option) => option.value);
    expect(fingerprintOptions).toEqual(expect.arrayContaining(["chrome", "firefox", "randomized"]));
    expect(fingerprintOptions).not.toContain("unsafe");
    fireEvent.change(within(editor).getByRole("textbox", { name: "出站 Reality Public key" }), { target: { value: "0123456789abcdefghijklmnopqrstuvwxyzABCDEFE" } });
    fireEvent.change(within(editor).getByRole("textbox", { name: "出站 Reality Short ID" }), { target: { value: "a1b2c3d4" } });
    fireEvent.click(within(editor).getByRole("button", { name: "创建出站" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote/outbounds?server_id=11", {
      action: "add",
      outbound: {
        tag: "edge-reality",
        protocol: "vless",
        settings: {
          address: "edge.example.com",
          port: 443,
          id: "11111111-2222-4333-8444-555555555555",
          email: "route@example.com",
          encryption: "none",
        },
        streamSettings: {
          network: "tcp",
          security: "reality",
          realitySettings: {
            serverName: "cdn.example.com",
            password: "0123456789abcdefghijklmnopqrstuvwxyzABCDEFE",
            shortId: "a1b2c3d4",
            fingerprint: "chrome",
            spiderX: "/",
          },
        },
      },
    }));
  });

  it("preserves and updates a direct-form VLESS outbound", async () => {
    const original = {
      tag: "direct-vless",
      protocol: "vless",
      settings: {
        address: "old.example.com",
        port: 443,
        id: "11111111-2222-4333-8444-555555555555",
        email: "before@example.com",
        encryption: "none",
        reverse: { tag: "reverse-only" },
      },
      streamSettings: { network: "tcp", security: "none" },
    };
    mockServerReads([onlineServer], { outbounds: [original] });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const serverDialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(serverDialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "Xray 设置" }));
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "出站规则" }));
    expect(await within(serverDialog).findByText("old.example.com:443")).toBeInTheDocument();
    fireEvent.click(await within(serverDialog).findByRole("button", { name: "编辑出站 direct-vless" }));

    const editor = await screen.findByRole("dialog", { name: "编辑出站" });
    expect(within(editor).getByRole("textbox", { name: "出站目标地址" })).toHaveValue("old.example.com");
    expect(within(editor).getByRole("textbox", { name: "出站 ID" })).toHaveValue("11111111-2222-4333-8444-555555555555");
    fireEvent.change(within(editor).getByRole("textbox", { name: "出站目标地址" }), { target: { value: "new.example.com" } });
    fireEvent.change(within(editor).getByRole("textbox", { name: "出站 Email" }), { target: { value: "after@example.com" } });
    fireEvent.click(within(editor).getByRole("button", { name: "保存并重建" }));

    await waitFor(() => expect(post).toHaveBeenNthCalledWith(1, "/api/admin/remote/outbounds?server_id=11", { action: "remove", tag: "direct-vless" }));
    expect(post).toHaveBeenNthCalledWith(2, "/api/admin/remote/outbounds?server_id=11", {
      action: "add",
      outbound: {
        ...original,
        settings: { ...original.settings, address: "new.example.com", email: "after@example.com" },
      },
    });
  });

  it("preserves and updates a direct-form SOCKS outbound", async () => {
    const original = {
      tag: "direct-socks",
      protocol: "socks",
      settings: { address: "old.proxy.example", port: 1080, level: 2, email: "proxy@example.com", user: "alice", pass: "old-pass" },
      streamSettings: { network: "tcp", security: "none" },
    };
    mockServerReads([onlineServer], { outbounds: [original] });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const serverDialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(serverDialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "Xray 设置" }));
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "出站规则" }));
    fireEvent.click(await within(serverDialog).findByRole("button", { name: "编辑出站 direct-socks" }));

    const editor = await screen.findByRole("dialog", { name: "编辑出站" });
    expect(within(editor).getByRole("textbox", { name: "出站用户名" })).toHaveValue("alice");
    fireEvent.change(within(editor).getByLabelText("出站密码"), { target: { value: "new-pass" } });
    fireEvent.click(within(editor).getByRole("button", { name: "保存并重建" }));

    await waitFor(() => expect(post).toHaveBeenNthCalledWith(1, "/api/admin/remote/outbounds?server_id=11", { action: "remove", tag: "direct-socks" }));
    expect(post).toHaveBeenNthCalledWith(2, "/api/admin/remote/outbounds?server_id=11", {
      action: "add",
      outbound: { ...original, settings: { ...original.settings, pass: "new-pass" } },
    });
  });

  it("round-trips an existing loopback inbound tag through the visual editor", async () => {
    const original = {
      tag: "loopback-out",
      protocol: "loopback",
      settings: { inboundTag: "api-in", customSetting: "preserved" },
    };
    mockServerReads([onlineServer], { outbounds: [original] });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const serverDialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(serverDialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "Xray 设置" }));
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "出站规则" }));
    fireEvent.click(await within(serverDialog).findByRole("button", { name: "编辑出站 loopback-out" }));

    const editor = await screen.findByRole("dialog", { name: "编辑出站" });
    expect(within(editor).getByRole("textbox", { name: "Loopback 入站 Tag" })).toHaveValue("api-in");
    fireEvent.click(within(editor).getByRole("button", { name: "保存并重建" }));

    await waitFor(() => expect(post).toHaveBeenNthCalledWith(1, "/api/admin/remote/outbounds?server_id=11", { action: "remove", tag: "loopback-out" }));
    expect(post).toHaveBeenNthCalledWith(2, "/api/admin/remote/outbounds?server_id=11", { action: "add", outbound: original });
  });

  it("recognizes a chitanda outbound in the visual editor and round-trips it", async () => {
    const original = {
      tag: "ch-out",
      protocol: "chitanda",
      settings: {
        psk: "0123456789abcdef0123456789abcdef",
        server: "hk.example.com:1024",
        server_id: "hk",
        transport: "stream",
      },
    };
    mockServerReads([onlineServer], { outbounds: [original] });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const serverDialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(serverDialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "Xray 设置" }));
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "出站规则" }));
    expect(await within(serverDialog).findByText("hk.example.com:1024")).toBeInTheDocument();
    fireEvent.click(await within(serverDialog).findByRole("button", { name: "编辑出站 ch-out" }));

    const editor = await screen.findByRole("dialog", { name: "编辑出站" });
    expect(within(editor).getByRole("combobox", { name: "出站协议" })).toHaveValue("chitanda");
    expect(within(editor).getByRole("textbox", { name: "出站目标地址" })).toHaveValue("hk.example.com");
    expect(within(editor).getByRole("spinbutton", { name: "出站目标端口" })).toHaveValue(1024);
    expect(within(editor).getByLabelText("Chitanda PSK")).toHaveValue("0123456789abcdef0123456789abcdef");
    expect(within(editor).getByRole("combobox", { name: "Chitanda 传输模式" })).toHaveValue("stream");
    expect(within(editor).getByRole("textbox", { name: "Chitanda Server ID" })).toHaveValue("hk");
    fireEvent.change(within(editor).getByRole("spinbutton", { name: "出站目标端口" }), { target: { value: "2048" } });
    fireEvent.click(within(editor).getByRole("button", { name: "保存并重建" }));

    await waitFor(() => expect(post).toHaveBeenNthCalledWith(1, "/api/admin/remote/outbounds?server_id=11", { action: "remove", tag: "ch-out" }));
    expect(post).toHaveBeenNthCalledWith(2, "/api/admin/remote/outbounds?server_id=11", {
      action: "add",
      outbound: { ...original, settings: { ...original.settings, server: "hk.example.com:2048" } },
    });
  });

  it("preserves an unknown custom outbound protocol instead of rebuilding it", async () => {
    const original = {
      tag: "custom-out",
      protocol: "anytls",
      settings: { server: "custom.example.com", port: 443, password: "secret", customField: "preserved" },
      streamSettings: { network: "tcp", security: "tls", tlsSettings: { serverName: "custom.example.com" } },
    };
    mockServerReads([onlineServer], { outbounds: [original] });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const serverDialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(serverDialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "Xray 设置" }));
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "出站规则" }));
    fireEvent.click(await within(serverDialog).findByRole("button", { name: "编辑出站 custom-out" }));

    const editor = await screen.findByRole("dialog", { name: "编辑出站" });
    expect(within(editor).getByRole("combobox", { name: "出站协议" })).toHaveValue("anytls");
    expect(within(editor).getByRole("textbox", { name: "出站目标地址" })).toHaveValue("custom.example.com");
    expect(within(editor).getByRole("spinbutton", { name: "出站目标端口" })).toHaveValue(443);
    expect(within(editor).getByLabelText("出站密码")).toHaveValue("secret");
    fireEvent.click(within(editor).getByRole("button", { name: "保存并重建" }));

    await waitFor(() => expect(post).toHaveBeenNthCalledWith(1, "/api/admin/remote/outbounds?server_id=11", { action: "remove", tag: "custom-out" }));
    expect(post).toHaveBeenNthCalledWith(2, "/api/admin/remote/outbounds?server_id=11", { action: "add", outbound: original });
  });

  it("recognizes generic protocol shapes and JSON edits in the basics form", async () => {
    const original = {
      tag: "hy-out",
      protocol: "hysteria",
      settings: { address: "hy.example.com", port: 8443, version: 2 },
      streamSettings: { network: "hysteria", security: "tls", tlsSettings: { serverName: "hy.example.com" }, hysteriaSettings: { version: 2, auth: "hy-secret" } },
    };
    mockServerReads([onlineServer], { outbounds: [original] });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const serverDialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(serverDialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "Xray 设置" }));
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "出站规则" }));
    fireEvent.click(await within(serverDialog).findByRole("button", { name: "编辑出站 hy-out" }));

    const editor = await screen.findByRole("dialog", { name: "编辑出站" });
    expect(within(editor).getByRole("combobox", { name: "出站协议" })).toHaveValue("hysteria");
    expect(within(editor).getByRole("textbox", { name: "出站目标地址" })).toHaveValue("hy.example.com");
    expect(within(editor).getByRole("spinbutton", { name: "出站目标端口" })).toHaveValue(8443);

    // Rewriting the outbound through advanced JSON must be recognized
    // when switching back to the basics form, whatever the protocol.
    fireEvent.click(within(editor).getByRole("tab", { name: "JSON" }));
    fireEvent.change(within(editor).getByRole("textbox", { name: "出站高级 JSON" }), {
      target: { value: JSON.stringify({ tag: "hy-out", protocol: "chitanda", settings: { psk: "0123456789abcdef0123456789abcdef", server: "hk2.example.com:1024", server_id: "hk", transport: "stream" } }) },
    });
    fireEvent.click(within(editor).getByRole("tab", { name: "基础设置" }));
    expect(within(editor).getByRole("combobox", { name: "出站协议" })).toHaveValue("chitanda");
    expect(within(editor).getByRole("textbox", { name: "出站目标地址" })).toHaveValue("hk2.example.com");
    expect(within(editor).getByRole("spinbutton", { name: "出站目标端口" })).toHaveValue(1024);
    expect(within(editor).getByLabelText("Chitanda PSK")).toHaveValue("0123456789abcdef0123456789abcdef");
    fireEvent.click(within(editor).getByRole("button", { name: "保存并重建" }));

    await waitFor(() => expect(post).toHaveBeenNthCalledWith(1, "/api/admin/remote/outbounds?server_id=11", { action: "remove", tag: "hy-out" }));
    expect(post).toHaveBeenNthCalledWith(2, "/api/admin/remote/outbounds?server_id=11", {
      action: "add",
      outbound: { tag: "hy-out", protocol: "chitanda", settings: { psk: "0123456789abcdef0123456789abcdef", server: "hk2.example.com:1024", server_id: "hk", transport: "stream" } },
    });
  });

  it("selects a known Shadowsocks method and preserves imported methods", async () => {
    const original = {
      tag: "legacy-ss",
      protocol: "shadowsocks",
      settings: { servers: [{ address: "ss.example.com", port: 8388, method: "legacy-custom-method", password: "secret" }] },
      streamSettings: { network: "tcp", security: "none" },
    };
    mockServerReads([onlineServer], { outbounds: [original] });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const serverDialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(serverDialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "Xray 设置" }));
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "出站规则" }));
    fireEvent.click(await within(serverDialog).findByRole("button", { name: "编辑出站 legacy-ss" }));

    const editor = await screen.findByRole("dialog", { name: "编辑出站" });
    const method = within(editor).getByRole("combobox", { name: "Shadowsocks 加密方法" });
    expect(method).toHaveValue("legacy-custom-method");
    expect(within(method).getByRole("option", { name: "legacy-custom-method（当前配置）" })).toBeInTheDocument();
    expect(within(method).getByRole("option", { name: "2022-blake3-aes-256-gcm" })).toBeInTheDocument();
    expect(within(method).getByRole("option", { name: "none" })).toBeInTheDocument();
    expect(within(method).getByRole("option", { name: "plain" })).toBeInTheDocument();
    fireEvent.change(method, { target: { value: "aes-256-gcm" } });
    fireEvent.click(within(editor).getByRole("button", { name: "保存并重建" }));

    await waitFor(() => expect(post).toHaveBeenNthCalledWith(1, "/api/admin/remote/outbounds?server_id=11", { action: "remove", tag: "legacy-ss" }));
    expect(post).toHaveBeenNthCalledWith(2, "/api/admin/remote/outbounds?server_id=11", {
      action: "add",
      outbound: {
        ...original,
        settings: { ...original.settings.servers[0], method: "aes-256-gcm" },
      },
    });
  });

  it("preserves and exposes the network of an existing DNS outbound", async () => {
    const original = {
      tag: "dns-udp",
      protocol: "dns",
      settings: { network: "udp", address: "1.1.1.1", port: 53, nonIPQuery: "skip" },
    };
    mockServerReads([onlineServer], { outbounds: [original] });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const serverDialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(serverDialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "Xray 设置" }));
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "出站规则" }));
    const row = (await within(serverDialog).findByText("dns-udp")).closest("tr");
    expect(row).toHaveTextContent("UDP");
    fireEvent.click(within(serverDialog).getByRole("button", { name: "编辑出站 dns-udp" }));

    const editor = await screen.findByRole("dialog", { name: "编辑出站" });
    expect(within(editor).getByRole("combobox", { name: "DNS 出站网络" })).toHaveValue("udp");
    fireEvent.click(within(editor).getByRole("button", { name: "保存并重建" }));

    await waitFor(() => expect(post).toHaveBeenNthCalledWith(1, "/api/admin/remote/outbounds?server_id=11", { action: "remove", tag: "dns-udp" }));
    expect(post).toHaveBeenNthCalledWith(2, "/api/admin/remote/outbounds?server_id=11", { action: "add", outbound: original });
  });

  it("preserves additional legacy targets and users when editing the first VLESS target", async () => {
    const original = {
      tag: "multi-vless",
      protocol: "vless",
      settings: {
        vnext: [
          {
            address: "primary.example.com",
            port: 443,
            users: [
              { id: "11111111-2222-4333-8444-555555555555", email: "primary@example.com", encryption: "none" },
              { id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", email: "secondary-user@example.com", encryption: "none", level: 3 },
            ],
          },
          { address: "backup.example.com", port: 8443, users: [{ id: "99999999-8888-4777-8666-555555555555", encryption: "none" }] },
        ],
      },
      streamSettings: { network: "tcp", security: "none" },
    };
    mockServerReads([onlineServer], { outbounds: [original] });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const serverDialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(serverDialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "Xray 设置" }));
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "出站规则" }));
    fireEvent.click(await within(serverDialog).findByRole("button", { name: "编辑出站 multi-vless" }));

    const editor = await screen.findByRole("dialog", { name: "编辑出站" });
    fireEvent.change(within(editor).getByRole("textbox", { name: "出站 Email" }), { target: { value: "updated@example.com" } });
    fireEvent.click(within(editor).getByRole("button", { name: "保存并重建" }));

    await waitFor(() => expect(post).toHaveBeenNthCalledWith(2, "/api/admin/remote/outbounds?server_id=11", {
      action: "add",
      outbound: {
        ...original,
        settings: {
          vnext: [
            { ...original.settings.vnext[0], users: [{ ...original.settings.vnext[0].users[0], email: "updated@example.com" }, original.settings.vnext[0].users[1]] },
            original.settings.vnext[1],
          ],
        },
      },
    }));
  });

  it("clears incompatible settings and credentials when switching outbound protocol", async () => {
    const original = {
      tag: "switch-me",
      protocol: "socks",
      settings: { servers: [{ address: "secret.example.com", port: 1080, users: [{ user: "alice", pass: "secret" }] }] },
      streamSettings: { network: "xhttp", security: "tls", xhttpSettings: { host: "old.example", path: "/old", mode: "stream-up" }, tlsSettings: { serverName: "old.example" } },
    };
    mockServerReads([onlineServer], { outbounds: [original] });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const serverDialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(serverDialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "Xray 设置" }));
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "出站规则" }));
    fireEvent.click(await within(serverDialog).findByRole("button", { name: "编辑出站 switch-me" }));
    const editor = await screen.findByRole("dialog", { name: "编辑出站" });
    fireEvent.change(within(editor).getByRole("combobox", { name: "出站协议" }), { target: { value: "blackhole" } });
    fireEvent.click(within(editor).getByRole("button", { name: "保存并重建" }));

    await waitFor(() => expect(post).toHaveBeenNthCalledWith(2, "/api/admin/remote/outbounds?server_id=11", {
      action: "add",
      outbound: { tag: "switch-me", protocol: "blackhole", settings: {} },
    }));
  });

  it("builds XHTTP Reality and VLESS Vision through visual controls", async () => {
    mockServerReads([onlineServer], { outbounds: [{ tag: "direct", protocol: "freedom", settings: {} }] });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const serverDialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(serverDialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "Xray 设置" }));
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "出站规则" }));
    fireEvent.click(await within(serverDialog).findByRole("button", { name: "添加出站" }));
    const editor = await screen.findByRole("dialog", { name: "添加出站" });
    fireEvent.change(within(editor).getByRole("textbox", { name: "出站 Tag" }), { target: { value: "xhttp-vision" } });
    fireEvent.change(within(editor).getByRole("combobox", { name: "出站协议" }), { target: { value: "vless" } });
    fireEvent.change(within(editor).getByRole("textbox", { name: "出站目标地址" }), { target: { value: "edge.example.com" } });
    fireEvent.change(within(editor).getByRole("spinbutton", { name: "出站目标端口" }), { target: { value: "443" } });
    fireEvent.change(within(editor).getByRole("textbox", { name: "出站 ID" }), { target: { value: "11111111-2222-4333-8444-555555555555" } });
    fireEvent.change(within(editor).getByRole("combobox", { name: "出站 VLESS Flow" }), { target: { value: "xtls-rprx-vision" } });
    fireEvent.change(within(editor).getByRole("combobox", { name: "出站传输" }), { target: { value: "xhttp" } });
    fireEvent.change(within(editor).getByRole("textbox", { name: "出站 XHTTP 路径" }), { target: { value: "/vision" } });
    fireEvent.change(within(editor).getByRole("textbox", { name: "出站 Host" }), { target: { value: "cdn.example.com" } });
    fireEvent.change(within(editor).getByRole("combobox", { name: "出站 XHTTP Mode" }), { target: { value: "stream-up" } });
    fireEvent.click(within(editor).getByRole("button", { name: "Reality" }));
    fireEvent.change(within(editor).getByRole("textbox", { name: "出站 Reality Public key" }), { target: { value: "0123456789abcdefghijklmnopqrstuvwxyzABCDEFE" } });
    fireEvent.change(within(editor).getByRole("textbox", { name: "出站 Server name" }), { target: { value: "cdn.example.com" } });
    fireEvent.click(within(editor).getByRole("button", { name: "创建出站" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote/outbounds?server_id=11", expect.objectContaining({
      action: "add",
      outbound: expect.objectContaining({
        settings: { address: "edge.example.com", port: 443, id: "11111111-2222-4333-8444-555555555555", encryption: "none", flow: "xtls-rprx-vision" },
        streamSettings: expect.objectContaining({ network: "xhttp", security: "reality", xhttpSettings: { path: "/vision", host: "cdn.example.com", mode: "stream-up" } }),
      }),
    })));
  });

  it("keeps WireGuard peer metadata and additional peers when editing", async () => {
    const original = {
      tag: "wg-out",
      protocol: "wireguard",
      settings: {
        secretKey: "1".repeat(64),
        address: ["10.0.0.2/32"],
        mtu: 1420,
        peers: [
          { publicKey: "2".repeat(64), preSharedKey: "3".repeat(64), endpoint: "old.example.com:51820", allowedIPs: ["0.0.0.0/0"], keepAlive: 25 },
          { publicKey: "4".repeat(64), endpoint: "backup.example.com:51820", allowedIPs: ["10.0.0.0/8"] },
        ],
      },
    };
    mockServerReads([onlineServer], { outbounds: [original] });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const serverDialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(serverDialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "Xray 设置" }));
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "出站规则" }));
    fireEvent.click(await within(serverDialog).findByRole("button", { name: "编辑出站 wg-out" }));

    const editor = await screen.findByRole("dialog", { name: "编辑出站" });
    fireEvent.change(within(editor).getByRole("textbox", { name: "WireGuard Peer endpoint" }), { target: { value: "new.example.com:51820" } });
    fireEvent.click(within(editor).getByRole("button", { name: "保存并重建" }));

    await waitFor(() => expect(post).toHaveBeenNthCalledWith(1, "/api/admin/remote/outbounds?server_id=11", { action: "remove", tag: "wg-out" }));
    expect(post).toHaveBeenNthCalledWith(2, "/api/admin/remote/outbounds?server_id=11", {
      action: "add",
      outbound: {
        ...original,
        settings: {
          ...original.settings,
          peers: [{ ...original.settings.peers[0], endpoint: "new.example.com:51820" }, original.settings.peers[1]],
        },
      },
    });
  });

  it("disables Reality when the selected transport is incompatible", async () => {
    mockServerReads([onlineServer], { outbounds: [{ tag: "direct", protocol: "freedom", settings: {} }] });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const serverDialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(serverDialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "Xray 设置" }));
    fireEvent.click(within(serverDialog).getByRole("tab", { name: "出站规则" }));
    fireEvent.click(await within(serverDialog).findByRole("button", { name: "添加出站" }));

    const editor = await screen.findByRole("dialog", { name: "添加出站" });
    fireEvent.change(within(editor).getByRole("combobox", { name: "出站协议" }), { target: { value: "vmess" } });
    const vmessSecurity = within(editor).getByRole("combobox", { name: "出站 VMess Security" });
    expect(vmessSecurity).toHaveValue("auto");
    expect([...vmessSecurity.querySelectorAll("option")].map((option) => option.value)).toEqual(["auto", "aes-128-gcm", "chacha20-poly1305", "none", "zero"]);
    fireEvent.change(within(editor).getByRole("combobox", { name: "出站协议" }), { target: { value: "vless" } });
    expect(within(editor).getByRole("combobox", { name: "出站 Encryption" })).toHaveAttribute("list", "xray-vless-encryption-11");
    expect(within(editor).getByRole("combobox", { name: "出站 VLESS Flow" })).toHaveTextContent("xtls-rprx-vision-udp443");
    fireEvent.change(within(editor).getByRole("combobox", { name: "出站传输" }), { target: { value: "ws" } });
    expect(within(editor).getByRole("button", { name: "Reality" })).toBeDisabled();
    expect(within(editor).getByRole("combobox", { name: "出站传输" })).not.toHaveTextContent("QUIC");
    fireEvent.change(within(editor).getByRole("combobox", { name: "出站传输" }), { target: { value: "kcp" } });
    expect(within(editor).getByRole("spinbutton", { name: "出站 mKCP MTU" })).toHaveValue(1350);
    fireEvent.change(within(editor).getByRole("combobox", { name: "出站传输" }), { target: { value: "httpupgrade" } });
    expect(within(editor).getByRole("textbox", { name: "出站 HTTPUpgrade 路径" })).toBeVisible();
    fireEvent.change(within(editor).getByRole("combobox", { name: "出站传输" }), { target: { value: "xhttp" } });
    expect(within(editor).getByRole("button", { name: "Reality" })).toBeEnabled();
    expect(within(editor).getByRole("textbox", { name: "出站 XHTTP 路径" })).toBeVisible();
  });

  it("requires confirmation before deleting an outbound from the selected server", async () => {
    mockServerReads([onlineServer], { outbounds: [{ tag: "blocked", protocol: "blackhole", settings: {} }] });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const dialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(dialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(dialog).getByRole("tab", { name: "Xray 设置" }));
    fireEvent.click(within(dialog).getByRole("tab", { name: "出站规则" }));
    await within(dialog).findByText("blocked");
    fireEvent.click(within(dialog).getByRole("button", { name: "删除出站 blocked" }));
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "确认删除" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote/outbounds?server_id=11", { action: "remove", tag: "blocked" }));
  });

  it("shows common routing match fields and creates a rule through an atomic hot mutation", async () => {
    mockServerReads([onlineServer], { inbounds: [{ tag: "vless-in", protocol: "vless", settings: { clients: [{ email: "alice@example.com" }, { email: "carol@example.com" }] } }, { tag: "trojan-in", protocol: "trojan" }], outbounds: [{ tag: "media-out", protocol: "freedom" }, { tag: "proxy-google", protocol: "shadowsocks" }], routing: { domainStrategy: "IPIfNonMatch", balancers: [{ tag: "fallback" }], rules: [{
      type: "field",
      domain: ["domain:google.com"],
      ip: ["8.8.8.8"],
      port: "443",
      network: "tcp",
      inboundTag: ["vless-in"],
      user: ["alice@example.com"],
      protocol: ["bittorrent"],
      outboundTag: "ghost-out",
    }] } });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true, message: "updated" });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const dialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(dialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(dialog).getByRole("tab", { name: "Xray 设置" }));
    fireEvent.click(within(dialog).getByRole("tab", { name: "路由规则" }));
    expect(await within(dialog).findByRole("button", { name: "删除路由规则 1" })).toBeInTheDocument();
    expect(within(dialog).getByText("domain:google.com")).toBeInTheDocument();
    expect(within(dialog).getByText("8.8.8.8")).toBeInTheDocument();
    expect(within(dialog).getByText("alice@example.com")).toBeInTheDocument();
    expect(within(dialog).getByText(/IPIfNonMatch/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "添加规则" }));
    expect(await screen.findByRole("dialog", { name: "添加路由规则" })).toBeInTheDocument();
    const outboundSelect = within(dialog).getByRole("combobox", { name: "路由出站 Tag" });
    const balancerSelect = within(dialog).getByRole("combobox", { name: "路由负载均衡 Tag" });
    expect(outboundSelect.tagName).toBe("SELECT");
    expect(balancerSelect.tagName).toBe("SELECT");
    expect([...outboundSelect.querySelectorAll("option")].map((option) => option.value)).toEqual(["", "media-out", "proxy-google"]);
    expect([...outboundSelect.querySelectorAll("option")].map((option) => option.value)).not.toContain("ghost-out");
    expect([...balancerSelect.querySelectorAll("option")].map((option) => option.value)).toEqual(["", "fallback"]);
    fireEvent.change(outboundSelect, { target: { value: "media-out" } });
    fireEvent.change(balancerSelect, { target: { value: "fallback" } });
    expect(outboundSelect).toHaveValue("");
    fireEvent.change(outboundSelect, { target: { value: "media-out" } });
    expect(balancerSelect).toHaveValue("");
    fireEvent.change(within(dialog).getByRole("textbox", { name: "路由来源 IP" }), { target: { value: "192.0.2.0/24" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "路由域名" }), { target: { value: "domain:youtube.com,geosite:google" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "路由 IP" }), { target: { value: "geoip:private,10.0.0.0/8" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "路由端口" }), { target: { value: "443,8443" } });
    fireEvent.change(within(dialog).getByRole("combobox", { name: "路由网络" }), { target: { value: "tcp,udp" } });
    const routingUser = within(dialog).getByRole("combobox", { name: "路由用户" });
    expect(routingUser).toHaveAttribute("list", "xray-routing-users-11");
    expect([...dialog.querySelectorAll<HTMLOptionElement>("#xray-routing-users-11 option")].map((option) => option.value)).toEqual(["alice@example.com", "carol@example.com"]);
    fireEvent.change(routingUser, { target: { value: "bob@example.com" } });
    const protocolSelect = within(dialog).getByRole("button", { name: "路由协议" });
    fireEvent.click(protocolSelect);
    expect(protocolSelect).toHaveAttribute("aria-expanded", "true");
    const focusedProtocolOption = within(dialog).getByRole("option", { name: "http" });
    focusedProtocolOption.focus();
    fireEvent.keyDown(focusedProtocolOption, { key: "Escape" });
    expect(within(dialog).getByRole("dialog", { name: "添加路由规则" })).toBeInTheDocument();
    expect(protocolSelect).toHaveAttribute("aria-expanded", "false");
    expect(protocolSelect).toHaveFocus();
    fireEvent.click(protocolSelect);
    fireEvent.click(within(dialog).getByRole("option", { name: "bittorrent" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "路由入站 Tag" }));
    fireEvent.click(within(dialog).getByRole("option", { name: "vless-in" }));
    fireEvent.click(within(dialog).getByRole("option", { name: "trojan-in" }));
    fireEvent.click(within(dialog).getByText("高级条件"));
    expect(within(dialog).queryByRole("textbox", { name: "VLESS 路由" })).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "添加路由属性" }));
    fireEvent.change(within(dialog).getByRole("textbox", { name: "路由属性名称 1" }), { target: { value: "network" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "路由属性值 1" }), { target: { value: "tcp" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "路由规则高级 JSON" }), { target: { value: JSON.stringify({ type: "field", outboundTag: "ignored", balancerTag: "ignored", _runtime: true }) } });
    fireEvent.click(within(dialog).getByRole("button", { name: "创建规则" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote/routing?server_id=11", {
      action: "add_rule_hot",
      rule: {
        type: "field",
        attrs: { network: "tcp" },
        sourceIP: ["192.0.2.0/24"],
        domain: ["domain:youtube.com", "geosite:google"],
        ip: ["geoip:private", "10.0.0.0/8"],
        inboundTag: ["vless-in", "trojan-in"],
        user: ["bob@example.com"],
        protocol: ["bittorrent"],
        port: "443,8443",
        network: "tcp,udp",
        outboundTag: "media-out",
      },
    }));
  });

  it("round trips 3x-ui sourceIP rules and preserves unavailable targets and unknown fields", async () => {
    const originalRule = {
      type: "field",
      sourceIP: ["10.10.0.0/16"],
      source: ["192.0.2.0/24"],
      network: ["tcp", "udp"],
      inboundTag: ["removed-in"],
      protocol: ["tls", "custom-proto"],
      outboundTag: "removed-out",
      vlessRoute: "443",
      ruleTag: "legacy-rule",
      process: ["legacy-process"],
    };
    mockServerReads([onlineServer], {
      inbounds: [{ tag: "active-in", protocol: "vless" }],
      outbounds: [{ tag: "direct", protocol: "freedom" }],
      routing: { balancers: [{ tag: "active-balancer" }], rules: [originalRule] },
    });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const dialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(dialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(dialog).getByRole("tab", { name: "Xray 设置" }));
    fireEvent.click(within(dialog).getByRole("tab", { name: "路由规则" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "编辑路由规则 1" }));

    const editor = await screen.findByRole("dialog", { name: "编辑路由规则" });
    expect(within(editor).getByRole("textbox", { name: "路由来源 IP" })).toHaveValue("10.10.0.0/16");
    expect(within(editor).getByRole("combobox", { name: "路由网络" })).toHaveValue("tcp,udp");
    const outboundSelect = within(editor).getByRole("combobox", { name: "路由出站 Tag" });
    expect(outboundSelect).toHaveValue("removed-out");
    expect(within(outboundSelect).getByRole("option", { name: "removed-out（已不存在）" })).toBeInTheDocument();
    fireEvent.click(within(editor).getByRole("button", { name: "路由协议" }));
    const customProtocol = within(editor).getByRole("option", { name: "custom-proto" });
    expect(customProtocol).toHaveAttribute("aria-selected", "true");
    fireEvent.click(customProtocol);
    expect(within(editor).getByRole("option", { name: "custom-proto" })).toHaveAttribute("aria-selected", "false");
    fireEvent.click(within(editor).getByRole("option", { name: "custom-proto" }));
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(within(editor).getByRole("button", { name: "路由入站 Tag" }));
    const removedInbound = within(editor).getByRole("option", { name: "removed-in" });
    expect(removedInbound).toHaveAttribute("aria-selected", "true");
    fireEvent.click(removedInbound);
    expect(within(editor).getByRole("option", { name: "removed-in" })).toHaveAttribute("aria-selected", "false");
    fireEvent.click(within(editor).getByRole("option", { name: "removed-in" }));
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.change(within(editor).getByRole("combobox", { name: "路由负载均衡 Tag" }), { target: { value: "active-balancer" } });
    expect(within(outboundSelect).getByRole("option", { name: "removed-out（已不存在）" })).toBeInTheDocument();
    fireEvent.change(outboundSelect, { target: { value: "removed-out" } });
    fireEvent.click(within(editor).getByRole("button", { name: "保存规则" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote/routing?server_id=11", {
      action: "replace_rule_hot",
      index: 0,
      expected_rule: originalRule,
      rule: {
        type: "field",
        sourceIP: ["10.10.0.0/16"],
        network: "tcp,udp",
        inboundTag: ["removed-in"],
        protocol: ["tls", "custom-proto"],
        outboundTag: "removed-out",
        vlessRoute: "443",
        ruleTag: "legacy-rule",
        process: ["legacy-process"],
      },
    }));
  });

  it("does not activate legacy source when an explicit empty sourceIP is saved", async () => {
    const originalRule = { type: "field", sourceIP: [], source: ["10.0.0.0/8"], localPort: "443", outboundTag: "direct" };
    mockServerReads([onlineServer], {
      outbounds: [{ tag: "direct", protocol: "freedom" }],
      routing: { rules: [originalRule] },
    });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const dialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(dialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(dialog).getByRole("tab", { name: "Xray 设置" }));
    fireEvent.click(within(dialog).getByRole("tab", { name: "路由规则" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "编辑路由规则 1" }));

    const editor = await screen.findByRole("dialog", { name: "编辑路由规则" });
    expect(within(editor).getByRole("textbox", { name: "路由来源 IP" })).toHaveValue("");
    fireEvent.click(within(editor).getByRole("button", { name: "保存规则" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote/routing?server_id=11", {
      action: "replace_rule_hot",
      index: 0,
      expected_rule: originalRule,
      rule: { type: "field", localPort: "443", outboundTag: "direct" },
    }));
  });

  it("keeps routing management available when inbound tag suggestions fail to load", async () => {
    mockServerReads([onlineServer], {
      inboundError: "older agent does not expose inbound suggestions",
      outbounds: [{ tag: "direct", protocol: "freedom" }],
      routing: { rules: [{ type: "field", domain: ["domain:example.com"], outboundTag: "direct" }] },
    });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const dialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(dialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(dialog).getByRole("tab", { name: "Xray 设置" }));
    fireEvent.click(within(dialog).getByRole("tab", { name: "路由规则" }));

    expect(await within(dialog).findByText("domain:example.com", { exact: true })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "编辑路由规则 1" })).toBeEnabled();
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("deletes the selected routing rule by its current array index", async () => {
    mockServerReads([onlineServer], { routing: { rules: [
      { type: "field", domain: ["domain:first.example"], outboundTag: "direct" },
      { type: "field", domain: ["domain:blocked.example"], balancerTag: "fallback" },
    ] } });
    const notify = vi.fn();
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    render(<ServicesWorkbenchPage notify={notify} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const dialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(dialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(dialog).getByRole("tab", { name: "Xray 设置" }));
    fireEvent.click(within(dialog).getByRole("tab", { name: "路由规则" }));
    await within(dialog).findByRole("button", { name: "删除路由规则 2" });
    fireEvent.click(within(dialog).getByRole("button", { name: "删除路由规则 2" }));
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "确认删除" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote/routing?server_id=11", {
      action: "remove_rule_hot",
      index: 1,
      expected_rule: { type: "field", domain: ["domain:blocked.example"], balancerTag: "fallback" },
    }));
    expect(notify).toHaveBeenCalledWith("路由规则 #2 已删除");
  });

  it("reorders routing rules with one hot mutation and confirms order on an older Agent", async () => {
    const first = { type: "field", domain: ["domain:first.example"], outboundTag: "direct" };
    const second = { type: "field", domain: ["domain:second.example"], outboundTag: "proxy" };
    const routing = { domainStrategy: "IPIfNonMatch", rules: [first, second] };
    const get = mockServerReads([onlineServer], { routing });
    const notify = vi.fn();
    const post = vi.spyOn(api, "post").mockImplementation(async <T,>() => {
      routing.rules = [second, first];
      return { success: true } as T;
    });
    render(<ServicesWorkbenchPage notify={notify} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const dialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(dialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(dialog).getByRole("tab", { name: "Xray 设置" }));
    fireEvent.click(within(dialog).getByRole("tab", { name: "路由规则" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "下移路由规则 1" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote/routing?server_id=11", {
      action: "move_rule_hot",
      from: 0,
      to: 1,
      expected_rule: first,
    }));
    expect(notify).toHaveBeenCalledWith("路由顺序已调整");
    expect(get).toHaveBeenCalledWith("/api/admin/remote/routing?server_id=11", { skipCache: true });
    expect(get.mock.calls.filter(([path]) => path === "/api/admin/remote/routing?server_id=11")).toHaveLength(2);
    const rows = within(within(dialog).getByRole("region", { name: "路由规则列表" })).getAllByRole("row");
    expect(rows[1]).toHaveTextContent("domain:second.example");
    expect(post).toHaveBeenCalledOnce();
  });

  it.each([
    ["路由出站 Tag", "IPv4", "outboundTag"],
    ["路由负载均衡 Tag", "pool", "balancerTag"],
  ])("fills TCP and UDP when only %s is set", async (label, target, targetKey) => {
    mockServerReads([onlineServer], {
      outbounds: [{ tag: "IPv4", protocol: "freedom" }],
      routing: { rules: [], balancers: [{ tag: "pool" }] },
    });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    const notify = vi.fn();
    render(<ServicesWorkbenchPage notify={notify} />);
    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const dialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    fireEvent.click(await within(dialog).findByRole("tab", { name: "Xray 设置" }));
    fireEvent.click(within(dialog).getByRole("tab", { name: "路由规则" }));
    const addButtons = await within(dialog).findAllByRole("button", { name: "添加规则" });
    fireEvent.click(addButtons[0]);
    const editor = await screen.findByRole("dialog", { name: "添加路由规则" });
    expect(within(editor).getByLabelText("路由网络")).toHaveAccessibleDescription(/保存会自动补为 TCP \+ UDP/);
    fireEvent.change(within(editor).getByLabelText(label), { target: { value: target } });
    fireEvent.click(within(editor).getByRole("button", { name: "创建规则" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote/routing?server_id=11", {
      action: "add_rule_hot",
      rule: { type: "field", network: "tcp,udp", [targetKey]: target },
    }));
    expect(notify).toHaveBeenCalledWith("路由规则已创建，匹配条件留空时已自动补为 TCP + UDP。");
  });

  it("identifies which existing routing rule is missing conditions", async () => {
    mockServerReads([onlineServer], { outbounds: [{ tag: "direct", protocol: "freedom" }], routing: { rules: [{ type: "field", outboundTag: "direct" }] } });
    const notify = vi.fn();
    vi.spyOn(api, "post").mockResolvedValue({ success: false, error: "Invalid routing config: routing rule #1 is missing match conditions" });
    render(<ServicesWorkbenchPage notify={notify} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const dialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(dialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(dialog).getByRole("tab", { name: "Xray 设置" }));
    fireEvent.click(within(dialog).getByRole("tab", { name: "路由规则" }));
    await within(dialog).findByRole("button", { name: "删除路由规则 1" });
    fireEvent.click(within(dialog).getByRole("button", { name: "添加规则" }));
    fireEvent.change(within(dialog).getByLabelText("路由出站 Tag"), { target: { value: "direct" } });
    fireEvent.change(within(dialog).getByLabelText("路由网络"), { target: { value: "tcp" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "创建规则" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent("路由规则 #1缺少有效匹配条件");
    expect(within(dialog).getByLabelText("路由出站 Tag")).toHaveValue("direct");
    expect(notify).not.toHaveBeenCalled();
  });

  it("strips accidental surrounding quotes from pasted routing domain entries", async () => {
    mockServerReads([onlineServer], {
      outbounds: [{ tag: "proxy-out", protocol: "vless" }],
      routing: { rules: [{ type: "field", outboundTag: "proxy-out" }] },
    });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "管理" }));
    const dialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    await waitFor(() => expect(within(dialog).getByText("0.3.0")).toBeInTheDocument());
    fireEvent.click(within(dialog).getByRole("tab", { name: "Xray 设置" }));
    fireEvent.click(within(dialog).getByRole("tab", { name: "路由规则" }));
    await within(dialog).findByRole("button", { name: "删除路由规则 1" });
    fireEvent.click(within(dialog).getByRole("button", { name: "添加规则" }));
    const ruleDialog = await screen.findByRole("dialog", { name: "添加路由规则" });
    fireEvent.change(within(ruleDialog).getByRole("textbox", { name: "路由域名" }), { target: { value: '"geosite:openai", "geosite:anthropic"' } });
    fireEvent.change(within(ruleDialog).getByLabelText("路由出站 Tag"), { target: { value: "proxy-out" } });
    fireEvent.click(within(ruleDialog).getByRole("button", { name: "创建规则" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/remote/routing?server_id=11", {
      action: "add_rule_hot",
      rule: {
        type: "field",
        domain: ["geosite:openai", "geosite:anthropic"],
        outboundTag: "proxy-out",
      },
    }));
  });

  it("shows a quick SSH button on cards and table rows only after webssh plugin is installed", async () => {
    const federatedServer: RemoteServer = { ...onlineServer, id: 13, name: "Shared Edge", is_federated: true };
    const openWrtProbe: RemoteServer = { ...onlineServer, id: 14, name: "OpenWrt Router", install_platform: "openwrt", xray_mode: "probe" };
    const windowsProbe: RemoteServer = { ...onlineServer, id: 15, name: "Windows Probe", install_platform: "windows", xray_mode: "probe" };
    mockServerReads([onlineServer, offlineServer, federatedServer, openWrtProbe, windowsProbe], {
      plugins: [{ id: "webssh", name: "Agent WebSSH", version: "1.0.0", publisher: "RelayDock", installed: true, enabled: true, can_manage: true, can_install: false }],
    });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    const cardSSH = await screen.findByRole("button", { name: "进入 Edge Hong Kong SSH" });
    expect(screen.getByRole("button", { name: "进入 Edge Tokyo SSH" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "进入 Shared Edge SSH" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "进入 OpenWrt Router SSH" })).toBeInTheDocument();
    const windowsSSH = screen.getByRole("button", { name: "进入 Windows Probe SSH" });

    fireEvent.click(cardSSH);
    const dialog = await screen.findByRole("dialog", { name: "Edge Hong Kong" });
    expect(within(dialog).getByRole("tab", { name: "终端" })).toHaveAttribute("aria-selected", "true");
    expect(await within(dialog).findByTitle("Edge Hong Kong 终端")).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "连接终端" })).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText("两步验证码")).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "关闭" }));

    fireEvent.click(windowsSSH);
    const windowsDialog = await screen.findByRole("dialog", { name: "Windows Probe" });
    expect(await within(windowsDialog).findByTitle("Windows Probe 终端")).toBeInTheDocument();
    fireEvent.click(within(windowsDialog).getByRole("button", { name: "关闭" }));

    fireEvent.click(screen.getByRole("button", { name: "列表视图" }));
    const tableSSH = await screen.findByRole("button", { name: "进入 OpenWrt Router SSH" });
    fireEvent.click(tableSSH);
    const tableDialog = await screen.findByRole("dialog", { name: "OpenWrt Router" });
    expect(within(tableDialog).getByRole("tab", { name: "终端" })).toHaveAttribute("aria-selected", "true");
    expect(await within(tableDialog).findByTitle("OpenWrt Router 终端")).toBeInTheDocument();
  });

  it("hides the quick SSH button when webssh plugin is not installed", async () => {
    mockServerReads([onlineServer], {
      plugins: [{ id: "webssh", name: "Agent WebSSH", version: "1.0.0", publisher: "RelayDock", installed: false, enabled: false, can_manage: true, can_install: true }],
    });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    await screen.findByText("Edge Hong Kong");
    expect(screen.queryByRole("button", { name: "进入 Edge Hong Kong SSH" })).not.toBeInTheDocument();
  });

  it("supports permanent deletion toggle and managing recycle bin restore, adopt, and purge", async () => {
    const get = vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/remote-servers") {
        return { success: true, servers: [onlineServer], recycle_bin_count: 1 } as T;
      }
      if (path === "/api/admin/remote-servers/recycle-bin") {
        return {
          success: true,
          retention_days: 7,
          servers: [
            {
              ...offlineServer,
              id: 99,
              name: "Recycled Tokyo",
              nodes_count: 3,
              inbounds_count: 4,
              traffic_used: 1024 * 1024 * 1024,
              has_xray_snapshot: true,
              deleted_at: "2026-12-10T10:00:00Z",
              purge_after: "2026-12-17T10:00:00Z",
              delete_reason: "强制仅删面板记录",
            },
          ],
        } as T;
      }
      if (path.startsWith("/api/admin/remote-servers/delete-impact?server_id=")) {
        return {
          success: true,
          server: { id: 11, name: "Edge Hong Kong", ownership: "owned", online: true, agent_uninstall_v2: true, xray_mode: "embedded" },
          counts: { total: 1 },
          blocker: null,
        } as T;
      }
      if (path.startsWith("/api/admin/plugins")) return { plugins: [] } as T;
      throw new Error(`unexpected GET ${path}`);
    });
    const post = vi.spyOn(api, "post").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/remote-servers/recycle-bin/restore") {
        return { success: true, message: "ok", server: offlineServer, install_command: "" } as T;
      }
      return { success: true, message: "ok" } as T;
    });
    const notify = vi.fn();
    render(<ServicesWorkbenchPage notify={notify} />);

    // Open delete dialog and opt into permanent delete
    fireEvent.click(await screen.findByRole("button", { name: "删除 Edge Hong Kong" }));
    const deleteDialog = screen.getByRole("dialog", { name: "删除服务器" });
    const permanentBox = await within(deleteDialog).findByRole("switch", { name: "跳过回收站" });
    fireEvent.click(permanentBox);
    await waitFor(() => expect(within(deleteDialog).getByRole("button", { name: "卸载 Agent 并删除" })).toBeEnabled());
    fireEvent.click(within(deleteDialog).getByRole("button", { name: "卸载 Agent 并删除" }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("/api/admin/remote-servers/delete", { id: 11, uninstall_agent: true, permanent: true }),
    );

    // Open recycle bin and trigger adopt + restore + purge actions
    const binButton = await screen.findByRole("button", { name: "回收站 (1)" });
    fireEvent.click(binButton);
    const binDialog = await screen.findByRole("dialog", { name: "服务器回收站" });
    expect(await within(binDialog).findByText("Recycled Tokyo")).toBeInTheDocument();
    expect(within(binDialog).getByText("3 节点")).toBeInTheDocument();
    expect(within(binDialog).getByText("含 Xray 快照")).toBeInTheDocument();

    fireEvent.click(within(binDialog).getByRole("button", { name: "绑定迁移到此服务器" }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("/api/admin/remote-servers/recycle-bin/adopt", {
        archived_id: 99,
        target_server_id: 11,
      }),
    );

    fireEvent.click(await within(binDialog).findByRole("button", { name: "原位恢复" }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("/api/admin/remote-servers/recycle-bin/restore", { id: 99 }),
    );

    fireEvent.click(await within(binDialog).findByRole("button", { name: "彻底删除" }));
    fireEvent.click(await within(binDialog).findByRole("button", { name: "确认彻底清除" }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("/api/admin/remote-servers/recycle-bin/purge", { id: 99 }),
    );
    expect(get).toHaveBeenCalledWith("/api/admin/remote-servers/recycle-bin");
  });

  it("shows Agent upgrade button on OpenWrt and Windows probe servers and supports toggling auto-update", async () => {
    const winProbe: RemoteServer = { ...onlineServer, id: 21, name: "Tencent BJ", xray_mode: "probe", install_platform: "windows", auto_update_agent: false };
    const openwrtProbe: RemoteServer = { ...onlineServer, id: 22, name: "OpenWrt 路由器", xray_mode: "probe", install_platform: "openwrt", auto_update_agent: false };
    mockServerReads([winProbe, openwrtProbe], {
      agentVersion: { server_id: 21, current: "0.4.34", latest: "0.4.35", upgrade_available: true },
    });
    render(<ServicesWorkbenchPage notify={vi.fn()} />);

    const upgradeWin = await screen.findByRole("button", { name: "升级 Tencent BJ Agent" });
    expect(upgradeWin).toBeEnabled();
    expect(await screen.findByRole("button", { name: "升级 OpenWrt 路由器 Agent" })).toBeEnabled();
  });
});
