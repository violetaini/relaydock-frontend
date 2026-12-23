import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";
import { SelfServiceNodes } from "./self-service-nodes";

vi.hoisted(() => {
  (globalThis as unknown as { process: { env: { NODE_ENV?: string } } }).process.env.NODE_ENV = "test";
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("self-service nodes", () => {
  it("shows only already-opened nodes and no catalog entry", async () => {
    vi.spyOn(api, "get").mockResolvedValue({
      grants: [{
        id: 7, server_id: 3, server_name: "香港入口", state: "active", expires_at: "2026-09-01T00:00:00Z",
        max_active_nodes: 2, active_node_count: 0, speed_limit_mbps: 80, connection_limit: 4,
        traffic_limit_bytes: 50 * 1024 ** 3, billing_mode: "download",
      }],
      selected: [],
      catalog: [{
        offer: { id: 45, node_id: 9, server_id: 3, enabled: true },
        grant: { id: 7, server_id: 3 },
        node_name: "HK Premium", protocol: "vless", server_name: "香港入口", can_create: true,
      }],
    });
    render(<SelfServiceNodes notify={vi.fn()} />);

    expect(await screen.findByText("0 个已开通")).toBeInTheDocument();
    expect(screen.getByText("尚未开通自助节点")).toBeInTheDocument();
    expect(screen.getByText("已开通的自助节点会显示在这里。")).toBeInTheDocument();
    expect(screen.queryByText("HK Premium")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /可开通/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/可开通/)).not.toBeInTheDocument();
  });

  it("retries and removes a selection by its selection id", async () => {
    const payload = {
      grants: [], selected: [{
        id: 88, grant_id: 7, offer_id: 45, node_id: 9, node_name: "HK Premium", server_id: 3,
        server_name: "香港入口", protocol: "vless", desired_enabled: true, state: "error",
        effective_speed_limit_mbps: 80, effective_connection_limit: 4, effective_billing_mode: "download",
        last_error: "Agent offline",
      }],
    };
    vi.spyOn(api, "get").mockResolvedValue(payload);
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    const remove = vi.spyOn(api, "delete").mockResolvedValue({ success: true });
    render(<SelfServiceNodes notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "重试 HK Premium" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/user/managed-nodes/88/retry", {}));

    fireEvent.click(screen.getByRole("button", { name: "停用 HK Premium" }));
    fireEvent.click(screen.getByRole("button", { name: "确认停用" }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith("/api/user/managed-nodes/88"));
  });

  it("still lists an already-opened selection nested in the legacy payload shape", async () => {
    vi.spyOn(api, "get").mockResolvedValue({
      grants: [{ id: 7, server_id: 3, server_name: "香港入口", state: "active" }],
      selected: [],
      catalog: [{
        offer: { id: 45, node_id: 9, server_id: 3, enabled: true },
        grant: { id: 7, server_id: 3, speed_limit_mbps: 80, connection_limit: 4, billing_mode: "download" },
        selection: { id: 88, grant_id: 7, desired_enabled: true, state: "active" },
        node_name: "HK Premium", protocol: "vless", server_name: "香港入口", can_create: true,
      }],
    });
    render(<SelfServiceNodes notify={vi.fn()} />);

    expect(await screen.findByText("HK Premium")).toBeInTheDocument();
    expect(screen.getByText("1 个已开通")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "开通" })).not.toBeInTheDocument();
  });
});
