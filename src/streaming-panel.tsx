import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Clapperboard, Clock, RefreshCw, Save, Search, X } from "lucide-react";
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

export interface StreamingConfig {
  enabled: boolean;
  interval_sec: number;
  services: string[];
  server_ids: number[];
  public: boolean;
}

export interface StreamingResult {
  server_id: number;
  service: string;
  stack: string;
  status: "unlocked" | "blocked" | "error";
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

function StatusPill({
  result,
  stackTag,
  fallbackCountryCode,
  extraTitle,
}: {
  result?: StreamingResult;
  stackTag?: "v4" | "v6" | "4·6";
  fallbackCountryCode?: string;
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

  const timeText = result.at ? new Date(result.at * 1000).toLocaleString("zh-CN") : "";
  const resolved = resolveStreamingRegion(result.region, fallbackCountryCode);
  const stackLabel = stackTag === "4·6" ? "IPv4 & IPv6" : stackTag?.toUpperCase();

  if (result.status === "unlocked") {
    const title = [
      stackLabel,
      `已解锁 (${resolved.label})`,
      extraTitle,
      result.detail,
      timeText,
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <span className="streaming-pill is-unlocked" title={title}>
        {resolved.countryCode ? (
          <CountryFlag countryCode={resolved.countryCode} fallbackSize={13} />
        ) : (
          <Check size={12} className="streaming-status-icon" />
        )}
        <span className="streaming-region-text">{resolved.label}</span>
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
      <X size={11} className="streaming-status-icon" />
      <span className="streaming-region-text">{blockedLabel}</span>
      {stackTag ? <em className="streaming-stack-tag">{stackTag}</em> : null}
    </span>
  );
}

function CombinedStatusCell({
  v4,
  v6,
  stackView,
  fallbackCountryCode,
}: {
  v4?: StreamingResult;
  v6?: StreamingResult;
  stackView: StackView;
  fallbackCountryCode?: string;
}) {
  if (stackView === "ipv4") {
    return (
      <div className="streaming-stack-pair is-single">
        <StatusPill result={v4} fallbackCountryCode={fallbackCountryCode} />
      </div>
    );
  }
  if (stackView === "ipv6") {
    return (
      <div className="streaming-stack-pair is-single">
        <StatusPill result={v6} fallbackCountryCode={fallbackCountryCode} />
      </div>
    );
  }

  const hasV4 = Boolean(v4 && v4.status !== "error");
  const hasV6 = Boolean(v6 && v6.status !== "error");

  if (!hasV4 && !hasV6) {
    return (
      <div className="streaming-stack-pair is-single">
        <StatusPill result={v4 ?? v6} fallbackCountryCode={fallbackCountryCode} />
      </div>
    );
  }
  if (hasV4 && !hasV6) {
    return (
      <div className="streaming-stack-pair is-single">
        <StatusPill result={v4} stackTag="v4" fallbackCountryCode={fallbackCountryCode} />
      </div>
    );
  }
  if (!hasV4 && hasV6) {
    return (
      <div className="streaming-stack-pair is-single">
        <StatusPill result={v6} stackTag="v6" fallbackCountryCode={fallbackCountryCode} />
      </div>
    );
  }

  // Both stacks have meaningful outcomes: merge into ONE pill/flag when they agree.
  const v4Resolved = resolveStreamingRegion(v4!.region, fallbackCountryCode);
  const v6Resolved = resolveStreamingRegion(v6!.region, fallbackCountryCode);
  const sameOutcome =
    v4!.status === v6!.status &&
    (v4!.status === "unlocked"
      ? v4Resolved.label === v6Resolved.label && v4Resolved.countryCode === v6Resolved.countryCode
      : (v4!.region || "").trim().toUpperCase() === (v6!.region || "").trim().toUpperCase());

  if (sameOutcome) {
    return (
      <div className="streaming-stack-pair is-single">
        <StatusPill result={v4} stackTag="4·6" fallbackCountryCode={fallbackCountryCode} />
      </div>
    );
  }

  return (
    <div className="streaming-stack-pair">
      <StatusPill result={v4} stackTag="v4" fallbackCountryCode={fallbackCountryCode} />
      <StatusPill result={v6} stackTag="v6" fallbackCountryCode={fallbackCountryCode} />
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

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const resp = await api.get<StreamingResponse>("/api/admin/streaming", { skipCache: true });
      setData(resp);
      setConfig(resp.config);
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

  const countUnlockedForServer = (serverId: number) => {
    let unlocked = 0;
    for (const service of activeServices) {
      const v4 = latestMap.get(resultKey(serverId, service, "ipv4"));
      const v6 = latestMap.get(resultKey(serverId, service, "ipv6"));
      const ok =
        stackView === "ipv4"
          ? v4?.status === "unlocked"
          : stackView === "ipv6"
            ? v6?.status === "unlocked"
            : v4?.status === "unlocked" || v6?.status === "unlocked";
      if (ok) unlocked++;
    }
    return unlocked;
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
          <div className="streaming-matrix-wrap">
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
                  const unlockedCount = countUnlockedForServer(server.id);
                  const ratio = activeServices.length ? unlockedCount / activeServices.length : 0;
                  const scoreTone = ratio >= 0.7 ? "is-high" : ratio >= 0.4 ? "is-mid" : "is-low";
                  return (
                    <tr key={server.id}>
                      <td className="streaming-server-cell is-sticky-col">
                        <div className="streaming-server-identity">
                          <CountryFlag countryCode={server.country_code} fallbackSize={16} />
                          <span className="streaming-server-title" title={server.name}>
                            {server.name}
                          </span>
                          <span className={`streaming-score-badge ${scoreTone}`} title={`已解锁 ${unlockedCount} / ${activeServices.length} 项`}>
                            {unlockedCount}/{activeServices.length}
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
                              fallbackCountryCode={server.country_code}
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
            绿底国旗 = 已解锁（双栈一致时自动合并为单枚，4·6 表示双栈）
          </span>
          <span className="streaming-legend-item">
            <i className="streaming-dot is-blocked" />
            红底 ✕ = 平台封锁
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
