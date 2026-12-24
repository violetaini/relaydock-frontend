import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, Check, Clapperboard, Clock, Eye, RefreshCw, Save, Search, X } from "lucide-react";
import { api } from "./api";
import { Button, EmptyState, ErrorState, Spinner, Surface, Toggle } from "./ui";
import { CountryFlag } from "./country-flag";
import {
  STREAMING_SERVICE_ORDER,
  StreamingServiceIcon,
  resolveStreamingRegion,
  streamingServiceNames,
  streamingServiceShortNames,
} from "./streaming-icons";
import "./streaming-panel.css";

export { streamingServiceNames };

export type StreamingStackMode = "dual" | "ipv4" | "ipv6";

export interface StreamingConfig {
  enabled: boolean;
  interval_sec: number;
  stack_mode?: StreamingStackMode;
  services: string[];
  public_services?: string[];
  server_ids: number[];
  public: boolean;
}

export interface StreamingResult {
  server_id: number;
  service: string;
  stack: string;
  // "unsupported": the platform endpoint has no AAAA record (no IPv6), e.g.
  // TikTok / Prime Video / Bilibili on IPv6. It is neither blocked nor an
  // error and is excluded from the unlocked-count denominator.
  status: "unlocked" | "originals" | "blocked" | "error" | "unsupported";
  region?: string;
  detail?: string;
  at: number;
}

interface StreamingResponse {
  config: StreamingConfig;
  services: string[];
  servers: { id: number; name: string; country_code?: string }[];
  latest: StreamingResult[];
}

type StackView = "both" | "ipv4" | "ipv6";

function resultKey(serverId: number, service: string, stack: string) {
  return `${serverId}:${service}:${stack}`;
}

function isUnsupported(result?: StreamingResult): boolean {
  return result?.status === "unsupported";
}

/** A real probe outcome (unlocked / originals / blocked), not error/unsupported/missing. */
function hasOutcome(result?: StreamingResult): boolean {
  return Boolean(result && result.status !== "error" && result.status !== "unsupported");
}

/**
 * Whether a service counts toward the unlocked denominator in this view.
 * Unsupported (no IPv6) never counts on its own stack; in the dual view it
 * only drops out when no stack produced a testable result — if the other
 * stack errored, that failure still counts.
 */
function countsTowardTotal(
  v4: StreamingResult | undefined,
  v6: StreamingResult | undefined,
  view: StackView,
): boolean {
  if (view === "ipv4") return !isUnsupported(v4);
  if (view === "ipv6") return !isUnsupported(v6);
  const present = [v4, v6].filter((item): item is StreamingResult => Boolean(item));
  return !(present.length > 0 && present.every((item) => isUnsupported(item)));
}

