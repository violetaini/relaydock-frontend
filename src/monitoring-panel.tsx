import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { Activity, ArrowLeft, ArrowRight, Clock3, Cpu, Gauge, HardDrive, MemoryStick, Network, RefreshCw, Server } from "lucide-react";
import { ApiError, api } from "./api";
import { CountryFlag } from "./country-flag";
import { formatBytes } from "./ui";
import "./monitoring-panel.css";

type Node = { key: string; name: string };
export type MonitoringNodeDetail = {
  name: string;
  online: boolean;
  country_code?: string;
  cpu_pct?: number;
  loadavg?: string;
  mem_used?: number;
  mem_total?: number;
  disk_used?: number;
  disk_total?: number;
  upload_speed?: number;
  download_speed?: number;
  traffic_used?: number;
  traffic_limit?: number;
  last_report?: string;
  agent_started?: string;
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
type ChartMode = "performance" | "latency";
type TimeWindow = "15m" | "1h" | "4h" | "24h" | "7d" | "custom";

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

function durationSince(start: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(start)) / 60_000));
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) return Math.floor(hours / 24) + " 天 " + hours % 24 + " 小时";
  return hours ? hours + " 小时 " + minutes % 60 + " 分钟" : minutes + " 分钟";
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

function MonitorOverview({ node }: { node: MonitoringNodeDetail }) {
  const parsedLoad = parseLoadSummary(node.loadavg);
  const facts = [
    { label: "CPU", icon: Cpu, value: node.cpu_pct === undefined ? "" : node.cpu_pct.toFixed(2) + "%" },
    { label: "系统负载", icon: Gauge, value: parsedLoad.load },
    { label: "进程数", icon: Activity, value: parsedLoad.processes },
    { label: "内存", icon: MemoryStick, value: node.mem_total === undefined ? "" : formatBytes(node.mem_used) + " / " + formatBytes(node.mem_total) },
    { label: "磁盘", icon: HardDrive, value: node.disk_total === undefined ? "" : formatBytes(node.disk_used) + " / " + formatBytes(node.disk_total) },
    { label: "实时网络", icon: Network, value: node.upload_speed === undefined ? "" : "↑ " + formatBytes(node.upload_speed, true) + " | ↓ " + formatBytes(node.download_speed, true) },
    {
      label: "总流量",
      icon: Gauge,
      value: node.traffic_used === undefined
        ? ""
        : formatBytes(node.traffic_used) + (node.traffic_limit ? " / " + formatBytes(node.traffic_limit) : " (不限额)"),
    },
    { label: "运行时间", icon: Clock3, value: node.agent_started && node.online ? durationSince(node.agent_started) : "" },
    { label: "最近上报", icon: Clock3, value: node.last_report ? new Date(node.last_report).toLocaleString("zh-CN") : "" },
  ].filter(({ value }) => value);

  if (!facts.length) return null;
  return <section className="monitoring-surface monitoring-overview" aria-labelledby="monitoring-overview-title">
    <h2 id="monitoring-overview-title">详细信息</h2>
    <dl>{facts.map(({ label, icon: Icon, value }) => <div key={label}>
      <dt><Icon size={13} aria-hidden="true" />{label}</dt>
      <dd>{value}</dd>
    </div>)}</dl>
  </section>;
}

