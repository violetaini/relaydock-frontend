import { useEffect, useState, type ReactNode } from "react";
import { Activity, ArrowRight, CalendarClock, ChevronDown, CircleAlert, Gauge, Layers3, Route, Server, ShieldAlert, Users } from "lucide-react";
import { api } from "./api";
import type { HomeNavigate } from "./home-navigation";
import type { RemoteServer } from "./types";
import { Badge, Button, Dialog, IconButton, Spinner, Surface, formatBytes } from "./ui";
import type { OverviewData, QuotaLayer } from "./user-overview";

export type HomeUser = { username: string; name: string; detail?: string; used?: number };
type AttentionKey = "renewal" | "exhausted" | "sync_issues";
export type AdminDirectory = {
  counts?: { total: number; active: number };
  dashboard?: { renewal: number; due: number; expired: number; exhausted: number; sync_issues: number; new: number };
  home?: { online: number | null; reporting_servers: number; attention: Partial<Record<AttentionKey, HomeUser[]>>; top_usage: HomeUser[] };
};

export function serverConnected(server: RemoteServer) {
  return server.ws_connected || ["online", "connected"].includes(server.status);
}

type AttentionItem = { key: string | number; name: string; detail?: string; open: () => void };

function AttentionRow({
  icon,
  label,
  count,
  items,
  openList,
  emptyText,
}: {
  icon: ReactNode;
  label: string;
  count?: number;
  items: AttentionItem[];
  openList: () => void;
  emptyText: string;
}) {
  const num = count ?? 0;
  const hasIssues = num > 0;

  let subtitle = emptyText;
  if (hasIssues) {
    if (items.length > 0) {
      const first = items[0];
      const more = num > 1 ? ` 等 ${num} 项` : "";
      subtitle = first.detail ? `${first.name}${more} · ${first.detail}` : `${first.name}${more}`;
    } else {
      subtitle = `共 ${num} 项待处理`;
    }
  }

  return (
    <div className={`home-attention-item ${hasIssues ? "has-issues" : "is-healthy"}`}>
      <button type="button" className="home-attention-link" onClick={openList}>
        <span className={`home-icon ${hasIssues ? "is-warn" : "is-neutral"}`}>{icon}</span>
        <div className="home-attention-info">
          <div className="home-attention-header">
            <strong>{label}</strong>
          </div>
          <small className="home-attention-sub">{subtitle}</small>
        </div>
        <div className="home-attention-trailing">
          <span className={`home-attention-badge ${hasIssues ? "badge-warn" : "badge-zero"}`}>
            {count ?? "—"}
          </span>
          <ArrowRight size={15} className="home-attention-arrow" />
        </div>
      </button>
    </div>
  );
}

export function AdminAttention({ directory, servers, navigate }: { directory: AdminDirectory | null; servers: RemoteServer[] | null; navigate: HomeNavigate }) {
  const dashboard = directory?.dashboard;
  const users = (key: AttentionKey) => (directory?.home?.attention[key] ?? []).map((item) => ({ key: item.username, name: item.name, detail: item.detail, open: () => navigate("users", { focus: item.username }) }));
  const offline = servers?.filter((server) => !serverConnected(server));
  const xray = servers?.filter((server) => serverConnected(server) && server.xray_mode !== "probe" && server.xray_running === false);
  const serverItems = (items: RemoteServer[] | undefined, tab?: "xray") => (items ?? []).slice(0, 3).map(({ id, name }) => ({ key: id, name, open: () => navigate("servers", { focus: tab ? `${id}:${tab}` : String(id) }) }));

  return <Surface className="home-card home-operations">
    <div className="home-card-heading"><h2><CircleAlert size={19} />需要处理</h2></div>
    <div className="home-operation-list">
      <AttentionRow icon={<CalendarClock size={17} />} label="待续期用户" count={dashboard?.renewal} items={users("renewal")} openList={() => navigate("users", { userSegment: "renewal" })} emptyText="暂无待续期用户" />
      <AttentionRow icon={<Gauge size={17} />} label="额度已用尽" count={dashboard?.exhausted} items={users("exhausted")} openList={() => navigate("users", { userSegment: "exhausted" })} emptyText="所有用户额度正常" />
      <AttentionRow icon={<ShieldAlert size={17} />} label="授权下发异常" count={dashboard?.sync_issues} items={users("sync_issues")} openList={() => navigate("users", { userSegment: "sync_issues" })} emptyText="所有节点授权正常" />
      <AttentionRow icon={<Server size={17} />} label="离线服务器" count={offline?.length} items={serverItems(offline)} openList={() => navigate("servers", { focus: "offline" })} emptyText="所有服务器在线运行" />
      <AttentionRow icon={<Activity size={17} />} label="Xray 未运行" count={xray?.length} items={serverItems(xray, "xray")} openList={() => navigate("servers", { focus: "xray" })} emptyText="所有核心服务运行正常" />
    </div>
  </Surface>;
}

