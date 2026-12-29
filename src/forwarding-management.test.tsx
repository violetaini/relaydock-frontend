import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";
import { extractList, ForwardingManagement, ForwardWizard, groupGrants, groupTunnelTemplates, isReverseHops, type TunnelGrant, type TunnelTemplate } from "./forwarding-management";
import type { RemoteServer } from "./types";

vi.hoisted(() => {
  (globalThis as unknown as { process: { env: { NODE_ENV?: string } } }).process.env.NODE_ENV = "test";
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const tunnel = {
  id: 7,
  public_id: "tunnel_tokyo_us",
  name: "东京到洛杉矶",
  state: "active",
  network: "tcp_udp",
  billing_mode: "both",
  traffic_multiplier_milli: 1000,
  hops: [
    { position: 0, server_id: 11, server_name: "东京入口" },
    { position: 1, server_id: 12, server_name: "洛杉矶出口" },
  ],
};

const compactGrant = {
  id: 9,
  public_id: "grant_alice_tokyo",
  username: "alice",
  name: "东京到洛杉矶",
  description: "低延迟固定路线",
  route: ["东京入口", "洛杉矶出口"],
  state: "active",
  effective_state: "active",
  max_active_forwards: 2,
  active_forward_count: 0,
  per_forward_speed_mbps: 0,
  per_forward_connection_limit: 0,
  traffic_limit_bytes: 100 * 1024 ** 3,
  used_bytes: 10 * 1024 ** 3,
  expires_at: "2030-01-01T00:00:00Z",
};

describe("forwarding response compatibility", () => {
  it("accepts direct arrays and nested API envelopes", () => {
    expect(extractList([{ id: 1 }], "templates")).toEqual([{ id: 1 }]);
    expect(extractList({ templates: [{ id: 2 }] }, "templates")).toEqual([{ id: 2 }]);
    expect(extractList({ data: { templates: [{ id: 3 }] } }, "templates")).toEqual([{ id: 3 }]);
    expect(extractList({ data: [{ id: 4 }] }, "templates")).toEqual([{ id: 4 }]);
  });
});

describe("user forwarding workflow", () => {
  it("preflights and creates a TCP+UDP forward on one requested hop port", async () => {
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/user/tunnel-grants") return { data: { grants: [compactGrant] } } as T;
      if (path === "/api/user/forwards") return { forwards: [] } as T;
      if (path === "/api/user/nodes") return { nodes: [{ id: 42, node_name: "美国 Reality", protocol: "vless", enabled: true }] } as T;
      throw new Error(`unexpected GET ${path}`);
    });
    const post = vi.spyOn(api, "post").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/user/forwards/preflight") return { data: { result: { success: true, ready: true, entry_address: "edge.example.com", entry_port: 2033 } } } as T;
      if (path === "/api/user/forwards") return { data: { forward: { id: "forward_1", observed_state: "pending" } } } as T;
      throw new Error(`unexpected POST ${path}`);
    });
    render(<ForwardingManagement isAdmin={false} notify={vi.fn()} />);

    await screen.findByRole("tab", { name: /可用隧道/ });
    const createButton = screen.getByRole("button", { name: "创建转发" });
    await waitFor(() => expect(createButton).toBeEnabled());
    fireEvent.click(createButton);
    const dialog = screen.getByRole("dialog", { name: "创建用户转发" });
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText("东京到洛杉矶")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "下一步" }));
    expect(await screen.findByRole("combobox", { name: "最终目标节点" })).toHaveValue("42");
    expect(screen.getByRole("button", { name: /自定义公网目标/ })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "下一步" }));
    fireEvent.change(screen.getByRole("textbox", { name: "转发名称" }), { target: { value: "东京入口" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: /入口端口/ }), { target: { value: "2033" } });
    expect(screen.getByRole("combobox", { name: "网络类型" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "下一步" }));

    expect(await screen.findByText("转发预检通过")).toBeInTheDocument();
    expect(screen.getByText("edge.example.com:2033")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "确认创建" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/user/forwards", {
      grant_id: "grant_alice_tokyo",
      name: "东京入口",
      target: { type: "managed_node", node_id: 42 },
      network: "tcp_udp",
      requested_entry_port: 2033,
      source_port_ecmp_mode: "auto",
      source_cidrs: [],
    }, { idempotencyKey: expect.any(String) }));
  }, 15_000);

  it("creates a forward with custom public target", async () => {
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/user/tunnel-grants") return { data: { grants: [compactGrant] } } as T;
      if (path === "/api/user/forwards") return { forwards: [] } as T;
      if (path === "/api/user/nodes") return { nodes: [{ id: 42, node_name: "美国 Reality", protocol: "vless", enabled: true }] } as T;
      throw new Error(`unexpected GET ${path}`);
    });
    const post = vi.spyOn(api, "post").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/user/forwards/preflight") return { data: { result: { success: true, ready: true, entry_address: "edge.example.com", entry_port: 2033 } } } as T;
      if (path === "/api/user/forwards") return { data: { forward: { id: "forward_custom", observed_state: "pending" } } } as T;
      throw new Error(`unexpected POST ${path}`);
    });
    render(<ForwardingManagement isAdmin={false} notify={vi.fn()} />);

    await screen.findByRole("tab", { name: /可用隧道/ });
    const createButton = screen.getByRole("button", { name: "创建转发" });
    await waitFor(() => expect(createButton).toBeEnabled());
    fireEvent.click(createButton);

    fireEvent.click(screen.getByRole("button", { name: "下一步" }));
    const customTargetButton = screen.getByRole("button", { name: /自定义公网目标/ });
    expect(customTargetButton).toBeEnabled();
    fireEvent.click(customTargetButton);

    const hostInput = await screen.findByRole("textbox", { name: "目标主机" });
    const portInput = screen.getByRole("spinbutton", { name: "目标端口" });
    fireEvent.change(hostInput, { target: { value: "198.51.100.24" } });
    fireEvent.change(portInput, { target: { value: "8443" } });

    fireEvent.click(screen.getByRole("button", { name: "下一步" }));
    fireEvent.change(screen.getByRole("textbox", { name: "转发名称" }), { target: { value: "公网转发入口" } });
    fireEvent.click(screen.getByRole("button", { name: "下一步" }));

    expect(await screen.findByText("转发预检通过")).toBeInTheDocument();
    expect(screen.getByText(/自定义公网目标/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "确认创建" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/user/forwards", {
      grant_id: "grant_alice_tokyo",
      name: "公网转发入口",
      target: { type: "custom", host: "198.51.100.24", port: 8443 },
      network: "tcp_udp",
      requested_entry_port: 0,
      source_port_ecmp_mode: "auto",
      source_cidrs: [],
    }, { idempotencyKey: expect.any(String) }));
  }, 15_000);

  it("renders the compact forward DTO returned by the user API", async () => {
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/user/tunnel-grants") return { grants: [compactGrant] } as T;
      if (path === "/api/user/forwards") return { forwards: [{
        id: "forward_tokyo",
        name: "游戏入口",
        grant_id: "grant_alice_tokyo",
        target_node_id: 42,
        target_name: "美国 Reality",
        network: "tcp_udp",
        entry_host: "edge.example.com",
        entry_port: 39888,
        desired_state: "active",
        observed_state: "active",
        route: ["东京入口", "洛杉矶出口"],
      }] } as T;
      if (path === "/api/user/nodes") return { nodes: [] } as T;
      throw new Error(`unexpected GET ${path}`);
    });
    render(<ForwardingManagement isAdmin={false} notify={vi.fn()} />);

    expect(await screen.findByText("游戏入口")).toBeInTheDocument();
    expect(screen.getByText("edge.example.com:39888")).toBeInTheDocument();
    expect(screen.getByText("美国 Reality")).toBeInTheDocument();
    expect(screen.getByTitle("东京入口")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "复制 游戏入口 入口" })).not.toBeDisabled();
  });
});

