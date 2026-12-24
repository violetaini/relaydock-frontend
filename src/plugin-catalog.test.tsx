import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "./api";
import { PluginsMarketplacePage } from "./plugin-catalog";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const plugin = { id: "webssh", name: "Agent WebSSH", version: "1.0.0", publisher: "RelayDock", description: "在网页中打开 Agent 终端。", enabled: true, installed: true, can_install: false };

it("shows the official entry without management controls to another admin", async () => {
  vi.spyOn(api, "get").mockResolvedValue({ plugins: [{ ...plugin, can_manage: false }] });
  render(<PluginsMarketplacePage onOpenAgents={vi.fn()} />);
  fireEvent.click(await screen.findByRole("heading", { name: "Agent WebSSH" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByRole("button", { name: "全局关闭" })).toBeNull();
  expect(screen.queryByRole("button", { name: "前往服务管理" })).toBeNull();
});

it("installs directly from the card and confirms uninstall inline", async () => {
  const listing = { ...plugin, installed: false, enabled: false, can_install: true, can_manage: true };
  vi.spyOn(api, "get").mockResolvedValue({ plugins: [listing] });
  const post = vi.spyOn(api, "post").mockResolvedValue({ ...plugin, can_manage: true });
  const uninstall = vi.spyOn(api, "delete").mockResolvedValue(undefined);
  render(<PluginsMarketplacePage onOpenAgents={vi.fn()} />);
  const install = await screen.findByRole("button", { name: "安装" });
  expect(post).not.toHaveBeenCalled();
  fireEvent.click(install);
  await screen.findByText("全局已启用");
  expect(screen.queryByText("已安装 v1.0.0")).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(post).toHaveBeenCalledWith("/api/admin/plugins/webssh/install");
  fireEvent.click(screen.getByRole("button", { name: /^卸载$/ }));
  expect(uninstall).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "确认卸载" }));
  await screen.findByRole("button", { name: "安装" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(uninstall).toHaveBeenCalledWith("/api/admin/plugins/webssh/installation");
});

it("reflects the persisted global switch for the founder", async () => {
  vi.spyOn(api, "get").mockResolvedValue({ plugins: [{ ...plugin, can_manage: true }] });
  const put = vi.spyOn(api, "put").mockResolvedValue({ enabled: false });
  render(<PluginsMarketplacePage onOpenAgents={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "全局关闭" }));
  await screen.findByText("全局已关闭");
  expect(screen.getByRole("button", { name: "全局启用" })).toBeVisible();
  expect(screen.getByLabelText("插件统计")).toHaveTextContent("1已安装");
  expect(screen.getByRole("button", { name: "前往服务管理" })).toHaveTextContent("服务管理");
  expect(put).toHaveBeenCalledWith("/api/admin/plugins/webssh", { enabled: false });
});

it("offers one-click plugin upgrade directly from catalog without rebuilding the panel", async () => {
  vi.spyOn(api, "get").mockResolvedValue({
    plugins: [{ ...plugin, version: "1.0.3", capability: "webssh.v1", latest_version: "2.0.0", update_available: true, can_manage: true }],
  });
  const post = vi.spyOn(api, "post").mockResolvedValue({
    ...plugin, version: "2.0.0", capability: "webssh.v2", latest_version: "2.0.0", update_available: false, can_manage: true,
  });
  render(<PluginsMarketplacePage onOpenAgents={vi.fn()} />);
  const upgradeBtn = await screen.findByRole("button", { name: "更新至 v2.0.0" });
  fireEvent.click(upgradeBtn);
  await screen.findByText("v2.0.0");
  expect(post).toHaveBeenCalledWith("/api/admin/plugins/webssh/upgrade");
  expect(screen.queryByRole("button", { name: /更新至/ })).toBeNull();
});

it("renders the auto-update toggle enabled by default for the founder and hides mutating controls for other admins", async () => {
  vi.spyOn(api, "get").mockResolvedValueOnce({
    plugins: [{ ...plugin, can_manage: false }],
    auto_update_enabled: true,
  });
  const first = render(<PluginsMarketplacePage onOpenAgents={vi.fn()} />);
  expect(await screen.findByText("自动更新")).toBeVisible();
  expect(screen.getByText("开")).toBeVisible();
  expect(screen.queryByRole("switch", { name: "自动更新" })).toBeNull();
  first.unmount();

  vi.spyOn(api, "get").mockResolvedValueOnce({
    plugins: [{ ...plugin, can_manage: true }],
    auto_update_enabled: true,
  });
  const put = vi.spyOn(api, "put").mockResolvedValue({ enabled: false });
  render(<PluginsMarketplacePage onOpenAgents={vi.fn()} />);
  const toggle = await screen.findByRole("switch", { name: "自动更新" });
  expect(toggle).toHaveAttribute("aria-checked", "true");
  fireEvent.click(toggle);
  await waitFor(() => expect(put).toHaveBeenCalledWith("/api/admin/plugins/auto-update", { enabled: false }));
  expect(toggle).toHaveAttribute("aria-checked", "false");
});

