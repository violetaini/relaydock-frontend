import { memo, useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { Activity, ArrowLeft, ArrowRight, CalendarDays, Clock3, Cpu, Gauge, HardDrive, MemoryStick, Monitor, Network, RefreshCw, Server } from "lucide-react";
import { ApiError, api } from "./api";
import { CountryFlag } from "./country-flag";
import { MonitoringChartLoading } from "./monitoring-detail-entry";
import { ProbeStreamingGrid, type ProbeStreamingEntry, type ProbeStreamingStackMode } from "./probe-streaming-modal";
import { formatBytes } from "./ui";

type Node = { key: string; name: string };
export type MonitoringNodeDetail = {
  name: string;
  online: boolean;
  country_code?: string;
  cpu_pct?: number;
  loadavg?: string;
  mem_used?: number;
  mem_total?: number;
  mem_pct?: number;
  disk_used?: number;
  disk_total?: number;
  disk_pct?: number;
  upload_speed?: number;
  download_speed?: number;
  traffic_used?: number;
  traffic_limit?: number;
  os_name?: string;
  os_version?: string;
  host_arch?: string;
  cpu_model?: string;
  cpu_cores?: number;
  uptime_sec?: number;
  last_report?: string;
  agent_started?: string;
  streaming?: ProbeStreamingEntry[];
};
type PingTaskMeta = {
  key: string;
  name: string;
  type?: string;
  target?: string;
  interval_sec?: number;
};
type PingBucketPoint = {
  at: number;
  latency?: Record<string, number>;
  failed?: Record<string, number>;
};
type History = {
  from: number;
  to: number;
  step: number;
  points: Record<string, number>[];
  ping_tasks?: PingTaskMeta[];
  ping_points?: PingBucketPoint[];
  visible: Record<string, boolean>;
  node: MonitoringNodeDetail;
};
type ChartMode = "performance" | "latency" | "streaming";
type TimeWindow = "15m" | "1h" | "4h" | "24h" | "7d" | "custom";
type ChartResult = { path: string; history: History | null; status: "ready" | "unavailable" | "error" };

const historyRefreshMs = 30_000;
const monitoringTimeoutMs = 15_000;

const windows: { value: TimeWindow; label: string }[] = [
  { value: "15m", label: "近 15 分钟" },
  { value: "1h", label: "1 小时" },
  { value: "4h", label: "4 小时" },
  { value: "24h", label: "1 天" },
  { value: "7d", label: "7 天" },
  { value: "custom", label: "自定义" },
];

async function request<T>(path: string, isPublic: boolean, signal: AbortSignal): Promise<T> {
  if (!isPublic) return api.get<T>(path, { signal, skipCache: true });
  const response = await fetch(path, { credentials: "omit", signal, cache: "no-store" });
  if (!response.ok) throw new ApiError("无法读取监控数据", response.status);
  return response.json();
}

export default function MonitoringNodeDirectory() {
  const [nodes, setNodes] = useState<Node[] | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api.get<{ nodes: Node[] }>("/api/admin/plugins/monitoring", { signal: controller.signal, skipCache: true })
      .then(({ nodes: items }) => { if (!controller.signal.aborted) setNodes(items); })
      .catch(() => { if (!controller.signal.aborted) setError("读取监控节点失败。"); });
    return () => controller.abort();
  }, [revision]);

  return <section className="monitoring-surface monitoring-directory" aria-label="监控节点">
    <h2><Activity size={19} />监控节点</h2>
    {error ? <p role="alert">{error} <button type="button" onClick={() => { setError(""); setRevision((n) => n + 1); }}>重试</button></p> : null}
    {!nodes && !error ? <p role="status">正在读取监控节点…</p> : null}
    {nodes?.length === 0 ? <p role="status">暂无可监控的 Agent。</p> : null}
    {nodes?.length ? <ul>{nodes.map(({ key, name }) => <li key={key}>
      <a href={"#/plugins?monitoring=" + encodeURIComponent(key)}>
        <Server size={16} /><span>{name}</span><ArrowRight size={15} />
      </a>
    </li>)}</ul> : null}
  </section>;
}

