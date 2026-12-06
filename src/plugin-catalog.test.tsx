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
  expect(screen.getByText("已安装 1")).toBeVisible();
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
