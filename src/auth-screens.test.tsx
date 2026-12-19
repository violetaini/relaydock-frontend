import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError } from "./api";
import { LoginScreen } from "./auth-screens";
import { BrandingProvider, DEFAULT_BRANDING } from "./brand";

vi.hoisted(() => {
  (globalThis as unknown as { process: { env: { NODE_ENV?: string } } }).process.env.NODE_ENV = "test";
});

afterEach(() => {
  cleanup();
  document.querySelectorAll("script[data-relaydock-turnstile]").forEach((script) => script.remove());
  delete window.turnstile;
  vi.restoreAllMocks();
});

describe("login screen resilience", () => {
  it("keeps the form hidden while automatic SSO detection leaves for its callback", async () => {
    sessionStorage.clear();
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => (
      path === "/api/public/oauth/providers" ? { providers: [{ id: "oidc", name: "Unified login" }] } : { enabled: false, site_key: "" }
    ) as T);
    render(<BrandingProvider branding={{ ...DEFAULT_BRANDING, auto_sso: true }}><LoginScreen onLogin={vi.fn()} /></BrandingProvider>);
    await waitFor(() => expect(sessionStorage.getItem("oidc-silent-checked")).not.toBeNull());
    expect(screen.queryByLabelText("账号")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "登录" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("正在连接控制端");
  });

  it("shows complete explicit login after the anonymous silent callback cooldown", async () => {
    sessionStorage.setItem("oidc-silent-checked", String(Date.now()));
    vi.spyOn(api, "get").mockImplementation(async <T,>(path: string): Promise<T> => (
      path === "/api/public/oauth/providers" ? { providers: [{ id: "oidc", name: "Unified login" }] } : { enabled: false, site_key: "" }
    ) as T);
    render(<BrandingProvider branding={{ ...DEFAULT_BRANDING, auto_sso: true }}><LoginScreen onLogin={vi.fn()} /></BrandingProvider>);
    expect(await screen.findByRole("button", { name: "Unified login" })).toBeInTheDocument();
    expect(screen.getByLabelText("账号")).toBeInTheDocument();
  });

  it("shows a retryable Turnstile script error and remains fail-closed until a token arrives", async () => {
    vi.spyOn(api, "get").mockResolvedValue({ enabled: true, site_key: "site-key" });
    const renderWidget = vi.fn();
    const removeWidget = vi.fn();
    render(<LoginScreen onLogin={vi.fn()} />);

    const login = await screen.findByRole("button", { name: "登录" });
    expect(login).toBeDisabled();
    const script = await waitFor(() => {
      const candidate = document.querySelector<HTMLScriptElement>("script[data-relaydock-turnstile]");
      expect(candidate).not.toBeNull();
      return candidate;
    });
    expect(script).not.toBeNull();
    fireEvent.error(script!);

    expect(await screen.findByRole("alert")).toHaveTextContent("人机验证脚本加载失败");
    window.turnstile = {
      render: renderWidget.mockImplementation((_element, options) => {
        (renderWidget as typeof renderWidget & { options?: typeof options }).options = options;
        return "widget-1";
      }),
      remove: removeWidget,
    };
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce());

    fireEvent.change(screen.getByRole("textbox", { name: "账号" }), { target: { value: "admin" } });
    fireEvent.change(screen.getByLabelText("密码"), { target: { value: "password" } });
    act(() => (renderWidget as typeof renderWidget & { options: { callback: (token: string) => void } }).options.callback("verified-token"));
    expect(login).toBeEnabled();

    act(() => (renderWidget as typeof renderWidget & { options: { "expired-callback": () => void } }).options["expired-callback"]());
    expect(login).toBeDisabled();
  });

  it("normalizes a six-digit second factor and can return to password login", async () => {
    vi.spyOn(api, "get").mockResolvedValue({ enabled: false, site_key: "" });
    const post = vi.spyOn(api, "post").mockResolvedValueOnce({ requires_2fa: true, two_factor_token: "pending-token" });
    render(<LoginScreen onLogin={vi.fn()} />);

    fireEvent.change(await screen.findByRole("textbox", { name: "账号" }), { target: { value: "admin" } });
    fireEvent.change(screen.getByLabelText("密码"), { target: { value: "password" } });
    fireEvent.click(screen.getByRole("button", { name: "登录" }));
    expect(await screen.findByText("验证第二因素")).toBeInTheDocument();

    const code = screen.getByRole("textbox", { name: "动态验证码" });
    fireEvent.change(code, { target: { value: "12a34567" } });
    expect(code).toHaveValue("123456");
    expect(screen.getByRole("button", { name: "验证并登录" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "返回账号密码登录" }));

    expect(await screen.findByText("进入控制台")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "账号" })).toHaveValue("admin");
    expect(post).toHaveBeenCalledWith("/api/login", expect.objectContaining({ username: "admin", password: "password" }));
  });

  it("requires a fresh Turnstile token after returning from second-factor login", async () => {
    vi.spyOn(api, "get").mockResolvedValue({ enabled: true, site_key: "site-key" });
    const widgetOptions: Array<{ callback: (token: string) => void }> = [];
    const renderWidget = vi.fn((_element: HTMLElement, options: { callback: (token: string) => void }) => {
      widgetOptions.push(options);
      return `widget-${widgetOptions.length}`;
    });
    const removeWidget = vi.fn();
    window.turnstile = { render: renderWidget, remove: removeWidget };
    vi.spyOn(api, "post").mockResolvedValue({ requires_2fa: true, two_factor_token: "pending-token" });
    render(<LoginScreen onLogin={vi.fn()} />);

    fireEvent.change(await screen.findByRole("textbox", { name: "账号" }), { target: { value: "admin" } });
    fireEvent.change(screen.getByLabelText("密码"), { target: { value: "password" } });
    await waitFor(() => expect(renderWidget).toHaveBeenCalledTimes(1));
    act(() => widgetOptions[0].callback("consumed-token"));
    fireEvent.click(screen.getByRole("button", { name: "登录" }));
    fireEvent.click(await screen.findByRole("button", { name: "返回账号密码登录" }));

    await waitFor(() => expect(renderWidget).toHaveBeenCalledTimes(2));
    expect(removeWidget).toHaveBeenCalledWith("widget-1");
    expect(screen.getByRole("button", { name: "登录" })).toBeDisabled();
    act(() => widgetOptions[1].callback("fresh-token"));
    expect(screen.getByRole("button", { name: "登录" })).toBeEnabled();
  });

  it("requires a fresh Turnstile token after a rejected password attempt", async () => {
    vi.spyOn(api, "get").mockResolvedValue({ enabled: true, site_key: "site-key" });
    const widgetOptions: Array<{ callback: (token: string) => void }> = [];
    const renderWidget = vi.fn((_element: HTMLElement, options: { callback: (token: string) => void }) => {
      widgetOptions.push(options);
      return `widget-${widgetOptions.length}`;
    });
    const removeWidget = vi.fn();
    window.turnstile = { render: renderWidget, remove: removeWidget };
    const post = vi.spyOn(api, "post")
      .mockRejectedValueOnce(new ApiError("invalid credentials", 401))
      .mockResolvedValueOnce({ token: "session-token", username: "admin" });
    const onLogin = vi.fn();
    render(<LoginScreen onLogin={onLogin} />);

    fireEvent.change(await screen.findByRole("textbox", { name: "账号" }), { target: { value: "admin" } });
    fireEvent.change(screen.getByLabelText("密码"), { target: { value: "wrong-password" } });
    await waitFor(() => expect(renderWidget).toHaveBeenCalledTimes(1));
    act(() => widgetOptions[0].callback("consumed-token"));
    fireEvent.click(screen.getByRole("button", { name: "登录" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("账号或密码错误");
    await waitFor(() => expect(renderWidget).toHaveBeenCalledTimes(2));
    expect(removeWidget).toHaveBeenCalledWith("widget-1");
    expect(screen.getByRole("button", { name: "登录" })).toBeDisabled();

    fireEvent.change(screen.getByLabelText("密码"), { target: { value: "correct-password" } });
    act(() => widgetOptions[1].callback("fresh-token"));
    fireEvent.click(screen.getByRole("button", { name: "登录" }));

    await waitFor(() => expect(onLogin).toHaveBeenCalledWith(expect.objectContaining({ token: "session-token" })));
    expect(post).toHaveBeenNthCalledWith(1, "/api/login", expect.objectContaining({ turnstile_token: "consumed-token" }));
    expect(post).toHaveBeenNthCalledWith(2, "/api/login", expect.objectContaining({ turnstile_token: "fresh-token" }));
  });

  it("shows disabled account prompt when account is deactivated", async () => {
    vi.spyOn(api, "get").mockResolvedValue({ providers: [], enabled: false, site_key: "" });
    vi.spyOn(api, "post").mockRejectedValue(new ApiError("account is disabled", 403));
    const onLogin = vi.fn();
    render(<LoginScreen onLogin={onLogin} />);

    fireEvent.change(await screen.findByRole("textbox", { name: "账号" }), { target: { value: "disabled-user" } });
    fireEvent.change(screen.getByLabelText("密码"), { target: { value: "some-password" } });
    fireEvent.click(screen.getByRole("button", { name: "登录" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("账号已停用，请联系管理员");
  });

  it("keeps unrelated forbidden errors distinct from disabled accounts", async () => {
    vi.spyOn(api, "get").mockResolvedValue({ providers: [], enabled: false, site_key: "" });
    vi.spyOn(api, "post").mockRejectedValue(new ApiError("access policy denied", 403));
    render(<LoginScreen onLogin={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText("账号"), { target: { value: "fixture-user" } });
    fireEvent.change(screen.getByLabelText("密码"), { target: { value: "fixture-password" } });
    fireEvent.click(screen.getByRole("button", { name: /^登录$/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("access policy denied");
    expect(screen.queryByText("账号已停用，请联系管理员")).not.toBeInTheDocument();
  });
});
