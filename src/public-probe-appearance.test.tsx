import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { PublicProbeScreen, normalizePublicProbeState, type PublicProbeState } from "./auth-screens";
import { BrandingProvider, DEFAULT_BRANDING, type Branding } from "./brand";
import { MonitoringDetailPage } from "./monitoring-panel";

afterEach(() => { cleanup(); localStorage.clear(); });

const probe: PublicProbeState = {
  enabled: true, show_name: true, show_traffic: true,
  servers: [{ name: "Edge", online: true, traffic_used: 1024, traffic_limit: 4096 }],
};

function page(branding: Branding, state = probe, wallpaper = "") {
  return <BrandingProvider branding={branding}><PublicProbeScreen probe={state} wallpaper={wallpaper} onLogin={() => {}} /></BrandingProvider>;
}

it("uses the default random source and keeps custom backgrounds stable during live updates and filtering", () => {
  const branding = { ...DEFAULT_BRANDING, login_background_mode: "random" };
  const view = render(page(branding));
  expect(view.container.querySelector(".public-probe-bg")).toHaveAttribute("src", expect.stringContaining("https://api.timelessq.com/bing/random?"));
  const custom = { ...branding, login_background_urls: ["https://images.example/random?kind=landscape"] };
  view.rerender(page(custom));
  const image = () => view.container.querySelector(".public-probe-bg")!;
  const source = image().getAttribute("src");
  expect(source).toContain("https://images.example/random?kind=landscape&");
  expect(image()).toHaveAttribute("referrerpolicy", "no-referrer");
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Edge" } });
  fireEvent.click(screen.getByRole("button", { name: "列表视图" }));
  view.rerender(page({ ...custom, login_background_urls: [...custom.login_background_urls] }, { ...probe, servers: [{ ...probe.servers![0], traffic_used: 2048 }] }));
  expect(image()).toHaveAttribute("src", source);
  fireEvent.click(screen.getByRole("button", { name: "随机换壁纸" }));
  expect(image().getAttribute("src")).not.toBe(source);
  expect(screen.getByRole("textbox")).toHaveValue("Edge");
  expect(screen.getByRole("button", { name: "列表视图" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.error(image());
  expect(image()).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "随机换壁纸" }));
  expect(image()).not.toBeNull();
});

it("shares fixed wallpaper verbatim, respects gradient and explicit empty lists", () => {
  const signed = "https://images.example/fixed.jpg?signature=keep-this";
  const view = render(page({ ...DEFAULT_BRANDING, login_background_mode: "fixed" }, probe, signed));
  expect(view.container.querySelector(".public-probe-bg")).toHaveAttribute("src", signed);
  expect(screen.queryByRole("button", { name: "随机换壁纸" })).toBeNull();
  view.rerender(page({ ...DEFAULT_BRANDING, login_background_mode: "gradient" }, probe, signed));
  expect(view.container.querySelector(".public-probe-bg")).toBeNull();
  view.rerender(page({ ...DEFAULT_BRANDING, login_background_mode: "random", login_background_urls: [] }));
  expect(view.container.querySelector(".public-probe-bg")).toBeNull();
  expect(screen.queryByRole("button", { name: "随机换壁纸" })).toBeNull();
  view.rerender(page({ ...DEFAULT_BRANDING, login_background_mode: "video" }, probe, "/api/public/background-video/bg_abc.mp4"));
  const video = view.container.querySelector("video.public-probe-bg") as HTMLVideoElement | null;
  expect(video).not.toBeNull();
  expect(video?.getAttribute("src")).toBe("/api/public/background-video/bg_abc.mp4");
  expect(video?.muted).toBe(true);
});

it.each(["grid", "list"])("shows traffic meters in %s mode including unlimited, empty and exceeded quotas", (layout) => {
  const cases = [
    { name: "Quarter", traffic_used: 1024, traffic_limit: 4096, expected: "25" },
    { name: "Empty", traffic_used: 0, traffic_limit: 4096, expected: "0" },
    { name: "Exceeded", traffic_used: 8192, traffic_limit: 4096, expected: "100" },
    { name: "Unlimited", traffic_used: 1024, traffic_limit: 0, expected: null },
    { name: "Invalid", traffic_used: Infinity, traffic_limit: NaN, expected: null },
  ];
  const view = render(page(DEFAULT_BRANDING, { ...probe, servers: cases }));
  if (layout === "list") fireEvent.click(screen.getByRole("button", { name: "列表视图" }));
  for (const item of cases) {
    const card = screen.getByText(item.name).closest("article")!;
    const meter = within(card).getByRole("progressbar", { name: /^流量 / });
    expect(meter.getAttribute("aria-valuenow")).toBe(item.expected);
    if (item.expected === null) {
      expect(meter).toHaveAttribute("aria-valuetext", "不限额");
      expect(within(card).getByText("不限额")).toBeInTheDocument();
      expect(meter.querySelector("i")).toHaveStyle({ width: "0%" });
    }
  }
  view.rerender(page(DEFAULT_BRANDING, { ...probe, show_traffic: false }));
  expect(screen.queryByRole("progressbar", { name: /^流量 / })).toBeNull();
});

