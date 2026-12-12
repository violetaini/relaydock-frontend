import { useCallback, useEffect, useState } from "react";
import { RefreshCw, RotateCcw, Server, Trash2, TriangleAlert } from "lucide-react";
import { api } from "./api";
import type { RecycledRemoteServer, RecycledServersResponse, RemoteServer } from "./types";
import { CountryFlag } from "./country-flag";
import { Badge, Button, Dialog, EmptyState, ErrorState, Spinner, formatBytes, relativeTime } from "./ui";

type Notify = (message: string, tone?: "success" | "error") => void;

type ServerWithOptionalFields = RemoteServer & {
  token?: string;
  pull_token?: string;
  agent_token?: string;
  pull_address?: string;
};

type RecycledServerWithOptionalFields = RecycledRemoteServer & {
  pull_address?: string;
};

interface RecycleActionResponse {
  success?: boolean;
  message?: string;
  error?: string;
  server?: ServerWithOptionalFields;
  install_command?: string;
  install_commands?: Record<string, string>;
}

interface RestoredCredentialsPayload {
  server: RemoteServer;
  token: string;
  pullToken: string;
  agentToken: string;
  command: string;
  portableCommands?: Record<string, string>;
}

export function ServerRecycleBinDialog({
  activeServers,
  notify,
  onClose,
  onChanged,
  onOpenCredentials,
}: {
  activeServers: RemoteServer[];
  notify: Notify;
  onClose: () => void;
  onChanged: () => void;
  onOpenCredentials: (credentials: RestoredCredentialsPayload) => void;
}) {
  const [items, setItems] = useState<RecycledRemoteServer[]>([]);
  const [retentionDays, setRetentionDays] = useState<number>(7);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [workingID, setWorkingID] = useState<number | null>(null);
  const [confirmPurgeID, setConfirmPurgeID] = useState<number | null>(null);
  const [adoptTargets, setAdoptTargets] = useState<Record<number, number>>({});

  const replacementCandidates = activeServers.filter(
    (server): server is ServerWithOptionalFields => !server.is_federated && server.xray_mode !== "probe",
  );
  const defaultTargetID = replacementCandidates[0]?.id ?? 0;

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await api.get<RecycledServersResponse>("/api/admin/remote-servers/recycle-bin");
      if (!response?.success) {
        throw new Error(response?.message || "读取回收站失败");
      }
      const next = (response.servers ?? []) as RecycledServerWithOptionalFields[];
      setItems(next);
      if (typeof response.retention_days === "number") {
        setRetentionDays(response.retention_days);
      }
      setAdoptTargets((prev) => {
        const updated = { ...prev };
        for (const item of next) {
          if (!updated[item.id]) {
            updated[item.id] = defaultTargetID;
          }
        }
        return updated;
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "读取回收站失败");
    } finally {
      setLoading(false);
    }
  }, [defaultTargetID]);

  useEffect(() => {
    void load();
  }, [load]);

  const restoreServer = async (item: RecycledRemoteServer) => {
    setWorkingID(item.id);
    try {
      const res = await api.post<RecycleActionResponse>("/api/admin/remote-servers/recycle-bin/restore", { id: item.id });
      if (!res?.success || !res.server) {
        throw new Error(res?.message || "恢复服务器失败");
      }
      notify(res.message || `已恢复服务器 ${item.name}`);
      onChanged();
      if (res.install_command) {
        onOpenCredentials({
          server: res.server,
          token: res.server.token ?? "",
          pullToken: res.server.pull_token ?? "",
          agentToken: res.server.agent_token ?? "",
          command: res.install_command,
          portableCommands: res.install_commands,
        });
        return;
      }
      await load();
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "恢复服务器失败", "error");
    } finally {
      setWorkingID(null);
    }
  };

  const adoptReplacement = async (item: RecycledRemoteServer) => {
    const targetID = adoptTargets[item.id] || replacementCandidates[0]?.id || 0;
    if (!targetID) {
      notify("请先在服务管理中添加并安装一台新服务器后再绑定迁移", "error");
      return;
    }
    setWorkingID(item.id);
    try {
      const res = await api.post<RecycleActionResponse>("/api/admin/remote-servers/recycle-bin/adopt", {
        archived_id: item.id,
        target_server_id: targetID,
      });
      if (!res?.success) {
        throw new Error(res?.message || "关联新服务器失败");
      }
      notify(res.message || `已将 ${item.name} 的节点与配置迁移至新服务器`);
      onChanged();
      await load();
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "关联新服务器失败", "error");
    } finally {
      setWorkingID(null);
    }
  };

  const purgeServer = async (item: RecycledRemoteServer) => {
    setWorkingID(item.id);
    try {
      const res = await api.post<RecycleActionResponse>("/api/admin/remote-servers/recycle-bin/purge", { id: item.id });
      if (!res?.success) {
        throw new Error(res?.message || "彻底删除失败");
      }
      notify(res.message || `已彻底清除 ${item.name}`);
      setConfirmPurgeID(null);
      onChanged();
      await load();
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "彻底删除失败", "error");
    } finally {
      setWorkingID(null);
    }
  };

  return (
    <Dialog
      title="服务器回收站"
      description={
        retentionDays > 0
          ? `已保留 ${retentionDays} 天（可在系统设置调整）；恢复或绑定新服务器后将自动还原原节点与 Xray 配置`
          : "回收站已关闭（保留天数为 0），仅可管理此前保留的记录"
      }
      onClose={onClose}
      dismissible={workingID === null}
      wide
    >
      <div className="recycle-bin-toolbar">
        <span className="recycle-bin-count">共 {items.length} 台待恢复服务器</span>
        <Button type="button" variant="ghost" onClick={() => void load()} disabled={loading || workingID !== null}>
          <RefreshCw size={15} />刷新
        </Button>
      </div>

      {loading ? (
        <div className="center-state"><Spinner label="正在加载回收站" /></div>
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Server size={24} />}
          title="回收站为空"
          description="误删或已卸载的自有服务器会暂存在这里，支持原位恢复或关联新机接管。"
        />
      ) : (
        <div className="recycle-bin-list">
          {(items as RecycledServerWithOptionalFields[]).map((item) => {
            const busy = workingID === item.id;
            const selectedTarget = (adoptTargets[item.id] && replacementCandidates.some((s) => s.id === adoptTargets[item.id]))
              ? adoptTargets[item.id]
              : (replacementCandidates[0]?.id ?? 0);
            return (
              <section key={item.id} className="recycle-bin-card" aria-label={`回收站服务器 ${item.name}`}>
                <div className="recycle-bin-card-head">
                  <div className="recycle-bin-identity">
                    <CountryFlag countryCode={item.country_code} />
                    <div>
                      <strong>{item.name}</strong>
                      <small>{item.ip_address || item.pull_address || item.domain || `#${item.id}`}</small>
                    </div>
                  </div>
                  <div className="recycle-bin-badges">
                    <Badge tone="neutral">{item.nodes_count} 节点</Badge>
                    <Badge tone="neutral">{item.inbounds_count} 凭据</Badge>
                    <Badge tone="neutral">{formatBytes(item.traffic_used)}</Badge>
                    {item.has_xray_snapshot ? <Badge tone="good">含 Xray 快照</Badge> : null}
                  </div>
                </div>

                <div className="recycle-bin-meta">
                  <span>删除：{item.deleted_at ? relativeTime(item.deleted_at) : "—"}</span>
                  {item.purge_after ? <span>到期清除：{new Date(item.purge_after).toLocaleString("zh-CN")}</span> : null}
                  {item.delete_reason ? <span>方式：{item.delete_reason}</span> : null}
                </div>

                {replacementCandidates.length > 0 ? (
                  <div className="recycle-bin-adopt-row">
                    <label>
                      <span>关联已有新服务器接管</span>
                      <select
                        value={selectedTarget}
                        disabled={workingID !== null}
                        onChange={(e) => setAdoptTargets((prev) => ({ ...prev, [item.id]: Number(e.target.value) }))}
                      >
                        {replacementCandidates.map((target) => (
                          <option key={target.id} value={target.id}>
                            {target.name} ({target.ip_address || target.pull_address || `#${target.id}`})
                          </option>
                        ))}
                      </select>
                    </label>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={workingID !== null || !selectedTarget}
                      onClick={() => void adoptReplacement(item)}
                    >
                      {busy ? <Spinner label="迁移中" /> : "绑定迁移到此服务器"}
                    </Button>
                  </div>
                ) : null}

                <div className="recycle-bin-actions">
                  {confirmPurgeID === item.id ? (
                    <div className="recycle-bin-confirm-purge" role="alert">
                      <TriangleAlert size={15} />
                      <span>确认彻底清理该服务器及全部节点、流量与快照？</span>
                      <Button type="button" variant="danger" disabled={workingID !== null} onClick={() => void purgeServer(item)}>
                        {busy ? <Spinner label="清理中" /> : "确认彻底清除"}
                      </Button>
                      <Button type="button" variant="ghost" disabled={workingID !== null} onClick={() => setConfirmPurgeID(null)}>
                        取消
                      </Button>
                    </div>
                  ) : (
                    <>
                      <Button type="button" variant="ghost" disabled={workingID !== null} onClick={() => setConfirmPurgeID(item.id)}>
                        <Trash2 size={15} />彻底删除
                      </Button>
                      <Button type="button" disabled={workingID !== null} onClick={() => void restoreServer(item)}>
                        <RotateCcw size={15} />{busy ? "恢复中..." : "原位恢复"}
                      </Button>
                    </>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </Dialog>
  );
}
