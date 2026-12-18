import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";
import { UsersWorkbenchPage } from "./users-workbench";

vi.hoisted(() => {
  (globalThis as unknown as { process: { env: { NODE_ENV?: string } } }).process.env.NODE_ENV = "test";
});

const alice = {
  username: "alice", email: "alice@example.com", nickname: "Alice", role: "user", is_active: true,
  remark: "测试用户", package_id: 2, package_name: "标准", traffic_used: 1024, traffic_limit: 10240,
  is_over_limit: false, speed_limit_mbps: 100, device_limit: 3, package_end_date: "2026-08-30",
  user_short_code: "a1b2c3", custom_user_short_code: "",
};

async function openRowMenu(displayName = "Alice") { fireEvent.click(await screen.findByLabelText(`${displayName} 的更多操作`)); }
async function openUserSettings(displayName = "Alice") { await openRowMenu(displayName); fireEvent.click(screen.getByRole("button", { name: "账号设置" })); }

const customAlice = {
  ...alice,
  package_id: undefined,
  package_name: undefined,
  package_end_date: undefined,
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.location.hash = "";
});

describe("users workbench", () => {
  it("never saves an empty subscription assignment after either source failed to load", async () => {
    let fileAttempts = 0;
    vi.spyOn(api, "get").mockImplementation(async (path) => {
      if (path.startsWith("/api/admin/users/management?")) return { users: [alice] };
      if (path === "/api/admin/packages") return { packages: [] };
      if (path === "/api/admin/subscribe-files") {
        fileAttempts += 1;
        if (fileAttempts === 1) throw new Error("订阅列表暂不可用");
        return { files: [{ id: 7, name: "主订阅", filename: "main.yaml", type: "create" }] };
      }
      if (path === "/api/admin/users/alice/subscriptions") return { subscription_ids: [7] };
      throw new Error(`unexpected GET ${path}`);
    });
    const put = vi.spyOn(api, "put").mockResolvedValue({});
    render(<UsersWorkbenchPage notify={vi.fn()} />);

    await openUserSettings();
    fireEvent.click(screen.getByRole("tab", { name: "订阅分配" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("订阅列表暂不可用");
    expect(screen.queryByRole("button", { name: /保存分配/ })).not.toBeInTheDocument();
    expect(put).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "重试" }));

    expect(await screen.findByRole("checkbox", { name: /主订阅/ })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "保存分配（1）" }));
    await waitFor(() => expect(put).toHaveBeenCalledWith("/api/admin/users/alice/subscriptions", { subscription_ids: [7] }));
  });

  it("keeps the selected user view in the URL", async () => {
    vi.spyOn(api, "get").mockImplementation(async (path) => {
      if (path.startsWith("/api/admin/users/management?")) return { users: [alice] };
      if (path === "/api/admin/packages") return { packages: [] };
      if (path === "/api/admin/tgbot/console") return { enabled: true, running: true, counts: { bound: 0, invites: 1, failed: 0 } };
      if (path === "/api/admin/users") return { users: [alice] };
      if (path === "/api/admin/tgbot/invites") return { success: true, items: [] };
      throw new Error(`unexpected GET ${path}`);
    });

    render(<UsersWorkbenchPage notify={vi.fn()} />);
    fireEvent.click(await screen.findByRole("tab", { name: "TG 控制台" }));

    expect(window.location.hash).toBe("#/users?view=invites");
  });

  it("shows the TG console without rendering the user table", async () => {
    const get = vi.spyOn(api, "get").mockImplementation(async (path) => {
      if (path === "/api/admin/tgbot/console") return { enabled: true, running: true, counts: { bound: 0, invites: 1, failed: 0 } };
      if (path === "/api/admin/users") return { users: [alice] };
      if (path === "/api/admin/tgbot/invites") return {
        success: true,
        items: [{ code: "INVITE123456", kind: "new", max_uses: 1, used_count: 0, revoked: false, usable: true }],
      };
      if (path.startsWith("/api/admin/users/management?")) return { users: [alice] };
      if (path === "/api/admin/packages") return { packages: [] };
      throw new Error(`unexpected GET ${path}`);
    });

    render(<UsersWorkbenchPage notify={vi.fn()} initialScope="invites" />);

    expect(await screen.findByText("INVITE123456", { exact: true })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "用户列表" })).toHaveAttribute("aria-selected", "false");
    expect(screen.getByRole("tab", { name: "TG 控制台" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByText("运行中", { exact: true })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "新建用户" })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "搜索用户" })).not.toBeInTheDocument();
    expect(screen.queryByRole("table", { name: /用户/ })).not.toBeInTheDocument();
    expect(get).not.toHaveBeenCalledWith(expect.stringContaining("/api/admin/users/management?"));
  });

  it("shows accumulated usage without a removed global quota", async () => {
    const quotaUser = { ...alice, traffic_used: 60 * 1024 ** 3, traffic_limit: 100 * 1024 ** 3 };
    vi.spyOn(api, "get").mockResolvedValue({ users: [quotaUser] });
    const post = vi.spyOn(api, "post").mockResolvedValue({ status: "updated" });
    render(<UsersWorkbenchPage notify={vi.fn()} />);

    expect(await screen.findByText("60.0 GB", { exact: true })).toBeInTheDocument();
    expect(screen.queryByRole("progressbar", { name: "alice 流量使用率" })).not.toBeInTheDocument();
    await openRowMenu(); expect(screen.getByRole("button", { name: "查看用户订阅" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "账号设置" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "删除用户" })).toHaveClass("is-danger");
    expect(screen.getByRole("columnheader", { name: "套餐与授权" })).toBeInTheDocument();
    expect(screen.getByText("标准", { selector: ".um-grant-name" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "停用 Alice" }));
    fireEvent.click(screen.getByRole("button", { name: "确认停用" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/users/status", { username: "alice", is_active: false },
      { idempotencyKey: expect.any(String) }));
  });

  it("renders separated account/service badges and positions row overflow menu with fixed coordinates to prevent clipping", async () => {
    const expiredUser = {
      ...alice,
      service_state: "expired",
      service_reason: "套餐已到期，已停用对应节点与服务",
    };
    vi.spyOn(api, "get").mockResolvedValue({ users: [expiredUser] });
    render(<UsersWorkbenchPage notify={vi.fn()} />);

    expect(await screen.findByText("已启用")).toBeInTheDocument();
    expect(screen.getByText("授权已到期", { selector: ".badge" })).toBeInTheDocument();
    expect(screen.getByText("套餐已到期，已停用对应节点与服务")).toBeInTheDocument();

    const trigger = screen.getByLabelText("Alice 的更多操作");
    vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue({
      top: 400, bottom: 432, left: 900, right: 932, width: 32, height: 32, x: 900, y: 400, toJSON: () => ({}),
    });
    const details = trigger.closest("details")!;
    details.open = true;
    fireEvent(details, new Event("toggle"));

    const menu = screen.getByRole("button", { name: "账号设置" }).closest(".um-row-menu-items") as HTMLElement;
    await waitFor(() => expect(menu.style.position).toBe("fixed"));
    expect(screen.getByRole("button", { name: "管理授权" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "删除用户" })).toBeInTheDocument();
  });

  it("excludes administrators from user management entirely", async () => {
    vi.spyOn(api, "get").mockResolvedValue({ users: [{ ...alice, username: "admin", nickname: "管理员", role: "admin" }] });
    render(<UsersWorkbenchPage notify={vi.fn()} />);
    expect(await screen.findByText("暂无普通用户")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "用户设置 admin" })).not.toBeInTheDocument();
  });

  it("toggles a user's active state through the provisioning endpoint", async () => {
    vi.spyOn(api, "get").mockResolvedValue({ users: [alice] });
    const post = vi.spyOn(api, "post").mockResolvedValue({ status: "updated" });
    const notify = vi.fn();
    render(<UsersWorkbenchPage notify={notify} />);

    await openUserSettings();
    fireEvent.click(await screen.findByRole("button", { name: "停用用户" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/users/status", { username: "alice", is_active: false }));
    expect(notify).toHaveBeenCalledWith("账号已停用");
  });

  it("creates a user and exposes the server-generated initial password once", async () => {
    vi.spyOn(api, "get").mockResolvedValue({ users: [] });
    vi.spyOn(api, "post").mockResolvedValue({ username: "bob", password: "generated-pass" });
    const notify = vi.fn();
    render(<UsersWorkbenchPage notify={notify} />);

    fireEvent.click(await screen.findByRole("button", { name: "新建用户" }));
    fireEvent.change(screen.getByRole("textbox", { name: "用户名" }), { target: { value: "bob" } });
    fireEvent.click(screen.getByRole("button", { name: "创建用户" }));

    expect(await screen.findByText("generated-pass")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "完成" }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith("用户 bob 已创建"));
  });

  it("opens every custom service grant from the unified authorization panel", async () => {
    const get = vi.spyOn(api, "get").mockImplementation(async (path) => {
      if (path.startsWith("/api/admin/users/management?")) return { users: [customAlice] };
      if (path === "/api/admin/packages") return { packages: [] };
      if (path === "/api/admin/nodes") return { nodes: [] };
      if (path === "/api/admin/users/alice/node-grants") return { items: [] };
      if (path === "/api/admin/users/alice/server-grants") return { grants: [] };
      if (path === "/api/admin/users/alice/managed-nodes") return { items: [] };
      if (path === "/api/admin/remote-servers") return { success: true, servers: [] };
      if (path === "/api/admin/tunnel-templates") return { templates: [] };
      if (path === "/api/admin/users/alice/tunnel-grants") return { grants: [] };
      throw new Error(`unexpected GET ${path}`);
    });
    render(<UsersWorkbenchPage notify={vi.fn()} />);

    expect(await screen.findByText("尚未授权", { selector: ".um-grant-summary .um-grant-name" })).toBeInTheDocument();
    await openUserSettings();
    fireEvent.click(screen.getByRole("tab", { name: "服务授权" }));

    expect(await screen.findByRole("dialog", { name: "用户设置 · alice" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "服务授权" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("radio", { name: /自定义授权/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("tablist", { name: "用户设置菜单" })).not.toHaveTextContent("固定节点授权");
    expect(screen.getByRole("tablist", { name: "用户设置菜单" })).not.toHaveTextContent("转发授权");
    expect(screen.getByRole("tablist", { name: "自助节点授权视图" })).toBeInTheDocument();
    await waitFor(() => expect(get).toHaveBeenCalledWith("/api/admin/users/alice/server-grants"));
    expect(get).toHaveBeenCalledWith("/api/admin/users/alice/managed-nodes");
    expect(get).toHaveBeenCalledWith("/api/admin/users/alice/node-grants");
    expect(get).toHaveBeenCalledWith("/api/admin/users/alice/tunnel-grants");
  });

  it("manages personalized fixed nodes independently from package templates", async () => {
    const get = vi.spyOn(api, "get").mockImplementation(async (path) => {
      if (path.startsWith("/api/admin/users/management?")) return { users: [customAlice] };
      if (path === "/api/admin/packages") return { packages: [] };
      if (path === "/api/admin/nodes") return { nodes: [
        { id: 7, node_name: "香港固定入口", protocol: "vless", enabled: true, direct_grant_eligible: true, node_type: "physical", original_server: "HK-01", inbound_tag: "vless-main" },
      ] };
      if (path === "/api/admin/users/alice/node-grants") return { items: [] };
      if (path === "/api/admin/users/alice/server-grants") return { grants: [] };
      if (path === "/api/admin/users/alice/managed-nodes") return { items: [] };
      if (path === "/api/admin/remote-servers") return { success: true, servers: [] };
      if (path === "/api/admin/tunnel-templates") return { templates: [] };
      if (path === "/api/admin/users/alice/tunnel-grants") return { grants: [] };
      throw new Error(`unexpected GET ${path}`);
    });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    render(<UsersWorkbenchPage notify={vi.fn()} />);

    await openUserSettings();
    fireEvent.click(screen.getByRole("tab", { name: "服务授权" }));

    expect(await screen.findByRole("radio", { name: /自定义授权/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText(/套餐内的制式节点由“套餐授权”统一维护/)).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "候选固定节点" }), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "授权节点" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/users/alice/node-grants", {
      node_id: 7,
      expires_at: null,
    }));
    expect(get).toHaveBeenCalledWith("/api/admin/users/alice/node-grants");
  });

  it("does not offer nodes that the backend has not marked as independently manageable", async () => {
    vi.spyOn(api, "get").mockImplementation(async (path) => {
      if (path.startsWith("/api/admin/users/management?")) return { users: [customAlice] };
      if (path === "/api/admin/packages") return { packages: [] };
      if (path === "/api/admin/nodes") return { nodes: [
        { id: 7, node_name: "共享导入节点", protocol: "vless", enabled: true, node_type: "physical", original_server: "HK-01", inbound_tag: "vless-main" },
      ] };
      if (path === "/api/admin/users/alice/node-grants") return { items: [] };
      if (path === "/api/admin/users/alice/server-grants") return { grants: [] };
      if (path === "/api/admin/users/alice/managed-nodes") return { items: [] };
      if (path === "/api/admin/remote-servers") return { success: true, servers: [] };
      if (path === "/api/admin/tunnel-templates") return { templates: [] };
      if (path === "/api/admin/users/alice/tunnel-grants") return { grants: [] };
      throw new Error(`unexpected GET ${path}`);
    });
    render(<UsersWorkbenchPage notify={vi.fn()} />);

    await openUserSettings();
    fireEvent.click(screen.getByRole("tab", { name: "服务授权" }));

    expect(await screen.findByRole("combobox", { name: "候选固定节点" })).toHaveValue("");
    expect(screen.getByRole("option", { name: "暂无可新增的固定节点" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "授权节点" })).toBeDisabled();
  });

  it("keeps one user settings dialog and restores its overview after a child setting", async () => {
    vi.spyOn(api, "get").mockResolvedValue({ users: [alice] });
    render(<UsersWorkbenchPage notify={vi.fn()} />);

    await openUserSettings();
    const dialog = screen.getByRole("dialog", { name: "用户设置 · alice" });
    fireEvent.click(screen.getByRole("button", { name: /资料、备注与订阅短码/ }));

    expect(screen.getByRole("dialog", { name: "用户设置 · alice" })).toBe(dialog);
    expect(screen.getByRole("tab", { name: "资料与短码" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("资料、备注与订阅短码", { exact: true })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "返回设置总览" })[0]);

    expect(screen.getByRole("tab", { name: "设置总览" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: /资料、备注与订阅短码/ })).toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole("tab", { name: "设置总览" }), { key: "End" });
    expect(screen.getByRole("tab", { name: "节点子账号" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "节点子账号" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("tab", { name: "节点子账号" }), { key: "Home" });
    expect(screen.getByRole("tab", { name: "设置总览" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "设置总览" })).toHaveFocus();
  });

  it("hides and clears legacy package-wide traffic and speed overrides", async () => {
    vi.spyOn(api, "get").mockImplementation(async (path) => {
      if (path.startsWith("/api/admin/users/management?")) return { users: [{ ...alice, traffic_limit_override_gb: 12.5, speed_limit_override: 80 }] };
      if (path === "/api/admin/packages") return { packages: [] };
      if (path === "/api/admin/nodes") return { nodes: [] };
      throw new Error(`unexpected GET ${path}`);
    });
    const put = vi.spyOn(api, "put").mockResolvedValue({ success: true });
    const notify = vi.fn();
    render(<UsersWorkbenchPage notify={notify} />);

    await openUserSettings();
    fireEvent.click(await screen.findByRole("button", { name: /固定节点流量、限速与设备数/ }));
    expect(screen.queryByRole("spinbutton", { name: /^总流量覆盖（GB）/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("spinbutton", { name: /^用户限速覆盖/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "保存并下发" }));

    await waitFor(() => expect(put).toHaveBeenCalledWith("/api/admin/users/traffic-limit", {
      username: "alice",
      traffic_limit_override_gb: null,
    }));
    expect(put).toHaveBeenCalledWith("/api/admin/users/limits", {
      username: "alice",
      speed_limit_override: null,
      device_limit_override: null,
    });
    expect(put.mock.calls.some(([path]) => String(path).includes("server-grants"))).toBe(false);
    await waitFor(() => expect(screen.getByRole("tab", { name: "设置总览" })).toHaveAttribute("aria-selected", "true"));
    expect(screen.getByRole("dialog", { name: "用户设置 · alice" })).toBeInTheDocument();
  });

  it("saves a per-user fixed-node traffic override with the other node limits", async () => {
    vi.spyOn(api, "get").mockImplementation(async (path) => {
      if (path.startsWith("/api/admin/users/management?")) return { users: [{ ...alice, node_traffic_limit_overrides: { "7": 15 }, node_speed_limit_overrides: { "7": 8 }, node_device_limit_overrides: { "7": 2 } }] };
      if (path === "/api/admin/packages") return { packages: [] };
      if (path === "/api/admin/nodes") return { nodes: [{ id: 7, node_name: "香港固定节点", protocol: "vless" }] };
      throw new Error(`unexpected GET ${path}`);
    });
    const put = vi.spyOn(api, "put").mockResolvedValue({ success: true });
    render(<UsersWorkbenchPage notify={vi.fn()} />);

    await openUserSettings();
    fireEvent.click(await screen.findByRole("button", { name: /固定节点流量、限速与设备数/ }));
    expect(await screen.findByRole("spinbutton", { name: "香港固定节点 流量额度" })).toHaveValue(15);
    fireEvent.change(screen.getByRole("spinbutton", { name: "香港固定节点 流量额度" }), { target: { value: "25" } });
    fireEvent.click(screen.getByRole("button", { name: "保存并下发" }));

    await waitFor(() => expect(put).toHaveBeenCalledWith("/api/admin/users/node-limits", {
      username: "alice",
      node_traffic_overrides: { "7": 25 },
      node_speed_overrides: { "7": 8 },
      node_device_overrides: { "7": 2 },
    }));
  });

  it("reports which limit steps were saved when a later push fails", async () => {
    vi.spyOn(api, "get").mockImplementation(async (path) => {
      if (path.startsWith("/api/admin/users/management?")) return { users: [alice] };
      if (path === "/api/admin/packages") return { packages: [] };
      if (path === "/api/admin/nodes") return { nodes: [] };
      throw new Error(`unexpected GET ${path}`);
    });
    const put = vi.spyOn(api, "put").mockImplementation(async (path) => {
      if (path === "/api/admin/users/limits") throw new Error("Agent 暂时不可用");
      return { success: true };
    });
    render(<UsersWorkbenchPage notify={vi.fn()} />);

    await openUserSettings();
    fireEvent.click(await screen.findByRole("button", { name: /固定节点流量、限速与设备数/ }));
    fireEvent.click(screen.getByRole("button", { name: "保存并下发" }));

    expect(await screen.findByText(/Agent 暂时不可用.*已保存：旧版总流量设置清理/)).toBeInTheDocument();
    expect(put).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("dialog", { name: "用户设置 · alice" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "节点与设备" })).toHaveAttribute("aria-selected", "true");
  });

  it("assigns a package and expiry from the unified user settings", async () => {
    const unassigned = { ...alice, package_id: undefined, package_name: undefined, package_end_date: undefined };
    vi.spyOn(api, "get").mockImplementation(async (path) => {
      if (path.startsWith("/api/admin/users/management?")) return { users: [unassigned] };
      if (path === "/api/admin/packages") return { packages: [{ id: 9, name: "合租套餐", traffic_limit_gb: 200, cycle_days: 30 }] };
      throw new Error(`unexpected GET ${path}`);
    });
    const put = vi.spyOn(api, "put").mockResolvedValue({ success: true });
    render(<UsersWorkbenchPage notify={vi.fn()} />);

    await openUserSettings();
    fireEvent.click(screen.getByRole("tab", { name: "服务授权" }));
    fireEvent.click(screen.getByRole("radio", { name: /套餐授权/ }));
    fireEvent.change(await screen.findByRole("combobox", { name: "用户套餐" }), { target: { value: "9" } });
    fireEvent.change(screen.getByLabelText("套餐到期日期"), { target: { value: "2026-12-31" } });
    fireEvent.click(screen.getByRole("button", { name: "分配套餐" }));

    await waitFor(() => expect(put).toHaveBeenCalledWith("/api/admin/users/alice/service-authorization", {
      mode: "package",
      package: { package_id: 9, expire_date: "2026-12-31", is_reset: false },
    }));
  });

  it("lets an administrator override the selected fixed-node reset policy", async () => {
    const unassigned = { ...alice, package_id: undefined, package_name: undefined, package_end_date: undefined };
    vi.spyOn(api, "get").mockImplementation(async (path) => {
      if (path.startsWith("/api/admin/users/management?")) return { users: [unassigned] };
      if (path === "/api/admin/packages") return { packages: [{ id: 9, name: "月付套餐", traffic_limit_gb: 200, cycle_days: 30, is_reset: true, reset_day: 8, node_traffic_reset_period: "quarterly" }] };
      throw new Error(`unexpected GET ${path}`);
    });
    const put = vi.spyOn(api, "put").mockResolvedValue({ success: true });
    render(<UsersWorkbenchPage notify={vi.fn()} />);

    await openUserSettings();
    fireEvent.click(screen.getByRole("tab", { name: "服务授权" }));
    fireEvent.click(screen.getByRole("radio", { name: /套餐授权/ }));
    fireEvent.change(await screen.findByRole("combobox", { name: "用户套餐" }), { target: { value: "9" } });
    const reset = screen.getByRole("switch", { name: "启用固定节点流量定期重置" });
    expect(reset).toBeChecked();
    expect(screen.getByText("套餐默认：固定节点每个自然季度首月 8 日重置")).toBeInTheDocument();
    fireEvent.click(reset);
    fireEvent.click(screen.getByRole("button", { name: "分配套餐" }));

    await waitFor(() => expect(put).toHaveBeenCalledWith("/api/admin/users/alice/service-authorization", {
      mode: "package",
      package: { package_id: 9, is_reset: false },
    }));
  });

  const renewalPreview = {
    as_of: "2026-08-28T10:00:00Z", skipped: [],
    targets: [{ username: "alice", kind: "package", id: 2, name: "标准", before: "2026-08-30T12:00:00Z", after: "2026-09-29T12:00:00Z" }],
  };

  it("can preview and confirm a renewal directly from the unified directory", async () => {
    vi.spyOn(api, "get").mockResolvedValue({ users: [alice] });
    const post = vi.spyOn(api, "post").mockResolvedValueOnce(renewalPreview)
      .mockResolvedValueOnce({ target: renewalPreview.targets[0] });
    render(<UsersWorkbenchPage notify={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "为 Alice 续期" }));
    fireEvent.click(screen.getByRole("button", { name: "预览续期" }));
    expect(await screen.findByText("2026/8/30", { exact: false })).toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith("/api/admin/users/management/renewal", { usernames: ["alice"], days: 30, preview: true });
    fireEvent.click(screen.getByRole("button", { name: "确认续期" }));
    expect(await screen.findByText("已延长至 2026/9/29")).toBeInTheDocument();
    expect(post).toHaveBeenLastCalledWith("/api/admin/users/management/renewal", {
      days: 30, as_of: renewalPreview.as_of, target: renewalPreview.targets[0],
    }, { idempotencyKey: expect.any(String) });
  });

  it("reports provisioning warnings after a successful quick renewal", async () => {
    vi.spyOn(api, "get").mockResolvedValue({ users: [alice] });
    vi.spyOn(api, "post").mockResolvedValueOnce(renewalPreview).mockResolvedValueOnce({
      target: renewalPreview.targets[0], warnings: ["HK Reality: agent unavailable"],
    });
    render(<UsersWorkbenchPage notify={vi.fn()} initialScope="renewal" />);
    fireEvent.click(await screen.findByRole("button", { name: "为 Alice 续期" }));
    fireEvent.click(screen.getByRole("button", { name: "预览续期" }));
    fireEvent.click(await screen.findByRole("button", { name: "确认续期" }));
    expect(await screen.findByText("已延长至 2026/9/29 · 1 项待同步")).toBeInTheDocument();
  });

  it("reports provisioning warnings from the settings renewal panel", async () => {
    vi.spyOn(api, "get").mockImplementation(async (path) => {
      if (path.startsWith("/api/admin/users/management?")) return { users: [alice] };
      if (path === "/api/admin/packages") return { packages: [] };
      throw new Error(`unexpected GET ${path}`);
    });
    vi.spyOn(api, "post").mockResolvedValue({
      success: true,
      end_date: "2026-09-29",
      warnings: ["HK Reality: agent unavailable"],
    });
    const notify = vi.fn();
    render(<UsersWorkbenchPage notify={notify} />);

    await openUserSettings();
    fireEvent.click(screen.getByRole("tab", { name: "服务授权" }));
    fireEvent.click(await screen.findByRole("button", { name: "续期" }));
    fireEvent.click(screen.getByRole("button", { name: "确认续期" }));

    await waitFor(() => expect(notify).toHaveBeenCalledWith(
      "alice 已续期至 2026-09-29；1 项节点截止日下发失败，请到服务管理检查",
      "error",
    ));
  });

  it("requires confirmation before switching a package user to custom authorization", async () => {
    vi.spyOn(api, "get").mockImplementation(async (path) => {
      if (path.startsWith("/api/admin/users/management?")) return { users: [alice] };
      if (path === "/api/admin/packages") return { packages: [{ id: 2, name: "标准", traffic_limit_gb: 100, cycle_days: 30 }] };
      throw new Error(`unexpected GET ${path}`);
    });
    const put = vi.spyOn(api, "put").mockResolvedValue({ success: true });
    render(<UsersWorkbenchPage notify={vi.fn()} />);

    await openUserSettings();
    fireEvent.click(screen.getByRole("tab", { name: "服务授权" }));
    expect(await screen.findByLabelText("当前授权方式")).toHaveTextContent("当前使用套餐授权");
    expect(screen.queryByRole("radiogroup", { name: "服务授权方式" })).not.toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /自定义授权/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "解除套餐并切换为自定义授权" }));

    expect(screen.getByRole("dialog", { name: "解除套餐并切换为自定义授权" })).toBeInTheDocument();
    expect(put).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "解除套餐并切换" }));
    await waitFor(() => expect(put).toHaveBeenCalledWith("/api/admin/users/alice/service-authorization", {
      mode: "custom",
      custom: { fixed_node_grants: [], server_grants: [], forwarding_grants: [] },
    }));
  });

  it("shows the concrete processing warning when a service authorization succeeds with cleanup work", async () => {
    vi.spyOn(api, "get").mockImplementation(async (path) => {
      if (path.startsWith("/api/admin/users/management?")) return { users: [alice] };
      if (path === "/api/admin/packages") return { packages: [{ id: 2, name: "标准", traffic_limit_gb: 100, cycle_days: 30 }] };
      throw new Error(`unexpected GET ${path}`);
    });
    vi.spyOn(api, "put").mockResolvedValue({
      success: true,
      applied_users: ["alice"],
      results: [{
        username: "alice",
        mode: "custom",
        status: "applied",
        warnings: ["套餐订阅文件清理待重试"],
      }],
    });
    const notify = vi.fn();
    render(<UsersWorkbenchPage notify={notify} />);

    await openUserSettings();
    fireEvent.click(screen.getByRole("tab", { name: "服务授权" }));
    fireEvent.click(await screen.findByRole("button", { name: "解除套餐并切换为自定义授权" }));
    fireEvent.click(screen.getByRole("button", { name: "解除套餐并切换" }));

    await waitFor(() => expect(notify).toHaveBeenCalledWith(
      "已将 alice 切换为自定义授权；处理警告：套餐订阅文件清理待重试",
      "error",
    ));
  });

  it("treats a durable package assignment as authoritative over a stale custom mode", async () => {
    const staleModeUser = { ...alice, authorization_mode: "custom" as const };
    vi.spyOn(api, "get").mockImplementation(async (path) => {
      if (path.startsWith("/api/admin/users/management?")) return { users: [staleModeUser] };
      if (path === "/api/admin/packages") return { packages: [{ id: 2, name: "标准", traffic_limit_gb: 100, cycle_days: 30 }] };
      throw new Error(`unexpected GET ${path}`);
    });
    render(<UsersWorkbenchPage notify={vi.fn()} />);

    await openUserSettings();
    fireEvent.click(screen.getByRole("tab", { name: "服务授权" }));

    expect(await screen.findByLabelText("当前授权方式")).toHaveTextContent("当前使用套餐授权");
    expect(screen.queryByRole("radiogroup", { name: "服务授权方式" })).not.toBeInTheDocument();
    expect(screen.queryByText("固定节点授权")).not.toBeInTheDocument();
    expect(screen.queryByText("服务器授权")).not.toBeInTheDocument();
    expect(screen.queryByText("转发线路授权")).not.toBeInTheDocument();
  });

  it("retries a failed package list in one user's service authorization panel", async () => {
    let packageAttempts = 0;
    vi.spyOn(api, "get").mockImplementation(async (path) => {
      if (path.startsWith("/api/admin/users/management?")) return { users: [alice] };
      if (path === "/api/admin/packages") {
        packageAttempts += 1;
        if (packageAttempts === 1) throw new Error("套餐列表暂不可用");
        return { packages: [{ id: 2, name: "标准" }] };
      }
      throw new Error(`unexpected GET ${path}`);
    });
    render(<UsersWorkbenchPage notify={vi.fn()} />);

    await openUserSettings();
    fireEvent.click(screen.getByRole("tab", { name: "服务授权" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("套餐列表暂不可用");
    fireEvent.click(screen.getByRole("button", { name: "重试" }));

    expect(await screen.findByRole("option", { name: /标准/ })).toBeInTheDocument();
    expect(packageAttempts).toBe(2);
  });

  it("hides AnyDoor nodes and keeps routed forwarding nodes in user node limits panel", async () => {
    vi.spyOn(api, "get").mockImplementation(async (path) => {
      if (path.startsWith("/api/admin/users/management?")) return { users: [alice] };
      if (path === "/api/admin/nodes") {
        return {
          nodes: [
            { id: 10, node_name: "HK 路由转发 01", protocol: "shadowsocks", node_type: "routed", inbound_tag: "inbound-568", enabled: true },
            { id: 11, node_name: "阿里云 任意门 01", protocol: "dokodemo-door", node_type: "physical", inbound_tag: "inbound-2133", enabled: true },
            { id: 12, node_name: "friend | Tunnel", protocol: "shadowsocks", node_type: "forwarded", inbound_tag: "anydoor-node-41", enabled: true },
          ],
        };
      }
      throw new Error(`unexpected GET ${path}`);
    });
    render(<UsersWorkbenchPage notify={vi.fn()} />);

    await openUserSettings();
    fireEvent.click(screen.getByRole("tab", { name: "节点与设备" }));

    expect(await screen.findByText("HK 路由转发 01")).toBeInTheDocument();
    expect(screen.getByText(/路由转发 · shadowsocks/)).toBeInTheDocument();
    expect(screen.queryByText("阿里云 任意门 01")).not.toBeInTheDocument();
    expect(screen.queryByText("friend | Tunnel")).not.toBeInTheDocument();
  });
});
