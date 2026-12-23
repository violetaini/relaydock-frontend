import { useCallback, useEffect, useState } from "react";
import {
  Gauge,
  RefreshCw,
  RotateCw,
  Trash2,
  Unplug,
} from "lucide-react";
import { api } from "./api";
import { protocolBadgeText } from "./managed-node-presets";
import { Badge, ConfirmDialog, EmptyState, ErrorState, IconButton, Spinner, Surface } from "./ui";
import type { ManagedBillingMode } from "./server-grants";
import "./self-service-nodes.css";

type Notify = (message: string, tone?: "success" | "error") => void;

export interface UserManagedGrant {
  id: number;
  server_id: number;
  server_name: string;
  state: string;
  enabled?: boolean;
  expires_at?: string | null;
  max_active_nodes?: number;
  active_node_count?: number;
  speed_limit_mbps?: number;
  connection_limit?: number;
  traffic_limit_bytes?: number;
  billed_bytes?: number;
  billing_mode?: ManagedBillingMode;
}

export interface UserManagedSelection {
  id: number;
  grant_id: number;
  offer_id: number;
  node_id: number;
  node_name: string;
  server_id: number;
  server_name: string;
  protocol: string;
  protocol_profile: string;
  desired_enabled: boolean;
  state: string;
  effective_speed_limit_mbps?: number;
  effective_connection_limit?: number;
  effective_billing_mode?: ManagedBillingMode;
  last_error?: string;
}

interface ManagedNodesPayload {
  grants?: unknown[];
  selected?: unknown[];
  items?: unknown[];
  catalog?: unknown[];
}

type RecordValue = Record<string, unknown>;

const stateMeta: Record<string, { label: string; tone: "good" | "warn" | "bad" | "neutral" | "info" }> = {
  active: { label: "已开通", tone: "good" },
  provisioning: { label: "等待开通", tone: "warn" },
  scheduled: { label: "待生效", tone: "info" },
  suspending: { label: "等待清理", tone: "warn" },
  suspended: { label: "已停用", tone: "neutral" },
  inactive: { label: "未启用", tone: "neutral" },
  expired: { label: "已到期", tone: "bad" },
  over_limit: { label: "额度用尽", tone: "bad" },
  error: { label: "同步失败", tone: "bad" },
};

function record(value: unknown): RecordValue {
  return value && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : {};
}

function number(value: unknown): number {
  const result = Number(value);
  return Number.isFinite(result) ? result : 0;
}

