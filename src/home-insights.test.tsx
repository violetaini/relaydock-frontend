import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdminAttention } from "./home-insights";
import type { RemoteServer } from "./types";

afterEach(cleanup);

function makeServer(overrides: Partial<RemoteServer> = {}): RemoteServer {
  return {
    id: 1,
    name: "Edge Node",
    ip_address: "198.51.100.1",
    ipv6_enabled: false,
    domain: "",
    listen_port: 23889,
    status: "connected",
    ws_connected: true,
    encrypted: true,
    current_upload_speed: 0,
    current_download_speed: 0,
    xray_running: true,
    xray_mode: "embedded",
    connection_mode: "websocket",
    traffic_used: 0,
    traffic_limit: 0,
    traffic_stats_mode: "both",
    traffic_source: "xray",
    inbounds: [],
    ...overrides,
  };
}

describe("AdminAttention", () => {
  it("excludes probe-only servers from Xray stopped alerts while keeping non-probe stopped servers", () => {
    render(
      <AdminAttention
        directory={null}
        servers={[
          makeServer({ id: 1, name: "OpenWrt Probe", xray_mode: "probe", xray_running: false }),
          makeServer({ id: 2, name: "Tokyo Edge", xray_mode: "embedded", xray_running: true }),
        ]}
        navigate={vi.fn()}
      />,
    );

    expect(screen.getByText("所有核心服务运行正常")).toBeInTheDocument();
    expect(screen.queryByText(/OpenWrt Probe/)).not.toBeInTheDocument();
  });

  it("still alerts when a non-probe server has Xray stopped", () => {
    render(
      <AdminAttention
        directory={null}
        servers={[
          makeServer({ id: 1, name: "OpenWrt Probe", xray_mode: "probe", xray_running: false }),
          makeServer({ id: 2, name: "Tokyo Edge", xray_mode: "embedded", xray_running: false }),
        ]}
        navigate={vi.fn()}
      />,
    );

    expect(screen.getByText("Tokyo Edge")).toBeInTheDocument();
    expect(screen.queryByText(/OpenWrt Probe/)).not.toBeInTheDocument();
  });
});