it("renders monitoring plugin card with probe homepage shortcut and no separate public toggle", async () => {
  const monitoringPlugin = {
    id: "monitoring",
    name: "延迟与性能监控",
    version: "1.2.0",
    publisher: "RelayDock",
    capability: "monitoring.v1",
    description: "在探针首页点击服务器卡片进入详情页，查看性能与延迟图表。",
    installed: true,
    enabled: true,
    can_install: false,
    can_manage: true,
  };
  vi.spyOn(api, "get").mockResolvedValue({ plugins: [monitoringPlugin], auto_update_enabled: true });
  render(<PluginsMarketplacePage onOpenAgents={vi.fn()} />);

  expect(await screen.findByRole("button", { name: "前往探针首页" })).toHaveTextContent("探针首页");
  expect(screen.queryByRole("button", { name: /查看图表|收起图表/ })).toBeNull();
  expect(screen.queryByRole("switch", { name: "探针首页展示" })).toBeNull();
});

it("renders streaming plugin card with management shortcut and global toggle", async () => {
  const streamingPlugin = {
    id: "streaming",
    name: "流媒体解锁检测",
    version: "1.0.0",
    publisher: "RelayDock",
    capability: "streaming.v1",
    description: "定期检测节点对 Netflix、Disney+ 等流媒体与 AI 服务的解锁状态与地区。",
    installed: true,
    enabled: true,
    can_install: false,
    can_manage: true,
  };
  const onOpenStreamingManagement = vi.fn();
  vi.spyOn(api, "get").mockResolvedValue({ plugins: [streamingPlugin], auto_update_enabled: true });
  const put = vi.spyOn(api, "put").mockResolvedValue({ enabled: false });
  render(<PluginsMarketplacePage onOpenAgents={vi.fn()} onOpenStreamingManagement={onOpenStreamingManagement} />);

  fireEvent.click(await screen.findByRole("button", { name: "前往流媒体管理" }));
  expect(onOpenStreamingManagement).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "全局关闭" }));
  await waitFor(() => expect(put).toHaveBeenCalledWith("/api/admin/plugins/streaming", { enabled: false }));
  await screen.findByText("全局已关闭");
});

it("blocks installing incompatible plugins and explains blocked updates when panel version is below min_panel_version", async () => {
  vi.spyOn(api, "get").mockResolvedValue({
    panel_version: "0.6.163",
    auto_update_enabled: true,
    plugins: [
      {
        id: "streaming",
        name: "流媒体解锁检测",
        version: "1.0.0",
        publisher: "RelayDock",
        capability: "streaming.v1",
        description: "流媒体解锁检测插件。",
        installed: false,
        enabled: false,
        can_install: false,
        can_manage: true,
        compatible: false,
        min_panel_version: "0.6.164",
        incompatible_reason: "需要主控 v0.6.164 或更高版本（当前 v0.6.163）",
      },
      {
        ...plugin,
        version: "2.0.5",
        latest_version: "2.1.0",
        latest_min_panel_version: "0.6.164",
        update_available: false,
        update_blocked_reason: "需要主控 v0.6.164 或更高版本（当前 v0.6.163）",
        can_manage: true,
      },
    ],
  });
  render(<PluginsMarketplacePage onOpenAgents={vi.fn()} />);

  expect(await screen.findByLabelText("插件统计")).toHaveTextContent("v0.6.163主控版本");
  expect(screen.getByText("主控版本过低")).toBeVisible();
  expect(screen.getByRole("button", { name: "需升级主控" })).toBeDisabled();
  expect(screen.getAllByText(/需主控 ≥ v0\.6\.164/).length).toBeGreaterThanOrEqual(2);
  expect(screen.getByText(/发现新版本 v2\.1\.0/)).toBeVisible();
  expect(screen.queryByRole("button", { name: /更新至/ })).toBeNull();
});