describe("administrator tunnel composition", () => {
  it("only offers custom-mode users when creating a tunnel grant", async () => {
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates") return { templates: [tunnel] } as T;
      if (path === "/api/admin/remote-servers") return { servers: [] } as T;
      if (path === "/api/admin/users") return { users: [
        { username: "package-user", nickname: "套餐用户", role: "user", authorization_mode: "package", package_id: 2 },
        { username: "custom-user", nickname: "自定义用户", role: "user", authorization_mode: "custom" },
        { username: "admin", nickname: "管理员", role: "admin", authorization_mode: "custom" },
      ] } as T;
      if (path === "/api/admin/forwards") return { forwards: [] } as T;
      if (path.endsWith("/tunnel-grants")) return { grants: [] } as T;
      throw new Error(`unexpected GET ${path}`);
    });
    render(<ForwardingManagement isAdmin notify={vi.fn()} />);

    expect(await screen.findByText("不限制")).toBeInTheDocument();
    expect(screen.queryByText("0/不限 条转发")).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("tab", { name: /用户授权/ }));
    fireEvent.click(screen.getByRole("button", { name: "新增授权" }));
    const userSelect = screen.getByRole("combobox", { name: "授权用户" });

    expect(userSelect).toHaveValue("custom-user");
    expect(screen.getByRole("option", { name: /自定义用户/ })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /套餐用户/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /管理员/ })).not.toBeInTheDocument();
  });

  it("keeps successful admin data usable when one user's grants fail", async () => {
    const bobGrant = { ...compactGrant, id: 10, public_id: "grant_bob_tokyo", username: "bob" };
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates") return { templates: [tunnel] } as T;
      if (path === "/api/admin/remote-servers") return { servers: [
        { id: 11, name: "东京入口", status: "online", ws_connected: true, is_federated: false },
      ] } as T;
      if (path === "/api/admin/users") return { users: [
        { username: "alice", nickname: "Alice", role: "user" },
        { username: "bob", nickname: "Bob", role: "user" },
      ] } as T;
      if (path === "/api/admin/forwards") return { forwards: [{
        id: "forward_bob",
        username: "bob",
        name: "Bob 游戏转发",
        grant_id: "grant_bob_tokyo",
        observed_state: "active",
      }] } as T;
      if (path === "/api/admin/users/alice/tunnel-grants") throw new Error("Alice 授权接口暂不可用");
      if (path === "/api/admin/users/bob/tunnel-grants") return { grants: [bobGrant] } as T;
      throw new Error(`unexpected GET ${path}`);
    });
    render(<ForwardingManagement isAdmin notify={vi.fn()} />);

    expect(await screen.findByText("东京到洛杉矶")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /用户授权/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("用户授权：alice 加载失败");
    expect(screen.getByText("bob")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "新增授权" }));
    expect(screen.getByRole("dialog", { name: "新增隧道授权" })).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("dialog", { name: "新增隧道授权" })).getByRole("button", { name: "取消" }));

    fireEvent.click(screen.getByRole("tab", { name: /全部转发/ }));
    expect(screen.getByText("Bob 游戏转发")).toBeInTheDocument();
  });

  it("preflights and submits the explicitly ordered managed servers", async () => {
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates") return { data: { templates: [] } } as T;
      if (path === "/api/admin/remote-servers") return { servers: [
        { id: 11, name: "东京入口", status: "online", ws_connected: true, is_federated: false },
        { id: 12, name: "洛杉矶出口", status: "online", ws_connected: true, is_federated: false },
      ] } as T;
      if (path === "/api/admin/users") return { users: [] } as T;
      if (path === "/api/admin/forwards") return { data: { forwards: [] } } as T;
      throw new Error(`unexpected GET ${path}`);
    });
    const post = vi.spyOn(api, "post").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates/preflight") return { preflight: { success: true, ready: true } } as T;
      if (path === "/api/admin/tunnel-templates") return { template: { id: 1 } } as T;
      throw new Error(`unexpected POST ${path}`);
    });
    render(<ForwardingManagement isAdmin notify={vi.fn()} />);

    await screen.findByText("暂无隧道模板");
    fireEvent.click(screen.getByRole("button", { name: "创建第一条隧道" }));
    fireEvent.change(screen.getByRole("textbox", { name: "隧道名称" }), { target: { value: "东京反向链路" } });
    fireEvent.click(screen.getByRole("button", { name: "加入路线" }));
    fireEvent.click(screen.getByRole("button", { name: "加入路线" }));
    fireEvent.click(screen.getByRole("button", { name: "上移 洛杉矶出口" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: /端口范围起点/ }), { target: { value: "2033" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: /端口范围终点/ }), { target: { value: "2033" } });
    const templateBilling = within(screen.getByRole("dialog", { name: "创建隧道模板" })).getByRole("combobox", { name: "计费方向" });
    expect(Array.from(templateBilling.querySelectorAll("option"), (option) => option.textContent)).toEqual([
      "双向",
      "仅算上行",
      "仅算下行",
    ]);
    fireEvent.change(templateBilling, { target: { value: "upload" } });
    fireEvent.click(screen.getByRole("button", { name: "预检路线" }));

    expect(await screen.findByText("路线预检通过")).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("dialog", { name: "创建隧道模板" })).getByRole("button", { name: "创建隧道" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/tunnel-templates", expect.objectContaining({
      name: "东京反向链路",
      billing_mode: "upload",
      port_range_start: 2033,
      port_range_end: 2033,
      server_ids: [12, 11],
    }), { idempotencyKey: expect.any(String) }));
    const createBody = post.mock.calls.find(([path]) => path === "/api/admin/tunnel-templates")?.[1] as Record<string, unknown>;
    expect(createBody).not.toHaveProperty("network");
    expect(createBody).not.toHaveProperty("allow_custom_public_target");
  });

  it("allows editing tunnel port range starting from 1 and submits the new range", async () => {
    const editableTunnel = { ...tunnel, port_range_start: 1024, port_range_end: 65535, version: 1 };
    const put = vi.spyOn(api, "put").mockResolvedValue({ success: true, tunnel: { ...editableTunnel, port_range_start: 1, port_range_end: 65535 } });
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates") return { tunnels: [editableTunnel] } as T;
      if (path === "/api/admin/remote-servers") return { servers: [
        { id: 11, name: "东京入口", status: "online", ws_connected: true, is_federated: false },
        { id: 12, name: "洛杉矶出口", status: "online", ws_connected: true, is_federated: false },
      ] } as T;
      if (path === "/api/admin/users") return { users: [] } as T;
      if (path === "/api/admin/forwards") return { forwards: [] } as T;
      return {} as T;
    });
    render(<ForwardingManagement isAdmin notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: `编辑 ${editableTunnel.name}` }));
    const dialog = screen.getByRole("dialog", { name: "编辑隧道模板" });
    const saveBtn = within(dialog).getByRole("button", { name: "保存修改" });
    expect(saveBtn).toBeDisabled();
    fireEvent.change(within(dialog).getByRole("spinbutton", { name: /端口范围起点/ }), { target: { value: "1" } });
    fireEvent.change(within(dialog).getByRole("spinbutton", { name: /端口范围终点/ }), { target: { value: "65535" } });

    expect(within(dialog).getByRole("button", { name: "预检路线" })).not.toBeDisabled();
    expect(saveBtn).not.toBeDisabled();
    fireEvent.click(saveBtn);

    await waitFor(() => expect(put).toHaveBeenCalledWith(
      `/api/admin/tunnel-templates/${editableTunnel.public_id}`,
      expect.objectContaining({ port_range_start: 1, port_range_end: 65535 }),
      { idempotencyKey: expect.any(String) },
    ));
  });

  it("switches an existing single tunnel to bidirectional on save", async () => {
    const put = vi.spyOn(api, "put").mockResolvedValue({ success: true });
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates") return { tunnels: [{ ...tunnel, version: 1 }] } as T;
      if (path === "/api/admin/remote-servers") return { servers: [
        { id: 11, name: "东京入口", status: "online", ws_connected: true, is_federated: false },
        { id: 12, name: "洛杉矶出口", status: "online", ws_connected: true, is_federated: false },
      ] } as T;
      if (path === "/api/admin/users") return { users: [] } as T;
      if (path === "/api/admin/forwards") return { forwards: [] } as T;
      return {} as T;
    });
    render(<ForwardingManagement isAdmin notify={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: `编辑 ${tunnel.name}` }));
    const dialog = screen.getByRole("dialog", { name: "编辑隧道模板" });
    const direction = within(dialog).getByRole("combobox", { name: "路线方向" });
    expect(direction).toBeEnabled();
    fireEvent.change(direction, { target: { value: "bidirectional" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "保存修改" }));
    await waitFor(() => expect(put).toHaveBeenCalledWith(
      `/api/admin/tunnel-templates/${tunnel.public_id}/direction`,
      { direction: "bidirectional" },
      { idempotencyKey: expect.any(String) },
    ));
  });

  it("keeps a single-server tunnel single-directional", async () => {
    const single = { ...tunnel, name: "DMIT入口", hops: [{ position: 0, server_id: 11, server_name: "东京入口" }], version: 1 };
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates") return { tunnels: [single] } as T;
      if (path === "/api/admin/remote-servers") return { servers: [
        { id: 11, name: "东京入口", status: "online", ws_connected: true, is_federated: false },
      ] } as T;
      if (path === "/api/admin/users") return { users: [] } as T;
      if (path === "/api/admin/forwards") return { forwards: [] } as T;
      return {} as T;
    });
    render(<ForwardingManagement isAdmin notify={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "编辑 DMIT入口" }));
    const dialog = screen.getByRole("dialog", { name: "编辑隧道模板" });
    const direction = within(dialog).getByRole("combobox", { name: "路线方向" }) as HTMLSelectElement;
    expect(direction.value).toBe("single");
    expect(direction.querySelector('option[value="bidirectional"]')).toBeDisabled();
    expect(within(dialog).getByText(/单跳隧道只能单向/)).toBeInTheDocument();
  });

  it("submits a per-forward speed limit while keeping connection limits disabled", async () => {
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates") return { templates: [tunnel] } as T;
      if (path === "/api/admin/remote-servers") return { servers: [] } as T;
      if (path === "/api/admin/users") return { users: [{ username: "alice", nickname: "Alice", role: "user" }] } as T;
      if (path === "/api/admin/forwards") return { forwards: [] } as T;
      if (path === "/api/admin/users/alice/tunnel-grants") return { grants: [] } as T;
      throw new Error(`unexpected GET ${path}`);
    });
    const post = vi.spyOn(api, "post").mockResolvedValue({ grant: { id: 1 } });
    render(<ForwardingManagement isAdmin notify={vi.fn()} />);

    fireEvent.click(await screen.findByRole("tab", { name: /用户授权/ }));
    fireEvent.click(screen.getByRole("button", { name: "新增授权" }));
    const dialog = screen.getByRole("dialog", { name: "新增隧道授权" });
    const speedLimit = within(dialog).getByRole("spinbutton", { name: /^每转发限速 Mbps/ });
    expect(speedLimit).toBeEnabled();
    expect(within(dialog).getByRole("spinbutton", { name: /^每转发连接数/ })).toBeDisabled();
    expect(within(dialog).getAllByText("当前节点组件暂不支持")).toHaveLength(1);
    expect(within(dialog).getByText(/可配置每条转发的独立限速/)).toBeInTheDocument();
    const billing = within(dialog).getByRole("combobox", { name: "计费方向" });
    expect(billing).toHaveValue("both");
    expect(Array.from(billing.querySelectorAll("option"), (option) => option.textContent)).toEqual([
      "双向",
      "仅算上行",
      "仅算下行",
    ]);
    expect(within(dialog).queryByText("继承隧道")).not.toBeInTheDocument();
    fireEvent.change(speedLimit, { target: { value: "35" } });
    fireEvent.change(billing, { target: { value: "upload" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "保存授权" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/users/alice/tunnel-grants", expect.objectContaining({
      per_forward_speed_mbps: 35,
      per_forward_connection_limit: 0,
      billing_mode_override: "upload",
    }), { idempotencyKey: expect.any(String) }));
    const grantBody = post.mock.calls.find(([path]) => path === "/api/admin/users/alice/tunnel-grants")?.[1] as Record<string, unknown>;
    expect(grantBody).not.toHaveProperty("reset_policy");
    expect(grantBody).not.toHaveProperty("allow_manual_entry_port");
  });

  it("materializes a legacy null billing mode from its linked tunnel", async () => {
    const legacyGrant = {
      ...compactGrant,
      tunnel_id: 7,
      billing_mode_override: null,
      version: 3,
    };
    const uploadTunnel = { ...tunnel, billing_mode: "upload" };
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates") return { templates: [uploadTunnel] } as T;
      if (path === "/api/admin/remote-servers") return { servers: [] } as T;
      if (path === "/api/admin/users") return { users: [{ username: "alice", nickname: "Alice", role: "user" }] } as T;
      if (path === "/api/admin/forwards") return { forwards: [] } as T;
      if (path === "/api/admin/users/alice/tunnel-grants") return { grants: [legacyGrant] } as T;
      throw new Error(`unexpected GET ${path}`);
    });
    const put = vi.spyOn(api, "put").mockResolvedValue({ grant: legacyGrant });
    render(<ForwardingManagement isAdmin notify={vi.fn()} />);

    expect(await screen.findByText("仅算上行")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("tab", { name: /用户授权/ }));
    fireEvent.click(await screen.findByRole("button", { name: "编辑 alice 的隧道授权" }));
    const dialog = screen.getByRole("dialog", { name: "编辑隧道授权" });
    expect(within(dialog).getByRole("combobox", { name: "计费方向" })).toHaveValue("upload");
    fireEvent.click(within(dialog).getByRole("button", { name: "保存授权" }));

    await waitFor(() => expect(put).toHaveBeenCalledWith(
      "/api/admin/users/alice/tunnel-grants/grant_alice_tokyo",
      expect.objectContaining({ billing_mode_override: "upload", version: 3 }),
      { idempotencyKey: expect.any(String) },
    ));
  });

  it("creates bidirectional tunnel templates with the same name when bidirectional mode is selected", async () => {
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates") return { templates: [] } as T;
      if (path === "/api/admin/remote-servers") return { servers: [
        { id: 11, name: "东京入口", status: "online", ws_connected: true, is_federated: false },
        { id: 12, name: "洛杉矶出口", status: "online", ws_connected: true, is_federated: false },
      ] } as T;
      if (path === "/api/admin/users") return { users: [] } as T;
      if (path === "/api/admin/forwards") return { forwards: [] } as T;
      throw new Error(`unexpected GET ${path}`);
    });
    const post = vi.spyOn(api, "post").mockImplementation(async <T,>(path: string, body: unknown): Promise<T> => {
      if (path === "/api/admin/tunnel-templates/preflight") return { preflight: { success: true, ready: true } } as T;
      if (path === "/api/admin/tunnel-templates") return { tunnel: { ...tunnel, name: (body as { name: string }).name } } as T;
      throw new Error(`unexpected POST ${path}`);
    });
    render(<ForwardingManagement isAdmin notify={vi.fn()} />);

    await screen.findByText("暂无隧道模板");
    fireEvent.click(screen.getByRole("button", { name: "创建第一条隧道" }));
    fireEvent.change(screen.getByRole("textbox", { name: "隧道名称" }), { target: { value: "hk-tw" } });
    fireEvent.click(screen.getByRole("button", { name: "加入路线" }));
    fireEvent.click(screen.getByRole("button", { name: "加入路线" }));

    const dialog = screen.getByRole("dialog", { name: "创建隧道模板" });
    const directionSelect = within(dialog).getByRole("combobox", { name: /路线方向/ });
    expect(directionSelect).toBeInTheDocument();
    fireEvent.change(directionSelect, { target: { value: "bidirectional" } });

    expect(within(dialog).queryByRole("textbox", { name: /反向模板名称预览/ })).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "预检路线" }));
    expect(await screen.findByText("路线预检通过（正反双向均已验证可用）")).toBeInTheDocument();

    expect(post).toHaveBeenCalledWith("/api/admin/tunnel-templates/preflight", expect.objectContaining({
      name: "hk-tw",
      server_ids: [11, 12],
    }), { idempotencyKey: expect.any(String) });
    expect(post).toHaveBeenCalledWith("/api/admin/tunnel-templates/preflight", expect.objectContaining({
      name: "hk-tw",
      server_ids: [12, 11],
    }), { idempotencyKey: expect.any(String) });

    fireEvent.click(within(dialog).getByRole("button", { name: "创建隧道" }));
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith("/api/admin/tunnel-templates", expect.objectContaining({
        name: "hk-tw",
        server_ids: [11, 12],
      }), { idempotencyKey: expect.any(String) });
      expect(post).toHaveBeenCalledWith("/api/admin/tunnel-templates", expect.objectContaining({
        name: "hk-tw",
        server_ids: [12, 11],
      }), { idempotencyKey: expect.any(String) });
    });
  });

  it("disables bidirectional mode until two servers are added", async () => {
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates") return { templates: [] } as T;
      if (path === "/api/admin/remote-servers") return { servers: [
        { id: 11, name: "东京入口", status: "online", ws_connected: true, is_federated: false },
        { id: 12, name: "洛杉矶出口", status: "online", ws_connected: true, is_federated: false },
      ] } as T;
      if (path === "/api/admin/users") return { users: [] } as T;
      if (path === "/api/admin/forwards") return { forwards: [] } as T;
      throw new Error(`unexpected GET ${path}`);
    });

    render(<ForwardingManagement isAdmin notify={vi.fn()} />);
    await screen.findByText("暂无隧道模板");
    fireEvent.click(screen.getByRole("button", { name: "创建第一条隧道" }));

    const dialog = screen.getByRole("dialog", { name: "创建隧道模板" });
    const directionSelect = within(dialog).getByRole("combobox", { name: /路线方向/ });

    // Bidirectional is disabled with fewer than two servers
    expect(directionSelect.querySelector('option[value="bidirectional"]')).toBeDisabled();
    expect(within(dialog).getByText(/单跳隧道只能单向/)).toBeInTheDocument();

    // Add only 1 server -> still disabled
    fireEvent.click(screen.getByRole("button", { name: "加入路线" }));
    expect(directionSelect.querySelector('option[value="bidirectional"]')).toBeDisabled();

    // Add 2nd server -> bidirectional selectable
    fireEvent.change(screen.getByRole("textbox", { name: "隧道名称" }), { target: { value: "东京-洛杉矶" } });
    fireEvent.click(screen.getByRole("button", { name: "加入路线" }));
    expect(directionSelect.querySelector('option[value="bidirectional"]')).toBeEnabled();
    fireEvent.change(directionSelect, { target: { value: "bidirectional" } });
    expect(directionSelect).toHaveValue("bidirectional");
    expect(within(dialog).getByText(/将同时创建正向与反向两条独立隧道模板（共用相同名称）/)).toBeInTheDocument();
  });

  it("merges bidirectional mirror templates into a single row with bidirectional indicator and synchronized actions", async () => {
    const notify = vi.fn();
    const forwardTemplate = {
      id: 201,
      public_id: "tun_tw_hk",
      name: "港台",
      state: "active",
      billing_mode: "both" as const,
      traffic_multiplier_milli: 1000,
      port_range_start: 1024,
      port_range_end: 65535,
      version: 1,
      hops: [
        { position: 0, server_id: 11, server_name: "Bestvm TW" },
        { position: 1, server_id: 12, server_name: "Bestvm HK" },
      ],
    };
    const reverseTemplate = {
      id: 202,
      public_id: "tun_hk_tw",
      name: "港台",
      state: "active",
      billing_mode: "both" as const,
      traffic_multiplier_milli: 1000,
      port_range_start: 1024,
      port_range_end: 65535,
      version: 1,
      hops: [
        { position: 0, server_id: 12, server_name: "Bestvm HK" },
        { position: 1, server_id: 11, server_name: "Bestvm TW" },
      ],
    };

    // Test pure grouping logic first
    const groups = groupTunnelTemplates([forwardTemplate, reverseTemplate]);
    expect(groups).toHaveLength(1);
    expect(groups[0].name).toBe("港台");
    expect(groups[0].isBidirectional).toBe(true);
    expect(groups[0].templates).toHaveLength(2);

    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates") return { templates: [forwardTemplate, reverseTemplate] } as T;
      if (path === "/api/admin/remote-servers") return { servers: [
        { id: 11, name: "Bestvm TW", status: "online", ws_connected: true, is_federated: false },
        { id: 12, name: "Bestvm HK", status: "online", ws_connected: true, is_federated: false },
      ] } as T;
      if (path === "/api/admin/users") return { users: [] } as T;
      if (path === "/api/admin/forwards") return { forwards: [] } as T;
      if (path.endsWith("/delete-impact")) return { impact: {
        templates: [{ name: "港台" }, { name: "港台", partner: true }],
        forwards: [{ name: "bestvmhk-tw", username: "alice" }],
        grants: [{ username: "alice", source_type: "package" }],
        packages: [{ name: "港台套餐", remaining_grants: 0 }],
      } } as T;
      throw new Error(`unexpected GET ${path}`);
    });

    const put = vi.spyOn(api, "put").mockResolvedValue({});
    const del = vi.spyOn(api, "delete").mockResolvedValue({});

    render(<ForwardingManagement isAdmin notify={notify} />);

    // Tab count should be 1, not 2
    const templateTab = await screen.findByRole("tab", { name: /隧道模板/ });
    expect(templateTab).toHaveTextContent("1");

    // Table should have only 1 row for 港台
    const tableRows = screen.getAllByRole("row");
    // Row 0 is header, Row 1 is data row
    expect(tableRows).toHaveLength(2);

    expect(screen.getByText("港台")).toBeInTheDocument();
    expect(screen.getAllByText("双向")).toHaveLength(2); // One for badge, one for billing mode
    expect(screen.queryByText(/2 跳 · 双向 · TCP \+ UDP/)).not.toBeInTheDocument();

    // Verify duplicate emergency button (Zap) is removed, leaving only pause/resume, edit, and delete
    expect(screen.queryByRole("button", { name: /紧急停用/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "编辑 港台" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "停止 港台 新建" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "删除 港台" })).toBeInTheDocument();

    // Test Edit opens prefilled dialog and updates BOTH mirror templates
    fireEvent.click(screen.getByRole("button", { name: "编辑 港台" }));
    const editDialog = await screen.findByRole("dialog", { name: "编辑双向隧道" });
    expect(editDialog).toBeInTheDocument();
    const nameInput = within(editDialog).getByRole("textbox", { name: "隧道名称" });
    expect(nameInput).toHaveValue("港台");

    fireEvent.change(nameInput, { target: { value: "港台专线" } });
    fireEvent.change(within(editDialog).getByRole("spinbutton", { name: "流量倍率" }), { target: { value: "1.5" } });
    fireEvent.click(within(editDialog).getByRole("button", { name: "保存修改" }));

    await waitFor(() => {
      expect(put).toHaveBeenCalledWith(
        "/api/admin/tunnel-templates/tun_tw_hk",
        expect.objectContaining({
          name: "港台专线",
          traffic_multiplier_milli: 1500,
          server_ids: [11, 12],
          version: 1,
        }),
        { idempotencyKey: expect.any(String) },
      );
      expect(put).toHaveBeenCalledWith(
        "/api/admin/tunnel-templates/tun_hk_tw",
        expect.objectContaining({
          name: "港台专线",
          traffic_multiplier_milli: 1500,
          server_ids: [12, 11],
          version: 1,
        }),
        { idempotencyKey: expect.any(String) },
      );
      expect(notify).toHaveBeenCalledWith("双向隧道已更新");
    });

    // Test Pause (停止新建) triggers state update on BOTH templates
    const pauseButton = screen.getByRole("button", { name: "停止 港台 新建" });
    fireEvent.click(pauseButton);

    await waitFor(() => {
      expect(put).toHaveBeenCalledWith(
        "/api/admin/tunnel-templates/tun_tw_hk/state",
        { state: "draining", version: 1 },
        { idempotencyKey: expect.any(String) },
      );
      expect(put).toHaveBeenCalledWith(
        "/api/admin/tunnel-templates/tun_hk_tw/state",
        { state: "draining", version: 1 },
        { idempotencyKey: expect.any(String) },
      );
      expect(notify).toHaveBeenCalledWith("双向隧道已停止新建");
    });

    // Test Delete triggers bidirectional confirmation and deletes BOTH templates
    const deleteButton = screen.getByRole("button", { name: "删除 港台" });
    fireEvent.click(deleteButton);

    const confirmDialog = await screen.findByRole("dialog", { name: "删除双向隧道模板" });
    expect(confirmDialog).toBeInTheDocument();
    expect(within(confirmDialog).getByText(/将同时删除“港台”的正反两条隧道模板/)).toBeInTheDocument();
    expect(within(confirmDialog).getByText(/1 条转发将一并删除/)).toBeInTheDocument();
    expect(within(confirmDialog).getByText(/bestvmhk-tw/)).toBeInTheDocument();
    expect(within(confirmDialog).getByText(/1 份用户分配（alice）将一并撤销/)).toBeInTheDocument();
    expect(within(confirmDialog).getByText(/港台套餐.*转发授权将清空，套餐保留/)).toBeInTheDocument();

    fireEvent.click(within(confirmDialog).getByRole("button", { name: "确认删除" }));

    await waitFor(() => {
      // One cascade call: backend removes partner, forwards, grants, package refs.
      expect(del).toHaveBeenCalledTimes(1);
      expect(del).toHaveBeenCalledWith(
        "/api/admin/tunnel-templates/tun_tw_hk",
        undefined,
        { idempotencyKey: expect.any(String) },
      );
      expect(notify).toHaveBeenCalledWith("双向隧道模板已删除");
    });
  });

  it("allows administrator to directly create personal forwards with auto-provisioned tunnel grant", async () => {
    const notify = vi.fn();
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates") return { templates: [tunnel] } as T;
      if (path === "/api/admin/remote-servers") return { servers: [
        { id: 11, name: "东京入口", status: "online", ws_connected: true, is_federated: false },
        { id: 12, name: "洛杉矶出口", status: "online", ws_connected: true, is_federated: false },
      ] } as T;
      if (path === "/api/admin/users") return { users: [{ username: "admin", nickname: "管理员", role: "admin" }] } as T;
      if (path === "/api/admin/forwards") return { forwards: [] } as T;
      if (path === "/api/admin/users/admin/tunnel-grants") return { grants: [] } as T;
      if (path === "/api/user/nodes") return { nodes: [{ id: 42, node_name: "东京 Reality", protocol: "vless", enabled: true }] } as T;
      throw new Error(`unexpected GET ${path}`);
    });

    const post = vi.spyOn(api, "post").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/users/admin/tunnel-grants") {
        return {
          grant: {
            id: 99,
            public_id: "grant_admin_tokyo",
            username: "admin",
            tunnel_id: 7,
            enabled: true,
            state: "active",
            starts_at: "2026-01-01T00:00:00Z",
          },
        } as T;
      }
      if (path === "/api/user/forwards/preflight") {
        return { data: { result: { success: true, ready: true, entry_address: "tokyo.example.com", entry_port: 2022 } } } as T;
      }
      if (path === "/api/user/forwards") {
        return { data: { forward: { id: "fwd_admin_1", name: "管理员东京转发", observed_state: "active", username: "admin" } } } as T;
      }
      throw new Error(`unexpected POST ${path}`);
    });

    render(<ForwardingManagement isAdmin currentUsername="admin" notify={notify} />);

    // Verify tabs include "我的转发"
    expect(await screen.findByRole("tab", { name: /我的转发/ })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /全部转发/ })).toBeInTheDocument();

    // Click "创建转发" in PageHeader
    const createForwardButton = screen.getByRole("button", { name: "创建转发" });
    fireEvent.click(createForwardButton);

    // Admin has default access to all tunnels without needing auto-grant API calls
    expect(post).not.toHaveBeenCalledWith(
      "/api/admin/users/admin/tunnel-grants",
      expect.anything(),
      expect.anything(),
    );

    // Dialog opens with active tunnels available
    const dialog = await screen.findByRole("dialog", { name: "创建用户转发" });
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText("东京到洛杉矶")).toBeInTheDocument();

    // Step 1: Click next
    fireEvent.click(screen.getByRole("button", { name: "下一步" }));

    // Step 2: Target node selected
    expect(await screen.findByRole("combobox", { name: "最终目标节点" })).toHaveValue("42");
    fireEvent.click(screen.getByRole("button", { name: "下一步" }));

    // Step 3: Fill forward settings
    fireEvent.change(screen.getByRole("textbox", { name: "转发名称" }), { target: { value: "管理员东京转发" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: /入口端口/ }), { target: { value: "2022" } });
    fireEvent.click(screen.getByRole("button", { name: "下一步" }));

    // Step 4: Confirm creation
    expect(await screen.findByText("转发预检通过")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "确认创建" }));

    await waitFor(() => {
      expect(post).toHaveBeenCalledWith("/api/user/forwards", {
        grant_id: "admin_auto_tunnel_tokyo_us",
        name: "管理员东京转发",
        target: { type: "managed_node", node_id: 42 },
        network: "tcp_udp",
        requested_entry_port: 2022,
        source_port_ecmp_mode: "auto",
        source_cidrs: [],
      }, { idempotencyKey: expect.any(String) });
      expect(notify).toHaveBeenCalledWith("转发创建任务已提交");
    });
  });

  it("supports server cascading filter, auto-detecting server from direct node selection, and keyword search in wizard step 2", async () => {
    const notify = vi.fn();
    const testNodes = [
      { id: 42, node_name: "东京 Reality", protocol: "vless", enabled: true, original_server: "Bestvm JP" },
      { id: 43, node_name: "香港 Hysteria", protocol: "hysteria2", enabled: true, original_server: "Bestvm HK" },
      { id: 44, node_name: "台湾 Shadowsocks", protocol: "shadowsocks", enabled: true, original_server: "Bestvm TW" },
    ];

    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates") return { templates: [tunnel] } as T;
      if (path === "/api/admin/remote-servers") return { servers: [
        { id: 11, name: "东京入口", status: "online", ws_connected: true, is_federated: false },
        { id: 12, name: "洛杉矶出口", status: "online", ws_connected: true, is_federated: false },
      ] } as T;
      if (path === "/api/admin/users") return { users: [{ username: "admin", nickname: "管理员", role: "admin" }] } as T;
      if (path === "/api/admin/forwards") return { forwards: [] } as T;
      if (path === "/api/admin/users/admin/tunnel-grants") return { grants: [
        { id: 99, public_id: "grant_admin_tokyo", username: "admin", tunnel_id: 7, enabled: true, state: "active" },
      ] } as T;
      if (path === "/api/user/nodes") return { nodes: testNodes } as T;
      throw new Error(`unexpected GET ${path}`);
    });

    render(<ForwardingManagement isAdmin currentUsername="admin" notify={notify} />);

    // Click "创建转发"
    fireEvent.click(await screen.findByRole("button", { name: "创建转发" }));
    const dialog = await screen.findByRole("dialog", { name: "创建用户转发" });
    expect(dialog).toBeInTheDocument();

    // Step 1 -> Next to Step 2
    fireEvent.click(within(dialog).getByRole("button", { name: "下一步" }));

    const serverSelect = await screen.findByRole("combobox", { name: "目标服务器" });
    const nodeSelect = screen.getByRole("combobox", { name: "最终目标节点" });
    const searchInput = screen.getByRole("textbox", { name: "节点预筛选" });

    // Initial state: serverSelect is empty (all servers), nodeSelect has 3 options, default is 42 (Bestvm JP)
    expect(serverSelect).toHaveValue("");
    expect(within(nodeSelect).getAllByRole("option")).toHaveLength(3);
    expect(nodeSelect).toHaveValue("42");

    // 1. 先选服务器，再选节点：选择 "Bestvm HK"
    fireEvent.change(serverSelect, { target: { value: "Bestvm HK" } });
    expect(serverSelect).toHaveValue("Bestvm HK");
    // Node options should now only be Hong Kong node
    const hkOptions = within(nodeSelect).getAllByRole("option");
    expect(hkOptions).toHaveLength(1);
    expect(hkOptions[0]).toHaveTextContent("香港 Hysteria");
    // Selected node should auto-update to node 43
    expect(nodeSelect).toHaveValue("43");

    // 2. 直接选节点自动带出服务器：
    // First reset server to all
    fireEvent.change(serverSelect, { target: { value: "" } });
    expect(within(nodeSelect).getAllByRole("option")).toHaveLength(3);
    // User directly chooses Taiwan node (id: 44)
    fireEvent.change(nodeSelect, { target: { value: "44" } });
    expect(nodeSelect).toHaveValue("44");
    // Server select should automatically update to "Bestvm TW"
    expect(serverSelect).toHaveValue("Bestvm TW");

    // 3. 节点可以输入名字预筛选：
    // Reset server filter
    fireEvent.change(serverSelect, { target: { value: "" } });
    expect(within(nodeSelect).getAllByRole("option")).toHaveLength(3);

    // Type "Reality" into search
    fireEvent.change(searchInput, { target: { value: "Reality" } });
    const searchOptions = within(nodeSelect).getAllByRole("option");
    expect(searchOptions).toHaveLength(1);
    expect(searchOptions[0]).toHaveTextContent("东京 Reality");
    expect(nodeSelect).toHaveValue("42");

    // Clear search using clear button
    const clearButton = screen.getByRole("button", { name: "清空搜索" });
    fireEvent.click(clearButton);
    expect(searchInput).toHaveValue("");
    expect(within(nodeSelect).getAllByRole("option")).toHaveLength(3);

    // 4. 实时流量走向动效图与拓扑诊断：
    const flowVisualizer = screen.getByLabelText("流量走向动效图");
    expect(flowVisualizer).toBeInTheDocument();
    expect(within(flowVisualizer).getByText("实时流量走向模拟")).toBeInTheDocument();
    expect(within(flowVisualizer).getByText("客户端")).toBeInTheDocument();
    expect(within(flowVisualizer).getByText("目标网站")).toBeInTheDocument();

    // Tunnel is "东京到洛杉矶" (Entry: 东京入口, Exit: 洛杉矶出口)
    // When node is 42 (original_server: "Bestvm JP"): cross-network
    expect(within(flowVisualizer).getByText("跨区网络交付")).toBeInTheDocument();
  });

  it("visualizes traffic flow and warns on loopback or highlights local handover", async () => {
    const notify = vi.fn();
    const testNodes = [
      { id: 101, node_name: "东京出口节点", protocol: "vless", enabled: true, original_server: "东京入口" },
      { id: 102, node_name: "洛杉矶直连节点", protocol: "trojan", enabled: true, original_server: "洛杉矶出口" },
    ];

    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates") return { templates: [tunnel] } as T;
      if (path === "/api/admin/remote-servers") return { servers: [
        { id: 11, name: "东京入口", status: "online", ws_connected: true, is_federated: false },
        { id: 12, name: "洛杉矶出口", status: "online", ws_connected: true, is_federated: false },
      ] } as T;
      if (path === "/api/admin/users") return { users: [{ username: "admin", nickname: "管理员", role: "admin" }] } as T;
      if (path === "/api/admin/forwards") return { forwards: [] } as T;
      if (path === "/api/admin/users/admin/tunnel-grants") return { grants: [
        { id: 99, public_id: "grant_admin_tokyo", username: "admin", tunnel_id: 7, enabled: true, state: "active" },
      ] } as T;
      if (path === "/api/user/nodes") return { nodes: testNodes } as T;
      throw new Error(`unexpected GET ${path}`);
    });

    render(<ForwardingManagement isAdmin currentUsername="admin" notify={notify} />);

    // Open wizard to Step 2
    fireEvent.click(await screen.findByRole("button", { name: "创建转发" }));
    const dialog = await screen.findByRole("dialog", { name: "创建用户转发" });
    fireEvent.click(within(dialog).getByRole("button", { name: "下一步" }));

    const nodeSelect = await screen.findByRole("combobox", { name: "最终目标节点" });
    const flowVisualizer = screen.getByLabelText("流量走向动效图");

    // Case 1: Node 101 has server "东京入口".
    // Tunnel is 东京入口 -> 洛杉矶出口. Exit is 洛杉矶出口, Target is 东京入口 => LOOPBACK!
    expect(nodeSelect).toHaveValue("101");
    expect(within(flowVisualizer).getByText("⚠️ 绕路折返 (建议反向)")).toBeInTheDocument();
    expect(within(flowVisualizer).getByText(/产生额外跨区延迟/)).toBeInTheDocument();

    // Case 2: Node 102 has server "洛杉矶出口".
    // Tunnel exit is 洛杉矶出口, Target is 洛杉矶出口 => LOCAL HANDOVER!
    fireEvent.change(nodeSelect, { target: { value: "102" } });
    expect(nodeSelect).toHaveValue("102");
    expect(within(flowVisualizer).getByText("✓ 同机直连 (极低延迟)")).toBeInTheDocument();
    expect(within(flowVisualizer).getByText(/零额外跨海开销/)).toBeInTheDocument();
  });

  it("resolves entry host and port from server hops when missing in raw forward rule and allows copying", async () => {
    const notify = vi.fn();
    const mockServers = [
      { id: 11, name: "东京入口", ip_address: "203.0.113.10", status: "online", ws_connected: true, is_federated: false },
      { id: 12, name: "洛杉矶出口", ip_address: "198.51.100.20", status: "online", ws_connected: true, is_federated: false },
    ];
    // A forward missing entry_host, but having hops with server_id = 11 and allocated_entry_port = 8888
    const rawForward = {
      id: 999,
      name: "tokyo-to-la-forward",
      username: "admin",
      tunnel_id: 7,
      observed_state: "active",
      allocated_entry_port: 8888,
      hops: [{ server_id: 11, position: 0, listen_port: 8888 }],
      target_host: "10.0.0.5",
      target_port: 443,
      traffic_used_bytes: 1024,
    };

    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates") return { templates: [tunnel] } as T;
      if (path === "/api/admin/remote-servers") return { servers: mockServers } as T;
      if (path === "/api/admin/users") return { users: [{ username: "admin", nickname: "管理员", role: "admin" }] } as T;
      if (path === "/api/admin/forwards") return { forwards: [rawForward] } as T;
      if (path === "/api/user/nodes") return { nodes: [] } as T;
      throw new Error(`unexpected GET ${path}`);
    });

    // Mock clipboard
    let written = "";
    Object.assign(navigator, {
      clipboard: {
        writeText: vi.fn(async (text: string) => {
          written = text;
        }),
      },
    });

    render(<ForwardingManagement isAdmin currentUsername="admin" notify={notify} />);

    // Switch to "我的转发" tab
    const myTab = await screen.findByRole("tab", { name: /我的转发/ });
    fireEvent.click(myTab);

    // Verify row displays the resolved entry IP and port
    expect(await screen.findByText("tokyo-to-la-forward")).toBeInTheDocument();
    expect(screen.getByText("203.0.113.10:8888")).toBeInTheDocument();
    // Grant placeholder such as "授权 ..." or "grt_..." should be hidden in tunnel column
    expect(screen.queryByText(/^授权/)).not.toBeInTheDocument();

    // Click the copy button
    const copyBtn = screen.getByRole("button", { name: "复制 tokyo-to-la-forward 入口" });
    expect(copyBtn).toBeEnabled();
    fireEvent.click(copyBtn);

    await waitFor(() => {
      expect(written).toBe("203.0.113.10:8888");
      expect(notify).toHaveBeenCalledWith("入口已复制：203.0.113.10:8888");
    });
  });

  it("allows editing forward rule name, target node and source cidrs", async () => {
    const notify = vi.fn();
    const rawForward = {
      id: "fwd_editable_1",
      name: "initial-forward-name",
      username: "admin",
      tunnel_id: 7,
      observed_state: "active",
      allocated_entry_port: 8888,
      target_node_id: 42,
      target_node_name: "日本落地",
      target_host: "10.0.0.5",
      target_port: 443,
      source_cidrs: ["1.1.1.1/32"],
    };

    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates") return { templates: [tunnel] } as T;
      if (path === "/api/admin/remote-servers") return { servers: [] } as T;
      if (path === "/api/admin/users") return { users: [{ username: "admin", nickname: "管理员", role: "admin" }] } as T;
      if (path === "/api/admin/forwards") return { forwards: [rawForward] } as T;
      if (path === "/api/user/nodes") return { nodes: [{ id: 42, node_name: "日本落地", protocol: "vless", enabled: true }, { id: 43, node_name: "美国落地", protocol: "vmess", enabled: true }] } as T;
      throw new Error(`unexpected GET ${path}`);
    });

    let putPayload: any = null;
    vi.spyOn(api, "put").mockImplementation(async <T,>(_path: string, body?: any): Promise<T> => {
      putPayload = body;
      return { success: true, forward: { ...rawForward, ...body } } as T;
    });

    render(<ForwardingManagement isAdmin currentUsername="admin" notify={notify} />);

    // Switch to "我的转发" tab
    const myTab = await screen.findByRole("tab", { name: /我的转发/ });
    fireEvent.click(myTab);

    expect(await screen.findByText("initial-forward-name")).toBeInTheDocument();

    // Click edit button
    const editBtn = screen.getByRole("button", { name: "编辑 initial-forward-name" });
    fireEvent.click(editBtn);

    // Dialog appears
    const dialog = await screen.findByRole("dialog", { name: "编辑转发 “initial-forward-name”" });
    expect(dialog).toBeInTheDocument();

    // Change forward name
    const nameInput = within(dialog).getByLabelText("转发名称");
    fireEvent.change(nameInput, { target: { value: "renamed-forward" } });

    // Change entry port
    const portInput = within(dialog).getByPlaceholderText("例如 2056");
    fireEvent.change(portInput, { target: { value: "9999" } });

    // Change target node
    const nodeSelect = within(dialog).getByRole("combobox", { name: "最终目标节点" });
    fireEvent.change(nodeSelect, { target: { value: "43" } });

    // Submit form
    const saveBtn = within(dialog).getByRole("button", { name: "保存修改" });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(putPayload).toEqual({
        name: "renamed-forward",
        requested_entry_port: 9999,
        target_node_id: 43,
        source_port_ecmp_mode: "auto",
        source_cidrs: ["1.1.1.1/32"],
      });
      expect(notify).toHaveBeenCalledWith("转发已更新");
    });
  });

  it("supports multi-tunnel batch granting in GrantDialog including bidirectional pair", async () => {
    const notify = vi.fn();
    const bidirectionalTunnels = [
      { id: 101, name: "港台隧道", state: "active", billing_mode: "both", hops: [{ server_id: 1, position: 1 }, { server_id: 2, position: 2 }] },
      { id: 102, name: "港台隧道", state: "active", billing_mode: "both", hops: [{ server_id: 2, position: 1 }, { server_id: 1, position: 2 }] },
      { id: 103, name: "东京单向", state: "active", billing_mode: "upload", hops: [{ server_id: 1, position: 1 }] },
    ];
    const remoteServers = [
      { id: 1, name: "Bestvm HK", status: "online" },
      { id: 2, name: "Bestvm TW", status: "online" },
    ];
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates") return { templates: bidirectionalTunnels } as T;
      if (path === "/api/admin/remote-servers") return { servers: remoteServers } as T;
      if (path === "/api/admin/users") return { users: [{ username: "bob", nickname: "Bob", role: "user" }] } as T;
      if (path === "/api/admin/forwards") return { forwards: [] } as T;
      if (path.endsWith("/tunnel-grants")) return { grants: [] } as T;
      throw new Error(`unexpected GET ${path}`);
    });

    const postSpy = vi.spyOn(api, "post").mockResolvedValue({ success: true });

    render(<ForwardingManagement isAdmin currentUsername="admin" notify={notify} />);

    // Switch to grants tab
    fireEvent.click(await screen.findByRole("tab", { name: /用户授权/ }));
    fireEvent.click(screen.getByRole("button", { name: "新增授权" }));

    const dialog = await screen.findByRole("dialog", { name: "新增隧道授权" });
    expect(dialog).toBeInTheDocument();

    // Select user bob
    const userSelect = within(dialog).getByRole("combobox", { name: "授权用户" });
    fireEvent.change(userSelect, { target: { value: "bob" } });

    // Bidirectional tunnel "港台隧道" should display once with "双向对称" badge
    expect(within(dialog).getByText("双向对称")).toBeInTheDocument();

    // Test quick search filter in tunnel selection
    const searchInput = within(dialog).getByRole("textbox", { name: "搜索隧道路线" });
    fireEvent.change(searchInput, { target: { value: "东京" } });
    expect(within(dialog).getByText(/东京单向/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/港台/)).not.toBeInTheDocument();
    fireEvent.change(searchInput, { target: { value: "" } });
    expect(within(dialog).getByText(/港台/)).toBeInTheDocument();

    // Click "全选所有"
    fireEvent.click(within(dialog).getByRole("button", { name: "全选所有" }));

    // Save grant
    fireEvent.click(within(dialog).getByRole("button", { name: "保存授权" }));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalled();
    });

    const grantPosts = postSpy.mock.calls
      .filter(([path]) => path === "/api/admin/users/bob/tunnel-grants")
      .map(([_, body]) => (body as { tunnel_id: string }).tunnel_id)
      .sort();

    // Must grant all 3 tunnel IDs (both directions 101, 102 of 港台隧道 + 103 东京单向)
    expect(grantPosts).toEqual(["101", "102", "103"]);
  });

  it("marks package-managed grants as 套餐隧道 and disallows editing from GrantPanel", async () => {
    const notify = vi.fn();
    const packageGrant = {
      id: "grant_pkg_1",
      username: "alice",
      tunnel_id: 101,
      name: "港台隧道",
      source_type: "package",
      enabled: true,
      state: "active",
      max_active_forwards: 5,
      per_forward_speed_mbps: 50,
      traffic_limit_bytes: 10 * 1024 ** 3,
    };
    const manualGrant = {
      id: "grant_man_2",
      username: "charlie",
      tunnel_id: 101,
      name: "港台隧道",
      source_type: "manual",
      enabled: true,
      state: "active",
      max_active_forwards: 2,
      per_forward_speed_mbps: 20,
      traffic_limit_bytes: 0,
    };

    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates") return { templates: [{ id: 101, name: "港台隧道", state: "active" }] } as T;
      if (path === "/api/admin/remote-servers") return { servers: [] } as T;
      if (path === "/api/admin/users") return { users: [
        { username: "alice", nickname: "Alice", role: "user" },
        { username: "charlie", nickname: "Charlie", role: "user" },
      ] } as T;
      if (path === "/api/admin/forwards") return { forwards: [] } as T;
      if (path === "/api/admin/users/alice/tunnel-grants") return { grants: [packageGrant] } as T;
      if (path === "/api/admin/users/charlie/tunnel-grants") return { grants: [manualGrant] } as T;
      throw new Error(`unexpected GET ${path}`);
    });

    render(<ForwardingManagement isAdmin currentUsername="admin" notify={notify} />);

    // Switch to grants tab
    fireEvent.click(await screen.findByRole("tab", { name: /用户授权/ }));

    // Verify package tunnel tag is rendered in table
    expect(await screen.findByText("套餐隧道 · 禁止从本处修改")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "编辑 alice 的隧道授权" })).not.toBeInTheDocument();

    // Manual grant row still has edit button
    expect(screen.getByRole("button", { name: "编辑 charlie 的隧道授权" })).toBeInTheDocument();

    // Filter by source: 套餐隧道
    const sourceSelect = screen.getByRole("combobox", { name: "授权来源筛选" });
    fireEvent.change(sourceSelect, { target: { value: "package" } });
    expect(screen.getByText("alice")).toBeInTheDocument();
    expect(screen.queryByText("charlie")).not.toBeInTheDocument();
  });

  it("groups bidirectional grants into one card and toggles direction with live flow animation updates", async () => {
    const singleTunnel = {
      id: 1,
      name: "单向路线",
      state: "active",
      network: "tcp_udp",
      hops: [
        { position: 0, server_id: 10, server_name: "Oracle SJC" },
        { position: 1, server_id: 11, server_name: "KMQANS KT" },
      ],
    };
    const bidiForwardTunnel = {
      id: 2,
      name: "港台",
      state: "active",
      network: "tcp_udp",
      hops: [
        { position: 0, server_id: 21, server_name: "Bestvm TW" },
        { position: 1, server_id: 22, server_name: "Bestvm HK" },
      ],
    };
    const bidiReverseTunnel = {
      id: 3,
      name: "港台",
      state: "active",
      network: "tcp_udp",
      hops: [
        { position: 0, server_id: 22, server_name: "Bestvm HK" },
        { position: 1, server_id: 21, server_name: "Bestvm TW" },
      ],
    };

    const grant1 = {
      id: 101,
      tunnel_id: 1,
      tunnel_name: "单向路线",
      state: "active",
      tunnel: singleTunnel,
    };
    const grant2 = {
      id: 102,
      tunnel_id: 2,
      tunnel_name: "港台",
      state: "active",
      tunnel: bidiForwardTunnel,
    };
    const grant3 = {
      id: 103,
      tunnel_id: 3,
      tunnel_name: "港台",
      state: "active",
      tunnel: bidiReverseTunnel,
    };

    const testGrants = [grant1, grant2, grant3] as unknown as TunnelGrant[];
    const testTemplates = [singleTunnel, bidiForwardTunnel, bidiReverseTunnel] as unknown as TunnelTemplate[];

    // 1. 测试 groupGrants 逻辑：3 个 grant 合并为 2 个 group
    const groups = groupGrants(testGrants, testTemplates);
    expect(groups).toHaveLength(2);
    expect(groups[0].name).toBe("单向路线");
    expect(groups[0].isBidirectional).toBe(false);

    expect(groups[1].name).toBe("港台");
    expect(groups[1].isBidirectional).toBe(true);
    expect(groups[1].forwardGrant.id).toBe(102);
    expect(groups[1].reverseGrant?.id).toBe(103);

    // 2. 测试 ForwardWizard 渲染：
    const testNodes = [
      { id: 201, node_name: "台湾节点", protocol: "vless", enabled: true, original_server: "Bestvm TW" },
      { id: 202, node_name: "香港节点", protocol: "trojan", enabled: true, original_server: "Bestvm HK" },
    ] as unknown as import("./types").NodeItem[];

    render(
      <ForwardWizard
        grants={testGrants}
        initialGrantID="102"
        nodes={testNodes}
        templates={testTemplates}
        onClose={vi.fn()}
        onComplete={vi.fn()}
      />
    );

    // Step 1: 验证双向隧道只显示一个卡片，且带有 "双向" 标签
    const bidiTag = screen.getByText("双向");
    expect(bidiTag).toBeInTheDocument();
    // 两个按钮卡片：单向路线 与 港台（不重复）
    const choiceButtons = screen.getAllByRole("button").filter((btn) => btn.className.includes("is-active") || btn.querySelector(".fm-route-line"));
    expect(choiceButtons).toHaveLength(2);

    // 进入 Step 2: 选择目标
    fireEvent.click(screen.getByRole("button", { name: /下一步/ }));

    // 验证出现正向和反向的滑块切换按钮
    const forwardBtn = screen.getByRole("button", { name: /正向/ });
    const reverseBtn = screen.getByRole("button", { name: /反向/ });
    expect(forwardBtn).toBeInTheDocument();
    expect(reverseBtn).toBeInTheDocument();
    expect(forwardBtn).toHaveClass("is-active");

    // 检查此时下方动图显示正向拓扑：入口为 Bestvm TW，出口为 Bestvm HK
    const flowViz = screen.getByLabelText("流量走向动效图");
    expect(flowViz).toBeInTheDocument();
    expect(within(flowViz).getByText("Bestvm TW")).toBeInTheDocument();
    expect(within(flowViz).getByText("入口 (第1跳)")).toBeInTheDocument();
    expect(within(flowViz).getByText("Bestvm HK")).toBeInTheDocument();
    expect(within(flowViz).getByText("出口 (第2跳)")).toBeInTheDocument();

    // 点击 "反向" 滑块
    fireEvent.click(reverseBtn);
    expect(reverseBtn).toHaveClass("is-active");
    expect(forwardBtn).not.toHaveClass("is-active");

    // 验证动图立即动态更新：入口翻转为 Bestvm HK，出口翻转为 Bestvm TW
    const hopEntries = within(flowViz).getAllByText(/第[12]跳/);
    expect(hopEntries).toHaveLength(2);
    // 第一跳对应的父级节点显示 Bestvm HK
    expect(hopEntries[0].closest(".fm-flow-node-meta")).toHaveTextContent("Bestvm HK");
    // 第二跳对应的父级节点显示 Bestvm TW
    expect(hopEntries[1].closest(".fm-flow-node-meta")).toHaveTextContent("Bestvm TW");
  });

  it("batch-deletes all selected manual tunnel grants with confirmation", async () => {
    const manualGrantA = {
      id: "grant_1",
      username: "alice",
      tunnel_id: 7,
      source_type: "manual",
      state: "active",
      effective_state: "active",
    };
    const manualGrantB = {
      id: "grant_2",
      username: "bob",
      tunnel_id: 7,
      source_type: "manual",
      state: "active",
      effective_state: "active",
    };
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/remote-servers") return { servers: [] } as T;
      if (path === "/api/admin/tunnel-templates") return { templates: [tunnel] } as T;
      if (path === "/api/admin/users") return { users: [{ username: "alice", role: "user" }, { username: "bob", role: "user" }] } as T;
      if (path === "/api/admin/forwards") return { forwards: [] } as T;
      if (path === "/api/admin/users/alice/tunnel-grants") return { grants: [manualGrantA] } as T;
      if (path === "/api/admin/users/bob/tunnel-grants") return { grants: [manualGrantB] } as T;
      return {} as T;
    });
    const del = vi.spyOn(api, "delete").mockResolvedValue({ success: true });
    const notify = vi.fn();

    render(<ForwardingManagement isAdmin currentUsername="admin" notify={notify} />);

    fireEvent.click(await screen.findByRole("tab", { name: /用户授权/ }));
    const selectAll = await screen.findByLabelText("全选授权");
    fireEvent.click(selectAll);
    fireEvent.click(await screen.findByRole("button", { name: /批量删除/ }));

    const dialog = await screen.findByRole("dialog", { name: "批量撤销 2 份隧道授权" });
    fireEvent.click(within(dialog).getByRole("button", { name: "确认批量撤权" }));

    await waitFor(() => expect(del).toHaveBeenCalledTimes(2));
    expect(del).toHaveBeenNthCalledWith(1, "/api/admin/users/alice/tunnel-grants/grant_1", undefined, expect.objectContaining({ idempotencyKey: expect.any(String) }));
    expect(del).toHaveBeenNthCalledWith(2, "/api/admin/users/bob/tunnel-grants/grant_2", undefined, expect.objectContaining({ idempotencyKey: expect.any(String) }));
  });

  it("displays cleanup_pending forwards in admin view and invokes force-cleanup", async () => {
    const notify = vi.fn();
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/remote-servers") return { servers: [{ id: 2, name: "Dead VPS", status: "offline" }] } as T;
      if (path === "/api/admin/tunnel-templates") return { templates: [] } as T;
      if (path === "/api/admin/users") return { users: [{ username: "alice", role: "user" }] } as T;
      if (path === "/api/admin/forwards") return { forwards: [{
        id: "fwd_stuck",
        name: "stuck-rule",
        username: "alice",
        desired_state: "deleted",
        observed_state: "cleanup_pending",
        hops: [{ id: 1, server_id: 2, server_name: "Dead VPS", position: 0 }],
      }] } as T;
      return {} as T;
    });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });

    render(<ForwardingManagement isAdmin currentUsername="admin" notify={notify} />);

    fireEvent.click(await screen.findByRole("tab", { name: /全部转发/ }));
    expect(await screen.findByText("stuck-rule")).toBeInTheDocument();
    expect(within(screen.getByRole("table")).getByText("等待清理")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "删除 stuck-rule" }));
    const dialog = await screen.findByRole("dialog", { name: "强制清理用户转发" });
    fireEvent.click(within(dialog).getByRole("button", { name: "强制清理并删除" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith(
      "/api/admin/forwards/fwd_stuck/force-cleanup",
      {},
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    ));
    expect(notify).toHaveBeenCalledWith("转发已强制清理");
  });

  it("filters forwards by tunnel combined with status", async () => {
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/remote-servers") return { servers: [{ id: 2, name: "HK", status: "online" }] } as T;
      if (path === "/api/admin/tunnel-templates") return { templates: [
        { id: 38, name: "akari-港台", state: "active", hops: [{ position: 0, server_id: 2, server_name: "HK" }] },
        { id: 40, name: "DMIT入口", state: "active", hops: [{ position: 0, server_id: 2, server_name: "HK" }] },
      ] } as T;
      if (path === "/api/admin/users") return { users: [{ username: "admin", role: "admin" }] } as T;
      if (path === "/api/admin/forwards") return { forwards: [
        { id: 1, name: "seednet", username: "admin", tunnel_id: 38, tunnel_name: "akari-港台", desired_state: "active", observed_state: "active", hops: [{ id: 1, server_id: 2, server_name: "HK", position: 0 }] },
        { id: 2, name: "BESTVM", username: "admin", tunnel_id: 40, tunnel_name: "DMIT入口", desired_state: "active", observed_state: "active", hops: [{ id: 2, server_id: 2, server_name: "HK", position: 0 }] },
        { id: 3, name: "paused-one", username: "admin", tunnel_id: 38, tunnel_name: "akari-港台", desired_state: "suspended", observed_state: "suspended", hops: [{ id: 3, server_id: 2, server_name: "HK", position: 0 }] },
      ] } as T;
      return {} as T;
    });
    render(<ForwardingManagement isAdmin currentUsername="admin" notify={vi.fn()} />);
    fireEvent.click(await screen.findByRole("tab", { name: /我的转发/ }));
    expect(await screen.findByText("seednet")).toBeInTheDocument();
    const tunnelSelect = screen.getByLabelText("按隧道筛选");
    expect(within(tunnelSelect).getByRole("option", { name: "akari-港台（2）" })).toBeInTheDocument();
    fireEvent.change(tunnelSelect, { target: { value: "38" } });
    expect(screen.getByText("seednet")).toBeInTheDocument();
    expect(screen.queryByText("BESTVM")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("转发状态"), { target: { value: "active" } });
    expect(screen.queryByText("paused-one")).not.toBeInTheDocument();
    fireEvent.change(tunnelSelect, { target: { value: "all" } });
    expect(screen.getByText("BESTVM")).toBeInTheDocument();
  });
});

