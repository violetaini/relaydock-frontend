import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useTransition, type ErrorInfo, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { AdminHome, UserHome } from "./home-dashboard";
import { WebAnnouncementPopup } from "./web-announcement";
import type { HomeNavigationOptions, UsersScope } from "./home-navigation";
import "./user-portal.css";
import {
  Activity,
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
  Check,
  ChevronRight,
  Clipboard,
  Copy,
  FileText,
  Gauge,
  Globe,
  House,
  LogOut,
  Menu,
  MessageSquareWarning,
  Monitor,
  Moon,
  Network,
  Package,
  PanelLeft,
  PanelTop,
  Plus,
  Puzzle,
  Radar,
  RefreshCw,
  Route,
  Search,
  Server,
  Settings,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
  Users,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { api } from "./api";
import { BrandMark, useBranding, type Branding } from "./brand";
import { requestNavigation } from "./navigation-guard";
import { invalidateViewCache } from "./view-cache";
import { nextThemeMode, normalizeThemeMode, resolveThemeMode, type ThemeMode } from "./theme";
import { TwoFactorSettings } from "./two-factor";
import { DailyTrafficBarChart } from "./traffic-chart";
import type {
  NodeItem,
  NodeListResponse,
  Profile,
  RemoteServer,
  ServerListResponse,
  Theme,
  TrafficSummary,
  UserItem,
} from "./types";
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  PageHeader,
  Spinner,
  Surface,
  Toast,
  Toggle,
  formatBytes,
  relativeTime,
  statusTone,
} from "./ui";

export { filterTrafficHistory } from "./home-dashboard";

type PageKey = "dashboard" | "bigscreen" | "servers" | "nodes" | "forwarding" | "traffic" | "users" | "packages" | "certificates" | "templates" | "subscribeFiles" | "customRules" | "rulesConfig" | "probeManagement" | "settings" | "plugins" | "account";

interface ToastState { message: string; tone: "success" | "error" }
type LayoutMode = "top" | "side";
type ControlState = "checking" | "online" | "offline";

const AccountWorkbenchPage = lazy(() => import("./account-workbench").then((module) => ({ default: module.AccountWorkbenchPage })));
const NocBigScreenPage = lazy(() => import("./noc-bigscreen").then((module) => ({ default: module.NocBigScreenPage })));
const contentWorkbench = () => import("./content-workbench");
const CertificatesWorkbenchPage = lazy(() => contentWorkbench().then((module) => ({ default: module.CertificatesWorkbenchPage })));
const SubscribeFilesPage = lazy(() => contentWorkbench().then((module) => ({ default: module.SubscribeFilesPage })));
const TemplatesWorkbenchPage = lazy(() => contentWorkbench().then((module) => ({ default: module.TemplatesWorkbenchPage })));
const NodesWorkbench = lazy(() => import("./nodes-workbench").then((module) => ({ default: module.NodesWorkbench })));
const PackagesPage = lazy(() => import("./packages").then((module) => ({ default: module.PackagesPage })));
const rulesWorkbench = () => import("./rules-workbench");
const CustomRulesWorkbenchPage = lazy(() => rulesWorkbench().then((module) => ({ default: module.CustomRulesWorkbenchPage })));
const RulesConfigWorkbenchPage = lazy(() => rulesWorkbench().then((module) => ({ default: module.RulesConfigWorkbenchPage })));
const ForwardingManagement = lazy(() => import("./forwarding-management").then((module) => ({ default: module.ForwardingManagement })));
const ServicesWorkbenchPage = lazy(() => import("./services-workbench").then((module) => ({ default: module.ServicesWorkbenchPage })));
const SettingsWorkbenchPage = lazy(() => import("./settings-workbench").then((module) => ({ default: module.SettingsWorkbenchPage })));
const PluginsMarketplacePage = lazy(() => import("./plugin-catalog").then((module) => ({ default: module.PluginsMarketplacePage })));
const ProbeManagementPage = lazy(() => import("./probe-management").then((module) => ({ default: module.ProbeManagementPage })));
const TrafficWorkbenchPage = lazy(() => import("./traffic-workbench").then((module) => ({ default: module.TrafficWorkbenchPage })));
const UsersWorkbenchPage = lazy(() => import("./users-workbench").then((module) => ({ default: module.UsersWorkbenchPage })));

const pageLoaders: Partial<Record<PageKey, () => Promise<unknown>>> = {
  account: () => import("./account-workbench"),
  certificates: contentWorkbench,
  subscribeFiles: contentWorkbench,
  templates: contentWorkbench,
  nodes: () => import("./nodes-workbench"),
  packages: () => import("./packages"),
  customRules: rulesWorkbench,
  rulesConfig: rulesWorkbench,
  forwarding: () => import("./forwarding-management"),
  servers: () => import("./services-workbench"),
  settings: () => import("./settings-workbench"),
  plugins: () => import("./plugin-catalog"),
  probeManagement: () => import("./probe-management"),
  traffic: () => import("./traffic-workbench"),
  users: () => import("./users-workbench"),
};

export function preloadPageModule(page: PageKey): void {
  const loader = pageLoaders[page];
  if (loader) {
    void loader();
  }
}

export function preloadAllModules(): void {
  Object.values(pageLoaders).forEach((loader) => {
    try {
      void loader?.();
    } catch {
      // ignore
    }
  });
}

const pageTitles: Record<PageKey, string> = {
  dashboard: "流量信息",
  bigscreen: "数据大屏",
  servers: "服务管理",
  nodes: "节点管理",
  forwarding: "转发管理",
  traffic: "流量明细",
  users: "用户管理",
  packages: "套餐管理",
  certificates: "证书管理",
  templates: "模板管理",
  subscribeFiles: "订阅管理",
  customRules: "覆写管理",
  rulesConfig: "规则配置",
  probeManagement: "探针管理",
  settings: "系统设置",
  plugins: "插件市场",
  account: "账户中心",
};

const adminOnlyPages = ["bigscreen", "servers", "users", "packages", "rulesConfig", "probeManagement", "settings", "plugins"];

