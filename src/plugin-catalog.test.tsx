import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "./api";
import { PluginCatalog } from "./plugin-catalog";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const plugin = { id: "webssh", name: "Agent WebSSH", version: "1.0.0", publisher: "RelayDock", enabled: true };

it("shows the official entry without management controls to another admin", async () => {
  vi.spyOn(api, "get").mockResolvedValue({ plugins: [{ ...plugin, can_manage: false }] });
  render(<PluginCatalog />);
  await screen.findByText("Agent WebSSH");
  expect(screen.queryByRole("button", { name: "全局关闭 WebSSH" })).toBeNull();
});

it("reflects the persisted global switch for the founder", async () => {
  vi.spyOn(api, "get").mockResolvedValue({ plugins: [{ ...plugin, can_manage: true }] });
  const put = vi.spyOn(api, "put").mockResolvedValue({ enabled: false });
  render(<PluginCatalog />);
  fireEvent.click(await screen.findByRole("button", { name: "全局关闭 WebSSH" }));
  await screen.findByRole("button", { name: "全局启用 WebSSH" });
  expect(put).toHaveBeenCalledWith("/api/admin/plugins/webssh", { enabled: false });
});