describe("tunnel hop groups", () => {
  const groupedTemplate = {
    id: 21, name: "分组隧道", state: "active", billing_mode: "both" as const, traffic_multiplier_milli: 1000,
    hops: [
      { position: 0, server_id: 11, server_name: "入口A", strategy: "failover" as const, members: [
        { server_id: 11, server_name: "入口A", priority: 0, weight: 1 },
        { server_id: 13, server_name: "入口D", priority: 1, weight: 1 },
      ]},
      { position: 1, server_id: 12, server_name: "出口C", strategy: "single" as const, members: [
        { server_id: 12, server_name: "出口C", priority: 0, weight: 1 },
      ]},
    ],
  };

  it("parses hop groups and renders stacked parallel frame without text label", async () => {
    const { routeHopGroups, RouteLine } = await import("./forwarding-management");
    const groups = routeHopGroups(groupedTemplate as never);
    expect(groups).toHaveLength(2);
    expect(groups[0].strategy).toBe("failover");
    expect(groups[0].members.map((m) => m.name)).toEqual(["入口A", "入口D"]);
    const { container } = render(<RouteLine hops={groups.map((g) => ({ name: g.members[0].name, members: g.members, strategy: g.strategy }))} />);
    const frame = container.querySelector(".fm-hop-group.is-entry-group");
    expect(frame).not.toBeNull();
    expect(frame!.querySelectorAll(".fm-hop-member")).toHaveLength(2);
    expect(screen.getByText("入口A")).toBeInTheDocument();
    expect(screen.getByText("入口D")).toBeInTheDocument();
    expect(screen.queryByText(/双入口|负载均衡|故障转移/)).not.toBeInTheDocument();
    expect(screen.getByText("出口C")).toBeInTheDocument();
  });

  it("groups flat template hop rows by position (reverse dual-exit failover)", async () => {
    const { routeHopGroups, RouteLine } = await import("./forwarding-management");
    const reverse = {
      id: 43, name: "akari-港台双入口", state: "active",
      hops: [
        { position: 0, member_index: 0, server_id: 8, server_name: "Bestvm TW", strategy: "single" as const },
        { position: 1, member_index: 0, server_id: 7, server_name: "Bestvm HK", strategy: "failover" as const, priority: 0 },
        { position: 1, member_index: 1, server_id: 9, server_name: "DMIT HK", strategy: "failover" as const, priority: 1 },
      ],
    };
    const groups = routeHopGroups(reverse as never);
    expect(groups).toHaveLength(2);
    expect(groups[1].strategy).toBe("failover");
    expect(groups[1].members.map((m) => m.name)).toEqual(["Bestvm HK", "DMIT HK"]);
    const { container } = render(<RouteLine hops={groups.map((g) => ({ name: g.members[0].name, members: g.members, strategy: g.strategy }))} />);
    const frame = container.querySelector(".fm-hop-group.is-failover-group");
    expect(frame).not.toBeNull();
    expect(frame!.querySelectorAll(".fm-hop-member")).toHaveLength(2);
  });

  it("forward list groups exit members from forward hops when template unmatched", async () => {
    const { forwardRouteLineHops } = await import("./forwarding-management");
    // Template 43 not in the loaded list: only a flat route placeholder.
    const placeholder = { id: 43, name: "akari-港台双入口", state: "active", route: ["Bestvm TW", "Bestvm HK", "DMIT HK"] };
    const hops = forwardRouteLineHops(placeholder as never, [{ name: "Bestvm TW" }], [
      { position: 0, member_index: 0, server_id: 8, server_name: "Bestvm TW", strategy: "single" as const },
      { position: 1, member_index: 0, server_id: 7, server_name: "Bestvm HK", strategy: "failover" as const, priority: 0 },
      { position: 1, member_index: 1, server_id: 9, server_name: "DMIT HK", strategy: "failover" as const, priority: 1 },
    ] as never);
    expect(hops).toHaveLength(2);
    expect(hops[0].name).toBe("Bestvm TW");
    expect(hops[1].strategy).toBe("failover");
    expect(hops[1].members?.map((m) => m.name)).toEqual(["Bestvm HK", "DMIT HK"]);
  });

  it("legacy single hops stay single-member groups", async () => {
    const { routeHopGroups } = await import("./forwarding-management");
    const groups = routeHopGroups(tunnel as never);
    expect(groups.every((g) => g.strategy === "single" && g.members.length === 1)).toBe(true);
  });
});