it.each(["网格视图", "列表视图"])("puts disconnected nodes last and retains their final resource metrics in %s", (layout) => {
  const servers = [
    { name: "Offline Edge", online: false, cpu_pct: 9.5, mem_pct: 25, disk_used: 20, disk_total: 50, download_speed: 9000 },
    { name: "Online Edge", online: true, cpu_pct: 2, download_speed: 64 },
  ];
  const state = { ...probe, show_cpu: true, show_memory: true, show_disk: true, show_speed: true, servers };
  const view = render(page(DEFAULT_BRANDING, state));
  fireEvent.click(screen.getByRole("button", { name: layout }));
  expect(screen.getAllByRole("article").map((card) => card.querySelector(".public-probe-node-name")?.textContent))
    .toEqual(["Online Edge", "Offline Edge"]);
  const offline = screen.getByText("Offline Edge").closest("article")!;
  expect(offline).toHaveClass("is-offline");
  expect(within(offline).getByText("最后一次采样")).toBeVisible();
  for (const name of ["CPU 9.5%", "内存 25%", "磁盘 40%"]) {
    expect(within(offline).getByRole("progressbar", { name })).toBeVisible();
  }
  expect(within(screen.getByLabelText("服务器总览")).getByText("64 B/s")).toBeVisible();
  view.rerender(page(DEFAULT_BRANDING, { ...state, servers: servers.map((server) => ({ ...server, online: true })) }));
  expect(screen.getAllByRole("article").map((card) => card.querySelector(".public-probe-node-name")?.textContent))
    .toEqual(["Offline Edge", "Online Edge"]);
  expect(screen.queryByText("最后一次采样")).toBeNull();
});

it("renders OS icons on probe cards and displays OS, architecture, CPU model and real uptime in monitoring overview", () => {
  const servers = [
    {
      name: "Tencent BJ",
      monitoring_key: "a".repeat(32),
      online: true,
      country_code: "CN",
      os_name: "windows",
      os_version: "Windows 10 IoT Enterprise LTSC 2021",
      host_arch: "amd64",
      cpu_model: "Intel(R) Xeon(R) Platinum 8255C CPU @ 2.50GHz",
      cpu_cores: 4,
      uptime_sec: 33 * 86400 + 8 * 3600,
      cpu_pct: 5.5,
      loadavg: "0.12 0.07 0.06 1/104",
    },
    {
      name: "DMIT HK",
      online: true,
      country_code: "HK",
      os_name: "debian",
      os_version: "Debian GNU/Linux 12 (bookworm)",
    },
    {
      name: "Home",
      online: true,
      country_code: "CN",
      os_name: "linux",
      os_version: "iStoreOS 24.10.8 2026073111",
    },
  ];
  const normalized = normalizePublicProbeState({ ...probe, show_cpu: true, show_monitoring: true, servers });
  expect(normalized).not.toBeNull();
  render(page(DEFAULT_BRANDING, normalized!));
  const winCard = screen.getByText("Tencent BJ").closest("article")!;
  const winIcon = winCard.querySelector(".public-probe-os-icon");
  expect(winIcon).not.toBeNull();
  expect(winIcon).toHaveAttribute("data-os", "windows");
  expect(winIcon).toHaveAttribute("title", "Windows 10 IoT Enterprise LTSC 2021");
  expect(winIcon?.querySelector("img.os-icon-img")).not.toBeNull();

  const debCard = screen.getByText("DMIT HK").closest("article")!;
  expect(debCard.querySelector(".public-probe-os-icon")).toHaveAttribute("data-os", "debian");

  const homeCard = screen.getByText("Home").closest("article")!;
  expect(homeCard.querySelector(".public-probe-os-icon")).toHaveAttribute("data-os", "istoreos");

  const { container: detailContainer } = render(
    <MonitoringDetailPage
      nodeKey={"a".repeat(32)}
      backHref="/"
      isPublic
      initialNode={servers[0]}
    />,
  );
  expect(detailContainer.querySelector(".os-icon")).toBeNull();
  expect(screen.getByText("Windows 10 IoT Enterprise LTSC 2021")).toBeInTheDocument();
  expect(screen.getByText("amd64")).toBeInTheDocument();
  expect(screen.getByText("Intel(R) Xeon(R) Platinum 8255C CPU @ 2.50GHz (x4)")).toBeInTheDocument();
  expect(screen.getByText("33 天 8 小时")).toBeInTheDocument();
  expect(screen.getByText("0.12 | 0.07 | 0.06")).toBeInTheDocument();
  expect(screen.getByText("104")).toBeInTheDocument();
});