type RankItem = { key: string | number; name: string; detail?: string; bytes: number; open: () => void };
type NodeTraffic = { node_id: number; node_name: string; server_name: string; uplink: number; downlink: number };

function RankedUsage({ items }: { items: RankItem[] }) {
  const max = Math.max(1, ...items.map((item) => item.bytes));
  return <ol className="home-ranked-usage">
    {items.map((item) => <li key={item.key}>
      <button type="button" onClick={item.open}>
        <span className="home-rank-name"><strong>{item.name}</strong>{item.detail && <small>{item.detail}</small>}</span>
        <strong>{formatBytes(item.bytes)}</strong><ArrowRight size={15} />
        <span className="home-rank-track" aria-hidden="true"><span style={{ width: `${item.bytes / max * 100}%` }} /></span>
      </button>
    </li>)}
  </ol>;
}

export function AdminUsageRank({ directory, servers, navigate, refresh }: { directory: AdminDirectory | null; servers: RemoteServer[] | null; navigate: HomeNavigate; refresh: number }) {
  const [kind, setKind] = useState<"servers" | "nodes" | "users">("servers");
  const [nodes, setNodes] = useState<NodeTraffic[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (kind !== "nodes") return;
    const controller = new AbortController();
    setFailed(false);
    void api.get<{ items?: NodeTraffic[] }>("/api/admin/traffic/node-totals", { signal: controller.signal }).then((response) => {
      if (!controller.signal.aborted) setNodes(response.items ?? []);
    }, () => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [kind, refresh]);
  const serverRows = servers?.map(({ id, name, traffic_used }) => ({ key: id, name, bytes: traffic_used, open: () => navigate("servers", { focus: String(id) }) }));
  const nodeRows = nodes?.map((node) => ({ key: node.node_id, name: node.node_name, detail: node.server_name, bytes: node.uplink + node.downlink, open: () => navigate("traffic", { focus: String(node.node_id) }) }));
  const userRows = directory?.home?.top_usage.map((item) => ({ key: item.username, name: item.name, bytes: item.used ?? 0, open: () => navigate("users", { focus: item.username }) }));
  const rows = { servers: serverRows, nodes: nodeRows, users: userRows }[kind];
  const ranked = rows?.filter((row) => row.bytes > 0).sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name)).slice(0, 5);

  return <Surface className="home-card home-usage-rank">
    <div className="home-card-heading">
      <h2><Activity size={19} />用量排行</h2>
      <div className="home-periods" role="group" aria-label="排行类别">
        {([["servers", "服务器"], ["nodes", "节点"], ["users", "用户"]] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={kind === value} onClick={() => setKind(value)}>{label}</button>)}
      </div>
    </div>
    <p className="home-insight-caption">{{ servers: "服务器各自统计周期", nodes: "节点当前周期上行与下行", users: "用户当前周期计费用量" }[kind]}</p>
    {ranked?.length ? <RankedUsage items={ranked} /> :
      <p className="home-insight-empty">{kind === "nodes" && !rows && !failed ? <Spinner label="正在加载节点用量" /> : ranked ? "当前周期暂无用量" : "暂无可用排行"}</p>}
  </Surface>;
}

type PortalUsage = { id: number; kind: string; name: string; used: number; limit: number; reset?: string };
export type PortalOverview = {
  status: "active" | "partial" | "limited" | "expired" | "paused" | "pending" | "unassigned";
  available: Partial<Record<"node" | "server" | "subscription" | "forwarding", number>>;
  expiry: OverviewData["expiry"];
  quota_layers: QuotaLayer[];
  usage: PortalUsage[];
};

