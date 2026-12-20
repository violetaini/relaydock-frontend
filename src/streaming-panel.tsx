import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Clapperboard, RefreshCw, Save, X } from "lucide-react";
import { api } from "./api";
import { Badge, Button, EmptyState, ErrorState, Spinner, Surface, Toggle } from "./ui";
import { CountryFlag } from "./country-flag";
import { StreamingServiceIcon } from "./streaming-icons";
import "./streaming-panel.css";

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

export const streamingServiceNames: Record<string, string> = {
  netflix: "Netflix",
  disney: "Disney+",
  youtube: "YouTube",
  chatgpt: "ChatGPT",
  spotify: "Spotify",
  tiktok: "TikTok",
  max: "HBO Max",
  primevideo: "Prime Video",
  appletv: "Apple TV+",
  bilibili: "Bilibili",
};

function resultKey(serverId: number, service: string, stack: string) {
  return `${serverId}:${service}:${stack}`;
}

function StatusCell({ result }: { result?: StreamingResult }) {
  if (!result) return <span className="streaming-cell is-empty">—</span>;
  const title = [result.detail, result.at ? new Date(result.at * 1000).toLocaleString() : ""].filter(Boolean).join(" · ");
  if (result.status === "unlocked") {
    return (
      <span className="streaming-cell is-unlocked" title={title}>
        <Check size={13} />
        {result.region || "解锁"}
      </span>
    );
  }
  if (result.status === "blocked") {
    return (
      <span className="streaming-cell is-blocked" title={title}>
        <X size={13} />
        {result.region || "封锁"}
      </span>
    );
  }
  return (
    <span className="streaming-cell is-error" title={title}>
      不可用
    </span>
  );
}

export function StreamingPanel() {
  const [data, setData] = useState<StreamingResponse | null>(null);
  const [config, setConfig] = useState<StreamingConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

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
      <Surface className="streaming-panel">
        <Spinner />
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

  return (
    <div className="streaming-panel">
      <Surface className="streaming-toolbar">
        <div className="streaming-toolbar-row">
          <span className="streaming-toolbar-title"><Clapperboard size={16} />流媒体解锁监测</span>
          <Toggle checked={config.enabled} onChange={(enabled) => setConfig({ ...config, enabled })} label="启用" />
          <label className="streaming-interval">
            间隔
            <input
              type="number" min={15} max={1440}
              value={Math.round(config.interval_sec / 60)}
              onChange={(event) => setConfig({ ...config, interval_sec: Math.max(15, Number(event.target.value) || 60) * 60 })}
            />
            分钟
          </label>
          <Toggle checked={config.public} onChange={(value) => setConfig({ ...config, public: value })} label="公开页显示" />
          <span className="streaming-toolbar-spacer" />
          <Button variant="secondary" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={15} />刷新
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            <Save size={15} />{saving ? "保存中…" : "保存并下发"}
          </Button>
        </div>
        <div className="streaming-services">
          {data.services.map((service) => (
            <button
              key={service} type="button" title={streamingServiceNames[service] ?? service}
              className={`streaming-service-chip${config.services.includes(service) ? " is-on" : ""}`}
              onClick={() => toggleService(service)}
            >
              <StreamingServiceIcon service={service} size={16} />
              <span>{streamingServiceNames[service] ?? service}</span>
            </button>
          ))}
        </div>
        {error ? <p className="streaming-error">{error}</p> : null}
      </Surface>

      <Surface className="streaming-matrix-card">
        {data.latest.length === 0 ? (
          <EmptyState
            icon={<Clapperboard size={24} />}
            title="暂无检测结果"
            description={config.enabled ? "Agent 收到配置后会跑第一轮，稍后刷新查看。" : "开启上方开关并保存后开始检测。"}
          />
        ) : (
          <div className="streaming-matrix-wrap">
            <table className="streaming-matrix">
              <thead>
                <tr>
                  <th>服务器</th>
                  {config.services.map((service) => (
                    <th key={service} title={streamingServiceNames[service] ?? service}>
                      <span className="streaming-th-icon"><StreamingServiceIcon service={service} size={20} /></span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.servers.map((server) => (
                  <tr key={server.id}>
                    <td className="streaming-server-name"><CountryFlag countryCode={server.country_code} />{server.name}</td>
                    {config.services.map((service) => (
                      <td key={service}>
                        <div className="streaming-stack-pair">
                          <StatusCell result={latestMap.get(resultKey(server.id, service, "ipv4"))} />
                          <StatusCell result={latestMap.get(resultKey(server.id, service, "ipv6"))} />
                        </div>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="streaming-legend">
              每格上为 IPv4、下为 IPv6；<Badge tone="good">地区</Badge> 解锁，
              <Badge tone="bad">封锁</Badge> 平台拒绝该 IP，「不可用」为该栈无出口或请求失败。
            </p>
          </div>
        )}
      </Surface>
    </div>
  );
}
