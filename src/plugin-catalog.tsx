import { useEffect, useState } from "react";
import { ArrowUpRight, Power, Puzzle, RefreshCw, SquareTerminal } from "lucide-react";
import { api } from "./api";
import { Badge, Button, Dialog, EmptyState, ErrorState, IconButton, PageHeader, Spinner } from "./ui";
import "./plugin-marketplace.css";

type OfficialPlugin = { id: string; name: string; description?: string; version: string; publisher: string; enabled: boolean; can_manage: boolean };

export function PluginsMarketplacePage({ notify, onOpenAgents }: {
  notify: (message: string, tone?: "success" | "error") => void;
  onOpenAgents: () => void;
}) {
  const [plugins, setPlugins] = useState<OfficialPlugin[] | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selectedID, setSelectedID] = useState("");
  const [confirmDisable, setConfirmDisable] = useState(false);
  const [saveError, setSaveError] = useState("");
  const selected = plugins?.find((plugin) => plugin.id === selectedID);

  useEffect(() => {
    const request = new AbortController();
    api.get<{ plugins: OfficialPlugin[] }>("/api/admin/plugins", { signal: request.signal }).then((result) => {
      if (!request.signal.aborted) setPlugins(result.plugins);
    }).catch(() => {
      if (!request.signal.aborted) setFailed(true);
    }).finally(() => {
      if (!request.signal.aborted) setLoading(false);
    });
    return () => request.abort();
  }, [revision]);

  function refresh() {
    setFailed(false);
    setLoading(true);
    setRevision((value) => value + 1);
  }

  async function changeWebSSH(enabled: boolean) {
    setSaving(true);
    setSaveError("");
    try {
      const saved = await api.put<{ enabled: boolean }>("/api/admin/plugins/webssh", { enabled });
      setPlugins((current) => current?.map((plugin) => plugin.id === "webssh" ? { ...plugin, enabled: saved.enabled } : plugin) ?? null);
      setConfirmDisable(false);
      notify(saved.enabled ? "WebSSH 已全局启用" : "WebSSH 已全局关闭");
    } catch {
      setSaveError(enabled ? "暂时无法启用 WebSSH，请重试。" : "暂时无法关闭 WebSSH，请重试。");
    } finally {
      setSaving(false);
    }
  }

  function closeDetails() {
    setSelectedID("");
    setConfirmDisable(false);
    setSaveError("");
  }

  return <div className="plugin-marketplace">
    <PageHeader
      title="插件市场"
      actions={<IconButton label="刷新插件状态" disabled={loading || saving} onClick={refresh}><RefreshCw size={18} /></IconButton>}
    />
    {failed ? <ErrorState message="暂时无法读取插件状态。" onRetry={refresh} /> : null}
    {loading && !plugins ? <div className="plugin-marketplace-loading"><Spinner label="正在读取插件状态" /></div> : null}
    {plugins?.length === 0 && !failed ? <EmptyState icon={<Puzzle size={22} />} title="暂无可用插件" /> : null}
    {plugins?.length ? <ul className="plugin-marketplace-grid" role="list" aria-label="官方插件">
      {plugins.map((plugin) => <li key={plugin.id}>
        <button type="button" className="plugin-marketplace-card" aria-label={plugin.name} aria-haspopup="dialog" onClick={() => setSelectedID(plugin.id)}>
          <span className="plugin-marketplace-icon" aria-hidden="true">
            {plugin.id === "webssh" ? <SquareTerminal size={24} /> : <Puzzle size={24} />}
          </span>
          <span className="plugin-marketplace-copy">
            <strong>{plugin.name}</strong>
            <span>{plugin.id === "webssh" ? "在网页中打开 Agent 终端。" : plugin.description}</span>
          </span>
        </button>
      </li>)}
    </ul> : null}
    {selected ? <Dialog
      key={confirmDisable ? "confirm" : selected.id}
      title={confirmDisable ? "全局关闭 WebSSH" : selected.name}
      description={confirmDisable ? "所有 Agent 的现有终端会话都会立即断开。" : undefined}
      headerIcon={selected.id === "webssh" ? <SquareTerminal size={20} /> : <Puzzle size={20} />}
      onClose={confirmDisable ? () => { setConfirmDisable(false); setSaveError(""); } : closeDetails}
      dismissible={!saving}
    >
      {!confirmDisable ? <div className="plugin-marketplace-details">
        <div className="plugin-marketplace-meta">
          <span>{selected.publisher} · v{selected.version}</span>
          <Badge tone={selected.enabled ? "good" : "neutral"}>{selected.enabled ? "全局已启用" : "全局已关闭"}</Badge>
        </div>
        {selected.id === "webssh" ? <p>仅创始管理员可使用。连接 Agent 终端时需要两步验证。</p> : selected.description ? <p>{selected.description}</p> : null}
      </div> : null}
      {saveError ? <ErrorState message={saveError} /> : null}
      {confirmDisable ? <div className="dialog-actions">
        <Button variant="secondary" disabled={saving} onClick={() => { setConfirmDisable(false); setSaveError(""); }}>取消</Button>
        <Button variant="danger" disabled={saving} onClick={() => void changeWebSSH(false)}>{saving ? "正在关闭…" : "确认关闭"}</Button>
      </div> : selected.id === "webssh" && selected.can_manage ? <div className="dialog-actions">
        <Button variant="secondary" disabled={loading || saving || failed} onClick={() => {
          if (selected.enabled) {
            setSaveError("");
            setConfirmDisable(true);
          } else {
            void changeWebSSH(true);
          }
        }}><Power size={16} />{selected.enabled ? "全局关闭" : "全局启用"}</Button>
        <Button disabled={saving} onClick={onOpenAgents}>前往服务管理<ArrowUpRight size={16} /></Button>
      </div> : null}
    </Dialog> : null}
  </div>;
}
