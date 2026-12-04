import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