function string(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function optionalString(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function boolean(value: unknown, fallback = false): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function normalizeGrant(value: unknown): UserManagedGrant {
  const item = record(value);
  return {
    id: number(item.id),
    server_id: number(item.server_id),
    server_name: string(item.server_name),
    state: string(item.state || item.grant_state),
    enabled: boolean(item.enabled, true),
    expires_at: optionalString(item.expires_at),
    max_active_nodes: number(item.max_active_nodes),
    active_node_count: number(item.active_node_count),
    speed_limit_mbps: number(item.speed_limit_mbps),
    connection_limit: number(item.connection_limit),
    traffic_limit_bytes: number(item.traffic_limit_bytes),
    billed_bytes: number(item.billed_bytes || item.usage_bytes),
    billing_mode: (string(item.billing_mode) || "download") as ManagedBillingMode,
  };
}

function normalizeSelection(value: unknown, entry?: RecordValue): UserManagedSelection {
  const item = record(value);
  const offer = record(entry?.offer);
  const grant = record(entry?.grant);
  return {
    id: number(item.id),
    grant_id: number(item.grant_id || grant.id),
    offer_id: number(item.offer_id || offer.id),
    node_id: number(item.node_id || offer.node_id),
    node_name: string(item.node_name || entry?.node_name),
    server_id: number(item.server_id || offer.server_id || grant.server_id),
    server_name: string(item.server_name || entry?.server_name),
    protocol: string(item.protocol || entry?.protocol),
    protocol_profile: string(item.protocol_profile || entry?.protocol_profile),
    desired_enabled: boolean(item.desired_enabled, true),
    state: string(item.state || entry?.state || entry?.grant_status || "inactive"),
    effective_speed_limit_mbps: number(item.effective_speed_limit_mbps || grant.speed_limit_mbps),
    effective_connection_limit: number(item.effective_connection_limit || grant.connection_limit),
    effective_billing_mode: (string(item.effective_billing_mode || grant.billing_mode) || "download") as ManagedBillingMode,
    last_error: string(item.last_error || entry?.last_error),
  };
}

function messageOf(reason: unknown, fallback: string) {
  return reason instanceof Error && reason.message ? reason.message : fallback;
}

function policyText(speed = 0, connections = 0, billing: ManagedBillingMode = "download") {
  return `${speed ? `${speed} Mbps` : "不限速"} · ${connections ? `${connections} 并发` : "并发不限"} · ${billing === "both" ? "上下行计费" : "下行计费"}`;
}

export function SelfServiceNodes({ notify, onChanged }: {
  notify: Notify;
  onChanged?: () => void | Promise<void>;
}) {
  const [grants, setGrants] = useState<UserManagedGrant[]>([]);
  const [selected, setSelected] = useState<UserManagedSelection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [working, setWorking] = useState("");
  const [pendingRemove, setPendingRemove] = useState<UserManagedSelection | null>(null);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError("");
    try {
      const payload = await api.get<ManagedNodesPayload>("/api/user/managed-nodes");
      const rawCatalog = Array.isArray(payload.catalog) ? payload.catalog : [];
      setGrants((Array.isArray(payload.grants) ? payload.grants : []).map(normalizeGrant));
      const explicitSelected = Array.isArray(payload.selected) ? payload.selected : Array.isArray(payload.items) ? payload.items : [];
      const nestedSelected = rawCatalog
        .map((item) => ({ entry: record(item), selection: record(record(item).selection) }))
        .filter(({ selection }) => number(selection.id) > 0)
        .map(({ entry, selection }) => normalizeSelection(selection, entry));
      setSelected((explicitSelected.length ? explicitSelected.map((item) => normalizeSelection(item)) : nestedSelected).filter((item) => item.id > 0));
    } catch (reason) {
      setError(messageOf(reason, "自助节点加载失败"));
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const refreshAll = async () => {
    await load(true);
    await onChanged?.();
  };

  const retry = async (item: UserManagedSelection) => {
    setWorking(`selection-${item.id}`);
    try {
      await api.post(`/api/user/managed-nodes/${item.id}/retry`, {});
      notify(`${item.node_name} 已重新提交同步`);
      await refreshAll();
    } catch (reason) {
      notify(messageOf(reason, "节点重试失败"), "error");
    } finally {
      setWorking("");
    }
  };

  const remove = async () => {
    if (!pendingRemove) return;
    const item = pendingRemove;
    setWorking(`selection-${item.id}`);
    try {
      await api.delete(`/api/user/managed-nodes/${item.id}`);
      notify(`${item.node_name} 已停用`);
      setPendingRemove(null);
      await refreshAll();
    } catch (reason) {
      notify(messageOf(reason, "节点停用失败"), "error");
    } finally {
      setWorking("");
    }
  };

  const activeSelectionCount = selected.filter((item) => item.state === "active").length;

  if (error) return <ErrorState message={error} onRetry={() => void load()} />;
  if (loading) return <Surface className="ssn-loading"><Spinner label="正在加载自助节点" /></Surface>;

  return <section className="ssn-panel" aria-label="我的自助节点">
    <div className="ssn-heading"><div><strong>自助开通节点</strong><small>{activeSelectionCount} 个已开通</small></div><IconButton label="刷新自助节点" onClick={() => void load()}><RefreshCw size={17} /></IconButton></div>
    {!selected.length ? <Surface><EmptyState
      icon={<Unplug size={23} />}
      title="尚未开通自助节点"
      description={grants.length > 0 ? "已开通的自助节点会显示在这里。" : "当前账号没有自助节点授权。"}
    /></Surface> : <div className="ssn-selection-list">{selected.map((item) => <SelectionRow key={item.id} item={item} busy={working === `selection-${item.id}`} onRetry={() => void retry(item)} onRemove={() => setPendingRemove(item)} />)}</div>}
    {pendingRemove ? <ConfirmDialog title="停用自助节点" description={`停用 ${pendingRemove.node_name} 后，该节点会立即从订阅排除，远端凭据将在服务器在线后清理。`} confirmLabel="确认停用" working={working === `selection-${pendingRemove.id}`} onCancel={() => !working && setPendingRemove(null)} onConfirm={() => void remove()} /> : null}
  </section>;
}

function SelectionRow({ item, busy, onRetry, onRemove }: { item: UserManagedSelection; busy: boolean; onRetry: () => void; onRemove: () => void }) {
  const state = stateMeta[item.state] ?? { label: item.state || "未知", tone: "neutral" as const };
  const retryable = ["error", "provisioning", "suspending"].includes(item.state);
  return <Surface className="ssn-selection-row">
    <span className="ssn-node-cell"><Badge tone="info" className="nw-protocol-badge" title={item.protocol.toUpperCase() || "-"}>{protocolBadgeText(item.protocol)}</Badge><span><strong>{item.node_name}</strong><small>{item.server_name} · #{item.node_id}</small></span></span>
    <span className="ssn-effective-policy"><Gauge size={14} /><span><strong>{policyText(item.effective_speed_limit_mbps, item.effective_connection_limit, item.effective_billing_mode)}</strong>{item.last_error ? <small title={item.last_error}>{item.last_error}</small> : null}</span></span>
    <Badge tone={state.tone}>{state.label}</Badge>
    <span className="ssn-row-actions">{retryable ? <IconButton label={`重试 ${item.node_name}`} disabled={busy} onClick={onRetry}><RotateCw size={16} /></IconButton> : null}<IconButton label={`停用 ${item.node_name}`} disabled={busy || !item.desired_enabled} onClick={onRemove}><Trash2 size={16} /></IconButton></span>
  </Surface>;
}
