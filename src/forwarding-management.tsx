import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  Activity,
  ArrowDown,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  Check,
  CirclePause,
  CirclePlay,
  Copy,
  Gauge,
  Globe,
  Info,
  Laptop,
  Network,
  Pencil,
  Plus,
  Radio,
  RefreshCw,
  Route,
  Search,
  Server,
  ShieldCheck,
  Trash2,
  UserRound,
  Users,
  X,
  Zap,
} from "lucide-react";
import { forwardingBillingModeLabel, normalizeForwardingBillingMode } from "./forwarding-billing";
import type { ForwardingBillingMode } from "./types";
import { api } from "./api";
import { PortCheckHint, isPortCheckBlocking, useDebouncedPortCheck } from "./port-check";
import { isPackageAuthorization } from "./user-authorization";
import type { NodeItem, RemoteServer, ServerListResponse, UserItem } from "./types";
import {
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  PageHeader,
  Spinner,
  Surface,
  formatBytes,
} from "./ui";
import "./forwarding-management.css";

type Notify = (message: string, tone?: "success" | "error") => void;
type AdminTab = "templates" | "grants" | "my-forwards" | "forwards";
type UserTab = "forwards" | "grants";
type ResourceID = string | number;
type AdminLoadSection = "general" | "templates" | "servers" | "users" | "forwards" | "my-forwards" | "grants";

export type TunnelHopStrategy = "single" | "failover" | "round_robin" | "lowest_latency";

export interface TunnelHopMember {
  server_id: number;
  server_name?: string;
  priority?: number;
  weight?: number;
  connect_host?: string;
  status?: string;
}

export interface TunnelHop {
  id?: ResourceID;
  position?: number;
  server_id: number;
  server_name?: string;
  name?: string;
  status?: string;
  strategy?: TunnelHopStrategy;
  members?: TunnelHopMember[];
  // Flat member-row shape (one row per member, grouped by position).
  member_index?: number;
  priority?: number;
  weight?: number;
  connect_host?: string;
}

export interface RouteHopMember { id: number; name: string; status?: string; weight: number; priority: number; host?: string }
export interface RouteHopGroup { strategy: TunnelHopStrategy; members: RouteHopMember[] }

export interface TunnelTemplate {
  id: ResourceID;
  public_id?: string;
  name: string;
  description?: string;
  state: string;
  network?: string;
  billing_mode?: ForwardingBillingMode;
  traffic_multiplier_milli?: number;
  max_total_forwards?: number;
  active_forwards?: number;
  grant_count?: number;
  port_range_start?: number;
  port_range_end?: number;
  ecmp_sensitivity?: "standard" | "high" | "ultra";
  version?: number;
  hops?: TunnelHop[];
  server_ids?: number[];
  route?: Array<TunnelHop | string>;
  created_at?: string;
  updated_at?: string;
}

export interface TunnelTemplateGroup {
  id: ResourceID;
  key: string;
  name: string;
  description?: string;
  isBidirectional: boolean;
  primary: TunnelTemplate;
  partner?: TunnelTemplate;
  templates: TunnelTemplate[];
  hops: Array<{ id: number; name: string; status?: string }>;
  hopGroups?: RouteHopGroup[];
  billing_mode?: ForwardingBillingMode;
  traffic_multiplier_milli?: number;
  port_range_start?: number;
  port_range_end?: number;
  ecmp_sensitivity?: "standard" | "high" | "ultra";
  max_total_forwards: number;
  active_forwards: number;
  grant_count: number;
  state: string;
}

export function UserForwardingGrantsPanel({ username, notify }: { username: string; notify: Notify }) {
  const [templates, setTemplates] = useState<TunnelTemplate[]>([]);
  const [grants, setGrants] = useState<TunnelGrant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<TunnelGrant | undefined>();
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [templatePayload, grantPayload] = await Promise.all([
        api.get<unknown>("/api/admin/tunnel-templates"),
        api.get<unknown>(`/api/admin/users/${encodeURIComponent(username)}/tunnel-grants`),
      ]);
      setTemplates(extractList<TunnelTemplate>(templatePayload, "tunnels", "templates"));
      setGrants(extractList<TunnelGrant>(grantPayload, "grants", "tunnel_grants"));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "转发授权加载失败");
    } finally {
      setLoading(false);
    }
  }, [username]);

  useEffect(() => { void load(); }, [load]);

  return <div className="fm-panel">
    <div className="fm-toolbar"><div><strong>个性化转发授权</strong><span>不依赖套餐，可按账号单独授予线路和额度。</span></div><Button onClick={() => setCreating(true)}><Plus size={16} />新增授权</Button></div>
    {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}
    {loading ? <div className="fm-center"><Spinner label="正在加载转发授权" /></div> : <GrantPanel grants={grants} templates={templates} onCreate={() => setCreating(true)} onEdit={setEditing} onAction={async (grant, action) => {
      await api.post(`/api/admin/users/${encodeURIComponent(username)}/tunnel-grants/${encodeURIComponent(resourceID(grant))}/${action}`, {}, { idempotencyKey: idempotencyKey() });
      notify(action === "suspend" ? "转发授权已暂停" : "转发授权已恢复");
      await load();
    }} onDelete={async (grant) => {
      await api.delete(`/api/admin/users/${encodeURIComponent(username)}/tunnel-grants/${encodeURIComponent(resourceID(grant))}`, undefined, { idempotencyKey: idempotencyKey() });
      notify("转发授权已撤销");
      await load();
    }} />}
    {creating || editing ? <GrantDialog grant={editing} users={[{ username } as UserItem]} templates={templates} onClose={() => { setCreating(false); setEditing(undefined); }} onComplete={async () => { setCreating(false); setEditing(undefined); notify(editing ? "转发授权已更新" : "转发授权已创建"); await load(); }} /> : null}
  </div>;
}

export interface TunnelGrant {
  id: ResourceID;
  public_id?: string;
  username: string;
  tunnel_id?: ResourceID;
  name?: string;
  description?: string;
  route?: Array<TunnelHop | string>;
  tunnel_name?: string;
  tunnel?: TunnelTemplate;
  enabled?: boolean;
  state?: string;
  effective_state?: string;
  starts_at?: string;
  expires_at?: string | null;
  max_active_forwards: number;
  active_forwards?: number;
  active_forward_count?: number;
  per_forward_speed_mbps?: number;
  per_forward_connection_limit?: number;
  traffic_limit_bytes?: number;
  traffic_used_bytes?: number;
  used_bytes?: number;
  billing_mode_override?: ForwardingBillingMode | null;
  reset_policy?: string;
  reset_day?: number;
  version?: number;
  source_type?: "manual" | "package";
  source_package_id?: number;
}

interface ForwardEndpoint {
  host?: string;
  address?: string;
  connect_host?: string;
  port?: number;
  listen_port?: number;
  server_id?: number;
  server_name?: string;
  name?: string;
}

interface ForwardHopMember extends ForwardEndpoint {
  priority?: number;
  weight?: number;
  status?: string;
}

interface ForwardHop {
  position?: number;
  member_index?: number;
  priority?: number;
  weight?: number;
  server_id?: number;
  server_name?: string;
  host?: string;
  address?: string;
  connect_host?: string;
  listen_port?: number;
  target_port?: number;
  strategy?: TunnelHopStrategy;
  members?: ForwardHopMember[];
}

export interface ForwardEntryAddress { host: string; port: number; name?: string }

export type SourcePortECMPMode = "off" | "observe" | "auto" | "percentile";

interface SourcePortBandAnalysis {
  sample_count: number;
  band_detected: boolean;
  boundary_ms?: number;
  fast_median_ms?: number;
  slow_median_ms?: number;
  overall_median_ms?: number;
  overall_p95_ms?: number;
}

interface SourcePortTargetStatus {
  target_id: string;
  entry_server?: string;
  label?: string;
  host?: string;
  port?: number;
  mode: string;
  effective_state: string;
  ready_ports: number;
  cooling_ports: number;
  pending_retest: number;
  in_use_ports: number;
  pool_goal: number;
  issued_count: number;
  fallback_empty: number;
  fallback_bind: number;
  hit_rate_percent: number;
  band: SourcePortBandAnalysis;
}

interface SourcePortRelayHealth {
  loopback_routable: boolean;
  routing_warning?: string;
  active_connections: number;
  total_connections: number;
  upstream_errors: number;
  last_traffic_at?: string;
}

interface SourcePortEntryDiag {
  server_id: number;
  server_name: string;
  agent_online?: boolean;
  guard_version?: string;
  guard_capable: boolean;
  status: string;
  message?: string;
  relay_health?: SourcePortRelayHealth;
}

interface SourcePortECMPStatus {
  mode: string;
  port_min: number;
  port_max: number;
  targets: SourcePortTargetStatus[];
}

const SOURCE_PORT_ECMP_OPTIONS: Array<{ value: SourcePortECMPMode; label: string; hint: string }> = [
  { value: "auto", label: "自动分档优选（默认开启，无分档直通）", hint: "默认启用。检出双峰延迟分档时自动使用 61000–65535 优质源端口池（125s 冷却隔离、池空零等待回退）；无分档自动直通。" },
  { value: "observe", label: "仅观测（不介入选端口）", hint: "后台持续采样双峰延迟分布，供诊断面板查看；所有流量走系统默认源端口。" },
  { value: "percentile", label: "分位优选（快 20% 候选重测）", hint: "即便未检出双峰也提取最快 20% 候选，经冷却独立重测确认后纳入源端口池。" },
  { value: "off", label: "关闭", hint: "不使用源端口 ECMP 探测与绑定，完全直通。" },
];

function sourcePortModeLabel(mode?: string): string {
  const item = SOURCE_PORT_ECMP_OPTIONS.find((opt) => opt.value === (mode || "auto"));
  return item ? item.label : "自动分档优选（默认开启，无分档直通）";
}

function sourcePortEffectiveMeta(state?: string): { label: string; tone: "good" | "warn" | "bad" | "info" | "neutral" } {
  switch ((state || "").toLowerCase()) {
    case "active_band": return { label: "分档优选生效", tone: "good" };
    case "active_percentile": return { label: "分位优选生效", tone: "good" };
    case "observing": return { label: "仅观测", tone: "info" };
    case "passthrough_flat": return { label: "无分档直通", tone: "neutral" };
    case "warming_up": return { label: "采样预热中", tone: "warn" };
    case "deferred": return { label: "探测暂缓", tone: "bad" };
    default: return { label: state || "未知", tone: "neutral" };
  }
}

export interface ForwardRule {
  id: ResourceID;
  public_id?: string;
  username?: string;
  name: string;
  grant_id: ResourceID;
  tunnel_id?: ResourceID;
  tunnel_name?: string;
  tunnel?: TunnelTemplate;
  target_type?: string;
  target_node_id?: number;
  target_node_name?: string;
  target_name?: string;
  target_host?: string;
  target_port?: number;
  network?: string;
  source_port_ecmp_mode?: SourcePortECMPMode;
  allocated_entry_port?: number;
  entry_port?: number;
  requested_entry_port?: number;
  entry_host?: string;
  entry_address?: string;
  entry?: ForwardEndpoint;
  // Dual-entry (entry hop group) fields; backend may send any of these.
  entry_hosts?: string[];
  entry_addresses?: string[];
  entries?: ForwardEndpoint[];
  entry_members?: ForwardEndpoint[];
  route?: string[];
  hops?: ForwardHop[];
  source_cidrs?: string[];
  desired_state?: string;
  observed_state?: string;
  state?: string;
  suspend_reason?: string;
  traffic_used_bytes?: number;
  speed_limit_mbps?: number;
  connection_limit?: number;
  effective_expires_at?: string | null;
  last_error_code?: string;
  last_error_detail?: string;
  created_at?: string;
}

interface PreflightResult {
  success?: boolean;
  ready?: boolean;
  message?: string;
  entry_host?: string;
  entry_address?: string;
  entry_hosts?: string[];
  entry_addresses?: string[];
  entries?: ForwardEndpoint[];
  entry_members?: ForwardEndpoint[];
  entry_port?: number;
  effective_expires_at?: string;
  warnings?: string[];
}

interface ConfirmState {
  title: string;
  description: string;
  confirmLabel: string;
  run: () => Promise<void>;
}

interface TunnelDeleteImpact {
  templates?: Array<{ name?: string; partner?: boolean }>;
  forwards?: Array<{ name?: string; username?: string }>;
  grants?: Array<{ username?: string; source_type?: string }>;
  packages?: Array<{ name?: string; remaining_grants?: number }>;
}

function describeTunnelDeleteImpact(name: string, bidirectional: boolean, impact: TunnelDeleteImpact): string {
  const forwards = impact.forwards ?? [];
  const grants = impact.grants ?? [];
  const packages = impact.packages ?? [];
  const parts = [bidirectional ? `将同时删除“${name}”的正反两条隧道模板` : `将删除“${name}”`];
  if (forwards.length) {
    const names = forwards.slice(0, 8).map((f) => `“${f.name || "未命名转发"}”${f.username ? `（${f.username}）` : ""}`).join("、");
    parts.push(`其下 ${forwards.length} 条转发将一并删除并清理各节点配置：${names}${forwards.length > 8 ? ` 等 ${forwards.length} 条` : ""}`);
  } else {
    parts.push("其下没有转发");
  }
  if (grants.length) {
    const users = [...new Set(grants.map((g) => g.username).filter(Boolean))].join("、");
    parts.push(`${grants.length} 份用户分配（${users}）将一并撤销`);
  }
  if (packages.length) {
    const detail = packages.map((pkg) => `“${pkg.name || "未命名套餐"}”${(pkg.remaining_grants ?? 0) > 0 ? `（保留其余 ${pkg.remaining_grants} 项转发授权）` : "（转发授权将清空，套餐保留）"}`).join("、");
    parts.push(`套餐 ${detail} 中的该隧道授权将被移除`);
  }
  parts.push("此操作无法撤销");
  return `${parts.join("；")}。`;
}

interface GrantDraft {
  username: string;
  tunnelID: string;
  startsAt: string;
  expiresAt: string;
  maxForwards: string;
  speedMbps: string;
  trafficGB: string;
  billingMode: ForwardingBillingMode;
}

interface TemplateDraft {
  name: string;
  description: string;
  directionMode: "single" | "bidirectional";
  serverIDs: number[];
  hopGroups: Array<{ strategy: TunnelHopStrategy; members: Array<{ serverID: number; weight: number }> }>;
  billingMode: ForwardingBillingMode;
  multiplier: string;
  maxForwards: string;
  portStart: string;
  portEnd: string;
  ecmpSensitivity: "standard" | "high" | "ultra";
}

interface ForwardDraft {
  grantID: string;
  targetType: "managed_node" | "custom";
  targetNodeID: string;
  customHost: string;
  customPort: string;
  name: string;
  requestedEntryPort: string;
  sourcePortECMPMode: SourcePortECMPMode;
  sourceCIDRs: string;
}

