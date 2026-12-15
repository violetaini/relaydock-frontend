import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";
import { SettingsWorkbenchPage } from "./settings-workbench";

vi.hoisted(() => {
  (globalThis as unknown as { process: { env: { NODE_ENV?: string } } }).process.env.NODE_ENV = "test";
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

function mockCompleteSettings(overrides: Record<string, unknown> = {}, failingPath = "") {
  const responses: Record<string, unknown> = {
    "/api/admin/system-settings/master-url": { master_url: "https://old.example.com" },
    "/api/admin/system-settings/default-theme": { default_theme: "flat" },
    "/api/admin/system-settings/login-wallpaper": { login_wallpaper: "" },
    "/api/admin/system-settings/branding": { name: "RelayDock", logo: "", favicon: "" },
    "/api/admin/system-settings/intervals": { speed_collect_interval: 3, traffic_collect_interval: 60, traffic_check_interval: 120, heartbeat_interval: 30, report_interval: 5 },
    "/api/system-config/refetch-interval": { refetch_interval_ms: 5000 },
    "/api/admin/system-settings/probe-disguise": { enabled: false, title: "", server_ids: [], show_name: false },
    "/api/admin/remote-servers": { success: true, servers: [] },
    "/api/admin/system-settings/short-link": { enable_short_link: true },
    "/api/admin/system-settings/node-name-multiplier-prefix": { enabled: false, left: "[", right: "]" },
    "/api/admin/system-settings/override-scripts": { enable_override_scripts: false },
    "/api/admin/system-settings/subscription-output-format": { subscription_output_format: "yaml" },
    "/api/admin/system-settings/silent-mode": { silent_mode: false, silent_mode_timeout: 15 },
    "/api/admin/system-settings/management-features": { enable_management_features: true },
    "/api/admin/system-settings/root-short-links": { enable_root_short_links: false },
    "/api/admin/system-settings/agent-log": { agent_log_enabled: false },
    "/api/admin/rule-templates": { templates: [] },
    "/api/admin/system-settings/default-template": { default_template_filename: "" },
    "/api/admin/system-settings/redeem-template": { redeem_template: "" },
    "/api/admin/security-settings": {
      login_rate_max_attempts: 5, login_rate_window_minutes: 60, login_rate_lock_minutes: 60,
      brute_force_enabled: true, brute_force_max_failures: 5, brute_force_window_minutes: 1440,
      brute_force_block_minutes: 1440, sub_rate_enabled: true, sub_rate_limit: 60,
      sub_rate_window_minutes: 1, skip_local_ip: true, turnstile_site_key: "", turnstile_secret_key: "",
    },
    "/api/admin/system-settings/require-encryption": { require_encryption: false },
    "/api/admin/system-settings/user-permissions": { config: { pages: [], quota_template: 0, quota_override: 0, quota_subscribe: 0, routed_outbound_enabled: false, quota_routed_outbound: 2, daily_limit_routed_outbound: 5 } },
    "/api/admin/notify-config": { notify_enabled: false },
    "/api/admin/system-settings/tgbot": { enabled: false, bot_token: "", admin_tg_ids: [], webapp_dev_preview: false, running: false, bot_url: "" },
    "/api/admin/oauth/config": {
      github_enabled: false,
      github_client_id: "",
      github_client_secret: "",
      google_enabled: false,
      google_client_id: "",
      google_client_secret: "",
      oidc_enabled: false,
      oidc_issuer: "",
      oidc_client_id: "",
      oidc_client_secret: "",
      oidc_display_name: "OIDC",
      auto_register: true,
      auto_link_email: true,
      callback_urls: {
        github: "https://old.example.com/api/oauth/github/callback",
        google: "https://old.example.com/api/oauth/google/callback",
        oidc: "https://old.example.com/api/oauth/oidc/callback",
      },
    },
    "/api/admin/system-settings/api-token": { token: "" },
    "/api/admin/system-settings/panel-auto-update": { auto_update_panel: true },
    "/api/admin/system-settings/server-recycle-bin": { server_recycle_retention_days: 7 },
    "/api/admin/update/check": {
      current_version: "0.5.0", latest_version: "0.5.0", has_update: false,
      release_url: "https://github.com/violetaini/relaydock/releases/tag/v0.5.0",
      download_url: "", release_notes: "", deployment_mode: "standalone",
      update_scope: "full", external_web_root: false, can_apply: true,
    },
    "/api/admin/speedtest/mihomo-status": {
      success: true,
      status: {
        ready: true, path: "data/bin/mihomo", source: "managed",
        current_version: "1.19.29", target_version: "1.19.29",
        manageable: true, update_available: false,
      },
    },
    "/api/user/debug/status": { enabled: false },
    "/api/user/config": {
      force_sync_external: true, match_rule: "server_port", sync_scope: "saved_only",
      keep_node_name: true, cache_expire_minutes: 30, sync_traffic: true,
      node_name_filter: "剩余|流量", append_sub_info: false, custom_rules_enabled: true,
      enable_short_link: true, use_new_template_system: true, enable_proxy_provider: false,
      node_order: [9, 3], proxy_groups_source_url: "https://groups.example/config.yaml",
      client_compatibility_mode: true,
    },
    ...overrides,
  };
  return vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
    if (path === failingPath) throw new Error("setting unavailable");
    if (!(path in responses)) throw new Error(`unexpected GET ${path}`);
    const response = responses[path];
    if (typeof response === "function") return await (response as () => unknown)() as T;
    return response as T;
  });
}

async function openSettingsGroup(name: string) {
  const tab = await screen.findByRole("tab", { name });
  fireEvent.click(tab);
  return tab;
}