function resolvePage(isAdmin: boolean): PageKey {
  const candidate = location.hash.replace(/^#\/?/, "").split("?")[0] as PageKey;
  if (["generator", "subscriptions"].includes(candidate as string)) return "subscribeFiles";
  if (!Object.hasOwn(pageTitles, candidate)) return "dashboard";
  if (!isAdmin && adminOnlyPages.includes(candidate)) return "dashboard";
  return candidate;
}

function resolveUsersScope(params: URLSearchParams): UsersScope {
  const view = params.get("view");
  if (view === "announcements" || (view === "invites" && params.get("tab") === "announcements")) return "announcements";
  return view === "renewal" || view === "invites" ? view : "all";
}

const permissionKey: Partial<Record<PageKey, string>> = {
  nodes: "nodes",
  forwarding: "forwarding",
  certificates: "certificates",
  templates: "templates",
  subscribeFiles: "subscribe-files",
  customRules: "custom-rules",
};

function pageAllowed(page: PageKey, isAdmin: boolean, permissions: string[] | null): boolean {
  if (isAdmin || page === "dashboard" || page === "traffic" || page === "account") return true;
  if (page === "subscribeFiles") return Boolean(permissions?.some(key => key === "subscription" || key === "subscribe-files"));
  const key = permissionKey[page];
  return Boolean(key && permissions?.includes(key));
}

class LazyPageBoundary extends Component<{ pageKey: PageKey; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(prevProps: { pageKey: PageKey }) {
    if (prevProps.pageKey !== this.props.pageKey && this.state.failed) {
      this.setState({ failed: false });
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("lazy page failed to load", error, info.componentStack);
  }

  render() {
    if (this.state.failed) {
      return <div className="center-state"><ErrorState message="页面资源加载失败，可能刚完成版本更新" /><Button onClick={() => window.location.reload()}><RefreshCw size={16} />重新载入</Button></div>;
    }
    return this.props.children;
  }
}

function ModuleLoadingFallback({ label }: { label: string }) {
  return (
    <div className="module-loading-fallback">
      <div className="module-loading-card">
        <Spinner size={18} label={label} />
      </div>
    </div>
  );
}

export function ConsoleApp({ profile, onLogout, onBrandingChange, onWallpaperChange }: { profile: Profile; onLogout: () => void; onBrandingChange?: (branding: Branding) => void; onWallpaperChange?: (wallpaper: string) => void }) {
  const branding = useBranding();
  const [page, setPage] = useState<PageKey>(() => resolvePage(profile.is_admin));
  useEffect(() => { if (/^#\/?(?:generator|subscriptions)(?:\?|$)/.test(location.hash)) history.replaceState(null, "", `${location.pathname}${location.search}#/subscribeFiles`); }, []);
  const [routeQuery, setRouteQuery] = useState(() => location.hash.split("?")[1] ?? "");
  const queryParams = new URLSearchParams(routeQuery);
  const dashboardTitle = profile.is_admin ? "运营总览" : pageTitles.dashboard;
  const pageTitle = page === "dashboard" ? dashboardTitle : pageTitles[page];
  const usersScope = resolveUsersScope(queryParams);
  const routeFocus = queryParams.get("focus") ?? "";
  const [isPending, startTransition] = useTransition();
  const [switchingTarget, setSwitchingTarget] = useState<PageKey | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => normalizeThemeMode(localStorage.getItem("relaydock-theme")));
  const [theme, setTheme] = useState<Theme>(() => document.documentElement.dataset.theme === "dark" ? "dark" : "light");
  const [layoutMode, setLayoutMode] = useState<LayoutMode>(() => localStorage.getItem("relaydock-layout") === "side" ? "side" : "top");
  const [toast, setToast] = useState<ToastState | null>(null);
  const [userPages, setUserPages] = useState<string[] | null>(profile.is_admin ? [] : null);
  const [permissionsError, setPermissionsError] = useState("");
  const [permissionsRevision, setPermissionsRevision] = useState(0);
  const [controlState, setControlState] = useState<ControlState>("checking");
  const [identity, setIdentity] = useState(profile);
  // 探针管理入口取决于监控或流媒体插件是否启用；用上次结果做初始值，避免异步查询回来后菜单突然插入跳动。
  const [monitoringEnabled, setMonitoringEnabled] = useState(() => profile.is_admin && localStorage.getItem("relaydock-monitoring-enabled") === "1");
  const [streamingEnabled, setStreamingEnabled] = useState(() => profile.is_admin && localStorage.getItem("relaydock-streaming-enabled") === "1");

  useEffect(() => {
    if (!profile.is_admin) {
      setMonitoringEnabled(false);
      setStreamingEnabled(false);
      return;
    }
    let cancelled = false;
    const syncPluginNav = () => {
      api.get<{ plugins?: Array<{ id: string; installed?: boolean; enabled?: boolean }> }>("/api/admin/plugins?installed=1", { skipCache: true })
        .then((res) => {
          if (cancelled) return;
          const monActive = Boolean(res.plugins?.some((p) => p.id === "monitoring" && p.installed && p.enabled));
          const streamActive = Boolean(res.plugins?.some((p) => p.id === "streaming" && p.installed && p.enabled));
          localStorage.setItem("relaydock-monitoring-enabled", monActive ? "1" : "0");
          localStorage.setItem("relaydock-streaming-enabled", streamActive ? "1" : "0");
          setMonitoringEnabled(monActive);
          setStreamingEnabled(streamActive);
        })
        .catch(() => {});
    };
    syncPluginNav();
    window.addEventListener("relaydock:plugins-changed", syncPluginNav);
    return () => {
      cancelled = true;
      window.removeEventListener("relaydock:plugins-changed", syncPluginNav);
    };
  }, [profile.is_admin]);
  const publicProbeURL = useMemo(() => {
    const target = new URL(location.href);
    target.hash = "";
    target.searchParams.set("probe", "1");
    return target.toString();
  }, []);

  useEffect(() => {
    if (!isPending && switchingTarget !== null) {
      setSwitchingTarget(null);
    }
  }, [isPending, switchingTarget]);

  const handleLogout = useCallback(() => {
    invalidateViewCache();
    onLogout();
  }, [onLogout]);

  useEffect(() => {
    const updateIdentity = (event: Event) => {
      const detail = (event as CustomEvent<Partial<Profile>>).detail;
      if (detail) setIdentity((current) => ({ ...current, ...detail }));
    };
    window.addEventListener("relaydock:profile-updated", updateIdentity);
    return () => window.removeEventListener("relaydock:profile-updated", updateIdentity);
  }, []);

  useEffect(() => {
    const onHash = () => {
      const nextPage = resolvePage(profile.is_admin);
      const nextQuery = location.hash.split("?")[1] ?? "";
      if (nextPage === page && nextQuery === routeQuery) return;
      preloadPageModule(nextPage);
      setSwitchingTarget(nextPage);
      const targetHash = location.hash;
      const commit = () => {
        startTransition(() => {
          if (location.hash !== targetHash) location.hash = targetHash;
          setPage(nextPage);
          setRouteQuery(nextQuery);
        });
      };
      if (!requestNavigation(commit)) {
        setSwitchingTarget(null);
        history.replaceState(null, "", `${location.pathname}${location.search}#/${page}${routeQuery ? `?${routeQuery}` : ""}`);
      }
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [page, profile.is_admin, routeQuery]);

  useEffect(() => {
    if (profile.is_admin) return;
    let cancelled = false;
    setPermissionsError("");
    api.get<{ pages?: string[] }>("/api/user/permissions")
      .then((response) => { if (!cancelled) setUserPages([...new Set((response.pages ?? []).map(page => page === "generator" ? "subscribe-files" : page))]); })
      .catch((reason) => {
        if (!cancelled) {
          setUserPages(null);
          setPermissionsError(reason instanceof Error ? reason.message : "页面权限加载失败");
        }
      });
    return () => { cancelled = true; };
  }, [profile.is_admin, permissionsRevision]);

  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    let controller: AbortController | undefined;
    const check = async () => {
      controller = new AbortController();
      try {
        await api.get<Profile>("/api/user/profile", { signal: controller.signal, timeoutMs: 10_000 });
        if (!stopped) setControlState("online");
      } catch {
        if (!stopped) setControlState("offline");
      } finally {
        controller = undefined;
        if (!stopped) timer = window.setTimeout(() => { void check(); }, 30_000);
      }
    };
    void check();
    return () => {
      stopped = true;
      if (timer !== undefined) window.clearTimeout(timer);
      controller?.abort();
    };
  }, []);

  useEffect(() => {
    const rawCandidate = location.hash.replace(/^#\/?/, "").split("?")[0];
    if (!profile.is_admin && adminOnlyPages.includes(rawCandidate)) {
      location.hash = "/dashboard";
      setPage("dashboard");
      return;
    }
    if (!profile.is_admin && userPages !== null && !pageAllowed(page, false, userPages)) {
      location.hash = "/dashboard";
      setPage("dashboard");
    }
  }, [page, profile.is_admin, userPages]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const navigate = (next: PageKey, options?: HomeNavigationOptions) => {
    const params = new URLSearchParams();
    if (next === "users" && options?.usersScope && options.usersScope !== "all") params.set("view", options.usersScope);
    if (next === "users" && options?.userSegment) params.set("segment", options.userSegment);
    if (options?.focus) params.set("focus", options.focus);
    const nextQuery = params.toString();
    if (next === page && nextQuery === routeQuery) return;
    preloadPageModule(next);
    setSwitchingTarget(next);
    requestNavigation(() => {
      startTransition(() => {
        history.pushState(null, "", `#/${next}${nextQuery ? `?${nextQuery}` : ""}`);
        setPage(next);
        setRouteQuery(nextQuery);
        setSidebarOpen(false);
      });
    });
  };

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const resolved = resolveThemeMode(themeMode, media.matches);
      setTheme(resolved);
      document.documentElement.dataset.theme = resolved;
      document.documentElement.style.colorScheme = resolved;
    };
    apply();
    if (themeMode !== "system") return;
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [themeMode]);

  const toggleTheme = () => {
    const next = nextThemeMode(themeMode);
    setThemeMode(next);
    localStorage.setItem("relaydock-theme", next);
  };

  const themeLabel = themeMode === "light"
    ? "主题模式：亮色；点击切换暗色"
    : themeMode === "dark"
      ? "主题模式：暗色；点击切换跟随系统"
      : `主题模式：跟随系统（当前${theme === "dark" ? "暗色" : "亮色"}）；点击切换亮色`;
  const themeIcon = themeMode === "system" ? <Monitor size={18} /> : themeMode === "dark" ? <Moon size={18} /> : <Sun size={18} />;

  const toggleLayout = () => {
    const next = layoutMode === "top" ? "side" : "top";
    setLayoutMode(next);
    localStorage.setItem("relaydock-layout", next);
  };

  const notify = (message: string, tone: ToastState["tone"] = "success") => setToast({ message, tone });

  // Long-press drag to reorder the main navigation; order persists locally.
  const [navOrder, setNavOrder] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem("relaydock-nav-order");
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
    } catch { return []; }
  });
  const [draggingNav, setDraggingNav] = useState<string | null>(null);
  const navPressTimer = useRef<number | null>(null);
  const navDragMoved = useRef(false);

  interface NavEntry { key: PageKey; label: string; icon: ReactNode; visible: boolean }
  const navEntriesAll: NavEntry[] = [
    { key: "dashboard", label: dashboardTitle, icon: <Activity size={18} />, visible: true },
    { key: "bigscreen", label: "数据大屏", icon: <Globe size={18} />, visible: profile.is_admin },
    { key: "servers", label: "服务管理", icon: <Server size={18} />, visible: profile.is_admin },
    { key: "nodes", label: "节点管理", icon: <Route size={18} />, visible: pageAllowed("nodes", profile.is_admin, userPages) },
    { key: "forwarding", label: "转发管理", icon: <Network size={18} />, visible: pageAllowed("forwarding", profile.is_admin, userPages) },
    { key: "traffic", label: "流量明细", icon: <Gauge size={18} />, visible: true },
    { key: "packages", label: "套餐管理", icon: <Package size={18} />, visible: profile.is_admin },
    { key: "users", label: "用户管理", icon: <Users size={18} />, visible: profile.is_admin },
    { key: "certificates", label: "证书管理", icon: <ShieldCheck size={18} />, visible: pageAllowed("certificates", profile.is_admin, userPages) },
    { key: "templates", label: "模板管理", icon: <Clipboard size={18} />, visible: pageAllowed("templates", profile.is_admin, userPages) },
    { key: "subscribeFiles", label: "订阅管理", icon: <FileText size={18} />, visible: pageAllowed("subscribeFiles", profile.is_admin, userPages) },
    { key: "probeManagement", label: "探针管理", icon: <Radar size={18} />, visible: profile.is_admin && (monitoringEnabled || streamingEnabled) },
    { key: "plugins", label: "插件市场", icon: <Puzzle size={18} />, visible: profile.is_admin },
    { key: "settings", label: "系统设置", icon: <Settings size={18} />, visible: profile.is_admin },
  ];
  const navEntries = navEntriesAll.filter((e) => e.visible).sort((a, b) => {
    const ia = navOrder.indexOf(a.key); const ib = navOrder.indexOf(b.key);
    if (ia === -1 && ib === -1) return 0;
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });

  const startNavPress = (key: string) => (event: ReactPointerEvent) => {
    if (event.button !== undefined && event.button !== 0) return;
    navDragMoved.current = false;
    if (navPressTimer.current) window.clearTimeout(navPressTimer.current);
    navPressTimer.current = window.setTimeout(() => {
      setDraggingNav(key);
      navDragMoved.current = true;
      if (navigator.vibrate) navigator.vibrate(15);
    }, 600);
  };
  const cancelNavPress = () => {
    if (navPressTimer.current) { window.clearTimeout(navPressTimer.current); navPressTimer.current = null; }
  };
  const moveNavDrag = (event: ReactPointerEvent) => {
    if (!draggingNav) return;
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-nav-key]");
    const overKey = target?.dataset.navKey;
    if (!overKey || overKey === draggingNav) return;
    const keys = navEntries.map((e) => e.key as string);
    const from = keys.indexOf(draggingNav); const to = keys.indexOf(overKey);
    if (from < 0 || to < 0) return;
    keys.splice(to, 0, keys.splice(from, 1)[0]);
    setNavOrder(keys);
  };
  const endNavDrag = () => {
    cancelNavPress();
    if (draggingNav) {
      localStorage.setItem("relaydock-nav-order", JSON.stringify(navEntries.map((e) => e.key)));
      setDraggingNav(null);
    }
  };

  return (
    <div className={`console-layout layout-${layoutMode}`}>
      {sidebarOpen ? <button className="sidebar-scrim" aria-label="关闭导航" onClick={() => setSidebarOpen(false)} /> : null}
      <aside className={`sidebar ${sidebarOpen ? "is-open" : ""}`}>
        <div className="sidebar-brand brand"><BrandMark size={24} /><span>{branding.name}</span><IconButton className="sidebar-layout-switch" label="切换到顶部栏" onClick={toggleLayout}><PanelTop size={19} /></IconButton><IconButton className="sidebar-close" label="关闭导航" onClick={() => setSidebarOpen(false)}><X size={19} /></IconButton></div>
        <nav
          className={`sidebar-nav${draggingNav ? " is-nav-dragging" : ""}`}
          aria-label="主导航"
          onPointerMove={moveNavDrag}
          onPointerUp={endNavDrag}
          onPointerLeave={endNavDrag}
        >
          <NavGroup label="主导航" className="nav-primary">
            {navEntries.map((entry) => (
              <NavItem
                key={entry.key}
                navKey={entry.key}
                dragging={draggingNav === entry.key}
                active={page === entry.key}
                loading={switchingTarget === entry.key}
                icon={entry.icon}
                label={entry.label}
                onClick={() => { if (!navDragMoved.current) navigate(entry.key); navDragMoved.current = false; }}
                onMouseEnter={() => preloadPageModule(entry.key)}
                onPointerDown={startNavPress(entry.key)}
                onPointerUp={cancelNavPress}
                onPointerLeave={cancelNavPress}
              />
            ))}
          </NavGroup>
          <NavGroup label="常用管理" className="nav-utility">
            <a className="nav-item nav-probe-link" href={publicProbeURL} aria-label="返回探针" title="返回探针"><House size={18} /><span>返回探针</span></a>
          </NavGroup>
        </nav>
        <div className="sidebar-footer">
          <a className="icon-button sidebar-probe-link" href={publicProbeURL} aria-label="返回探针" title="返回探针"><House size={18} /></a>
          <IconButton className="top-layout-switch" label="切换到侧边栏" onClick={toggleLayout}><PanelLeft size={18} /></IconButton>
          <IconButton label={themeLabel} onClick={toggleTheme}>{themeIcon}</IconButton>
          <button type="button" className={`account-block ${page === "account" ? "is-active" : ""}`} aria-label="账户中心" title="账户中心" onClick={() => navigate("account")} onMouseEnter={() => preloadPageModule("account")}>
            <span className="account-avatar">
              {identity.avatar_url ? <img src={identity.avatar_url} alt="" onError={(e) => { e.currentTarget.style.display = "none"; }} /> : null}
              <span>{(identity.nickname || identity.username).slice(0, 1).toUpperCase()}</span>
            </span>
            <span><strong>{identity.nickname || identity.username}</strong><small>{profile.is_admin ? "管理员" : "用户"}</small></span>
          </button>
          <IconButton label="退出登录" onClick={handleLogout}><LogOut size={18} /></IconButton>
        </div>
      </aside>

      <div className="console-main">
        <div
          className={`module-progress-bar ${isPending || switchingTarget ? "is-active" : ""}`}
          role="progressbar"
          aria-label="正在切换模块"
          aria-hidden={!isPending && !switchingTarget}
        />
        <header className="topbar">
          <div className="topbar-leading">
            <span className="mobile-topbar-brand"><BrandMark size={22} /><strong>{branding.name}</strong></span>
            <IconButton className="mobile-menu" label="打开导航" onClick={() => setSidebarOpen(true)}><Menu size={20} /></IconButton>
            <span className="topbar-page-title">{pageTitle}</span>
          </div>
          <div className="topbar-actions">
            <span className="control-state" role="status"><span className={`status-dot status-${controlState}`} />{controlState === "online" ? "控制端在线" : controlState === "offline" ? "控制端离线" : "正在检查"}</span>
            <a className="icon-button topbar-probe-link" href={publicProbeURL} aria-label="返回探针" title="返回探针"><House size={18} /></a>
            <IconButton className="topbar-layout-switch" label="切换到顶部栏" onClick={toggleLayout}><PanelTop size={19} /></IconButton>
            <IconButton className="mobile-page-shortcut" label={`返回${dashboardTitle}`} onClick={() => navigate("dashboard")}><Activity size={18} /></IconButton>
            <IconButton label={themeLabel} onClick={toggleTheme}>{themeIcon}</IconButton>
            <button type="button" className="topbar-account" aria-label="账户中心" title="账户中心" onClick={() => navigate("account")} onMouseEnter={() => preloadPageModule("account")}>
              <span className="topbar-avatar">
                {identity.avatar_url ? <img src={identity.avatar_url} alt="" onError={(e) => { e.currentTarget.style.display = "none"; }} /> : null}
                <span>{(identity.nickname || identity.username).slice(0, 1).toUpperCase()}</span>
              </span>
              <span className="topbar-account-copy"><strong>{identity.nickname || identity.username}</strong><small>{profile.is_admin ? "管理员" : "用户"}</small></span>
            </button>
          </div>
        </header>
        <main className={`page-content page-${page}`}>
          {!profile.is_admin && permissionKey[page] && userPages === null ? (
            permissionsError
              ? <ErrorState message={permissionsError} onRetry={() => setPermissionsRevision((value) => value + 1)} />
              : <div className="center-state"><Spinner label="正在加载页面权限" /></div>
          ) : (
            <LazyPageBoundary pageKey={page}>
              <Suspense fallback={<ModuleLoadingFallback label={`正在载入${pageTitle}...`} />}>
                {page === "dashboard" ? <DashboardPage profile={profile} navigate={navigate} userPages={userPages} /> : null}
                {page === "bigscreen" && profile.is_admin ? <NocBigScreenPage notify={notify} onNavigate={(target, focus) => navigate(target, focus ? { focus } : undefined)} /> : null}
                {page === "servers" && profile.is_admin ? <ServicesWorkbenchPage notify={notify} focusServer={routeFocus} /> : null}
                {page === "nodes" && pageAllowed(page, profile.is_admin, userPages) ? <NodesWorkbench isAdmin={profile.is_admin} notify={notify} /> : null}
                {page === "forwarding" && pageAllowed(page, profile.is_admin, userPages) ? <ForwardingManagement isAdmin={profile.is_admin} currentUsername={profile.username} notify={notify} /> : null}
                {page === "traffic" ? <TrafficWorkbenchPage profile={profile} focusNode={routeFocus} /> : null}
                {page === "users" && profile.is_admin ? <UsersWorkbenchPage notify={notify} initialScope={usersScope} initialSegment={queryParams.get("segment")} focusUsername={routeFocus} focusTelegram={queryParams.get("telegram") === "1"} initialTG={queryParams.get("tg") || "all"} inviteCode={queryParams.get("code") || ""} /> : null}
                {page === "packages" && profile.is_admin ? <PackagesPage notify={notify} /> : null}
                {page === "certificates" && pageAllowed(page, profile.is_admin, userPages) ? <CertificatesWorkbenchPage notify={notify} isAdmin={profile.is_admin} /> : null}
                {page === "templates" && pageAllowed(page, profile.is_admin, userPages) ? <TemplatesWorkbenchPage notify={notify} /> : null}
                {page === "subscribeFiles" && pageAllowed(page, profile.is_admin, userPages) ? <SubscribeFilesPage canManage={profile.is_admin || Boolean(userPages?.includes("subscribe-files"))} isAdmin={profile.is_admin} notify={notify} onOpenCustomRules={pageAllowed("customRules", profile.is_admin, userPages) ? () => navigate("customRules") : undefined} onOpenRulesConfig={pageAllowed("templates", profile.is_admin, userPages) ? () => navigate("templates") : undefined} /> : null}
                {page === "customRules" && pageAllowed(page, profile.is_admin, userPages) ? <CustomRulesWorkbenchPage notify={notify} /> : null}
                {page === "rulesConfig" && profile.is_admin ? <RulesConfigWorkbenchPage notify={notify} /> : null}
                {page === "probeManagement" && profile.is_admin ? <ProbeManagementPage notify={notify} onOpenPlugins={() => navigate("plugins")} monitoringEnabled={monitoringEnabled} streamingEnabled={streamingEnabled} initialTab={queryParams.get("tab") === "streaming" ? "streaming" : queryParams.get("tab") === "retention" ? "retention" : undefined} /> : null}
                {page === "settings" && profile.is_admin ? <SettingsWorkbenchPage telegramGroup={queryParams.get("group") === "tgbot"} notify={notify} onBrandingChange={onBrandingChange} onWallpaperChange={onWallpaperChange} /> : null}
                {page === "plugins" && profile.is_admin ? <PluginsMarketplacePage onOpenAgents={() => navigate("servers")} onOpenProbeManagement={() => navigate("probeManagement")} onOpenStreamingManagement={() => { location.hash = "#/probeManagement?tab=streaming"; }} monitoringNode={queryParams.get("monitoring") ?? ""} /> : null}
                {page === "account" ? <AccountWorkbenchPage notify={notify} /> : null}
              </Suspense>
            </LazyPageBoundary>
          )}
        </main>
      </div>
      {page !== "bigscreen" ? (
        <div className="floating-tools" aria-label="反馈工具">
          <a className="icon-button" href="https://github.com/violetaini/relaydock-frontend/issues" target="_blank" rel="noreferrer" aria-label="反馈问题" title="反馈问题"><MessageSquareWarning size={18} /></a>
        </div>
      ) : null}
      {!profile.is_admin && <WebAnnouncementPopup key={profile.username} username={profile.username}/>}
      {toast ? <Toast {...toast} onClose={() => setToast(null)} /> : null}
    </div>
  );
}