export interface ForwardingManagementProps {
  isAdmin: boolean;
  notify: Notify;
  currentUsername?: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

export function extractList<T>(payload: unknown, ...keys: string[]): T[] {
  if (Array.isArray(payload)) return payload as T[];
  const root = asRecord(payload);
  if (!root) return [];
  const candidates: unknown[] = [root.items, ...keys.map((key) => root[key])];
  const data = asRecord(root.data);
  if (Array.isArray(root.data)) candidates.push(root.data);
  if (data) candidates.push(data.items, ...keys.map((key) => data[key]));
  return (candidates.find(Array.isArray) as T[] | undefined) ?? [];
}

export function resourceID(item: { id: ResourceID; public_id?: string }): ResourceID {
  return item.public_id || item.id;
}

export function sameID(left: ResourceID | null | undefined, right: ResourceID | null | undefined): boolean {
  return left !== null && left !== undefined && right !== null && right !== undefined && String(left) === String(right);
}

export function idempotencyKey(): string {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function loadFailure(reason: unknown, fallback: string): string {
  return reason instanceof Error && reason.message.trim() ? reason.message : fallback;
}

function responseObject<T>(payload: unknown, ...keys: string[]): T {
  const root = asRecord(payload);
  if (!root) return payload as T;
  for (const key of keys) {
    if (root[key] !== undefined) return root[key] as T;
  }
  const data = asRecord(root.data);
  if (data) {
    for (const key of keys) {
      if (data[key] !== undefined) return data[key] as T;
    }
    return data as T;
  }
  return root as T;
}

function isServerOnline(server: RemoteServer): boolean {
  return server.ws_connected || ["online", "connected"].includes(server.status?.toLowerCase());
}

export function stateLabel(state?: string): string {
  switch ((state || "").toLowerCase()) {
    case "active": return "运行中";
    case "inactive": return "已暂停";
    case "pending": return "等待下发";
    case "provisioning": return "正在下发";
    case "degraded": return "部分异常";
    case "suspended": return "已停用";
    case "draining": return "停止新建";
    case "cleanup_pending": return "等待清理";
    case "scheduled": return "待生效";
    case "expired": return "已到期";
    case "over_limit": return "流量已用尽";
    case "tunnel_unavailable": return "隧道不可用";
    case "tunnel_draining": return "隧道停止新建";
    case "user_disabled": return "用户已停用";
    case "error": return "异常";
    default: return state || "未知";
  }
}

export function stateTone(state?: string): "good" | "warn" | "bad" | "info" | "neutral" {
  const value = (state || "").toLowerCase();
  if (value === "active") return "good";
  if (["pending", "provisioning", "scheduled", "draining", "degraded", "cleanup_pending"].includes(value)) return "warn";
  if (["error", "expired", "over_limit", "tunnel_unavailable", "user_disabled"].includes(value)) return "bad";
  if (["inactive", "suspended"].includes(value)) return "neutral";
  return "info";
}

function displayDate(value?: string | null): string {
  if (!value) return "长期有效";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString("zh-CN", { hour12: false }) : "时间未知";
}

function datetimeLocal(value?: string | null): string {
  const date = value ? new Date(value) : new Date();
  if (!Number.isFinite(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function futureLocal(days: number): string {
  return datetimeLocal(new Date(Date.now() + days * 86_400_000).toISOString());
}

function routeHops(template: TunnelTemplate | undefined, servers: RemoteServer[] = []): Array<{ id: number; name: string; status?: string }> {
  if (!template) return [];
  const serverMap = new Map(servers.map((server) => [server.id, server]));
  if (Array.isArray(template.hops) && template.hops.length) {
    const seenPositions = new Set<number>();
    return [...template.hops]
      .sort((left, right) => Number(left.position ?? 0) - Number(right.position ?? 0) || Number(left.member_index ?? 0) - Number(right.member_index ?? 0))
      .filter((hop) => {
        const position = Number(hop.position ?? 0);
        if (seenPositions.has(position)) return false;
        seenPositions.add(position);
        return true;
      })
      .map((hop) => ({
        id: hop.server_id,
        name: hop.server_name || hop.name || serverMap.get(hop.server_id)?.name || `服务器 #${hop.server_id}`,
        status: hop.status || serverMap.get(hop.server_id)?.status,
      }));
  }
  if (Array.isArray(template.route) && template.route.length) {
    return template.route.map((hop, index) => typeof hop === "string"
      ? { id: index, name: hop }
      : { id: hop.server_id, name: hop.server_name || hop.name || serverMap.get(hop.server_id)?.name || `服务器 #${hop.server_id}`, status: hop.status });
  }
  return (template.server_ids ?? []).map((id) => ({ id, name: serverMap.get(id)?.name || `服务器 #${id}`, status: serverMap.get(id)?.status }));
}

export function routeHopGroups(template: TunnelTemplate | undefined, servers: RemoteServer[] = []): RouteHopGroup[] {
  if (!template) return [];
  const serverMap = new Map(servers.map((server) => [server.id, server]));
  const memberOf = (m: TunnelHopMember, index: number): RouteHopMember => ({
    id: m.server_id,
    name: m.server_name || serverMap.get(m.server_id)?.name || `服务器 #${m.server_id}`,
    status: m.status || serverMap.get(m.server_id)?.status,
    weight: Math.max(1, Number(m.weight) || 1),
    priority: Number(m.priority ?? index),
    host: m.connect_host || serverMap.get(m.server_id)?.ip_address || serverMap.get(m.server_id)?.domain || undefined,
  });
  if (Array.isArray(template.hops) && template.hops.length) {
    // Hops may arrive grouped (one row per position with members[]) or flat
    // (one row per member, same position + member_index). Group by position
    // either way so parallel members never render as serial hops.
    const byPosition = new Map<number, TunnelHop[]>();
    for (const hop of template.hops) {
      const position = Number(hop.position ?? 0);
      byPosition.set(position, [...(byPosition.get(position) ?? []), hop]);
    }
    return [...byPosition.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, rows]) => {
        const sortedRows = [...rows].sort((a, b) => Number(a.member_index ?? 0) - Number(b.member_index ?? 0));
        const seen = new Set<number>();
        const members = sortedRows
          .flatMap((hop) => hop.members?.length
            ? hop.members
            : [{ server_id: hop.server_id, server_name: hop.server_name || hop.name, status: hop.status, weight: hop.weight ?? 1, priority: hop.priority ?? hop.member_index ?? 0, connect_host: hop.connect_host }])
          .filter((m) => (seen.has(m.server_id) ? false : (seen.add(m.server_id), true)))
          .map(memberOf)
          .sort((a, b) => a.priority - b.priority);
        const declared = sortedRows.map((hop) => hop.strategy).find((s) => s && s !== "single");
        const strategy: TunnelHopStrategy = declared && members.length > 1
          ? declared
          : members.length > 1 ? "failover" : "single";
        return { strategy, members };
      });
  }
  return routeHops(template, servers).map((hop) => ({
    strategy: "single" as TunnelHopStrategy,
    members: [{ id: hop.id, name: hop.name, status: hop.status, weight: 1, priority: 0 }],
  }));
}

export function strategyLabel(strategy: TunnelHopStrategy): string {
  if (strategy === "round_robin") return "负载均衡";
  if (strategy === "lowest_latency") return "最低延迟优选";
  if (strategy === "failover") return "故障转移";
  return "单成员";
}

export function isReverseHops(
  leftHops: Array<{ id: number; name: string }>,
  rightHops: Array<{ id: number; name: string }>
): boolean {
  if (leftHops.length < 2 || leftHops.length !== rightHops.length) {
    return false;
  }
  const len = leftHops.length;
  for (let i = 0; i < len; i++) {
    const left = leftHops[i];
    const right = rightHops[len - 1 - i];
    const matchId = Boolean(left.id && right.id && left.id === right.id);
    const matchName = Boolean(left.name && right.name && left.name === right.name);
    if (!matchId && !matchName) {
      return false;
    }
  }
  return true;
}

export function groupTunnelTemplates(
  templates: TunnelTemplate[],
  servers: RemoteServer[] = []
): TunnelTemplateGroup[] {
  const groups: TunnelTemplateGroup[] = [];
  const used = new Set<string>();

  for (let i = 0; i < templates.length; i++) {
    const primary = templates[i];
    const primaryID = String(resourceID(primary));
    if (used.has(primaryID)) continue;

    const primaryHops = routeHops(primary, servers);
    let partner: TunnelTemplate | undefined;

    if (primaryHops.length >= 2) {
      for (let j = i + 1; j < templates.length; j++) {
        const candidate = templates[j];
        const candidateID = String(resourceID(candidate));
        if (used.has(candidateID)) continue;

        if (primary.name.trim() === candidate.name.trim()) {
          const candidateHops = routeHops(candidate, servers);
          if (isReverseHops(primaryHops, candidateHops)) {
            partner = candidate;
            used.add(candidateID);
            break;
          }
        }
      }
    }

    used.add(primaryID);

    const isBidirectional = Boolean(partner);
    const templatesInGroup = partner ? [primary, partner] : [primary];

    let groupState = primary.state;
    if (partner) {
      if (primary.state === "suspended" || partner.state === "suspended") {
        groupState = "suspended";
      } else if (primary.state === "draining" || partner.state === "draining") {
        groupState = "draining";
      } else {
        groupState = "active";
      }
    }

    const activeForwards = (primary.active_forwards ?? 0) + (partner?.active_forwards ?? 0);
    const maxTotalForwards = (primary.max_total_forwards ?? 0) + (partner?.max_total_forwards ?? 0);
    const grantCount = (primary.grant_count ?? 0) + (partner?.grant_count ?? 0);

    groups.push({
      id: resourceID(primary),
      key: partner ? `${primaryID}-${String(resourceID(partner))}` : primaryID,
      name: primary.name,
      description: primary.description || partner?.description,
      isBidirectional,
      primary,
      partner,
      templates: templatesInGroup,
      hops: primaryHops,
      hopGroups: routeHopGroups(primary, servers),
      billing_mode: primary.billing_mode,
      traffic_multiplier_milli: primary.traffic_multiplier_milli,
      port_range_start: primary.port_range_start,
      port_range_end: primary.port_range_end,
      ecmp_sensitivity: primary.ecmp_sensitivity === "ultra" ? "ultra" : primary.ecmp_sensitivity === "high" ? "high" : "standard",
      max_total_forwards: maxTotalForwards,
      active_forwards: activeForwards,
      grant_count: grantCount,
      state: groupState,
    });
  }

  return groups;
}

export function tunnelForGrant(grant: TunnelGrant, templates: TunnelTemplate[]): TunnelTemplate | undefined {
  if (grant.tunnel) return grant.tunnel;
  const matched = templates.find((template) => sameID(resourceID(template), grant.tunnel_id) || sameID(template.id, grant.tunnel_id));
  if (matched) return matched;
  if (grant.name || grant.route) {
    return {
      id: grant.tunnel_id ?? grant.id,
      name: grant.name || `隧道 ${grant.tunnel_id ?? grant.id}`,
      description: grant.description,
      state: grant.state || "active",
      route: grant.route,
    };
  }
  return undefined;
}

function tunnelName(grant: TunnelGrant, templates: TunnelTemplate[]): string {
  return grant.tunnel_name || grant.name || tunnelForGrant(grant, templates)?.name || `隧道 ${grant.tunnel_id ?? grant.id}`;
}

export interface GrantChoiceGroup {
  key: string;
  name: string;
  isBidirectional: boolean;
  forwardGrant: TunnelGrant;
  reverseGrant?: TunnelGrant;
  forwardTemplate?: TunnelTemplate;
  reverseTemplate?: TunnelTemplate;
  hops: Array<{ id: number; name: string }>;
  hopGroups?: RouteHopGroup[];
  speedMbps?: number;
  connectionLimit?: number;
  expiresAt?: string | null;
}

export function groupGrants(
  grants: TunnelGrant[],
  templates: TunnelTemplate[] = []
): GrantChoiceGroup[] {
  const groups: GrantChoiceGroup[] = [];
  const used = new Set<string>();

  for (let i = 0; i < grants.length; i++) {
    const primary = grants[i];
    const primaryID = String(resourceID(primary));
    if (used.has(primaryID)) continue;

    const primaryTemplate = tunnelForGrant(primary, templates);
    const primaryHops = primaryTemplate ? routeHops(primaryTemplate) : [];
    const pName = tunnelName(primary, templates).trim();
    let partner: TunnelGrant | undefined;
    let partnerTemplate: TunnelTemplate | undefined;

    if (primaryHops.length >= 2) {
      for (let j = i + 1; j < grants.length; j++) {
        const candidate = grants[j];
        const candidateID = String(resourceID(candidate));
        if (used.has(candidateID)) continue;

        const cName = tunnelName(candidate, templates).trim();
        const nameMatch = pName === cName || pName.replace(/[\(（]反向[\)）]/g, "").trim() === cName.replace(/[\(（]反向[\)）]/g, "").trim();
        const cTemplate = tunnelForGrant(candidate, templates);
        if (cTemplate) {
          const candidateHops = routeHops(cTemplate);
          if ((nameMatch || pName === "" || cName === "") && isReverseHops(primaryHops, candidateHops)) {
            partner = candidate;
            partnerTemplate = cTemplate;
            used.add(candidateID);
            break;
          }
        }
      }
    }

    used.add(primaryID);

    const isBidirectional = Boolean(partner);
    groups.push({
      key: partner ? `${primaryID}-${String(resourceID(partner))}` : primaryID,
      name: pName,
      isBidirectional,
      forwardGrant: primary,
      reverseGrant: partner,
      forwardTemplate: primaryTemplate,
      reverseTemplate: partnerTemplate,
      hops: primaryHops,
      hopGroups: primaryTemplate ? routeHopGroups(primaryTemplate) : undefined,
      speedMbps: primary.per_forward_speed_mbps,
      connectionLimit: primary.per_forward_connection_limit,
      expiresAt: primary.expires_at,
    });
  }

  return groups;
}

export function forwardState(forward: ForwardRule): string {
  return forward.observed_state || forward.state || forward.desired_state || "pending";
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.top = "-9999px";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const success = document.execCommand("copy");
    document.body.removeChild(textarea);
    return success;
  } catch {
    return false;
  }
}

function parseEntryText(text: string, fallbackPort: number): ForwardEntryAddress | null {
  const value = text.trim();
  if (!value) return null;
  const bracketed = value.match(/^\[(.+)\]:(\d+)$/);
  if (bracketed) return { host: bracketed[1], port: Number(bracketed[2]) || fallbackPort };
  const parts = value.split(":");
  if (parts.length === 2 && /^\d+$/.test(parts[1])) return { host: parts[0], port: Number(parts[1]) || fallbackPort };
  return { host: value, port: fallbackPort };
}

/**
 * All entry addresses of a forward. A dual-entry (entry hop group) forward
 * listens on the same port on every entry member, so each member yields one
 * usable address. Prefers explicit backend entry-list fields, then the
 * position-0 forward hops (one row per member, or one row with members),
 * then the tunnel template's entry group, then the legacy single entry.
 */
export function forwardEntries(
  forward: ForwardRule,
  servers: RemoteServer[] = [],
  templates: TunnelTemplate[] = [],
): ForwardEntryAddress[] {
  const serverHost = (serverID?: number) => {
    const server = serverID ? servers.find((item) => item.id === serverID) : undefined;
    return server?.ip_address || server?.domain || "";
  };
  const defaultPort = Number(
    forward.allocated_entry_port || forward.entry_port || forward.entry?.port ||
    [...(forward.hops ?? [])].sort((a, b) => Number(a.position ?? 0) - Number(b.position ?? 0))[0]?.listen_port ||
    forward.requested_entry_port || 0,
  );
  const collected: ForwardEntryAddress[] = [];
  const push = (host: string, port: number, name?: string) => {
    if (!host || !port) return;
    if (!collected.some((entry) => entry.host === host && entry.port === port)) {
      collected.push({ host, port, ...(name ? { name } : {}) });
    }
  };

  const explicit = forward.entries?.length ? forward.entries : forward.entry_members;
  if (explicit?.length) {
    for (const item of explicit) {
      push(item.host || item.address || item.connect_host || serverHost(item.server_id),
        Number(item.port || item.listen_port || defaultPort), item.server_name || item.name);
    }
  }
  const explicitTexts = forward.entry_addresses?.length ? forward.entry_addresses : forward.entry_hosts;
  if (!collected.length && explicitTexts?.length) {
    for (const text of explicitTexts) {
      const parsed = parseEntryText(text, defaultPort);
      if (parsed) push(parsed.host, parsed.port);
    }
  }

  if (!collected.length && forward.hops?.length) {
    const sorted = [...forward.hops].sort((a, b) => Number(a.position ?? 0) - Number(b.position ?? 0));
    const entryPosition = Number(sorted[0].position ?? 0);
    for (const hop of sorted.filter((item) => Number(item.position ?? 0) === entryPosition)) {
      if (hop.members?.length) {
        for (const member of [...hop.members].sort((a, b) => Number(a.priority ?? 0) - Number(b.priority ?? 0))) {
          push(member.host || member.address || member.connect_host || serverHost(member.server_id),
            Number(member.listen_port || member.port || hop.listen_port || defaultPort),
            member.server_name || member.name);
        }
      } else {
        push(hop.host || hop.address || hop.connect_host || serverHost(hop.server_id),
          Number(hop.listen_port || defaultPort), hop.server_name);
      }
    }
  }

  if (!collected.length) {
    const template = forward.tunnel || templates.find((item) => sameID(resourceID(item), forward.tunnel_id));
    const entryGroup = routeHopGroups(template, servers)[0];
    if (entryGroup && entryGroup.members.length > 1) {
      for (const member of entryGroup.members) push(member.host || serverHost(member.id), defaultPort, member.name);
    }
  }

  if (!collected.length) {
    let host = forward.entry_host || forward.entry_address || forward.entry?.host || forward.entry?.address || "";
    if (!host && forward.hops?.length) host = serverHost(forward.hops[0].server_id);
    if (!host) {
      const template = forward.tunnel || templates.find((item) => sameID(resourceID(item), forward.tunnel_id));
      if (template?.hops?.length) host = serverHost([...template.hops].sort((a, b) => Number(a.position ?? 0) - Number(b.position ?? 0))[0].server_id);
    }
    push(host, defaultPort);
  }
  return collected;
}

export function forwardEntry(
  forward: ForwardRule,
  servers: RemoteServer[] = [],
  templates: TunnelTemplate[] = [],
): { host: string; port: number } {
  const first = forwardEntries(forward, servers, templates)[0];
  if (first) return { host: first.host, port: first.port };
  const port = Number(forward.allocated_entry_port || forward.entry_port || forward.entry?.port ||
    [...(forward.hops ?? [])].sort((a, b) => Number(a.position ?? 0) - Number(b.position ?? 0))[0]?.listen_port ||
    forward.requested_entry_port || 0);
  return { host: "", port };
}

function grantActiveForwards(grant: TunnelGrant): number {
  return Number(grant.active_forwards ?? grant.active_forward_count ?? 0);
}

function grantUsedBytes(grant: TunnelGrant): number {
  return Number(grant.traffic_used_bytes ?? grant.used_bytes ?? 0);
}

function forwardRoute(forward: ForwardRule): string[] {
  if (forward.route?.length) return forward.route;
  return [...(forward.hops ?? [])]
    .sort((left, right) => Number(left.position ?? 0) - Number(right.position ?? 0))
    .map((hop) => hop.server_name || `服务器 #${hop.server_id ?? "-"}`);
}

function defaultTemplateDraft(): TemplateDraft {
  return {
    name: "",
    description: "",
    directionMode: "single",
    serverIDs: [],
    hopGroups: [],
    billingMode: "both",
    multiplier: "1",
    maxForwards: "0",
    portStart: "1024",
    portEnd: "65535",
    ecmpSensitivity: "standard",
  };
}

function templateDraftFrom(group: TunnelTemplateGroup): TemplateDraft {
  const hops = group.hops || [];
  let serverIDs = hops.map((hop) => hop.id).filter((id): id is number => typeof id === "number" && id > 0);
  if (!serverIDs.length && Array.isArray(group.primary.hops)) {
    serverIDs = group.primary.hops.map((h) => h.server_id).filter((id): id is number => typeof id === "number" && id > 0);
  }
  if (!serverIDs.length && Array.isArray(group.primary.server_ids)) {
    serverIDs = [...group.primary.server_ids];
  }
  const hopGroups = (group.hopGroups?.length ? group.hopGroups : routeHopGroups(group.primary))
    .map((g) => ({ strategy: g.strategy, members: g.members.map((m) => ({ serverID: m.id, weight: m.weight })) }));
  return {
    name: group.name,
    description: group.description || "",
    directionMode: group.isBidirectional ? "bidirectional" : "single",
    serverIDs: hopGroups.map((g) => g.members[0]?.serverID).filter((id): id is number => Boolean(id)),
    hopGroups,
    billingMode: (group.billing_mode as TemplateDraft["billingMode"]) || "both",
    multiplier: group.traffic_multiplier_milli ? (group.traffic_multiplier_milli / 1000).toString() : "1",
    maxForwards: group.primary.max_total_forwards ? String(group.primary.max_total_forwards) : "0",
    portStart: String(group.port_range_start || 1024),
    portEnd: String(group.port_range_end || 65535),
    ecmpSensitivity: group.ecmp_sensitivity === "ultra" ? "ultra" : group.ecmp_sensitivity === "high" ? "high" : "standard",
  };
}

function defaultGrantDraft(users: UserItem[], templates: TunnelTemplate[]): GrantDraft {
  const firstCustomUser = users.find((user) => {
    return user.role !== "admin" && !isPackageAuthorization(user);
  }) || users.find((user) => !isPackageAuthorization(user));
  return {
    username: firstCustomUser?.username || "",
    tunnelID: templates[0] ? String(resourceID(templates[0])) : "",
    startsAt: datetimeLocal(),
    expiresAt: futureLocal(30),
    maxForwards: "1",
    speedMbps: "0",
    trafficGB: "0",
    billingMode: normalizeForwardingBillingMode(templates[0]?.billing_mode),
  };
}

function grantDraftFrom(grant: TunnelGrant, templates: TunnelTemplate[]): GrantDraft {
  const template = tunnelForGrant(grant, templates);
  return {
    username: grant.username,
    tunnelID: grant.tunnel ? String(resourceID(grant.tunnel)) : grant.tunnel_id === undefined ? "" : String(grant.tunnel_id),
    startsAt: datetimeLocal(grant.starts_at),
    expiresAt: grant.expires_at ? datetimeLocal(grant.expires_at) : "",
    maxForwards: String(grant.max_active_forwards ?? 1),
    speedMbps: String(grant.per_forward_speed_mbps ?? 0),
    trafficGB: String((Number(grant.traffic_limit_bytes || 0) / 1024 ** 3) || 0),
    billingMode: normalizeForwardingBillingMode(grant.billing_mode_override, template?.billing_mode),
  };
}

function parseAdminForwardingHash(): { tab?: AdminTab; tunnelID?: string; tunnelName?: string } {
  try {
    const hash = window.location.hash || "";
    const query = hash.split("?")[1] || "";
    const params = new URLSearchParams(query);
    const tabParam = params.get("tab") as AdminTab | null;
    const tab = tabParam && ["templates", "grants", "my-forwards", "forwards"].includes(tabParam)
      ? tabParam
      : undefined;
    return {
      tab,
      tunnelID: params.get("tunnel_id") || undefined,
      tunnelName: params.get("tunnel_name") || undefined,
    };
  } catch {
    return {};
  }
}

function parseUserForwardingHash(): { tab?: UserTab; tunnelID?: string; tunnelName?: string } {
  try {
    const hash = window.location.hash || "";
    const query = hash.split("?")[1] || "";
    const params = new URLSearchParams(query);
    const tabParam = params.get("tab") as UserTab | null;
    const tab = tabParam && ["forwards", "grants"].includes(tabParam) ? tabParam : undefined;
    return {
      tab,
      tunnelID: params.get("tunnel_id") || undefined,
      tunnelName: params.get("tunnel_name") || undefined,
    };
  } catch {
    return {};
  }
}

export function ForwardingManagement({ isAdmin, notify, currentUsername = "admin" }: ForwardingManagementProps) {
  return isAdmin ? <AdminForwarding notify={notify} currentUsername={currentUsername} /> : <UserForwarding notify={notify} />;
}

function AdminForwarding({ notify, currentUsername = "admin" }: { notify: Notify; currentUsername?: string }) {
  const initialHash = parseAdminForwardingHash();
  const [tab, setTab] = useState<AdminTab>(initialHash.tab || "templates");
  const [highlightedTunnelID, setHighlightedTunnelID] = useState<string | undefined>(initialHash.tunnelID);
  const [highlightedTunnelName, setHighlightedTunnelName] = useState<string | undefined>(initialHash.tunnelName);

  useEffect(() => {
    const onHashChange = () => {
      const parsed = parseAdminForwardingHash();
      if (parsed.tab) setTab(parsed.tab);
      if (parsed.tunnelID !== undefined || parsed.tunnelName !== undefined) {
        setHighlightedTunnelID(parsed.tunnelID);
        setHighlightedTunnelName(parsed.tunnelName);
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);
  const [templates, setTemplates] = useState<TunnelTemplate[]>([]);
  const [grants, setGrants] = useState<TunnelGrant[]>([]);
  const [forwards, setForwards] = useState<ForwardRule[]>([]);
  const [servers, setServers] = useState<RemoteServer[]>([]);
  const [users, setUsers] = useState<UserItem[]>([]);
  const [nodes, setNodes] = useState<NodeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadErrors, setLoadErrors] = useState<Partial<Record<AdminLoadSection, string>>>({});
  const [dialog, setDialog] = useState<"template" | "grant" | null>(null);
  const [wizard, setWizard] = useState(false);
  const [wizardGrantID, setWizardGrantID] = useState<string | undefined>();
  const [editingGrant, setEditingGrant] = useState<TunnelGrant | undefined>();
  const [editingTemplate, setEditingTemplate] = useState<TunnelTemplateGroup | undefined>();
  const [editingForward, setEditingForward] = useState<ForwardRule | undefined>();
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [working, setWorking] = useState(false);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    const nextErrors: Partial<Record<AdminLoadSection, string>> = {};
    try {
      const [templateResult, serverResult, userResult, forwardResult, nodeResult] = await Promise.allSettled([
        api.get<unknown>("/api/admin/tunnel-templates"),
        api.get<ServerListResponse | RemoteServer[]>("/api/admin/remote-servers"),
        api.get<unknown>("/api/admin/users"),
        api.get<unknown>("/api/admin/forwards"),
        api.get<unknown>("/api/user/nodes"),
      ]);

      if (templateResult.status === "fulfilled") {
        setTemplates(extractList<TunnelTemplate>(templateResult.value, "templates", "tunnels"));
      } else {
        nextErrors.templates = `隧道模板：${loadFailure(templateResult.reason, "加载失败")}`;
      }
      if (serverResult.status === "fulfilled") {
        const serverPayload = serverResult.value;
        const serverRoot = asRecord(serverPayload);
        setServers(Array.isArray(serverPayload)
          ? serverPayload
          : Array.isArray(serverRoot?.servers) ? serverRoot.servers as RemoteServer[] : []);
      } else {
        nextErrors.servers = `服务器列表：${loadFailure(serverResult.reason, "加载失败")}`;
      }
      if (forwardResult.status === "fulfilled") {
        setForwards(extractList<ForwardRule>(forwardResult.value, "forwards", "rules"));
      } else {
        nextErrors.forwards = `全部转发：${loadFailure(forwardResult.reason, "加载失败")}`;
      }
      if (nodeResult.status === "fulfilled") {
        setNodes(extractList<NodeItem>(nodeResult.value, "nodes"));
      }

      if (userResult.status === "fulfilled") {
        const nextUsers = extractList<UserItem>(userResult.value, "users");
        const grantUsers = [...new Map(nextUsers.filter((user) => user.username && user.username !== "admin" && user.role !== "admin").map((user) => [user.username, user])).values()];
        setUsers(nextUsers);
        const grantResults = await Promise.allSettled(grantUsers.map((user) => (
          api.get<unknown>(`/api/admin/users/${encodeURIComponent(user.username)}/tunnel-grants`)
        )));
        const failedUsernames = grantResults.flatMap((result, index) => (
          result.status === "rejected" ? [grantUsers[index].username] : []
        ));
        setGrants((current) => {
          const currentByUsername = new Map<string, TunnelGrant[]>();
          current.forEach((grant) => currentByUsername.set(grant.username, [...(currentByUsername.get(grant.username) ?? []), grant]));
          return grantResults.flatMap((result, index) => {
            const username = grantUsers[index].username;
            if (result.status === "rejected") return (currentByUsername.get(username) ?? []).filter((g) => g.username !== "admin");
            return extractList<TunnelGrant>(result.value, "grants", "tunnel_grants")
              .filter((g) => g.username !== "admin")
              .map((grant) => grant.username ? grant : { ...grant, username });
          });
        });
        if (failedUsernames.length) {
          nextErrors.grants = `用户授权：${failedUsernames.join("、")} 加载失败`;
        }
      } else {
        nextErrors.users = `用户列表：${loadFailure(userResult.reason, "加载失败")}`;
      }
    } catch (reason) {
      nextErrors.general = loadFailure(reason, "转发管理数据加载失败");
    } finally {
      setLoadErrors(nextErrors);
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const runConfirmed = async () => {
    if (!confirm) return;
    setWorking(true);
    try {
      await confirm.run();
      setConfirm(null);
      await load(true);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "操作失败", "error");
      await load(true);
    } finally {
      setWorking(false);
    }
  };

  const changeTemplateGroupState = async (group: TunnelTemplateGroup, state: string) => {
    for (const template of group.templates) {
      await api.put(`/api/admin/tunnel-templates/${encodeURIComponent(resourceID(template))}/state`, { state, version: template.version ?? 1 }, { idempotencyKey: idempotencyKey() });
    }
    const label = group.isBidirectional ? "双向隧道" : "隧道";
    notify(state === "active" ? `${label}已恢复运行` : state === "draining" ? `${label}已停止新建` : `${label}已紧急停用`);
    await load(true);
  };

  const deleteTemplateGroup = async (group: TunnelTemplateGroup) => {
    let impact: TunnelDeleteImpact;
    try {
      const data = await api.get<{ impact?: TunnelDeleteImpact }>(`/api/admin/tunnel-templates/${encodeURIComponent(resourceID(group.primary))}/delete-impact`);
      impact = data.impact ?? {};
    } catch (reason) {
      notify(reason instanceof Error ? `删除影响检查失败：${reason.message}` : "删除影响检查失败", "error");
      return;
    }
    setConfirm({
      title: group.isBidirectional ? "删除双向隧道模板" : "删除隧道模板",
      description: describeTunnelDeleteImpact(group.name, group.isBidirectional, impact),
      confirmLabel: "确认删除",
      run: async () => {
        await api.delete(`/api/admin/tunnel-templates/${encodeURIComponent(resourceID(group.primary))}`, undefined, { idempotencyKey: idempotencyKey() });
        notify(group.isBidirectional ? "双向隧道模板已删除" : "隧道模板已删除");
      },
    });
  };

  const runForwardAction = async (forward: ForwardRule, action: "suspend" | "resume" | "retry") => {
    await api.post(`/api/admin/forwards/${encodeURIComponent(resourceID(forward))}/${action}`, {}, { idempotencyKey: idempotencyKey() });
    notify(action === "suspend" ? "转发已暂停" : action === "resume" ? "转发恢复任务已提交" : "已重新下发转发");
    await load(true);
  };

  const runMyForwardAction = async (forward: ForwardRule, action: "suspend" | "resume" | "retry") => {
    await api.post(`/api/user/forwards/${encodeURIComponent(resourceID(forward))}/${action}`, {}, { idempotencyKey: idempotencyKey() });
    notify(action === "suspend" ? "转发已暂停" : action === "resume" ? "转发恢复任务已提交" : "转发重试任务已提交");
    await load(true);
  };

  const copyEntry = async (forward: ForwardRule, selected?: ForwardEntryAddress) => {
    const entry = selected ?? forwardEntry(forward, servers, templates);
    if (!entry.host || !entry.port) {
      notify("入口尚未生成，请稍后重试", "error");
      return;
    }
    const text = `${entry.host}:${entry.port}`;
    const ok = await copyToClipboard(text);
    if (ok) {
      notify(`入口已复制：${text}`);
    } else {
      notify(`复制受限，入口地址为：${text}`);
    }
  };

  const myForwards = useMemo(() => forwards.filter((forward) => forward.username === currentUsername), [forwards, currentUsername]);
  const activeAdminGrants = useMemo(() => {
    const activeTemplates = templates.filter((t) => (t.state || "active") === "active");
    return activeTemplates.map((t) => ({
      id: `admin_auto_${resourceID(t)}`,
      public_id: `admin_auto_${resourceID(t)}`,
      username: currentUsername || "admin",
      tunnel_id: resourceID(t),
      tunnel: t,
      enabled: true,
      effective_state: "active" as const,
      state: "active",
      starts_at: new Date().toISOString(),
      expires_at: null,
      max_active_forwards: 1000,
      per_forward_speed_mbps: 0,
      per_forward_connection_limit: 0,
      traffic_limit_bytes: 0,
      billing_mode_override: "both" as const,
      source_type: "manual" as const,
    }));
  }, [templates, currentUsername]);

  const openCreateForward = async (initialTemplateOrGrantID?: ResourceID) => {
    const activeTemplates = templates.filter((t) => (t.state || "active") === "active");
    if (!activeTemplates.length) {
      notify("请先创建并启用隧道模板", "error");
      return;
    }

    setWorking(true);

    // Ensure nodes are loaded
    if (!nodes.length) {
      try {
        const nodeData = await api.get<unknown>("/api/user/nodes");
        const loadedNodes = extractList<NodeItem>(nodeData, "nodes");
        setNodes(loadedNodes);
      } catch (err) {
        console.warn("Failed to load user nodes", err);
      }
    }

    setWorking(false);

    let grantIDToSelect: string | undefined = undefined;
    if (initialTemplateOrGrantID) {
      const matched = activeAdminGrants.find((g) => sameID(resourceID(g), initialTemplateOrGrantID) || sameID(g.tunnel_id, initialTemplateOrGrantID));
      if (matched) {
        grantIDToSelect = String(resourceID(matched));
      }
    }

    setWizardGrantID(grantIDToSelect);
    setWizard(true);
  };

  const templateGroups = useMemo(() => groupTunnelTemplates(templates, servers), [templates, servers]);

  const visibleLoadErrors = (tab === "templates"
    ? [loadErrors.general, loadErrors.templates, loadErrors.servers]
    : tab === "grants"
      ? [loadErrors.general, loadErrors.users, loadErrors.grants, loadErrors.templates]
      : tab === "my-forwards"
        ? [loadErrors.general, loadErrors.forwards, loadErrors.templates]
        : [loadErrors.general, loadErrors.forwards, loadErrors.templates])
    .filter((message): message is string => Boolean(message));

  return <section className="fm-root" aria-label="转发管理">
    <PageHeader
      title="转发管理"
      description="由管理员编排服务器路线，再按用户授权创建转发。"
      actions={
        <div className="fm-heading-actions">
          <IconButton label="刷新转发管理数据" disabled={loading} onClick={() => void load()}><RefreshCw size={18} /></IconButton>
          <Button onClick={() => void openCreateForward()}><Plus size={17} />创建转发</Button>
        </div>
      }
    />

    <div className="fm-metrics" aria-label="转发运行摘要">
      <Metric icon={<Route size={18} />} label="隧道模板" value={templateGroups.length} note={`${templateGroups.filter((item) => item.state === "active").length} 条可新建`} />
      <Metric icon={<ShieldCheck size={18} />} label="用户授权" value={grants.length} note={`${grants.filter((item) => (item.effective_state || item.state) === "active").length} 份生效`} />
      <Metric icon={<UserRound size={18} />} label="我的转发" value={myForwards.length} note={`${myForwards.filter((item) => forwardState(item) === "active").length} 条运行中`} />
      <Metric icon={<Network size={18} />} label="全部转发" value={forwards.length} note={`${forwards.filter((item) => forwardState(item) === "active").length} 条运行中`} />
    </div>

    <div className="fm-tabs" role="tablist" aria-label="管理员转发视图">
      <button role="tab" aria-selected={tab === "templates"} className={tab === "templates" ? "is-active" : ""} onClick={() => setTab("templates")}><Route size={16} />隧道模板 <span>{templateGroups.length}</span></button>
      <button role="tab" aria-selected={tab === "grants"} className={tab === "grants" ? "is-active" : ""} onClick={() => setTab("grants")}><ShieldCheck size={16} />用户授权 <span>{grants.length}</span></button>
      <button role="tab" aria-selected={tab === "my-forwards"} className={tab === "my-forwards" ? "is-active" : ""} onClick={() => setTab("my-forwards")}><UserRound size={16} />我的转发 <span>{myForwards.length}</span></button>
      <button role="tab" aria-selected={tab === "forwards"} className={tab === "forwards" ? "is-active" : ""} onClick={() => setTab("forwards")}><Network size={16} />全部转发 <span>{forwards.length}</span></button>
    </div>

    {visibleLoadErrors.length ? <ErrorState message={`部分数据未能刷新：${visibleLoadErrors.join("；")}。已保留其余成功数据，可继续操作。`} onRetry={() => void load(true)} /> : null}
    {loading ? <div className="center-state"><Spinner label="正在加载转发管理" /></div> : null}
    {!loading && tab === "templates" ? <TemplatePanel groups={templateGroups} servers={servers} highlightedTunnelID={highlightedTunnelID} highlightedTunnelName={highlightedTunnelName} onCreate={() => { setEditingTemplate(undefined); setDialog("template"); }} onEdit={(group) => { setEditingTemplate(group); setDialog("template"); }} onCreateForward={(group) => { void openCreateForward(resourceID(group.primary)); }} onState={changeTemplateGroupState} onDelete={deleteTemplateGroup} /> : null}
    {!loading && tab === "grants" ? <GrantPanel grants={grants} templates={templates} onCreate={() => { setEditingGrant(undefined); setDialog("grant"); }} onEdit={(grant) => { setEditingGrant(grant); setDialog("grant"); }} onAction={async (grant, action) => {
      await api.post(`/api/admin/users/${encodeURIComponent(grant.username)}/tunnel-grants/${encodeURIComponent(resourceID(grant))}/${action}`, {}, { idempotencyKey: idempotencyKey() });
      notify(action === "suspend" ? "隧道授权已暂停" : "隧道授权已恢复");
      await load(true);
    }} onDelete={(grant) => setConfirm({
      title: "撤销隧道授权",
      description: `仅可删除没有关联转发的授权。若要立即停用 ${grant.username} 的“${tunnelName(grant, templates)}”，请先使用暂停操作；如仍有关联转发，请先清理后再删除。`,
      confirmLabel: "确认撤权",
      run: async () => { await api.delete(`/api/admin/users/${encodeURIComponent(grant.username)}/tunnel-grants/${encodeURIComponent(resourceID(grant))}`, undefined, { idempotencyKey: idempotencyKey() }); notify("隧道授权已撤销"); },
    })} onBatchDelete={(targets, clearSelection) => setConfirm({
      title: `批量撤销 ${targets.length} 份隧道授权`,
      description: "将依次删除所选非套餐来源的授权；仅可删除没有关联转发的授权，删除成功后自动清空勾选。",
      confirmLabel: "确认批量撤权",
      run: async () => {
        for (const grant of targets) {
          await api.delete(`/api/admin/users/${encodeURIComponent(grant.username)}/tunnel-grants/${encodeURIComponent(resourceID(grant))}`, undefined, { idempotencyKey: idempotencyKey() });
        }
        clearSelection();
        notify(`已撤销 ${targets.length} 份隧道授权`);
      },
    })} /> : null}
    {!loading && tab === "my-forwards" ? (
      <>
        <ForwardTable
          forwards={myForwards}
          templates={templates}
          servers={servers}
          onAction={runMyForwardAction}
          onCopy={copyEntry}
          onEdit={setEditingForward}
          onDelete={(forward) => setConfirm({
            title: "删除转发",
            description: `将切断“${forward.name}”的入口并清理各跳端口。此操作无法撤销。`,
            confirmLabel: "确认删除",
            run: async () => {
              await api.delete(`/api/user/forwards/${encodeURIComponent(resourceID(forward))}`, undefined, { idempotencyKey: idempotencyKey() });
              notify("转发删除任务已提交");
            },
          })}
        />
        {!myForwards.length ? (
          <div className="fm-empty-action">
            <Button onClick={() => void openCreateForward()}><Plus size={17} />创建第一条转发</Button>
          </div>
        ) : null}
      </>
    ) : null}
    {!loading && tab === "forwards" ? (
      <ForwardTable
        admin
        forwards={forwards}
        templates={templates}
        servers={servers}
        onAction={runForwardAction}
        onCopy={copyEntry}
        onEdit={setEditingForward}
        onDelete={(forward) => {
          const isCleanupPending = forwardState(forward) === "cleanup_pending";
          const hasOfflineHop = !servers.length ? false : (
            forward.hops?.some((hop) => {
              const matched = servers.find((srv) => srv.id === hop.server_id);
              return matched ? !isServerOnline(matched) : false;
            }) || routeHops(templates.find((item) => sameID(resourceID(item), forward.tunnel_id)), servers).some((hop) => {
              const matched = servers.find((srv) => srv.id === hop.id);
              return matched ? !isServerOnline(matched) : false;
            })
          );
          setConfirm({
            title: isCleanupPending ? "强制清理用户转发" : "删除用户转发",
            description: isCleanupPending
              ? `“${forward.name}”当前卡在等待清理状态。强制清理会尽力清理仍在线节点上的配置，并直接释放离线节点的端口与面板记录。`
              : hasOfflineHop
                ? `“${forward.name}”经过离线服务器，常规删除无法完成远端清理；点击确认将直接强制清理并释放面板记录与端口（仍在线的跳节点会同步清理）。`
                : `将切断“${forward.name}”的入口并逐跳清理远端资源。离线服务器会进入等待清理状态。`,
            confirmLabel: isCleanupPending || hasOfflineHop ? "强制清理并删除" : "确认删除",
            run: async () => {
              if (isCleanupPending || hasOfflineHop) {
                await api.post(`/api/admin/forwards/${encodeURIComponent(resourceID(forward))}/force-cleanup`, {}, { idempotencyKey: idempotencyKey() });
                notify("转发已强制清理");
              } else {
                await api.delete(`/api/admin/forwards/${encodeURIComponent(resourceID(forward))}`, undefined, { idempotencyKey: idempotencyKey() });
                notify("转发删除任务已提交");
              }
            },
          });
        }}
      />
    ) : null}

    {editingForward ? (
      <ForwardEditDialog
        admin
        forward={editingForward}
        nodes={nodes.filter((node) => node.enabled)}
        servers={servers}
        templates={templates}
        onClose={() => setEditingForward(undefined)}
        onComplete={async () => {
          setEditingForward(undefined);
          notify("转发已更新");
          await load(true);
        }}
      />
    ) : null}

    {dialog === "template" ? <TemplateDialog templateGroup={editingTemplate} servers={servers} onClose={() => { setDialog(null); setEditingTemplate(undefined); }} onComplete={async () => { setDialog(null); notify(editingTemplate ? (editingTemplate.isBidirectional ? "双向隧道已更新" : "隧道模板已更新") : "隧道模板已创建"); setEditingTemplate(undefined); await load(true); }} /> : null}
    {dialog === "grant" ? <GrantDialog grant={editingGrant} users={users} templates={templates} servers={servers} onClose={() => setDialog(null)} onComplete={async () => { setDialog(null); notify(editingGrant ? "隧道授权已更新" : "隧道授权已创建"); await load(true); }} /> : null}
    {wizard ? (
      <ForwardWizard
        grants={activeAdminGrants}
        initialGrantID={wizardGrantID}
        nodes={nodes.filter((node) => node.enabled)}
        templates={templates}
        onClose={() => {
          setWizard(false);
          setWizardGrantID(undefined);
        }}
        onComplete={async () => {
          setWizard(false);
          setWizardGrantID(undefined);
          notify("转发创建任务已提交");
          setTab("my-forwards");
          await load(true);
        }}
      />
    ) : null}
    {confirm ? <ConfirmDialog title={confirm.title} description={confirm.description} confirmLabel={confirm.confirmLabel} working={working} onCancel={() => !working && setConfirm(null)} onConfirm={() => void runConfirmed()} /> : null}
  </section>;
}

function Metric({ icon, label, value, note }: { icon: ReactNode; label: string; value: ReactNode; note: string }) {
  return <div className="fm-metric"><span className="fm-metric-icon">{icon}</span><div><small>{label}</small><strong>{value}</strong><span>{note}</span></div></div>;
}

function TemplatePanel({ groups, servers, highlightedTunnelID, highlightedTunnelName, onCreate, onEdit, onCreateForward, onState, onDelete }: {
  groups: TunnelTemplateGroup[];
  servers: RemoteServer[];
  highlightedTunnelID?: string;
  highlightedTunnelName?: string;
  onCreate: () => void;
  onEdit: (group: TunnelTemplateGroup) => void;
  onCreateForward?: (group: TunnelTemplateGroup) => void;
  onState: (group: TunnelTemplateGroup, state: string) => Promise<void>;
  onDelete: (group: TunnelTemplateGroup) => void;
}) {
  const [workingKey, setWorkingKey] = useState<string | null>(null);

  useEffect(() => {
    if (highlightedTunnelID || highlightedTunnelName) {
      const el = document.querySelector(".fm-table tbody tr.is-highlighted");
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
  }, [highlightedTunnelID, highlightedTunnelName, groups]);

  const changeState = async (group: TunnelTemplateGroup, state: string) => {
    setWorkingKey(group.key);
    try { await onState(group, state); } finally { setWorkingKey(null); }
  };
  return <div className="fm-panel">
    <div className="fm-toolbar"><div><strong>隧道模板</strong><span>服务器顺序由管理员固定，用户无法修改路线。</span></div><Button onClick={onCreate}><Plus size={17} />创建隧道</Button></div>
    {groups.length === 0 ? <EmptyState icon={<Route size={25} />} title="暂无隧道模板" description="先选择 1 至 8 跳在线受管服务器创建路线（入口可双入口）" action={<Button onClick={onCreate}><Plus size={17} />创建第一条隧道</Button>} /> : <Surface className="table-surface fm-table-surface"><div className="table-wrap"><table className="fm-table fm-template-table"><thead><tr><th>隧道</th><th>服务器路线</th><th>策略</th><th>使用情况</th><th>状态</th><th aria-label="操作" /></tr></thead><tbody>{groups.map((group) => {
      const id = group.id;
      const isWorking = workingKey === group.key;
      const isTarget = Boolean(
        (highlightedTunnelID && (
          sameID(group.id, highlightedTunnelID) ||
          group.templates.some((t) => sameID(t.id, highlightedTunnelID) || (t.public_id && sameID(t.public_id, highlightedTunnelID)))
        )) ||
        (highlightedTunnelName && group.name.toLowerCase() === highlightedTunnelName.toLowerCase())
      );
      return <tr key={group.key} data-tunnel-id={String(group.id)} className={isTarget ? "is-highlighted" : ""}><td className="fm-primary-cell"><div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><strong>{group.name}</strong>{group.isBidirectional ? <Badge tone="info">双向</Badge> : null}</div>{group.description ? <small title={group.description}>{group.description}</small> : null}</td><td><RouteLine hops={routeLineHops(group.primary)} bidirectional={group.isBidirectional} /></td><td><span>{forwardingBillingModeLabel(group.billing_mode)}</span><small className="fm-cell-note" title={`${((group.traffic_multiplier_milli ?? 1000) / 1000).toFixed(2)} 倍 · ${group.port_range_start || "-"}–${group.port_range_end || "-"}`}>{((group.traffic_multiplier_milli ?? 1000) / 1000).toFixed(2)} 倍 · {group.port_range_start || "-"}–{group.port_range_end || "-"}</small></td><td><span>{group.max_total_forwards ? `${group.active_forwards}/${group.max_total_forwards} 条转发` : "不限制"}</span><small className="fm-cell-note">{group.grant_count} 份授权</small></td><td><Badge tone={stateTone(group.state)}>{stateLabel(group.state)}</Badge></td><td><div className="fm-row-actions">{onCreateForward ? <IconButton label={`使用 ${group.name} 创建转发`} disabled={isWorking || group.state !== "active"} onClick={() => onCreateForward(group)}><Plus size={18} /></IconButton> : null}<IconButton label={`编辑 ${group.name}`} disabled={isWorking} onClick={() => onEdit(group)}><Pencil size={18} /></IconButton>{group.state !== "active" ? <IconButton label={`恢复 ${group.name}`} disabled={isWorking} onClick={() => void changeState(group, "active")}><CirclePlay size={18} /></IconButton> : <IconButton label={`停止 ${group.name} 新建`} disabled={isWorking} onClick={() => void changeState(group, "draining")}><CirclePause size={18} /></IconButton>}<IconButton label={`删除 ${group.name}`} disabled={isWorking} onClick={() => onDelete(group)}><Trash2 size={18} /></IconButton></div></td></tr>;
    })}</tbody></table></div></Surface>}
  </div>;
}

export function RouteLine({ hops, bidirectional = false }: { hops: Array<{ name: string; tone?: "good" | "warn"; members?: Array<{ name: string }>; strategy?: TunnelHopStrategy }>; bidirectional?: boolean }) {
  return <div className="fm-route-line">{hops.map((hop, index) => {
    const grouped = (hop.members?.length ?? 0) > 1;
    const isEntryGroup = grouped && index === 0;
    const kind = isEntryGroup ? "is-entry-group" : hop.strategy === "round_robin" ? "is-balance-group" : hop.strategy === "lowest_latency" ? "is-latency-group" : "is-failover-group";
    const title = grouped ? hop.members!.map((m) => m.name).join(" / ") : hop.name;
    return <span key={`${hop.name}-${index}`} className="fm-route-step">
      {grouped
        ? (() => {
            const visible = hop.members!.slice(0, 3);
            const hidden = hop.members!.length - visible.length;
            return <span className={`fm-hop-group ${kind}`} title={title} aria-label={title}>
              {visible.map((m, i) => <span key={`${m.name}-${i}`} className="fm-hop fm-hop-member" style={{ animationDelay: `${i * 0.45}s` }} title={m.name}><i className="fm-hop-dot" aria-hidden="true" />{m.name}</span>)}
              {hidden > 0 ? <span className="fm-hop fm-hop-member fm-hop-more" title={title}>+{hidden} 台</span> : null}
            </span>;
          })()
        : <span className={`fm-hop ${hop.tone ? `is-${hop.tone}` : ""}`} title={hop.name}>{hop.name}</span>}
      {index < hops.length - 1 ? <span className="fm-route-arrow">{bidirectional ? <ArrowLeftRight size={15} /> : <ArrowRight size={15} />}</span> : null}
    </span>;
  })}</div>;
}

export function routeLineHops(template: TunnelTemplate | undefined, servers: RemoteServer[] = []) {
  return routeHopGroups(template, servers).map((g) => ({
    name: g.members[0]?.name ?? "",
    members: g.members,
    strategy: g.strategy,
    tone: g.members.some((m) => m.status && ["online", "connected"].includes(m.status)) ? "good" as const : undefined,
  }));
}

export function forwardRouteLineHops(
  template: TunnelTemplate,
  entries: Array<{ name?: string }>,
  forwardHops?: ForwardHop[],
) {
  const hops = routeLineHops(template);
  // The forward's own hops are flat member rows (position + member_index).
  // When the template could not be matched (only a flat route placeholder)
  // or does not describe this forward, group those rows by position so an
  // exit/middle failover group renders as a frame, not serial hops.
  if (forwardHops?.length) {
    const grouped = routeLineHops({
      ...template,
      route: undefined,
      hops: forwardHops.map((hop) => ({
        position: hop.position,
        member_index: hop.member_index,
        priority: hop.priority,
        weight: hop.weight,
        strategy: hop.strategy,
        server_id: hop.server_id ?? 0,
        server_name: hop.server_name,
        connect_host: hop.connect_host,
        members: hop.members?.map((m) => ({
          server_id: m.server_id ?? 0,
          server_name: m.server_name || m.name,
          priority: m.priority,
          weight: m.weight,
          connect_host: m.connect_host,
          status: m.status,
        })),
      })),
    });
    const flatNames = (list: typeof hops) => list.flatMap((h) => (h.members?.length ? h.members.map((m) => m.name) : [h.name]));
    const templateNames = flatNames(hops);
    const forwardNames = flatNames(grouped);
    const templateGrouped = hops.some((h) => (h.members?.length ?? 0) > 1);
    const forwardGrouped = grouped.some((h) => (h.members?.length ?? 0) > 1);
    const describesForward = templateNames.length === forwardNames.length
      && templateNames.every((name, i) => name === forwardNames[i]);
    const strategiesMatch = hops.length === grouped.length
      && hops.every((h, i) => !grouped[i].strategy || h.strategy === grouped[i].strategy);
    if (forwardGrouped && (!templateGrouped || !describesForward || !strategiesMatch)) return grouped;
    if (!hops.length) return grouped;
  }
  const entryNames = entries.map((e) => e.name).filter((n): n is string => Boolean(n));
  if (entryNames.length > 1 && !hops.some((h) => (h.members?.length ?? 0) > 1)) {
    const rest = hops.filter((h) => !entryNames.includes(h.name));
    return [{ name: entryNames[0], members: entryNames.map((name) => ({ name })), strategy: "failover" as TunnelHopStrategy }, ...rest];
  }
  return hops;
}

function TemplateDialog({ templateGroup, servers, onClose, onComplete }: { templateGroup?: TunnelTemplateGroup; servers: RemoteServer[]; onClose: () => void; onComplete: () => Promise<void> }) {
  const eligible = servers.filter((server) => !server.is_federated && server.xray_mode !== "probe");
  const initialDraft = useMemo(() => templateGroup ? templateDraftFrom(templateGroup) : defaultTemplateDraft(), [templateGroup]);
  const [draft, setDraft] = useState<TemplateDraft>(() => initialDraft);
  const [nextServer, setNextServer] = useState(String(eligible[0]?.id || ""));
  const [preflight, setPreflight] = useState<PreflightResult | null>(null);
  const [error, setError] = useState("");
  const [working, setWorking] = useState<"preflight" | "create" | "update" | "">("");
  const usedServerIDs = draft.hopGroups.flatMap((g) => g.members.map((m) => m.serverID));
  const selectedServers = draft.hopGroups.map((g) => eligible.find((server) => server.id === g.members[0]?.serverID)).filter((server): server is RemoteServer => Boolean(server));
  const available = eligible.filter((server) => !usedServerIDs.includes(server.id));
  const [expandedGroup, setExpandedGroup] = useState<number | null>(null);
  const [memberPick, setMemberPick] = useState<Record<number, string>>({});
  const portStart = Number(draft.portStart);
  const portEnd = Number(draft.portEnd);
  const validPorts = Number.isInteger(portStart) && Number.isInteger(portEnd) && portStart >= 1 && portEnd <= 65535 && portStart <= portEnd;
  const isBidirectional = draft.directionMode === "bidirectional";
  const hasMinBidirectionalServers = draft.hopGroups.length >= 2;
  const reverseServerIDs = useMemo(() => draft.hopGroups.map((g) => g.members[0]?.serverID).filter(Boolean).reverse() as number[], [draft.hopGroups]);

  const validHops = isBidirectional ? hasMinBidirectionalServers : draft.hopGroups.length >= 1;
  const valid = draft.name.trim().length > 0 && validHops && draft.hopGroups.length <= 8 && draft.hopGroups.every((g) => g.members.length >= 1 && g.members.length <= 4) && validPorts && Number(draft.multiplier) > 0;
  const isDirty = !templateGroup || (
    draft.name.trim() !== initialDraft.name.trim() ||
    draft.description.trim() !== initialDraft.description.trim() ||
    draft.directionMode !== initialDraft.directionMode ||
    draft.billingMode !== initialDraft.billingMode ||
    Math.round(Number(draft.multiplier) * 1000) !== Math.round(Number(initialDraft.multiplier) * 1000) ||
    (Math.max(0, Number(draft.maxForwards) || 0)) !== (Math.max(0, Number(initialDraft.maxForwards) || 0)) ||
    Number(draft.portStart) !== Number(initialDraft.portStart) ||
    Number(draft.portEnd) !== Number(initialDraft.portEnd) ||
    draft.ecmpSensitivity !== initialDraft.ecmpSensitivity ||
    JSON.stringify(draft.hopGroups) !== JSON.stringify(initialDraft.hopGroups)
  );

  const payload = (reverse = false, template?: TunnelTemplate) => ({
    name: draft.name.trim(),
    description: draft.description.trim(),
    state: template?.state || "active",
    billing_mode: draft.billingMode,
    traffic_multiplier_milli: Math.round(Number(draft.multiplier) * 1000),
    max_total_forwards: Math.max(0, Number(draft.maxForwards) || 0),
    port_range_start: Number(draft.portStart),
    port_range_end: Number(draft.portEnd),
    ecmp_sensitivity: draft.ecmpSensitivity,
    server_ids: reverse ? reverseServerIDs : draft.hopGroups.map((g) => g.members[0]?.serverID),
    hops: (reverse ? [...draft.hopGroups].reverse() : draft.hopGroups).map((g, hopIndex) => ({
      // Entry group is dual-active (same port on every member); it has no
      // failover/round-robin choice, so always submit the neutral strategy.
      strategy: g.members.length > 1 ? (hopIndex === 0 ? "failover" : g.strategy) : "single",
      members: g.members.map((m, i) => ({ server_id: m.serverID, priority: i, weight: Math.max(1, m.weight || 1) })),
    })),
    ...(template ? { version: template.version ?? 1 } : {}),
  });
  const update = <K extends keyof TemplateDraft>(key: K, value: TemplateDraft[K]) => { setDraft((current) => ({ ...current, [key]: value })); setPreflight(null); };
  const setGroups = (groups: TemplateDraft["hopGroups"]) => {
    setDraft((current) => ({ ...current, hopGroups: groups, serverIDs: groups.map((g) => g.members[0]?.serverID).filter(Boolean) as number[] }));
    setPreflight(null);
  };
  const addServer = () => {
    const id = Number(nextServer);
    if (!id || usedServerIDs.includes(id) || draft.hopGroups.length >= 8) return;
    setGroups([...draft.hopGroups, { strategy: "single", members: [{ serverID: id, weight: 1 }] }]);
    const following = available.find((server) => server.id !== id);
    setNextServer(String(following?.id || ""));
  };
  const moveServer = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= draft.hopGroups.length) return;
    const next = [...draft.hopGroups];
    [next[index], next[target]] = [next[target], next[index]];
    setGroups(next);
  };
  const addMember = (groupIndex: number) => {
    const id = Number(memberPick[groupIndex]);
    if (!id || usedServerIDs.includes(id)) return;
    setGroups(draft.hopGroups.map((g, i) => i === groupIndex
      ? { strategy: g.strategy === "single" ? "failover" : g.strategy, members: [...g.members, { serverID: id, weight: 1 }] }
      : g));
    setMemberPick((cur) => ({ ...cur, [groupIndex]: "" }));
    if (Number(nextServer) === id) {
      const following = available.find((server) => server.id !== id);
      setNextServer(String(following?.id || ""));
    }
  };
  const moveMember = (groupIndex: number, memberIndex: number, direction: -1 | 1) => {
    const group = draft.hopGroups[groupIndex];
    const target = memberIndex + direction;
    if (!group || target < 0 || target >= group.members.length) return;
    const members = [...group.members];
    [members[memberIndex], members[target]] = [members[target], members[memberIndex]];
    setGroups(draft.hopGroups.map((g, i) => i === groupIndex ? { ...g, members } : g));
  };
  const removeMember = (groupIndex: number, memberIndex: number) => {
    const group = draft.hopGroups[groupIndex];
    if (!group) return;
    if (group.members.length <= 1) {
      setGroups(draft.hopGroups.filter((_, i) => i !== groupIndex));
      setExpandedGroup(null);
      return;
    }
    const members = group.members.filter((_, i) => i !== memberIndex);
    setGroups(draft.hopGroups.map((g, i) => i === groupIndex ? { strategy: members.length > 1 ? g.strategy : "single", members } : g));
  };
  const runPreflight = async () => {
    if (!valid) return;
    setWorking("preflight"); setError("");
    try {
      const response = await api.post<unknown>("/api/admin/tunnel-templates/preflight", payload(false), { idempotencyKey: idempotencyKey() });
      const forwardResult = responseObject<PreflightResult>(response, "preflight", "result");
      if (forwardResult.success === false || forwardResult.ready === false) {
        setPreflight(forwardResult);
        return;
      }
      if (isBidirectional && hasMinBidirectionalServers) {
        const reverseResponse = await api.post<unknown>("/api/admin/tunnel-templates/preflight", payload(true), { idempotencyKey: idempotencyKey() });
        const reverseResult = responseObject<PreflightResult>(reverseResponse, "preflight", "result");
        if (reverseResult.success === false || reverseResult.ready === false) {
          setPreflight({
            ...reverseResult,
            message: `反向路线预检未通过: ${reverseResult.message || "请检查反向跳点服务器状态"}`,
          });
          return;
        }
        setPreflight({
          ...forwardResult,
          message: "路线预检通过（正反双向均已验证可用）",
        });
      } else {
        setPreflight(forwardResult);
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : "隧道预检失败"); }
    finally { setWorking(""); }
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!valid || (templateGroup && !isDirty)) return;
    if (!templateGroup && (!preflight || preflight.success === false || preflight.ready === false)) return;
    setWorking(templateGroup ? "update" : "create"); setError("");
    try {
      if (templateGroup) {
        const wasBidirectional = templateGroup.isBidirectional && Boolean(templateGroup.partner);
        if (wasBidirectional && !isBidirectional) {
          // Delete the reverse partner first: the backend refuses while it
          // still carries forwards/grants, before anything else changes.
          await api.put(`/api/admin/tunnel-templates/${encodeURIComponent(resourceID(templateGroup.primary))}/direction`, { direction: "single", partner_id: String(resourceID(templateGroup.partner!)) }, { idempotencyKey: idempotencyKey() });
          await api.put(`/api/admin/tunnel-templates/${encodeURIComponent(resourceID(templateGroup.primary))}`, payload(false, templateGroup.primary), { idempotencyKey: idempotencyKey() });
        } else {
          await api.put(`/api/admin/tunnel-templates/${encodeURIComponent(resourceID(templateGroup.primary))}`, payload(false, templateGroup.primary), { idempotencyKey: idempotencyKey() });
          if (wasBidirectional) {
            await api.put(`/api/admin/tunnel-templates/${encodeURIComponent(resourceID(templateGroup.partner!))}`, payload(true, templateGroup.partner), { idempotencyKey: idempotencyKey() });
          } else if (isBidirectional && hasMinBidirectionalServers) {
            await api.put(`/api/admin/tunnel-templates/${encodeURIComponent(resourceID(templateGroup.primary))}/direction`, { direction: "bidirectional" }, { idempotencyKey: idempotencyKey() });
          }
        }
      } else {
        await api.post("/api/admin/tunnel-templates", payload(false), { idempotencyKey: idempotencyKey() });
        if (isBidirectional && hasMinBidirectionalServers) {
          await api.post("/api/admin/tunnel-templates", payload(true), { idempotencyKey: idempotencyKey() });
        }
      }
      await onComplete();
    }
    catch (reason) { setError(reason instanceof Error ? reason.message : (templateGroup ? "隧道修改失败" : "隧道创建失败")); setWorking(""); }
  };
  return <Dialog title={templateGroup ? (templateGroup.isBidirectional ? "编辑双向隧道" : "编辑隧道模板") : "创建隧道模板"} description={templateGroup ? "修改隧道名称、服务器路线、倍率与端口范围等配置。" : "按真实流量方向，从入口到出口排列 1 至 8 跳；入口跳可加并行成员做双入口。"} onClose={onClose} wide dismissible={!working}>
    <form className="fm-form" onSubmit={(event) => void submit(event)}>
      {error ? <ErrorState message={error} /> : null}
      <div className="fm-form-grid"><Field label="隧道名称"><input required value={draft.name} onChange={(event) => update("name", event.target.value)} placeholder="例如：香港-日本-洛杉矶" /></Field><Field label="备注"><input value={draft.description} onChange={(event) => update("description", event.target.value)} placeholder="用途或线路说明" /></Field></div>
      <fieldset className="fm-route-editor"><legend>服务器路线</legend><div className="fm-route-add"><Field label="添加受管服务器"><select value={nextServer} onChange={(event) => setNextServer(event.target.value)} disabled={!available.length || draft.hopGroups.length >= 8}><option value="">选择服务器</option>{available.map((server) => <option key={server.id} value={server.id}>{server.name} · {isServerOnline(server) ? "在线" : "离线"}</option>)}</select></Field><Button type="button" variant="secondary" onClick={addServer} disabled={!nextServer || draft.hopGroups.length >= 8}><Plus size={17} />加入路线</Button></div>
        {draft.hopGroups.length ? <ol className="fm-route-editor-list">{draft.hopGroups.map((group, index) => {
          const first = eligible.find((server) => server.id === group.members[0]?.serverID);
          const expanded = expandedGroup === index || group.members.length > 1;
          const isEntry = index === 0;
          const role = isEntry && draft.hopGroups.length === 1
            ? (group.members.length > 1 ? "多入口直连（入口兼出口）" : "入口兼出口服务器")
            : isEntry ? (group.members.length > 1 ? "双入口（双活）" : "入口服务器")
            : index === draft.hopGroups.length - 1 ? "出口服务器" : `中转第 ${index} 跳`;
          return <li key={`${group.members[0]?.serverID}-${index}`} className={expanded ? "is-hop-group" : ""}>
            <span className="fm-hop-index">{index + 1}</span>
            <span className="fm-hop-group-main">
              <strong>{group.members.map((m) => eligible.find((sv) => sv.id === m.serverID)?.name || `服务器 #${m.serverID}`).join(" + ")}</strong>
              <small>{role}{group.members.length > 1 ? (isEntry ? ` · ${group.members.length} 台同端口双活` : ` · ${strategyLabel(group.strategy)} · ${group.members.length} 台并行`) : first ? ` · ${isServerOnline(first) ? "Agent 在线" : "Agent 离线"}` : ""}</small>
              {expanded ? <span className="fm-hop-group-body">
                {isEntry ? null : <div className="fm-strategy-bar">
                <span className="fm-strategy-switch" role="group" aria-label={`第 ${index + 1} 跳策略`}>
                  <button type="button" className={group.strategy !== "round_robin" && group.strategy !== "lowest_latency" ? "is-active" : ""} onClick={() => setGroups(draft.hopGroups.map((g, i) => i === index ? { ...g, strategy: "failover" } : g))}>故障转移</button>
                  <button type="button" className={group.strategy === "round_robin" ? "is-active" : ""} onClick={() => setGroups(draft.hopGroups.map((g, i) => i === index ? { ...g, strategy: "round_robin" } : g))}>负载均衡</button>
                  <button type="button" className={group.strategy === "lowest_latency" ? "is-active" : ""} onClick={() => setGroups(draft.hopGroups.map((g, i) => i === index ? { ...g, strategy: "lowest_latency" } : g))}>最低延迟优选</button>
                </span>
                <small className="fm-strategy-hint">{group.strategy === "round_robin" ? "新连接按权重分发到健康成员，故障成员自动摘除。" : group.strategy === "lowest_latency" ? "按延迟+稳定性综合指数（ECMP快档/抖动/丢包）优选，15 ms 防抖容差；多跳自动启用全局 DAG 最优路径。" : "优先走第一台，故障时秒级切到下一台，恢复后回切。"}</small>
                </div>}
                {group.members.map((member, memberIndex) => {
                  const server = eligible.find((sv) => sv.id === member.serverID);
                  return <span className="fm-hop-member-row" key={member.serverID}>
                    <span className="fm-hop-member-name"><strong>{server?.name || `服务器 #${member.serverID}`}</strong><small>{isEntry ? `入口成员 ${memberIndex + 1} · 双活` : memberIndex === 0 ? "主成员" : `备成员 ${memberIndex}`} · {server && isServerOnline(server) ? "在线" : "离线"}</small></span>
                    {!isEntry && group.strategy === "round_robin" ? <label className="fm-hop-weight">权重<input type="number" min="1" max="100" value={member.weight} aria-label={`${server?.name || member.serverID} 权重`} onChange={(event) => setGroups(draft.hopGroups.map((g, i) => i === index ? { ...g, members: g.members.map((m, mi) => mi === memberIndex ? { ...m, weight: Math.max(1, Math.min(100, Number(event.target.value) || 1)) } : m) } : g))} /></label> : null}
                    <span className="fm-hop-member-actions">
                      <IconButton type="button" label={`上移成员 ${server?.name || member.serverID}`} disabled={memberIndex === 0} onClick={() => moveMember(index, memberIndex, -1)}><ArrowUp size={15} /></IconButton>
                      <IconButton type="button" label={`下移成员 ${server?.name || member.serverID}`} disabled={memberIndex === group.members.length - 1} onClick={() => moveMember(index, memberIndex, 1)}><ArrowDown size={15} /></IconButton>
                      <IconButton type="button" label={`移除成员 ${server?.name || member.serverID}`} onClick={() => removeMember(index, memberIndex)}><X size={15} /></IconButton>
                    </span>
                  </span>;
                })}
                {group.members.length < 8 ? <span className="fm-hop-member-add">
                  <select aria-label={isEntry ? "为入口跳选择并行入口" : `为第 ${index + 1} 跳选择并行成员`} value={memberPick[index] || ""} onChange={(event) => setMemberPick((cur) => ({ ...cur, [index]: event.target.value }))} disabled={!available.length}>
                    <option value="">{isEntry ? "选择并行入口" : "选择并行成员"}</option>
                    {available.map((server) => <option key={server.id} value={server.id}>{server.name} · {isServerOnline(server) ? "在线" : "离线"}</option>)}
                  </select>
                  <Button type="button" variant="secondary" disabled={!memberPick[index]} onClick={() => addMember(index)}><Plus size={15} />添加</Button>
                </span> : null}
              </span> : null}
              {!expanded ? <button type="button" className="fm-add-member-link" onClick={() => setExpandedGroup(index)}>{isEntry ? "+ 添加并行入口（双入口）" : "+ 添加并行成员"}</button> : null}
            </span>
            <div><IconButton type="button" label={`上移 ${first?.name || index + 1}`} disabled={index === 0} onClick={() => moveServer(index, -1)}><ArrowUp size={16} /></IconButton><IconButton type="button" label={`下移 ${first?.name || index + 1}`} disabled={index === draft.hopGroups.length - 1} onClick={() => moveServer(index, 1)}><ArrowDown size={16} /></IconButton><IconButton type="button" label={`移除 ${first?.name || index + 1}`} onClick={() => setGroups(draft.hopGroups.filter((_, i) => i !== index))}><X size={16} /></IconButton></div>
          </li>;
        })}</ol> : <EmptyState icon={<Server size={22} />} title="尚未选择服务器" description="第一跳为用户入口（可加并行入口做双入口），最后一跳连接目标节点" />}
        {draft.hopGroups.length > 0 ? (
          <TunnelRouteFlowPreview
            hopGroups={draft.hopGroups.map((g) => ({
              strategy: g.strategy,
              members: g.members.map((m, mi) => {
                const srv = eligible.find((sv) => sv.id === m.serverID);
                return {
                  id: m.serverID,
                  name: srv?.name || `服务器 #${m.serverID}`,
                  status: srv && isServerOnline(srv) ? "online" : "offline",
                  weight: m.weight,
                  priority: mi,
                };
              }),
            }))}
            bidirectional={isBidirectional && hasMinBidirectionalServers}
            ecmpSensitivity={draft.ecmpSensitivity}
          />
        ) : null}
      </fieldset>
      <Field
        label="路线方向"
        hint={
          !hasMinBidirectionalServers
            ? "单跳隧道只能单向（哪怕这一跳是多入口直连），添加第 2 跳后可切换双向"
            : isBidirectional
              ? (!templateGroup
                ? "将同时创建正向与反向两条独立隧道模板（共用相同名称）"
                : !templateGroup.isBidirectional
                  ? "保存后将生成反向镜像模板，正向模板与已有转发不受影响"
                  : "双向对称模式（正反镜像将同步修改保存）")
              : (templateGroup?.isBidirectional
                ? "保存后将删除反向镜像模板（反向仍有转发或授权时会阻止保存）"
                : "单向：仅从入口跳到出口跳")
        }
      >
        <select
          value={draft.directionMode}
          aria-label="路线方向"
          onChange={(event) => update("directionMode", event.target.value as TemplateDraft["directionMode"])}
        >
          <option value="single">单向隧道（仅从入口跳到出口跳）</option>
          <option value="bidirectional" disabled={!hasMinBidirectionalServers}>双向对称（一键同时生成反向镜像）</option>
        </select>
      </Field>
      <div className="fm-form-grid fm-form-grid-four"><Field label="计费方向"><select value={draft.billingMode} onChange={(event) => update("billingMode", event.target.value as TemplateDraft["billingMode"])}><option value="both">双向</option><option value="upload">仅算上行</option><option value="download">仅算下行</option></select></Field><Field label="流量倍率"><input type="number" min="0.01" step="0.01" value={draft.multiplier} onChange={(event) => update("multiplier", event.target.value)} /></Field><Field label="最大总转发数" hint="0 表示不限"><input type="number" min="0" value={draft.maxForwards} onChange={(event) => update("maxForwards", event.target.value)} /></Field><Field label="网络类型"><select value="tcp_udp" disabled><option value="tcp_udp">TCP + UDP</option></select></Field></div>
      <div className="fm-form-grid fm-form-grid-three"><Field label="端口范围起点" hint="仅限制可选端口，不会预占整段范围（1–65535）"><input type="number" min="1" max="65535" value={draft.portStart} onChange={(event) => update("portStart", event.target.value)} /></Field><Field label="端口范围终点" hint="未被实际转发使用的端口仍可用于节点"><input type="number" min="1" max="65535" value={draft.portEnd} onChange={(event) => update("portEnd", event.target.value)} /></Field><Field label="ECMP 灵敏度" hint={draft.ecmpSensitivity === "ultra" ? "捕捉 ≥0.3 ms 微小分档，极度追求最低延迟" : draft.ecmpSensitivity === "high" ? "捕捉 ≥0.8 ms 分档，适合港台等低延迟线路" : "保守防误报（≥2.0 ms 或 5%），适合跨国/波动线路"}><select aria-label="ECMP 灵敏度" value={draft.ecmpSensitivity} onChange={(event) => update("ecmpSensitivity", event.target.value as TemplateDraft["ecmpSensitivity"])}><option value="standard">标准</option><option value="high">高灵敏</option><option value="ultra">超灵敏</option></select></Field></div>
      {!validPorts ? <div className="fm-preflight is-bad"><ShieldCheck size={18} /><span><strong>端口范围无效</strong><small>起点和终点须为 1–65535 的整数，且起点不能大于终点</small></span></div> : null}
      {preflight ? <div className={`fm-preflight ${preflight.success === false || preflight.ready === false ? "is-bad" : "is-good"}`}><ShieldCheck size={18} /><span><strong>{preflight.success === false || preflight.ready === false ? "预检未通过" : "路线预检通过"}</strong><small>{preflight.message || "服务器、TCP/UDP 能力与端口范围均可用"}</small>{preflight.warnings?.map((warning) => <small key={warning}>{warning}</small>)}</span></div> : null}
      <div className="dialog-actions"><Button type="button" variant="secondary" onClick={onClose} disabled={Boolean(working)}>取消</Button><Button type="button" variant="secondary" disabled={!valid || Boolean(working)} onClick={() => void runPreflight()}>{working === "preflight" ? <Spinner label="正在预检" /> : <><Zap size={16} />预检路线</>}</Button><Button type="submit" disabled={!valid || (Boolean(templateGroup) && !isDirty) || Boolean(working) || (!templateGroup && (!preflight || preflight.success === false || preflight.ready === false)) || (Boolean(preflight) && (preflight?.success === false || preflight?.ready === false))}>{working === "create" || working === "update" ? <Spinner label="正在保存" /> : templateGroup ? <><Check size={16} />保存修改</> : <><Check size={16} />创建隧道</>}</Button></div>
    </form>
  </Dialog>;
}

function GrantPanel({
  grants,
  templates,
  onCreate,
  onEdit,
  onAction,
  onDelete,
  onBatchDelete,
}: {
  grants: TunnelGrant[];
  templates: TunnelTemplate[];
  onCreate: () => void;
  onEdit: (grant: TunnelGrant) => void;
  onAction: (grant: TunnelGrant, action: "suspend" | "resume") => Promise<void>;
  onDelete: (grant: TunnelGrant) => void;
  onBatchDelete?: (grants: TunnelGrant[], clearSelection: () => void) => void;
}) {
  const [workingID, setWorkingID] = useState<ResourceID | null>(null);
  const [batchWorking, setBatchWorking] = useState(false);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());

  // Filter out admin users: admin has all tunnel permissions by default and does not appear in grants
  const nonAdminGrants = useMemo(() => grants.filter((g) => g.username !== "admin"), [grants]);

  const visibleGrants = useMemo(() => {
    return nonAdminGrants.filter((grant) => {
      const state = grant.effective_state || grant.state || (grant.enabled === false ? "suspended" : "active");
      if (statusFilter !== "all" && state !== statusFilter) return false;
      const isPackage = grant.source_type === "package";
      if (sourceFilter === "package" && !isPackage) return false;
      if (sourceFilter === "manual" && isPackage) return false;
      if (query.trim()) {
        const tName = tunnelName(grant, templates);
        const text = `${grant.username} ${tName}`.toLowerCase();
        if (!text.includes(query.trim().toLowerCase())) return false;
      }
      return true;
    });
  }, [nonAdminGrants, templates, statusFilter, sourceFilter, query]);

  const grantKey = (g: TunnelGrant) => `${g.username}:::${String(resourceID(g))}`;

  const allVisibleSelected = visibleGrants.length > 0 && visibleGrants.every((g) => selectedKeys.has(grantKey(g)));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedKeys(new Set());
    } else {
      const next = new Set(selectedKeys);
      visibleGrants.forEach((g) => next.add(grantKey(g)));
      setSelectedKeys(next);
    }
  };

  const toggleSelect = (key: string) => {
    const next = new Set(selectedKeys);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setSelectedKeys(next);
  };

  const change = async (grant: TunnelGrant, action: "suspend" | "resume") => {
    setWorkingID(resourceID(grant));
    try {
      await onAction(grant, action);
    } finally {
      setWorkingID(null);
    }
  };

  const batchAction = async (action: "suspend" | "resume") => {
    const targets = visibleGrants.filter((g) => {
      if (!selectedKeys.has(grantKey(g))) return false;
      const state = g.effective_state || g.state || (g.enabled === false ? "suspended" : "active");
      if (action === "suspend") return state === "active";
      return state !== "active";
    });
    if (!targets.length) return;
    setBatchWorking(true);
    try {
      for (const g of targets) {
        await onAction(g, action);
      }
      setSelectedKeys(new Set());
    } finally {
      setBatchWorking(false);
    }
  };

  const batchDelete = () => {
    const targets = visibleGrants.filter((g) => selectedKeys.has(grantKey(g)) && g.source_type !== "package");
    if (!targets.length) return;
    if (onBatchDelete) {
      onBatchDelete(targets, () => setSelectedKeys(new Set()));
      return;
    }
    onDelete(targets[0]);
  };

  return (
    <div className="fm-panel">
      <div className="fm-toolbar fm-filter-toolbar">
        <div>
          <strong>用户隧道授权</strong>
          <span>授权仅提供路线使用权，不开放服务器管理权限。管理员写死享有全部路线。</span>
        </div>
        <div className="fm-inline-filters">
          <input
            aria-label="搜索用户或隧道"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索用户名或隧道路线..."
          />
          <select
            aria-label="授权状态筛选"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">全部状态</option>
            <option value="active">运行中</option>
            <option value="suspended">已暂停</option>
          </select>
          <select
            aria-label="授权来源筛选"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
          >
            <option value="all">全部来源</option>
            <option value="manual">手动授权</option>
            <option value="package">套餐隧道</option>
          </select>
          <Button onClick={onCreate}><Plus size={17} />新增授权</Button>
        </div>
      </div>

      {selectedKeys.size > 0 ? (
        <div className="fm-batch-bar">
          <div>
            已选择 <strong>{selectedKeys.size}</strong> 项授权
          </div>
          <div className="fm-batch-actions">
            <Button
              type="button"
              variant="secondary"
              disabled={batchWorking}
              onClick={() => void batchAction("suspend")}
            >
              <CirclePause size={15} />批量暂停
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={batchWorking}
              onClick={() => void batchAction("resume")}
            >
              <CirclePlay size={15} />批量恢复
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={batchWorking}
              onClick={() => void batchDelete()}
            >
              <Trash2 size={15} />批量删除
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={batchWorking}
              onClick={() => setSelectedKeys(new Set())}
            >
              取消选择
            </Button>
          </div>
        </div>
      ) : null}

      {visibleGrants.length === 0 ? (
        <EmptyState
          icon={<UserRound size={25} />}
          title={nonAdminGrants.length ? "没有匹配的隧道授权" : "暂无隧道授权"}
          description={nonAdminGrants.length ? "请调整搜索条件或状态筛选" : "先建立隧道模板，再为用户设置期限与资源上限"}
          action={!nonAdminGrants.length ? <Button onClick={onCreate}><Plus size={17} />新增第一份授权</Button> : undefined}
        />
      ) : (
        <Surface className="table-surface fm-table-surface">
          <div className="table-wrap">
            <table className="fm-table fm-grant-table">
              <thead>
                <tr>
                  <th className="fm-checkbox-col">
                    <input
                      type="checkbox"
                      aria-label="全选授权"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAll}
                    />
                  </th>
                  <th>用户 / 隧道</th>
                  <th>有效期</th>
                  <th>转发限制</th>
                  <th>流量</th>
                  <th>状态</th>
                  <th aria-label="操作" />
                </tr>
              </thead>
              <tbody>
                {visibleGrants.map((grant) => {
                  const id = resourceID(grant);
                  const key = grantKey(grant);
                  const isChecked = selectedKeys.has(key);
                  const state = grant.effective_state || grant.state || (grant.enabled === false ? "suspended" : "active");
                  const packageManaged = grant.source_type === "package";

                  return (
                    <tr key={key} className={isChecked ? "is-selected" : ""}>
                      <td className="fm-checkbox-col">
                        <input
                          type="checkbox"
                          aria-label={`选择 ${grant.username} 的授权`}
                          checked={isChecked}
                          onChange={() => toggleSelect(key)}
                        />
                      </td>
                      <td className="fm-primary-cell">
                        <strong>{grant.username}</strong>
                        <div className="fm-tunnel-name-row">
                          <small>{tunnelName(grant, templates)}</small>
                          {packageManaged ? <Badge tone="info">套餐隧道</Badge> : null}
                        </div>
                      </td>
                      <td>
                        <span>{displayDate(grant.expires_at)}</span>
                        <small className="fm-cell-note">{grant.starts_at ? `${displayDate(grant.starts_at)} 起` : "立即生效"}</small>
                      </td>
                      <td>
                        <span>{grantActiveForwards(grant)}/{grant.max_active_forwards} 条启用</span>
                        <small className="fm-cell-note">{grant.per_forward_speed_mbps ? `${grant.per_forward_speed_mbps} Mbps` : "不限速"} · {grant.per_forward_connection_limit ? `${grant.per_forward_connection_limit} 连接` : "不限连接"}</small>
                      </td>
                      <td>
                        <span>{formatBytes(grantUsedBytes(grant))} / {grant.traffic_limit_bytes ? formatBytes(grant.traffic_limit_bytes) : "不限"}</span>
                        <small className="fm-cell-note">当前版本不自动重置</small>
                      </td>
                      <td>
                        <Badge tone={stateTone(state)}>{stateLabel(state)}</Badge>
                      </td>
                      <td>
                        <div className="fm-row-actions">
                          {packageManaged ? (
                            <Badge tone="neutral" title="套餐隧道禁止从本处修改，请在套餐管理中调整">套餐隧道 · 禁止从本处修改</Badge>
                          ) : (
                            <>
                              <IconButton label={`编辑 ${grant.username} 的隧道授权`} onClick={() => onEdit(grant)}>
                                <Gauge size={18} />
                              </IconButton>
                              {state === "active" ? (
                                <IconButton label={`暂停 ${grant.username} 的隧道授权`} disabled={sameID(workingID, id)} onClick={() => void change(grant, "suspend")}>
                                  <CirclePause size={18} />
                                </IconButton>
                              ) : (
                                <IconButton label={`恢复 ${grant.username} 的隧道授权`} disabled={sameID(workingID, id)} onClick={() => void change(grant, "resume")}>
                                  <CirclePlay size={18} />
                                </IconButton>
                              )}
                              <IconButton label={`撤销 ${grant.username} 的隧道授权`} onClick={() => onDelete(grant)}>
                                <Trash2 size={18} />
                              </IconButton>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Surface>
      )}
    </div>
  );
}

function GrantDialog({
  grant,
  users,
  templates,
  servers = [],
  onClose,
  onComplete,
}: {
  grant?: TunnelGrant;
  users: UserItem[];
  templates: TunnelTemplate[];
  servers?: RemoteServer[];
  onClose: () => void;
  onComplete: () => Promise<void>;
}) {
  const [draft, setDraft] = useState<GrantDraft>(() =>
    grant ? grantDraftFrom(grant, templates) : defaultGrantDraft(users, templates)
  );
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);

  // Filter out admin users from grant creation: admin has full permissions by default
  const eligibleUsers = users.filter((user) => {
    if (user.username === "admin" || user.role === "admin") return false;
    return !isPackageAuthorization(user) || (Boolean(grant) && user.username === draft.username);
  });

  const activeTemplates = templates.filter(
    (template) => template.state === "active" || sameID(resourceID(template), draft.tunnelID)
  );

  const templateGroups = useMemo(() => groupTunnelTemplates(activeTemplates, servers), [activeTemplates, servers]);

  const [tunnelFilter, setTunnelFilter] = useState("");

  const filteredTemplateGroups = useMemo(() => {
    if (!tunnelFilter.trim()) return templateGroups;
    const q = tunnelFilter.trim().toLowerCase();
    return templateGroups.filter((g) => {
      const nameMatch = g.name.toLowerCase().includes(q);
      const descMatch = (g.description || "").toLowerCase().includes(q);
      const hopsMatch = (g.hops || []).some((h) => (h.name || "").toLowerCase().includes(q));
      return nameMatch || descMatch || hopsMatch;
    });
  }, [templateGroups, tunnelFilter]);

  // Selected group keys for batch tunnel granting
  const [selectedGroupKeys, setSelectedGroupKeys] = useState<Set<string>>(() => {
    if (grant) {
      const matchedGroup = templateGroups.find((g) =>
        g.templates.some((t) => sameID(resourceID(t), grant.tunnel_id) || sameID(t.id, grant.tunnel_id))
      );
      return new Set(matchedGroup ? [matchedGroup.key] : []);
    }
    return new Set(templateGroups[0] ? [templateGroups[0].key] : []);
  });

  const toggleGroupSelection = (key: string) => {
    setSelectedGroupKeys((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectAllGroups = () => {
    if (tunnelFilter.trim()) {
      setSelectedGroupKeys((current) => {
        const next = new Set(current);
        filteredTemplateGroups.forEach((g) => next.add(g.key));
        return next;
      });
    } else {
      setSelectedGroupKeys(new Set(templateGroups.map((g) => g.key)));
    }
  };

  const clearAllGroups = () => {
    if (tunnelFilter.trim()) {
      setSelectedGroupKeys((current) => {
        const next = new Set(current);
        filteredTemplateGroups.forEach((g) => next.delete(g.key));
        return next;
      });
    } else {
      setSelectedGroupKeys(new Set());
    }
  };

  const selectedUser = users.find((user) => user.username === draft.username);

  // Target template IDs representing all directions of all selected groups
  const targetTemplateIDs = useMemo(() => {
    return templateGroups
      .filter((g) => selectedGroupKeys.has(g.key))
      .flatMap((g) => g.templates.map((t) => resourceID(t)));
  }, [templateGroups, selectedGroupKeys]);

  const isPackageManaged = grant?.source_type === "package";

  const valid =
    !isPackageManaged &&
    Boolean(selectedUser && !isPackageAuthorization(selectedUser)) &&
    Boolean(draft.username) &&
    (Boolean(grant) ? Boolean(draft.tunnelID) : targetTemplateIDs.length > 0) &&
    Boolean(draft.startsAt) &&
    Number(draft.maxForwards) >= 1 &&
    Number(draft.speedMbps) >= 0 &&
    Number(draft.trafficGB) >= 0 &&
    (!draft.expiresAt || new Date(draft.expiresAt).getTime() > new Date(draft.startsAt).getTime());

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!valid) return;
    setWorking(true);
    setError("");

    try {
      const base = `/api/admin/users/${encodeURIComponent(draft.username)}/tunnel-grants`;
      if (grant) {
        const payload = {
          tunnel_id: draft.tunnelID,
          enabled: grant.enabled ?? true,
          starts_at: new Date(draft.startsAt).toISOString(),
          expires_at: draft.expiresAt ? new Date(draft.expiresAt).toISOString() : null,
          max_active_forwards: Number(draft.maxForwards),
          per_forward_speed_mbps: Number(draft.speedMbps),
          per_forward_connection_limit: 0,
          traffic_limit_bytes: Math.round(Number(draft.trafficGB) * 1024 ** 3),
          billing_mode_override: draft.billingMode,
          allow_custom_public_target: false,
          version: grant.version ?? 1,
        };
        await api.put(`${base}/${encodeURIComponent(resourceID(grant))}`, payload, { idempotencyKey: idempotencyKey() });
      } else {
        for (const tid of targetTemplateIDs) {
          const payload = {
            tunnel_id: String(tid),
            enabled: true,
            starts_at: new Date(draft.startsAt).toISOString(),
            expires_at: draft.expiresAt ? new Date(draft.expiresAt).toISOString() : null,
            max_active_forwards: Number(draft.maxForwards),
            per_forward_speed_mbps: Number(draft.speedMbps),
            per_forward_connection_limit: 0,
            traffic_limit_bytes: Math.round(Number(draft.trafficGB) * 1024 ** 3),
            billing_mode_override: draft.billingMode,
            allow_custom_public_target: false,
          };
          await api.post(base, payload, { idempotencyKey: idempotencyKey() });
        }
      }
      await onComplete();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "隧道授权保存失败");
      setWorking(false);
    }
  };

  const update = <K extends keyof GrantDraft>(key: K, value: GrantDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  return (
    <Dialog
      title={grant ? "编辑隧道授权" : "新增隧道授权"}
      description="限制对单个用户生效，不会改变隧道模板或服务器权限。"
      onClose={onClose}
      wide
      dismissible={!working}
    >
      <form className="fm-form" onSubmit={(event) => void submit(event)}>
        {error ? <ErrorState message={error} /> : null}
        {isPackageManaged ? (
          <ErrorState message="套餐授权的隧道禁止从本处修改，请前往套餐管理调整。" />
        ) : null}

        {grant ? (
          <div className="fm-form-grid">
            <Field label="授权用户">
              <select
                value={draft.username}
                disabled
                onChange={(event) => update("username", event.target.value)}
              >
                <option value="">选择用户</option>
                {eligibleUsers.map((user) => (
                  <option key={user.username} value={user.username}>
                    {user.nickname || user.username} ({user.username})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="隧道线路">
              <input
                disabled
                value={tunnelName(grant, templates)}
                readOnly
              />
            </Field>
          </div>
        ) : (
          <Field label="授权用户" className="fm-field-full">
            <select
              value={draft.username}
              onChange={(event) => update("username", event.target.value)}
            >
              <option value="">选择用户</option>
              {eligibleUsers.map((user) => (
                <option key={user.username} value={user.username}>
                  {user.nickname || user.username} ({user.username})
                </option>
              ))}
            </select>
          </Field>
        )}

        {!grant ? (
          <div className="fm-tunnel-selection-container">
            <div className="fm-tunnel-selection-header">
              <div className="fm-tunnel-selection-title">
                <strong>选择授权隧道路线</strong>
                <span className="fm-selection-hint">（可多选 · 双向隧道自动双向授权）</span>
              </div>
              <div className="fm-tunnel-selection-actions">
                <div className="fm-tunnel-search-box">
                  <Search size={14} className="fm-tunnel-search-icon" />
                  <input
                    type="text"
                    aria-label="搜索隧道路线"
                    placeholder="快速筛选隧道..."
                    value={tunnelFilter}
                    onChange={(e) => setTunnelFilter(e.target.value)}
                  />
                  {tunnelFilter ? (
                    <button
                      type="button"
                      aria-label="清空搜索"
                      className="fm-tunnel-search-clear"
                      onClick={() => setTunnelFilter("")}
                    >
                      <X size={12} />
                    </button>
                  ) : null}
                </div>
                <Button type="button" variant="ghost" onClick={selectAllGroups}>全选所有</Button>
                <Button type="button" variant="ghost" onClick={clearAllGroups}>清空选择</Button>
              </div>
            </div>
            <div className="fm-tunnel-selection-list">
              {filteredTemplateGroups.length === 0 ? (
                <div className="fm-tunnel-empty-notice">
                  {templateGroups.length === 0 ? "暂无可授权的隧道线路" : "未找到匹配的隧道路线"}
                </div>
              ) : (
                filteredTemplateGroups.map((group) => {
                  const isChecked = selectedGroupKeys.has(group.key);
                  const hops = group.hops || [];
                  const routeText = hops.length > 0
                    ? (group.isBidirectional ? ` (${hops.map((h) => h.name).join(" ⇄ ")})` : ` (${hops.map((h) => h.name).join(" → ")})`)
                    : "";
                  return (
                    <label
                      key={group.key}
                      className={`fm-tunnel-option-item ${isChecked ? "is-selected" : ""}`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleGroupSelection(group.key)}
                      />
                      <div className="fm-tunnel-option-content">
                        <div className="fm-tunnel-option-title">
                          <span title={group.name + routeText}>{group.name}{routeText}</span>
                          {group.isBidirectional ? <Badge tone="info">双向对称</Badge> : null}
                        </div>
                        <div className="fm-tunnel-option-desc" title={group.description || undefined}>
                          {group.description || `${group.isBidirectional ? "双向" : ""}${hops.length ? `${hops.length} 跳线路` : "直连线路"}`}
                        </div>
                      </div>
                    </label>
                  );
                })
              )}
            </div>
            <div className="fm-tunnel-selection-footer">
              <small className="fm-cell-note">
                已选中 <strong>{selectedGroupKeys.size}</strong> 组隧道
                {targetTemplateIDs.length > selectedGroupKeys.size ? (
                  <>（含双向对称隧道，共将为用户开通 <strong>{targetTemplateIDs.length}</strong> 条单向/反向路线）</>
                ) : null}
              </small>
              {templateGroups.length > 4 ? (
                <small className="fm-scroll-tip">
                  共 {templateGroups.length} 组路线（面板支持上下滚动）
                </small>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="fm-form-grid">
          <Field label="生效时间">
            <input
              type="datetime-local"
              value={draft.startsAt}
              onChange={(event) => update("startsAt", event.target.value)}
            />
          </Field>
          <Field label="到期时间" hint="留空表示长期">
            <input
              type="datetime-local"
              value={draft.expiresAt}
              onChange={(event) => update("expiresAt", event.target.value)}
            />
          </Field>
        </div>
        <div className="fm-form-grid fm-form-grid-four">
          <Field label="最大启用转发">
            <input
              type="number"
              min="1"
              value={draft.maxForwards}
              onChange={(event) => update("maxForwards", event.target.value)}
            />
          </Field>
          <Field label="每转发限速 Mbps" hint="0 表示不限">
            <input
              type="number"
              min="0"
              step="0.1"
              value={draft.speedMbps}
              onChange={(event) => update("speedMbps", event.target.value)}
            />
          </Field>
          <Field label="每转发连接数" hint="当前节点组件暂不支持">
            <input type="number" min="0" value="0" disabled />
          </Field>
          <Field label="授权总流量 GB" hint="0 表示不限">
            <input
              type="number"
              min="0"
              step="0.1"
              value={draft.trafficGB}
              onChange={(event) => update("trafficGB", event.target.value)}
            />
          </Field>
        </div>
        <div className="fm-form-grid">
          <Field label="计费方向">
            <select
              value={draft.billingMode}
              onChange={(event) => update("billingMode", event.target.value as ForwardingBillingMode)}
            >
              <option value="both">双向</option>
              <option value="upload">仅算上行</option>
              <option value="download">仅算下行</option>
            </select>
          </Field>
          <Field label="流量重置" hint="当前版本暂不支持">
            <select value="none" disabled>
              <option value="none">不自动重置</option>
            </select>
          </Field>
        </div>
        <div className="fm-capability-note">
          <ShieldCheck size={17} />
          <span>
            转发同时支持 TCP 与 UDP，可配置每条转发的独立限速，并自动选取共同端口或由用户在模板范围内指定端口。连接数限制当前不可用并固定为不限。
          </span>
        </div>
        <div className="dialog-actions">
          <Button type="button" variant="secondary" disabled={working} onClick={onClose}>
            取消
          </Button>
          <Button type="submit" disabled={!valid || working}>
            {working ? <Spinner label="正在保存" /> : <><Check size={16} />保存授权</>}</Button>
        </div>
      </form>
    </Dialog>
  );
}

export function ForwardEditDialog({
  forward,
  nodes,
  servers = [],
  templates = [],
  admin = false,
  onClose,
  onComplete,
}: {
  forward: ForwardRule;
  nodes: NodeItem[];
  servers?: RemoteServer[];
  templates?: TunnelTemplate[];
  admin?: boolean;
  onClose: () => void;
  onComplete: () => Promise<void>;
}) {
  const currentEntries = forwardEntries(forward, servers, templates);
  const currentEntry = currentEntries[0] ?? forwardEntry(forward, servers, templates);
  const [copiedEntry, setCopiedEntry] = useState("");
  const isCustom = forward.target_type === "custom";
  const [name, setName] = useState(forward.name || "");
  const [customHost, setCustomHost] = useState(forward.target_host || "");
  const [customPort, setCustomPort] = useState(forward.target_port ? String(forward.target_port) : "");
  const [targetNodeID, setTargetNodeID] = useState(forward.target_node_id ? String(forward.target_node_id) : "");
  const [requestedEntryPort, setRequestedEntryPort] = useState(
    String(forward.allocated_entry_port || forward.entry_port || currentEntry.port || ""),
  );
  const [sourcePortECMPMode, setSourcePortECMPMode] = useState<SourcePortECMPMode>(
    forward.source_port_ecmp_mode || "auto",
  );
  const [sourceCIDRs, setSourceCIDRs] = useState((forward.source_cidrs || []).join("\n"));
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  const parsedPort = Number(requestedEntryPort.trim()) || 0;
  const isPortChanged = parsedPort > 0 && parsedPort !== currentEntry.port;
  const portCheckURL = forward.grant_id && isPortChanged
    ? `/api/user/forwards/port-check?grant_id=${encodeURIComponent(forward.grant_id)}&port=${encodeURIComponent(requestedEntryPort.trim())}`
    : null;
  const portCheck = useDebouncedPortCheck({
    enabled: Boolean(forward.grant_id) && isPortChanged,
    url: portCheckURL,
    port: requestedEntryPort,
    minPort: 1,
    maxPort: 65535,
  });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setError("转发名称不能为空");
      return;
    }
    const parsedCustomPort = Number(customPort.trim()) || 0;
    if (isCustom) {
      if (!customHost.trim()) {
        setError("目标主机地址不能为空");
        return;
      }
      if (parsedCustomPort < 1 || parsedCustomPort > 65535) {
        setError("目标端口必须在 1 至 65535 范围内");
        return;
      }
    }
    if (parsedPort > 0 && (parsedPort < 1 || parsedPort > 65535)) {
      setError("入口端口必须在 1 至 65535 范围内");
      return;
    }
    if (isPortChanged && isPortCheckBlocking(portCheck)) {
      setError("指定入口端口已被占用或无法使用，请修改后重试");
      return;
    }
    setWorking(true);
    setError("");
    try {
      const endpoint = admin
        ? `/api/admin/forwards/${encodeURIComponent(resourceID(forward))}`
        : `/api/user/forwards/${encodeURIComponent(resourceID(forward))}`;
      const cidrs = sourceCIDRs
        .split(/[\n,]/)
        .map((s) => s.trim())
        .filter(Boolean);
      await api.put(
        endpoint,
        {
          name: name.trim(),
          requested_entry_port: parsedPort > 0 ? parsedPort : undefined,
          ...(isCustom
            ? {
                target_type: "custom",
                target_host: customHost.trim(),
                target_port: parsedCustomPort,
                target_node_id: 0,
              }
            : {
                target_node_id: Number(targetNodeID) || undefined,
              }),
          source_port_ecmp_mode: sourcePortECMPMode,
          source_cidrs: cidrs,
        },
        { idempotencyKey: idempotencyKey() },
      );
      await onComplete();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "保存转发修改失败");
    } finally {
      setWorking(false);
    }
  };

  const selectedNode = nodes.find((n) => String(n.id) === targetNodeID);
  const previewPort = parsedPort > 0 ? parsedPort : currentEntry.port;
  const previewEntries = currentEntries.length
    ? currentEntries.map((item) => ({ ...item, port: previewPort || item.port }))
    : [{ host: currentEntry.host || forward.entry_host || forward.entry_address || "入口服务器", port: previewPort }];
  const previewHost = previewEntries.map((item) => item.host).join(" / ");

  return (
    <Dialog
      title={`编辑转发 “${forward.name}”`}
      description="可修改转发名称、入口地址/端口、最终目标受管节点以及来源 IP 白名单。修改后将自动平滑热重载下发。"
      onClose={onClose}
      wide
      dismissible={!working}
    >
      <form className="fm-form" onSubmit={(event) => void submit(event)}>
        {error ? <ErrorState message={error} /> : null}
        {isCustom ? (
          <>
            <div className="fm-form-grid">
              <Field label="转发名称">
                <input
                  required
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例如：香港入口到外部服务器"
                />
              </Field>
              <Field label="目标主机 / IP" hint="自定义公网目标 IP 或域名">
                <input
                  required
                  aria-label="目标主机"
                  value={customHost}
                  onChange={(e) => setCustomHost(e.target.value.trim())}
                  placeholder="例如：198.51.100.24 或 api.example.com"
                />
              </Field>
            </div>
            <div className="fm-form-grid">
              <Field label="目标端口" hint="目标服务监听端口（1 至 65535）">
                <input
                  required
                  aria-label="目标端口"
                  type="number"
                  min="1"
                  max="65535"
                  value={customPort}
                  onChange={(e) => setCustomPort(e.target.value)}
                  placeholder="例如：443"
                />
              </Field>
              <div className="port-field-group">
                <Field label="入口端口" hint="可修改为 1–65535 范围内的空闲端口">
                  <input
                    type="number"
                    min="1"
                    max="65535"
                    value={requestedEntryPort}
                    onChange={(e) => setRequestedEntryPort(e.target.value)}
                    placeholder="例如 2056"
                  />
                </Field>
                {isPortChanged ? <PortCheckHint state={portCheck} /> : null}
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="fm-form-grid">
              <Field label="转发名称">
                <input
                  required
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例如：香港入口到美国 Reality"
                />
              </Field>
              <Field label="最终目标节点" hint="选择流量要送往的目标受管节点">
                <select
                  aria-label="最终目标节点"
                  value={targetNodeID}
                  onChange={(e) => setTargetNodeID(e.target.value)}
                >
                  <option value="">保持当前目标 ({forward.target_name || forward.target_host || "未变更"})</option>
                  {nodes.map((node) => (
                    <option key={node.id} value={node.id}>
                      {node.node_name} · {node.protocol ? node.protocol.toUpperCase() : "受管"} ({node.original_server || "节点 #" + node.id})
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="fm-form-grid">
              <Field label="入口主机 / 路线" hint={previewEntries.length > 1 ? "双入口双活：两台入口同端口监听，任一地址均可连接" : "由隧道固定首跳服务器提供连接"}>
                <input
                  readOnly
                  disabled
                  value={previewHost}
                  title="入口服务器由已选隧道固定"
                />
              </Field>
              <div className="port-field-group">
                <Field label="入口端口" hint="可修改为 1–65535 范围内的空闲端口">
                  <input
                    type="number"
                    min="1"
                    max="65535"
                    value={requestedEntryPort}
                    onChange={(e) => setRequestedEntryPort(e.target.value)}
                    placeholder="例如 2056"
                  />
                </Field>
                {isPortChanged ? <PortCheckHint state={portCheck} /> : null}
              </div>
            </div>
          </>
        )}
        <Field
          label="TCP 源端口 ECMP 优选（可选）"
          hint={SOURCE_PORT_ECMP_OPTIONS.find((item) => item.value === sourcePortECMPMode)?.hint}
        >
          <select
            aria-label="TCP 源端口 ECMP 优选"
            value={sourcePortECMPMode}
            onChange={(e) => setSourcePortECMPMode(e.target.value as SourcePortECMPMode)}
          >
            {SOURCE_PORT_ECMP_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </Field>
        <Field
          label="入口来源 CIDR 白名单（可选）"
          hint="每行或逗号分隔；留空表示允许任何客户端访问此入口端口。"
        >
          <textarea
            rows={3}
            value={sourceCIDRs}
            onChange={(e) => setSourceCIDRs(e.target.value)}
            placeholder="例如：203.0.113.8/32 或 198.51.100.0/24"
          />
        </Field>
        <div className="fm-capability-note">
          <ShieldCheck size={17} />
          <span>
            {previewEntries.length > 1
              ? `保存后双入口地址为 ${previewEntries.map((item) => `${item.host}:${item.port || "自动"}`).join("、")}（同端口双活，任一可连）。`
              : `保存后完整入口地址为 ${previewHost}:${previewPort || "自动"}。`}
            {previewEntries.length > 1 ? <span className="fm-entry-list fm-entry-list-inline">{previewEntries.map((item) => {
              const text = `${item.host}:${item.port}`;
              return <span className="fm-entry-address" key={text}><small>{item.name ? `${item.name} · ` : ""}{text}</small><button type="button" className="fm-entry-copy" aria-label={`复制入口 ${text}`} title={`复制 ${text}`} onClick={() => { void copyToClipboard(text).then(() => setCopiedEntry(text)); }}><Copy size={12} /></button>{copiedEntry === text ? <small>已复制</small> : null}</span>;
            })}</span> : null}
            {selectedNode ? `最终交付至：${selectedNode.node_name}（所属服务器：${selectedNode.original_server || "未知"}）。` : ""}
            系统将自动平滑下发更新，客户端连接入口地址即可直连。
          </span>
        </div>
        <div className="dialog-actions">
          <Button type="button" variant="secondary" disabled={working} onClick={onClose}>
            取消
          </Button>
          <Button type="submit" disabled={!name.trim() || working || (isPortChanged && isPortCheckBlocking(portCheck))}>
            {working ? <Spinner label="正在保存" /> : <><Check size={16} />保存修改</>}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

interface ForwardProbeSegment {
  type: "entry" | "tunnel" | "target";
  source_name: string;
  target_name: string;
  target_host: string;
  target_port: number;
  success: boolean;
  latency_ms: number;
  status: "healthy" | "degraded" | "error";
  error?: string;
}

interface ForwardHealthResult {
  loading?: boolean;
  success?: boolean;
  latency?: number;
  tunnel_latency?: number;
  target_latency?: number;
  status?: "healthy" | "degraded" | "error";
  message?: string;
  entry_host?: string;
  entry_port?: number;
  segments?: ForwardProbeSegment[];
  checkedAt?: number;
}

function formatHealthTooltip(health?: ForwardHealthResult, entryHost?: string, entryPort?: number, entries: ForwardEntryAddress[] = []): string {
  const entryLines = entries.length > 1
    ? entries.map((item) => `入口${item.name ? ` ${item.name}` : ""}：${item.host}:${item.port}（双活）`)
    : [];
  if (!health) {
    const base = entryHost && entryPort ? `点击测试全链路健康与延迟 (${entryHost}:${entryPort})` : "测试链路健康状态";
    return entryLines.length ? `${base}\n${entryLines.join("\n")}` : base;
  }
  if (health.loading) {
    return "正在执行全链路探针检测...";
  }
  const lines: string[] = [];
  if (health.success) {
    lines.push(`🟢 全链路通畅 · 往返延迟 ${Math.round(health.latency || 0)} ms`);
    if (health.tunnel_latency != null && health.target_latency != null) {
      lines.push(`   (隧道: ${Math.round(health.tunnel_latency)} ms · 落地: ${Math.round(health.target_latency)} ms)`);
    }
  } else {
    lines.push(`🔴 链路异常 · ${health.message || "存在故障节点"}`);
  }
  lines.push("----------------------------------------");
  if (health.segments && health.segments.length > 0) {
    for (const seg of health.segments) {
      const typeLabel = seg.type === "entry" ? "🌐 [入口]" : seg.type === "tunnel" ? "🚇 [隧道]" : "🎯 [落地]";
      if (seg.success) {
        lines.push(`${typeLabel} ${seg.source_name} ➔ ${seg.target_name}: ${Math.round(seg.latency_ms)} ms`);
      } else {
        lines.push(`❌ ${typeLabel} ${seg.source_name} ➔ ${seg.target_name}: 失败 (${seg.error || "未响应"})`);
      }
    }
  } else if (health.message) {
    lines.push(health.message);
  }
  if (entryLines.length) lines.push(...entryLines);
  lines.push("----------------------------------------");
  lines.push("点击查看完整拓扑与链路诊断");
  return lines.join("\n");
}

export interface MemberHealthHop {
  position: number;
  member_index: number;
  server_id: number;
  server_name?: string;
  host?: string;
  listen_port?: number;
  healthy?: boolean;
  strategy?: string;
  target_health?: Array<{
    host: string;
    port: number;
    priority: number;
    healthy: boolean;
    selected?: boolean;
    latency_ms?: number;
    jitter_ms?: number;
    loss_pct?: number;
    score_cost?: number;
    quality_index?: number;
    ecmp_fast_ms?: number;
  }>;
  error?: string;
}

interface GlobalRoutePath {
  key: string;
  node_names: string[];
  server_ids: number[];
  entry_server_id?: number;
  target_host?: string;
  target_port?: number;
  total_rtt_ms: number;
  total_jitter_ms: number;
  total_loss_pct: number;
  total_load_cost?: number;
  total_cost: number;
  quality_index: number;
  healthy: boolean;
  optimal: boolean;
  active: boolean;
  ecmp_accelerated?: boolean;
}

interface GlobalRouteSnapshot {
  enabled: boolean;
  multi_hop: boolean;
  formula?: string;
  evaluated_at?: string;
  selected_key?: string;
  optimal_key?: string;
  paths?: GlobalRoutePath[];
}

function qualityIndexTone(score: number, healthy: boolean): "good" | "info" | "warn" | "bad" {
  if (!healthy) return "bad";
  if (score >= 80) return "good";
  if (score >= 60) return "info";
  if (score >= 40) return "warn";
  return "bad";
}

function ForwardDiagnosticDialog({
  forward,
  entries = [],
  health,
  admin = false,
  onClose,
  onRecheck,
}: {
  forward: ForwardRule;
  entries?: ForwardEntryAddress[];
  health?: ForwardHealthResult;
  admin?: boolean;
  onClose: () => void;
  onRecheck: () => void;
}) {
  const [memberHealth, setMemberHealth] = useState<MemberHealthHop[]>([]);
  const [globalRoute, setGlobalRoute] = useState<GlobalRouteSnapshot | null>(null);
  const hasSourcePortECMP = (forward.source_port_ecmp_mode || "auto") !== "off";
  const [spStatus, setSpStatus] = useState<SourcePortECMPStatus | null>(null);
  const [spDiagnostics, setSpDiagnostics] = useState<SourcePortEntryDiag[]>([]);
  const [spLoading, setSpLoading] = useState(false);
  const [diagEntriesExpanded, setDiagEntriesExpanded] = useState(false);
  const diagScroll = useHorizontalFlowScroll(`${health?.segments?.length ?? 0}-${entries.length}-${diagEntriesExpanded}`);

  const loadSourcePortStatus = useCallback(async () => {
    if (!hasSourcePortECMP) return;
    setSpLoading(true);
    try {
      const id = encodeURIComponent(String(resourceID(forward)));
      const endpoint = admin
        ? `/api/admin/forwards/${id}/source-port-status`
        : `/api/user/forwards/${id}/source-port-status`;
      const res = await api.get<{ source_port_ecmp?: SourcePortECMPStatus; diagnostics?: SourcePortEntryDiag[] }>(endpoint);
      setSpStatus(res.source_port_ecmp ?? null);
      setSpDiagnostics(Array.isArray(res.diagnostics) ? res.diagnostics : []);
    } catch {
      setSpStatus(null);
      setSpDiagnostics([]);
    } finally {
      setSpLoading(false);
    }
  }, [admin, forward, hasSourcePortECMP]);

  const loadMemberHealth = useCallback(async () => {
    const id = encodeURIComponent(String(resourceID(forward)));
    const scopes = admin ? ["admin", "user"] : ["user", "admin"];
    for (const scope of scopes) {
      try {
        const res = await api.get<{ hops?: MemberHealthHop[]; global_route?: GlobalRouteSnapshot }>(`/api/${scope}/forwards/${id}/member-health`);
        if (Array.isArray(res.hops) && res.hops.length) {
          setMemberHealth(res.hops);
          setGlobalRoute(res.global_route ?? null);
          return;
        }
      } catch { /* try next scope */ }
    }
  }, [admin, forward]);

  useEffect(() => {
    void loadSourcePortStatus();
  }, [loadSourcePortStatus]);
  useEffect(() => {
    void loadMemberHealth();
  }, [loadMemberHealth]);
  const isHealthy = health?.success && health.status === "healthy";
  const isDegraded = health?.success && health.status === "degraded";
  const isError = health?.status === "error";

  return (
    <Dialog
      title={`链路健康与延迟诊断 · ${forward.name}`}
      description="基于各节点 Agent 探针测量端到端分段延迟、链路质量与服务连通性"
      onClose={onClose}
      wide
    >
      <div className="fm-diag-container">
        <div className={`fm-diag-summary ${isHealthy ? "is-good" : isDegraded ? "is-warning" : isError ? "is-bad" : ""}`}>
          <div className="fm-diag-summary-header">
            <div className="fm-diag-status-pill">
              {health?.loading ? <Spinner label="" /> : <Zap size={18} />}
              <strong>
                {health?.loading
                  ? "正在诊断全链路..."
                  : isHealthy
                  ? "全链路通畅"
                  : isDegraded
                  ? "部分分段延迟偏高"
                  : isError
                  ? "链路存在异常"
                  : "尚未检测"}
              </strong>
            </div>
            {health?.latency != null ? (
              <div className="fm-diag-total-latency">
                <span>往返总延迟: <strong>{Math.round(health.latency)} ms</strong></span>
                {health?.tunnel_latency != null && health?.target_latency != null ? (
                  <small className="muted"> (隧道 {Math.round(health.tunnel_latency)} ms + 落地 {Math.round(health.target_latency)} ms)</small>
                ) : null}
              </div>
            ) : null}
          </div>
          {health?.message ? <p className="fm-diag-message">{health.message}</p> : null}
          {entries.length > 1 ? <div className="fm-diag-entries" aria-label="双入口地址">
            <strong>双入口双活（同端口，任一可连）</strong>
            {entries.map((item) => <span className="fm-entry-address" key={`${item.host}:${item.port}`}>
              <small>{item.name ? `${item.name} · ` : ""}{item.host}:{item.port}</small>
              <button type="button" className="fm-entry-copy" aria-label={`复制入口 ${item.host}:${item.port}`} title={`复制 ${item.host}:${item.port}`} onClick={() => void copyToClipboard(`${item.host}:${item.port}`)}><Copy size={12} /></button>
            </span>)}
          </div> : null}
        </div>

        {health?.segments && health.segments.length > 0 ? (
          <div className="fm-flow-visualizer fm-diag-visualizer" aria-label="端到端分段延迟动效图">
            <div className="fm-flow-header">
              <div className="fm-flow-title">
                <Activity size={14} className="fm-flow-pulse-icon" />
                <span>实时流量链路拓扑与分段延迟</span>
              </div>
              <div className="fm-tpl-header-right">
                {diagScroll.overflow ? (
                  <span className="fm-flow-scroll-controls" aria-label="横向滚动诊断拓扑">
                    <button type="button" disabled={!diagScroll.left} aria-label="向左滚动拓扑" onClick={() => diagScroll.scrollBy(-260)}>‹</button>
                    <button type="button" disabled={!diagScroll.right} aria-label="向右滚动拓扑" onClick={() => diagScroll.scrollBy(260)}>›</button>
                  </span>
                ) : null}
                <div className={`fm-flow-status-badge is-${isHealthy ? "good" : isDegraded ? "warn" : isError ? "warn" : "info"}`}>
                  {isHealthy ? "✓ 各段探活正常" : isDegraded ? "⚠ 部分分段延迟偏高" : isError ? "✕ 链路存在中断" : "检测就绪"}
                </div>
              </div>
            </div>

            <div className={`fm-flow-track-shell ${diagScroll.left ? "has-fade-left" : ""} ${diagScroll.right ? "has-fade-right" : ""}`}>
            <div
              ref={diagScroll.ref}
              className={`fm-flow-track ${health.segments.length >= 5 ? "is-long" : ""}`}
              onScroll={diagScroll.onScroll}
            >
              {/* 初始节点：客户端 / 控制台 */}
              <div className="fm-flow-node is-client">
                <div className="fm-flow-node-icon"><Laptop size={15} /></div>
                <div className="fm-flow-node-meta">
                  <strong>客户端</strong>
                  <small>探测控制台</small>
                </div>
              </div>

              {/* 逐段渲染：多入口时将多条 entry 探测合并为首段，避免在双入口框后再重复画出第二个入口节点 */}
              {(() => {
                const rawSegments = health.segments!;
                const topoSegments: Array<{
                  seg: (typeof rawSegments)[number];
                  isEntry: boolean;
                  entryLatencies?: string;
                }> = [];
                if (entries.length > 1) {
                  const entrySegs = rawSegments.filter((s) => s.type === "entry");
                  const restSegs = rawSegments.filter((s) => s.type !== "entry");
                  if (entrySegs.length > 0) {
                    const okSegs = entrySegs.filter((s) => s.success);
                    const anyErr = entrySegs.some((s) => !s.success);
                    const maxLatency = okSegs.length > 0 ? Math.max(...okSegs.map((s) => s.latency_ms)) : 0;
                    topoSegments.push({
                      seg: {
                        ...entrySegs[0],
                        success: okSegs.length > 0,
                        latency_ms: maxLatency,
                      },
                      isEntry: true,
                      entryLatencies: okSegs.length > 0
                        ? `${entrySegs.map((s) => (s.success ? Math.round(s.latency_ms) : "断开")).join(" / ")} ms`
                        : "断开",
                    });
                    if (anyErr && okSegs.length === 0) {
                      topoSegments[0].seg.success = false;
                    }
                  }
                  for (const s of restSegs) {
                    topoSegments.push({ seg: s, isEntry: false });
                  }
                } else {
                  rawSegments.forEach((s, i) => topoSegments.push({ seg: s, isEntry: i === 0 }));
                }

                return topoSegments.map(({ seg, isEntry, entryLatencies }, idx) => {
                  const entryBeamCount = entries.length > 1 ? entries.length : 1;
                  const isTarget = idx === topoSegments.length - 1;
                  const isExit = !isTarget && idx === topoSegments.length - 2;
                  const isGood = seg.success && seg.latency_ms <= 300;
                  const isWarn = seg.success && seg.latency_ms > 300;
                  const isErr = !seg.success;
                  const lineTone = isGood ? "is-good" : isWarn ? "is-warn" : "is-error";

                  return (
                    <Fragment key={idx}>
                      <div className="fm-flow-connector fm-diag-flow-connector">
                        <div className={`fm-flow-line ${lineTone} ${isEntry && entryBeamCount > 1 ? "is-multi" : ""}`}>
                          {seg.success ? Array.from({ length: isEntry ? entryBeamCount : 1 }, (_, beamIndex) => (
                            <span
                              key={beamIndex}
                              className={`fm-flow-beam ${isWarn ? "is-warn" : "is-good"}`}
                              style={{ animationDelay: `${idx * 0.35 + beamIndex * 0.55}s` }}
                            />
                          )) : null}
                        </div>
                        <div className="fm-diag-flow-badge-wrap">
                          <span className={`fm-diag-flow-latency ${lineTone}`}>
                            {entryLatencies ?? (seg.success ? `${Math.round(seg.latency_ms)} ms` : "断开")}
                          </span>
                          <span className="fm-flow-step-tag">
                            {seg.type === "entry" ? "入口握手" : seg.type === "tunnel" ? (isExit ? "出口隧道" : "中转隧道") : "落地交付"}
                          </span>
                        </div>
                      </div>

                      {isEntry && entries.length > 1 ? (() => {
                        const visibleEntries = diagEntriesExpanded ? entries : entries.slice(0, 4);
                        const hiddenEntries = entries.slice(visibleEntries.length);
                        return (
                        <div className={`fm-flow-group is-grouped is-entry-group ${entries.length >= 3 ? "is-grid" : ""}`}>
                          {visibleEntries.map((item, i) => (
                            <div key={`${item.host}:${item.port}`} className={`fm-flow-node is-entry ${isErr ? "is-error" : ""}`} style={{ animationDelay: `${i * 0.35}s` }}>
                              <div className="fm-flow-node-icon"><Server size={15} /></div>
                              <div className="fm-flow-node-meta">
                                <strong title={item.name || item.host}><i className="fm-hop-dot" style={{ animationDelay: `${i * 0.35}s` }} aria-hidden="true" />{item.name || item.host}</strong>
                                <small title={`${item.host}:${item.port}`}>{item.host}:{item.port}</small>
                              </div>
                              <span className={`fm-flow-member-beam ${isErr ? "is-down" : ""}`} />
                            </div>
                          ))}
                          {hiddenEntries.length > 0 ? (
                            <button
                              type="button"
                              className="fm-flow-group-more"
                              title={`其余入口：${hiddenEntries.map((m) => m.name || m.host).join("、")}（点击展开）`}
                              onClick={() => setDiagEntriesExpanded(true)}
                            >
                              +{hiddenEntries.length} 台入口（共 {entries.length} 台）
                            </button>
                          ) : diagEntriesExpanded && entries.length > 4 ? (
                            <button type="button" className="fm-flow-group-more" onClick={() => setDiagEntriesExpanded(false)}>
                              收起（共 {entries.length} 台）
                            </button>
                          ) : null}
                        </div>
                        );
                      })() : (
                      <div className={`fm-flow-node ${isTarget ? `is-target ${lineTone}` : isEntry ? `is-entry ${isErr ? "is-error" : ""}` : isExit ? `is-exit ${isErr ? "is-error" : ""}` : `is-hop ${isErr ? "is-error" : ""}`}`}>
                        <div className="fm-flow-node-icon">
                          {isTarget ? (forward.target_type === "custom" ? <Globe size={15} /> : <Radio size={15} />) : <Server size={15} />}
                        </div>
                        <div className="fm-flow-node-meta">
                          <strong title={seg.target_name}>{seg.target_name}</strong>
                          <small title={`${seg.target_host}:${seg.target_port}`}>{seg.target_host}:{seg.target_port}</small>
                        </div>
                      </div>
                      )}
                    </Fragment>
                  );
                });
              })()}
            </div>
            </div>
          </div>
        ) : null}

        {memberHealth.some((h) => (h.target_health?.length ?? 0) > 1 || (h.position === 0 && memberHealth.filter((item) => item.position === 0).length > 1)) ? (
          <div className="fm-member-health" aria-label="跳组成员健康">
            {memberHealth.filter((h) => (h.target_health?.length ?? 0) > 1 || (h.position === 0 && memberHealth.filter((item) => item.position === 0).length > 1)).map((hop) => (
              <div className="fm-member-health-group" key={`${hop.position}-${hop.member_index}`}>
                <strong>{hop.position === 0 && memberHealth.filter((item) => item.position === 0).length > 1
                  ? `入口成员 ${hop.member_index + 1}${hop.server_name ? ` · ${hop.server_name}` : ""}（双活）`
                  : `第 ${hop.position + 1} 跳 · ${strategyLabel((hop.strategy as TunnelHopStrategy) || "failover")}`}</strong>
                <span className="fm-member-health-members">
                  {(hop.target_health?.length ? hop.target_health : [{ host: hop.host || entries[hop.member_index]?.host || "", port: hop.listen_port || entries[hop.member_index]?.port || 0, priority: hop.member_index, healthy: hop.healthy !== false }]).filter((t) => t.host).map((t) => {
                    const chipTitle = [
                      `${t.host}:${t.port}`,
                      t.latency_ms && t.latency_ms > 0 ? `有效延迟 ${t.latency_ms.toFixed(1)} ms` : "",
                      t.ecmp_fast_ms && t.ecmp_fast_ms > 0 ? `ECMP快档 ${t.ecmp_fast_ms.toFixed(1)} ms` : "",
                      t.jitter_ms && t.jitter_ms > 0 ? `抖动 ±${t.jitter_ms.toFixed(1)} ms` : "",
                      t.loss_pct && t.loss_pct > 0 ? `丢包 ${t.loss_pct.toFixed(1)}%` : "",
                      t.quality_index && t.quality_index > 0 ? `综合指数 ${t.quality_index}/100` : "",
                    ].filter(Boolean).join(" · ");
                    return (
                    <span key={`${t.host}:${t.port}`} className={`fm-member-chip ${t.healthy ? "is-healthy" : "is-down"} ${t.selected ? "is-selected" : ""}`} title={chipTitle}>
                      {t.host}:{t.port}{t.healthy && t.latency_ms && t.latency_ms > 0 ? ` · ${Math.round(t.latency_ms)} ms` : ""}{t.healthy && t.quality_index && t.quality_index > 0 ? ` · 指数 ${t.quality_index}` : ""} · {t.healthy ? (hop.position === 0 ? "健康" : t.selected ? "承载中" : "健康待命") : "故障"}
                    </span>
                    );
                  })}
                </span>
              </div>
            ))}
          </div>
        ) : null}

        {globalRoute?.enabled && globalRoute.paths && globalRoute.paths.length > 1 ? (
          <div className="fm-diag-breakdown fm-global-route-section" aria-label="全局 DAG 最优路径与综合指数">
            <div className="fm-global-route-head">
              <h4>{globalRoute.multi_hop ? "全局 DAG 最优路径与综合指数" : "候选路径综合优选指数"}</h4>
              <small className="muted" title={globalRoute.formula || undefined}>
                延迟 55% + 稳定性 45%（抖动 / 丢包 / ECMP 快档）
              </small>
            </div>
            <div className="fm-diag-table-wrap">
              <table className="fm-diag-table fm-global-route-table">
                <thead>
                  <tr>
                    <th>候选完整路径</th>
                    <th className="fm-diag-num">总延迟 / 抖动</th>
                    <th className="fm-diag-num">丢包率</th>
                    <th className="fm-diag-num">综合指数</th>
                    <th className="fm-diag-col-status">状态</th>
                  </tr>
                </thead>
                <tbody>
                  {globalRoute.paths.map((p) => {
                    const tone = qualityIndexTone(p.quality_index, p.healthy);
                    return (
                      <tr key={p.key} className={p.optimal ? "is-optimal-path" : ""}>
                        <td className="fm-diag-cell-main">
                          <div className="fm-global-path-chain" title={p.node_names.join(" ➔ ")}>
                            <strong>{p.node_names.join(" ➔ ")}</strong>
                            {p.ecmp_accelerated ? <span className="fm-mp-badge is-sp">ECMP</span> : null}
                          </div>
                        </td>
                        <td className="fm-diag-num">
                          <span>{Math.round(p.total_rtt_ms)} ms</span>
                          <small className="fm-cell-note">±{p.total_jitter_ms.toFixed(1)} ms</small>
                        </td>
                        <td className="fm-diag-num">
                          <span className={p.total_loss_pct > 0 ? "text-danger" : ""}>{p.total_loss_pct.toFixed(1)}%</span>
                        </td>
                        <td className="fm-diag-num">
                          <div className="fm-quality-meter" title={`总代价值 ${p.total_cost.toFixed(1)}（越低越优）`}>
                            <span className={`fm-quality-score is-${tone}`}>{p.healthy ? p.quality_index : 0}</span>
                            <span className="fm-quality-bar">
                              <i className={`is-${tone}`} style={{ width: `${p.healthy ? Math.max(4, Math.min(100, p.quality_index)) : 0}%` }} />
                            </span>
                          </div>
                        </td>
                        <td className="fm-diag-col-status fm-diag-nowrap">
                          {!p.healthy ? (
                            <Badge tone="bad">故障</Badge>
                          ) : p.optimal && p.active ? (
                            <Badge tone="good">最优 · 承载</Badge>
                          ) : p.optimal ? (
                            <Badge tone="good">全局最优</Badge>
                          ) : p.active ? (
                            <Badge tone="info">当前承载</Badge>
                          ) : (
                            <Badge tone="neutral">备选</Badge>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}

        {spDiagnostics.length > 0 ? (() => {
          const totalEntries = spDiagnostics.length;
          const onlineCount = spDiagnostics.filter((d) => d.agent_online !== false).length;
          const agentTone: "good" | "warn" | "bad" = onlineCount === totalEntries ? "good" : onlineCount > 0 ? "warn" : "bad";
          const agentBadge = onlineCount === totalEntries ? "在线" : onlineCount > 0 ? "部分离线" : "离线";
          const agentDetail = totalEntries > 1
            ? `${onlineCount}/${totalEntries} 台入口 Agent 在线`
            : `${spDiagnostics[0].server_name} ${onlineCount > 0 ? "连接正常" : "未连接"}`;

          const routingBlocked = spDiagnostics.filter((d) => d.status === "routing_blocked" || d.relay_health?.loopback_routable === false);
          const guardErrors = spDiagnostics.filter((d) => d.status === "error");
          const guardPending = spDiagnostics.filter((d) => d.status === "guard_upgrade_required" || d.status === "legacy_reapply_required");
          const guardVersions = [...new Set(spDiagnostics.map((d) => d.guard_version).filter(Boolean))];
          const guardTone: "good" | "warn" | "bad" = routingBlocked.length > 0 || guardErrors.length > 0 ? "bad" : guardPending.length > 0 ? "warn" : "good";
          const guardBadge = routingBlocked.length > 0
            ? "回环被拦截"
            : guardErrors.length > 0
            ? "查询异常"
            : guardPending.length > 0
            ? "待升级"
            : "正常";
          const guardDetail = routingBlocked.length > 0
            ? "Xray 规则拦截了回环中继"
            : guardErrors.length > 0
            ? "入口守卫状态不可读"
            : guardPending.length > 0
            ? (guardVersions[0] ? `${guardVersions[0]} 待更新` : "入口守卫待更新")
            : `回环直通${guardVersions.length ? ` · ${guardVersions[0]}` : ""}`;
          const guardTitle = [...routingBlocked, ...guardErrors, ...guardPending]
            .map((d) => d.relay_health?.routing_warning || d.message)
            .filter(Boolean)
            .join("；") || guardDetail;

          const relayHealths = spDiagnostics.map((d) => d.relay_health).filter((r): r is SourcePortRelayHealth => Boolean(r));
          const activeConns = relayHealths.reduce((sum, r) => sum + (r.active_connections || 0), 0);
          const totalConns = relayHealths.reduce((sum, r) => sum + (r.total_connections || 0), 0);
          const upstreamErrs = relayHealths.reduce((sum, r) => sum + (r.upstream_errors || 0), 0);
          const trafficTone: "good" | "info" | "warn" | "neutral" = relayHealths.length === 0
            ? "neutral"
            : activeConns > 0
            ? "good"
            : totalConns > 0
            ? (upstreamErrs > 0 ? "warn" : "info")
            : "neutral";
          const trafficBadge = relayHealths.length === 0
            ? "待上报"
            : activeConns > 0
            ? `活跃 · ${activeConns}`
            : totalConns > 0
            ? "已转发"
            : "空闲待命";
          const trafficDetail = relayHealths.length === 0
            ? "新版入口守卫上线后显示连接计数"
            : totalConns > 0
            ? `累计 ${totalConns} 次连接${upstreamErrs > 0 ? ` · 异常 ${upstreamErrs}` : ""}`
            : "0 活跃连接，转发监听就绪";

          return (
            <div className="fm-diag-tristate" aria-label="转发运行三态概览">
              <div className="fm-diag-tristate-card" title={agentDetail}>
                <div className="fm-diag-tristate-head">
                  <span>Agent 连接</span>
                  <Badge tone={agentTone}>{agentBadge}</Badge>
                </div>
                <small>{agentDetail}</small>
              </div>
              <div className="fm-diag-tristate-card" title={guardTitle}>
                <div className="fm-diag-tristate-head">
                  <span>守卫与回环路由</span>
                  <Badge tone={guardTone}>{guardBadge}</Badge>
                </div>
                <small>{guardDetail}</small>
              </div>
              <div className="fm-diag-tristate-card" title={trafficDetail}>
                <div className="fm-diag-tristate-head">
                  <span>业务流量状态</span>
                  <Badge tone={trafficTone}>{trafficBadge}</Badge>
                </div>
                <small>{trafficDetail}</small>
              </div>
            </div>
          );
        })() : null}

        {health?.segments && health.segments.length > 0 ? (
          <div className="fm-diag-breakdown">
            <h4>分段探测明细</h4>
            <div className="fm-diag-table-wrap">
              <table className="fm-diag-table">
                <thead>
                  <tr>
                    <th className="fm-diag-col-type">分段类型</th>
                    <th className="fm-diag-col-route">起始节点 ➔ 目标</th>
                    <th className="fm-diag-col-addr">目标地址</th>
                    <th className="fm-diag-col-latency">分段延迟</th>
                    <th className="fm-diag-col-status">状态</th>
                  </tr>
                </thead>
                <tbody>
                  {health.segments.map((seg, idx) => (
                    <tr key={idx}>
                      <td className="fm-diag-col-type">
                        <Badge tone={seg.type === "tunnel" ? "info" : seg.type === "entry" ? "neutral" : "good"}>
                          {seg.type === "entry" ? "入口握手" : seg.type === "tunnel" ? "隧道穿透" : "落地目标"}
                        </Badge>
                      </td>
                      <td className="fm-diag-col-route">
                        <div className="fm-diag-route-cell">
                          <strong>{seg.source_name}</strong>
                          <span className="fm-diag-route-arrow">➔</span>
                          <strong>{seg.target_name}</strong>
                        </div>
                      </td>
                      <td className="fm-diag-col-addr">
                        <code title={`${seg.target_host}:${seg.target_port}`}>{seg.target_host}:{seg.target_port}</code>
                      </td>
                      <td className="fm-diag-col-latency">
                        {seg.success ? (
                          <span className={seg.latency_ms > 300 ? "text-warning" : "text-success"} style={{ fontWeight: 700 }}>
                            {Math.round(seg.latency_ms)} ms
                          </span>
                        ) : (
                          <span className="text-danger" style={{ fontWeight: 700 }}>失败</span>
                        )}
                      </td>
                      <td className="fm-diag-col-status">
                        {seg.success ? (
                          <Badge tone="good">正常</Badge>
                        ) : (
                          <span title={seg.error || undefined}>
                            <Badge tone="bad">异常</Badge>
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}

        {hasSourcePortECMP ? (
          <div className="fm-diag-breakdown fm-mp-status-section">
            {spStatus?.targets && spStatus.targets.length > 0 ? (
              <div className="fm-diag-table-wrap">
                <table className="fm-diag-table fm-mp-diag-table">
                  <thead>
                    <tr>
                      <th>目标路径</th>
                      <th>状态</th>
                      <th>双峰分档检测</th>
                      <th className="fm-diag-num">就绪 / 冷却 / 在用</th>
                      <th className="fm-diag-num">命中率</th>
                    </tr>
                  </thead>
                  <tbody>
                    {spStatus.targets.map((sp) => {
                      const meta = sourcePortEffectiveMeta(sp.effective_state);
                      return (
                        <tr key={sp.target_id}>
                          <td className="fm-diag-cell-main">
                            <strong>{sp.label || (sp.target_id === "primary" ? (forward.tunnel_name || "主链路") : sp.target_id)}</strong>
                            {admin && sp.host && sp.port ? (
                              <small className="fm-cell-note"><code>{sp.host}:{sp.port}</code></small>
                            ) : null}
                          </td>
                          <td className="fm-diag-nowrap">
                            <Badge tone={meta.tone}>{meta.label}</Badge>
                          </td>
                          <td className="fm-diag-cell-band">
                            {sp.band.band_detected ? (
                              <span>
                                <strong>分界 {sp.band.boundary_ms?.toFixed(1)} ms</strong>
                                <small className="fm-cell-note">快 {sp.band.fast_median_ms?.toFixed(1)} · 慢 {sp.band.slow_median_ms?.toFixed(1)} ms（n={sp.band.sample_count}）</small>
                              </span>
                            ) : (
                              <span>
                                未检出分档
                                <small className="fm-cell-note">
                                  {sp.band.sample_count > 0
                                    ? `中位 ${sp.band.overall_median_ms?.toFixed(1) || "-"} · P95 ${sp.band.overall_p95_ms?.toFixed(1) || "-"} ms（n=${sp.band.sample_count}）`
                                    : "采样中..."}
                                </small>
                              </span>
                            )}
                          </td>
                          <td className="fm-diag-num">
                            {sp.effective_state === "passthrough_flat" || sp.effective_state === "observing" ? (
                              <span>
                                无需建池
                                <small className="fm-cell-note">{sp.effective_state === "observing" ? "仅观察" : "零开销直通"}</small>
                              </span>
                            ) : sp.effective_state === "warming_up" ? (
                              <span>
                                采样中
                                <small className="fm-cell-note">目标 {sp.pool_goal}</small>
                              </span>
                            ) : (
                              <>
                                {sp.ready_ports} / {sp.cooling_ports} / {sp.in_use_ports}
                                <small className="fm-cell-note">目标 {sp.pool_goal}</small>
                              </>
                            )}
                          </td>
                          <td className="fm-diag-num">
                            {(sp.effective_state === "passthrough_flat" || sp.effective_state === "observing" || sp.effective_state === "warming_up") &&
                            sp.issued_count + sp.fallback_empty + sp.fallback_bind === 0 ? (
                              <span>
                                —
                                <small className="fm-cell-note">{sp.effective_state === "warming_up" ? "等待预热" : "系统默认端口"}</small>
                              </span>
                            ) : (
                              <>
                                {`${sp.hit_rate_percent.toFixed(1)}%`}
                                <small className="fm-cell-note">命中 {sp.issued_count} · 回退 {sp.fallback_empty + sp.fallback_bind}</small>
                              </>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : !spLoading ? (
              spDiagnostics.some((d) => d.message) ? (
                <div style={{ display: "grid", gap: 4 }}>
                  {spDiagnostics.filter((d) => d.message).map((d) => (
                    <p key={d.server_id} className="muted" style={{ fontSize: 13, margin: 0 }}>{d.message}</p>
                  ))}
                </div>
              ) : (
                <p className="muted" style={{ fontSize: 13 }}>正在等待入口 Agent 回报源端口分档状态（旧版 expiry-guard 自动使用系统默认源端口）。</p>
              )
            ) : null}
            {spStatus?.targets && spStatus.targets.length > 0 && spDiagnostics.some((d) => d.status !== "active" && d.message) ? (
              <div style={{ display: "grid", gap: 4, marginTop: 8 }}>
                {spDiagnostics.filter((d) => d.status !== "active" && d.message).map((d) => (
                  <p key={d.server_id} className="muted" style={{ fontSize: 12.5, margin: 0 }}>{d.message}</p>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="dialog-actions">
          <Button variant="secondary" onClick={onClose}>关闭</Button>
          <Button disabled={health?.loading} onClick={() => { onRecheck(); void loadMemberHealth(); if (hasSourcePortECMP) { void loadSourcePortStatus(); } }}>
            {health?.loading ? <Spinner label="" /> : <RefreshCw size={15} />}
            <span>重新检测</span>
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function ForwardTable({ forwards, templates, servers = [], admin = false, onAction, onDelete, onCopy, onEdit }: {
  forwards: ForwardRule[];
  templates: TunnelTemplate[];
  servers?: RemoteServer[];
  admin?: boolean;
  onAction: (forward: ForwardRule, action: "suspend" | "resume" | "retry") => Promise<void>;
  onDelete: (forward: ForwardRule) => void;
  onCopy?: (forward: ForwardRule, entry?: ForwardEntryAddress) => Promise<void>;
  onEdit?: (forward: ForwardRule) => void;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [tunnelFilter, setTunnelFilter] = useState("all");
  const [workingID, setWorkingID] = useState<ResourceID | null>(null);
  const [healthMap, setHealthMap] = useState<Record<string, ForwardHealthResult>>({});
  const [testingAll, setTestingAll] = useState(false);
  const [diagForward, setDiagForward] = useState<ForwardRule | null>(null);

  const probeForward = async (forward: ForwardRule) => {
    const fwdID = String(resourceID(forward));
    setHealthMap((prev) => ({
      ...prev,
      [fwdID]: { loading: true },
    }));
    try {
      const endpoint = admin
        ? `/api/admin/forwards/${encodeURIComponent(fwdID)}/probe`
        : `/api/user/forwards/${encodeURIComponent(fwdID)}/probe`;
      const res = await api.post<{
        success: boolean;
        latency_ms: number;
        tunnel_latency_ms?: number;
        target_latency_ms?: number;
        status: "healthy" | "degraded" | "error";
        message?: string;
        entry_host?: string;
        entry_port?: number;
        segments?: ForwardProbeSegment[];
      }>(endpoint, {});
      setHealthMap((prev) => ({
        ...prev,
        [fwdID]: {
          loading: false,
          success: res.success,
          latency: res.latency_ms,
          tunnel_latency: res.tunnel_latency_ms,
          target_latency: res.target_latency_ms,
          status: res.status,
          message: res.message,
          entry_host: res.entry_host,
          entry_port: res.entry_port,
          segments: res.segments,
          checkedAt: Date.now(),
        },
      }));
    } catch (err) {
      setHealthMap((prev) => ({
        ...prev,
        [fwdID]: {
          loading: false,
          success: false,
          status: "error",
          message: err instanceof Error ? err.message : "检测失败",
          checkedAt: Date.now(),
        },
      }));
    }
  };

  const probeAllVisibleForwards = async () => {
    const activeTargets = visible.filter((f) => forwardState(f) === "active");
    if (!activeTargets.length) return;
    setTestingAll(true);
    try {
      const pool = [...activeTargets];
      const workers = Array.from({ length: Math.min(4, pool.length) }, async () => {
        while (pool.length > 0) {
          const item = pool.shift();
          if (item) {
            await probeForward(item);
          }
        }
      });
      await Promise.all(workers);
    } finally {
      setTestingAll(false);
    }
  };

  const tunnelOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const forward of forwards) {
      const tid = forward.tunnel_id ?? forward.tunnel?.id;
      if (tid !== undefined && tid !== null && tid !== "") counts.set(String(tid), (counts.get(String(tid)) || 0) + 1);
    }
    const options = new Map<string, { id: string; name: string; count: number }>();
    for (const template of templates) {
      const id = String(resourceID(template));
      if (counts.has(id)) options.set(id, { id, name: template.name, count: counts.get(id) || 0 });
    }
    for (const forward of forwards) {
      const tid = forward.tunnel_id ?? forward.tunnel?.id;
      if (tid === undefined || tid === null || tid === "") continue;
      const id = String(tid);
      if (!options.has(id)) options.set(id, { id, name: forward.tunnel_name || forward.tunnel?.name || `隧道 ${id}`, count: counts.get(id) || 0 });
    }
    return [...options.values()].sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
  }, [forwards, templates]);
  const visible = useMemo(() => forwards.filter((forward) => {
    const state = forwardState(forward);
    if (status !== "all" && state !== status) return false;
    if (tunnelFilter !== "all" && String(forward.tunnel_id ?? forward.tunnel?.id ?? "") !== tunnelFilter) return false;
    const text = [forward.name, forward.username, forward.tunnel_name, forward.target_node_name, forward.target_name, forward.target_host].filter(Boolean).join(" ").toLowerCase();
    return !query.trim() || text.includes(query.trim().toLowerCase());
  }), [forwards, query, status, tunnelFilter]);
  const act = async (forward: ForwardRule, action: "suspend" | "resume" | "retry") => {
    setWorkingID(resourceID(forward));
    try { await onAction(forward, action); } finally { setWorkingID(null); }
  };
  return <div className="fm-panel"><div className="fm-toolbar fm-filter-toolbar"><div><strong>{admin ? "全部用户转发" : "我的转发"}</strong><span>{admin ? "入口异常时可重试下发，删除会按入口到出口顺序清理。" : "入口完全生效后才能复制地址或生成客户端配置。"}</span></div><div className="fm-inline-filters"><input aria-label="搜索转发" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="名称、用户、隧道或目标" /><select aria-label="按隧道筛选" value={tunnelFilter} onChange={(event) => setTunnelFilter(event.target.value)}><option value="all">全部隧道</option>{tunnelOptions.map((option) => <option key={option.id} value={option.id}>{option.name}（{option.count}）</option>)}</select><select aria-label="转发状态" value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">全部状态</option><option value="active">运行中</option><option value="pending">等待下发</option><option value="provisioning">正在下发</option><option value="degraded">部分异常</option><option value="cleanup_pending">等待清理</option><option value="suspended">已停用</option><option value="error">异常</option></select>{visible.some((f) => forwardState(f) === "active") ? <Button type="button" variant="secondary" className="fm-batch-probe-btn" disabled={testingAll} onClick={() => void probeAllVisibleForwards()}>{testingAll ? <Spinner label="检测中..." /> : <><Activity size={14} /> 批量健康检查</>}</Button> : null}</div></div>{visible.length === 0 ? <EmptyState icon={<Network size={25} />} title={forwards.length ? "没有匹配的转发" : "暂无转发"} description={forwards.length ? "调整搜索、隧道或状态筛选" : admin ? "用户创建的转发会显示在这里" : "从有效隧道授权创建第一条转发"} /> : <Surface className="table-surface fm-table-surface"><div className="table-wrap"><table className={admin ? "fm-table fm-forward-table is-admin" : "fm-table fm-forward-table"}><thead><tr>{admin ? <th>用户</th> : null}<th>转发 / 入口</th><th>隧道</th><th>最终目标</th><th>限制与流量</th><th>健康 / 延迟</th><th>状态</th><th aria-label="操作" /></tr></thead><tbody>{visible.map((forward) => {
    const id = resourceID(forward);
    const state = forwardState(forward);
    const entries = forwardEntries(forward, servers, templates);
    const entry = entries[0] ?? forwardEntry(forward, servers, templates);
    const route = forwardRoute(forward);
    const matchedTemplate = templates.find((item) => sameID(resourceID(item), forward.tunnel_id) || sameID(item.id, forward.tunnel_id)) || templates.find((item) => forward.tunnel_name && item.name === forward.tunnel_name);
    const template = (forward.tunnel?.hops?.length ? forward.tunnel : undefined) || (matchedTemplate?.hops?.length ? matchedTemplate : undefined) || forward.tunnel || matchedTemplate || (route.length ? { id: forward.grant_id, name: forward.tunnel_name || "", state: "active", route } : undefined);
    const rawTunnelName = forward.tunnel_name || template?.name || "";
    const isGrantPlaceholder = !rawTunnelName || rawTunnelName.startsWith("授权") || rawTunnelName.startsWith("grt_");
    const tunnelTitle = isGrantPlaceholder ? "" : rawTunnelName;
    const health = healthMap[String(id)];
    const errorSummary = state !== "active" ? (forward.last_error_detail || forward.last_error_code || "").trim() : "";
    return <tr key={String(id)}>{admin ? <td><strong>{forward.username || "-"}</strong></td> : null}<td className="fm-primary-cell"><div className="fm-name-scroll" title={forward.name}><strong>{forward.name}</strong></div>{state === "active" && entries.length ? <span className="fm-entry-list">{entries.map((item) => <span className="fm-entry-address" key={`${item.host}:${item.port}`}><small title={item.name || undefined}>{item.host}:{item.port}</small>{onCopy ? <button type="button" className="fm-entry-copy" aria-label={`复制入口 ${item.host}:${item.port}`} title={`复制 ${item.host}:${item.port}`} onClick={() => void onCopy(forward, item)}><Copy size={12} /></button> : null}</span>)}</span> : <small>入口尚未可用</small>}</td><td>{tunnelTitle ? <span>{tunnelTitle}</span> : null}{template ? <RouteLine hops={forwardRouteLineHops(template, entries, forward.hops)} /> : null}</td><td><span>{forward.target_type === "custom" || !forward.target_node_id ? (forward.target_host ? `${forward.target_host}:${forward.target_port}` : forward.target_name || "自定义目标") : (forward.target_node_name || forward.target_name || forward.target_host || `节点 #${forward.target_node_id || "-"}`)}</span><small className="fm-cell-note">{forward.target_type === "custom" || !forward.target_node_id ? "自定义目标 · TCP + UDP" : `TCP + UDP · ${forward.target_port || "节点服务端口"}`}</small></td><td><span>{formatBytes(forward.traffic_used_bytes)}</span><small className="fm-cell-note">{forward.speed_limit_mbps ? `${forward.speed_limit_mbps} Mbps` : "不限速"} · {forward.connection_limit ? `${forward.connection_limit} 连接` : "不限连接"}</small></td><td className="fm-cell-health">{state === "active" && entry.host && entry.port ? <button type="button" className={`fm-health-button ${health?.loading ? "is-loading" : health?.success ? "is-good" : health?.status === "error" ? "is-bad" : ""}`} disabled={health?.loading} title={formatHealthTooltip(health, entry.host, entry.port, entries)} onClick={() => { if (health?.segments && health.segments.length > 0) { setDiagForward(forward); } else { void probeForward(forward); } }}>{health?.loading ? <Spinner label="" /> : <Zap size={14} />}<span>{health?.loading ? "检测中" : health?.success ? `${Math.round(health.tunnel_latency || health.latency || 0)} ms` : health?.status === "error" ? "异常" : "测健康"}</span></button> : <span className="muted" title="入口尚未生效">-</span>}</td><td><span title={errorSummary || undefined}><Badge tone={stateTone(state)}>{stateLabel(state)}</Badge></span>{errorSummary ? <small className="fm-cell-note fm-cell-error" title={errorSummary}>{errorSummary}</small> : null}{forward.effective_expires_at ? <small className="fm-cell-note">至 {displayDate(forward.effective_expires_at)}</small> : null}</td><td><div className="fm-row-actions">{onCopy ? <IconButton label={`复制 ${forward.name} 入口`} disabled={state !== "active" || !entry.host || !entry.port} onClick={() => void onCopy(forward)}><Copy size={18} /></IconButton> : null}{state === "active" && entry.host && entry.port ? <IconButton label={`链路诊断 ${forward.name}`} onClick={() => { setDiagForward(forward); if (!health || !health.segments) { void probeForward(forward); } }}><Activity size={18} /></IconButton> : null}{onEdit ? <IconButton label={`编辑 ${forward.name}`} onClick={() => onEdit(forward)}><Pencil size={18} /></IconButton> : null}{state === "active" ? <IconButton label={`暂停 ${forward.name}`} disabled={sameID(workingID, id)} onClick={() => void act(forward, "suspend")}><CirclePause size={18} /></IconButton> : <IconButton label={`恢复 ${forward.name}`} disabled={sameID(workingID, id) || ["pending", "provisioning", "cleanup_pending"].includes(state)} onClick={() => void act(forward, "resume")}><CirclePlay size={18} /></IconButton>}{["error", "degraded"].includes(state) ? <IconButton label={`重试 ${forward.name}`} disabled={sameID(workingID, id)} onClick={() => void act(forward, "retry")}><RefreshCw size={18} /></IconButton> : null}<IconButton label={`删除 ${forward.name}`} onClick={() => onDelete(forward)}><Trash2 size={18} /></IconButton></div></td></tr>;
  })}</tbody></table></div></Surface>}
  {diagForward ? <ForwardDiagnosticDialog forward={diagForward} entries={forwardEntries(diagForward, servers, templates)} health={healthMap[String(resourceID(diagForward))]} admin={admin} onClose={() => setDiagForward(null)} onRecheck={() => void probeForward(diagForward)} /> : null}
  </div>;
}

function UserForwarding({ notify }: { notify: Notify }) {
  const initialHash = parseUserForwardingHash();
  const [tab, setTab] = useState<UserTab>(initialHash.tab || "forwards");
  const [highlightedTunnelID, setHighlightedTunnelID] = useState<string | undefined>(initialHash.tunnelID);
  const [highlightedTunnelName, setHighlightedTunnelName] = useState<string | undefined>(initialHash.tunnelName);

  useEffect(() => {
    const onHashChange = () => {
      const parsed = parseUserForwardingHash();
      if (parsed.tab) setTab(parsed.tab);
      if (parsed.tunnelID !== undefined || parsed.tunnelName !== undefined) {
        setHighlightedTunnelID(parsed.tunnelID);
        setHighlightedTunnelName(parsed.tunnelName);
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);
  const [grants, setGrants] = useState<TunnelGrant[]>([]);
  const [forwards, setForwards] = useState<ForwardRule[]>([]);
  const [nodes, setNodes] = useState<NodeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [wizard, setWizard] = useState(false);
  const [wizardGrantID, setWizardGrantID] = useState<string>();
  const [editingForward, setEditingForward] = useState<ForwardRule | undefined>();
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [working, setWorking] = useState(false);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError("");
    try {
      const [grantPayload, forwardPayload, nodePayload] = await Promise.all([
        api.get<unknown>("/api/user/tunnel-grants"),
        api.get<unknown>("/api/user/forwards"),
        api.get<unknown>("/api/user/nodes"),
      ]);
      setGrants(extractList<TunnelGrant>(grantPayload, "grants", "tunnel_grants"));
      setForwards(extractList<ForwardRule>(forwardPayload, "forwards", "rules"));
      setNodes(extractList<NodeItem>(nodePayload, "nodes"));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "转发数据加载失败"); }
    finally { if (!quiet) setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);
  const templates = useMemo(() => grants.map((grant) => tunnelForGrant(grant, [])).filter((item): item is TunnelTemplate => Boolean(item)), [grants]);
  const activeGrants = grants.filter((grant) => (grant.effective_state || grant.state || (grant.enabled === false ? "suspended" : "active")) === "active");
  const activeForwards = forwards.filter((forward) => forwardState(forward) === "active");
  const totalLimit = grants.reduce((total, grant) => total + Number(grant.traffic_limit_bytes || 0), 0);
  const totalUsed = grants.reduce((total, grant) => total + grantUsedBytes(grant), 0);
  const nearestExpiry = grants.map((grant) => grant.expires_at).filter((value): value is string => Boolean(value)).sort()[0];

  const runForwardAction = async (forward: ForwardRule, action: "suspend" | "resume" | "retry") => {
    await api.post(`/api/user/forwards/${encodeURIComponent(resourceID(forward))}/${action}`, {}, { idempotencyKey: idempotencyKey() });
    notify(action === "suspend" ? "转发已暂停" : action === "resume" ? "转发恢复任务已提交" : "转发重试任务已提交");
    await load(true);
  };
  const runConfirmed = async () => {
    if (!confirm) return;
    setWorking(true);
    try { await confirm.run(); setConfirm(null); await load(true); }
    catch (reason) { notify(reason instanceof Error ? reason.message : "操作失败", "error"); }
    finally { setWorking(false); }
  };
  const copyEntry = async (forward: ForwardRule, selected?: ForwardEntryAddress) => {
    const entry = selected ?? forwardEntry(forward, [], templates);
    if (!entry.host || !entry.port) {
      notify("入口尚未生成，请稍后重试", "error");
      return;
    }
    const text = `${entry.host}:${entry.port}`;
    const ok = await copyToClipboard(text);
    if (ok) {
      notify(`入口已复制：${text}`);
    } else {
      notify(`复制受限，入口地址为：${text}`);
    }
  };

  return <section className="fm-root" aria-label="转发管理">
    <PageHeader
      title="转发管理"
      description="使用管理员授权的固定路线，把入口流量安全转发到自己的受管节点。"
      actions={
        <div className="fm-heading-actions">
          <IconButton label="刷新我的转发" disabled={loading} onClick={() => void load()}><RefreshCw size={18} /></IconButton>
          <Button disabled={!activeGrants.length} onClick={() => { setWizardGrantID(undefined); setWizard(true); }}><Plus size={17} />创建转发</Button>
        </div>
      }
    />
    <div className="fm-metrics"><Metric icon={<Activity size={18} />} label="运行中转发" value={activeForwards.length} note={`共 ${forwards.length} 条`} /><Metric icon={<Route size={18} />} label="可用隧道" value={activeGrants.length} note={`共 ${grants.length} 份授权`} /><Metric icon={<Gauge size={18} />} label="本周期流量" value={formatBytes(totalUsed)} note={totalLimit ? `总额 ${formatBytes(totalLimit)}` : "当前授权不限总流量"} /><Metric icon={<ShieldCheck size={18} />} label="最近到期" value={nearestExpiry ? displayDate(nearestExpiry).split(" ")[0] : "长期"} note={nearestExpiry ? displayDate(nearestExpiry) : "没有固定到期时间"} /></div>
    <div className="fm-tabs" role="tablist" aria-label="用户转发视图"><button role="tab" aria-selected={tab === "forwards"} className={tab === "forwards" ? "is-active" : ""} onClick={() => setTab("forwards")}><Network size={16} />我的转发 <span>{forwards.length}</span></button><button role="tab" aria-selected={tab === "grants"} className={tab === "grants" ? "is-active" : ""} onClick={() => setTab("grants")}><Route size={16} />可用隧道 <span>{activeGrants.length}</span></button></div>
    {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}{loading ? <div className="center-state"><Spinner label="正在加载转发" /></div> : null}
    {!loading && tab === "forwards" ? <><ForwardTable forwards={forwards} templates={templates} onAction={runForwardAction} onCopy={copyEntry} onEdit={setEditingForward} onDelete={(forward) => setConfirm({ title: "删除转发", description: `将停止“${forward.name}”入口并清理每一跳端口。此操作无法撤销。`, confirmLabel: "确认删除", run: async () => { await api.delete(`/api/user/forwards/${encodeURIComponent(resourceID(forward))}`, undefined, { idempotencyKey: idempotencyKey() }); notify("转发删除任务已提交"); } })} />{!forwards.length && activeGrants.length ? <div className="fm-empty-action"><Button onClick={() => { setWizardGrantID(undefined); setWizard(true); }}><Plus size={17} />创建第一条转发</Button></div> : null}</> : null}
    {!loading && tab === "grants" ? <UserGrantCards grants={grants} highlightedTunnelID={highlightedTunnelID} highlightedTunnelName={highlightedTunnelName} onCreate={(grant) => { if ((grant.effective_state || grant.state || "active") !== "active") return; setWizardGrantID(String(resourceID(grant))); setWizard(true); }} /> : null}
    {wizard ? <ForwardWizard grants={activeGrants} initialGrantID={wizardGrantID} nodes={nodes.filter((node) => node.enabled)} templates={templates} onClose={() => { setWizard(false); setWizardGrantID(undefined); }} onComplete={async () => { setWizard(false); setWizardGrantID(undefined); notify("转发创建任务已提交"); setTab("forwards"); await load(true); }} /> : null}
    {editingForward ? (
      <ForwardEditDialog
        forward={editingForward}
        nodes={nodes.filter((node) => node.enabled)}
        templates={templates}
        onClose={() => setEditingForward(undefined)}
        onComplete={async () => {
          setEditingForward(undefined);
          notify("转发已更新");
          await load(true);
        }}
      />
    ) : null}
    {confirm ? <ConfirmDialog title={confirm.title} description={confirm.description} confirmLabel={confirm.confirmLabel} working={working} onCancel={() => !working && setConfirm(null)} onConfirm={() => void runConfirmed()} /> : null}
  </section>;
}

function UserGrantCards({ grants, highlightedTunnelID, highlightedTunnelName, onCreate }: { grants: TunnelGrant[]; highlightedTunnelID?: string; highlightedTunnelName?: string; onCreate: (grant: TunnelGrant) => void }) {
  useEffect(() => {
    if (highlightedTunnelID || highlightedTunnelName) {
      const el = document.querySelector(".fm-grant-card.is-highlighted");
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
  }, [highlightedTunnelID, highlightedTunnelName, grants]);

  if (!grants.length) return <EmptyState icon={<Route size={25} />} title="暂无隧道授权" description="管理员授权后，可用路线会显示在这里" />;
  return <div className="fm-grant-grid">{grants.map((grant) => {
    const state = grant.effective_state || grant.state || (grant.enabled === false ? "suspended" : "active");
    const template = tunnelForGrant(grant, []);
    const usedPercent = grant.traffic_limit_bytes ? Math.min(100, (grantUsedBytes(grant) / grant.traffic_limit_bytes) * 100) : 0;
    const isTarget = Boolean(
      (highlightedTunnelID && (sameID(grant.tunnel_id, highlightedTunnelID) || sameID(resourceID(grant), highlightedTunnelID))) ||
      (highlightedTunnelName && tunnelName(grant, []).toLowerCase() === highlightedTunnelName.toLowerCase())
    );
    return <article className={`fm-grant-card ${isTarget ? "is-highlighted" : ""}`} key={String(resourceID(grant))}><header><span><Route size={18} /><strong>{tunnelName(grant, [])}</strong></span><Badge tone={stateTone(state)}>{stateLabel(state)}</Badge></header>{template ? <RouteLine hops={routeLineHops(template)} /> : null}<dl><div><dt>转发数量</dt><dd>{grantActiveForwards(grant)} / {grant.max_active_forwards}</dd></div><div><dt>每转发限速</dt><dd>{grant.per_forward_speed_mbps ? `${grant.per_forward_speed_mbps} Mbps` : "不限"}</dd></div><div><dt>连接数</dt><dd>{grant.per_forward_connection_limit || "不限"}</dd></div><div><dt>有效期</dt><dd>{displayDate(grant.expires_at)}</dd></div></dl><div className="fm-usage"><span><small>授权流量</small><strong>{formatBytes(grantUsedBytes(grant))} / {grant.traffic_limit_bytes ? formatBytes(grant.traffic_limit_bytes) : "不限"}</strong></span>{grant.traffic_limit_bytes ? <progress value={usedPercent} max="100" /> : null}</div><Button variant="secondary" disabled={state !== "active" || grantActiveForwards(grant) >= grant.max_active_forwards} onClick={() => onCreate(grant)}><Plus size={17} />使用此隧道创建</Button></article>;
  })}</div>;
}

function useHorizontalFlowScroll(depsKey: string) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState({ overflow: false, left: false, right: false });

  const sync = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const overflow = el.scrollWidth > el.clientWidth + 6;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setState((prev) => (prev.overflow === overflow && prev.left === left && prev.right === right ? prev : { overflow, left, right }));
  }, []);

  useEffect(() => {
    sync();
    const el = ref.current;
    if (!el) return;
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [depsKey, sync]);

  const scrollBy = useCallback((delta: number) => {
    ref.current?.scrollBy({ left: delta, behavior: "smooth" });
  }, []);

  return { ref, ...state, onScroll: sync, scrollBy };
}

function TunnelRouteFlowPreview({
  hopGroups,
  bidirectional = false,
  ecmpSensitivity = "standard",
}: {
  hopGroups: RouteHopGroup[];
  bidirectional?: boolean;
  ecmpSensitivity?: "standard" | "high" | "ultra";
}) {
  const [expandedGroups, setExpandedGroups] = useState<Record<number, boolean>>({});
  const scrollState = useHorizontalFlowScroll(`${hopGroups.map((g) => g.members.length).join(",")}-${JSON.stringify(expandedGroups)}`);

  if (!hopGroups.length) return null;
  const entryMembers = hopGroups[0]?.members ?? [];
  const hasOffline = hopGroups.some((g) => g.members.some((m) => m.status && !["online", "connected"].includes(m.status)));
  const hasLowestLatency = hopGroups.some((g, i) => i > 0 && g.members.length > 1 && g.strategy === "lowest_latency");
  const hasMultiHopDAG = hopGroups.length >= 3 && hasLowestLatency;
  const totalCandidatePaths = hopGroups.reduce((prod, g, idx) => prod * (idx === 0 ? 1 : Math.max(1, g.members.length)), 1);
  const sensitivityLabel = ecmpSensitivity === "ultra" ? "超灵敏" : ecmpSensitivity === "high" ? "高灵敏" : "标准";

  const statusTone = hasOffline ? "warn" : hasMultiHopDAG || bidirectional ? "info" : "good";
  const statusText = hasOffline
    ? "⚠ 路线含离线节点"
    : hasMultiHopDAG
    ? "✦ 全局 DAG 综合指数优选"
    : bidirectional
    ? "⇄ 双向对称（同步生成反向）"
    : hasLowestLatency
    ? "✦ 延迟 + 稳定性综合优选"
    : `✓ ${hopGroups.length} 跳链路就绪`;

  return (
    <div className="fm-flow-visualizer fm-tpl-visualizer" aria-label="隧道动态路线示意图">
      <div className="fm-flow-header">
        <div className="fm-flow-title">
          <Activity size={14} className="fm-flow-pulse-icon" />
          <span>动态路线示意图</span>
          <small className="fm-tpl-path-count">
            {hopGroups.length} 跳{totalCandidatePaths > 1 ? ` · ${entryMembers.length > 1 ? "多入口 × " : ""}${totalCandidatePaths} 条路径` : ""}
          </small>
        </div>
        <div className="fm-tpl-header-right">
          {scrollState.overflow ? (
            <span className="fm-flow-scroll-controls" aria-label="横向滚动路线图">
              <button type="button" disabled={!scrollState.left} aria-label="向左滚动路线图" onClick={() => scrollState.scrollBy(-260)}>‹</button>
              <button type="button" disabled={!scrollState.right} aria-label="向右滚动路线图" onClick={() => scrollState.scrollBy(260)}>›</button>
            </span>
          ) : null}
          <div className={`fm-flow-status-badge is-${statusTone}`}>{statusText}</div>
        </div>
      </div>

      <div className={`fm-flow-track-shell ${scrollState.left ? "has-fade-left" : ""} ${scrollState.right ? "has-fade-right" : ""}`}>
      <div
        ref={scrollState.ref}
        className={`fm-flow-track ${hopGroups.length >= 5 ? "is-long" : ""}`}
        onScroll={scrollState.onScroll}
      >
        <div className="fm-flow-node is-client">
          <div className="fm-flow-node-icon"><Laptop size={15} /></div>
          <div className="fm-flow-node-meta">
            <strong>客户端</strong>
            <small>用户入站</small>
          </div>
        </div>

        <div className="fm-flow-connector">
          <div className={`fm-flow-line ${entryMembers.length > 1 ? "is-multi" : ""}`}>
            {Array.from({ length: Math.min(3, Math.max(1, entryMembers.length)) }, (_, beamIndex) => (
              <span key={beamIndex} className="fm-flow-beam" style={{ animationDelay: `${beamIndex * 0.28}s` }} />
            ))}
          </div>
          <span className="fm-flow-step-tag">{entryMembers.length > 1 ? "任一入口入站" : "入站连接"}</span>
        </div>

        {hopGroups.map((group, idx) => {
          const isEntry = idx === 0;
          const isExit = idx === hopGroups.length - 1;
          const totalWeight = group.members.reduce((sum, m) => sum + m.weight, 0) || 1;
          const isGrouped = group.members.length > 1;
          const isGrid = group.members.length >= 3;
          const isExpanded = Boolean(expandedGroups[idx]);
          const maxVisible = isExpanded ? group.members.length : 4;
          const visibleMembers = group.members.slice(0, maxVisible);
          const hiddenMembers = group.members.slice(maxVisible);
          const groupKind = !isGrouped
            ? ""
            : isEntry
            ? "is-entry-group"
            : group.strategy === "round_robin"
            ? "is-balance-group"
            : group.strategy === "lowest_latency"
            ? "is-latency-group"
            : "is-failover-group";

          return (
            <Fragment key={`${group.members[0]?.id ?? idx}-${idx}`}>
              <div className={`fm-flow-group ${isGrouped ? `is-grouped ${groupKind}` : ""} ${isGrid ? "is-grid" : ""}`}>
                {visibleMembers.map((member, memberIndex) => {
                  const online = !member.status || ["online", "connected"].includes(member.status);
                  const standby = !isEntry && group.strategy === "failover" && memberIndex > 0 && online;
                  const roleNote = !online
                    ? "Agent 离线"
                    : isGrouped
                    ? (isEntry
                      ? "双活入口"
                      : group.strategy === "round_robin"
                      ? `权重 ${member.weight}`
                      : group.strategy === "lowest_latency"
                      ? "综合指数优选"
                      : memberIndex === 0
                      ? "主成员"
                      : "备成员待命")
                    : isEntry && isExit
                    ? "入口兼出口"
                    : isEntry
                    ? "入口 (第1跳)"
                    : isExit
                    ? `出口 (第${hopGroups.length}跳)`
                    : `中转 #${idx + 1}`;
                  return (
                    <div
                      key={member.id}
                      className={`fm-flow-node ${isEntry ? "is-entry" : isExit ? "is-exit" : "is-hop"} ${!online ? "is-error" : ""} ${standby ? "is-standby" : ""}`}
                      style={isGrouped ? { animationDelay: `${memberIndex * 0.35}s` } : undefined}
                    >
                      <div className="fm-flow-node-icon"><Server size={15} /></div>
                      <div className="fm-flow-node-meta">
                        <strong title={member.name}>
                          {isGrouped ? <i className="fm-hop-dot" style={{ animationDelay: `${memberIndex * 0.35}s` }} aria-hidden="true" /> : null}
                          {member.name}
                        </strong>
                        <small>{roleNote}</small>
                      </div>
                      {isGrouped ? (
                        <span
                          className={`fm-flow-member-beam ${!online ? "is-down" : standby ? "is-standby" : group.strategy === "lowest_latency" ? "is-latency" : ""}`}
                          style={group.strategy === "round_robin" && online ? { height: `${2 + Math.round((member.weight / totalWeight) * 4)}px` } : undefined}
                        />
                      ) : null}
                    </div>
                  );
                })}
                {hiddenMembers.length > 0 ? (
                  <button
                    type="button"
                    className="fm-flow-group-more"
                    title={`其余成员：${hiddenMembers.map((m) => m.name).join("、")}（点击展开）`}
                    onClick={() => setExpandedGroups((cur) => ({ ...cur, [idx]: true }))}
                  >
                    +{hiddenMembers.length} 台候选（共 {group.members.length} 台）
                  </button>
                ) : isExpanded && group.members.length > 4 ? (
                  <button
                    type="button"
                    className="fm-flow-group-more"
                    onClick={() => setExpandedGroups((cur) => ({ ...cur, [idx]: false }))}
                  >
                    收起（共 {group.members.length} 台）
                  </button>
                ) : null}
              </div>

              <div className="fm-flow-connector">
                <div className={`fm-flow-line ${isGrouped ? "is-multi" : ""} ${!isExit && group.strategy === "lowest_latency" ? "is-good" : ""}`}>
                  {Array.from({ length: Math.min(3, Math.max(1, group.members.length)) }, (_, beamIndex) => (
                    <span
                      key={beamIndex}
                      className={`fm-flow-beam ${!isExit && hasLowestLatency ? "is-good" : ""}`}
                      style={{ animationDelay: `${(idx + 1) * 0.32 + beamIndex * 0.25}s` }}
                    />
                  ))}
                  {bidirectional && !isExit ? (
                    <span className="fm-flow-beam is-reverse" style={{ animationDelay: `${(idx + 1) * 0.4 + 0.6}s` }} />
                  ) : null}
                </div>
                <span className="fm-flow-step-tag">
                  {isExit
                    ? "出口交付"
                    : bidirectional
                    ? "双向穿透"
                    : hopGroups[idx + 1]?.members.length > 1
                    ? strategyLabel(hopGroups[idx + 1].strategy)
                    : "隧道穿透"}
                </span>
              </div>
            </Fragment>
          );
        })}

        <div className="fm-flow-node is-target">
          <div className="fm-flow-node-icon"><Globe size={15} /></div>
          <div className="fm-flow-node-meta">
            <strong>落地目标</strong>
            <small>节点 / 自定义</small>
          </div>
        </div>
      </div>
      </div>

      <div className="fm-tpl-flow-meta">
        <span>⚡ 入口 ECMP 源端口优选：<strong>{sensitivityLabel}</strong>（全策略生效）</span>
        {hasMultiHopDAG ? <span>🧭 自动按延迟 55% + 稳定性 45% 全局 DAG 选最优完整路径</span> : null}
        {bidirectional ? <span>⇄ 反向模板自动镜像全部跳序与策略</span> : null}
        {scrollState.overflow ? <span>↔ 超长链路支持左右滑动或点击右上角箭头浏览全跳</span> : null}
      </div>
    </div>
  );
}

function ForwardFlowVisualizer({
  grantTunnel,
  grant,
  templates = [],
  target,
  targetType = "managed_node",
  customTarget,
}: {
  grantTunnel?: TunnelTemplate;
  grant?: TunnelGrant;
  templates?: TunnelTemplate[];
  target?: NodeItem;
  targetType?: "managed_node" | "custom";
  customTarget?: { host: string; port: string };
}) {
  const hopGroups = useMemo<RouteHopGroup[]>(() => {
    if (grantTunnel) {
      const raw = routeHopGroups(grantTunnel);
      if (raw.length > 0) return raw;
    }
    return [{ strategy: "single", members: [{ id: 0, name: grant ? tunnelName(grant, templates) : "中转隧道", weight: 1, priority: 0 }] }];
  }, [grantTunnel, grant, templates]);
  const hops = hopGroups.map((g) => ({ id: g.members[0]?.id ?? 0, name: g.members[0]?.name ?? "" }));

  const entryHop = hops[0];
  const entryMembers = hopGroups[0]?.members ?? [];
  const entryLabel = entryMembers.length > 1 ? entryMembers.map((m) => m.name).join(" + ") : entryHop?.name;
  const exitHop = hops[hops.length - 1];
  const targetServer = (target?.original_server || "").trim();
  const entryServerName = (entryHop?.name || "").trim().toLowerCase();
  const exitServerName = (exitHop?.name || "").trim().toLowerCase();
  const targetServerLower = targetServer.toLowerCase();

  const isLocalHandover = Boolean(
    targetType !== "custom" &&
      targetServer &&
      exitServerName &&
      (targetServerLower === exitServerName ||
        exitServerName.includes(targetServerLower) ||
        targetServerLower.includes(exitServerName))
  );

  const isLoopback = Boolean(
    targetType !== "custom" &&
      !isLocalHandover &&
      targetServer &&
      entryServerName &&
      exitServerName &&
      (targetServerLower === entryServerName ||
        entryServerName.includes(targetServerLower) ||
        targetServerLower.includes(entryServerName)) &&
      entryServerName !== exitServerName
  );

  let tone: "good" | "warn" | "info" = "info";
  let statusBadge = targetType === "custom" ? "公网端点交付" : "跨区网络交付";
  let diagnostic = targetType === "custom"
    ? customTarget?.host
      ? `流量自入口【${entryLabel || "入口"}】进入隧道，于出口【${exitHop?.name || "出口"}】直接交付至自定义公网目标【${customTarget.host}:${customTarget.port || "..."}】。`
      : "请输入自定义目标的公网 IP 或域名与端口，即可查看流量走向。"
    : target
      ? `流量自入口【${entryLabel || "入口"}】进入隧道，于出口【${exitHop?.name || "出口"}】发往目标节点【${target.node_name}${targetServer ? ` (${targetServer})` : ""}】。`
      : "请在上方选择目标节点，即可查看完整的流量走向与拓扑诊断。";

  if (targetType !== "custom" && target) {
    if (isLoopback) {
      tone = "warn";
      statusBadge = "⚠️ 绕路折返 (建议反向)";
      diagnostic = `注意：目标节点与入口同在「${entryHop.name}」，但出口在「${exitHop.name}」。流量将由 ${entryHop.name} 穿透至 ${exitHop.name} 后又折返连回 ${targetServer} 节点，产生额外跨区延迟！建议在步骤一选择反向对称隧道（${exitHop.name} → ${entryHop.name}）。`;
    } else if (isLocalHandover) {
      tone = "good";
      statusBadge = "✓ 同机直连 (极低延迟)";
      diagnostic = `最佳拓扑：隧道出口【${exitHop.name}】与目标节点归属同一服务器，流量经本机回环直接交付，零额外跨海开销。`;
    }
  }

  if (entryMembers.length > 1) {
    diagnostic += ` 双入口双活：${entryMembers.map((m) => m.name).join("、")} 同端口监听，客户端连任一入口都通。`;
  }

  const [expandedGroups, setExpandedGroups] = useState<Record<number, boolean>>({});
  const wizardScroll = useHorizontalFlowScroll(`${hopGroups.map((g) => g.members.length).join(",")}-${JSON.stringify(expandedGroups)}`);

  return (
    <div className="fm-flow-visualizer" aria-label="流量走向动效图">
      <div className="fm-flow-header">
        <div className="fm-flow-title">
          <Activity size={14} className="fm-flow-pulse-icon" />
          <span>实时流量走向模拟</span>
        </div>
        <div className="fm-tpl-header-right">
          {wizardScroll.overflow ? (
            <span className="fm-flow-scroll-controls" aria-label="横向滚动向导流量图">
              <button type="button" disabled={!wizardScroll.left} aria-label="向左滚动流量图" onClick={() => wizardScroll.scrollBy(-260)}>‹</button>
              <button type="button" disabled={!wizardScroll.right} aria-label="向右滚动流量图" onClick={() => wizardScroll.scrollBy(260)}>›</button>
            </span>
          ) : null}
          <div className={`fm-flow-status-badge is-${tone}`}>
            {statusBadge}
          </div>
        </div>
      </div>

      <div className={`fm-flow-track-shell ${wizardScroll.left ? "has-fade-left" : ""} ${wizardScroll.right ? "has-fade-right" : ""}`}>
      <div
        ref={wizardScroll.ref}
        className={`fm-flow-track ${hopGroups.length >= 4 ? "is-long" : ""}`}
        onScroll={wizardScroll.onScroll}
      >
        <div className="fm-flow-node is-client">
          <div className="fm-flow-node-icon"><Laptop size={15} /></div>
          <div className="fm-flow-node-meta">
            <strong>客户端</strong>
            <small>用户设备</small>
          </div>
        </div>

        <div className="fm-flow-connector">
          <div className={`fm-flow-line ${entryMembers.length > 1 ? "is-multi" : ""}`}>
            {Array.from({ length: Math.min(3, Math.max(1, entryMembers.length)) }, (_, beamIndex) => (
              <span key={beamIndex} className="fm-flow-beam" style={{ animationDelay: `${beamIndex * 0.18}s` }} />
            ))}
          </div>
          <span className="fm-flow-step-tag">{entryMembers.length > 1 ? "任一入口入站" : "入站连接"}</span>
        </div>

        {hopGroups.map((group, idx) => {
          const isEntry = idx === 0;
          const isExit = idx === hopGroups.length - 1;
          const totalWeight = group.members.reduce((sum, m) => sum + m.weight, 0) || 1;
          const isGrouped = group.members.length > 1;
          const isGrid = group.members.length >= 3;
          const isExpanded = Boolean(expandedGroups[idx]);
          const visibleMembers = isExpanded ? group.members : group.members.slice(0, 4);
          const hiddenMembers = group.members.slice(visibleMembers.length);
          const groupKind = !isGrouped ? "" : isEntry ? "is-entry-group" : group.strategy === "round_robin" ? "is-balance-group" : group.strategy === "lowest_latency" ? "is-latency-group" : "is-failover-group";
          return (
            <Fragment key={`${group.members[0]?.name}-${idx}`}>
              <div className={`fm-flow-group ${isGrouped ? `is-grouped ${groupKind}` : ""} ${isGrid ? "is-grid" : ""}`}>
                {visibleMembers.map((member, memberIndex) => {
                  const online = !member.status || ["online", "connected"].includes(member.status);
                  const standby = !isEntry && group.strategy === "failover" && memberIndex > 0 && online;
                  return (
                    <div key={member.id} className={`fm-flow-node ${isEntry ? "is-entry" : isExit ? "is-exit" : "is-hop"} ${!online ? "is-error" : ""} ${standby ? "is-standby" : ""}`} style={isGrouped ? { animationDelay: `${memberIndex * 0.35}s` } : undefined}>
                      <div className="fm-flow-node-icon"><Server size={15} /></div>
                      <div className="fm-flow-node-meta">
                        <strong title={member.name}>{isGrouped ? <i className="fm-hop-dot" style={{ animationDelay: `${memberIndex * 0.35}s` }} aria-hidden="true" /> : null}{member.name}</strong>
                        <small>{group.members.length > 1
                          ? (isEntry ? "入口 · 双活同端口" : group.strategy === "round_robin" ? `权重 ${member.weight}` : group.strategy === "lowest_latency" ? "延迟优选候选" : memberIndex === 0 ? "主成员" : "备成员待命")
                          : isEntry ? "入口 (第1跳)" : isExit ? `出口 (第${hopGroups.length}跳)` : `中转 #${idx + 1}`}</small>
                      </div>
                      {group.members.length > 1 ? (
                        <span className={`fm-flow-member-beam ${!online ? "is-down" : standby ? "is-standby" : group.strategy === "lowest_latency" ? "is-latency" : ""}`}
                          style={group.strategy === "round_robin" && online ? { height: `${2 + Math.round((member.weight / totalWeight) * 4)}px` } : undefined} />
                      ) : null}
                    </div>
                  );
                })}
                {hiddenMembers.length > 0 ? (
                  <button
                    type="button"
                    className="fm-flow-group-more"
                    title={`其余成员：${hiddenMembers.map((m) => m.name).join("、")}（点击展开）`}
                    onClick={() => setExpandedGroups((cur) => ({ ...cur, [idx]: true }))}
                  >
                    +{hiddenMembers.length} 台候选（共 {group.members.length} 台）
                  </button>
                ) : isExpanded && group.members.length > 4 ? (
                  <button
                    type="button"
                    className="fm-flow-group-more"
                    onClick={() => setExpandedGroups((cur) => ({ ...cur, [idx]: false }))}
                  >
                    收起（共 {group.members.length} 台）
                  </button>
                ) : null}
              </div>

              <div className="fm-flow-connector">
                <div className={`fm-flow-line ${group.members.length > 1 ? "is-multi" : ""} ${isExit ? (isLoopback ? "is-warn" : isLocalHandover ? "is-good" : "") : ""}`}>
                  {Array.from({ length: Math.min(3, Math.max(1, group.members.length)) }, (_, beamIndex) => (
                    <span
                      key={beamIndex}
                      className={`fm-flow-beam ${isExit ? (isLoopback ? "is-warn" : isLocalHandover ? "is-good" : "") : ""}`}
                      style={{ animationDelay: `${(idx + 1) * 0.35 + beamIndex * 0.18}s` }}
                    />
                  ))}
                </div>
                <span className="fm-flow-step-tag">
                  {isExit
                    ? (isLocalHandover ? "本机直连" : isLoopback ? "折返公网" : "出口交付")
                    : "隧道穿透"}
                </span>
              </div>
            </Fragment>
          );
        })}

        <div className={`fm-flow-node is-target ${isLoopback ? "is-warn" : isLocalHandover ? "is-good" : ""}`}>
          <div className="fm-flow-node-icon">
            {targetType === "custom" ? <Network size={15} /> : <Radio size={15} />}
          </div>
          <div className="fm-flow-node-meta">
            <strong title={targetType === "custom" ? (customTarget?.host ? `${customTarget.host}:${customTarget.port || "..."}` : "自定义公网目标") : (target?.node_name || "未选目标")}>
              {targetType === "custom"
                ? (customTarget?.host ? `${customTarget.host}:${customTarget.port || "..."}` : "自定义公网目标")
                : (target?.node_name || "目标节点")}
            </strong>
            <small>
              {targetType === "custom"
                ? (customTarget?.host ? "公网目标" : "等待输入")
                : (target ? target.protocol.toUpperCase() : "等待选择")}
            </small>
          </div>
        </div>

        <div className="fm-flow-connector">
          <div className="fm-flow-line">
            <span className="fm-flow-beam" style={{ animationDelay: `${(hopGroups.length + 1) * 0.35}s` }} />
          </div>
          <span className="fm-flow-step-tag">出海访问</span>
        </div>

        <div className="fm-flow-node is-internet">
          <div className="fm-flow-node-icon"><Globe size={15} /></div>
          <div className="fm-flow-node-meta">
            <strong>目标网站</strong>
            <small>Internet</small>
          </div>
        </div>
      </div>
      </div>

      <div className={`fm-flow-diagnostic is-${tone}`}>
        <Info size={14} />
        <div className="fm-flow-diag-content">
          <span>{diagnostic}</span>
          {targetType === "custom" ? (
            customTarget?.host ? (
              <div className="fm-flow-target-meta">
                <span>公网地址: {customTarget.host}</span>
                <span className="fm-flow-meta-sep">·</span>
                <span>目标端口: {customTarget.port || "未指定"}</span>
                <span className="fm-flow-meta-sep">·</span>
                <span className="fm-meta-good">自定义公网端点</span>
              </div>
            ) : null
          ) : target ? (
            <div className="fm-flow-target-meta">
              <span>节点 ID: {target.id}</span>
              <span className="fm-flow-meta-sep">·</span>
              <span>入站: {target.inbound_tag || "默认入站"}</span>
              <span className="fm-flow-meta-sep">·</span>
              <span className={target.enabled ? "fm-meta-good" : "fm-meta-warn"}>
                {target.enabled ? "正常运行" : "已停用"}
              </span>
              {target.tag ? (
                <>
                  <span className="fm-flow-meta-sep">·</span>
                  <span>标签: {target.tag}</span>
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function ForwardWizard({
  grants,
  initialGrantID,
  initialTargetNodeID,
  nodes,
  templates = [],
  onClose,
  onComplete,
}: {
  grants: TunnelGrant[];
  initialGrantID?: string;
  initialTargetNodeID?: string | number;
  nodes: NodeItem[];
  templates?: TunnelTemplate[];
  onClose: () => void;
  onComplete: () => Promise<void>;
}) {
  const [step, setStep] = useState(1);
  const matchedTarget = initialTargetNodeID
    ? nodes.find((node) => String(node.id) === String(initialTargetNodeID))
    : undefined;
  const [draft, setDraft] = useState<ForwardDraft>({
    grantID: grants.some((grant) => sameID(resourceID(grant), initialGrantID))
      ? initialGrantID || ""
      : grants[0]
      ? String(resourceID(grants[0]))
      : "",
    targetType: "managed_node",
    targetNodeID: matchedTarget
      ? String(matchedTarget.id)
      : nodes[0]
      ? String(nodes[0].id)
      : "",
    customHost: "",
    customPort: "",
    name: "",
    requestedEntryPort: "",
    sourcePortECMPMode: "auto",
    sourceCIDRs: "",
  });
  const grantGroups = useMemo(() => groupGrants(grants, templates), [grants, templates]);
  const activeGroup = useMemo(() => {
    return (
      grantGroups.find(
        (g) =>
          sameID(resourceID(g.forwardGrant), draft.grantID) ||
          (g.reverseGrant && sameID(resourceID(g.reverseGrant), draft.grantID))
      ) || grantGroups[0]
    );
  }, [grantGroups, draft.grantID]);

  const isReverse = Boolean(
    activeGroup?.reverseGrant && sameID(resourceID(activeGroup.reverseGrant), draft.grantID)
  );
  const direction: "forward" | "reverse" = isReverse ? "reverse" : "forward";

  const forwardHops = useMemo(() => {
    if (!activeGroup) return [];
    return activeGroup.forwardTemplate ? routeHops(activeGroup.forwardTemplate) : activeGroup.hops;
  }, [activeGroup]);

  const reverseHops = useMemo(() => {
    if (!activeGroup?.reverseGrant) return [];
    return activeGroup.reverseTemplate
      ? routeHops(activeGroup.reverseTemplate)
      : [...forwardHops].reverse();
  }, [activeGroup, forwardHops]);

  const forwardHopsText = forwardHops.map((h) => h.name).join(" ➔ ");
  const reverseHopsText = reverseHops.map((h) => h.name).join(" ➔ ");

  const [selectedServer, setSelectedServer] = useState<string>(
    () => matchedTarget?.original_server?.trim() || "",
  );
  const [nodeSearch, setNodeSearch] = useState<string>("");
  const [preflight, setPreflight] = useState<PreflightResult | null>(null);
  const [working, setWorking] = useState<"preflight" | "create" | "">("");
  const [error, setError] = useState("");
  const grant = grants.find((item) => sameID(resourceID(item), draft.grantID));
  const grantTunnel = grant ? tunnelForGrant(grant, templates) : undefined;
  const target = nodes.find((node) => String(node.id) === draft.targetNodeID);
  const sourceCIDRs = draft.sourceCIDRs.split(/[\n,]/).map((item) => item.trim()).filter(Boolean);
  const requestedEntryPort = Number(draft.requestedEntryPort) || 0;
  const requestedPortValid = !draft.requestedEntryPort || (Number.isInteger(requestedEntryPort) && requestedEntryPort >= 1 && requestedEntryPort <= 65535);
  const portCheckURL = step === 3 && draft.grantID && draft.requestedEntryPort.trim()
    ? `/api/user/forwards/port-check?grant_id=${encodeURIComponent(draft.grantID)}&port=${encodeURIComponent(draft.requestedEntryPort.trim())}`
    : null;
  const portCheck = useDebouncedPortCheck({
    enabled: step === 3 && Boolean(draft.grantID),
    url: portCheckURL,
    port: draft.requestedEntryPort,
    minPort: 1,
    maxPort: 65535,
  });

  const serverOptions = useMemo(() => {
    const map = new Map<string, number>();
    nodes.forEach((node) => {
      const srv = (node.original_server || "其他服务器").trim();
      map.set(srv, (map.get(srv) ?? 0) + 1);
    });
    return Array.from(map.entries()).map(([name, count]) => ({ name, count }));
  }, [nodes]);

  const filteredNodes = useMemo(() => {
    let list = nodes;
    if (selectedServer) {
      list = list.filter((node) => (node.original_server || "其他服务器").trim() === selectedServer);
    }
    const q = nodeSearch.trim().toLowerCase();
    if (q) {
      list = list.filter((node) => {
        const text = [node.node_name, node.protocol, node.tag, node.original_server].filter(Boolean).join(" ").toLowerCase();
        return text.includes(q);
      });
    }
    return list;
  }, [nodes, selectedServer, nodeSearch]);

  const otherServerMatches = useMemo(() => {
    if (!selectedServer || !nodeSearch.trim()) return 0;
    const q = nodeSearch.trim().toLowerCase();
    return nodes.filter((node) => {
      const srv = (node.original_server || "其他服务器").trim();
      if (srv === selectedServer) return false;
      const text = [node.node_name, node.protocol, node.tag, node.original_server].filter(Boolean).join(" ").toLowerCase();
      return text.includes(q);
    }).length;
  }, [nodes, selectedServer, nodeSearch]);

  const handleServerChange = (newServer: string) => {
    setSelectedServer(newServer);
    const matching = newServer
      ? nodes.filter((node) => (node.original_server || "其他服务器").trim() === newServer)
      : nodes;
    const currentStillValid = matching.some((node) => String(node.id) === draft.targetNodeID);
    if (!currentStillValid && matching.length > 0) {
      update("targetNodeID", String(matching[0].id));
    }
  };

  const handleNodeSelect = (newNodeID: string) => {
    update("targetNodeID", newNodeID);
    const node = nodes.find((n) => String(n.id) === newNodeID);
    if (node && node.original_server) {
      setSelectedServer(node.original_server.trim());
    }
  };

  useEffect(() => {
    if (step === 2 && filteredNodes.length > 0) {
      const currentStillValid = filteredNodes.some((node) => String(node.id) === draft.targetNodeID);
      if (!currentStillValid) {
        update("targetNodeID", String(filteredNodes[0].id));
      }
    }
  }, [step, filteredNodes, draft.targetNodeID]);

  const isCustomTargetValid = Boolean(draft.customHost.trim()) &&
    Number.isInteger(Number(draft.customPort)) &&
    Number(draft.customPort) >= 1 &&
    Number(draft.customPort) <= 65535;

  const stepValid = step === 1
    ? Boolean(grant)
    : step === 2
      ? draft.targetType === "custom"
        ? isCustomTargetValid
        : Boolean(target && (!nodes.length || filteredNodes.some((n) => String(n.id) === String(target.id))))
      : step === 3
        ? Boolean(draft.name.trim()) && requestedPortValid && !isPortCheckBlocking(portCheck)
        : Boolean(preflight && preflight.success !== false && preflight.ready !== false);

  const payload = () => ({
    grant_id: draft.grantID,
    name: draft.name.trim(),
    target: draft.targetType === "custom"
      ? { type: "custom", host: draft.customHost.trim(), port: Number(draft.customPort) }
      : { type: "managed_node", node_id: Number(draft.targetNodeID) },
    network: "tcp_udp",
    requested_entry_port: requestedEntryPort,
    source_port_ecmp_mode: draft.sourcePortECMPMode,
    source_cidrs: sourceCIDRs,
  });
  const update = <K extends keyof ForwardDraft>(key: K, value: ForwardDraft[K]) => { setDraft((current) => ({ ...current, [key]: value })); setPreflight(null); };
  const next = async () => {
    if (!stepValid || step >= 4) return;
    if (step < 3) { setStep((current) => current + 1); return; }
    setWorking("preflight"); setError("");
    try { const result = await api.post<unknown>("/api/user/forwards/preflight", payload(), { idempotencyKey: idempotencyKey() }); setPreflight(responseObject<PreflightResult>(result, "preflight", "result")); setStep(4); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "转发预检失败"); }
    finally { setWorking(""); }
  };
  const create = async () => {
    if (!stepValid || !preflight) return;
    setWorking("create"); setError("");
    try { await api.post("/api/user/forwards", payload(), { idempotencyKey: idempotencyKey() }); await onComplete(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "转发创建失败"); setWorking(""); }
  };
  return <Dialog title="创建用户转发" description="TCP 与 UDP 共用端口，支持双向隧道两端使用相同入口端口。" onClose={onClose} wide dismissible={!working}><div className="fm-wizard"><ol className="fm-steps" aria-label="创建转发步骤">{([[1, "选择隧道"], [2, "选择目标"], [3, "转发设置"], [4, "确认创建"]] as const).map(([number, label]) => <li key={number} className={step === number ? "is-active" : step > number ? "is-done" : ""}><span>{step > number ? <Check size={14} /> : number}</span><strong>{label}</strong></li>)}</ol>{error ? <ErrorState message={error} /> : null}
    <div className="fm-wizard-content">{step === 1 ? (!grantGroups.length ? <EmptyState icon={<Route size={25} />} title="暂无可用隧道" description="管理员尚未开通可用路线或模板未激活" /> : <div className="fm-choice-grid">{grantGroups.map((group) => { const isSelected = sameID(resourceID(group.forwardGrant), draft.grantID) || (group.reverseGrant && sameID(resourceID(group.reverseGrant), draft.grantID)); return <button type="button" key={group.key} className={isSelected ? "is-active" : ""} onClick={() => update("grantID", String(resourceID(group.forwardGrant)))}><span><Route size={19} /><strong>{group.name}</strong>{group.isBidirectional ? <span className="fm-badge-bidi">双向</span> : null}</span><RouteLine hops={group.hopGroups?.length ? group.hopGroups.map((g) => ({ name: g.members[0]?.name ?? "", members: g.members, strategy: g.strategy })) : group.hops.map((hop) => ({ name: hop.name }))} bidirectional={group.isBidirectional} /><small>{group.speedMbps ? `${group.speedMbps} Mbps` : "不限速"} · {group.connectionLimit ? `${group.connectionLimit} 连接` : "不限连接"} · 至 {displayDate(group.expiresAt)}</small></button>; })}</div>) : null}
      {step === 2 ? <>
        <div className="fm-step2-header">
          <div className="fm-target-segmented">
            <button
              type="button"
              className={draft.targetType === "managed_node" ? "is-active" : ""}
              onClick={() => update("targetType", "managed_node")}
            >
              <Server size={14} />
              <span>受管节点</span>
              {draft.targetType === "managed_node" ? <Check size={13} /> : null}
            </button>
            <button
              type="button"
              className={draft.targetType === "custom" ? "is-active" : ""}
              onClick={() => update("targetType", "custom")}
            >
              <Network size={14} />
              <span>自定义公网目标</span>
              {draft.targetType === "custom" ? <Check size={13} /> : null}
            </button>
          </div>

          {activeGroup?.isBidirectional ? (
            <div className="fm-direction-slider" role="radiogroup" aria-label="隧道流向切换">
              <button
                type="button"
                className={`fm-direction-btn ${direction === "forward" ? "is-active" : ""}`}
                onClick={() => update("grantID", String(resourceID(activeGroup.forwardGrant)))}
              >
                <span className="fm-dir-badge">正向</span>
                <span className="fm-dir-text">{forwardHopsText}</span>
                {direction === "forward" ? <Check size={13} /> : null}
              </button>
              <button
                type="button"
                className={`fm-direction-btn ${direction === "reverse" ? "is-active" : ""}`}
                onClick={() =>
                  activeGroup.reverseGrant &&
                  update("grantID", String(resourceID(activeGroup.reverseGrant)))
                }
              >
                <span className="fm-dir-badge">反向</span>
                <span className="fm-dir-text">{reverseHopsText}</span>
                {direction === "reverse" ? <Check size={13} /> : null}
              </button>
            </div>
          ) : null}
        </div>
        {draft.targetType === "custom" ? (
          <div className="fm-form" style={{ marginTop: 10 }}>
            <div className="fm-form-grid">
              <Field label="目标主机 / IP" hint="支持 IPv4、IPv6 或外部域名（如 198.51.100.24 或 api.example.com）">
                <input
                  autoFocus
                  aria-label="目标主机"
                  type="text"
                  placeholder="例如：198.51.100.24 或 api.example.com"
                  value={draft.customHost}
                  onChange={(event) => update("customHost", event.target.value.trim())}
                />
              </Field>

              <Field label="目标端口" hint="目标服务监听端口（1 至 65535）">
                <input
                  aria-label="目标端口"
                  type="number"
                  min="1"
                  max="65535"
                  placeholder="例如：443 或 8080"
                  value={draft.customPort}
                  onChange={(event) => update("customPort", event.target.value)}
                />
              </Field>
            </div>

            <div className="fm-capability-note">
              <Network size={16} />
              <span>流量经隧道各跳到达出口服务器后，将由出口直接通过 TCP/UDP 将流量交付至该公网地址与端口。</span>
            </div>

            <ForwardFlowVisualizer
              grantTunnel={grantTunnel}
              grant={grant}
              templates={templates}
              targetType="custom"
              customTarget={{ host: draft.customHost.trim(), port: draft.customPort.trim() }}
            />
          </div>
        ) : nodes.length ? (
          <div className="fm-form" style={{ marginTop: 10 }}>
            <div className="fm-form-grid">
              <Field label="目标服务器">
                <select
                  aria-label="目标服务器"
                  value={selectedServer}
                  onChange={(event) => handleServerChange(event.target.value)}
                >
                  <option value="">全部服务器（{serverOptions.length} 个服务器 · 共 {nodes.length} 个节点）</option>
                  {serverOptions.map((srv) => (
                    <option key={srv.name} value={srv.name}>
                      {srv.name}（{srv.count} 个节点）
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="节点预筛选">
                <div className="fm-search-wrap">
                  <Search size={15} className="fm-search-icon" />
                  <input
                    aria-label="节点预筛选"
                    type="text"
                    placeholder="搜索节点名称、协议或服务器..."
                    value={nodeSearch}
                    onChange={(event) => setNodeSearch(event.target.value)}
                  />
                  {nodeSearch ? (
                    <button
                      type="button"
                      className="fm-search-clear"
                      onClick={() => setNodeSearch("")}
                      title="清空搜索"
                    >
                      <X size={13} />
                    </button>
                  ) : null}
                </div>
              </Field>
            </div>

            {otherServerMatches > 0 && filteredNodes.length === 0 ? (
              <div className="fm-filter-tip">
                <span>当前服务器下无匹配项，但在其他服务器找到 {otherServerMatches} 个节点。</span>
                <button
                  type="button"
                  className="fm-text-action"
                  onClick={() => setSelectedServer("")}
                >
                  切换至全部服务器
                </button>
              </div>
            ) : null}

            <Field label="最终目标节点">
              <select
                aria-label="最终目标节点"
                value={draft.targetNodeID}
                onChange={(event) => handleNodeSelect(event.target.value)}
              >
                {filteredNodes.length === 0 ? (
                  <option value="" disabled>无匹配节点（请调整筛选条件）</option>
                ) : (
                  filteredNodes.map((node) => (
                    <option key={node.id} value={node.id}>
                      {node.node_name} · {node.protocol.toUpperCase()}
                      {node.original_server ? ` [${node.original_server}]` : ""}
                    </option>
                  ))
                )}
              </select>
            </Field>

            <ForwardFlowVisualizer
              grantTunnel={grantTunnel}
              grant={grant}
              templates={templates}
              target={target}
              targetType="managed_node"
            />
          </div>
        ) : (
          <EmptyState
            icon={<Server size={24} />}
            title="没有可用受管节点"
            description="请先在节点管理中开通或导入符合条件的节点，或切换到“自定义公网目标”直接转发至外部主机"
          />
        )}
      </> : null}
      {step === 3 ? <div className="fm-form"><div className="fm-form-grid"><Field label="转发名称"><input autoFocus value={draft.name} onChange={(event) => update("name", event.target.value)} placeholder="例如：香港入口到美国 Reality" /></Field><Field label="网络类型"><select value="tcp_udp" disabled><option value="tcp_udp">TCP + UDP</option></select></Field></div><div className="fm-form-grid"><div className="port-field-group"><Field label="入口端口（可选）" hint="例如 2022；留空时自动分配空闲端口。支持双向隧道两端使用相同入口端口。"><input type="number" min="1" max="65535" value={draft.requestedEntryPort} onChange={(event) => update("requestedEntryPort", event.target.value)} placeholder="自动选择" /></Field><PortCheckHint state={portCheck} /></div><Field label="TCP 源端口 ECMP 优选（可选）" hint={SOURCE_PORT_ECMP_OPTIONS.find((item) => item.value === draft.sourcePortECMPMode)?.hint}><select aria-label="TCP 源端口 ECMP 优选" value={draft.sourcePortECMPMode} onChange={(event) => update("sourcePortECMPMode", event.target.value as SourcePortECMPMode)}>{SOURCE_PORT_ECMP_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}</select></Field></div><Field label="入口来源 CIDR 白名单（可选）" hint="每行或逗号分隔；留空时遵循隧道模板策略"><textarea rows={2} value={draft.sourceCIDRs} onChange={(event) => update("sourceCIDRs", event.target.value)} placeholder="例如：203.0.113.8/32" /></Field><div className="fm-capability-note"><ShieldCheck size={17} /><span>入口节点绑定入口端口，中转跳点自动分配内部端口，支持双向隧道两端使用相同入口端口。</span></div></div> : null}
      {step === 4 ? <div className="fm-review"><div className="fm-review-route"><span>固定路线</span>{grantTunnel ? <RouteLine hops={[...routeLineHops(grantTunnel), { name: draft.targetType === "custom" ? (draft.customHost.trim() || "公网目标") : (target?.node_name || "目标节点") }]} /> : <strong>{grant ? tunnelName(grant, templates) : "已授权隧道"} → {draft.targetType === "custom" ? `${draft.customHost.trim()}:${draft.customPort.trim()}` : target?.node_name}</strong>}</div><dl><div><dt>转发名称</dt><dd>{draft.name}</dd></div><div><dt>网络与入口</dt><dd>TCP + UDP · {requestedEntryPort ? `入口端口 ${requestedEntryPort}` : "自动分配入口端口"}</dd></div>{draft.sourcePortECMPMode !== "off" ? <div><dt>源端口 ECMP</dt><dd>{sourcePortModeLabel(draft.sourcePortECMPMode)}</dd></div> : null}<div><dt>最终目标</dt><dd>{draft.targetType === "custom" ? `自定义公网目标 (${draft.customHost.trim()}:${draft.customPort.trim()})` : `${target?.node_name || "目标节点"}${target?.original_server ? ` (${target.original_server})` : ""}`}</dd></div><div><dt>有效期</dt><dd>{displayDate(preflight?.effective_expires_at || grant?.expires_at)}</dd></div><div><dt>每转发限速</dt><dd>{grant?.per_forward_speed_mbps ? `${grant.per_forward_speed_mbps} Mbps` : "不限"}</dd></div><div><dt>连接数</dt><dd>{grant?.per_forward_connection_limit || "不限"}</dd></div><div><dt>计费流量</dt><dd>仅入口统计一次</dd></div><div><dt>入口预览</dt><dd>{(() => {
              const port = preflight?.entry_port || requestedEntryPort || "自动";
              const hosts = (preflight?.entries?.length || preflight?.entry_members?.length)
                ? (preflight.entries ?? preflight.entry_members)!.map((item) => item.host || item.address || item.connect_host || item.server_name || "").filter(Boolean)
                : (preflight?.entry_addresses?.length || preflight?.entry_hosts?.length)
                  ? (preflight.entry_addresses ?? preflight.entry_hosts)!
                  : preflight?.entry_host || preflight?.entry_address
                    ? [preflight.entry_host || preflight.entry_address!]
                    : routeHopGroups(grantTunnel)[0]?.members.map((m) => m.host || m.name) ?? [];
              if (!hosts.length) return requestedEntryPort ? `创建后使用 ${requestedEntryPort}` : "创建后由系统分配";
              const addresses = hosts.map((host) => host.includes(":") && !host.startsWith("[") && host.split(":").length === 2 ? host : `${host}:${port}`);
              return addresses.length > 1 ? `双入口双活：${addresses.join("、")}（任一可连）` : addresses[0];
            })()}</dd></div></dl><div className={`fm-preflight ${preflight?.success === false || preflight?.ready === false ? "is-bad" : "is-good"}`}><ShieldCheck size={18} /><span><strong>{preflight?.success === false || preflight?.ready === false ? "预检未通过" : "转发预检通过"}</strong><small>{preflight?.message || "授权、目标、路线和端口资源均满足创建条件"}</small>{preflight?.warnings?.map((warning) => <small key={warning}>{warning}</small>)}</span></div></div> : null}</div>
    <div className="dialog-actions"><Button type="button" variant="secondary" disabled={Boolean(working)} onClick={step === 1 ? onClose : () => setStep((current) => current - 1)}>{step === 1 ? "取消" : "上一步"}</Button>{step < 4 ? <Button type="button" disabled={!stepValid || Boolean(working)} onClick={() => void next()}>{working === "preflight" ? <Spinner label="正在预检" /> : <>下一步<ArrowRight size={16} /></>}</Button> : <Button type="button" disabled={!stepValid || Boolean(working)} onClick={() => void create()}>{working === "create" ? <Spinner label="正在创建" /> : <><Check size={16} />确认创建</>}</Button>}</div>
  </div></Dialog>;
}