const portalStatuses = {
  active: ["服务可用", "good"], partial: ["部分受限", "warn"], limited: ["额度已用尽", "bad"],
  expired: ["授权已到期", "bad"], paused: ["账号已停用", "bad"], pending: ["待生效", "warn"], unassigned: ["尚未授权", "neutral"],
} as const;

export function PortalServiceStatus({ overview, days }: { overview: PortalOverview; days: number | null }) {
  const [label, tone] = portalStatuses[overview.status];
  if (overview.status === "active" && days != null && days <= 7) return <Badge tone="warn">剩余 {days} 天</Badge>;
  return <Badge tone={tone}>{label}</Badge>;
}

export function PortalQuotaDetails({ overview }: { overview: PortalOverview }) {
  const groups = overview.quota_layers.map((layer) => ({ ...layer, items: layer.items.filter((item) => item.limit > 0) })).filter((layer) => layer.items.length > 0);
  const [tightest] = groups.flatMap((layer) => layer.items).sort((a, b) => b.used / b.limit - a.used / a.limit || (a.limit - a.used) - (b.limit - b.used));
  const available = ([["node", "节点"], ["server", "服务器"], ["subscription", "订阅"], ["forwarding", "转发"]] as const)
    .flatMap(([kind, label]) => overview.available[kind] ? [`${overview.available[kind]} 项${label}`] : []);
  return <div className="home-portal-services">
    {available.length > 0 && <p>可用服务 <span>{available.join(" · ")}</span></p>}
    {tightest && <details className="home-quota-layers">
      <summary><span><small>最接近上限</small><strong>{tightest.name}</strong></span><strong>{tightest.used >= tightest.limit ? "已用尽" : `剩余 ${formatBytes(tightest.limit - tightest.used)}`}</strong><ChevronDown size={16} /></summary>
      <div className="home-quota-layer-list">
        {groups.map((layer) => <section key={layer.key}>
          <h3><Layers3 size={14} />{layer.title}</h3>
          {layer.items.map((item) => <div className="home-quota-layer-item" key={`${item.kind}:${item.id}`}>
            <span>{item.name}</span><strong>{formatBytes(item.used)} / {formatBytes(item.limit)}</strong>
            <div className="home-progress" role="progressbar" aria-label={item.name} aria-valuenow={Math.min(100, Math.round(item.used / item.limit * 100))}><span style={{ width: `${Math.min(100, item.used / item.limit * 100)}%` }} /></div>
          </div>)}
        </section>)}
      </div>
    </details>}
  </div>;
}

export function PortalUsageRank({ overview, navigate, canNodes, canForwarding }: { overview: PortalOverview; navigate: HomeNavigate; canNodes: boolean; canForwarding: boolean }) {
  const [selected, setSelected] = useState<PortalUsage | null>(null);
  const servicePage = selected?.kind === "node" && canNodes ? "nodes" : selected?.kind === "forwarding" && canForwarding ? "forwarding" : "traffic";
  const rows = overview.usage.map((item) => ({
    key: `${item.kind}:${item.id}`,
    name: item.name,
    detail: item.kind === "node" ? "节点" : item.kind === "forwarding" ? "转发" : "服务器授权",
    bytes: item.used,
    open: () => setSelected(item),
  }));
  return <Surface className="home-card home-portal-usage">
    <div className="home-card-heading"><h2><Route size={19} />主要用量</h2></div>
    <p className="home-insight-caption">各服务当前计费周期</p>
    {rows.length ? <RankedUsage items={rows} /> : <p className="home-insight-empty">暂无可归到单项服务的用量</p>}
    {selected && <Dialog title={selected.name} description="本服务的计费用量" onClose={() => setSelected(null)}>
      <dl className="home-plan-facts">
        <div><dt>已用流量</dt><dd>{formatBytes(selected.used)}</dd></div>
        <div><dt>单项额度</dt><dd>{selected.limit > 0 ? formatBytes(selected.limit) : "未设单项上限"}</dd></div>
        <div><dt>重置周期</dt><dd>{selected.reset || "以服务设置为准"}</dd></div>
      </dl>
      <div className="dialog-actions"><Button variant="secondary" onClick={() => { setSelected(null); navigate(servicePage); }}>{servicePage === "nodes" ? "节点管理" : servicePage === "forwarding" ? "转发管理" : "流量明细"}<ArrowRight size={16}/></Button></div>
    </Dialog>}
  </Surface>;
}
