import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";
import { NocBigScreenPage } from "./noc-bigscreen";
import { formatCoords, formatMbps, resolveProbeServerGeo, resolveServerGeo } from "./noc-geo";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("NOC BigScreen geolocation and interactive panels", () => {
  it("resolves city coordinates from server names and country codes", () => {
    expect(resolveServerGeo({ id: 1, name: "Bestvm HK" }).code).toBe("HKG");
    expect(resolveServerGeo({ id: 2, name: "Oracle SJC" }).code).toBe("SJC");
    expect(resolveServerGeo({ id: 3, name: "DMIT LAX" }).code).toBe("LAX");
    expect(resolveServerGeo({ id: 4, name: "Bestvm TW" }).code).toBe("TPE");
    expect(resolveServerGeo({ id: 5, name: "Custom Node", country_code: "DE" }).code).toBe("FRA");
    const cnHome = resolveServerGeo({ id: 6, name: "Home", country_code: "CN" });
    expect(cnHome.code).toBe("CHN");
    expect(cnHome.lat).toBeGreaterThan(30);
    const usNode = resolveServerGeo({ id: 7, name: "Custom US", country_code: "US" });
    expect(usNode.code).toBe("USA");
    expect(resolveProbeServerGeo({ name: "Bestvm HK", country_code: "HK" }, 0, true).key).toBe("HKG-香港");
    expect(resolveProbeServerGeo({ name: "Home", country_code: "CN" }, 1, true).key).toBe("CHN-中国");
    expect(formatCoords(34.05, -118.24)).toBe("34.05°N, 118.24°W");
    expect(formatMbps(125_000)).toBe("1.00 Mbps");
  });

  it("renders fleet data, runs Looking Glass probe, and switches matrix view cleanly", async () => {
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/remote-servers") {
        return {
          servers: [
            { id: 1, name: "Bestvm HK", ip_address: "163.53.18.201", status: "connected", ws_connected: true, xray_running: true, current_upload_speed: 250000, current_download_speed: 500000, traffic_used: 1024 * 1024 * 500 },
            { id: 2, name: "Bestvm TW", ip_address: "188.253.6.193", status: "connected", ws_connected: true, xray_running: true, current_upload_speed: 100000, current_download_speed: 300000, traffic_used: 1024 * 1024 * 200 },
          ],
        } as T;
      }
      if (path === "/api/admin/tunnel-templates") {
        return {
          templates: [{
            id: 10, name: "港台优选", state: "active",
            hops: [
              { position: 0, server_id: 1, server_name: "Bestvm HK" },
              { position: 1, server_id: 2, server_name: "Bestvm TW", strategy: "lowest_latency" },
            ],
          }],
        } as T;
      }
      if (path === "/api/admin/forwards") {
        return {
          forwards: [{
            id: "fwd_1", public_id: "fwd_1", name: "seednet", tunnel_name: "港台优选",
            target_host: "103.122.189.115", target_port: 2133, observed_state: "active",
            source_port_ecmp_mode: "auto", traffic_used_bytes: 1024 * 1024 * 120,
            hops: [
              { position: 0, server_id: 1, server_name: "Bestvm HK", listen_port: 1024 },
              { position: 1, server_id: 2, server_name: "Bestvm TW", listen_port: 51812, strategy: "lowest_latency" },
            ],
          }],
        } as T;
      }
      if (path.includes("/member-health")) {
        return {
          global_route: {
            enabled: true,
            paths: [{ node_names: ["Bestvm HK", "Bestvm TW"], total_rtt_ms: 15, total_jitter_ms: 1.2, total_loss_pct: 0, quality_index: 96, optimal: true, ecmp_accelerated: true }],
          },
        } as T;
      }
      if (path.includes("/source-port-status")) {
        return { source_port_ecmp: { targets: [{ effective_state: "active_band", band: { fast_median_ms: 12.5 } }] } } as T;
      }
      return {} as T;
    });
    vi.spyOn(api, "post").mockResolvedValue({
      success: true,
      status: "healthy",
      latency_ms: 16,
      segments: [
        { type: "entry", source_name: "客户端", target_name: "Bestvm HK", target_host: "163.53.18.201", target_port: 1024, latency_ms: 14, success: true },
        { type: "target", source_name: "Bestvm TW", target_name: "103.122.189.115", target_host: "103.122.189.115", target_port: 2133, latency_ms: 2, success: true },
      ],
    });

    render(<NocBigScreenPage notify={vi.fn()} />);
    expect(await screen.findByText("NOC 态势大屏")).toBeInTheDocument();
    expect(await screen.findAllByText("Bestvm HK")).not.toHaveLength(0);

    // Click probe button in Looking Glass panel
    fireEvent.click(screen.getAllByRole("button", { name: "探测" })[0]);
    await waitFor(() => expect(screen.getAllByText(/综合指数 96/).length).toBeGreaterThan(0));

    // Switch to matrix view
    fireEvent.click(screen.getByRole("button", { name: /链路矩阵/ }));
    expect(await screen.findByText("全局转发与隧道拓扑矩阵")).toBeInTheDocument();
  });
});