function NavGroup({ label, className = "", children }: { label: string; className?: string; children: ReactNode }) {
  return <div className={`nav-group ${className}`.trim()}><span className="nav-label">{label}</span>{children}</div>;
}

function NavItem({
  icon,
  label,
  active,
  loading = false,
  navKey,
  dragging = false,
  onClick,
  onMouseEnter,
  onPointerDown,
  onPointerUp,
  onPointerLeave,
}: {
  icon: ReactNode;
  label: string;
  active: boolean;
  loading?: boolean;
  navKey?: string;
  dragging?: boolean;
  onClick: () => void;
  onMouseEnter?: () => void;
  onPointerDown?: (event: ReactPointerEvent) => void;
  onPointerUp?: () => void;
  onPointerLeave?: () => void;
}) {
  return (
    <button
      className={`nav-item ${active ? "is-active" : ""} ${loading ? "is-loading" : ""} ${dragging ? "is-nav-dragging-item" : ""}`}
      data-nav-key={navKey}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      title={`${label}（长按可拖动排序）`}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerLeave}
      onContextMenu={(event) => { if (dragging) event.preventDefault(); }}
    >
      {icon}
      <span>{label}</span>
      {loading ? <Spinner size={14} className="nav-item-spinner" label="" /> : <ChevronRight size={15} />}
    </button>
  );
}