describe("hop group editor", () => {
  it("adds a parallel member and submits hops payload", async () => {
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates") return { data: { templates: [] } } as T;
      if (path === "/api/admin/remote-servers") return { servers: [
        { id: 11, name: "入口A", status: "online", ws_connected: true, is_federated: false },
        { id: 13, name: "入口D", status: "online", ws_connected: true, is_federated: false },
        { id: 12, name: "出口C", status: "online", ws_connected: true, is_federated: false },
      ] } as T;
      if (path === "/api/admin/users") return { users: [] } as T;
      if (path === "/api/admin/forwards") return { data: { forwards: [] } } as T;
      throw new Error(`unexpected GET ${path}`);
    });
    const post = vi.spyOn(api, "post").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates/preflight") return { preflight: { success: true, ready: true } } as T;
      if (path === "/api/admin/tunnel-templates") return { template: { id: 1 } } as T;
      throw new Error(`unexpected POST ${path}`);
    });
    render(<ForwardingManagement isAdmin notify={vi.fn()} />);
    await screen.findByText("暂无隧道模板");
    fireEvent.click(screen.getByRole("button", { name: "创建第一条隧道" }));
    fireEvent.change(screen.getByRole("textbox", { name: "隧道名称" }), { target: { value: "分组链路" } });
    fireEvent.click(screen.getByRole("button", { name: "加入路线" })); // 入口A
    fireEvent.click(screen.getByRole("button", { name: "+ 添加并行入口（双入口）" }));
    fireEvent.change(screen.getByLabelText("为入口跳选择并行入口"), { target: { value: "13" } });
    fireEvent.click(screen.getByRole("button", { name: "添加" }));
    expect(screen.getByText("入口A + 入口D")).toBeInTheDocument();
    // Entry group is dual-active: no failover/round-robin switch, clear note.
    expect(screen.queryByRole("button", { name: "故障转移" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "负载均衡" })).not.toBeInTheDocument();
    expect(screen.queryByText(/双入口双活：每台入口成员都监听同一入口端口/)).not.toBeInTheDocument();
    expect(screen.getByText(/入口成员 1 · 双活/)).toBeInTheDocument();
    expect(screen.getByText(/入口成员 2 · 双活/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "加入路线" })); // 出口C
    fireEvent.click(screen.getByRole("button", { name: "预检路线" }));
    expect(await screen.findByText("路线预检通过")).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("dialog", { name: "创建隧道模板" })).getByRole("button", { name: "创建隧道" }));
    await waitFor(() => expect(post.mock.calls.some(([path]) => path === "/api/admin/tunnel-templates")).toBe(true));
    const body = post.mock.calls.find(([path]) => path === "/api/admin/tunnel-templates")?.[1] as { hops: unknown };
    expect(body.hops).toEqual([
      { strategy: "failover", members: [
        { server_id: 11, priority: 0, weight: 1 },
        { server_id: 13, priority: 1, weight: 1 },
      ]},
      { strategy: "single", members: [{ server_id: 12, priority: 0, weight: 1 }] },
    ]);
  });
});

