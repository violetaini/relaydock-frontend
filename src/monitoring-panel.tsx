import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Activity, RefreshCw } from "lucide-react";
import { ApiError, api } from "./api";
import "./monitoring-panel.css";

type Node = { key: string; name: string };
type History = {
  from: number;
  to: number;
  step: number;
  points: Record<string, number>[];
  visible: Record<string, boolean>;
};
type WindowSize = "1h" | "24h" | "7d";

const windows: { value: WindowSize; label: string }[] = [
  { value: "1h", label: "1 小时" },
  { value: "24h", label: "24 小时" },
  { value: "7d", label: "7 天" },
];

async function request<T>(path: string, isPublic: boolean, signal: AbortSignal): Promise<T> {
  if (!isPublic) return api.get<T>(path, { signal, skipCache: true });
  const response = await fetch(path, { credentials: "omit", signal, cache: "no-store" });
  if (!response.ok) throw new ApiError("无法读取监控数据", response.status);
  return response.json();
}

export default function MonitoringPanel({ isPublic = false, theme }: { isPublic?: boolean; theme?: string }) {
  const endpoint = isPublic ? "/api/public/probe-monitoring" : "/api/admin/plugins/monitoring";
  const [nodes, setNodes] = useState<Node[]>([]);
  const [node, setNode] = useState("");
  const [range, setRange] = useState<WindowSize>("1h");
  const [history, setHistory] = useState<History | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable" | "error">("loading");
  const [revision, setRevision] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [height, setHeight] = useState(180);
  const [documentTheme, setDocumentTheme] = useState(() => document.documentElement.dataset.theme);
  const iframe = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const observer = new MutationObserver(() => setDocumentTheme(document.documentElement.dataset.theme));
    observer.observe(document.documentElement, { attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    request<{ nodes: Node[] }>(endpoint, isPublic, controller.signal).then(({ nodes: items }) => {
      setNodes(items);
      setNode((selected) => items.some((item) => item.key === selected) ? selected : items[0]?.key ?? "");
      setStatus("ready");
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      setStatus(error instanceof ApiError && error.status === 404 ? "unavailable" : "error");
    });
    return () => controller.abort();
  }, [endpoint, isPublic, revision]);

  useEffect(() => {
    if (!node) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ node, range });
    async function load() {
      try {
        const result = await request<History>(endpoint + "?" + params, isPublic, controller.signal);
        setHistory(result);
        setStatus("ready");
      } catch (error) {
        if (controller.signal.aborted) return;
        setHistory(null);
        if (error instanceof ApiError && error.status === 404) {
          setNode("");
          setRevision((n) => n + 1);
          return;
        }
        setStatus("error");
      }
    }
    void load();
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, 60_000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [endpoint, isPublic, node, range, revision]);

  useEffect(() => {
    function resize(event: MessageEvent) {
      if (event.source !== iframe.current?.contentWindow || event.origin !== "null" ||
          event.data?.kind !== "relaydock-monitoring:resize" || !Number.isFinite(event.data.height)) return;
      setHeight(Math.min(1600, Math.max(55, event.data.height)));
    }
    window.addEventListener("message", resize);
    return () => window.removeEventListener("message", resize);
  }, []);

  useEffect(() => {
    if (loaded) iframe.current?.contentWindow?.postMessage({
      kind: "relaydock-monitoring:history", history, theme: theme ?? documentTheme,
    }, "*");
  }, [loaded, history, theme, documentTheme]);

  if (status === "unavailable" && isPublic) return null;
  return <section className="monitoring-panel" aria-label="延迟与性能监控">
    <header className="monitoring-panel-header">
      <div className="monitoring-panel-heading">
        <Activity size={21} aria-hidden="true" />
        <div>
          <h2>延迟与性能监控</h2>
          <p>每分钟采样 · 保留 7 天</p>
        </div>
      </div>
      {nodes.length > 0 ? <div className="monitoring-panel-controls">
        <select value={node} aria-label="监控节点" onChange={(event) => {
          setHistory(null);
          setNode(event.target.value);
        }}>
          {nodes.map((item) => <option key={item.key} value={item.key}>{item.name}</option>)}
        </select>
        <div className="monitoring-panel-ranges" role="group" aria-label="时间范围">
          {windows.map(({ value, label }) => <button key={value} type="button" aria-pressed={value === range}
            onClick={() => {
              if (range === value) return;
              setHistory(null);
              setRange(value);
            }}>{label}</button>)}
        </div>
        <button type="button" className="monitoring-panel-refresh" title="刷新图表" aria-label="刷新图表"
          onClick={() => setRevision((n) => n + 1)}><RefreshCw size={16} /></button>
      </div> : null}
    </header>
    {status === "loading" ? <p role="status">正在读取监控节点…</p> : null}
    {status === "error" ? <p role="alert">监控数据读取失败。 <button type="button" onClick={() => setRevision((n) => n + 1)}>重试</button></p> : null}
    {status === "unavailable" ? <p role="status">监控插件已关闭。</p> : null}
    {status === "ready" && !node ? <p role="status">暂无可监控的 Agent。</p> : null}
    {status === "ready" && node ? <iframe
      title="延迟与性能历史图表"
      src="/api/plugins/monitoring/renderer"
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      ref={iframe}
      onLoad={() => {
        iframe.current?.contentWindow?.postMessage({ kind: "relaydock-monitoring:history", history, theme: theme ?? documentTheme }, "*");
        setLoaded(true);
      }}
      className="monitoring-panel-frame"
      style={{ "--chart-height": height + "px" } as CSSProperties}
    /> : null}
  </section>;
}