function DashboardPage({ profile, navigate, userPages }: { profile: Profile; navigate: (page: PageKey, options?: HomeNavigationOptions) => void; userPages: string[] | null }) {
  if (profile.is_admin) return <AdminHome navigate={navigate} />;
  return <UserHome
    profile={profile}
    navigate={navigate}
    canNodes={pageAllowed("nodes", false, userPages)}
    canForwarding={pageAllowed("forwarding", false, userPages)}
    canSubscriptions={pageAllowed("subscribeFiles", false, userPages)}
  />;
}

function Metric({ icon, label, value, detail, tone = "accent", progress }: { icon: ReactNode; label: string; value: ReactNode; detail: string; tone?: "accent" | "good" | "info" | "warn" | "bad"; progress?: number }) {
  const validProgress = progress != null && Number.isFinite(progress) ? Math.max(0, progress) : undefined;
  const safeProgress = validProgress == null ? undefined : Math.min(100, validProgress);
  const progressText = validProgress == null ? "" : `${validProgress.toFixed(1)}%`;
  return <Surface className={`metric metric-${tone}`}><div className="metric-top"><span className="metric-icon">{icon}</span><span className="metric-copy"><span>{label}</span><small>{detail}</small></span></div><strong>{value}</strong>{safeProgress != null ? <span className="metric-progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={safeProgress} aria-valuetext={progressText}><span style={{ width: `${safeProgress}%` }} /></span> : null}</Surface>;
}


function ServersPage({ notify }: { notify: (message: string, tone?: ToastState["tone"]) => void }) {
  const [servers, setServers] = useState<RemoteServer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [installCommand, setInstallCommand] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const response = await api.get<ServerListResponse>("/api/admin/remote-servers");
      if (!response.success) throw new Error(response.message || "服务器列表加载失败");
      setServers(response.servers ?? []);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "服务器列表加载失败"); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const remove = async (server: RemoteServer) => {
    if (!confirm(`确认从控制端删除“${server.name}”？远端 Agent 不会自动卸载。`)) return;
    try {
      const response = await api.post<{ success: boolean; message: string }>("/api/admin/remote-servers/delete", { id: server.id });
      if (!response.success) throw new Error(response.message);
      notify("服务器已删除");
      await load();
    } catch (reason) { notify(reason instanceof Error ? reason.message : "删除失败", "error"); }
  };

  return (
    <>
      <PageHeader title="服务管理" description="管理远程服务器" actions={<><IconButton label="刷新" onClick={() => void load()}><RefreshCw size={18} /></IconButton><Button onClick={() => setShowCreate(true)}><Plus size={17} />添加服务器</Button></>} />
      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}
      <Surface className="table-surface">
        {loading ? <div className="center-state"><Spinner /></div> : servers.length === 0 ? <EmptyState icon={<Server size={24} />} title="尚未接入服务器" action={<Button onClick={() => setShowCreate(true)}><Plus size={16} />接入服务器</Button>} /> : (
          <div className="table-wrap"><table><thead><tr><th>服务器</th><th>连接</th><th>速度</th><th>流量</th><th>Xray</th><th aria-label="操作" /></tr></thead><tbody>{servers.map((server) => {
            const connected = server.ws_connected || server.status === "connected" || server.status === "online";
            return <tr key={server.id}><td><div className="primary-cell"><span className={`server-icon ${connected ? "is-online" : ""}`}>{connected ? <Wifi size={17} /> : <WifiOff size={17} />}</span><span><strong>{server.name}</strong><small>{server.ip_address || server.domain || "地址待上报"}</small></span></div></td><td><Badge tone={connected ? "good" : statusTone(server.status)}>{connected ? "WebSocket" : server.status || "离线"}</Badge><small className="cell-note">{relativeTime(server.last_heartbeat)}</small></td><td><span className="speed-pair"><small><ArrowUpFromLine size={13} />{formatBytes(server.current_upload_speed, true)}</small><small><ArrowDownToLine size={13} />{formatBytes(server.current_download_speed, true)}</small></span></td><td><strong>{formatBytes(server.traffic_used)}</strong><small className="cell-note">{server.traffic_limit > 0 ? `限额 ${formatBytes(server.traffic_limit)}` : "不限额"}</small></td><td><Badge tone={server.xray_running ? "good" : "neutral"}>{server.xray_running ? server.xray_version || "运行中" : "未运行"}</Badge><small className="cell-note">{server.xray_mode === "probe" ? "纯探针" : "Agent 全托管"}</small></td><td className="actions-cell"><IconButton label={`删除 ${server.name}`} onClick={() => void remove(server)}><Trash2 size={17} /></IconButton></td></tr>;
          })}</tbody></table></div>
        )}
      </Surface>
      {showCreate ? <CreateServerDialog onClose={() => setShowCreate(false)} onCreated={async (command) => { setShowCreate(false); setInstallCommand(command); await load(); }} /> : null}
      {installCommand ? <InstallCommandDialog command={installCommand} onClose={() => setInstallCommand("")} notify={notify} /> : null}
    </>
  );
}

function CreateServerDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (command: string) => void }) {
  const [form, setForm] = useState({ name: "", ip_address: "", connection_mode: "websocket", xray_mode: "embedded", traffic_limit_gb: "", ipv6_enabled: true });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setSubmitting(true); setError("");
    try {
      const result = await api.post<{ success: boolean; message: string; install_command: string }>("/api/admin/remote-servers/create", {
        name: form.name.trim(),
        ip_address: form.ip_address.trim(),
        connection_mode: form.connection_mode,
        listen_port: 0,
        xray_mode: form.xray_mode,
        traffic_limit: Math.round((Number(form.traffic_limit_gb) || 0) * 1024 ** 3),
        traffic_reset_day: 1,
        traffic_stats_mode: "both",
        traffic_source: "system",
        ipv6_enabled: form.ipv6_enabled,
        steal_self: false,
      });
      if (!result.success) throw new Error(result.message || "创建失败");
      onCreated(result.install_command);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "创建失败"); }
    finally { setSubmitting(false); }
  };
  return <Dialog title="接入服务器" description="创建连接凭据并生成 Agent 安装命令" onClose={onClose}><form onSubmit={submit} className="form-stack">{error ? <ErrorState message={error} /> : null}<Field label="名称"><input required autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Hong Kong 01" /></Field><Field label="公网地址"><input required value={form.ip_address} onChange={(e) => setForm({ ...form, ip_address: e.target.value })} placeholder="203.0.113.10" /></Field><div className="form-grid"><Field label="连接模式"><select value={form.connection_mode} onChange={(e) => setForm({ ...form, connection_mode: e.target.value })}><option value="websocket">WebSocket</option><option value="push">HTTP Push</option><option value="pull">HTTP Pull</option></select></Field><Field label="Xray 模式"><select value={form.xray_mode} onChange={(e) => setForm({ ...form, xray_mode: e.target.value })}><option value="embedded">Agent（全托管 · 自带 Xray）</option><option value="probe">纯探针（无 Xray）</option></select></Field></div><Field label="月流量限额（GB）" hint="留空表示不限额"><input type="number" min="0" step="1" value={form.traffic_limit_gb} onChange={(e) => setForm({ ...form, traffic_limit_gb: e.target.value })} /></Field><div className="dialog-actions"><Button type="button" variant="secondary" onClick={onClose}>取消</Button><Button type="submit" disabled={submitting}>{submitting ? <Spinner label="正在创建" /> : <><Plus size={16} />创建</>}</Button></div></form></Dialog>;
}

