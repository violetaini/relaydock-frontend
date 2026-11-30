import { useEffect, useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { Activity, ArrowDown, ArrowRight, ArrowUp, Check, Copy, Download, FileText, Link2, Megaphone, Network, Package, QrCode, RefreshCw, Route, Server, UserRoundPlus, Users } from "lucide-react";
import QRCode from "qrcode";
import { api, openDashboardSocket } from "./api";
import { useBranding } from "./brand";
import { groupIntradayTraffic, useIntradayTraffic, type IntradayScale } from "./home-intraday";
import { AdminAttention, AdminUsageRank, PortalQuotaDetails, PortalServiceStatus, PortalUsageRank, serverConnected, type AdminDirectory, type PortalOverview } from "./home-insights";
import type { HomeNavigate as Navigate } from "./home-navigation";
import { DailyTrafficBarChart } from "./traffic-chart";
import type { NodeListResponse, Profile, RealtimeMessage, RemoteServer, ServerListResponse, TrafficSummary } from "./types";
import { Badge, Button, Dialog, Field, IconButton, Spinner, Surface, formatBytes } from "./ui";
import "./home-dashboard.css";

type TrafficPeriod = "today" | "week" | "month";
type Tone = "good" | "warn" | "bad" | "info" | "neutral";

export function filterTrafficHistory<T extends { date: string }>(items: T[], period: TrafficPeriod, now = new Date()): T[] {
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
  const start = period === "today"
    ? new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
    : period === "week"
      ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7)).getTime()
      : new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  return items.filter(({ date }) => {
    const timestamp = new Date(/^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T00:00:00` : date).getTime();
    return timestamp >= start && timestamp < end;
  });
}

function DashboardHeader({ title, detail, status, action, loading, refresh }: { title: string; detail: string; status?: ReactNode; action?: ReactNode; loading: boolean; refresh: () => void }) {
  return <header className="home-header">
    <div><h1>{title}</h1><p>{detail}</p></div>
    <div className="home-header-actions">{action}{status}<IconButton label="刷新流量概览" disabled={loading} onClick={refresh}><RefreshCw size={17} className={loading ? "is-spinning" : ""} /></IconButton></div>
  </header>;
}

function HomeMetric({ icon, label, value, detail, tone = "info", onClick }: { icon: ReactNode; label: string; value: ReactNode; detail: ReactNode; tone?: Tone; onClick?: () => void }) {
  const content = <><span className="home-metric-label">{label}<span className={`home-icon is-${tone}`}>{icon}</span></span><strong>{value}</strong><small>{detail}</small></>;
  return onClick
    ? <button type="button" className="home-metric home-metric-action" onClick={onClick}>{content}</button>
    : <Surface className="home-metric">{content}</Surface>;
}

function HomeLink({ icon, label, detail, onClick, tone = "info" }: { icon: ReactNode; label: string; detail?: ReactNode; onClick: () => void; tone?: Tone }) {
  return <button type="button" className="home-link" onClick={onClick}>
    <span className={`home-icon is-${tone}`}>{icon}</span>
    <span><strong>{label}</strong>{detail != null && <small>{detail}</small>}</span>
    <ArrowRight size={16} aria-hidden="true" />
  </button>;
}

const periods = [["today", "今天"], ["week", "本周"], ["month", "本月"]] as const;
const formatTraffic = (gb: number) => formatBytes(gb * 1024 ** 3);
const localClock = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const formatClock = (date: string) => localClock.format(new Date(date));

function TrafficTrend({ traffic, loading, navigate, refresh, intradaySource }: { traffic: TrafficSummary | null; loading: boolean; navigate: Navigate; refresh: number; intradaySource: string }) {
  const [period, setPeriod] = useState<TrafficPeriod>("month");
  const [scale, setScale] = useState<IntradayScale>("hourly");
  const id = useId();
  const today = period === "today";
  const intraday = useIntradayTraffic(today, refresh);
  const data = intraday.data;
  const history = today ? (data ? groupIntradayTraffic(data, scale) : []) : filterTrafficHistory(traffic?.history ?? [], period);
  const totalLabel = today ? "今天已记录" : period === "week" ? "本周用量" : "本月用量";
  const totalValue = today ? (data ? formatBytes(data.points.reduce((sum, item) => sum + item.used_bytes, 0)) : "—") :
    (history.length ? formatTraffic(history.reduce((sum, item) => sum + item.used_gb, 0)) : "—");
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const count = periods.length;
    let next: number;
    switch (event.key) {
      case "ArrowRight": next = (index + 1) % count; break;
      case "ArrowLeft": next = (index + count - 1) % count; break;
      case "Home": next = 0; break;
      case "End": next = count - 1; break;
      default: return;
    }
    event.preventDefault();
    const nextPeriod = periods[next][0];
    setPeriod(nextPeriod);
    document.getElementById(`${id}-${nextPeriod}`)?.focus();
  }

  return <Surface className="home-card home-chart">
    <div className="home-card-heading">
      <h2><Activity size={19} />流量趋势</h2>
      <button type="button" className="home-text-action" onClick={() => navigate("traffic")}>流量明细<ArrowRight size={15} /></button>
    </div>
    <div className="home-chart-summary">
      <div><small>{totalLabel}</small><strong>{totalValue}</strong></div>
      <div className="home-periods" role="tablist" aria-label="流量周期">
        {periods.map(([value, label], index) => <button key={value} id={`${id}-${value}`} type="button" role="tab" aria-selected={period === value} aria-controls={id} tabIndex={period === value ? 0 : -1} onClick={() => setPeriod(value)} onKeyDown={(event) => onKeyDown(event, index)}>{label}</button>)}
      </div>
    </div>
    <div id={id} role="tabpanel" aria-labelledby={`${id}-${period}`} className="home-chart-panel">
      {today && <div className="home-chart-granularity">
        <span>{intradaySource}{data && data.recording_since > data.dayStart ? ` · 从 ${localClock.format(data.recording_since * 1000)} 开始记录` : ""}{intraday.error && data ? " · 更新失败，显示上次记录" : ""}</span>
        <div className="home-periods" role="group" aria-label="今日流量粒度">
          <button type="button" aria-pressed={scale === "hourly"} onClick={() => setScale("hourly")}>按小时</button>
          <button type="button" aria-pressed={scale === "five-minute"} onClick={() => setScale("five-minute")}>近 1 小时</button>
        </div>
      </div>}
      {history.length > 0 && <DailyTrafficBarChart id={`${id}-bars`} role="img" period={today ? scale : period} history={history}
        ariaLabel={today ? scale === "hourly" ? "今天每小时流量图" : "最近一小时每五分钟流量图" : "每日流量消耗图"}
        formatDate={today ? formatClock : (date) => date.slice(8, 10)} formatFullDate={today ? formatClock : undefined} formatValue={today ? formatTraffic : undefined} />}
      {!history.length && <div className="home-chart-empty">
        {(today ? !intraday.error : loading && !traffic) ? <Spinner label="正在加载流量" /> :
          <><Activity size={24} /><span>{today ? "暂时无法读取今日细分流量" : traffic ? "这个时段暂无流量记录" : "暂时无法读取流量记录"}</span></>}
      </div>}
    </div>
  </Surface>;
}

type OnlineActivity = { online: number | null; reporting_servers: number };

const requestAdminSnapshot = () => Promise.allSettled([
  api.get<NodeListResponse>("/api/admin/nodes"),
  api.get<ServerListResponse>("/api/admin/remote-servers"),
  api.get<AdminDirectory>("/api/admin/users/management?home=1"),
  api.get<TrafficSummary>("/api/traffic/summary"),
]);

export function AdminHome({ navigate }: { navigate: Navigate }) {
  const [nodes, setNodes] = useState<NodeListResponse["nodes"] | null>(null);
  const [servers, setServers] = useState<RemoteServer[] | null>(null);
  const [directory, setDirectory] = useState<AdminDirectory | null>(null);
  const [activity, setActivity] = useState<OnlineActivity | null>(null);
  const [traffic, setTraffic] = useState<TrafficSummary | null>(null);
  const [realtime, setRealtime] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [partial, setPartial] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void requestAdminSnapshot().then((results) => {
      if (!active) return;
      const [nodeResult, serverResult, userResult, trafficResult] = results;
      if (nodeResult.status === "fulfilled") setNodes(nodeResult.value.nodes ?? []);
      if (serverResult.status === "fulfilled") setServers(serverResult.value.servers ?? []);
      if (userResult.status === "fulfilled") {
        setDirectory(userResult.value);
        setActivity(userResult.value.home ?? null);
      } else setActivity(null);
      if (trafficResult.status === "fulfilled") setTraffic(trafficResult.value);
      setPartial(results.some((result) => result.status === "rejected"));
      setLoading(false);
    });
    return () => { active = false; };
  }, [refresh]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      void api.get<OnlineActivity>("/api/admin/users/management?home=activity", { signal: controller.signal }).then(
        (result) => { if (!controller.signal.aborted) setActivity(result); },
        () => { if (!controller.signal.aborted) setActivity(null); },
      );
    }, 30_000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [refresh]);

  useEffect(() => openDashboardSocket((data) => {
    const message = data as RealtimeMessage;
    if (message.type !== "realtime") return;
    if (message.servers) setServers(message.servers);
    if (message.trafficSummary) setTraffic(message.trafficSummary);
  }, { onOpen: () => setRealtime(true), onClose: () => setRealtime(false) }), []);

  const connected = servers?.filter(serverConnected);
  const offline = servers && connected ? servers.length - connected.length : null;
  const enabled = nodes?.filter((node) => node.enabled).length;
  const operations = directory?.dashboard;
  const accounts = directory?.counts;
  const dataStatus = loading ? "同步中" : partial ? "部分数据未更新" : realtime ? "实时更新" : "最近同步";
  const bandwidth = (key: "current_upload_speed" | "current_download_speed") => connected ? formatBytes(connected.reduce((sum, server) => sum + (Number(server[key]) || 0), 0), true) : "—";
  const stat = (value: number | null | undefined, unit: string) => value == null ? (loading ? "正在同步" : "无法读取") : `${value} ${unit}`;
  const dailyTraffic = filterTrafficHistory(traffic?.history ?? [], "today");
  const todayValue = dailyTraffic.length ? formatTraffic(dailyTraffic.reduce((sum, item) => sum + item.used_gb, 0)) : "—";

  return <div className="home-dashboard home-admin">
    <DashboardHeader title="运营总览" action={<Button variant="secondary" onClick={() => navigate("users", { usersScope: "announcements" })}><Megaphone size={16}/>公告管理</Button>} detail="流量、服务状态与用户续期" loading={loading} refresh={() => setRefresh((value) => value + 1)} status={<Badge tone={partial ? "warn" : realtime ? "good" : "neutral"}>{dataStatus}</Badge>} />
    <div className="home-metrics">
      <HomeMetric icon={<Activity size={19} />} label="今日流量" value={todayValue} detail={traffic?.metrics ? `本周期用量 · ${formatTraffic(traffic.metrics.total_used_gb)}` : "正在汇总"} onClick={() => navigate("traffic")} />
      <HomeMetric icon={<Server size={19} />} label="在线服务器" value={servers && connected ? `${connected.length} / ${servers.length}` : "—"} detail={offline == null ? stat(offline, "台离线") : !servers?.length ? "尚未接入服务器" : connected?.length === 0 ? "服务器全部离线" : stat(offline, "台离线")} tone={offline ? "warn" : "good"} onClick={() => navigate("servers")} />
      <HomeMetric icon={<Users size={19} />} label="有连接的用户" value={activity?.online ?? "—"} detail={activity?.reporting_servers ? `${activity.reporting_servers} 台服务器近期上报` : loading ? "正在同步" : "暂无近期连接上报"} tone="good" onClick={() => navigate("traffic")} />
      <HomeMetric icon={<UserRoundPlus size={19} />} label="近 7 天新增" value={operations?.new ?? "—"} detail={accounts?.total == null ? "普通用户" : `普通用户共 ${accounts.total} 位`} onClick={() => navigate("users", { userSegment: "new" })} />
    </div>
    <div className="home-main-grid">
      <TrafficTrend traffic={traffic} loading={loading} navigate={navigate} refresh={refresh} intradaySource="服务器流量" />
      <AdminAttention directory={directory} servers={servers} navigate={navigate} />
    </div>
    <div className="home-main-grid">
      <AdminUsageRank directory={directory} servers={servers} navigate={navigate} refresh={refresh} />
      <Surface className="home-card home-service-health">
        <div className="home-card-heading"><h2><Server size={19} />服务健康</h2></div>
        <div className="home-bandwidth" aria-label="在线服务器速率">
          <span><small><ArrowUp size={14} />上行</small><strong>{bandwidth("current_upload_speed")}</strong></span>
          <span><small><ArrowDown size={14} />下行</small><strong>{bandwidth("current_download_speed")}</strong></span>
        </div>
        <HomeLink icon={<Route size={17} />} label="已启用节点" detail={nodes ? `${enabled} / ${nodes.length}` : "—"} onClick={() => navigate("nodes")} />
        <HomeLink icon={<Server size={17} />} label="在线服务器" detail={servers && connected ? `${connected.length} / ${servers.length}` : "—"} onClick={() => navigate("servers")} />
      </Surface>
    </div>
    <QuickLinks>
      <HomeLink icon={<Package size={18} />} label="套餐管理" onClick={() => navigate("packages")} />
      <HomeLink icon={<FileText size={18} />} label="订阅管理" onClick={() => navigate("subscribeFiles")} />
      <HomeLink icon={<Network size={18} />} label="转发管理" onClick={() => navigate("forwarding")} />
    </QuickLinks>
  </div>;
}

function QuickLinks({ children }: { children: ReactNode }) {
  return <section className="home-quick" aria-label="常用入口"><h2>常用入口</h2><div className="home-quick-grid">{children}</div></section>;
}

interface UserPortalSummary {
  package: { id: number; name: string; end_date?: string; days_remaining: number; is_expired: boolean; device_limit: number };
  traffic: { total_limit_bytes: number; total_used_bytes: number; remaining_bytes: number; usage_percentage: number; reset_day: number; days_until_reset: number };
  nodes: { total_count: number; online_count: number };
  subscription: { token?: string; user_short_code?: string; custom_short_code?: string };
}

const clients = [
  { id: "clash", name: "Clash / Mihomo", url: (url: string, name: string) => `clash://install-config?url=${encodeURIComponent(url)}&name=${encodeURIComponent(name)}` },
  { id: "shadowrocket", name: "Shadowrocket 小火箭", url: (url: string, name: string) => `shadowrocket://add/sub://${btoa(url)}?title=${encodeURIComponent(name)}` },
  { id: "sing-box", name: "sing-box", url: (url: string, name: string) => `sing-box://import-remote-profile?url=${encodeURIComponent(url)}#${encodeURIComponent(name)}` },
  { id: "stash", name: "Stash", url: (url: string, name: string) => `stash://install-config?url=${encodeURIComponent(url)}&name=${encodeURIComponent(name)}` },
  { id: "surge", name: "Surge", url: (url: string) => `surge:///install-config?url=${encodeURIComponent(url)}` },
  { id: "loon", name: "Loon", url: (url: string, name: string) => `loon://import?n=${encodeURIComponent(name)}&url=${encodeURIComponent(url)}` },
  { id: "qx", name: "Quantumult X", url: (url: string, name: string) => `quantumult-x:///add-resource?remote-resource=${encodeURIComponent(JSON.stringify({ server_remote: [`${url}, tag=${name}`] }))}` },
];

function SubscriptionAccess({ url }: { url: string }) {
  const branding = useBranding();
  const [clientID, setClientID] = useState(clients[0].id);
  const [qrOpen, setQrOpen] = useState(false);
  const [qr, setQr] = useState("");
  const [feedback, setFeedback] = useState<"copied" | "error" | null>(null);
  const client = clients.find((item) => item.id === clientID) ?? clients[0];
  const clientURL = new URL(url);
  if (client.id !== "clash") clientURL.searchParams.set("t", client.id);
  const address = clientURL.href;
  const importURL = client.url(address, branding.name || "RelayDock");

  useEffect(() => {
    if (!feedback) return;
    const timeout = window.setTimeout(() => setFeedback(null), 3500);
    return () => window.clearTimeout(timeout);
  }, [feedback]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      setFeedback("copied");
    } catch {
      setFeedback("error");
      openQr();
    }
  }

  useEffect(() => {
    if (!qrOpen) return;
    let active = true;
    void QRCode.toDataURL(address, { width: 256, margin: 2 }).then(
      (image) => { if (active) setQr(image); },
      () => { if (active) setQr("error"); },
    );
    return () => { active = false; };
  }, [address, qrOpen]);

  function openQr() {
    setQr("");
    setQrOpen(true);
  }

  return <>
    <Field label="客户端">
      <select value={clientID} onChange={(event) => { setClientID(event.target.value); setFeedback(null); }}>
        {clients.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select>
    </Field>
    <div className="home-sub-actions">
      <Button onClick={() => void copy()}>{feedback === "copied" ? <Check size={17} /> : <Copy size={17} />}{feedback === "copied" ? "已复制" : "复制订阅链接"}</Button>
      <a className="button button-secondary" href={importURL}><Download size={17} />导入客户端</a>
      <IconButton label="订阅二维码" onClick={openQr}><QrCode size={19} /></IconButton>
    </div>
    <span className="sr-only" role="status">{feedback === "copied" ? "已复制订阅链接" : ""}</span>
    {qrOpen && <Dialog title="订阅二维码" description={client.name} onClose={() => setQrOpen(false)}>
      <div className="home-sub-dialog">
        {qr === "error" ? <p>二维码生成失败，可以手动复制链接。</p> : qr ? <img src={qr} alt="订阅二维码" width={256} height={256} /> : <Spinner label="正在生成二维码" />}
        {feedback === "error" && <p role="status">自动复制失败，请手动复制下方链接。</p>}
        <Field label="订阅地址"><input value={address} readOnly onFocus={(event) => event.target.select()} /></Field>
      </div>
    </Dialog>}
  </>;
}

export function UserHome({ profile, navigate, canNodes, canForwarding, canSubscriptions }: { profile: Profile; navigate: Navigate; canNodes: boolean; canForwarding: boolean; canSubscriptions: boolean }) {
  const [summary, setSummary] = useState<UserPortalSummary | null>(null);
  const [overview, setOverview] = useState<PortalOverview | null>(null);
  const [overviewError, setOverviewError] = useState(false);
  const [traffic, setTraffic] = useState<TrafficSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const account = api.get<UserPortalSummary>("/api/user/portal-summary").then((value) => {
      if (active) { setSummary(value); setError(false); }
    }, () => { if (active) setError(true); });
    const trend = api.get<TrafficSummary>("/api/traffic/summary").then((value) => {
      if (active) setTraffic(value);
    }, () => { if (active) setTraffic(null); });
    const services = api.get<PortalOverview>("/api/user/portal-overview").then((value) => {
      if (!active) return;
      const valid = Boolean(value.status && value.available && Array.isArray(value.quota_layers) && Array.isArray(value.usage));
      setOverview(valid ? value : null);
      setOverviewError(!valid);
    }, () => { if (active) { setOverview(null); setOverviewError(true); } });
    void Promise.all([account, trend, services]).then(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refresh]);

  const allowance = summary?.traffic;
  const plan = summary?.package;
  const packageCap = overview?.quota_layers.find((layer) => layer.key === "package")?.items[0];
  const allowanceUsed = packageCap?.used ?? allowance?.total_used_bytes;
  const allowanceLimit = packageCap?.limit ?? allowance?.total_limit_bytes ?? 0;
  const remaining = packageCap ? Math.max(0, packageCap.limit - packageCap.used) : allowance?.remaining_bytes ?? 0;
  const percent = allowanceLimit > 0 ? Math.max(0, Math.min(100, (allowanceUsed ?? 0) / allowanceLimit * 100)) : 0;
  const code = summary?.subscription?.custom_short_code || summary?.subscription?.user_short_code;
  const token = summary?.subscription?.token;
  const subscriptionURL = canSubscriptions && !error && (code || token)
    ? new URL(code ? `/x/${encodeURIComponent(code)}` : `/api/subscription?token=${encodeURIComponent(token ?? "")}`, window.location.origin).href
    : "";
  const unlimited = Boolean(allowance && (subscriptionURL || (plan && plan.id > 0 && !plan.is_expired) || summary?.nodes?.total_count));
  const nearest = overview?.expiry;
  const days = nearest && !nearest.expired ? nearest.days : plan?.end_date && plan.days_remaining >= 0 ? plan.days_remaining : null;
  const expiryDate = nearest ? new Date(nearest.at).toLocaleDateString("zh-CN") : plan?.end_date?.slice(0, 10);
  const refreshData = () => setRefresh((value) => value + 1);

  return <div className="home-dashboard home-user">
    <DashboardHeader title={`你好，${profile.nickname || profile.username}`} detail="查看本期用量、套餐与订阅" loading={loading} refresh={refreshData} />
    {error && <p className="home-load-error" role="alert">暂时无法更新套餐和订阅信息。<button className="home-text-action" type="button" disabled={loading} onClick={refreshData}>重新读取</button></p>}
    <div className="home-main-grid home-user-top">
      <Surface className="home-card home-allowance">
        <div className="home-card-heading">
          <h2><Package size={19} />{plan?.id ? plan.name : "本期流量"}</h2>
          {overview ? <PortalServiceStatus overview={overview} days={days} /> : plan?.id ? <Badge tone={plan.is_expired ? "bad" : days != null && days <= 7 ? "warn" : "neutral"}>{plan.is_expired ? "已到期" : days != null && days <= 7 ? `剩余 ${days} 天` : "套餐已分配"}</Badge> : null}
        </div>
        <div className="home-quota">
          <small>{packageCap ? "套餐剩余流量" : "剩余流量"}</small>
          <strong>{allowanceLimit > 0 ? formatBytes(remaining) : packageCap ? "总量不限" : unlimited ? "不限流量" : "—"}</strong>
          {allowanceLimit > 0 && <div className={`home-progress ${percent >= 90 ? "is-bad" : percent >= 75 ? "is-warn" : ""}`} role="progressbar" aria-label="流量使用率" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><span style={{ width: `${percent}%` }} /></div>}
          <div className="home-quota-detail"><span>已用 {allowanceUsed == null ? "—" : formatBytes(allowanceUsed)}{allowanceLimit > 0 ? ` / ${formatBytes(allowanceLimit)}` : ""}</span>{allowanceLimit > 0 && <span>{new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 }).format(percent)}%</span>}</div>
        </div>
        <dl className="home-plan-facts">
          <div><dt>最近到期</dt><dd>{expiryDate || (plan?.id ? "长期有效" : "—")}</dd></div>
          <div><dt>授权节点</dt><dd>{summary?.nodes ? `${summary.nodes.total_count} 个` : "—"}</dd></div>
          <div><dt>套餐设备</dt><dd>{plan?.id ? plan.device_limit ? `${plan.device_limit} 台` : "不限" : "—"}</dd></div>
        </dl>
        {overview && <PortalQuotaDetails overview={overview} />}
        {overviewError && <p className="home-insight-caption">暂时无法读取服务状态与分层额度</p>}
      </Surface>
      <Surface className="home-card home-subscription">
        <div className="home-card-heading"><h2><Link2 size={19} />订阅接入</h2></div>
        {subscriptionURL ? <SubscriptionAccess key={subscriptionURL} url={subscriptionURL} /> : <p className="home-sub-empty">{loading ? "正在读取订阅权限…" : error ? "暂时无法读取订阅信息" : "暂无可用的账号订阅链接"}</p>}
        {canSubscriptions && <button type="button" className="home-text-action home-sub-manage" onClick={() => navigate("subscribeFiles")}>查看我的订阅<ArrowRight size={15} /></button>}
      </Surface>
    </div>
    <QuickLinks>
      {canNodes && <HomeLink icon={<Route size={18} />} label="节点管理" onClick={() => navigate("nodes")} />}
      {canForwarding && <HomeLink icon={<Network size={18} />} label="转发管理" onClick={() => navigate("forwarding")} />}
      <HomeLink icon={<Users size={18} />} label="账户中心" onClick={() => navigate("account")} />
    </QuickLinks>
    {overview ? <div className="home-main-grid">
      <TrafficTrend traffic={traffic} loading={loading} navigate={navigate} refresh={refresh} intradaySource="节点计费流量" />
      <PortalUsageRank overview={overview} navigate={navigate} canNodes={canNodes} canForwarding={canForwarding} />
    </div> : <TrafficTrend traffic={traffic} loading={loading} navigate={navigate} refresh={refresh} intradaySource="节点计费流量" />}
  </div>;
}
