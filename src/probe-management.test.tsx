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

  it("paginates filtered tasks and servers and reports coverage in the footer", async () => {
    const servers = Array.from({ length: 81 }, (_, index) => ({
      id: index + 1, name: `节点 ${index + 1}`, online: true,
    }));
    const tasks = Array.from({ length: 76 }, (_, index) => ({
      id: index + 1, name: `探测 ${index + 1}`, type: "icmp", target: "1.1.1.1",
      interval_sec: 60, default_enabled: true, sort_order: index, server_ids: [1, 2, 100],
    }));
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => (
      input.toString().endsWith("/monitoring/tasks")
        ? jsonResponse({ tasks, servers })
        : jsonResponse({ metrics: [] })
    ));
    render(<ProbeManagementPage notify={vi.fn()} />);

    expect(await screen.findByText("探测 15", { exact: true })).toBeVisible();
    expect(screen.queryByText("探测 16", { exact: true })).toBeNull();
    expect(screen.getByRole("contentinfo")).toHaveTextContent("76 个探测任务 · 覆盖 2 台服务器");
    expect(screen.getByRole("status")).toHaveTextContent("显示第 1–15 条，共 76 条");
    expect(screen.getByRole("button", { name: "上一页" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "下一页" }));
    expect(screen.getByRole("button", { name: "第 2 页" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByText("探测 16")).toBeVisible();
    const search = screen.getByRole("textbox", { name: "搜索任务" });
    fireEvent.change(search, { target: { value: "探测 76" } });
    expect(screen.getByRole("status")).toHaveTextContent("显示第 1 条，共 1 条");
    expect(screen.getByText("探测 76")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "清空列表搜索" }));

    fireEvent.change(screen.getByRole("combobox", { name: "每页条数" }), { target: { value: "10" } });
    expect(screen.getByRole("status")).toHaveTextContent("显示第 1–10 条，共 76 条");
    fireEvent.change(screen.getByRole("spinbutton", { name: "跳转页码" }), { target: { value: "8" } });
    fireEvent.click(screen.getByRole("button", { name: /^跳转$/ }));
    expect(screen.getByRole("status")).toHaveTextContent("显示第 71–76 条，共 76 条");
    expect(screen.getByRole("button", { name: "下一页" })).toBeDisabled();

    fireEvent.click(screen.getByRole("tab", { name: "服务器视图" }));
    expect(screen.getByRole("status")).toHaveTextContent("显示第 1–10 条，共 81 条");
    fireEvent.click(screen.getByRole("button", { name: "第 9 页" }));
    expect(screen.getByText("节点 81")).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent("显示第 81 条，共 81 条");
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
    expect(screen.getByText("已选择 1 / 1 台服务器")).toBeVisible();
    const defaultSwitch = screen.getByRole("switch", { name: "默认开启" });
    expect(defaultSwitch).toHaveAttribute("aria-checked", "false");
    fireEvent.click(defaultSwitch);
    expect(defaultSwitch).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("button", { name: "清空" }));
    expect(screen.getByText("暂未选择监测服务器")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "选择服务器" }));
    expect(screen.getByRole("group", { name: "选择监测服务器" })).toBeVisible();
    fireEvent.change(screen.getByRole("textbox", { name: "名称" }), { target: { value: "Google" } });
    const targetInput = screen.getByPlaceholderText("1.1.1.1 | 1.1.1.1:80 | https://1.1.1.1");
    const typeSelect = screen.getByRole("combobox", { name: "类型" });
    fireEvent.change(targetInput, { target: { value: "http://www.gstatic.com/generate_204" } });
    expect(typeSelect).toHaveValue("http");
    expect(screen.getByText(/已自动切换为 HTTP 探测/)).toBeVisible();
    fireEvent.change(typeSelect, { target: { value: "icmp" } });
    expect(targetInput).toHaveValue("www.gstatic.com");
    fireEvent.change(targetInput, { target: { value: "http" } });
    fireEvent.submit(targetInput.closest("form")!);
    expect(await screen.findByText(/ICMP 目标请填写纯 IP 或域名/)).toBeVisible();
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
