import { useEffect, useState } from "react";
import { ArrowUpRight, Download, Power, Puzzle, RefreshCw, SquareTerminal, Trash2 } from "lucide-react";
import { api } from "./api";
import { Badge, Button, Dialog, EmptyState, ErrorState, IconButton, PageHeader, Spinner } from "./ui";
import "./plugin-marketplace.css";

type OfficialPlugin = {
  id: string;
  name: string;
  description: string;
  version: string;
  publisher: string;
  installed: boolean;
  enabled: boolean;
  can_manage: boolean;
  can_install: boolean;
};

export function PluginsMarketplacePage({ notify, onOpenAgents }: {
  notify: (message: string, tone?: "success" | "error") => void;
  onOpenAgents: () => void;
}) {
  const [plugins, setPlugins] = useState<OfficialPlugin[] | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [catalogUnavailable, setCatalogUnavailable] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selectedID, setSelectedID] = useState("");
  const [confirmation, setConfirmation] = useState<"disable" | "uninstall" | null>(null);
  const [saveError, setSaveError] = useState("");
  const selected = plugins?.find((plugin) => plugin.id === selectedID);

  useEffect(() => {
    const request = new AbortController();
    api.get<{ plugins: OfficialPlugin[]; catalog_unavailable?: boolean }>("/api/admin/plugins", { signal: request.signal }).then((result) => {
      if (!request.signal.aborted) {
        setPlugins(result.plugins);
        setCatalogUnavailable(result.catalog_unavailable === true);
      }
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
      setConfirmation(null);
      notify(saved.enabled ? "WebSSH 已全局启用" : "WebSSH 已全局关闭");
    } catch {
      setSaveError(enabled ? "暂时无法启用 WebSSH，请重试。" : "暂时无法关闭 WebSSH，请重试。");
    } finally {
      setSaving(false);
    }
  }

  async function changeInstallation(plugin: OfficialPlugin, install: boolean) {
    setSaving(true);
    setSaveError("");
    const path = `/api/admin/plugins/${encodeURIComponent(plugin.id)}`;
    try {
      if (install) {
        const installed = await api.post<OfficialPlugin>(`${path}/install`);
        setPlugins((current) => current?.map((entry) => entry.id === plugin.id ? installed : entry) ?? null);
      } else {
        await api.delete<void>(`${path}/installation`);
        setPlugins((current) => current?.map((entry) => entry.id === plugin.id ? {
          ...entry, installed: false, enabled: false, can_install: false,
        } : entry) ?? null);
        refresh();
      }
      setConfirmation(null);
      notify(install ? "插件已安装" : "插件已卸载");
    } catch {
      setSaveError(install ? "安装失败，请刷新目录后重试。" : "暂时无法卸载插件，请重试。");
    } finally {
      setSaving(false);
    }
  }

  function dismissConfirmation() {
    setConfirmation(null);
    setSaveError("");
  }

  function closeDetails() {
    setSelectedID("");
    dismissConfirmation();
  }

  return <div className="plugin-marketplace">
    <PageHeader
      title="插件市场"
      actions={<IconButton label="刷新插件状态" disabled={loading || saving} onClick={refresh}><RefreshCw size={18} /></IconButton>}
    />
    {failed ? <ErrorState message="暂时无法读取插件状态。" onRetry={refresh} /> : null}
    {catalogUnavailable && !failed ? <ErrorState message="暂时无法连接 GitHub 插件目录，仍可管理已安装的插件。" /> : null}
    {loading && !plugins ? <div className="plugin-marketplace-loading"><Spinner label="正在读取插件状态" /></div> : null}
    {plugins?.length === 0 && !failed && !catalogUnavailable ? <EmptyState icon={<Puzzle size={22} />} title="暂无可用插件" /> : null}
    {plugins?.length ? <ul className="plugin-marketplace-grid" role="list" aria-label="官方插件">
      {plugins.map((plugin) => <li key={plugin.id}>
        <button type="button" className="plugin-marketplace-card" aria-label={plugin.name} aria-haspopup="dialog" onClick={() => setSelectedID(plugin.id)}>
          <span className="plugin-marketplace-icon" aria-hidden="true">
            {plugin.id === "webssh" ? <SquareTerminal size={24} /> : <Puzzle size={24} />}
          </span>
          <span className="plugin-marketplace-copy">
            <strong>{plugin.name}</strong>
            <span>{plugin.description}</span>
          </span>
        </button>
      </li>)}
    </ul> : null}
    {selected ? <Dialog
      key={confirmation ?? selected.id}
      title={confirmation === "uninstall" ? `卸载 ${selected.name}` : confirmation === "disable" ? "全局关闭 WebSSH" : selected.name}
      description={confirmation === "uninstall" ? "卸载会移除插件包、关闭终端入口并结束现有会话。" : confirmation === "disable" ? "所有 Agent 的现有终端会话都会立即断开。" : undefined}
      headerIcon={selected.id === "webssh" ? <SquareTerminal size={20} /> : <Puzzle size={20} />}
      onClose={confirmation ? dismissConfirmation : closeDetails}
      dismissible={!saving}
    >
      {!confirmation ? <div className="plugin-marketplace-details">
        <div className="plugin-marketplace-meta">
          <span>{selected.publisher} · v{selected.version}</span>
          <Badge tone={selected.installed ? "good" : "neutral"}>{selected.installed ? "已安装" : "未安装"}</Badge>
          {selected.installed ? <Badge tone={selected.enabled ? "good" : "neutral"}>{selected.enabled ? "全局已启用" : "全局已关闭"}</Badge> : null}
        </div>
        {selected.id === "webssh" ? <p>仅创始管理员可使用。连接 Agent 终端时需要两步验证。</p> : selected.description ? <p>{selected.description}</p> : null}
        {selected.can_manage && !selected.installed && !selected.can_install && !catalogUnavailable && !loading && !failed ? <p>当前主控版本无法安装此版本的插件。</p> : null}
      </div> : null}
      {saveError ? <ErrorState message={saveError} /> : null}
      {confirmation ? <div className="dialog-actions">
        <Button variant="secondary" disabled={saving} onClick={dismissConfirmation}>取消</Button>
        <Button variant="danger" disabled={saving} onClick={() => {
          if (confirmation === "uninstall") void changeInstallation(selected, false);
          else void changeWebSSH(false);
        }}>{saving ? "正在处理…" : confirmation === "uninstall" ? "确认卸载" : "确认关闭"}</Button>
      </div> : selected.installed && selected.can_manage && selected.id === "webssh" ? <div className="dialog-actions">
        <Button variant="ghost" disabled={saving || failed} onClick={() => {
          setSaveError("");
          setConfirmation("uninstall");
        }}><Trash2 size={16} />卸载</Button>
        <Button variant="secondary" disabled={loading || saving || failed} onClick={() => {
          if (selected.enabled) {
            setSaveError("");
            setConfirmation("disable");
          } else {
            void changeWebSSH(true);
          }
        }}><Power size={16} />{selected.enabled ? "全局关闭" : "全局启用"}</Button>
        <Button disabled={saving} onClick={onOpenAgents}>前往服务管理<ArrowUpRight size={16} /></Button>
      </div> : !selected.installed && selected.can_manage ? <div className="dialog-actions">
        <Button disabled={loading || saving || failed || !selected.can_install} onClick={() => void changeInstallation(selected, true)}>
          <Download size={16} />{saving ? "正在安装…" : "安装"}
        </Button>
      </div> : null}
    </Dialog> : null}
  </div>;
}