describe("settings workbench", () => {
  it("lets the administrator update an Arcway-managed Mihomo core", async () => {
    mockCompleteSettings({
      "/api/admin/speedtest/mihomo-status": {
        success: true,
        status: {
          ready: true, path: "data/bin/mihomo", source: "managed",
          current_version: "1.19.28", target_version: "1.19.29",
          manageable: true, update_available: true,
        },
      },
    });
    const post = vi.spyOn(api, "post").mockResolvedValue({
      success: true,
      status: {
        ready: true, path: "data/bin/mihomo", source: "managed",
        current_version: "1.19.29", target_version: "1.19.29",
        manageable: true, update_available: false,
      },
    });
    const notify = vi.fn();
    render(<SettingsWorkbenchPage notify={notify} />);

    await openSettingsGroup("维护");
    fireEvent.click(await screen.findByRole("button", { name: "更新到 1.19.29" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/speedtest/mihomo/install"));
    expect(notify).toHaveBeenCalledWith("主控 Mihomo 1.19.29 已就绪");
    expect(screen.getByRole("button", { name: "检查并更新" })).toBeInTheDocument();
  });

  it("lets the administrator recheck the backend Mihomo target when managed core is current", async () => {
    mockCompleteSettings();
    const post = vi.spyOn(api, "post").mockResolvedValue({
      success: true,
      status: {
        ready: true, path: "data/bin/mihomo", source: "managed",
        current_version: "1.19.29", target_version: "1.19.29",
        manageable: true, update_available: false,
      },
    });
    render(<SettingsWorkbenchPage notify={vi.fn()} />);

    await openSettingsGroup("维护");
    fireEvent.click(await screen.findByRole("button", { name: "检查并更新" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/speedtest/mihomo/install"));
  });

  it("does not offer automatic Mihomo installation on unsupported platforms", async () => {
    mockCompleteSettings({
      "/api/admin/speedtest/mihomo-status": {
        success: true,
        status: {
          ready: false, path: "", source: "none",
          current_version: "", target_version: "",
          manageable: false, update_available: false,
        },
      },
    });
    render(<SettingsWorkbenchPage notify={vi.fn()} />);

    await openSettingsGroup("维护");
    expect(await screen.findByText("当前平台不支持自动安装 Mihomo；请通过 MIHOMO_BIN 提供兼容核心。")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /安装.*Mihomo|安装上游最新版/ })).not.toBeInTheDocument();
  });

  it("loads and saves the general settings as a scoped group", async () => {
    mockCompleteSettings();
    const put = vi.spyOn(api, "put").mockResolvedValue({ success: true });
    const notify = vi.fn();
    render(<SettingsWorkbenchPage notify={notify} />);

    const url = await screen.findByRole("textbox", { name: "公开 URL" });
    fireEvent.change(url, { target: { value: "https://new.example.com/" } });
    fireEvent.change(screen.getByRole("textbox", { name: /^Agent 直连地址/ }), { target: { value: "https://agent.example.com/" } });
    fireEvent.click(screen.getByRole("button", { name: "保存基础设置" }));

    await waitFor(() => expect(put).toHaveBeenCalledWith("/api/admin/system-settings/master-url", { master_url: "https://new.example.com" }));
    expect(put).toHaveBeenCalledWith("/api/admin/system-settings/agent-master-url", { agent_master_url: "https://agent.example.com" });
    expect(put).toHaveBeenCalledWith("/api/admin/system-settings/intervals", expect.objectContaining({ report_interval: 5 }));
    expect(put).toHaveBeenCalledWith("/api/admin/system-settings/dashboard-refresh", { refetch_interval_ms: 5000 });
    expect(notify).toHaveBeenCalledWith("基础设置已保存");
  });

  it("configures the embedded Telegram bot and normalizes administrator IDs", async () => {
    mockCompleteSettings({
      "/api/admin/system-settings/tgbot": {
        enabled: true,
        bot_token: "1234****WXYZ",
        admin_tg_ids: [123456789],
        webapp_dev_preview: false,
        running: true,
        bot_url: "https://t.me/example_bot",
      },
    });
    const put = vi.spyOn(api, "put").mockImplementation(async <T,>(path: string, payload?: unknown): Promise<T> => {
      if (path !== "/api/admin/system-settings/tgbot") return { success: true } as T;
      return {
        ...(payload as object),
        bot_token: "1234****WXYZ",
        running: true,
        bot_url: "https://t.me/example_bot",
      } as T;
    });
    render(<SettingsWorkbenchPage notify={vi.fn()} />);

    await openSettingsGroup("Telegram Bot");
    expect(await screen.findByText("运行中")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Telegram Bot/ })).toHaveAttribute("href", "https://t.me/example_bot");
    expect(screen.queryByRole("link", { name: /打开 Telegram Bot/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Mini App/ })).not.toBeInTheDocument();
    const adminIDInput = screen.getByRole("textbox", { name: /^管理员 Telegram ID/ });
    expect(screen.getByText("123456789", { exact: true })).toBeInTheDocument();
    fireEvent.change(adminIDInput, { target: { value: "987654321, 123456789" } });
    fireEvent.keyDown(adminIDInput, { key: "Enter" });
    expect(screen.getByText("987654321", { exact: true })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("switch", { name: "允许本机浏览器预览 Mini App" }));
    const previewLink = screen.queryByRole("link", { name: /本机预览 Mini App/ });
    if (["localhost", "127.0.0.1", "::1"].includes(location.hostname)) {
      expect(previewLink).toHaveAttribute("href", new URL("/tg-app", location.origin).toString());
    } else {
      expect(previewLink).not.toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole("button", { name: "保存 Bot 设置" }));

    await waitFor(() => expect(put).toHaveBeenCalledWith("/api/admin/system-settings/tgbot", {
      enabled: true,
      bot_token: "1234****WXYZ",
      admin_tg_ids: [123456789, 987654321],
      webapp_dev_preview: true,
    }));
  });

  it("rejects invalid Telegram administrator IDs before saving", async () => {
    mockCompleteSettings();
    const put = vi.spyOn(api, "put").mockResolvedValue({ success: true });
    const notify = vi.fn();
    render(<SettingsWorkbenchPage notify={notify} />);

    await openSettingsGroup("Telegram Bot");
    fireEvent.change(await screen.findByRole("textbox", { name: /^管理员 Telegram ID/ }), { target: { value: "123456789, invalid" } });
    fireEvent.click(screen.getByRole("button", { name: "保存 Bot 设置" }));

    expect(put).not.toHaveBeenCalledWith("/api/admin/system-settings/tgbot", expect.anything());
    expect(notify).toHaveBeenCalledWith("管理员 Telegram ID 必须是正整数", "error");
  });

  it("removes a Telegram administrator ID without editing a delimiter string", async () => {
    mockCompleteSettings({
      "/api/admin/system-settings/tgbot": {
        enabled: true,
        bot_token: "1234****WXYZ",
        admin_tg_ids: [123456789, 987654321],
        webapp_dev_preview: false,
        running: true,
        bot_url: "https://t.me/example_bot",
      },
    });
    const put = vi.spyOn(api, "put").mockImplementation(async <T,>(_path: string, payload?: unknown): Promise<T> => payload as T);
    render(<SettingsWorkbenchPage notify={vi.fn()} />);

    await openSettingsGroup("Telegram Bot");
    await screen.findByRole("button", { name: "移除管理员 Telegram ID 123456789" });
    fireEvent.click(screen.getByRole("button", { name: "移除管理员 Telegram ID 123456789" }));
    fireEvent.click(screen.getByRole("button", { name: "保存 Bot 设置" }));

    await waitFor(() => expect(put).toHaveBeenCalledWith("/api/admin/system-settings/tgbot", expect.objectContaining({
      admin_tg_ids: [987654321],
    })));
  });

  it("enables the public probe by default when no persisted toggle exists", async () => {
    mockCompleteSettings({
      "/api/admin/system-settings/probe-disguise": { title: "", server_ids: [], show_name: false },
    });
    render(<SettingsWorkbenchPage notify={vi.fn()} />);

    expect(await screen.findByRole("switch", { name: "启用公开探针伪装" })).toHaveAttribute("aria-checked", "true");
  });

  it("saves project branding and applies it to the active console", async () => {
    mockCompleteSettings({
      "/api/admin/system-settings/branding": {
        name: "RelayDock", logo: "https://assets.example/original-logo.png", favicon: "",
      },
    });
    const put = vi.spyOn(api, "put").mockResolvedValue({ success: true });
    const onBrandingChange = vi.fn();
    render(<SettingsWorkbenchPage notify={vi.fn()} onBrandingChange={onBrandingChange} />);

    fireEvent.change(await screen.findByRole("textbox", { name: /项目名称/ }), { target: { value: "Northstar" } });
    fireEvent.change(screen.getByRole("textbox", { name: "项目 Logo URL" }), { target: { value: "/assets/northstar-logo.svg" } });
    fireEvent.change(screen.getByRole("textbox", { name: "浏览器图标 URL" }), { target: { value: "https://assets.example/northstar.ico" } });
    fireEvent.click(screen.getByRole("button", { name: "保存基础设置" }));

    await waitFor(() => expect(put).toHaveBeenCalledWith("/api/admin/system-settings/branding", {
      name: "Northstar",
      logo: "/assets/northstar-logo.svg",
      favicon: "https://assets.example/northstar.ico",
      login_background_mode:"fixed",login_background_urls:["https://api.timelessq.com/bing/random"],login_theme:"glass",login_title:"",login_subtitle:"",login_kicker:"",auto_sso:false,font_preset:"default",tw_flag_style:"default",
    }));
    expect(onBrandingChange).toHaveBeenCalledWith({
      name: "Northstar",
      logo: "/assets/northstar-logo.svg",
      favicon: "https://assets.example/northstar.ico",
      login_background_mode:"fixed",login_background_urls:["https://api.timelessq.com/bing/random"],login_theme:"glass",login_title:"",login_subtitle:"",login_kicker:"",auto_sso:false,font_preset:"default",tw_flag_style:"default",
    });
  });

  it("reconciles the live theme and branding after a partially successful general save", async () => {
    let branding = { name: "RelayDock", logo: "", favicon: "" };
    let theme = "flat";
    mockCompleteSettings({
      "/api/admin/system-settings/branding": () => branding,
      "/api/admin/system-settings/default-theme": () => ({ default_theme: theme }),
    });
    vi.spyOn(api, "put").mockImplementation(async <T,>(path: string, payload?: unknown): Promise<T> => {
      if (path === "/api/admin/system-settings/branding") branding = payload as typeof branding;
      if (path === "/api/admin/system-settings/default-theme") theme = (payload as { default_theme: string }).default_theme;
      if (path === "/api/admin/system-settings/intervals") throw new Error("interval write failed");
      return { success: true } as T;
    });
    const onBrandingChange = vi.fn();
    render(<SettingsWorkbenchPage notify={vi.fn()} onBrandingChange={onBrandingChange} />);

    fireEvent.change(await screen.findByRole("textbox", { name: /项目名称/ }), { target: { value: "Northstar" } });
    fireEvent.change(screen.getByRole("combobox", { name: "默认主题" }), { target: { value: "pixel" } });
    onBrandingChange.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "保存基础设置" }));

    await waitFor(() => expect(screen.getByText(/采集间隔保存失败/)).toBeInTheDocument());
    expect(onBrandingChange).toHaveBeenCalledWith({ name: "Northstar", logo: "", favicon: "",login_background_mode:"fixed",login_background_urls:["https://api.timelessq.com/bing/random"],login_theme:"glass",login_title:"",login_subtitle:"",login_kicker:"",auto_sso:false,font_preset:"default",tw_flag_style:"default" });
    expect(document.documentElement.dataset.styleTheme).toBe("pixel");
  });

  it("keeps public probe server selection compact until the picker is confirmed", async () => {
    mockCompleteSettings({
      "/api/admin/system-settings/probe-disguise": {
        enabled: true,
        title: "状态页",
        server_ids: [11, 12],
        show_name: true,
        metric_cpu: true,
        metric_mem: true,
        metric_disk: true,
        metric_traffic: true,
        metric_speed: true,
      },
      "/api/admin/remote-servers": {
        success: true,
        servers: [
          { id: 11, name: "Edge Hong Kong", ip_address: "203.0.113.11" },
          { id: 12, name: "Edge Tokyo", ip_address: "203.0.113.12" },
          { id: 13, name: "Oracle Seoul", ip_address: "203.0.113.13" },
        ],
      },
    });
    render(<SettingsWorkbenchPage notify={vi.fn()} />);

    await screen.findByRole("heading", { name: "伪装" });
    const compactField = screen.getByText("服务器").closest(".probe-server-field") as HTMLElement;
    expect(within(compactField).getByText("已选择 2 / 3")).toBeInTheDocument();
    expect(within(compactField).queryByRole("checkbox")).not.toBeInTheDocument();

    fireEvent.click(within(compactField).getByRole("button", { name: "选择" }));
    const dialog = screen.getByRole("dialog", { name: "选择服务器" });
    const seoul = within(dialog).getByRole("checkbox", { name: /Oracle Seoul/ });
    expect(seoul).not.toBeChecked();
    fireEvent.click(seoul);
    fireEvent.click(within(dialog).getByRole("button", { name: "取消" }));
    expect(within(compactField).getByText("已选择 2 / 3")).toBeInTheDocument();

    fireEvent.click(within(compactField).getByRole("button", { name: "选择" }));
    const confirmedDialog = screen.getByRole("dialog", { name: "选择服务器" });
    fireEvent.click(within(confirmedDialog).getByRole("checkbox", { name: /Oracle Seoul/ }));
    fireEvent.click(within(confirmedDialog).getByRole("button", { name: "完成" }));
    expect(within(compactField).getByText("默认全部 / 3")).toBeInTheDocument();
  });

  it("keeps the default probe selection dynamic", async () => {
    mockCompleteSettings({
      "/api/admin/system-settings/probe-disguise": {
        enabled: true,
        title: "状态页",
        server_ids: [11, 12, 99],
        server_ids_default: true,
        show_name: true,
      },
      "/api/admin/remote-servers": {
        success: true,
        servers: [
          { id: 11, name: "Edge Hong Kong", ip_address: "203.0.113.11" },
          { id: 12, name: "Edge Tokyo", ip_address: "203.0.113.12" },
        ],
      },
    });
    const put = vi.spyOn(api, "put").mockResolvedValue({ success: true });
    render(<SettingsWorkbenchPage notify={vi.fn()} />);

    const compactField = (await screen.findByText("服务器")).closest(".probe-server-field") as HTMLElement;
    expect(within(compactField).getByText("默认全部 / 2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "保存基础设置" }));
    await waitFor(() => expect(put).toHaveBeenCalledWith("/api/admin/system-settings/probe-disguise", expect.objectContaining({ server_ids_default: true })));
    const defaultProbeCall = put.mock.calls.find(([path]) => path === "/api/admin/system-settings/probe-disguise");
    expect(defaultProbeCall?.[1]).not.toHaveProperty("server_ids");
  });

  it("drops deleted servers from the explicit probe selection", async () => {
    mockCompleteSettings({
      "/api/admin/system-settings/probe-disguise": {
        enabled: true,
        title: "状态页",
        server_ids: [11, 99],
        server_ids_default: false,
        show_name: true,
      },
      "/api/admin/remote-servers": {
        success: true,
        servers: [
          { id: 11, name: "Edge Hong Kong", ip_address: "203.0.113.11" },
          { id: 12, name: "Edge Tokyo", ip_address: "203.0.113.12" },
        ],
      },
    });
    render(<SettingsWorkbenchPage notify={vi.fn()} />);

    const compactField = (await screen.findByText("服务器")).closest(".probe-server-field") as HTMLElement;
    expect(within(compactField).getByText("已选择 1 / 2")).toBeInTheDocument();
    fireEvent.click(within(compactField).getByRole("button", { name: "选择" }));
    const dialog = screen.getByRole("dialog", { name: "选择服务器" });
    expect(within(dialog).getByText("已选择 1 / 2")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "全选" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "取消全选" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "完成" }));
    expect(within(compactField).getByText("未选择 / 2")).toBeInTheDocument();
  });

  it("loads and saves the full user subscription contract without overwriting node order", async () => {
    mockCompleteSettings();
    const put = vi.spyOn(api, "put").mockResolvedValue({ success: true });
    render(<SettingsWorkbenchPage notify={vi.fn()} />);

    await openSettingsGroup("订阅");
    expect(await screen.findByRole("combobox", { name: "节点匹配规则" })).toHaveValue("server_port");
    expect(screen.getByRole("spinbutton", { name: "缓存有效期（分钟）" })).toHaveValue(30);
    expect(screen.getByRole("textbox", { name: "复制模板" })).toHaveAttribute("rows", "10");
    fireEvent.change(screen.getByRole("combobox", { name: "同步范围" }), { target: { value: "all" } });
    fireEvent.click(screen.getByRole("switch", { name: "节点名称附加剩余流量与到期信息" }));
    fireEvent.click(screen.getByRole("button", { name: "保存订阅设置" }));

    await waitFor(() => expect(put).toHaveBeenCalledWith("/api/user/config", expect.objectContaining({
      force_sync_external: true,
      match_rule: "server_port",
      sync_scope: "all",
      keep_node_name: true,
      cache_expire_minutes: 30,
      sync_traffic: true,
      node_name_filter: "剩余|流量",
      append_sub_info: true,
      enable_short_link: true,
      use_new_template_system: true,
      enable_proxy_provider: false,
      proxy_groups_source_url: "https://groups.example/config.yaml",
      client_compatibility_mode: true,
    })));
    const configCall = put.mock.calls.find(([path]) => path === "/api/user/config");
    expect(configCall?.[1]).not.toHaveProperty("node_order");
    expect(put).toHaveBeenCalledWith("/api/admin/system-settings/management-features", { enable_management_features: true });
    expect(put).toHaveBeenCalledWith("/api/admin/system-settings/root-short-links", { enable_root_short_links: false });
  });

  it("saves security thresholds without dropping masked Turnstile secrets", async () => {
    mockCompleteSettings({
      "/api/admin/security-settings": {
        login_rate_max_attempts: 7, login_rate_window_minutes: 30, login_rate_lock_minutes: 45,
        brute_force_enabled: true, brute_force_max_failures: 6, brute_force_window_minutes: 120,
        brute_force_block_minutes: 240, sub_rate_enabled: true, sub_rate_limit: 40,
        sub_rate_window_minutes: 2, skip_local_ip: true,
        turnstile_site_key: "1x00000000000000000000AA", turnstile_secret_key: "1x00****AA",
      },
    });
    const put = vi.spyOn(api, "put").mockResolvedValue({ success: true });
    render(<SettingsWorkbenchPage notify={vi.fn()} />);

    await openSettingsGroup("安全");
    await screen.findByRole("button", { name: "保存安全设置" });
    fireEvent.click(screen.getByRole("button", { name: "保存安全设置" }));

    await waitFor(() => expect(put).toHaveBeenCalledWith("/api/admin/security-settings", expect.objectContaining({
      login_rate_max_attempts: 7,
      turnstile_secret_key: "1x00****AA",
    })));
  });

  it("keeps loaded settings visible but blocks saving when one persisted setting failed", async () => {
    mockCompleteSettings({}, "/api/admin/system-settings/short-link");
    const put = vi.spyOn(api, "put").mockResolvedValue({ success: true });
    render(<SettingsWorkbenchPage notify={vi.fn()} />);

    expect(await screen.findByText(/部分设置未能加载：订阅短链/)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "公开 URL" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "保存基础设置" })).toBeDisabled();
    await openSettingsGroup("订阅");
    expect(screen.getByRole("button", { name: "保存订阅设置" })).toBeDisabled();
    expect(screen.getByRole("navigation", { name: "设置分组" })).toBeInTheDocument();
    expect(screen.getByRole("tablist", { name: "设置分组" })).toBeInTheDocument();
    expect(put).not.toHaveBeenCalled();
  });

  it("shows one accessible setting panel and supports tab keyboard navigation", async () => {
    mockCompleteSettings();
    location.hash = "#/settings";
    render(<SettingsWorkbenchPage notify={vi.fn()} />);

    const tablist = await screen.findByRole("tablist", { name: "设置分组" });
    const generalTab = within(tablist).getByRole("tab", { name: "基础" });
    const securityTab = within(tablist).getByRole("tab", { name: "安全" });
    expect(within(tablist).queryByRole("tab", { name: "插件市场" })).not.toBeInTheDocument();
    const permissionsTab = within(tablist).getByRole("tab", { name: "权限" });
    const maintenanceTab = within(tablist).getByRole("tab", { name: "维护" });
    expect(within(tablist).queryByRole("tab", { name: "账户" })).not.toBeInTheDocument();
    expect(generalTab).toHaveAttribute("aria-selected", "true");
    expect(generalTab).toHaveAttribute("aria-controls", "settings-general");
    expect(generalTab).toHaveAttribute("tabindex", "0");
    expect(securityTab).toHaveAttribute("tabindex", "-1");
    expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
    expect(screen.getByRole("tabpanel", { name: "基础" })).toBeVisible();
    fireEvent.change(screen.getByRole("textbox", { name: "公开 URL" }), { target: { value: "https://draft.example.com" } });

    fireEvent.click(securityTab);
    expect(securityTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
    expect(screen.getByRole("tabpanel", { name: "安全" })).toBeVisible();
    expect(document.getElementById("settings-general")).toHaveAttribute("hidden");

    securityTab.focus();
    fireEvent.keyDown(securityTab, { key: "ArrowRight" });
    expect(permissionsTab).toHaveFocus();
    expect(permissionsTab).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(permissionsTab, { key: "End" });
    expect(maintenanceTab).toHaveFocus();
    fireEvent.keyDown(maintenanceTab, { key: "ArrowRight" });
    expect(generalTab).toHaveFocus();
    fireEvent.keyDown(generalTab, { key: "ArrowLeft" });
    expect(maintenanceTab).toHaveFocus();
    fireEvent.keyDown(maintenanceTab, { key: "Home" });
    expect(generalTab).toHaveFocus();
    expect(screen.getByRole("textbox", { name: "公开 URL" })).toHaveValue("https://draft.example.com");
    expect(location.hash).toBe("#/settings");
    location.hash = "";
  });

  it("shows the host update command and blocks in-container updates for Docker", async () => {
    mockCompleteSettings({
      "/api/admin/update/check": {
        current_version: "0.5.0", latest_version: "0.6.0", has_update: true,
        release_url: "https://github.com/violetaini/relaydock/releases/tag/v0.6.0",
        download_url: "", release_notes: "Docker release", deployment_mode: "docker",
        update_scope: "none", external_web_root: false, can_apply: false,
        warning: "Docker 部署需要在宿主机拉取新镜像。",
      },
    });
    render(<SettingsWorkbenchPage notify={vi.fn()} />);

    await openSettingsGroup("维护");
    expect(await screen.findByRole("heading", { name: "系统更新" })).toBeInTheDocument();
    expect(screen.getByText("Docker 部署需要在宿主机拉取新镜像。")).toBeInTheDocument();
    expect(screen.getByText("docker compose pull && docker compose up -d")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "立即更新" })).toBeDisabled();
  });

  it("does not expose legacy updater behavior before the backend declares it safe", async () => {
    mockCompleteSettings({
      "/api/admin/update/check": {
        current_version: "0.5.0", latest_version: "0.5.1", has_update: true,
        release_url: "", download_url: "https://example.com/arcway", release_notes: "",
      },
    });
    render(<SettingsWorkbenchPage notify={vi.fn()} />);

    await openSettingsGroup("维护");
    expect(await screen.findByText("当前后端尚未提供安全的网页更新能力，请先按 README 使用命令行更新。")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "立即更新" })).toBeDisabled();
  });

  it("groups legacy internal update assets under the backend row", async () => {
    mockCompleteSettings({
      "/api/admin/update/check": {
        current_version: "0.6.7", latest_version: "0.6.8", has_update: true,
        release_url: "https://github.com/violetaini/relaydock/releases/tag/v0.6.8",
        download_url: "", release_notes: "Release", deployment_mode: "standalone",
        update_scope: "full", external_web_root: false, can_apply: true,
        components: [
          { name: "control_plane", label: "控制端程序", current_version: "0.6.7", target_version: "0.6.8", action: "update", status: "pending", required: true },
          { name: "guard", label: "守卫资产", current_version: "0.6.7", target_version: "0.6.8", action: "update", status: "pending", required: true },
          { name: "speedtester", label: "测速安装资产", current_version: "0.1.0", target_version: "0.6.8", action: "update", status: "pending", required: true },
          { name: "web", label: "外置前端", current_version: "0.6.7", target_version: "0.6.8", action: "update", status: "pending", required: true },
        ],
      },
    });
    render(<SettingsWorkbenchPage notify={vi.fn()} />);

    await openSettingsGroup("维护");
    const components = await screen.findByLabelText("发布组件");
    expect(within(components).getByText("后端")).toBeInTheDocument();
    expect(within(components).getByText("前端")).toBeInTheDocument();
    expect(within(components).queryByText("控制端程序")).not.toBeInTheDocument();
    expect(within(components).queryByText("守卫资产")).not.toBeInTheDocument();
    expect(within(components).queryByText("测速安装资产")).not.toBeInTheDocument();
    expect(within(components).queryByText("外置前端")).not.toBeInTheDocument();
  });

  it("streams an authenticated update and recovers after the restart disconnect", async () => {
    let checkCount = 0;
    const get = mockCompleteSettings({
      "/api/admin/update/check": () => {
        checkCount += 1;
        return checkCount === 1 ? {
          current_version: "0.5.0", latest_version: "0.6.0", has_update: true,
          release_url: "https://github.com/violetaini/relaydock/releases/tag/v0.6.0",
          download_url: "https://example.com/arcway", release_notes: "New release",
          deployment_mode: "standalone", update_scope: "full", external_web_root: false, can_apply: true,
        } : {
          current_version: "0.6.0", latest_version: "0.6.0", has_update: false,
          release_url: "https://github.com/violetaini/relaydock/releases/tag/v0.6.0",
          download_url: "", release_notes: "New release", deployment_mode: "standalone",
          update_scope: "full", external_web_root: false, can_apply: true,
        };
      },
      "/api/admin/update/status": { current_version: "0.6.0" },
    });
    localStorage.setItem("arcway-session-token", "admin-session");
    const encoder = new TextEncoder();
    const reader = {
      read: vi.fn()
        .mockResolvedValueOnce({
          done: false,
          value: encoder.encode([
            'data: {"step":"checking","progress":0,"message":"正在检查版本"}',
            'data: {"step":"replacing","progress":0,"message":"正在替换文件"}',
            'data: {"step":"restarting","progress":0,"message":"正在重启服务"}',
          ].join("\n\n") + "\n\n"),
        })
        .mockRejectedValueOnce(new Error("connection closed during restart")),
    };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ "content-type": "text/event-stream" }),
      body: { getReader: () => reader },
    } as unknown as Response);
    vi.stubGlobal("fetch", fetchMock);
    const notify = vi.fn();
    render(<SettingsWorkbenchPage notify={notify} />);

    await openSettingsGroup("维护");
    await screen.findByText("发现新版本");
    fireEvent.click(screen.getByRole("button", { name: "立即更新" }));
    expect(screen.getByRole("dialog", { name: "更新到 0.6.0" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "确认更新" }));

    expect(await screen.findByText("更新完成，当前版本 0.6.0")).toBeInTheDocument();
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(fetchMock.mock.calls[0][0]).toBe("/api/admin/update/apply-sse?version=0.6.0");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("same-origin");
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer admin-session");
    expect(new Headers(init.headers).get("Accept")).toBe("text/event-stream");
    expect(get.mock.calls.some(([path]) => path === "/api/admin/update/status")).toBe(true);
    expect(notify).toHaveBeenCalledWith("系统已更新到 0.6.0");
  });

  it("commits an external frontend release without waiting for a backend version change", async () => {
    let checkCount = 0;
    const components = [
      { name: "web", label: "前端", current_version: "v0.6.4", target_version: "v0.6.5", action: "update", status: "pending", required: true },
      { name: "control_plane", label: "后端", current_version: "0.6.4", target_version: "0.6.4", action: "unchanged", status: "current", required: true },
    ];
    const get = mockCompleteSettings({
      "/api/admin/update/check": () => {
        checkCount += 1;
        return checkCount === 1 ? {
          current_version: "0.6.4", latest_version: "0.6.4", has_update: true,
          release_url: "https://github.com/violetaini/relaydock/releases/tag/v0.6.5",
          download_url: "https://example.com/release", release_notes: "External frontend release",
          deployment_mode: "standalone", update_scope: "full", external_web_root: true, can_apply: true,
          product_release: "v0.6.4", target_release: "v0.6.5", api_contract: 2,
          managed_external_web: true, transaction_state: "idle", components,
        } : {
          current_version: "0.6.4", latest_version: "0.6.4", has_update: false,
          release_url: "https://github.com/violetaini/relaydock/releases/tag/v0.6.5",
          download_url: "", release_notes: "External frontend release",
          deployment_mode: "standalone", update_scope: "full", external_web_root: true, can_apply: true,
          product_release: "v0.6.5", target_release: "v0.6.5", api_contract: 2,
          managed_external_web: true, transaction_state: "committed", components,
        };
      },
      "/api/admin/update/status": {
        current_version: "0.6.4", product_release: "v0.6.5", target_release: "v0.6.5",
        api_contract: 2, managed_external_web: true, transaction_state: "committed", components,
      },
    });
    const encoder = new TextEncoder();
    const reader = {
      read: vi.fn()
        .mockResolvedValueOnce({
          done: false,
          value: encoder.encode([
            'data: {"step":"staging_web","progress":100,"message":"前端已暂存"}',
            'data: {"step":"activating","progress":0,"message":"正在切换发布"}',
            'data: {"step":"health_check","progress":0,"message":"正在验证服务"}',
            'data: {"step":"done","progress":100,"message":"发布已提交"}',
          ].join("\n\n") + "\n\n"),
        })
        .mockResolvedValueOnce({ done: true, value: undefined }),
    };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ "content-type": "text/event-stream" }),
      body: { getReader: () => reader },
    } as unknown as Response);
    vi.stubGlobal("fetch", fetchMock);
    const notify = vi.fn();
    render(<SettingsWorkbenchPage notify={notify} />);

    await openSettingsGroup("维护");
    expect(await screen.findByText("前端")).toBeInTheDocument();
    expect(screen.getByText("保持")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "立即更新" }));
    expect(screen.getByRole("dialog", { name: "更新到 v0.6.5" })).toBeInTheDocument();
    expect(screen.getByText(/同一事务中更新前端/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "确认更新" }));

    expect(await screen.findByText("更新完成，当前发布 v0.6.5")).toBeInTheDocument();
    expect(fetchMock.mock.calls[0][0]).toBe("/api/admin/update/apply-sse?version=0.6.4&release=v0.6.5");
    expect(get.mock.calls.some(([path]) => path === "/api/admin/update/status")).toBe(true);
    expect(notify).toHaveBeenCalledWith("系统已更新到 v0.6.5");
  });

  it("shows an SSE update failure without waiting for a restart", async () => {
    mockCompleteSettings({
      "/api/admin/update/check": {
        current_version: "0.5.0", latest_version: "0.6.0", has_update: true,
        release_url: "", download_url: "https://example.com/arcway", release_notes: "",
        deployment_mode: "standalone", update_scope: "backend_only", external_web_root: true, can_apply: true,
      },
    });
    const encoder = new TextEncoder();
    const reader = {
      read: vi.fn()
        .mockResolvedValueOnce({ done: false, value: encoder.encode('data: {"step":"error","progress":0,"message":"更新包校验失败"}\n\n') })
        .mockResolvedValueOnce({ done: true, value: undefined }),
    };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ "content-type": "text/event-stream" }),
      body: { getReader: () => reader },
    } as unknown as Response));
    const notify = vi.fn();
    render(<SettingsWorkbenchPage notify={notify} />);

    await openSettingsGroup("维护");
    await screen.findByText("发现新版本");
    fireEvent.click(screen.getByRole("button", { name: "立即更新" }));
    fireEvent.click(screen.getByRole("button", { name: "确认更新" }));

    expect(await screen.findByText("更新包校验失败", { selector: ".system-update-error" })).toBeInTheDocument();
    expect(notify).toHaveBeenCalledWith("更新包校验失败", "error");
  });

  it("loads and saves oauth / sso configuration", async () => {
    mockCompleteSettings();
    const post = vi.spyOn(api, "post").mockResolvedValue({ status: "saved" });
    const notify = vi.fn();
    render(<SettingsWorkbenchPage notify={notify} />);

    await openSettingsGroup("快捷登录");
    expect(await screen.findByText("启用 GitHub 快捷登录")).toBeInTheDocument();

    fireEvent.click(screen.getByText("启用 GitHub 快捷登录"));

    fireEvent.click(screen.getByRole("button", { name: "保存快捷登录设置" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/oauth/config", expect.objectContaining({
      github_enabled: true,
      auto_register: true,
      auto_link_email: true,
    })));
    expect(notify).toHaveBeenCalledWith("快捷登录设置已保存");
  });

  it("merges account and API credentials into the permissions group", async () => {
    mockCompleteSettings({
      "/api/admin/system-settings/api-token": { token: "token-sample-123" },
      "/api/user/2fa/status": { success: true, enabled: false },
    });
    const put = vi.spyOn(api, "put").mockResolvedValue({ status: "saved" });
    const post = vi.spyOn(api, "post").mockResolvedValue({ token: "token-new-456" });
    const notify = vi.fn();
    render(<SettingsWorkbenchPage notify={notify} />);

    await openSettingsGroup("权限");
    expect(await screen.findByRole("heading", { name: "普通用户页面" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "普通用户页面" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "管理 API Token" })).toBeInTheDocument();
    expect(screen.getByText("token-sample-123")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "账号安全" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "重新生成 Token" }));
    const confirmDialog = await screen.findByRole("dialog", { name: "重新生成 API Token" });
    fireEvent.click(within(confirmDialog).getByRole("button", { name: "确认重新生成" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/system-settings/api-token/regenerate"));
    expect(await screen.findByText("token-new-456")).toBeInTheDocument();

    expect(screen.getByLabelText("转发管理")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("转发管理"));
    fireEvent.click(screen.getByRole("button", { name: "保存用户权限" }));
    await waitFor(() => expect(put).toHaveBeenCalledWith(
      "/api/admin/system-settings/user-permissions",
      expect.objectContaining({ pages: expect.arrayContaining(["forwarding"]) }),
    ));
    expect(notify).toHaveBeenCalledWith("普通用户权限已更新");
  });

  it("supports sharing the user Mini App TG Bot and configuring SMTP or third-party email channels", async () => {
    mockCompleteSettings({
      "/api/admin/system-settings/tgbot": {
        enabled: true,
        bot_token: "****9999",
        admin_tg_ids: [123456789],
        webapp_dev_preview: false,
        running: true,
        bot_url: "https://t.me/shared_bot",
      },
      "/api/admin/notify-config": {
        notify_enabled: true,
        telegram_use_user_bot: false,
        telegram_bot_token: "",
        telegram_chat_id: "123456789",
        email_enabled: false,
        email_provider: "smtp",
        smtp_security: "starttls",
        smtp_port: 587,
      },
    });
    const put = vi.spyOn(api, "put").mockResolvedValue({ status: "ok" });
    const post = vi.spyOn(api, "post").mockResolvedValue({ status: "ok" });
    const notify = vi.fn();
    render(<SettingsWorkbenchPage notify={notify} />);

    await openSettingsGroup("通知");
    const shareSwitch = await screen.findByRole("switch", { name: /共用用户自助 Bot/ });
    fireEvent.click(shareSwitch);
    expect(screen.queryByLabelText("通知 Bot Token")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("switch", { name: "启用邮件通知" }));

    expect(screen.getByLabelText("发件人名称").closest(".settings-fields-grid-2")).toContainElement(screen.getByLabelText("发件人邮箱"));
    expect(screen.getByLabelText("SMTP 用户名").closest(".settings-fields-grid-2")).toContainElement(screen.getByLabelText("SMTP 密码 / 授权码"));

    fireEvent.change(screen.getByLabelText("发送方式 / 服务商"), { target: { value: "mailgun" } });
    expect(screen.getByLabelText("Mailgun API Key").closest(".settings-fields-grid-2")).toContainElement(screen.getByLabelText("Mailgun 区域"));

    fireEvent.change(screen.getByLabelText("发送方式 / 服务商"), { target: { value: "webhook" } });
    expect(screen.getByLabelText("HTTP 接口地址").closest(".settings-fields-grid-2")).toContainElement(screen.getByLabelText("Bearer Token（可选）"));

    fireEvent.change(screen.getByLabelText("发送方式 / 服务商"), { target: { value: "resend" } });
    expect(screen.getByLabelText("Resend API Key").closest(".settings-fields-grid-2")).toContainElement(screen.getByLabelText("自定义 API 地址（可选）"));
    fireEvent.change(screen.getByLabelText("发件人邮箱"), { target: { value: "noreply@example.com" } });
    fireEvent.change(screen.getByLabelText("接收通知邮箱", { exact: false }), { target: { value: "admin@example.com" } });
    fireEvent.change(screen.getByLabelText("Resend API Key"), { target: { value: "re_test_key" } });

    fireEvent.click(screen.getByRole("button", { name: "保存通知设置" }));
    await waitFor(() => expect(put).toHaveBeenCalledWith("/api/admin/notify-config", expect.objectContaining({
      telegram_use_user_bot: true,
      email_enabled: true,
      email_provider: "resend",
      email_from_address: "noreply@example.com",
      email_to: "admin@example.com",
      email_api_key: "re_test_key",
    })));

    fireEvent.click(screen.getByRole("button", { name: "发送测试邮件" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/admin/notify-config/test", { channel: "email" }));
  });

  it("loads and toggles panel auto-update default enabled setting in maintenance tab", async () => {
    const notify = vi.fn();
    mockCompleteSettings();
    const put = vi.spyOn(api, "put").mockResolvedValue({ success: true, auto_update_panel: false } as never);
    render(<SettingsWorkbenchPage notify={notify} />);

    await openSettingsGroup("维护");
    const toggle = await screen.findByRole("switch", { name: "自动更新" });
    expect(toggle).toHaveAttribute("aria-checked", "true");

    fireEvent.click(toggle);
    await waitFor(() => expect(put).toHaveBeenCalledWith("/api/admin/system-settings/panel-auto-update", { auto_update_panel: false }));
    expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(notify).toHaveBeenCalledWith("已关闭面板自动更新");
  });

  it("loads all settings in a single bundle request and defers maintenance probes until opening the maintenance tab", async () => {
    const requestedPaths: string[] = [];
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => {
      requestedPaths.push(path);
      if (path === "/api/admin/system-settings/bundle") {
        return {
          success: true,
          data: {
            master_url: { master_url: "https://fast.example.com" },
            default_theme: { default_theme: "flat" },
            login_wallpaper: { login_wallpaper: "" },
            branding: { name: "RelayDock", logo: "", favicon: "" },
            intervals: { speed_collect_interval: 3, traffic_collect_interval: 60, traffic_check_interval: 120, heartbeat_interval: 30, report_interval: 5 },
            refetch_interval: { refetch_interval_ms: 5000 },
            probe_disguise: { enabled: false, title: "", server_ids: [], show_name: false },
            remote_servers: { success: true, servers: [] },
            short_link: { enable_short_link: true },
            node_name_multiplier_prefix: { enabled: false, left: "[", right: "]" },
            override_scripts: { enable_override_scripts: false },
            subscription_output_format: { subscription_output_format: "yaml" },
            silent_mode: { silent_mode: false, silent_mode_timeout: 15 },
            management_features: { enable_management_features: true },
            root_short_links: { enable_root_short_links: false },
            agent_log: { agent_log_enabled: false },
            rule_templates: { templates: [] },
            default_template: { default_template_filename: "" },
            redeem_template: { redeem_template: "" },
            security_settings: {
              login_rate_max_attempts: 5, login_rate_window_minutes: 60, login_rate_lock_minutes: 60,
              brute_force_enabled: true, brute_force_max_failures: 5, brute_force_window_minutes: 1440,
              brute_force_block_minutes: 1440, sub_rate_enabled: true, sub_rate_limit: 60,
              sub_rate_window_minutes: 1, skip_local_ip: true, turnstile_site_key: "", turnstile_secret_key: "",
            },
            require_encryption: { require_encryption: false },
            user_permissions: { config: { pages: [], quota_template: 0, quota_override: 0, quota_subscribe: 0, routed_outbound_enabled: false, quota_routed_outbound: 2, daily_limit_routed_outbound: 5 } },
            notify_config: { notify_enabled: false },
            tgbot: { enabled: false, bot_token: "", admin_tg_ids: [], webapp_dev_preview: false, running: false, bot_url: "" },
            api_token: { token: "" },
            user_config: {
              force_sync_external: true, match_rule: "server_port", sync_scope: "saved_only",
              keep_node_name: true, cache_expire_minutes: 30, sync_traffic: true,
              node_name_filter: "", append_sub_info: false, custom_rules_enabled: true,
              enable_short_link: true, use_new_template_system: true, enable_proxy_provider: false,
              node_order: [], proxy_groups_source_url: "", client_compatibility_mode: true,
            },
            oauth_config: {
              github_enabled: false, github_client_id: "", github_client_secret: "",
              google_enabled: false, google_client_id: "", google_client_secret: "",
              oidc_enabled: false, oidc_issuer: "", oidc_client_id: "", oidc_client_secret: "", oidc_display_name: "OIDC",
              auto_register: true, auto_link_email: true, callback_urls: { github: "", google: "", oidc: "" },
            },
            panel_auto_update: { auto_update_panel: true },
            server_recycle_bin: { server_recycle_retention_days: 7 },
          },
        } as T;
      }
      if (path === "/api/admin/update/check") {
        return {
          current_version: "0.6.75", latest_version: "0.6.75", has_update: false,
          release_url: "", download_url: "", release_notes: "",
          deployment_mode: "standalone", update_scope: "full", external_web_root: false, can_apply: true,
        } as T;
      }
      if (path === "/api/admin/speedtest/mihomo-status") {
        return {
          success: true,
          status: { ready: true, path: "data/bin/mihomo", source: "managed", current_version: "1.19.29", target_version: "1.19.29", manageable: true, update_available: false },
        } as T;
      }
      if (path === "/api/user/debug/status") return { enabled: false } as T;
      throw new Error(`unexpected GET ${path}`);
    });

    render(<SettingsWorkbenchPage notify={vi.fn()} />);
    await waitFor(() => expect(screen.getByDisplayValue("https://fast.example.com")).toBeInTheDocument());
    expect(requestedPaths).toEqual(["/api/admin/system-settings/bundle"]);

    await openSettingsGroup("维护");
    await waitFor(() => expect(requestedPaths).toContain("/api/admin/update/check"));
    expect(requestedPaths).toContain("/api/admin/speedtest/mihomo-status");
  });

  it("loads and saves server recycle bin retention days with 7-day default", async () => {
    mockCompleteSettings();
    const put = vi.spyOn(api, "put").mockResolvedValue({ success: true });
    render(<SettingsWorkbenchPage notify={vi.fn()} />);

    const input = await screen.findByRole("spinbutton", { name: /服务器回收站保留（天）/ });
    expect(input).toHaveValue(7);
    fireEvent.change(input, { target: { value: "14" } });
    fireEvent.click(screen.getByRole("button", { name: "保存基础设置" }));

    await waitFor(() =>
      expect(put).toHaveBeenCalledWith("/api/admin/system-settings/server-recycle-bin", {
        server_recycle_retention_days: 14,
      }),
    );
  });
});