describe("dual entry (entry hop group)", () => {
  it("resolves both entry addresses from position-0 hops, members and new fields", async () => {
    const { forwardEntries } = await import("./forwarding-management");
    const servers = [
      { id: 11, name: "Bestvm HK", ip_address: "203.0.113.11", status: "online" },
      { id: 13, name: "DMIT HK", ip_address: "203.0.113.13", status: "online" },
      { id: 12, name: "Bestvm TW", ip_address: "198.51.100.12", status: "online" },
    ] as never[];
    // One forward-hop row per entry member, same position and port.
    expect(forwardEntries({
      id: 1, name: "akari", grant_id: 1, allocated_entry_port: 2056,
      hops: [
        { position: 0, server_id: 11, server_name: "Bestvm HK", listen_port: 2056 },
        { position: 0, server_id: 13, server_name: "DMIT HK", listen_port: 2056 },
        { position: 1, server_id: 12, server_name: "Bestvm TW", listen_port: 31000 },
      ],
    } as never, servers)).toEqual([
      { host: "203.0.113.11", port: 2056, name: "Bestvm HK" },
      { host: "203.0.113.13", port: 2056, name: "DMIT HK" },
    ]);
    // One hop row carrying a members array.
    expect(forwardEntries({
      id: 2, name: "akari", grant_id: 1, allocated_entry_port: 2056,
      hops: [{ position: 0, server_id: 11, listen_port: 2056, members: [
        { server_id: 11, server_name: "Bestvm HK", priority: 0 },
        { server_id: 13, server_name: "DMIT HK", priority: 1 },
      ] }],
    } as never, servers).map((e) => `${e.host}:${e.port}`)).toEqual(["203.0.113.11:2056", "203.0.113.13:2056"]);
    // Backend entry-list fields win when present.
    expect(forwardEntries({
      id: 3, name: "akari", grant_id: 1, allocated_entry_port: 2056,
      entries: [{ host: "203.0.113.11", port: 2056, server_name: "Bestvm HK" }, { host: "203.0.113.13", port: 2056, server_name: "DMIT HK" }],
      hops: [{ position: 0, server_id: 11, listen_port: 2056 }],
    } as never, servers)).toHaveLength(2);
    expect(forwardEntries({
      id: 4, name: "akari", grant_id: 1, allocated_entry_port: 2056,
      entry_hosts: ["203.0.113.11", "203.0.113.13:2056"],
    } as never, servers).map((e) => `${e.host}:${e.port}`)).toEqual(["203.0.113.11:2056", "203.0.113.13:2056"]);
  });

  it("saves a single-hop multi-entry template and keeps direction single-only", async () => {
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates") return { data: { templates: [] } } as T;
      if (path === "/api/admin/remote-servers") return { servers: [
        { id: 11, name: "Bestvm HK", status: "online", ws_connected: true, is_federated: false },
        { id: 13, name: "DMIT HK", status: "online", ws_connected: true, is_federated: false },
      ] } as T;
      if (path === "/api/admin/users") return { users: [] } as T;
      if (path === "/api/admin/forwards") return { data: { forwards: [] } } as T;
      throw new Error(`unexpected GET ${path}`);
    });
    const post = vi.spyOn(api, "post").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates/preflight") return { preflight: { success: true, ready: true } } as T;
      if (path === "/api/admin/tunnel-templates") return { template: { id: 1 } } as T;
      throw new Error(`unexpected POST ${path}`);
    });
    render(<ForwardingManagement isAdmin notify={vi.fn()} />);
    await screen.findByText("暂无隧道模板");
    fireEvent.click(screen.getByRole("button", { name: "创建第一条隧道" }));
    fireEvent.change(screen.getByRole("textbox", { name: "隧道名称" }), { target: { value: "双入口直连" } });
    fireEvent.click(screen.getByRole("button", { name: "加入路线" }));
    fireEvent.click(screen.getByRole("button", { name: "+ 添加并行入口（双入口）" }));
    fireEvent.change(screen.getByLabelText("为入口跳选择并行入口"), { target: { value: "13" } });
    fireEvent.click(screen.getByRole("button", { name: "添加" }));
    expect(screen.getByText(/多入口直连（入口兼出口）/)).toBeInTheDocument();
    const direction = screen.getByLabelText("路线方向") as HTMLSelectElement;
    expect(within(direction).getByRole("option", { name: /双向对称/ })).toBeDisabled();
    expect(screen.getByText(/单跳隧道只能单向（哪怕这一跳是多入口直连）/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "预检路线" }));
    expect(await screen.findByText("路线预检通过")).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("dialog", { name: "创建隧道模板" })).getByRole("button", { name: "创建隧道" }));
    await waitFor(() => expect(post.mock.calls.some(([path]) => path === "/api/admin/tunnel-templates")).toBe(true));
    const body = post.mock.calls.find(([path]) => path === "/api/admin/tunnel-templates")?.[1] as { hops: unknown };
    expect(body.hops).toEqual([
      { strategy: "failover", members: [
        { server_id: 11, priority: 0, weight: 1 },
        { server_id: 13, priority: 1, weight: 1 },
      ]},
    ]);
  });

  it("shows both entry addresses in the forward list and copies each one", async () => {
    const notify = vi.fn();
    const dualTemplate = {
      id: 40, name: "akari-港台", state: "active",
      hops: [
        { position: 0, server_id: 11, server_name: "Bestvm HK", strategy: "failover", members: [
          { server_id: 11, server_name: "Bestvm HK", priority: 0, weight: 1 },
          { server_id: 13, server_name: "DMIT HK", priority: 1, weight: 1 },
        ]},
        { position: 1, server_id: 12, server_name: "Bestvm TW", strategy: "single", members: [
          { server_id: 12, server_name: "Bestvm TW", priority: 0, weight: 1 },
        ]},
      ],
    };
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates") return { templates: [dualTemplate] } as T;
      if (path === "/api/admin/remote-servers") return { servers: [
        { id: 11, name: "Bestvm HK", ip_address: "203.0.113.11", status: "online", ws_connected: true, is_federated: false },
        { id: 13, name: "DMIT HK", ip_address: "203.0.113.13", status: "online", ws_connected: true, is_federated: false },
        { id: 12, name: "Bestvm TW", ip_address: "198.51.100.12", status: "online", ws_connected: true, is_federated: false },
      ] } as T;
      if (path === "/api/admin/users") return { users: [{ username: "admin", role: "admin" }] } as T;
      if (path === "/api/admin/forwards") return { forwards: [{
        id: 5, name: "akari-dual", username: "admin", tunnel_id: 40, tunnel_name: "akari-港台",
        observed_state: "active", allocated_entry_port: 2056,
        hops: [
          { position: 0, server_id: 11, server_name: "Bestvm HK", listen_port: 2056 },
          { position: 0, server_id: 13, server_name: "DMIT HK", listen_port: 2056 },
          { position: 1, server_id: 12, server_name: "Bestvm TW", listen_port: 31000 },
        ],
        target_host: "10.0.0.5", target_port: 443, traffic_used_bytes: 0,
      }] } as T;
      if (path === "/api/user/nodes") return { nodes: [] } as T;
      throw new Error(`unexpected GET ${path}`);
    });
    let written = "";
    Object.assign(navigator, { clipboard: { writeText: vi.fn(async (text: string) => { written = text; }) } });
    render(<ForwardingManagement isAdmin currentUsername="admin" notify={notify} />);
    fireEvent.click(await screen.findByRole("tab", { name: /我的转发/ }));
    expect(await screen.findByText("akari-dual")).toBeInTheDocument();
    expect(screen.getByText("203.0.113.11:2056")).toBeInTheDocument();
    expect(screen.getByText("203.0.113.13:2056")).toBeInTheDocument();
    expect(screen.queryByText(/双入口双活/)).not.toBeInTheDocument();
    expect(document.querySelector(".fm-hop-group.is-entry-group")).not.toBeNull();
    expect(screen.getByText("Bestvm HK")).toBeInTheDocument();
    expect(screen.getByText("DMIT HK")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "复制入口 203.0.113.13:2056" }));
    await waitFor(() => {
      expect(written).toBe("203.0.113.13:2056");
      expect(notify).toHaveBeenCalledWith("入口已复制：203.0.113.13:2056");
    });
    fireEvent.click(screen.getByRole("button", { name: "复制入口 203.0.113.11:2056" }));
    await waitFor(() => expect(written).toBe("203.0.113.11:2056"));
  });
});

