import { Suspense, lazy, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import {
  Activity,
  ArrowDown,
  ArrowDownUp,
  ArrowRight,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  CircleUserIcon,
  Clapperboard,
  DollarSign,
  Cpu,
  ExternalLink,
  Gauge,
  Globe,
  Grid2X2,
  Grid3X3,
  HardDrive,
  HelpCircle,
  Info,
  KeyRound,
  Languages,
  List,
  LockKeyhole,
  LogIn,
  Menu,
  Monitor,
  MapPin,
  Clock,
  MemoryStick,
  Moon,
  Sun,
  Network,
  Radio,
  RotateCw,
  Search,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  X,
} from "lucide-react";
import { api, ApiError, setToken } from "./api";
import { BRAND_NAME, BrandMark, brandLogoURL, useBranding } from "./brand";
import { useAppearanceBackground } from "./appearance-background";
import { CountryFlag, normalizeCountryCode } from "./country-flag";
import { ProbeStreamingGrid, ProbeStreamingModal, type ProbeStreamingEntry, type ProbeStreamingStackMode } from "./probe-streaming-modal";
import { MonitoringChartLoading, MonitoringDetailPage, preloadMonitoringDetail } from "./monitoring-detail-entry";
import { resolveProbeRegionLabel, resolveProbeServerGeo } from "./noc-geo";
import type { ProbeGlobeCitySelection } from "./probe-globe";
const ProbeGlobeShowcase = lazy(() => import("./probe-globe").then((m) => ({ default: m.ProbeGlobeShowcase })));
import { GitHubIcon, GoogleIcon, OIDCIcon } from "./oauth-icons";
import { OSIcon } from "./os-icon";
import { ProbeBillingModal, useProbeExchangeRates } from "./probe-billing-modal";
import { evaluateServerBilling, formatCurrencyAmount, hasServerBillingInfo, normalizeDateInput, summarizeFleetBilling } from "./server-billing";
import type { Session } from "./types";
import { Button, ErrorState, Field, Spinner, formatBytes } from "./ui";

declare global {
  interface Window {
    turnstile?: {
      render: (element: HTMLElement, options: { sitekey: string; callback: (token: string) => void; "expired-callback": () => void; "error-callback": () => void; "timeout-callback": () => void; theme: "light" | "dark" }) => string;
      remove: (id: string) => void;
    };
  }
}

function AuthVisual({ mode }: { mode: "setup" | "login" }) {
  const branding = useBranding();
  const projectName = branding.name?.trim() || BRAND_NAME;
  return (
    <aside className="auth-visual" aria-label={`${projectName} 控制端`}>
      <div className="brand brand-auth"><BrandMark size={27} /><span>{projectName}</span></div>
      <div className="topology" aria-hidden="true">
        <div className="topology-line line-a" />
        <div className="topology-line line-b" />
        <span className="topology-node node-master"><Network size={20} /></span>
        <span className="topology-node node-one"><Server size={18} /></span>
        <span className="topology-node node-two"><Server size={18} /></span>
        <span className="topology-pulse pulse-one" />
        <span className="topology-pulse pulse-two" />
      </div>
      <div className="auth-visual-copy">
        <span className="eyebrow">{mode === "setup" ? "首次启动" : "Control plane"}</span>
        <h1>{mode === "setup" ? "建立控制端" : "统一掌握每条链路"}</h1>
        <div className="auth-facts">
          <span><Check size={15} />状态与流量实时汇总</span>
          <span><Check size={15} />节点配置集中管理</span>
          <span><Check size={15} />凭据仅在必要时显示</span>
        </div>
      </div>
    </aside>
  );
}

export function SetupScreen({ onComplete, tokenRequired = false }: { onComplete: () => void; tokenRequired?: boolean }) {
  const branding = useBranding();
  const projectName = branding.name?.trim() || BRAND_NAME;
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    username: "admin",
    password: "",
    confirm: "",
    nickname: "管理员",
    email: "",
    domain: location.origin,
    setupToken: "",
  });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (form.password.length < 10) {
      setError("密码至少需要 10 个字符");
      return;
    }
    if (form.password !== form.confirm) {
      setError("两次输入的密码不一致");
      return;
    }
    setSubmitting(true);
    try {
      await api.post("/api/setup/init", {
        username: form.username.trim(),
        password: form.password,
        nickname: form.nickname.trim(),
        email: form.email.trim(),
        domain: "",
        setup_token: form.setupToken.trim(),
      });
      onComplete();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "初始化失败");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="auth-layout">
      <AuthVisual mode="setup" />
      <section className="auth-panel">
        <div className="auth-form-wrap">
          <div className="mobile-brand brand"><BrandMark size={24} /><span>{projectName}</span></div>
          <span className="auth-step">初始化</span>
          <h2>创建首位管理员</h2>
          <p className="auth-subtitle">完成后即可接入服务器和节点。</p>
          {tokenRequired ? <p className="auth-subtitle">请输入安装脚本输出的一次性初始化令牌（也可在服务器数据目录 setup-token 文件查看）。</p> : null}
          {error ? <ErrorState message={error} /> : null}
          <form onSubmit={submit} className="form-stack">
            <div className="form-grid">
              <Field label="管理员账号"><input required autoComplete="username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></Field>
              <Field label="显示名称"><input required value={form.nickname} onChange={(e) => setForm({ ...form, nickname: e.target.value })} /></Field>
            </div>
            <Field label="邮箱"><input type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="admin@example.com" /></Field>
            {tokenRequired ? <Field label="初始化令牌"><input required autoComplete="off" value={form.setupToken} onChange={(e) => setForm({ ...form, setupToken: e.target.value })} placeholder="安装脚本输出的一次性令牌" /></Field> : null}
            <Field label="登录密码"><input required type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
            <Field label="确认密码"><input required type="password" autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} /></Field>
            <Button type="submit" disabled={submitting}>{submitting ? <Spinner label="正在创建" /> : <><ShieldCheck size={17} />创建管理员<ArrowRight size={17} /></>}</Button>
          </form>
        </div>
      </section>
    </main>
  );
}

export interface PublicProbeServer {
  name?: string;
  monitoring_key?: string;
  country_code?: string;
  upload_speed?: number;
  download_speed?: number;
  traffic_used?: number;
  traffic_limit?: number;
  cpu_pct?: number;
  loadavg?: string;
  mem_used?: number;
  mem_total?: number;
  mem_pct?: number;
  disk_used?: number;
  disk_total?: number;
  disk_pct?: number;
  os_name?: string;
  os_version?: string;
  host_arch?: string;
  cpu_model?: string;
  cpu_cores?: number;
  uptime_sec?: number;
  online?: boolean;
  price?: number;
  currency?: string;
  billing_cycle?: number;
  expired_at?: string;
  auto_renewal?: boolean;
  streaming?: ProbeStreamingEntry[];
}

export interface PublicProbeState {
  enabled: boolean;
  title?: string;
  logo?: string;
  block_login?: boolean;
  show_name?: boolean;
  metric_cpu?: boolean;
  metric_mem?: boolean;
  metric_disk?: boolean;
  metric_traffic?: boolean;
  metric_speed?: boolean;
  // The public endpoint uses these aliases so it never needs to expose the
  // administrative metric_* configuration in a public response.
  show_cpu?: boolean;
  show_memory?: boolean;
  show_disk?: boolean;
  show_traffic?: boolean;
  show_speed?: boolean;
  show_monitoring?: boolean;
  show_streaming?: boolean;
  show_welcome?: boolean;
  hitokoto_enabled?: boolean;
  hitokoto_api?: string;
  streaming_stack_mode?: ProbeStreamingStackMode;
  servers?: PublicProbeServer[];
}

const publicProbeDefaults: PublicProbeState = {
  enabled: false,
  servers: [],
};

function booleanValue(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function finiteNumber(value: unknown): number | undefined {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : undefined;
}

function boundedText(value: unknown, maxLength = 96): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  if (!text || text.length > maxLength || /[\r\n\u0000]/.test(text)) return undefined;
  return text;
}

function publicProbeServer(value: unknown): PublicProbeServer | null {
  if (!value || typeof value !== "object") return null;
  const source = value as Record<string, unknown>;
  return {
    name: typeof source.name === "string" ? source.name : undefined,
    monitoring_key: typeof source.monitoring_key === "string" && /^[a-f0-9]{32}$/.test(source.monitoring_key) ? source.monitoring_key : undefined,
    country_code: normalizeCountryCode(source.country_code),
    online: booleanValue(source.online),
    upload_speed: finiteNumber(source.upload_speed),
    download_speed: finiteNumber(source.download_speed),
    traffic_used: finiteNumber(source.traffic_used),
    traffic_limit: finiteNumber(source.traffic_limit),
    cpu_pct: finiteNumber(source.cpu_pct),
    loadavg: boundedText(source.loadavg),
    mem_used: finiteNumber(source.mem_used),
    mem_total: finiteNumber(source.mem_total),
    mem_pct: finiteNumber(source.mem_pct),
    disk_used: finiteNumber(source.disk_used),
    disk_total: finiteNumber(source.disk_total),
    disk_pct: finiteNumber(source.disk_pct),
    os_name: boundedText(source.os_name, 32),
    os_version: boundedText(source.os_version, 96),
    host_arch: boundedText(source.host_arch, 24),
    cpu_model: boundedText(source.cpu_model, 96),
    cpu_cores: finiteNumber(source.cpu_cores),
    uptime_sec: finiteNumber(source.uptime_sec),
    price: finiteNumber(source.price),
    currency: boundedText(source.currency, 8),
    billing_cycle: finiteNumber(source.billing_cycle),
    expired_at: boundedText(source.expired_at, 32),
    auto_renewal: booleanValue(source.auto_renewal),
    streaming: Array.isArray(source.streaming)
      ? source.streaming.flatMap((item) => {
          if (!item || typeof item !== "object") return [];
          const entry = item as Record<string, unknown>;
          const service = boundedText(entry.service, 24);
          const status = boundedText(entry.status, 16);
          if (!service || !status) return [];
          const parseStack = (raw: unknown) => {
            if (!raw || typeof raw !== "object") return undefined;
            const s = raw as Record<string, unknown>;
            const st = boundedText(s.status, 16);
            if (!st) return undefined;
            return { status: st, region: boundedText(s.region, 16), detail: boundedText(s.detail, 120) };
          };
          return [{
            service,
            status,
            region: boundedText(entry.region, 16),
            detail: boundedText(entry.detail, 120),
            ipv4: parseStack(entry.ipv4),
            ipv6: parseStack(entry.ipv6),
          }];
        })
      : undefined,
  };
}