function StatusPill({
  result,
  stackTag,
  extraTitle,
}: {
  result?: StreamingResult;
  stackTag?: "v4" | "v6" | "4·6";
  extraTitle?: string;
}) {
  if (!result || result.status === "error") {
    const title = result
      ? [
          stackTag ? (stackTag === "4·6" ? "IPv4 & IPv6" : stackTag.toUpperCase()) : "",
          result.detail || "该栈无出口或请求失败",
          result.at ? new Date(result.at * 1000).toLocaleString("zh-CN") : "",
        ]
          .filter(Boolean)
          .join(" · ")
      : "暂无检测记录";
    return (
      <span className="streaming-pill is-unavailable" title={title}>
        {stackTag ? <em className="streaming-stack-tag">{stackTag}</em> : null}
        <span className="streaming-dash">—</span>
      </span>
    );
  }

  if (result.status === "unsupported") {
    const title = [
      "IPv6",
      "无 IPv6（该平台端点无 AAAA 记录，不计入解锁分母）",
      extraTitle,
      result.detail,
      result.at ? new Date(result.at * 1000).toLocaleString("zh-CN") : "",
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <span className="streaming-pill is-unsupported" title={title}>
        <span className="streaming-unsupported-text">无 IPv6</span>
      </span>
    );
  }

  const timeText = result.at ? new Date(result.at * 1000).toLocaleString("zh-CN") : "";
  // Do NOT fall back to server.country_code — proxy/DNS-unlock nodes may exit in a different region.
  const resolved = resolveStreamingRegion(result.region);
  const stackLabel = stackTag === "4·6" ? "IPv4 & IPv6" : stackTag?.toUpperCase();

  if (result.status === "unlocked" || result.status === "originals") {
    const isOrig = result.status === "originals";
    const statusText = isOrig
      ? `仅自制剧 (${resolved.label})`
      : `完全解锁 (${resolved.label})`;
    const title = [
      stackLabel,
      statusText,
      extraTitle,
      result.detail,
      timeText,
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <span className={`streaming-pill ${isOrig ? "is-originals" : "is-unlocked"}`} title={title}>
        {resolved.countryCode ? (
          <CountryFlag countryCode={resolved.countryCode} fallbackSize={13} />
        ) : (
          <Check size={12} className="streaming-status-icon" />
        )}
        <span className="streaming-region-text">{isOrig ? (resolved.countryCode ?? "自制") : resolved.label}</span>
        {stackTag ? <em className="streaming-stack-tag">{stackTag}</em> : null}
      </span>
    );
  }

  const blockedRegion = result.region ? resolveStreamingRegion(result.region) : null;
  const blockedLabel = blockedRegion?.label || "封锁";
  const title = [stackLabel, `封锁 (${blockedLabel})`, extraTitle, result.detail, timeText]
    .filter(Boolean)
    .join(" · ");
  return (
    <span className="streaming-pill is-blocked" title={title}>
      {blockedRegion?.countryCode ? (
        <CountryFlag countryCode={blockedRegion.countryCode} fallbackSize={13} />
      ) : (
        <X size={11} className="streaming-status-icon" />
      )}
      <span className="streaming-region-text">{blockedLabel}</span>
      {stackTag ? <em className="streaming-stack-tag">{stackTag}</em> : null}
    </span>
  );
}

function CombinedStatusCell({
  v4,
  v6,
  stackView,
}: {
  v4?: StreamingResult;
  v6?: StreamingResult;
  stackView: StackView;
}) {
  if (stackView === "ipv4") {
    return (
      <div className="streaming-stack-pair is-single">
        <StatusPill result={v4} />
      </div>
    );
  }
  if (stackView === "ipv6") {
    return (
      <div className="streaming-stack-pair is-single">
        <StatusPill result={v6} />
      </div>
    );
  }

  const hasV4 = hasOutcome(v4);
  const hasV6 = hasOutcome(v6);

  if (!hasV4 && !hasV6) {
    // Prefer the explicit 无 IPv6 over a bare — when one stack is unsupported.
    const unsupported = isUnsupported(v6) ? v6 : isUnsupported(v4) ? v4 : undefined;
    return (
      <div className="streaming-stack-pair is-single">
        <StatusPill result={unsupported ?? v4 ?? v6} />
      </div>
    );
  }
  if (hasV4 && !hasV6) {
    if (isUnsupported(v6)) {
      return (
        <div className="streaming-stack-pair">
          <StatusPill result={v4} stackTag="v4" />
          <StatusPill result={v6} />
        </div>
      );
    }
    return (
      <div className="streaming-stack-pair is-single">
        <StatusPill result={v4} stackTag="v4" />
      </div>
    );
  }
  if (!hasV4 && hasV6) {
    if (isUnsupported(v4)) {
      return (
        <div className="streaming-stack-pair">
          <StatusPill result={v4} />
          <StatusPill result={v6} stackTag="v6" />
        </div>
      );
    }
    return (
      <div className="streaming-stack-pair is-single">
        <StatusPill result={v6} stackTag="v6" />
      </div>
    );
  }

  const v4Resolved = resolveStreamingRegion(v4!.region);
  const v6Resolved = resolveStreamingRegion(v6!.region);
  const sameOutcome =
    v4!.status === v6!.status &&
    v4Resolved.label === v6Resolved.label &&
    v4Resolved.countryCode === v6Resolved.countryCode;

  if (sameOutcome) {
    return (
      <div className="streaming-stack-pair is-single">
        <StatusPill result={v4} stackTag="4·6" />
      </div>
    );
  }

  return (
    <div className="streaming-stack-pair">
      <StatusPill result={v4} stackTag="v4" />
      <StatusPill result={v6} stackTag="v6" />
    </div>
  );
}