function InstallCommandDialog({ command, onClose, notify }: { command: string; onClose: () => void; notify: (message: string, tone?: ToastState["tone"]) => void }) {
  const copy = async () => {
    try { await navigator.clipboard.writeText(command); notify("安装命令已复制"); }
    catch { notify("复制失败，请手动选择命令", "error"); }
  };
  return <Dialog title="Agent 安装命令" description="该命令包含一次性接入凭据" onClose={onClose} wide><div className="command-box"><code>{command}</code><IconButton label="复制安装命令" onClick={() => void copy()}><Copy size={18} /></IconButton></div><div className="dialog-actions"><Button onClick={onClose}><Check size={16} />完成</Button></div></Dialog>;
}

function NodesPage({ profile, notify }: { profile: Profile; notify: (message: string, tone?: ToastState["tone"]) => void }) {
  const [nodes, setNodes] = useState<NodeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [showImport, setShowImport] = useState(false);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setNodes((await api.get<NodeListResponse>("/api/admin/nodes")).nodes ?? []); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "节点列表加载失败"); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return query ? nodes.filter((node) => [node.node_name, node.protocol, node.tag, node.original_server].some((value) => value?.toLowerCase().includes(query))) : nodes;
  }, [nodes, search]);
  const remove = async (node: NodeItem) => {
    if (!confirm(`确认删除节点“${node.node_name}”？相关订阅会同步更新。`)) return;
    try { await api.delete(`/api/admin/nodes/${node.id}`); notify("节点已删除"); await load(); }
    catch (reason) { notify(reason instanceof Error ? reason.message : "删除失败", "error"); }
  };
  return <><PageHeader title="节点管理" description="输入代理节点信息，集中管理节点、标签和订阅归属。" actions={<><div className="search-box"><Search size={17} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="搜索节点" /></div><IconButton label="刷新" onClick={() => void load()}><RefreshCw size={18} /></IconButton><Button onClick={() => setShowImport(true)}><Upload size={17} />导入节点</Button></>} />{error ? <ErrorState message={error} onRetry={() => void load()} /> : null}<Surface className="table-surface">{loading ? <div className="center-state"><Spinner /></div> : filtered.length === 0 ? <EmptyState icon={<Route size={24} />} title={search ? "没有匹配的节点" : "暂无节点"} action={!search ? <Button onClick={() => setShowImport(true)}><Upload size={16} />导入节点</Button> : undefined} /> : <div className="table-wrap"><table><thead><tr><th>节点</th><th>协议</th><th>归属</th><th>标签</th><th>状态</th>{profile.is_admin ? <th aria-label="操作" /> : null}</tr></thead><tbody>{filtered.map((node) => <tr key={node.id}><td><div className="primary-cell"><span className={`server-icon ${node.enabled ? "is-online" : ""}`}><Route size={17} /></span><span><strong>{node.node_name}</strong><small>ID {node.id}{node.relay_orig_server ? " · 已中转" : ""}</small></span></div></td><td><Badge tone="info">{node.protocol || "未知"}</Badge><small className="cell-note">{node.node_type === "routed" ? "路由节点" : "物理节点"}</small></td><td><strong>{node.original_server || node.created_by || "外部导入"}</strong><small className="cell-note">{node.inbound_tag || "无入站绑定"}</small></td><td>{(node.tags?.length ? node.tags : node.tag ? [node.tag] : []).length ? <div className="tag-list">{(node.tags?.length ? node.tags : [node.tag]).slice(0, 3).map((tag) => <Badge key={tag}>{tag}</Badge>)}</div> : <span className="muted">未分类</span>}</td><td><Badge tone={node.enabled ? "good" : "neutral"}>{node.enabled ? "启用" : "停用"}</Badge></td>{profile.is_admin ? <td className="actions-cell"><IconButton label={`删除 ${node.node_name}`} onClick={() => void remove(node)}><Trash2 size={17} /></IconButton></td> : null}</tr>)}</tbody></table></div>}</Surface>{showImport ? <ImportNodesDialog onClose={() => setShowImport(false)} onComplete={async (count) => { setShowImport(false); notify(`已导入 ${count} 个节点`); await load(); }} /> : null}</>;
}