export function MonitoringDetailPage({
  nodeKey,
  backHref,
  onBack,
  initialNode = null,
  isPublic = false,
  theme,
}: {
  nodeKey: string;
  backHref: string;
  onBack?: () => void;
  initialNode?: MonitoringNodeDetail | null;
  isPublic?: boolean;
  theme?: string;
}) {
  const endpoint = isPublic ? "/api/public/probe-monitoring" : "/api/admin/plugins/monitoring";
  const [range, setRange] = useState<TimeWindow>("15m");
  const [mode, setMode] = useState<ChartMode>("performance");
  const [customOpen, setCustomOpen] = useState(false);
  const [customStart, setCustomStart] = useState(() => localDateInput(new Date(Date.now() - 3600_000)));
  const [customEnd, setCustomEnd] = useState(() => localDateInput(new Date()));
  const [custom, setCustom] = useState<{ from: number; to: number } | null>(null);
  const [customError, setCustomError] = useState("");
  const [history, setHistory] = useState<History | null>(null);
  const [summary, setSummary] = useState<MonitoringNodeDetail | null>(initialNode);
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable" | "error">("loading");
  const [revision, setRevision] = useState(0);
  const [height, setHeight] = useState(320);
  const [separateCharts, setSeparateCharts] = useState(true);
  const [documentTheme, setDocumentTheme] = useState(() => document.documentElement.dataset.theme);
  const [styleTheme, setStyleTheme] = useState(() => document.documentElement.dataset.styleTheme || "");
  const iframe = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (initialNode && !summary) setSummary(initialNode);
  }, [initialNode, summary]);

  useEffect(() => {
    const observer = new MutationObserver(() => {
      if (!theme) setDocumentTheme(document.documentElement.dataset.theme);
      setStyleTheme(document.documentElement.dataset.styleTheme || "");
    });
    observer.observe(document.documentElement, { attributeFilter: ["data-theme", "data-style-theme"] });
    return () => observer.disconnect();
  }, [theme]);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ node: nodeKey, range, detail: "1" });
    if (range === "custom" && custom) {
      params.set("from", String(custom.from));
      params.set("to", String(custom.to));
    }
    async function load() {
      try {
        const result = await request<History>(endpoint + "?" + params, isPublic, controller.signal);
        if (controller.signal.aborted) return;
        setHistory(result);
        setSummary(result.node);
        setStatus("ready");
      } catch (error) {
        if (controller.signal.aborted) return;
        setHistory(null);
        if (error instanceof ApiError && error.status === 404) {
          setSummary(null);
          setStatus("unavailable");
        } else {
          setStatus("error");
        }
      }
    }
    void load();
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, 30_000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [endpoint, isPublic, nodeKey, range, custom, revision]);

  useEffect(() => {
    function resize(event: MessageEvent) {
      if (event.source !== iframe.current?.contentWindow || event.origin !== "null" ||
          event.data?.kind !== "relaydock-monitoring:resize" || !Number.isFinite(event.data.height)) return;
      setHeight(Math.min(1900, Math.max(120, Math.ceil(event.data.height) + 6)));
      if (typeof event.data.detail === "boolean") setSeparateCharts(event.data.detail);
    }
    window.addEventListener("message", resize);
    return () => window.removeEventListener("message", resize);
  }, []);

  function sendHistory() {
    const data = history && {
      points: history.points,
      ping_tasks: history.ping_tasks,
      ping_points: history.ping_points,
      step: history.step,
      from: history.from,
      to: history.to,
      visible: history.visible,
    };
    iframe.current?.contentWindow?.postMessage({
      kind: "relaydock-monitoring:history",
      history: data,
      node: summary,
      mode,
      theme: theme ?? documentTheme,
      glass: isPublic,
      font: styleTheme === "flat" ? "serif" : "sans",
    }, "*");
  }

  useEffect(() => {
    sendHistory();
  }, [history, summary, mode, theme, documentTheme, isPublic, styleTheme]);

  function selectRange(next: TimeWindow) {
    setCustomOpen(next === "custom");
    if (next !== "custom" && next !== range) {
      setHistory(null);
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
    setHistory(null);
    setCustom({ from, to });
    setRange("custom");
    setCustomOpen(false);
  }

  return <div className="monitoring-detail">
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
        {summary?.country_code ? <CountryFlag countryCode={summary.country_code} fallbackSize={20} /> : <Server size={19} aria-hidden="true" />}
        <h1>{summary?.name || "节点监控"}</h1>
        {summary ? <span className={"monitoring-status " + (summary.online ? "is-online" : "is-offline")}>
          <i />{summary.online ? "在线" : "离线"}
        </span> : null}
      </div>
    </header>

    {summary ? <MonitorOverview node={summary} /> : null}
    {status === "loading" ? <p className="monitoring-surface monitoring-message" role="status">正在读取节点监控…</p> : null}
    {status === "unavailable" ? <p className="monitoring-surface monitoring-message" role="status">此节点的监控详情当前不可用。</p> : null}
    {status === "error" ? <p className="monitoring-surface monitoring-message" role="alert">
      监控数据读取失败。 <button type="button" onClick={() => setRevision((n) => n + 1)}>重试</button>
    </p> : null}
    {status === "ready" ? <>
      <div className="monitoring-toolbar-bar">
        {separateCharts ? <div className="monitoring-surface monitoring-segment" role="group" aria-label="图表类型">
          <button type="button" aria-pressed={mode === "performance"} onClick={() => setMode("performance")}>负载</button>
          <button type="button" aria-pressed={mode === "latency"} onClick={() => setMode("latency")}>延迟</button>
        </div> : null}
        <div className="monitoring-surface monitoring-toolbar-controls">
          <div className="monitoring-segment monitoring-ranges" role="group" aria-label="时间范围">
            {windows.map(({ value, label }) => <button key={value} type="button"
              aria-pressed={range === value || (value === "custom" && customOpen)} onClick={() => selectRange(value)}>{label}</button>)}
          </div>
          <button type="button" className="monitoring-refresh" title="刷新图表" aria-label="刷新图表"
            onClick={() => setRevision((n) => n + 1)}><RefreshCw size={14} /></button>
        </div>
        {customOpen ? <form className="monitoring-surface monitoring-custom" onSubmit={applyCustom}>
          <label>开始时间<input type="datetime-local" value={customStart} required onChange={(e) => setCustomStart(e.target.value)} /></label>
          <label>结束时间<input type="datetime-local" value={customEnd} required onChange={(e) => setCustomEnd(e.target.value)} /></label>
          <button type="submit">应用时间范围</button>
          {customError ? <span role="alert">{customError}</span> : null}
        </form> : null}
      </div>
      <iframe
        title="延迟与性能历史图表"
        src="/api/plugins/monitoring/renderer"
        sandbox="allow-scripts"
        scrolling="no"
        referrerPolicy="no-referrer"
        ref={iframe}
        onLoad={sendHistory}
        className="monitoring-panel-frame"
        style={{ "--chart-height": height + "px" } as CSSProperties}
      />
    </> : null}
  </div>;
}