export function StreamingPanel() {
  const [data, setData] = useState<StreamingResponse | null>(null);
  const [config, setConfig] = useState<StreamingConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [stackView, setStackView] = useState<StackView>("both");
  const [query, setQuery] = useState("");
  const matrixWrapRef = useRef<HTMLDivElement>(null);
  const dragStateRef = useRef<{ active: boolean; startX: number; scrollLeft: number; moved: boolean }>({
    active: false,
    startX: 0,
    scrollLeft: 0,
    moved: false,
  });
  const [isDraggingMatrix, setIsDraggingMatrix] = useState(false);

  const handleMatrixPointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    const el = matrixWrapRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    dragStateRef.current = { active: true, startX: event.clientX, scrollLeft: el.scrollLeft, moved: false };
    setIsDraggingMatrix(true);
    try { el.setPointerCapture(event.pointerId); } catch { /* ignore */ }
  }, []);

  const handleMatrixPointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag.active) return;
    const el = matrixWrapRef.current;
    if (!el) return;
    const dx = event.clientX - drag.startX;
    if (Math.abs(dx) > 4) drag.moved = true;
    el.scrollLeft = drag.scrollLeft - dx;
  }, []);

  const handleMatrixPointerEnd = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag.active) return;
    drag.active = false;
    setIsDraggingMatrix(false);
    const el = matrixWrapRef.current;
    if (el) {
      try {
        if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId);
      } catch { /* ignore */ }
    }
  }, []);

  const handleMatrixClickCapture = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (dragStateRef.current.moved) {
      event.preventDefault();
      event.stopPropagation();
      dragStateRef.current.moved = false;
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const resp = await api.get<StreamingResponse>("/api/admin/streaming", { skipCache: true });
      const stackMode: StreamingStackMode =
        resp.config.stack_mode === "ipv4" || resp.config.stack_mode === "ipv6"
          ? resp.config.stack_mode
          : "dual";
      setData(resp);
      setConfig({
        ...resp.config,
        stack_mode: stackMode,
        public_services: resp.config.public_services ?? resp.services,
      });
      setStackView(stackMode === "dual" ? "both" : stackMode);
    } catch {
      setError("流媒体监测数据加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const latestMap = useMemo(() => {
    const map = new Map<string, StreamingResult>();
    for (const item of data?.latest ?? []) map.set(resultKey(item.server_id, item.service, item.stack), item);
    return map;
  }, [data]);

  const orderedAllServices = useMemo(() => {
    const rank = new Map<string, number>(STREAMING_SERVICE_ORDER.map((s, i) => [s, i]));
    return [...(data?.services ?? [])].sort((a, b) => (rank.get(a) ?? 99) - (rank.get(b) ?? 99));
  }, [data?.services]);

  const activeServices = useMemo(() => {
    const selected = new Set(config?.services ?? []);
    return orderedAllServices.filter((s) => selected.has(s));
  }, [config?.services, orderedAllServices]);

  const lastCheckedLabel = useMemo(() => {
    let maxAt = 0;
    for (const item of data?.latest ?? []) {
      if (item.at > maxAt) maxAt = item.at;
    }
    if (!maxAt) return "";
    const dt = new Date(maxAt * 1000);
    return `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
  }, [data?.latest]);

  const filteredServers = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = data?.servers ?? [];
    if (!q) return list;
    return list.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.country_code && s.country_code.toLowerCase().includes(q)),
    );
  }, [data?.servers, query]);

  async function save() {
    if (!config) return;
    setSaving(true);
    setError("");
    try {
      const resp = await api.put<{ config: StreamingConfig }>("/api/admin/streaming", config);
      setConfig(resp.config);
      await load();
    } catch {
      setError("保存失败，请重试");
    } finally {
      setSaving(false);
    }
  }

  if (loading && !data) {
    return (
      <Surface className="streaming-panel-loading">
        <Spinner label="正在加载流媒体监测数据" />
      </Surface>
    );
  }
  if (error && !data) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!data || !config) return null;

  const toggleService = (service: string) =>
    setConfig((prev) =>
      prev
        ? {
            ...prev,
            services: prev.services.includes(service)
              ? prev.services.filter((s) => s !== service)
              : [...prev.services, service],
          }
        : prev,
    );

  const publicServices = config.public_services ?? orderedAllServices;

  const togglePublicService = (service: string) =>
    setConfig((prev) => {
      if (!prev) return prev;
      const current = prev.public_services ?? orderedAllServices;
      return {
        ...prev,
        public_services: current.includes(service)
          ? current.filter((s) => s !== service)
          : [...current, service],
      };
    });

  const setAllPublicServices = (enabled: boolean) =>
    setConfig((prev) =>
      prev
        ? {
            ...prev,
            public_services: enabled ? [...orderedAllServices] : [],
          }
        : prev,
    );

  const countForServer = (serverId: number) => {
    let unlocked = 0;
    let total = 0;
    for (const service of activeServices) {
      const v4 = latestMap.get(resultKey(serverId, service, "ipv4"));
      const v6 = latestMap.get(resultKey(serverId, service, "ipv6"));
      if (!countsTowardTotal(v4, v6, stackView)) continue;
      total++;
      const isOk = (item?: StreamingResult) =>
        item?.status === "unlocked" || item?.status === "originals";
      const ok =
        stackView === "ipv4"
          ? isOk(v4)
          : stackView === "ipv6"
            ? isOk(v6)
            : isOk(v4) || isOk(v6);
      if (ok) unlocked++;
    }
    return { unlocked, total };
  };

  return (
    <div className="streaming-panel">
      <Surface className="streaming-toolbar">
        <div className="streaming-toolbar-top">
          <div className="streaming-toolbar-heading">
            <span className="streaming-toolbar-icon" aria-hidden="true">
              <Clapperboard size={17} />
            </span>
            <div>
              <strong>流媒体解锁监测</strong>
              <small>
                已选 {activeServices.length} / {orderedAllServices.length} 项平台
                {lastCheckedLabel ? ` · 最近上报 ${lastCheckedLabel}` : ""}
              </small>
            </div>
          </div>

          <div className="streaming-toolbar-controls">
            <Toggle
              checked={config.enabled}
              onChange={(enabled) => setConfig({ ...config, enabled })}
              label="启用监测"
            />
            <Toggle
              checked={config.public}
              onChange={(value) => setConfig({ ...config, public: value })}
              label="公开页展示"
            />
            <div className="streaming-stack-switch" role="group" aria-label="检测协议栈">
              {(
                [
                  ["dual", "双栈"],
                  ["ipv4", "仅 IPv4"],
                  ["ipv6", "仅 IPv6"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={(config.stack_mode || "dual") === value ? "is-active" : ""}
                  aria-pressed={(config.stack_mode || "dual") === value}
                  onClick={() => {
                    setConfig({ ...config, stack_mode: value });
                    setStackView(value === "dual" ? "both" : value);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="streaming-interval" title="检测间隔（分钟）">
              <Clock size={13} aria-hidden="true" />
              <span>间隔</span>
              <input
                type="number"
                min={15}
                max={1440}
                value={Math.round(config.interval_sec / 60)}
                onChange={(event) =>
                  setConfig({
                    ...config,
                    interval_sec: Math.max(15, Number(event.target.value) || 60) * 60,
                  })
                }
              />
              <span>分钟</span>
            </label>
          </div>

          <div className="streaming-toolbar-actions">
            <Button variant="secondary" onClick={() => void load()} disabled={loading}>
              <RefreshCw size={14} className={loading ? "streaming-spin" : ""} />
              刷新
            </Button>
            <Button onClick={() => void save()} disabled={saving}>
              <Save size={14} />
              {saving ? "保存中…" : "保存并下发"}
            </Button>
          </div>
        </div>

        <div className="streaming-section-block">
          <div className="streaming-section-head">
            <span className="streaming-section-title">
              <Activity size={13} aria-hidden="true" />
              <span>监测平台</span>
              <small>{activeServices.length} / {orderedAllServices.length}</small>
            </span>
          </div>
          <div className="streaming-services" role="group" aria-label="监测平台选择">
            {orderedAllServices.map((service) => {
              const on = config.services.includes(service);
              return (
                <button
                  key={service}
                  type="button"
                  title={streamingServiceNames[service] ?? service}
                  aria-pressed={on}
                  className={`streaming-service-chip${on ? " is-on" : ""}`}
                  onClick={() => toggleService(service)}
                >
                  <StreamingServiceIcon service={service} size={16} />
                  <span>{streamingServiceNames[service] ?? service}</span>
                  {on ? <Check size={12} className="streaming-chip-check" /> : null}
                </button>
              );
            })}
          </div>
        </div>

        <div className={`streaming-section-block is-public-section${config.public ? "" : " is-dimmed"}`}>
          <div className="streaming-section-head">
            <span className="streaming-section-title">
              <Eye size={13} aria-hidden="true" />
              <span>公开页展示</span>
              <small>{publicServices.filter((s) => orderedAllServices.includes(s)).length} / {orderedAllServices.length}</small>
              {!config.public ? <em>公开页已关闭</em> : null}
            </span>
            <div className="streaming-section-actions">
              <button type="button" onClick={() => setAllPublicServices(true)}>全选</button>
              <button type="button" onClick={() => setAllPublicServices(false)}>清空</button>
            </div>
          </div>
          <div className="streaming-services" role="group" aria-label="公开页展示平台选择">
            {orderedAllServices.map((service) => {
              const on = publicServices.includes(service);
              return (
                <button
                  key={`pub-${service}`}
                  type="button"
                  title={`${streamingServiceNames[service] ?? service}${on ? "（公开页显示）" : "（仅后台显示）"}`}
                  aria-pressed={on}
                  className={`streaming-service-chip streaming-public-chip${on ? " is-on" : ""}`}
                  onClick={() => togglePublicService(service)}
                >
                  <StreamingServiceIcon service={service} size={16} />
                  <span>{streamingServiceNames[service] ?? service}</span>
                  {on ? <Check size={12} className="streaming-chip-check" /> : null}
                </button>
              );
            })}
          </div>
        </div>
        {error ? <p className="streaming-error">{error}</p> : null}
      </Surface>

      <Surface className="streaming-matrix-card">
        <div className="streaming-matrix-bar">
          <div className="streaming-matrix-bar-left">
            <h3>解锁矩阵</h3>
            <span className="streaming-matrix-count">{filteredServers.length} 台服务器</span>
          </div>
          <div className="streaming-matrix-bar-right">
            <div className="streaming-stack-switch" role="group" aria-label="协议栈视图">
              {(
                [
                  ["both", "双栈"],
                  ["ipv4", "仅 IPv4"],
                  ["ipv6", "仅 IPv6"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={stackView === value ? "is-active" : ""}
                  aria-pressed={stackView === value}
                  onClick={() => setStackView(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="streaming-search">
              <Search size={14} aria-hidden="true" />
              <input
                type="text"
                aria-label="筛选服务器"
                placeholder="筛选服务器..."
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              {query ? (
                <button type="button" aria-label="清除搜索" onClick={() => setQuery("")}>
                  <X size={12} />
                </button>
              ) : null}
            </label>
          </div>
        </div>

        {data.latest.length === 0 ? (
          <EmptyState
            icon={<Clapperboard size={24} />}
            title="暂无检测结果"
            description={config.enabled ? "Agent 收到配置后会跑第一轮，稍后刷新查看。" : "开启上方开关并保存后开始检测。"}
          />
        ) : activeServices.length === 0 ? (
          <EmptyState
            icon={<Clapperboard size={24} />}
            title="未选择任何流媒体平台"
            description="请在上方至少选择一个平台并点击「保存并下发」。"
          />
        ) : (
          <div
            ref={matrixWrapRef}
            className={`streaming-matrix-wrap${isDraggingMatrix ? " is-dragging" : ""}`}
            onPointerDown={handleMatrixPointerDown}
            onPointerMove={handleMatrixPointerMove}
            onPointerUp={handleMatrixPointerEnd}
            onPointerCancel={handleMatrixPointerEnd}
            onClickCapture={handleMatrixClickCapture}
          >
            <table className="streaming-matrix">
              <thead>
                <tr>
                  <th className="is-sticky-col">服务器</th>
                  {activeServices.map((service) => (
                    <th key={service} title={streamingServiceNames[service] ?? service}>
                      <div className="streaming-th-service">
                        <StreamingServiceIcon service={service} size={18} />
                        <span>{streamingServiceShortNames[service] ?? service}</span>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredServers.map((server) => {
                  const { unlocked: unlockedCount, total: totalCount } = countForServer(server.id);
                  const excludedCount = activeServices.length - totalCount;
                  const ratio = totalCount ? unlockedCount / totalCount : 0;
                  const scoreTone = ratio >= 0.7 ? "is-high" : ratio >= 0.4 ? "is-mid" : "is-low";
                  return (
                    <tr key={server.id}>
                      <td className="streaming-server-cell is-sticky-col">
                        <div className="streaming-server-identity">
                          <CountryFlag countryCode={server.country_code} fallbackSize={16} />
                          <span className="streaming-server-title" title={server.name}>
                            {server.name}
                          </span>
                          <span
                            className={`streaming-score-badge ${scoreTone}`}
                            title={`已解锁 ${unlockedCount} / ${totalCount} 项${excludedCount > 0 ? `（${excludedCount} 项无 IPv6 不计入）` : ""}`}
                          >
                            {unlockedCount}/{totalCount}
                          </span>
                        </div>
                      </td>
                      {activeServices.map((service) => {
                        const v4 = latestMap.get(resultKey(server.id, service, "ipv4"));
                        const v6 = latestMap.get(resultKey(server.id, service, "ipv6"));
                        return (
                          <td key={service}>
                            <CombinedStatusCell
                              v4={v4}
                              v6={v6}
                              stackView={stackView}
                            />
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <footer className="streaming-legend">
          <span className="streaming-legend-item">
            <i className="streaming-dot is-unlocked" />
            绿底 = 完全解锁（双栈一致时合并，4·6 表示双栈）
          </span>
          <span className="streaming-legend-item">
            <i className="streaming-dot is-originals" />
            黄底 = 仅自制剧（如 Netflix 自制）
          </span>
          <span className="streaming-legend-item">
            <i className="streaming-dot is-blocked" />
            红底 ✕ = 平台封锁
          </span>
          <span className="streaming-legend-item">
            <i className="streaming-dot is-unsupported" />
            灰底「无 IPv6」= 平台端点无 AAAA 记录，不计入解锁分母
          </span>
          <span className="streaming-legend-item">
            <i className="streaming-dot is-muted" />
            「—」= 暂不可用或无检测结果（悬停查看详情）
          </span>
        </footer>
      </Surface>
    </div>
  );
}