describe("P0-P1 lowest_latency strategy and 3-state diagnostic strip", () => {
  it("supports selecting lowest_latency on non-entry hop groups and labels it properly", async () => {
    const { strategyLabel, RouteLine } = await import("./forwarding-management");
    expect(strategyLabel("lowest_latency")).toBe("最低延迟优选");

    const { container } = render(
      <RouteLine hops={[
        { name: "入口A", strategy: "single" },
        { name: "出口B", strategy: "lowest_latency", members: [{ name: "出口B" }, { name: "出口C" }] },
      ]} />
    );
    expect(container.querySelector(".fm-hop-group.is-latency-group")).not.toBeNull();

    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates") return { data: { templates: [] } } as T;
      if (path === "/api/admin/remote-servers") return { servers: [
        { id: 11, name: "入口A", status: "online", ws_connected: true, is_federated: false },
        { id: 12, name: "出口B", status: "online", ws_connected: true, is_federated: false },
        { id: 13, name: "出口C", status: "online", ws_connected: true, is_federated: false },
      ] } as T;
      if (path === "/api/admin/users") return { users: [] } as T;
      if (path === "/api/admin/forwards") return { data: { forwards: [] } } as T;
      throw new Error(`unexpected GET ${path}`);
    });
    const post = vi.spyOn(api, "post").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates/preflight") return { preflight: { success: true, ready: true } } as T;
      if (path === "/api/admin/tunnel-templates") return { template: { id: 9 } } as T;
      throw new Error(`unexpected POST ${path}`);
    });

    render(<ForwardingManagement isAdmin notify={vi.fn()} />);
    await screen.findByText("暂无隧道模板");
    fireEvent.click(screen.getByRole("button", { name: "创建第一条隧道" }));
    fireEvent.change(screen.getByRole("textbox", { name: "隧道名称" }), { target: { value: "最低延迟链路" } });
    fireEvent.click(screen.getByRole("button", { name: "加入路线" })); // 入口A
    fireEvent.click(screen.getByRole("button", { name: "加入路线" })); // 出口B
    fireEvent.click(screen.getByRole("button", { name: "+ 添加并行成员" }));
    fireEvent.change(screen.getByLabelText("为第 2 跳选择并行成员"), { target: { value: "13" } });
    fireEvent.click(screen.getByRole("button", { name: "添加" }));
    fireEvent.click(screen.getByRole("button", { name: "最低延迟优选" }));
    expect(screen.getByText(/15 ms 防抖容差/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "预检路线" }));
    expect(await screen.findByText("路线预检通过")).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("dialog", { name: "创建隧道模板" })).getByRole("button", { name: "创建隧道" }));

    await waitFor(() => expect(post.mock.calls.some(([path]) => path === "/api/admin/tunnel-templates")).toBe(true));
    const body = post.mock.calls.find(([path]) => path === "/api/admin/tunnel-templates")?.[1] as { hops: unknown };
    expect(body.hops).toEqual([
      { strategy: "single", members: [{ server_id: 11, priority: 0, weight: 1 }] },
      { strategy: "lowest_latency", members: [
        { server_id: 12, priority: 0, weight: 1 },
        { server_id: 13, priority: 1, weight: 1 },
      ] },
    ]);
  });

  it("renders 3-state diagnostic strip and member latency chips in ForwardDiagnosticDialog", async () => {
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path === "/api/admin/tunnel-templates") return { templates: [{
        id: 50, name: "香港延迟优选", state: "active",
        hops: [
          { position: 0, server_id: 11, server_name: "Bestvm HK" },
          { position: 1, server_id: 12, server_name: "Bestvm TW", strategy: "lowest_latency", members: [
            { server_id: 12, server_name: "Bestvm TW", priority: 0, weight: 1 },
            { server_id: 13, server_name: "DMIT HK", priority: 1, weight: 1 },
          ] },
        ],
      }] } as T;
      if (path === "/api/admin/remote-servers") return { servers: [
        { id: 11, name: "Bestvm HK", ip_address: "163.53.18.201", status: "online", ws_connected: true, is_federated: false },
      ] } as T;
      if (path === "/api/admin/users") return { users: [{ username: "admin", role: "admin" }] } as T;
      if (path === "/api/admin/forwards") return { forwards: [{
        id: "fwd_tristate", name: "tristate-demo", username: "admin", tunnel_id: 50, tunnel_name: "香港延迟优选",
        observed_state: "active", allocated_entry_port: 35001, source_port_ecmp_mode: "auto",
        hops: [{ position: 0, server_id: 11, server_name: "Bestvm HK", listen_port: 35001 }],
        target_host: "10.0.0.5", target_port: 443, traffic_used_bytes: 0,
      }] } as T;
      if (path === "/api/user/nodes") return { nodes: [] } as T;
      if (path.endsWith("/forwards/fwd_tristate/source-port-status")) {
        return {
          source_port_ecmp: { mode: "auto", port_min: 61000, port_max: 65535, targets: [] },
          diagnostics: [{
            server_id: 11,
            server_name: "Bestvm HK",
            agent_online: true,
            guard_version: "v0.6.242",
            guard_capable: true,
            status: "active",
            relay_health: {
              loopback_routable: true,
              active_connections: 3,
              total_connections: 42,
              upstream_errors: 0,
            },
          }],
        } as T;
      }
      if (path.endsWith("/forwards/fwd_tristate/member-health")) {
        return {
          hops: [{
            position: 1,
            member_index: 0,
            server_id: 11,
            strategy: "lowest_latency",
            target_health: [
              { host: "188.253.6.193", port: 51812, priority: 0, healthy: true, selected: true, latency_ms: 13.4, jitter_ms: 1.2, loss_pct: 0, quality_index: 95 },
              { host: "191.223.209.227", port: 51812, priority: 1, healthy: true, selected: false, latency_ms: 28.2, jitter_ms: 3.0, loss_pct: 0, quality_index: 88 },
            ],
          }],
          global_route: {
            enabled: true,
            multi_hop: true,
            formula: "综合指数 = 延迟(55%) + 稳定性(45%)",
            optimal_key: "1->3->5",
            selected_key: "1->3->5",
            paths: [
              { key: "1->3->5", node_names: ["Oracle SJC", "BOIL HKT", "Bestvm TW"], server_ids: [1, 3, 5], total_rtt_ms: 255, total_jitter_ms: 4.5, total_loss_pct: 0, total_cost: 261.75, quality_index: 67, healthy: true, optimal: true, active: true, ecmp_accelerated: true },
              { key: "1->2->5", node_names: ["Oracle SJC", "DDPS JP", "Bestvm TW"], server_ids: [1, 2, 5], total_rtt_ms: 405, total_jitter_ms: 11.0, total_loss_pct: 0, total_cost: 421.5, quality_index: 52, healthy: true, optimal: false, active: false },
            ],
          },
        } as T;
      }
      throw new Error(`unexpected GET ${path}`);
    });
    vi.spyOn(api, "post").mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path.endsWith("/forwards/fwd_tristate/probe")) {
        return {
          success: true,
          status: "healthy",
          latency_ms: 15,
          segments: [{ type: "entry", source_name: "客户端", target_name: "Bestvm HK", target_host: "163.53.18.201", target_port: 35001, latency_ms: 15, success: true }],
        } as T;
      }
      throw new Error(`unexpected POST ${path}`);
    });

    render(<ForwardingManagement isAdmin currentUsername="admin" notify={vi.fn()} />);
    fireEvent.click(await screen.findByRole("tab", { name: /我的转发/ }));
    expect(await screen.findByText("tristate-demo")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "链路诊断 tristate-demo" }));

    const strip = await screen.findByLabelText("转发运行三态概览");
    expect(within(strip).getByText("Agent 连接")).toBeInTheDocument();
    expect(within(strip).getByText("守卫与回环路由")).toBeInTheDocument();
    expect(within(strip).getByText("业务流量状态")).toBeInTheDocument();
    expect(within(strip).getByText("活跃 · 3")).toBeInTheDocument();
    expect(within(strip).getByText(/累计 42 次连接/)).toBeInTheDocument();
    expect(await screen.findByText(/188\.253\.6\.193:51812 · 13 ms · 指数 95 · 承载中/)).toBeInTheDocument();
    expect(screen.getByText(/191\.223\.209\.227:51812 · 28 ms · 指数 88 · 健康待命/)).toBeInTheDocument();
    const globalSection = await screen.findByLabelText("全局 DAG 最优路径与综合指数");
    expect(within(globalSection).getByText("Oracle SJC ➔ BOIL HKT ➔ Bestvm TW")).toBeInTheDocument();
    expect(within(globalSection).getByText("Oracle SJC ➔ DDPS JP ➔ Bestvm TW")).toBeInTheDocument();
    expect(within(globalSection).getByText("67")).toBeInTheDocument();
    expect(within(globalSection).getByText("最优 · 承载")).toBeInTheDocument();
  });
});
