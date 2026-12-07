import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProbeManagementPage } from "./probe-management";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("ProbeManagementPage", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders ping tasks, opens add modal, and saves retention settings", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.endsWith("/api/admin/monitoring/tasks") && method === "GET") {
        return jsonResponse({
          tasks: [
            { id: 1, name: "Google", type: "icmp", target: "8.8.8.8", interval_sec: 60, default_enabled: true, sort_order: 1, server_ids: [1] },
          ],
          servers: [
            { id: 1, name: "DDPS JP", online: true, country_code: "JP" },
          ],
        });
      }
      if (url.endsWith("/api/admin/monitoring/tasks") && method === "POST") {
        return jsonResponse({ id: 2, name: "Cloudflare HTTP", type: "http", target: "https://1.1.1.1", interval_sec: 30, default_enabled: true, sort_order: 2, server_ids: [1] }, 201);
      }
      if (url.endsWith("/api/admin/monitoring/retention") && method === "GET") {
        return jsonResponse({
          config: {
            bucket_1m_minutes: 600,
            bucket_5m_minutes: 3000,
            bucket_1h_hours: 600,
            metrics: { cpu: 30, memory: 30, disk: 30, network: 30, load: 30, processes: 0, ping: 7 },
          },
          metrics: [
            { key: "cpu", metric_key: "cpu.usage", name: "CPU 使用率", description: "CPU 使用率百分比", type: "gauge", unit: "%" },
            { key: "ping", metric_key: "ping.latency", name: "延迟监测", description: "ICMP / TCP / HTTP 延迟与丢包采样", type: "gauge", unit: "ms" },
          ],
          stats: { history_rows: 100, ping_rows: 200, task_count: 1, db_size_bytes: 1024 * 1024, freelist_bytes: 0 },
        });
      }
      if (url.endsWith("/api/admin/monitoring/retention") && method === "PUT") {
        return jsonResponse({
          config: {
            bucket_1m_minutes: 600,
            bucket_5m_minutes: 3000,
            bucket_1h_hours: 600,
            metrics: { cpu: 14, memory: 30, disk: 30, network: 30, load: 30, processes: 0, ping: 7 },
          },
          metrics: [],
          stats: { history_rows: 80, ping_rows: 200, task_count: 1, db_size_bytes: 900 * 1024, freelist_bytes: 0 },
        });
      }
      return jsonResponse({}, 404);
    });

    const notify = vi.fn();
    render(<ProbeManagementPage notify={notify} />);

    expect(await screen.findByText("Google")).toBeTruthy();
    expect(screen.getByText("8.8.8.8")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "添加" }));
    expect(await screen.findByPlaceholderText("1.1.1.1 | 1.1.1.1:80 | https://1.1.1.1")).toBeTruthy();
    fireEvent.click(screen.getByText("关闭"));

    fireEvent.click(screen.getByRole("tab", { name: "数据保留" }));
    expect(await screen.findByRole("heading", { name: "采样精度" })).toBeVisible();
    expect(screen.getByText("10 小时")).toBeVisible();
    expect(screen.getByText("2 天 2 小时")).toBeVisible();
    expect(screen.getByText("25 天")).toBeVisible();
    expect(screen.getByText("性能记录")).toBeVisible();
    expect(screen.getByText("占数据库 0%")).toBeVisible();
    expect(screen.queryByText("gauge")).toBeNull();

    fireEvent.change(screen.getByRole("spinbutton", { name: "1 分钟精度保留时长（分钟）" }), { target: { value: "720" } });
    expect(screen.getByText("12 小时")).toBeVisible();
    const cpuDays = screen.getByRole("spinbutton", { name: "CPU 使用率 保留天数" });
    fireEvent.change(cpuDays, { target: { value: "" } });
    expect(screen.queryByText("停存")).toBeNull();
    fireEvent.change(cpuDays, { target: { value: "14" } });
    fireEvent.click(screen.getByRole("button", { name: "保存保留设置" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/api/admin/monitoring/retention"),
        expect.objectContaining({ method: "PUT", body: expect.stringContaining('"bucket_1m_minutes":720') }),
      );
    });
    expect(notify).toHaveBeenCalledWith("保留设置已保存");
  });
});