/**
 * Keep the browser-side representation deliberately narrow. Public frames are
 * untrusted and this drops fields that are not part of the probe contract.
 */
export function normalizePublicProbeState(value: unknown): PublicProbeState | null {
  if (!value || typeof value !== "object") return null;
  const source = value as Record<string, unknown>;
  if (typeof source.enabled !== "boolean") return null;
  const servers = Array.isArray(source.servers)
    ? source.servers.map(publicProbeServer).filter((server): server is PublicProbeServer => server !== null)
    : [];
  return {
    enabled: source.enabled,
    title: typeof source.title === "string" ? source.title : undefined,
    logo: typeof source.logo === "string" ? source.logo : undefined,
    block_login: booleanValue(source.block_login),
    show_name: booleanValue(source.show_name),
    metric_cpu: booleanValue(source.metric_cpu),
    metric_mem: booleanValue(source.metric_mem),
    metric_disk: booleanValue(source.metric_disk),
    metric_traffic: booleanValue(source.metric_traffic),
    metric_speed: booleanValue(source.metric_speed),
    show_cpu: booleanValue(source.show_cpu),
    show_memory: booleanValue(source.show_memory),
    show_disk: booleanValue(source.show_disk),
    show_traffic: booleanValue(source.show_traffic),
    show_speed: booleanValue(source.show_speed),
    show_monitoring: booleanValue(source.show_monitoring),
    show_welcome: booleanValue(source.show_welcome),
    hitokoto_enabled: booleanValue(source.hitokoto_enabled),
    hitokoto_api: typeof source.hitokoto_api === "string" && /^https?:\/\//.test(source.hitokoto_api) ? source.hitokoto_api : undefined,
    streaming_stack_mode: source.streaming_stack_mode === "ipv4" || source.streaming_stack_mode === "ipv6" ? source.streaming_stack_mode : "dual",
    servers,
  };
}

export function emptyPublicProbeState(): PublicProbeState {
  return { ...publicProbeDefaults, servers: [] };
}

function isProbeMetricEnabled(probe: PublicProbeState, publicKey: "show_cpu" | "show_memory" | "show_disk" | "show_traffic" | "show_speed", adminKey: "metric_cpu" | "metric_mem" | "metric_disk" | "metric_traffic" | "metric_speed", fallback: boolean) {
  return probe[publicKey] ?? probe[adminKey] ?? fallback;
}

function percent(value: number | undefined, total?: number): number | undefined {
  if (value === undefined) return undefined;
  const output = total && total > 0 ? value / total * 100 : value;
  return Number.isFinite(output) ? Math.min(100, Math.max(0, output)) : undefined;
}

