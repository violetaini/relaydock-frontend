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
  render(<PluginsMarketplacePage notify={vi.fn()} onOpenAgents={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Agent WebSSH" }));
  expect(screen.getByRole("dialog", { name: "Agent WebSSH" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "全局关闭" })).toBeNull();
  expect(screen.queryByRole("button", { name: "前往服务管理" })).toBeNull();
});

it("installs a catalog entry only on request and removes it after confirmation", async () => {
  const listing = { ...plugin, installed: false, enabled: false, can_install: true, can_manage: true };
  vi.spyOn(api, "get").mockResolvedValue({ plugins: [listing] });
  const post = vi.spyOn(api, "post").mockResolvedValue({ ...plugin, can_manage: true });
  const uninstall = vi.spyOn(api, "delete").mockResolvedValue(undefined);
  render(<PluginsMarketplacePage notify={vi.fn()} onOpenAgents={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Agent WebSSH" }));
  expect(screen.getByText("未安装")).toBeVisible();
  expect(post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /^安装$/ }));
  await screen.findByText("已安装");
  expect(post).toHaveBeenCalledWith("/api/admin/plugins/webssh/install");
  fireEvent.click(screen.getByRole("button", { name: /^卸载$/ }));
  expect(uninstall).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "确认卸载" }));
  await screen.findByText("未安装");
  expect(uninstall).toHaveBeenCalledWith("/api/admin/plugins/webssh/installation");
});

it("reflects the persisted global switch for the founder", async () => {
  vi.spyOn(api, "get").mockResolvedValue({ plugins: [{ ...plugin, can_manage: true }] });
  const put = vi.spyOn(api, "put").mockResolvedValue({ enabled: false });
  render(<PluginsMarketplacePage notify={vi.fn()} onOpenAgents={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Agent WebSSH" }));
  fireEvent.click(await screen.findByRole("button", { name: "全局关闭" }));
  expect(screen.getByRole("dialog", { name: "全局关闭 WebSSH" })).toBeVisible();
  expect(put).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "取消" }));
  fireEvent.click(screen.getByRole("button", { name: "全局关闭" }));
  fireEvent.click(screen.getByRole("button", { name: "确认关闭" }));
  await screen.findByText("全局已关闭");
  expect(screen.getByRole("button", { name: "全局启用" })).toBeVisible();
  expect(put).toHaveBeenCalledWith("/api/admin/plugins/webssh", { enabled: false });
});