function localDateInput(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function formatMinutesDuration(minutes: number) {
  const mins = Math.max(0, Math.floor(minutes));
  const hours = Math.floor(mins / 60);
  if (hours >= 24) return Math.floor(hours / 24) + " 天 " + hours % 24 + " 小时";
  return hours ? hours + " 小时 " + mins % 60 + " 分钟" : mins + " 分钟";
}

function durationSince(start: string) {
  return formatMinutesDuration(Math.floor((Date.now() - Date.parse(start)) / 60_000));
}

function formatUptime(node: MonitoringNodeDetail) {
  if (!node.online) return "";
  if (node.uptime_sec !== undefined && node.uptime_sec > 0) {
    return formatMinutesDuration(Math.floor(node.uptime_sec / 60));
  }
  return node.agent_started ? durationSince(node.agent_started) : "";
}

function formatCPUHardware(model?: string, cores?: number) {
  const m = (model || "").trim();
  if (!m) return cores && cores > 0 ? `${cores} Cores` : "";
  return cores && cores > 0 && !/\(\s*x?\d+/i.test(m) ? `${m} (x${cores})` : m;
}

function parseLoadSummary(raw?: string): { load: string; processes: string } {
  const parts = (raw || "").trim().split(/\s+/).filter(Boolean);
  const load = parts.length >= 3 ? `${parts[0]} | ${parts[1]} | ${parts[2]}` : parts.join(" | ");
  let processes = "";
  if (parts.length >= 4 && parts[3].includes("/")) {
    processes = parts[3].split("/")[1] || "";
  }
  return { load, processes };
}

function formatUsage(used?: number, total?: number, percentage?: number) {
  if (total !== undefined) return formatBytes(used) + " / " + formatBytes(total);
  return percentage === undefined ? "" : percentage.toFixed(1) + "%";
}

const MonitorOverview = memo(function MonitorOverview({ node }: { node: MonitoringNodeDetail }) {
  const parsedLoad = parseLoadSummary(node.loadavg);
  const osText = (node.os_version || node.os_name || "").trim();
  const facts: Array<{ label: string; icon: typeof Cpu; value: ReactNode; present: boolean }> = [
    { label: "CPU", icon: Cpu, value: node.cpu_pct === undefined ? "" : node.cpu_pct.toFixed(2) + "%", present: node.cpu_pct !== undefined },
    { label: "处理器", icon: Cpu, value: formatCPUHardware(node.cpu_model, node.cpu_cores), present: Boolean(node.cpu_model || node.cpu_cores) },
    { label: "操作系统", icon: Monitor, value: osText, present: Boolean(osText) },
    { label: "架构", icon: Server, value: node.host_arch || "", present: Boolean(node.host_arch) },
    { label: "系统负载", icon: Gauge, value: parsedLoad.load, present: Boolean(parsedLoad.load) },
    { label: "进程数", icon: Activity, value: parsedLoad.processes, present: Boolean(parsedLoad.processes) },
    { label: "内存", icon: MemoryStick, value: formatUsage(node.mem_used, node.mem_total, node.mem_pct), present: Boolean(formatUsage(node.mem_used, node.mem_total, node.mem_pct)) },
    { label: "磁盘", icon: HardDrive, value: formatUsage(node.disk_used, node.disk_total, node.disk_pct), present: Boolean(formatUsage(node.disk_used, node.disk_total, node.disk_pct)) },
    { label: node.online ? "实时网络" : "上次网络速率", icon: Network, value: node.upload_speed === undefined ? "" : "↑ " + formatBytes(node.upload_speed, true) + " | ↓ " + formatBytes(node.download_speed, true), present: node.upload_speed !== undefined },
    {
      label: "总流量",
      icon: Gauge,
      value: node.traffic_used === undefined
        ? ""
        : formatBytes(node.traffic_used) + (node.traffic_limit ? " / " + formatBytes(node.traffic_limit) : " (不限额)"),
      present: node.traffic_used !== undefined,
    },
    { label: "运行时间", icon: Clock3, value: formatUptime(node), present: Boolean(formatUptime(node)) },
    { label: "最近上报", icon: Clock3, value: node.last_report ? new Date(node.last_report).toLocaleString("zh-CN") : "", present: Boolean(node.last_report) },
  ].filter(({ present }) => present);

  if (!facts.length) return null;
  return <section className="monitoring-surface monitoring-overview" aria-labelledby="monitoring-overview-title">
    <h2 id="monitoring-overview-title">{node.online ? "详细信息" : "详细信息 · 最后一次采样"}</h2>
    <dl>{facts.map(({ label, icon: Icon, value }) => <div key={label}>
      <dt><Icon size={13} aria-hidden="true" />{label}</dt>
      <dd>{value}</dd>
    </div>)}</dl>
  </section>;
});

export function MonitoringDetailPage({
  nodeKey,
  backHref,
  onBack,
  initialNode = null,
  isPublic = false,
  theme,
  embedded = false,
  initialMode = "performance",
  streaming,
  streamingStackMode = "dual",
}: {
  nodeKey: string;
  backHref: string;
  onBack?: () => void;
  initialNode?: MonitoringNodeDetail | null;
  isPublic?: boolean;
  theme?: string;
  embedded?: boolean;
  initialMode?: ChartMode;
  streaming?: ProbeStreamingEntry[];
  streamingStackMode?: ProbeStreamingStackMode;
}) {
  const endpoint = isPublic ? "/api/public/probe-monitoring" : "/api/admin/plugins/monitoring";
  const [range, setRange] = useState<TimeWindow>("15m");
  const [mode, setMode] = useState<ChartMode>(initialMode);
  const [customOpen, setCustomOpen] = useState(false);
  const [customStart, setCustomStart] = useState(() => localDateInput(new Date(Date.now() - 3600_000)));
  const [customEnd, setCustomEnd] = useState(() => localDateInput(new Date()));
  const [custom, setCustom] = useState<{ from: number; to: number } | null>(null);
  const [customError, setCustomError] = useState("");
  const [result, setResult] = useState<ChartResult | null>(null);
  const [summary, setSummary] = useState<MonitoringNodeDetail | null>(null);
  const [revision, setRevision] = useState(0);
  const [height, setHeight] = useState(0);
  const [frameLoaded, setFrameLoaded] = useState(false);
  const [frameState, setFrameState] = useState<"loading" | "ready" | "error">("loading");
  const [frameRevision, setFrameRevision] = useState(0);
  const [separateCharts, setSeparateCharts] = useState(true);
  const [documentTheme, setDocumentTheme] = useState(() => document.documentElement.dataset.theme);
  const [fontPreset, setFontPreset] = useState(() => document.documentElement.dataset.fontPreset || "classic-serif");
  const iframe = useRef<HTMLIFrameElement>(null);
  const sentHistory = useRef(false);
  const historyCache = useRef(new Map<string, { history: History; receivedAt: number }>());

  const params = new URLSearchParams({ node: nodeKey, range, detail: "1" });
  if (range === "custom" && custom) {
    params.set("from", String(custom.from));
    params.set("to", String(custom.to));
  }
  const historyPath = endpoint + "?" + params;
  const status = result?.path === historyPath ? result.status : "loading";
  const history = result?.path === historyPath ? result.history : null;
  const node = status === "unavailable" ? null : summary ?? initialNode;
  const streamingList = streaming && streaming.length > 0 ? streaming : initialNode?.streaming ?? [];
  const hasStreaming = streamingList.length > 0;

  useEffect(() => {
    const observer = new MutationObserver(() => {
      if (!theme) setDocumentTheme(document.documentElement.dataset.theme);
      setFontPreset(document.documentElement.dataset.fontPreset || "classic-serif");
    });
    observer.observe(document.documentElement, { attributeFilter: ["data-theme", "data-font-preset"] });
    return () => observer.disconnect();
  }, [theme]);

  useEffect(() => {
    const cache = historyCache.current;
    let active = true;
    let inFlight: AbortController | null = null;

    function show(data: History) {
      setResult({ path: historyPath, history: data, status: "ready" });
      setSummary(data.node);
    }

    async function load() {
      if (inFlight) return;
      const controller = new AbortController();
      inFlight = controller;
      const deadline = window.setTimeout(() => controller.abort(), monitoringTimeoutMs);
      try {
        const data = await request<History>(historyPath, isPublic, controller.signal);
        if (!active) return;
        cache.delete(historyPath);
        cache.set(historyPath, { history: data, receivedAt: Date.now() });
        if (cache.size > 8) cache.delete(cache.keys().next().value!);
        show(data);
      } catch (error) {
        if (!active) return;
        const unavailable = error instanceof ApiError && (error.status === 404 || error.status === 403);
        if (unavailable) {
          cache.clear();
          setSummary(null);
        } else {
          cache.delete(historyPath);
        }
        setResult({ path: historyPath, history: null, status: unavailable ? "unavailable" : "error" });
      } finally {
        window.clearTimeout(deadline);
        inFlight = null;
      }
    }

    const cached = cache.get(historyPath);
    if (cached && Date.now() - cached.receivedAt < historyRefreshMs) show(cached.history);
    else queueMicrotask(() => { if (active) void load(); });
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, historyRefreshMs);
    return () => {
      active = false;
      inFlight?.abort();
      window.clearInterval(timer);
    };
  }, [historyPath, isPublic, revision]);

  useEffect(() => {
    function resize(event: MessageEvent) {
      if (!iframe.current || event.source !== iframe.current.contentWindow ||
          (event.origin !== "null" && event.origin !== window.location.origin) ||
          event.data?.kind !== "relaydock-monitoring:resize" || !Number.isFinite(event.data.height)) return;
      setHeight(Math.min(1900, Math.max(120, Math.ceil(event.data.height) + 6)));
      if (sentHistory.current && event.data.height >= 40) {
        setSeparateCharts(event.data.detail === true);
        setFrameState("ready");
      }
    }
    window.addEventListener("message", resize);
    return () => window.removeEventListener("message", resize);
  }, []);

  useEffect(() => {
    if (!frameLoaded || !history || mode === "streaming") return;
    const data = {
      points: history.points,
      ping_tasks: history.ping_tasks,
      ping_points: history.ping_points,
      step: history.step,
      from: history.from,
      to: history.to,
      visible: history.visible,
    };
    sentHistory.current = true;
    const targetOrigin = typeof window !== "undefined" && window.location.origin && window.location.origin !== "null"
      ? window.location.origin
      : "*";
    iframe.current?.contentWindow?.postMessage({
      kind: "relaydock-monitoring:history",
      history: data,
      node: history.node,
      mode,
      theme: theme ?? documentTheme,
      glass: isPublic,
      font: fontPreset === "default" ? "sans" : "serif",
    }, targetOrigin);
  }, [frameLoaded, history, mode, theme, documentTheme, isPublic, fontPreset]);

  useEffect(() => {
    if (!history || frameState !== "loading") return;
    const timer = window.setTimeout(() => setFrameState("error"), monitoringTimeoutMs);
    return () => window.clearTimeout(timer);
  }, [history, frameState, frameRevision]);

  function refreshHistory() {
    historyCache.current.delete(historyPath);
    if (status !== "ready") setResult(null);
    setRevision((value) => value + 1);
  }

  function retryRenderer() {
    sentHistory.current = false;
    setFrameLoaded(false);
    setFrameState("loading");
    setFrameRevision((value) => value + 1);
  }

  function selectRange(next: TimeWindow) {
    setCustomOpen(next === "custom");
    if (next !== "custom" && next !== range) {
      setRange(next);
    }
  }

  function applyCustom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const from = Math.floor(Date.parse(customStart) / 1000);
    const to = Math.floor(Date.parse(customEnd) / 1000);
    const now = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to || to > now + 60 || from < now - 7 * 86400 - 60) {
      setCustomError("请选择最近 7 天内的有效时间范围。");
      return;
    }
    setCustomError("");
    setCustom({ from, to });
    setRange("custom");
    setCustomOpen(false);
  }

  const chartUnavailable = status === "unavailable" || status === "error" || frameState === "error";
  const chartPresented = !chartUnavailable && frameState === "ready";
  const chartLoading = !chartUnavailable && (status === "loading" || !chartPresented);

  return <div className={`monitoring-detail${embedded ? " is-embedded" : ""}`}>
    {!embedded ? (
      <header className="monitoring-surface monitoring-node-header">
        <a
          className="monitoring-back"
          href={backHref}
          aria-label="返回节点列表"
          title="返回节点列表"
          onClick={(event) => {
            if (!onBack || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
            event.preventDefault();
            onBack();
          }}
        >
          <ArrowLeft size={17} />
        </a>
        <div className="monitoring-node-title">
          {node?.country_code ? <CountryFlag countryCode={node.country_code} fallbackSize={20} /> : <Server size={19} aria-hidden="true" />}
          <h1 title={node?.name}>{node?.name || "节点监控"}</h1>
          {node ? <span className={"monitoring-status " + (node.online ? "is-online" : "is-offline")}>
            <i />{node.online ? "在线" : "离线"}
          </span> : null}
        </div>
      </header>
    ) : null}

    {node ? <MonitorOverview node={node} /> : null}
    {status === "unavailable" ? <p className="monitoring-surface monitoring-message" role="status">此节点的监控详情当前不可用。</p> : null}
    {status === "error" ? <p className="monitoring-surface monitoring-message" role="alert">
      监控数据读取失败。 <button type="button" onClick={refreshHistory}>重试</button>
    </p> : null}
    {status !== "unavailable" ? (
      <div className="monitoring-toolbar-bar">
        {separateCharts || hasStreaming ? <div className="monitoring-surface monitoring-segment" role="group" aria-label="图表类型">
          {separateCharts ? <>
            <button type="button" aria-pressed={mode === "performance"} onClick={() => setMode("performance")}>负载</button>
            <button type="button" aria-pressed={mode === "latency"} onClick={() => setMode("latency")}>延迟</button>
          </> : null}
          {hasStreaming ? <button type="button" aria-pressed={mode === "streaming"} onClick={() => setMode("streaming")}>解锁</button> : null}
        </div> : null}
        {mode !== "streaming" ? (
          <div className="monitoring-surface monitoring-toolbar-controls">
            <div className="monitoring-segment monitoring-ranges" role="group" aria-label="时间范围">
              {windows.map(({ value, label }) => <button key={value} type="button"
                aria-pressed={customOpen ? value === "custom" : range === value} onClick={() => selectRange(value)}>{label}</button>)}
            </div>
            <button type="button" className="monitoring-refresh" title="刷新图表" aria-label="刷新图表"
              onClick={refreshHistory}><RefreshCw size={14} /></button>
          </div>
        ) : null}
        {customOpen && mode !== "streaming" ? <form className="monitoring-surface monitoring-custom" onSubmit={applyCustom}>
          <strong className="monitoring-custom-heading"><CalendarDays size={15} aria-hidden="true" />自定义时间</strong>
          <label>开始时间<input type="datetime-local" value={customStart} required onChange={(e) => setCustomStart(e.target.value)} /></label>
          <label>结束时间<input type="datetime-local" value={customEnd} required onChange={(e) => setCustomEnd(e.target.value)} /></label>
          <button type="submit">应用时间范围</button>
          {customError ? <span role="alert">{customError}</span> : null}
        </form> : null}
      </div>
    ) : null}
    {mode === "streaming" && hasStreaming ? (
      <ProbeStreamingGrid
        streaming={streamingList}
        variant="panel"
        stackMode={streamingStackMode}
      />
    ) : null}
    {mode !== "streaming" && frameState === "error" && status === "ready" ? <p className="monitoring-surface monitoring-message" role="alert">
      图表组件加载失败。 <button type="button" onClick={retryRenderer}>重新加载图表</button>
    </p> : null}
    <section className="monitoring-chart-stage" aria-label="历史图表" aria-busy={chartLoading} hidden={chartUnavailable || mode === "streaming"}>
      <iframe
        key={frameRevision}
        title="延迟与性能历史图表"
        src="/api/plugins/monitoring/renderer"
        sandbox="allow-scripts allow-same-origin"
        scrolling="no"
        referrerPolicy="no-referrer"
        ref={iframe}
        onLoad={() => setFrameLoaded(true)}
        className="monitoring-panel-frame"
        data-presented={chartPresented}
        aria-hidden={!chartPresented || chartLoading || undefined}
        inert={!chartPresented || chartLoading}
        style={{ "--chart-height": height + "px" } as CSSProperties}
      />
      {!chartUnavailable ? <MonitoringChartLoading latency={mode === "latency"} active={chartLoading} /> : null}
    </section>
  </div>;
}