function formatPercent(value: number | undefined) {
  if (value === undefined) return "--";
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)}%`;
}

function loadAverageDetail(value: string | undefined) {
  const values = value?.split(/\s+/).slice(0, 3).join(" / ");
  return values ? `负载 ${values}` : undefined;
}

function ProbeMetric({
  icon,
  label,
  labelMeta,
  value,
  progress,
  unlimited = false,
  detail,
  tone = "default",
}: {
  icon: ReactNode;
  label: string;
  labelMeta?: string;
  value: string;
  progress?: number;
  unlimited?: boolean;
  detail?: string;
  tone?: "cpu" | "mem" | "disk" | "traffic" | "default";
}) {
  let statusClass = "is-normal";
  if (progress !== undefined) {
    if (progress >= 90) statusClass = "is-danger";
    else if (progress >= 75) statusClass = "is-warning";
  }
  return (
    <div className={`public-probe-metric tone-${tone} ${statusClass}`}>
      <div className="public-probe-metric-heading">
        <span className="public-probe-metric-icon">{icon}</span>
        <span className="public-probe-metric-label-group">
          <small className="public-probe-metric-label">{label}</small>
          {labelMeta ? <span className="public-probe-metric-meta">{labelMeta}</span> : null}
        </span>
        <strong className="public-probe-metric-value">{value}</strong>
      </div>
      {progress !== undefined || unlimited ? (
        <span
          className={`public-probe-meter${unlimited ? " is-unlimited" : ""}`}
          aria-label={`${label} ${value}`}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
          aria-valuetext={unlimited ? "不限额" : undefined}
        >
          <i style={{ width: `${progress ?? 0}%` }} />
        </span>
      ) : null}
      {detail ? <small className="public-probe-metric-detail">{detail}</small> : null}
    </div>
  );
}

function visitorOSBrowser() {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad|iPod/.test(ua) ? "iOS" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "未知系统";
  const browser = /Edg\//.test(ua) ? "Edge 浏览器" : /Chrome\//.test(ua) ? "Chrome 浏览器" : /Firefox\//.test(ua) ? "Firefox 浏览器" : /Safari\//.test(ua) ? "Safari 浏览器" : "未知浏览器";
  return { os, browser };
}

function ProbeWelcomeCard({ title, logoUrl }: { title: string; logoUrl?: string }) {
  const [visible, setVisible] = useState(false);
  const [visitor, setVisitor] = useState<{ ip?: string; region?: string; city?: string; country?: string; isp?: string } | null>(null);
  const [ipHidden, setIpHidden] = useState(false);
  const [ispHidden, setIspHidden] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/public/probe-visitor")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (!cancelled && data && typeof data.ip === "string") setVisitor(data); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setTimeout(() => setVisible(true), 100); });
    return () => { cancelled = true; };
  }, []);
  const { os, browser } = visitorOSBrowser();
  const dateText = new Date().toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric" });
  const message = visitor?.region && visitor?.city
    ? `欢迎来自 ${visitor.region}, ${visitor.city} 的朋友！`
    : visitor?.country ? `欢迎来自 ${visitor.country} 的朋友！` : "欢迎你，朋友！";
  return (
    <aside className={`public-probe-welcome${visible ? " show" : ""}`} aria-label="访客欢迎">
      <div className="public-probe-welcome-head">
        {logoUrl ? <img src={logoUrl} alt="" /> : null}
        <strong>欢迎访问{title}</strong>
        <button type="button" aria-label="关闭欢迎卡" onClick={() => setVisible(false)}><X size={16} /></button>
      </div>
      <div className="public-probe-welcome-body">
        <p>{message}</p>
        <p><Monitor size={14} />{os}</p>
        <p><Globe size={14} />{browser}</p>
        {visitor?.ip ? <p className="is-clickable" onClick={() => setIpHidden(!ipHidden)}><MapPin size={14} /><span className={ipHidden ? "is-spoiler" : ""}>{visitor.ip}</span></p> : null}
        {visitor?.isp ? <p className="is-clickable" onClick={() => setIspHidden(!ispHidden)}><ShieldCheck size={14} /><span className={ispHidden ? "is-spoiler" : ""}>{visitor.isp}</span></p> : null}
        <p><Clock size={14} />{dateText}</p>
      </div>
    </aside>
  );
}

const OFFICIAL_HITOKOTO_API = "https://v1.hitokoto.cn/?c=a";

// Built-in fallback quotes (Kyoto Animation) so the capsule never disappears
// when both the configured API and the official endpoint are unreachable.
export const BUILTIN_HITOKOTO_QUOTES: { text: string; from: string }[] = [
  { text: "我对普通的人类没有兴趣。", from: "凉宫春日的忧郁" },
  { text: "只要有趣，什么都可以。", from: "凉宫春日的忧郁" },
  { text: "未来是靠自己开拓的。", from: "凉宫春日的忧郁" },
  { text: "我可是团长，听我的就对了。", from: "凉宫春日的忧郁" },
  { text: "世界如此无聊，那就让它热闹起来。", from: "凉宫春日的忧郁" },
  { text: "有希，书借我看看。", from: "凉宫春日的忧郁" },
  { text: "朝比奈学姐，茶很好喝。", from: "凉宫春日的忧郁" },
  { text: "夏天，就该去寻找不可思议。", from: "凉宫春日的忧郁" },
  { text: "我很好奇！", from: "冰菓" },
  { text: "节能主义者也要认真一次。", from: "冰菓" },
  { text: "没有结论的推理，只是猜测。", from: "冰菓" },
  { text: "玫瑰色的校园生活，并不适合我。", from: "冰菓" },
  { text: "真相，往往藏在细节里。", from: "冰菓" },
  { text: "我只是个普通人。", from: "冰菓" },
  { text: "冰菓，是冰淇淋的谐音。", from: "冰菓" },
  { text: "好奇心会让人停不下来。", from: "冰菓" },
  { text: "只要是客人的愿望，无论身在何处都能到达。", from: "紫罗兰永恒花园" },
  { text: "我想知道，爱是什么意思。", from: "紫罗兰永恒花园" },
  { text: "信件能传达心意。", from: "紫罗兰永恒花园" },
  { text: "我是自动手记人偶，薇尔莉特。", from: "紫罗兰永恒花园" },
  { text: "话语有时像刀，也能像花。", from: "紫罗兰永恒花园" },
  { text: "少佐，我还活着。", from: "紫罗兰永恒花园" },
  { text: "心意，要亲手写下来。", from: "紫罗兰永恒花园" },
  { text: "春天到了，花也开了。", from: "紫罗兰永恒花园" },
  { text: "我想变得特别。", from: "吹响吧！上低音号" },
  { text: "合奏，是大家一起呼吸。", from: "吹响吧！上低音号" },
  { text: "不想输，所以才要练习。", from: "吹响吧！上低音号" },
  { text: "音乐不会说谎。", from: "吹响吧！上低音号" },
  { text: "下一首，一起吹吧。", from: "吹响吧！上低音号" },
  { text: "喜欢上低音号的音色。", from: "吹响吧！上低音号" },
  { text: "全国大赛，我们来了。", from: "吹响吧！上低音号" },
  { text: "悔恨的眼泪，也是青春。", from: "吹响吧！上低音号" },
  { text: "能哭的地方，只有厕所和爸爸的怀里。", from: "CLANNAD" },
  { text: "小镇是大家的大家庭。", from: "CLANNAD" },
  { text: "团子大家族，永远在一起。", from: "CLANNAD" },
  { text: "梦想实现了吗？", from: "CLANNAD" },
  { text: "家人，就是要互相扶持。", from: "CLANNAD" },
  { text: "汐，爸爸带你去旅行。", from: "CLANNAD" },
  { text: "面包很好吃，要尝尝吗？", from: "CLANNAD" },
  { text: "人生没有后悔药。", from: "CLANNAD" },
  { text: "爆裂吧现实！粉碎吧精神！放逐这个世界！", from: "中二病也要谈恋爱" },
  { text: "邪王真眼是最强的。", from: "中二病也要谈恋爱" },
  { text: "契约已经成立。", from: "中二病也要谈恋爱" },
  { text: "中二病也要谈恋爱。", from: "中二病也要谈恋爱" },
  { text: "不可视境界线就在前方。", from: "中二病也要谈恋爱" },
  { text: "勇太，陪我去寻找吧。", from: "中二病也要谈恋爱" },
  { text: "我只游自由泳。", from: "Free!" },
  { text: "水里，是自由的世界。", from: "Free!" },
  { text: "接力，是四个人的心跳。", from: "Free!" },
  { text: "鲭鱼很好吃。", from: "Free!" },
  { text: "泳池见，凛。", from: "Free!" },
  { text: "放学后的茶会，是我们最重要的时间。", from: "轻音少女" },
  { text: "轻飘飘的时间，慢慢流淌。", from: "轻音少女" },
  { text: "吉他，名字叫吉太。", from: "轻音少女" },
  { text: "蛋糕和红茶，缺一不可。", from: "轻音少女" },
  { text: "一起演奏吧，放学后茶会。", from: "轻音少女" },
  { text: "毕业不是结束。", from: "轻音少女" },
  { text: "唯，练习了没有？", from: "轻音少女" },
  { text: "巧克力螺，到底从哪头吃？", from: "幸运星" },
  { text: "宅也是一种生活方式。", from: "幸运星" },
  { text: "游戏存档比什么都重要。", from: "幸运星" },
  { text: "泉此方，参上。", from: "幸运星" },
  { text: "日常就是这样平平淡淡。", from: "幸运星" },
  { text: "日常就是奇迹的连续。", from: "日常" },
  { text: "博士，我想吃鲑鱼。", from: "日常" },
  { text: "名乃的发条，是浪漫。", from: "日常" },
  { text: "鹿肉？不存在的。", from: "日常" },
  { text: "今天也要元气满满。", from: "日常" },
  { text: "玉子屋的年糕，最好吃了。", from: "玉子市场" },
  { text: "商店街的大家都是一家人。", from: "玉子市场" },
  { text: "德拉，少吃点年糕。", from: "玉子市场" },
  { text: "年糕年糕，软软糯糯。", from: "玉子市场" },
  { text: "不愉快！", from: "境界的彼方" },
  { text: "眼镜娘是正义。", from: "境界的彼方" },
  { text: "未来，我们一起活下去。", from: "境界的彼方" },
  { text: "血之境界，展开。", from: "境界的彼方" },
  { text: "秋人前辈，听我说。", from: "境界的彼方" },
  { text: "甘城游乐园，绝不倒闭。", from: "甘城光辉游乐园" },
  { text: "公主的笑容要守护。", from: "甘城光辉游乐园" },
  { text: "五十铃，报告情况。", from: "甘城光辉游乐园" },
  { text: "游乐园是梦想的地方。", from: "甘城光辉游乐园" },
  { text: "弓道，是心与弦的对话。", from: "弦音" },
  { text: "弦音清脆，心无杂念。", from: "弦音" },
  { text: "射中靶心，先射中自己。", from: "弦音" },
  { text: "风止，箭发。", from: "弦音" },
  { text: "青鸟总有一天要飞走。", from: "利兹与青鸟" },
  { text: "双簧管的音色，像告白。", from: "利兹与青鸟" },
  { text: "利兹和青鸟的故事。", from: "利兹与青鸟" },
  { text: "喜欢，就要说出口。", from: "利兹与青鸟" },
  { text: "我想和你做朋友。", from: "声之形" },
  { text: "对不起，我一直想说。", from: "声之形" },
  { text: "声音传不到，心意可以。", from: "声之形" },
  { text: "抬起头，看着大家。", from: "声之形" },
  { text: "活下去，是赎罪也是希望。", from: "声之形" },
  { text: "托尔，女仆装很适合你。", from: "小林家的龙女仆" },
  { text: "龙也要努力工作。", from: "小林家的龙女仆" },
  { text: "康娜，想吃东西。", from: "小林家的龙女仆" },
  { text: "观铃，夏天的大海很蓝。", from: "AIR" },
  { text: "翼，是自由的象征。", from: "AIR" },
  { text: "雪中相遇，是奇迹。", from: "Kanon" },
];

type HitokotoQuote = { text: string; from: string };

async function fetchHitokotoQuote(url: string, signal: AbortSignal): Promise<HitokotoQuote> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`hitokoto ${res.status}`);
  const raw = await res.text();
  let data: { hitokoto?: unknown; text?: unknown; from?: unknown; from_who?: unknown };
  try { data = JSON.parse(raw); } catch { data = { hitokoto: raw.trim() }; }
  const text = typeof data.hitokoto === "string" ? data.hitokoto.trim() : typeof data.text === "string" ? data.text.trim() : "";
  if (!text) throw new Error("hitokoto empty");
  const from = typeof data.from === "string" && data.from ? data.from : typeof data.from_who === "string" ? data.from_who : "";
  return { text, from };
}

const HITOKOTO_TIMEOUT_MS = 10000;

// Try the configured API first; only fall back to the official endpoint when the
// custom source fails or times out so custom categories aren't canceled by a race.
export async function raceHitokotoQuotes(apiUrl: string): Promise<HitokotoQuote> {
  const urls = [...new Set([apiUrl, OFFICIAL_HITOKOTO_API].filter(Boolean))];
  for (const url of urls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), HITOKOTO_TIMEOUT_MS);
    try {
      return await fetchHitokotoQuote(url, controller.signal);
    } catch {
      // Try the next fallback source.
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error("hitokoto unavailable");
}

function ProbeHitokotoBar({ apiUrl }: { apiUrl: string }) {
  const builtinIndex = useRef(Math.floor(Math.random() * BUILTIN_HITOKOTO_QUOTES.length));
  const loadSeq = useRef(0);
  const viewportRef = useRef<HTMLSpanElement | null>(null);
  const trackRef = useRef<HTMLSpanElement | null>(null);
  const [quote, setQuote] = useState<HitokotoQuote>(() => BUILTIN_HITOKOTO_QUOTES[builtinIndex.current]);
  const [overflowPx, setOverflowPx] = useState(0);
  const load = () => {
    const seq = ++loadSeq.current;
    raceHitokotoQuotes(apiUrl).then(
      (next) => { if (loadSeq.current === seq) setQuote(next); },
      () => {
        if (loadSeq.current !== seq) return;
        builtinIndex.current = (builtinIndex.current + 1) % BUILTIN_HITOKOTO_QUOTES.length;
        setQuote(BUILTIN_HITOKOTO_QUOTES[builtinIndex.current]);
      },
    );
  };
  useEffect(load, [apiUrl]);
  useEffect(() => {
    const measure = () => {
      const viewport = viewportRef.current;
      const track = trackRef.current;
      if (!viewport || !track) return;
      const diff = Math.ceil(track.scrollWidth - viewport.clientWidth);
      setOverflowPx(diff > 2 ? diff : 0);
    };
    measure();
    const raf = window.requestAnimationFrame(measure);
    window.addEventListener("resize", measure);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (viewportRef.current) ro?.observe(viewportRef.current);
    if (trackRef.current) ro?.observe(trackRef.current);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", measure);
      ro?.disconnect();
    };
  }, [quote.text, quote.from]);
  const durationSeconds = Math.max(6, Math.min(20, 4.5 + overflowPx / 18));
  return (
    <button type="button" className="public-probe-hitokoto" title="点击换一句" onClick={load}>
      <span ref={viewportRef} className={`public-probe-hitokoto-viewport${overflowPx > 0 ? " is-overflowing" : ""}`}>
        <span
          key={`${quote.text}|${quote.from}`}
          ref={trackRef}
          className="public-probe-hitokoto-track"
          style={
            overflowPx > 0
              ? ({
                  "--hitokoto-offset": `-${overflowPx}px`,
                  "--hitokoto-duration": `${durationSeconds.toFixed(1)}s`,
                } as CSSProperties)
              : undefined
          }
        >
          {quote.text}
          {quote.from ? <span className="public-probe-hitokoto-from"> —— 《{quote.from}》</span> : null}
        </span>
      </span>
    </button>
  );
}

interface ProbeRegionGroup {
  code: string;
  label: string;
  count: number;
  onlineCount: number;
}

function ProbeRegionStrip({
  groups,
  activeCode,
  onToggle,
}: {
  groups: ProbeRegionGroup[];
  activeCode: string;
  onToggle: (code: string) => void;
}) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{ down: boolean; startX: number; startLeft: number; moved: boolean }>({
    down: false,
    startX: 0,
    startLeft: 0,
    moved: false,
  });
  const [fade, setFade] = useState<{ left: boolean; right: boolean }>({ left: false, right: false });
  const [dragging, setDragging] = useState(false);

  const syncFade = () => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 2) {
      setFade((cur) => (cur.left || cur.right ? { left: false, right: false } : cur));
      return;
    }
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft < maxScroll - 2;
    setFade((cur) => (cur.left === left && cur.right === right ? cur : { left, right }));
  };

  useEffect(() => {
    syncFade();
    const el = scrollerRef.current;
    if (!el) return;
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncFade) : null;
    ro?.observe(el);
    window.addEventListener("resize", syncFade);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", syncFade);
    };
  }, [groups.length]);

  useEffect(() => {
    if (!activeCode || !scrollerRef.current) return;
    const activeBtn = scrollerRef.current.querySelector<HTMLButtonElement>(`[data-region-code="${activeCode}"]`);
    if (activeBtn && typeof activeBtn.scrollIntoView === "function") {
      activeBtn.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }
  }, [activeCode]);

  const fadeClass = fade.left && fade.right ? " is-fade-both" : fade.left ? " is-fade-left" : fade.right ? " is-fade-right" : "";

  return (
    <div
      ref={scrollerRef}
      className={`public-probe-region-bar${fadeClass}${dragging ? " is-dragging" : ""}`}
      role="tablist"
      aria-label="按地区分类（再次点击取消）"
      onScroll={syncFade}
      onWheel={(e) => {
        const el = scrollerRef.current;
        if (!el || el.scrollWidth <= el.clientWidth) return;
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          e.preventDefault();
          el.scrollLeft += e.deltaY;
          syncFade();
        }
      }}
      onPointerDown={(e) => {
        if (e.pointerType === "touch" || !scrollerRef.current) return;
        if (scrollerRef.current.scrollWidth <= scrollerRef.current.clientWidth) return;
        dragStateRef.current = {
          down: true,
          startX: e.clientX,
          startLeft: scrollerRef.current.scrollLeft,
          moved: false,
        };
      }}
      onPointerMove={(e) => {
        const st = dragStateRef.current;
        const el = scrollerRef.current;
        if (!st.down || !el) return;
        const dx = e.clientX - st.startX;
        if (!st.moved && Math.abs(dx) > 4) {
          st.moved = true;
          setDragging(true);
        }
        if (st.moved) {
          el.scrollLeft = st.startLeft - dx;
          syncFade();
        }
      }}
      onPointerUp={() => {
        if (dragStateRef.current.down) {
          dragStateRef.current.down = false;
          setDragging(false);
          window.setTimeout(() => { dragStateRef.current.moved = false; }, 0);
        }
      }}
      onPointerLeave={() => {
        if (dragStateRef.current.down) {
          dragStateRef.current.down = false;
          setDragging(false);
          dragStateRef.current.moved = false;
        }
      }}
    >
      {groups.map((group) => {
        const isActive = activeCode === group.code;
        return (
          <button
            key={group.code}
            type="button"
            role="tab"
            data-region-code={group.code}
            aria-selected={isActive}
            className={`public-probe-region-btn${isActive ? " is-active" : ""}${group.onlineCount === 0 ? " is-offline" : ""}`}
            title={isActive ? `${group.label} · 再次点击取消筛选` : `${group.label} · ${group.onlineCount}/${group.count} 在线`}
            onClick={() => {
              if (dragStateRef.current.moved) return;
              onToggle(group.code);
            }}
          >
            <CountryFlag countryCode={group.code} className="public-probe-region-flag" />
            <span className="public-probe-region-code">{group.code}</span>
            <em>{group.count}</em>
          </button>
        );
      })}
    </div>
  );
}

export function PublicProbeScreen({
  probe,
  onLogin,
  loginLabel = "登录",
  wallpaper = "",
}: {
  probe: PublicProbeState;
  onLogin: () => void;
  loginLabel?: string;
  wallpaper?: string;
}) {
  const branding = useBranding();
  const servers = probe.servers ?? [];
  const readNodeFromLocation = () =>
    typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("node") ?? "" : "";
  const [requestedNode, setRequestedNode] = useState(readNodeFromLocation);

  useEffect(() => {
    const syncFromURL = () => setRequestedNode(readNodeFromLocation());
    window.addEventListener("popstate", syncFromURL);
    return () => window.removeEventListener("popstate", syncFromURL);
  }, []);

  const detailNode = probe.show_monitoring && /^[a-f0-9]{32}$/.test(requestedNode) ? requestedNode : "";
  const detailServer = useMemo(() => {
    if (!detailNode) return null;
    const idx = servers.findIndex((s) => s.monitoring_key === detailNode);
    if (idx < 0) return null;
    const s = servers[idx];
    return {
      name: probe.show_name && s.name ? s.name : `服务器 #${idx + 1}`,
      online: Boolean(s.online),
      country_code: s.country_code,
      cpu_pct: s.cpu_pct,
      loadavg: s.loadavg,
      mem_used: s.mem_used,
      mem_total: s.mem_total,
      mem_pct: s.mem_pct,
      disk_used: s.disk_used,
      disk_total: s.disk_total,
      disk_pct: s.disk_pct,
      upload_speed: s.upload_speed,
      download_speed: s.download_speed,
      traffic_used: s.traffic_used,
      traffic_limit: s.traffic_limit,
      os_name: s.os_name,
      os_version: s.os_version,
      host_arch: s.host_arch,
      cpu_model: s.cpu_model,
      cpu_cores: s.cpu_cores,
      uptime_sec: s.uptime_sec,
      streaming: s.streaming,
    };
  }, [detailNode, probe.show_name, servers]);

  const buildProbeURL = (nodeKey: string) => {
    const params = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
    if (nodeKey) params.set("node", nodeKey);
    else params.delete("node");
    const qs = params.toString();
    return qs ? `?${qs}` : (typeof window !== "undefined" ? window.location.pathname || "/" : "/");
  };

  const navigateDetail = (nodeKey: string) => {
    const target = buildProbeURL(nodeKey);
    if (typeof window !== "undefined" && window.history?.pushState) {
      window.history.pushState(null, "", target);
    }
    setRequestedNode(nodeKey);
    if (typeof window !== "undefined") window.scrollTo?.({ top: 0, behavior: "instant" as ScrollBehavior });
  };
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [globeVisible, setGlobeVisible] = useState(false);
  const [globeAutoRotate, setGlobeAutoRotate] = useState(true);
  const [globeCityFilter, setGlobeCityFilter] = useState<ProbeGlobeCitySelection | null>(null);
  const [regionFilter, setRegionFilter] = useState<string>("");
  const [toolsOpen, setToolsOpen] = useState(false);
  const [financeOpen, setFinanceOpen] = useState(false);
  const [streamingOpen, setStreamingOpen] = useState(false);
  const [quickDetail, setQuickDetail] = useState<{ server: PublicProbeServer; index: number } | null>(null);
  const headerControls = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [filterStatus, setFilterStatus] = useState<"all" | "online" | "offline">("all");
  const [sortBy, setSortBy] = useState<"default" | "speed" | "traffic" | "cpu">("default");
  const { background, isVideo: isVideoBackground, canRefresh, refresh, onError: onBackgroundError } = useAppearanceBackground(wallpaper);
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    if (typeof document !== "undefined" && document.documentElement.dataset.theme === "light") {
      return "light";
    }
    const saved = typeof localStorage !== "undefined" ? localStorage.getItem("relaydock-theme") : null;
    return saved === "light" ? "light" : "dark";
  });

  useEffect(() => {
    if (!toolsOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !headerControls.current?.contains(event.target)) setToolsOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [toolsOpen]);

  useEffect(() => {
    if (!quickDetail) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setQuickDetail(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [quickDetail]);

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    if (typeof document !== "undefined") {
      document.documentElement.dataset.theme = next;
      document.documentElement.style.colorScheme = next;
    }
    if (typeof localStorage !== "undefined") {
      localStorage.setItem("relaydock-theme", next);
    }
  };

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.dataset.theme = theme;
      document.documentElement.style.colorScheme = theme;
    }
  }, [theme]);


  const showCPU = isProbeMetricEnabled(probe, "show_cpu", "metric_cpu", false);
  const showMemory = isProbeMetricEnabled(probe, "show_memory", "metric_mem", false);
  const showDisk = isProbeMetricEnabled(probe, "show_disk", "metric_disk", false);
  const showTraffic = isProbeMetricEnabled(probe, "show_traffic", "metric_traffic", true);
  const showSpeed = isProbeMetricEnabled(probe, "show_speed", "metric_speed", true);

  const projectName = branding.name?.trim() || BRAND_NAME;
  const displayTitle = probe.title?.trim() || (projectName === BRAND_NAME ? "ちちゃんの探針" : `${projectName} 探针`);
  const logoUrl = probe.logo?.trim() || brandLogoURL(branding);

  const { onlineCount, totalUpload, totalDownload, totalTraffic } = useMemo(() => {
    const totals = { onlineCount: 0, totalUpload: 0, totalDownload: 0, totalTraffic: 0 };
    if (detailNode) return totals;
    for (const server of servers) {
      if (server.online) {
        totals.onlineCount++;
        totals.totalUpload += Math.max(0, Number(server.upload_speed) || 0);
        totals.totalDownload += Math.max(0, Number(server.download_speed) || 0);
      }
      totals.totalTraffic += Math.max(0, Number(server.traffic_used) || 0);
    }
    return totals;
  }, [detailNode, servers]);

  const hasAnyBilling = useMemo(() => servers.some((s) => hasServerBillingInfo(s)), [servers]);
  const hasAnyStreaming = useMemo(
    () => probe.show_streaming !== false && servers.some((s) => Boolean(s.streaming && s.streaming.length > 0)),
    [probe.show_streaming, servers],
  );
  const billingRates = useProbeExchangeRates(hasAnyBilling);
  const fleetBilling = useMemo(
    () => (hasAnyBilling ? summarizeFleetBilling(servers, billingRates.targetCurrency, billingRates.rateSnapshot.rates) : null),
    [billingRates.rateSnapshot.rates, billingRates.targetCurrency, hasAnyBilling, servers],
  );
  const detailTarget = quickDetail ? servers[quickDetail.index] ?? quickDetail.server : null;
  const detailDisplayName = quickDetail && detailTarget
    ? (probe.show_name && detailTarget.name ? detailTarget.name : `服务器 #${quickDetail.index + 1}`)
    : "";
  const detailCanInspect = Boolean(detailTarget && probe.show_monitoring && detailTarget.monitoring_key);
  const detailBilling = detailTarget ? evaluateServerBilling(detailTarget, billingRates.targetCurrency, billingRates.rateSnapshot.rates) : null;
  const detailExpiryDate = detailTarget ? normalizeDateInput(detailTarget.expired_at) : "";

  const serverPositions = useMemo(() => new Map(servers.map((server, index) => [server, index])), [servers]);
  const regionGroups = useMemo(() => {
    if (detailNode) return [];
    const showName = Boolean(probe.show_name);
    const map = new Map<string, { code: string; label: string; count: number; onlineCount: number }>();
    servers.forEach((s, idx) => {
      const geo = resolveProbeServerGeo(s, idx, showName);
      const rawCode = (geo.countryCode || geo.code || "").trim().toUpperCase();
      const code = rawCode === "UK" ? "GB" : rawCode;
      if (!code) return;
      const cur = map.get(code) ?? {
        code,
        label: resolveProbeRegionLabel(code, geo.city),
        count: 0,
        onlineCount: 0,
      };
      cur.count += 1;
      if (s.online) cur.onlineCount += 1;
      map.set(code, cur);
    });
    return [...map.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "zh-CN"));
  }, [detailNode, servers, probe.show_name]);

  const activeRegionCode = useMemo(() => {
    if (regionFilter) return regionFilter;
    if (globeCityFilter?.countryCode) {
      const raw = globeCityFilter.countryCode.trim().toUpperCase();
      return raw === "UK" ? "GB" : raw;
    }
    return "";
  }, [regionFilter, globeCityFilter]);

  const filteredServers = useMemo(() => {
    if (detailNode) return [];
    let list = servers;
    if (globeCityFilter) {
      const showName = Boolean(probe.show_name);
      list = list.filter((s) => {
        const idx = serverPositions.get(s) ?? 0;
        return resolveProbeServerGeo(s, idx, showName).key === globeCityFilter.key;
      });
    } else if (regionFilter) {
      const showName = Boolean(probe.show_name);
      list = list.filter((s) => {
        const idx = serverPositions.get(s) ?? 0;
        const raw = (resolveProbeServerGeo(s, idx, showName).countryCode || "").trim().toUpperCase();
        return (raw === "UK" ? "GB" : raw) === regionFilter;
      });
    }
    if (filterStatus === "online") {
      list = list.filter((s) => s.online);
    } else if (filterStatus === "offline") {
      list = list.filter((s) => !s.online);
    }
    const q = query.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (s) =>
          (s.name && s.name.toLowerCase().includes(q)) ||
          (s.country_code && s.country_code.toLowerCase().includes(q))
      );
    }
    if (sortBy === "speed") {
      list = [...list].sort((a, b) => {
        const speedA = (Number(a.download_speed) || 0) + (Number(a.upload_speed) || 0);
        const speedB = (Number(b.download_speed) || 0) + (Number(b.upload_speed) || 0);
        return speedB - speedA;
      });
    } else if (sortBy === "traffic") {
      list = [...list].sort((a, b) => (Number(b.traffic_used) || 0) - (Number(a.traffic_used) || 0));
    } else if (sortBy === "cpu") {
      list = [...list].sort((a, b) => (Number(b.cpu_pct) || 0) - (Number(a.cpu_pct) || 0));
    }
    return [...list.filter((server) => server.online), ...list.filter((server) => !server.online)];
  }, [detailNode, servers, serverPositions, globeCityFilter, regionFilter, probe.show_name, query, filterStatus, sortBy]);

  return (
    <main className="public-probe">
      {background ? (
        isVideoBackground ? (
          <video
            key={background}
            className="public-probe-bg"
            src={background}
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            onError={onBackgroundError}
            aria-hidden="true"
          />
        ) : (
          <img
            key={background}
            className="public-probe-bg"
            src={background}
            alt=""
            referrerPolicy="no-referrer"
            onError={onBackgroundError}
            aria-hidden="true"
          />
        )
      ) : null}
      <div className="public-probe-bg-overlay" aria-hidden="true" />
      <header className="public-probe-header">
        <div className="public-probe-header-inner">
          <a href="/" className="public-probe-brand" title={displayTitle}>
            <img
              src={logoUrl}
              alt="logo"
              className="public-probe-brand-logo"
              referrerPolicy="no-referrer"
            />
            <h1 className="public-probe-brand-label">{displayTitle}</h1>
          </a>

          <div className="public-probe-controls" ref={headerControls} role="group" aria-label="快捷工具栏"
            onKeyDown={(event) => {
              if (event.key !== "Escape" || !toolsOpen) return;
              setToolsOpen(false);
              menuButton.current?.focus();
            }}>
            {!detailNode ? <>
              <button
                type="button"
                className="public-probe-icon-btn"
                aria-label="快速搜索"
                title="快速搜索"
                onClick={() => {
                  setToolsOpen(false);
                  searchInput.current?.focus({ preventScroll: true });
                  searchInput.current?.scrollIntoView?.({ block: "center" });
                }}
              >
                <Search size={18} />
              </button>
              <button
                type="button"
                className={`public-probe-icon-btn ${globeVisible ? "is-active" : ""}`}
                aria-label="全球地球"
                title={globeVisible ? "关闭全球节点地球" : "开启全球节点地球"}
                aria-pressed={globeVisible}
                onClick={() => {
                  setToolsOpen(false);
                  setGlobeVisible((v) => {
                    if (v) setGlobeCityFilter(null);
                    return !v;
                  });
                }}
              >
                <Globe size={18} />
              </button>
            </> : null}
            <button type="button" ref={menuButton} className="public-probe-icon-btn public-probe-menu-toggle"
              aria-label="探针菜单" aria-expanded={toolsOpen} aria-controls="public-probe-tools" onClick={() => setToolsOpen((open) => !open)}>
              <Menu size={18} />
            </button>
            <div className="public-probe-tool-actions" id="public-probe-tools" data-open={toolsOpen}
              onClick={(event) => {
                if (!toolsOpen || !(event.target instanceof Element) || !event.target.closest("button")) return;
                setToolsOpen(false);
                menuButton.current?.focus();
              }}>
              {!detailNode ? <><button
                type="button"
                className={`public-probe-icon-btn ${layout === "grid" ? "is-active" : ""}`}
                aria-label="网格视图"
                title="网格视图"
                aria-pressed={layout === "grid"}
                onClick={() => setLayout("grid")}
              >
                <Grid3X3 size={18} />
                <span>网格视图</span>
              </button>
              <button
                type="button"
                className={`public-probe-icon-btn ${layout === "list" ? "is-active" : ""}`}
                aria-label="列表视图"
                title="列表视图"
                aria-pressed={layout === "list"}
                onClick={() => setLayout("list")}
              >
                <List size={18} />
                <span>列表视图</span>
              </button>
              {hasAnyStreaming ? (
                <button
                  type="button"
                  className={`public-probe-icon-btn${streamingOpen ? " is-active" : ""}`}
                  aria-label="流媒体解锁"
                  aria-expanded={streamingOpen}
                  title="流媒体解锁矩阵"
                  onClick={() => {
                    setFinanceOpen(false);
                    setStreamingOpen((open) => !open);
                  }}
                >
                  <Clapperboard size={18} />
                  <span>流媒体解锁</span>
                </button>
              ) : null}
              {hasAnyBilling ? (
                <button
                  type="button"
                  data-finance-trigger="true"
                  className={`public-probe-icon-btn${financeOpen ? " is-active" : ""}`}
                  aria-label="资产统计"
                  aria-expanded={financeOpen}
                  title="资产统计（统一货币剩余价值）"
                  onClick={() => {
                    setStreamingOpen(false);
                    setFinanceOpen((open) => !open);
                  }}
                >
                  <CircleDollarSign size={18} />
                  <span>资产统计</span>
                </button>
              ) : null}
              </> : null}
              <button
                type="button"
                className="public-probe-icon-btn"
                aria-label="切换色彩外观"
                title={theme === "dark" ? "切换为亮色模式" : "切换为暗色模式"}
                onClick={toggleTheme}
              >
                {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
                <span>切换色彩外观</span>
              </button>
              {canRefresh ? <button
                type="button"
                className="public-probe-icon-btn"
                aria-label="随机换壁纸"
                title="随机换壁纸"
                onClick={refresh}
              >
                <Sparkles size={18} />
                <span>随机换壁纸</span>
              </button> : null}
              {!probe.block_login ? (
                <button
                  type="button"
                  className="public-probe-icon-btn"
                  aria-label={loginLabel}
                  title={loginLabel}
                  onClick={onLogin}
                >
                  <CircleUserIcon size={18} />
                  <span>{loginLabel}</span>
                </button>
              ) : null}
            </div>
            {financeOpen ? (
              <ProbeBillingModal
                servers={servers}
                showName={Boolean(probe.show_name)}
                targetCurrency={billingRates.targetCurrency}
                onCurrencyChange={billingRates.setTargetCurrency}
                rateSnapshot={billingRates.rateSnapshot}
                refreshing={billingRates.refreshing}
                rateError={billingRates.rateError}
                onRefreshRates={() => billingRates.loadRates(true)}
                onClose={() => setFinanceOpen(false)}
              />
            ) : null}
          </div>
        </div>
      </header>
      <section className="public-probe-content">
        {detailNode ? <Suspense fallback={<MonitoringChartLoading />}>
          <MonitoringDetailPage
            key={detailNode}
            nodeKey={detailNode}
            backHref={buildProbeURL("")}
            onBack={() => navigateDetail("")}
            initialNode={detailServer}
            streaming={detailServer?.streaming}
            streamingStackMode={probe.streaming_stack_mode}
            isPublic
            theme={theme}
          />
        </Suspense> : <>
        <div className={`public-probe-summary${hasAnyBilling && fleetBilling ? " has-billing" : ""}`} aria-label="服务器总览">
          <div className="public-probe-summary-cell public-probe-summary-card">
            <div className="public-probe-summary-icon is-online">
              <Activity size={18} />
            </div>
            <div className="public-probe-summary-body">
              <small>在线节点</small>
              <strong>{onlineCount} <em>/ {servers.length}</em></strong>
              <span className="public-probe-summary-chip is-online">
                <i className="public-probe-pulse-dot" />
                {servers.length ? Math.round((onlineCount / servers.length) * 100) : 100}% 在线率
              </span>
            </div>
          </div>
          {showSpeed ? (
            <div className="public-probe-summary-cell public-probe-summary-card">
              <div className="public-probe-summary-icon is-download">
                <ArrowDown size={18} />
              </div>
              <div className="public-probe-summary-body">
                <small>实时下行带宽</small>
                <strong>{formatBytes(totalDownload, true)}</strong>
                <span className="public-probe-summary-chip is-download">聚合下行速率</span>
              </div>
            </div>
          ) : null}
          {showSpeed ? (
            <div className="public-probe-summary-cell public-probe-summary-card">
              <div className="public-probe-summary-icon is-upload">
                <ArrowUp size={18} />
              </div>
              <div className="public-probe-summary-body">
                <small>实时上行带宽</small>
                <strong>{formatBytes(totalUpload, true)}</strong>
                <span className="public-probe-summary-chip is-upload">聚合上行速率</span>
              </div>
            </div>
          ) : null}
          {showTraffic ? (
            <div className="public-probe-summary-cell public-probe-summary-card">
              <div className="public-probe-summary-icon is-traffic">
                <Gauge size={18} />
              </div>
              <div className="public-probe-summary-body">
                <small>累计传输流量</small>
                <strong>{formatBytes(totalTraffic)}</strong>
                <span className="public-probe-summary-chip is-traffic">全网历史流量</span>
              </div>
            </div>
          ) : null}
          {hasAnyBilling && fleetBilling ? (
            <button
              type="button"
              data-finance-trigger="true"
              className="public-probe-summary-cell public-probe-summary-card is-interactive"
              onClick={() => setFinanceOpen((open) => !open)}
              title="点击查看资产统计明细"
            >
              <div className="public-probe-summary-icon is-asset">
                <CircleDollarSign size={18} />
              </div>
              <div className="public-probe-summary-body">
                <small className="public-probe-summary-label-help">
                  资产价值
                  <HelpCircle size={12} aria-hidden="true" />
                </small>
                <div className="public-probe-asset-lines">
                  <span>
                    <em>总</em>
                    <strong>{formatCurrencyAmount(fleetBilling.totalValue, billingRates.targetCurrency, true)}</strong>
                  </span>
                  <span className="is-remaining">
                    <em>剩</em>
                    <strong>{formatCurrencyAmount(fleetBilling.totalRemainingValue, billingRates.targetCurrency, true)}</strong>
                  </span>
                </div>
              </div>
            </button>
          ) : null}
          {hasAnyBilling && fleetBilling ? (
            <button
              type="button"
              data-finance-trigger="true"
              className="public-probe-summary-cell public-probe-summary-card is-interactive"
              onClick={() => setFinanceOpen((open) => !open)}
              title="点击查看月均支出与资产统计明细"
            >
              <div className="public-probe-summary-icon is-expense">
                <TrendingUp size={18} />
              </div>
              <div className="public-probe-summary-body">
                <small className="public-probe-summary-label-help">
                  月均支出
                  <HelpCircle size={12} aria-hidden="true" />
                </small>
                <strong>{formatCurrencyAmount(fleetBilling.monthlyExpense, billingRates.targetCurrency, true)}</strong>
                <span className="public-probe-summary-chip is-expense">
                  年均约 {formatCurrencyAmount(fleetBilling.yearlyExpense, billingRates.targetCurrency, true)}
                </span>
              </div>
            </button>
          ) : null}
        </div>

        {globeVisible && servers.length > 0 ? (
          <Suspense fallback={null}>
            <ProbeGlobeShowcase
              servers={servers}
              showName={Boolean(probe.show_name)}
              autoRotate={globeAutoRotate}
              selectedCityKey={globeCityFilter?.key ?? ""}
              onSelectCity={(city) => {
                setRegionFilter("");
                setGlobeCityFilter(city);
              }}
              onAutoRotateChange={setGlobeAutoRotate}
              onSelectServer={(server, index) => {
                if (probe.show_monitoring && server.monitoring_key) {
                  navigateDetail(server.monitoring_key);
                } else {
                  setQuickDetail({ server, index });
                }
              }}
            />
          </Suspense>
        ) : null}

        <div className="public-probe-fleet-bar">
          <div className="public-probe-fleet-left">
            <h2>运行节点</h2>
            <span className="public-probe-badge-count">{filteredServers.length} / {servers.length} NODES</span>
            {globeVisible && servers.length > 0 ? (
              <button
                type="button"
                className={`public-probe-chip-btn pg-rotate-chip ${globeAutoRotate ? "is-active" : ""}`}
                aria-pressed={globeAutoRotate}
                title={globeAutoRotate ? "暂停地球自转" : "开启地球自转"}
                onClick={() => setGlobeAutoRotate((v) => !v)}
              >
                <RotateCw size={13} />
                <span>自转</span>
              </button>
            ) : null}
            {globeCityFilter && regionGroups.length <= 1 ? (
              <button
                type="button"
                className="public-probe-chip-btn pg-region-filter-chip is-active"
                title={`正在筛选 ${globeCityFilter.city}，点击取消`}
                onClick={() => setGlobeCityFilter(null)}
              >
                <CountryFlag countryCode={globeCityFilter.countryCode} className="pg-filter-flag" />
                <span>{globeCityFilter.city}</span>
                <X size={12} />
              </button>
            ) : null}
          </div>
          {regionGroups.length > 1 ? (
            <ProbeRegionStrip
              groups={regionGroups}
              activeCode={activeRegionCode}
              onToggle={(code) => {
                setGlobeCityFilter(null);
                setRegionFilter((cur) => (cur === code && !globeCityFilter ? "" : code));
              }}
            />
          ) : null}
          <div className="public-probe-fleet-right">
            <div className="public-probe-filter-chips">
              <button
                type="button"
                className={`public-probe-chip-btn ${filterStatus === "all" ? "is-active" : ""}`}
                onClick={() => setFilterStatus("all")}
              >
                全部 ({servers.length})
              </button>
              <button
                type="button"
                className={`public-probe-chip-btn is-online ${filterStatus === "online" ? "is-active" : ""}`}
                onClick={() => setFilterStatus("online")}
              >
                在线 ({onlineCount})
              </button>
              {servers.length - onlineCount > 0 ? (
                <button
                  type="button"
                  className={`public-probe-chip-btn is-offline ${filterStatus === "offline" ? "is-active" : ""}`}
                  onClick={() => setFilterStatus("offline")}
                >
                  离线 ({servers.length - onlineCount})
                </button>
              ) : null}
            </div>
            <div className="public-probe-search-wrap">
              <Search size={14} className="public-probe-search-icon" />
              <input
                ref={searchInput}
                type="text"
                placeholder="搜索节点..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="public-probe-search-input"
              />
              {query ? (
                <button type="button" className="public-probe-search-clear" onClick={() => setQuery("")}>
                  <X size={12} />
                </button>
              ) : null}
            </div>
            <div className="public-probe-sort-wrap">
              <ArrowDownUp className="public-probe-sort-icon" size={17} aria-hidden="true" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as "default" | "speed" | "traffic" | "cpu")}
                className="public-probe-sort-select"
                aria-label="节点排序"
              >
                <option value="default">默认排序</option>
                {showSpeed ? <option value="speed">按实时网速</option> : null}
                {showTraffic ? <option value="traffic">按消耗流量</option> : null}
                {showCPU ? <option value="cpu">按 CPU 负载</option> : null}
              </select>
            </div>
          </div>
        </div>

        {filteredServers.length ? (
          <div className={`public-probe-grid ${layout === "list" ? "is-list" : ""}${hasAnyBilling ? " has-billing" : ""}`}>
            {filteredServers.map((server, index) => {
              const used = Number.isFinite(server.traffic_used) ? Math.max(0, server.traffic_used!) : 0;
              const limit = Number.isFinite(server.traffic_limit) ? Math.max(0, server.traffic_limit!) : 0;
              const trafficPercent = limit > 0 ? Math.min(100, used / limit * 100) : undefined;
              const cpuPercent = percent(server.cpu_pct);
              const memoryPercent = percent(server.mem_used, server.mem_total) ?? percent(server.mem_pct);
              const diskPercent = percent(server.disk_used, server.disk_total) ?? percent(server.disk_pct);
              const visibleMetrics = [
                showCPU && cpuPercent !== undefined,
                showMemory && memoryPercent !== undefined,
                showDisk && diskPercent !== undefined,
                showTraffic,
              ].filter(Boolean).length;
              const hasPreviousSample = (showCPU && cpuPercent !== undefined) ||
                (showMemory && memoryPercent !== undefined) || (showDisk && diskPercent !== undefined);
              const sourceIndex = serverPositions.get(server) ?? index;
              const displayName = probe.show_name && server.name ? server.name : `服务器 #${sourceIndex + 1}`;
              const cpuCoresLabel = server.cpu_cores && server.cpu_cores > 0 ? `${Math.round(server.cpu_cores)} 核` : undefined;
              const billingCalc = evaluateServerBilling(server);

              const canInspect = Boolean(probe.show_monitoring && server.monitoring_key);
              const detailHref = canInspect ? buildProbeURL(server.monitoring_key!) : "";

              return (
                <article
                  className={`public-probe-item ${server.online ? "is-online" : "is-offline"}${canInspect ? " is-clickable" : ""}`}
                  key={server.monitoring_key ?? `${server.name || "service"}-${sourceIndex}`}
                  style={{ "--public-probe-order": index } as CSSProperties}
                >
                  {canInspect ? (
                    <a
                      className="public-probe-card-link"
                      href={detailHref}
                      aria-label={`查看 ${displayName} 的监控详情`}
                      onPointerEnter={preloadMonitoringDetail}
                      onFocus={preloadMonitoringDetail}
                      onClick={(event) => {
                        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                        event.preventDefault();
                        navigateDetail(server.monitoring_key!);
                      }}
                    />
                  ) : null}
                  <header className="public-probe-item-heading">
                    <div className="public-probe-header-main">
                      <div className="public-probe-header-top">
                        <div className="public-probe-header-left">
                          <span className="public-probe-country" title={server.country_code ? server.country_code.toUpperCase() : "地区未知"}>
                            <CountryFlag countryCode={server.country_code} fallbackSize={20} />
                          </span>
                          <OSIcon osName={server.os_name} osVersion={server.os_version} size={20} className="public-probe-os-icon" />
                          <div className="public-probe-title-group">
                            <strong className="public-probe-node-name" title={displayName}>{displayName}</strong>
                            {!server.online && hasPreviousSample ? <span className="public-probe-last-sample">最后一次采样</span> : null}
                          </div>
                        </div>
                        <div className="public-probe-header-right">
                          <span className={`public-probe-status-pill ${server.online ? "is-online" : "is-offline"}`}>
                            <i className="public-probe-pulse-dot" />
                            <span>{server.online ? "在线" : "离线"}</span>
                          </span>
                          <button
                            type="button"
                            className="public-probe-info-btn"
                            aria-label={`查看 ${displayName} 详情`}
                            title="查看节点详情与延迟图表"
                            onPointerEnter={canInspect ? preloadMonitoringDetail : undefined}
                            onFocus={canInspect ? preloadMonitoringDetail : undefined}
                            onClick={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              setQuickDetail({ server, index: sourceIndex });
                            }}
                          >
                            <Info size={16} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      {billingCalc.isVisible ? (
                        <button
                          type="button"
                          data-finance-trigger="true"
                          className="public-probe-billing-tags"
                          aria-label={`查看 ${displayName} 资产统计`}
                          title="点击查看资产统计与剩余价值"
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            setFinanceOpen(true);
                          }}
                        >
                          {billingCalc.priceTag ? (
                            <span className={`public-probe-billing-pill ${billingCalc.isFree ? "is-free" : "is-price"}`}>
                              {billingCalc.priceTag}
                            </span>
                          ) : null}
                          {billingCalc.expiryLabel ? (
                            <span className={`public-probe-billing-pill is-tone-${billingCalc.expiryTone}`}>
                              {billingCalc.expiryLabel}
                            </span>
                          ) : null}
                        </button>
                      ) : null}
                    </div>
                  </header>

                  <div className={`public-probe-metrics public-probe-metrics-${Math.min(4, Math.max(1, visibleMetrics))}`}>
                    {showCPU && cpuPercent !== undefined ? (
                      <ProbeMetric
                        icon={<Cpu size={14} />}
                        label="CPU"
                        labelMeta={cpuCoresLabel}
                        value={formatPercent(cpuPercent)}
                        progress={cpuPercent}
                        detail={loadAverageDetail(server.loadavg)}
                        tone="cpu"
                      />
                    ) : null}
                    {showMemory && memoryPercent !== undefined ? (
                      <ProbeMetric
                        icon={<MemoryStick size={14} />}
                        label="内存"
                        value={formatPercent(memoryPercent)}
                        progress={memoryPercent}
                        detail={server.mem_used !== undefined && server.mem_total !== undefined ? `${formatBytes(server.mem_used)} / ${formatBytes(server.mem_total)}` : undefined}
                        tone="mem"
                      />
                    ) : null}
                    {showDisk && diskPercent !== undefined ? (
                      <ProbeMetric
                        icon={<HardDrive size={14} />}
                        label="磁盘"
                        value={formatPercent(diskPercent)}
                        progress={diskPercent}
                        detail={server.disk_used !== undefined && server.disk_total !== undefined ? `${formatBytes(server.disk_used)} / ${formatBytes(server.disk_total)}` : undefined}
                        tone="disk"
                      />
                    ) : null}
                    {showTraffic ? (
                      <ProbeMetric
                        icon={<Gauge size={14} />}
                        label="流量"
                        value={formatBytes(used)}
                        progress={trafficPercent}
                        unlimited={limit === 0}
                        detail={limit > 0 ? `配额 ${formatBytes(limit)}` : "不限额"}
                        tone="traffic"
                      />
                    ) : null}
                  </div>

                  {showSpeed ? (
                    <footer className="public-probe-item-footer">
                      <div className="public-probe-speeds">
                        <span className="is-download" title={server.online ? "实时下行速率" : "最后一次下行速率"}>
                          <ArrowDown size={14} />
                          <strong>{formatBytes(server.download_speed, true)}</strong>
                        </span>
                        <span className="is-upload" title={server.online ? "实时上行速率" : "最后一次上行速率"}>
                          <ArrowUp size={14} />
                          <strong>{formatBytes(server.upload_speed, true)}</strong>
                        </span>
                      </div>
                    </footer>
                  ) : null}
                </article>
              );
            })}
          </div>
        ) : !query && filterStatus === "all" ? (
          <div className={`public-probe-grid ${layout === "list" ? "is-list" : ""}`} aria-label="加载中">
            {[1, 2, 3, 4].map((i) => (
              <article key={i} className="public-probe-card is-skeleton" aria-hidden="true">
                <header className="public-probe-item-header">
                  <div className="public-probe-identity">
                    <span className="public-probe-skeleton-dot" />
                    <span className="public-probe-skeleton-line short" />
                  </div>
                  <span className="public-probe-skeleton-pill" />
                </header>
                <div className="public-probe-metrics">
                  <span className="public-probe-skeleton-metric" />
                  <span className="public-probe-skeleton-metric" />
                  <span className="public-probe-skeleton-metric" />
                  <span className="public-probe-skeleton-metric" />
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="public-probe-empty">
            <Server size={32} />
            <strong>暂无符合条件的服务器节点</strong>
            {query || filterStatus !== "all" ? (
              <button
                type="button"
                className="public-probe-reset-btn"
                onClick={() => { setQuery(""); setFilterStatus("all"); }}
              >
                重置筛选条件
              </button>
            ) : null}
          </div>
        )}
        </>}
      </section>
      {quickDetail && detailTarget ? (
        <div
          className="probe-quick-detail-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) setQuickDetail(null);
          }}
        >
          <div
            className="probe-quick-detail-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`${detailDisplayName} 详情`}
          >
            <header className="probe-quick-detail-header">
              <div className="probe-quick-detail-title">
                <CountryFlag countryCode={detailTarget.country_code} fallbackSize={20} />
                <h2>{detailDisplayName} 详情</h2>
                <span className={`public-probe-status-pill ${detailTarget.online ? "is-online" : "is-offline"}`}>
                  <i className="public-probe-pulse-dot" />
                  <span>{detailTarget.online ? "在线" : "离线"}</span>
                </span>
              </div>
              <div className="probe-quick-detail-actions">
                {detailCanInspect && detailTarget.monitoring_key ? (
                  <a
                    className="probe-quick-detail-link"
                    href={buildProbeURL(detailTarget.monitoring_key)}
                    title="打开独立监控页面"
                    onClick={(event) => {
                      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                      event.preventDefault();
                      const key = detailTarget.monitoring_key!;
                      setQuickDetail(null);
                      navigateDetail(key);
                    }}
                  >
                    <ExternalLink size={14} />
                    <span>独立页</span>
                  </a>
                ) : null}
                <button
                  type="button"
                  className="probe-quick-detail-close"
                  aria-label="关闭节点详情"
                  title="关闭"
                  onClick={() => setQuickDetail(null)}
                >
                  <X size={18} />
                </button>
              </div>
            </header>

            {detailBilling?.isVisible ? (
              <div className="probe-quick-detail-billing">
                {detailBilling.priceTag ? (
                  <span className={`public-probe-billing-pill ${detailBilling.isFree ? "is-free" : "is-price"}`}>
                    {detailBilling.priceTag}
                  </span>
                ) : null}
                {detailBilling.expiryLabel ? (
                  <span className={`public-probe-billing-pill is-tone-${detailBilling.expiryTone}`}>
                    {detailBilling.expiryLabel}
                  </span>
                ) : null}
                {detailExpiryDate && !detailBilling.isLongTerm ? (
                  <span className="probe-quick-detail-billing-meta">到期 {detailExpiryDate}</span>
                ) : null}
                {detailTarget.auto_renewal ? (
                  <span className="probe-quick-detail-billing-meta">自动续费</span>
                ) : null}
                {detailBilling.isPaid && detailBilling.displayValue > 0 ? (
                  <span className="probe-quick-detail-billing-meta is-val">
                    剩余约 {formatCurrencyAmount(detailBilling.displayValue, billingRates.targetCurrency, true)}
                  </span>
                ) : null}
              </div>
            ) : null}

            <div className="probe-quick-detail-body">
              {detailCanInspect && detailTarget.monitoring_key ? (
                <Suspense fallback={<MonitoringChartLoading latency />}>
                  <MonitoringDetailPage
                    key={`modal-${detailTarget.monitoring_key}`}
                    nodeKey={detailTarget.monitoring_key}
                    backHref={buildProbeURL("")}
                    initialNode={{
                      name: detailDisplayName,
                      online: Boolean(detailTarget.online),
                      country_code: detailTarget.country_code,
                      cpu_pct: detailTarget.cpu_pct,
                      loadavg: detailTarget.loadavg,
                      mem_used: detailTarget.mem_used,
                      mem_total: detailTarget.mem_total,
                      mem_pct: detailTarget.mem_pct,
                      disk_used: detailTarget.disk_used,
                      disk_total: detailTarget.disk_total,
                      disk_pct: detailTarget.disk_pct,
                      upload_speed: detailTarget.upload_speed,
                      download_speed: detailTarget.download_speed,
                      traffic_used: detailTarget.traffic_used,
                      traffic_limit: detailTarget.traffic_limit,
                      os_name: detailTarget.os_name,
                      os_version: detailTarget.os_version,
                      host_arch: detailTarget.host_arch,
                      cpu_model: detailTarget.cpu_model,
                      cpu_cores: detailTarget.cpu_cores,
                      uptime_sec: detailTarget.uptime_sec,
                      streaming: detailTarget.streaming,
                    }}
                    streaming={detailTarget.streaming}
                    streamingStackMode={probe.streaming_stack_mode}
                    isPublic
                    theme={theme}
                    embedded
                    initialMode="latency"
                  />
                </Suspense>
              ) : (
                <>
                  <section className="monitoring-surface monitoring-overview" aria-label="详细信息">
                    <h2>详细信息</h2>
                    <dl>
                      {detailTarget.cpu_model || detailTarget.cpu_cores ? (
                        <div>
                          <dt>CPU</dt>
                          <dd>{detailTarget.cpu_model ? `${detailTarget.cpu_model}${detailTarget.cpu_cores ? ` (x${Math.round(detailTarget.cpu_cores)})` : ""}` : `${Math.round(detailTarget.cpu_cores || 0)} Cores`}</dd>
                        </div>
                      ) : null}
                      {detailTarget.host_arch ? <div><dt>架构</dt><dd>{detailTarget.host_arch}</dd></div> : null}
                      {detailTarget.os_version || detailTarget.os_name ? <div><dt>操作系统</dt><dd>{detailTarget.os_version || detailTarget.os_name}</dd></div> : null}
                      {detailTarget.mem_total ? <div><dt>内存</dt><dd>{formatBytes(detailTarget.mem_used)} / {formatBytes(detailTarget.mem_total)}</dd></div> : null}
                      {detailTarget.disk_total ? <div><dt>磁盘</dt><dd>{formatBytes(detailTarget.disk_used)} / {formatBytes(detailTarget.disk_total)}</dd></div> : null}
                      {detailTarget.upload_speed !== undefined || detailTarget.download_speed !== undefined ? (
                        <div><dt>实时网络</dt><dd>↑ {formatBytes(detailTarget.upload_speed, true)} | ↓ {formatBytes(detailTarget.download_speed, true)}</dd></div>
                      ) : null}
                      {detailTarget.traffic_used !== undefined ? (
                        <div><dt>总流量</dt><dd>{formatBytes(detailTarget.traffic_used)}{detailTarget.traffic_limit ? ` / ${formatBytes(detailTarget.traffic_limit)}` : " (不限额)"}</dd></div>
                      ) : null}
                      {detailTarget.loadavg ? <div><dt>负载</dt><dd>{detailTarget.loadavg.split(/\s+/).slice(0, 3).join(" | ")}</dd></div> : null}
                      {detailTarget.uptime_sec && detailTarget.uptime_sec > 0 ? (
                        <div><dt>运行时间</dt><dd>{Math.floor(detailTarget.uptime_sec / 86400)} 天 {Math.floor((detailTarget.uptime_sec % 86400) / 3600)} 小时</dd></div>
                      ) : null}
                    </dl>
                  </section>
                  {detailTarget.streaming && detailTarget.streaming.length > 0 ? (
                    <ProbeStreamingGrid
                      streaming={detailTarget.streaming}
                      variant="panel"
                      stackMode={probe.streaming_stack_mode}
                    />
                  ) : null}
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}
      {streamingOpen && hasAnyStreaming ? (
        <ProbeStreamingModal
          servers={servers}
          showName={Boolean(probe.show_name)}
          stackMode={probe.streaming_stack_mode}
          onClose={() => setStreamingOpen(false)}
        />
      ) : null}
      {probe.show_welcome !== false ? <ProbeWelcomeCard title={displayTitle} logoUrl={logoUrl} /> : null}
      {probe.hitokoto_enabled !== false ? <ProbeHitokotoBar apiUrl={probe.hitokoto_api || "https://v1.hitokoto.cn/?c=a"} /> : null}
    </main>
  );
}

