import { useCallback, useEffect, useState } from "react";
import { ChevronRight, Link2, RefreshCw } from "lucide-react";
import { api } from "./api";
import type { SubscribeFile } from "./content-workbench";
import { SubscriptionDeliveryDialog, subscriptionDeliveryURL } from "./subscription-delivery";
import { Dialog, ErrorState, IconButton, Spinner, Surface } from "./ui";

type Delivery = { token: string; subscriptions: SubscribeFile[] };
export function UserSubscriptionDelivery({ username, name, onClose, onCopy }: {
  username: string; name: string; onClose: () => void; onCopy: () => void;
}) {
  const [data, setData] = useState<Delivery | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState<SubscribeFile | null>(null);
  useEffect(() => {
    const request = new AbortController();
    setData(null);
    setError("");
    void api.get<Delivery>(`/api/admin/users/${encodeURIComponent(username)}/subscription-delivery`, { skipCache: true, signal: request.signal })
      .then(value => { if (!request.signal.aborted) setData(value); })
      .catch(reason => { if (!request.signal.aborted) setError(reason instanceof Error ? reason.message : "订阅读取失败"); });
    return () => request.abort();
  }, [attempt, username]);
  if (data && selected) return <SubscriptionDeliveryDialog file={selected} description="链接使用所选用户的身份和授权。" onClose={() => setSelected(null)} onCopy={onCopy} link={client => {
    if (selected.type !== "package") return subscriptionDeliveryURL(selected, data.token, "", client);
    const url = new URL("/api/user/package-subscribe", location.origin);
    url.searchParams.set("token", data.token);
    if (client) url.searchParams.set("t", client);
    return url.toString();
  }}/>;
  return <Dialog title="用户订阅" description={name} onClose={onClose}>
    {error ? <ErrorState message={error} onRetry={() => setAttempt(value => value + 1)}/>
      : !data ? <Spinner label="正在读取订阅"/>
      : data.subscriptions.length ? <div className="um-delivery-list">{data.subscriptions.map(file =>
        <button key={file.id} type="button" onClick={() => setSelected(file)}>
          <Link2 size={17} aria-hidden="true"/><span>{file.name}</span><ChevronRight size={16} aria-hidden="true"/>
        </button>)}</div>
      : <p className="um-muted">该用户暂无可用订阅。</p>}
  </Dialog>;
}

type Operation = {
  id: number; username: string; action: string; actor: string; created_at: string;
  details?: { batch_id?: string; outcome?: string; resource_kind?: string };
};
const actionLabels: Record<string, string> = { enable: "启用账号", disable: "停用账号", renew: "续期", append: "追加授权", revoke: "撤销授权" };
const resultLabels: Record<string, string> = { completed: "已完成", pending: "待同步", failed: "失败" };
const kindLabels: Record<string, string> = { package: "套餐", server: "服务器", node: "节点", subscription: "订阅", forwarding: "转发" };
export function UserManagementOperations() {
  const [items, setItems] = useState<Operation[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await api.get<{ items: Operation[] }>("/api/admin/users/management/operations", { skipCache: true });
      setItems(result.items ?? []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "操作记录读取失败");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const groups = new Map<string, Operation[]>();
  for (const item of items) {
    const key = item.details?.batch_id ? `${item.actor}:${item.action}:${item.details.batch_id}` : String(item.id);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return <Surface className="um-operation-history">
    <div className="um-operation-heading"><div><h2>操作记录</h2><small>记录账号状态、续期和授权的提交结果</small></div>
      <IconButton label="刷新操作记录" disabled={loading} onClick={() => void load()}><RefreshCw size={17}/></IconButton>
    </div>
    {error ? <ErrorState message={error} onRetry={() => void load()}/> : loading ? <Spinner label="正在读取操作记录"/>
     : !groups.size ? <p className="um-muted">暂无操作记录。</p>
     : [...groups].map(([key, entries]) => {
      const [latest] = entries;
      const counts = Object.entries(resultLabels).flatMap(([state, label]) => {
        const count = entries.filter(item => item.details?.outcome === state).length;
        return count ? [`${count} 项${label}`] : [];
      });
      return <details key={key} className="um-operation-item">
        <summary><span><strong>{actionLabels[latest.action] || "用户管理操作"}</strong><small>{latest.actor} · {new Date(latest.created_at).toLocaleString("zh-CN")}</small></span>
          <span>{counts.join(" · ") || "查看结果"} <ChevronRight size={15} aria-hidden="true"/></span></summary>
        <ul>{entries.map(item => <li key={item.id}><span>{item.username}{item.details?.resource_kind && kindLabels[item.details.resource_kind] ? ` · ${kindLabels[item.details.resource_kind]}` : ""}</span>
          <span>{resultLabels[item.details?.outcome ?? ""] || "结果未确认"}</span></li>)}</ul>
      </details>;
     })}
  </Surface>;
}