function ImportNodesDialog({ onClose, onComplete }: { onClose: () => void; onComplete: (count: number) => void }) {
  const [content, setContent] = useState("");
  const [tag, setTag] = useState("");
  const [skipCert, setSkipCert] = useState(false);
  const [proxies, setProxies] = useState<Record<string, unknown>[]>([]);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const parse = async () => {
    setWorking(true); setError("");
    try { setProxies((await api.post<{ proxies: Record<string, unknown>[] }>("/api/admin/nodes/parse-uris", { content, force_node_skip_cert: skipCert })).proxies ?? []); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "解析失败"); }
    finally { setWorking(false); }
  };
  const save = async () => {
    setWorking(true); setError("");
    try {
      const nodes = proxies.map((proxy) => ({ raw_url: "", node_name: String(proxy.name ?? "未命名节点"), protocol: String(proxy.type ?? "unknown"), parsed_config: JSON.stringify(proxy), clash_config: JSON.stringify(proxy), enabled: true, tag: tag.trim(), tags: tag.trim() ? [tag.trim()] : [] }));
      const response = await api.post<{ nodes: NodeItem[] }>("/api/admin/nodes/batch", { nodes });
      onComplete(response.nodes?.length ?? nodes.length);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "导入失败"); }
    finally { setWorking(false); }
  };
  return <Dialog title="导入节点" description="支持分享链接、Clash YAML 与 Base64 订阅内容" onClose={onClose} wide><div className="form-stack">{error ? <ErrorState message={error} /> : null}{proxies.length === 0 ? <><Field label="节点内容"><textarea autoFocus rows={10} value={content} onChange={(e) => setContent(e.target.value)} placeholder="vmess://...&#10;vless://..." /></Field><div className="form-grid"><Field label="分类标签"><input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="例如：香港" /></Field><div className="field toggle-field"><span className="field-label">TLS 选项</span><Toggle checked={skipCert} onChange={setSkipCert} label="跳过证书校验" /></div></div><div className="dialog-actions"><Button variant="secondary" onClick={onClose}>取消</Button><Button disabled={!content.trim() || working} onClick={() => void parse()}>{working ? <Spinner label="正在解析" /> : <><Clipboard size={16} />解析内容</>}</Button></div></> : <><div className="import-summary"><span className="summary-icon"><Boxes size={21} /></span><span><strong>识别到 {proxies.length} 个节点</strong><small>{proxies.slice(0, 4).map((proxy) => String(proxy.name)).join("、")}{proxies.length > 4 ? " 等" : ""}</small></span></div><div className="preview-list">{proxies.slice(0, 12).map((proxy, index) => <div key={`${String(proxy.name)}-${index}`}><span>{String(proxy.name)}</span><Badge tone="info">{String(proxy.type ?? "unknown")}</Badge></div>)}</div><div className="dialog-actions"><Button variant="secondary" onClick={() => setProxies([])}>返回修改</Button><Button disabled={working} onClick={() => void save()}>{working ? <Spinner label="正在导入" /> : <><Upload size={16} />确认导入</>}</Button></div></>}</div></Dialog>;
}

function UsersPage({ notify }: { notify: (message: string, tone?: ToastState["tone"]) => void }) {
  const [users, setUsers] = useState<UserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const load = useCallback(async () => { setLoading(true); setError(""); try { setUsers((await api.get<{ users: UserItem[] }>("/api/admin/users")).users ?? []); } catch (reason) { setError(reason instanceof Error ? reason.message : "用户列表加载失败"); } finally { setLoading(false); } }, []);
  useEffect(() => { void load(); }, [load]);
  const filtered = users.filter((user) => [user.username, user.nickname, user.email, user.remark].some((value) => value?.toLowerCase().includes(search.toLowerCase())));
  const setStatus = async (user: UserItem) => {
    if (!confirm(`${user.is_active ? "停用" : "启用"}用户“${user.username}”？`)) return;
    try { await api.post("/api/admin/users/status", { username: user.username, is_active: !user.is_active }); notify(user.is_active ? "用户已停用" : "用户已启用"); await load(); }
    catch (reason) { notify(reason instanceof Error ? reason.message : "操作失败", "error"); }
  };
  return <><PageHeader title="用户管理" description="查看系统用户，调整启用状态并管理访问权限。" actions={<><div className="search-box"><Search size={17} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="搜索用户" /></div><Button onClick={() => setShowCreate(true)}><Plus size={17} />新增用户</Button></>} />{error ? <ErrorState message={error} onRetry={() => void load()} /> : null}<Surface className="table-surface">{loading ? <div className="center-state"><Spinner /></div> : filtered.length === 0 ? <EmptyState icon={<Users size={24} />} title={search ? "没有匹配的用户" : "暂无用户"} /> : <div className="table-wrap"><table><thead><tr><th>用户</th><th>套餐</th><th>本期流量</th><th>速率 / 设备</th><th>状态</th><th aria-label="操作" /></tr></thead><tbody>{filtered.map((user) => <tr key={user.username}><td><div className="primary-cell"><span className="user-avatar">{(user.nickname || user.username).slice(0, 1).toUpperCase()}</span><span><strong>{user.nickname || user.username}</strong><small>{user.username}{user.email ? ` · ${user.email}` : ""}</small></span></div></td><td><strong>{user.package_name || "未分配"}</strong><small className="cell-note">{user.package_end_date || "无到期时间"}</small></td><td><strong>{formatBytes(user.traffic_used)}</strong><small className="cell-note">{user.traffic_limit ? `限额 ${formatBytes(user.traffic_limit)}` : "不限额"}</small></td><td><strong>{user.speed_limit_mbps ? `${user.speed_limit_mbps} Mbps` : "不限速"}</strong><small className="cell-note">{user.device_limit ? `${user.device_limit} 台设备` : "设备不限"}</small></td><td><Badge tone={user.is_active ? "good" : "bad"}>{user.is_active ? "启用" : "停用"}</Badge></td><td className="actions-cell">{user.role !== "admin" ? <Button variant="ghost" onClick={() => void setStatus(user)}>{user.is_active ? "停用" : "启用"}</Button> : <Badge tone="info">管理员</Badge>}</td></tr>)}</tbody></table></div>}</Surface>{showCreate ? <CreateUserDialog onClose={() => setShowCreate(false)} onCreated={async () => { setShowCreate(false); notify("用户已创建"); await load(); }} /> : null}</>;
}

function CreateUserDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [form, setForm] = useState({ username: "", nickname: "", email: "", password: "", remark: "" });
  const [working, setWorking] = useState(false); const [error, setError] = useState("");
  const submit = async (event: FormEvent) => { event.preventDefault(); setWorking(true); setError(""); try { await api.post("/api/admin/users/create", form); onCreated(); } catch (reason) { setError(reason instanceof Error ? reason.message : "创建失败"); } finally { setWorking(false); } };
  return <Dialog title="创建用户" onClose={onClose}><form onSubmit={submit} className="form-stack">{error ? <ErrorState message={error} /> : null}<div className="form-grid"><Field label="账号"><input required autoFocus value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></Field><Field label="显示名称"><input required value={form.nickname} onChange={(e) => setForm({ ...form, nickname: e.target.value })} /></Field></div><Field label="邮箱"><input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field><Field label="初始密码"><input required type="password" minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field><Field label="备注"><input value={form.remark} onChange={(e) => setForm({ ...form, remark: e.target.value })} /></Field><div className="dialog-actions"><Button type="button" variant="secondary" onClick={onClose}>取消</Button><Button type="submit" disabled={working}>{working ? <Spinner label="正在创建" /> : <><Plus size={16} />创建</>}</Button></div></form></Dialog>;
}

function TrafficPage({ profile }: { profile: Profile }) {
  const [summary, setSummary] = useState<TrafficSummary | null>(null); const [userTraffic, setUserTraffic] = useState<Array<{ username: string; total_uplink: number; total_downlink: number; cycle_uplink: number; cycle_downlink: number }>>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState("");
  const load = useCallback(async () => { setLoading(true); setError(""); try { const results = await Promise.all([api.get<TrafficSummary>("/api/traffic/summary"), profile.is_admin ? api.get<{ users: typeof userTraffic }>("/api/admin/traffic/users") : Promise.resolve({ users: [] })]); setSummary(results[0]); setUserTraffic(results[1].users ?? []); } catch (reason) { setError(reason instanceof Error ? reason.message : "流量数据加载失败"); } finally { setLoading(false); } }, [profile.is_admin]);
  useEffect(() => { void load(); }, [load]);
  const history = summary?.history ?? []; const max = Math.max(1, ...history.map((item) => item.used_gb));
  return <><PageHeader title="流量明细" description="当前计费周期" actions={<IconButton label="刷新" onClick={() => void load()}><RefreshCw size={18} /></IconButton>} />{error ? <ErrorState message={error} onRetry={() => void load()} /> : null}<div className="metric-grid traffic-metrics"><Metric icon={<Gauge size={18} />} label="已用" value={loading ? "--" : `${summary?.metrics.total_used_gb ?? 0} GB`} detail={summary?.metrics.total_limit_gb === 0 ? "全部不限额服务器" : summary?.metrics.unlimited_used_gb ? `含不限额服务器 ${summary.metrics.unlimited_used_gb} GB` : "限额服务器已用"} /><Metric icon={<Activity size={18} />} label="剩余" value={loading ? "--" : summary?.metrics.total_limit_gb === 0 ? "不限" : `${summary?.metrics.total_remaining_gb ?? 0} GB`} detail={summary?.metrics.total_limit_gb === 0 ? "无总限额限制" : `总限额 ${summary?.metrics.total_limit_gb ?? 0} GB`} /><Metric icon={<Gauge size={18} />} label="使用率" value={loading ? "--" : summary?.metrics.total_limit_gb === 0 ? "不限额" : `${summary?.metrics.usage_percentage ?? 0}%`} detail="当前周期" /></div><Surface className="chart-surface traffic-chart"><div className="surface-heading"><div><h2>30 日用量</h2></div></div>{loading ? <div className="center-state"><Spinner /></div> : history.length === 0 ? <EmptyState icon={<Activity size={22} />} title="暂无历史记录" /> : <DailyTrafficBarChart className="bar-chart-wide" ariaLabel="30 日用量图" history={history} formatDate={(d) => d.slice(8)} />}</Surface>{profile.is_admin ? <Surface className="table-surface"><div className="surface-heading table-title"><div><h2>用户流量</h2></div></div>{userTraffic.length === 0 ? <EmptyState icon={<Users size={22} />} title="暂无用户流量" /> : <div className="table-wrap"><table><thead><tr><th>用户</th><th>周期上行</th><th>周期下行</th><th>历史总量</th></tr></thead><tbody>{userTraffic.map((item) => <tr key={item.username}><td><strong>{item.username}</strong></td><td>{formatBytes(item.cycle_uplink)}</td><td>{formatBytes(item.cycle_downlink)}</td><td>{formatBytes(item.total_uplink + item.total_downlink)}</td></tr>)}</tbody></table></div>}</Surface> : null}</>;
}

function SettingsPage({ notify }: { notify: (message: string, tone?: ToastState["tone"]) => void }) {
  const [masterURL, setMasterURL] = useState(""); const [interval, setIntervalValue] = useState(1000); const [loading, setLoading] = useState(true); const [saving, setSaving] = useState(false); const [error, setError] = useState("");
  useEffect(() => { Promise.all([api.get<{ master_url: string }>("/api/admin/system-settings/master-url"), api.get<{ refetch_interval_ms: number }>("/api/system-config/refetch-interval")]).then(([master, refresh]) => { setMasterURL(master.master_url || location.origin); setIntervalValue(refresh.refetch_interval_ms || 1000); }).catch((reason) => setError(reason instanceof Error ? reason.message : "设置加载失败")).finally(() => setLoading(false)); }, []);
  const save = async (event: FormEvent) => { event.preventDefault(); setSaving(true); setError(""); try { await Promise.all([api.put("/api/admin/system-settings/master-url", { master_url: masterURL.trim().replace(/\/$/, "") }), api.put("/api/admin/system-settings/dashboard-refresh", { refetch_interval_ms: interval })]); notify("设置已保存"); } catch (reason) { setError(reason instanceof Error ? reason.message : "保存失败"); } finally { setSaving(false); } };
  return <><PageHeader title="系统设置" description="控制端地址与数据刷新" />{error ? <ErrorState message={error} /> : null}{loading ? <Surface className="center-state"><Spinner /></Surface> : <div className="settings-layout"><form onSubmit={save} className="settings-config-form"><Surface className="settings-section"><div className="settings-heading"><span className="settings-icon"><Network size={19} /></span><div><h2>控制端地址</h2><p>Agent 安装与回连使用的公开地址</p></div></div><Field label="公开 URL"><input type="url" required value={masterURL} onChange={(e) => setMasterURL(e.target.value)} placeholder="https://console.example.com" /></Field></Surface><Surface className="settings-section"><div className="settings-heading"><span className="settings-icon"><RefreshCw size={19} /></span><div><h2>数据刷新</h2><p>控制台使用的数据刷新配置</p></div></div><Field label="刷新间隔"><select value={interval} onChange={(e) => setIntervalValue(Number(e.target.value))}><option value={1000}>1 秒</option><option value={2000}>2 秒</option><option value={5000}>5 秒</option><option value={10000}>10 秒</option><option value={30000}>30 秒</option></select></Field></Surface><div className="settings-submit"><Button type="submit" disabled={saving}>{saving ? <Spinner label="正在保存" /> : <><Check size={16} />保存设置</>}</Button></div></form><TwoFactorSettings notify={notify} /></div>}</>;
}