function Turnstile({ siteKey, onToken }: { siteKey: string; onToken: (token: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState("");
  useEffect(() => {
    let widget = "";
    let cancelled = false;
    let poll = 0;
    let timeout = 0;
    let script: HTMLScriptElement | null = null;
    const fail = (message: string) => {
      if (cancelled) return;
      window.clearInterval(poll);
      window.clearTimeout(timeout);
      onToken("");
      setLoadError(message);
    };
    const render = () => {
      if (cancelled || !ref.current || !window.turnstile) return;
      window.clearInterval(poll);
      window.clearTimeout(timeout);
      try {
        widget = window.turnstile.render(ref.current, {
          sitekey: siteKey,
          callback: (token) => { setLoadError(""); onToken(token); },
          "expired-callback": () => onToken(""),
          "error-callback": () => fail("人机验证加载失败，请重试"),
          "timeout-callback": () => fail("人机验证已超时，请重试"),
          theme: document.documentElement.dataset.theme === "dark" ? "dark" : "light",
        });
      } catch {
        fail("人机验证初始化失败，请重试");
      }
    };
    setLoadError("");
    onToken("");
    if (window.turnstile) {
      render();
    } else {
      const existing = document.querySelector<HTMLScriptElement>("script[data-relaydock-turnstile]");
      script = existing ?? document.createElement("script");
      if (!existing) {
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.async = true;
        script.defer = true;
        script.dataset.relaydockTurnstile = "true";
        document.head.appendChild(script);
      }
      script.addEventListener("load", render, { once: true });
      script.addEventListener("error", () => fail("人机验证脚本加载失败，请检查网络后重试"), { once: true });
      poll = window.setInterval(render, 100);
      timeout = window.setTimeout(() => fail("人机验证加载超时，请重试"), 10_000);
    }
    return () => {
      cancelled = true;
      window.clearInterval(poll);
      window.clearTimeout(timeout);
      if (widget) window.turnstile?.remove(widget);
    };
  }, [attempt, siteKey, onToken]);
  const retry = () => {
    if (!window.turnstile) document.querySelector<HTMLScriptElement>("script[data-relaydock-turnstile]")?.remove();
    setAttempt((value) => value + 1);
  };
  return <div className="turnstile-field"><div className="turnstile-slot" ref={ref} />{loadError ? <ErrorState message={loadError} onRetry={retry} /> : null}</div>;
}

export function LoginPendingScreen() {
  return <main className="login-pending-screen"><div className="login-pending-content" role="status">
    <svg className="login-pending-arc" viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
    <span>正在连接控制端</span>
  </div></main>;
}

export function LoginScreen({ onLogin, wallpaper = "", notice = "" }: { onLogin: (session: Session) => void; wallpaper?: string; notice?: string }) {
  const branding = useBranding();
  const projectName = branding.name?.trim() || BRAND_NAME;
  const { background, isVideo: isVideoBackground, onError: onBackgroundError } = useAppearanceBackground(wallpaper);
  const [form, setForm] = useState({ username: "", password: "", remember_me: true });
  const [pending2FA, setPending2FA] = useState("");
  const [code, setCode] = useState("");
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [captcha, setCaptcha] = useState<{ enabled: boolean; site_key: string }>({ enabled: false, site_key: "" });
  const [captchaToken, setCaptchaToken] = useState("");
  const [captchaAttempt, setCaptchaAttempt] = useState(0);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [oauthProviders, setOAuthProviders] = useState<{ id: string; name: string }[]>([]);
  const [providersReady, setProvidersReady] = useState(false);
  const [captchaReady, setCaptchaReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setProvidersReady(false);
    api.get<{ providers: { id: string; name: string }[] }>("/api/public/oauth/providers")
      .then((res) => {
        if (cancelled) return;
        const providers = Array.isArray(res?.providers) ? res.providers : [];
        setOAuthProviders(providers);
        if (branding.auto_sso && providers.some(p => p.id === "oidc") && !notice) {
          try {
            if (Date.now() - Number(sessionStorage.getItem("oidc-silent-checked") || 0) > 15000) {
              sessionStorage.setItem("oidc-silent-checked", String(Date.now()));
              window.location.replace("/api/oauth/oidc/login?silent=true");
              return; // Keep the waiting surface until the silent callback.
            }
          } catch { /* Storage unavailable: offer explicit login instead. */ }
        }
        setProvidersReady(true);
      })
      .catch(() => { if (!cancelled) setProvidersReady(true); });
    return () => { cancelled = true; };
  }, [branding.auto_sso,notice]);

  useEffect(() => {
    let cancelled = false;
    api.get<{ enabled: boolean; site_key: string }>("/api/captcha/config")
      .then(value => { if (!cancelled) setCaptcha(value); })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setCaptchaReady(true); });
    return () => { cancelled = true; };
  }, []);

  const finish = (session: Session) => {
    setToken(session.token, form.remember_me);
    onLogin(session);
  };

  const login = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (captcha.enabled && !captchaToken) {
      setError("请完成人机验证");
      return;
    }
    setSubmitting(true);
    try {
      const response = await api.post<Session & { requires_2fa?: boolean; two_factor_token?: string }>("/api/login", {
        ...form,
        turnstile_token: captchaToken,
      });
      if (response.requires_2fa && response.two_factor_token) {
        if (captcha.enabled) {
          setCaptchaToken("");
          setCaptchaAttempt((value) => value + 1);
        }
        setPending2FA(response.two_factor_token);
      } else {
        finish(response);
      }
    } catch (reason) {
      if (captcha.enabled) {
        setCaptchaToken("");
        setCaptchaAttempt((value) => value + 1);
      }
      if (reason instanceof ApiError) {
        if (reason.message === "account is disabled" || reason.message === "user is disabled") {
          setError("账号已停用，请联系管理员");
          return;
        }
        if (reason.status === 401) {
          setError("账号或密码错误");
          return;
        }
      }
      setError(reason instanceof Error ? reason.message : "登录失败");
    } finally {
      setSubmitting(false);
    }
  };

  const verify2FA = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (!recoveryMode && !/^\d{6}$/.test(code)) {
      setError("动态验证码必须是 6 位数字");
      return;
    }
    if (recoveryMode && !code.trim()) {
      setError("请输入恢复码");
      return;
    }
    setSubmitting(true);
    try {
      const path = recoveryMode ? "/api/login/recovery" : "/api/login/2fa";
      const body = recoveryMode
        ? { two_factor_token: pending2FA, recovery_code: code }
        : { two_factor_token: pending2FA, code };
      finish(await api.post<Session>(path, body));
    } catch (reason) {
      if (reason instanceof ApiError && (reason.message === "account is disabled" || reason.message === "user is disabled")) {
        setError("账号已停用，请联系管理员");
      } else {
        setError(reason instanceof Error ? reason.message : "验证失败");
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (!providersReady || !captchaReady) return <LoginPendingScreen />;

  return (
    <main className={`auth-layout ${branding.login_theme === "default" ? "" : "glass-login"} ${background ? "has-login-background" : ""}`}>
      {background ? (
        <>
          {isVideoBackground ? (
            <video
              key={background}
              className="login-background-image"
              src={background}
              autoPlay
              loop
              muted
              playsInline
              preload="auto"
              onError={onBackgroundError}
              aria-hidden="true"
            />
          ) : (
            <img
              key={background}
              className="login-background-image"
              src={background}
              alt=""
              referrerPolicy="no-referrer"
              onError={onBackgroundError}
              aria-hidden="true"
            />
          )}
          <div className="login-background-shade" />
        </>
      ) : null}
      {branding.login_theme === "default" ? <AuthVisual mode="login" /> : null}
      <section className="auth-panel">
        <div className="auth-form-wrap">
          <div className="mobile-brand brand"><BrandMark size={24} /><span>{projectName}</span></div>
          {branding.login_theme !== "default" ? <img className="glass-login-avatar" src={brandLogoURL(branding)} alt={projectName} /> : null}<span className="auth-step">{branding.login_kicker || "安全登录"}</span>
          <h2>{pending2FA ? "验证第二因素" : (branding.login_title || "进入控制台")}</h2>
          <p className="auth-subtitle">{pending2FA ? "输入验证器代码或恢复码。" : (branding.login_subtitle || "使用管理端账号继续。")}</p>
          {notice ? <ErrorState message={notice} /> : null}
          {error ? <ErrorState message={error} /> : null}
          {pending2FA ? (
            <form onSubmit={verify2FA} className="form-stack">
              <Field label={recoveryMode ? "恢复码" : "动态验证码"}>
                <div className="input-with-icon"><KeyRound size={17} /><input required autoFocus inputMode={recoveryMode ? "text" : "numeric"} autoComplete="one-time-code" value={code} onChange={(e) => setCode(recoveryMode ? e.target.value : e.target.value.replace(/\D/g, "").slice(0, 6))} /></div>
              </Field>
              <Button type="submit" disabled={submitting || (recoveryMode ? !code.trim() : code.length !== 6)}>{submitting ? <Spinner label="正在验证" /> : <>验证并登录<ArrowRight size={17} /></>}</Button>
              <button type="button" className="text-button" onClick={() => { setRecoveryMode(!recoveryMode); setCode(""); setError(""); }}>{recoveryMode ? "使用动态验证码" : "使用恢复码"}</button>
              <button type="button" className="text-button" onClick={() => { setPending2FA(""); setRecoveryMode(false); setCode(""); setError(""); }}>返回账号密码登录</button>
            </form>
          ) : (
            <form onSubmit={login} className="form-stack">
              <Field label="账号"><div className="input-with-icon"><KeyRound size={17} /><input required autoFocus autoComplete="username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></div></Field>
              <Field label="密码"><div className="input-with-icon"><LockKeyhole size={17} /><input required type="password" autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></div></Field>
              <label className="checkbox-row"><input type="checkbox" checked={form.remember_me} onChange={(e) => setForm({ ...form, remember_me: e.target.checked })} /><span>保持登录</span></label>
              {captcha.enabled && captcha.site_key ? <Turnstile key={`${captcha.site_key}-${captchaAttempt}`} siteKey={captcha.site_key} onToken={setCaptchaToken} /> : null}
              <Button type="submit" disabled={submitting || (captcha.enabled && !captchaToken)}>{submitting ? <Spinner label="正在登录" /> : <>登录<ArrowRight size={17} /></>}</Button>
              {oauthProviders.length > 0 ? (
                <div className="oauth-login-section">
                  <div className="oauth-divider">
                    <span>或使用第三方账号登录</span>
                  </div>
                  <div className="oauth-buttons-list">
                    {oauthProviders.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className={`oauth-button oauth-btn-${p.id}`}
                        onClick={() => {
                          window.location.href = `/api/oauth/${encodeURIComponent(p.id)}/login`;
                        }}
                      >
                        {p.id === "github" ? <GitHubIcon size={18} /> : p.id === "google" ? <GoogleIcon size={18} /> : <OIDCIcon size={18} />}
                        <span>{p.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </form>
          )}
          <div className="auth-security"><ShieldCheck size={16} /><span>会话由控制端本地签发</span></div>
        </div>
      </section>
    </main>
  );
}
