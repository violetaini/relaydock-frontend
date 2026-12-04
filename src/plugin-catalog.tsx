import { useEffect, useState } from "react";
import { ArrowUpRight, Download, Power, Puzzle, RefreshCw, SquareTerminal, Trash2 } from "lucide-react";
import { api } from "./api";
import { Badge, Button, EmptyState, ErrorState, IconButton, PageHeader, Spinner } from "./ui";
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

type PluginAction = "install" | "uninstall" | "enable" | "disable";

const actionMessages: Record<PluginAction, { pending: string; failure: string }> = {
  install: { pending: "正在安装…", failure: "安装失败，请刷新目录后重试。" },
  uninstall: { pending: "正在卸载…", failure: "暂时无法卸载插件，请重试。" },
  enable: { pending: "正在启用…", failure: "暂时无法启用 WebSSH，请重试。" },
  disable: { pending: "正在关闭…", failure: "暂时无法关闭 WebSSH，请重试。" },
};

export function PluginsMarketplacePage({ onOpenAgents }: { onOpenAgents: () => void }) {
  const [plugins, setPlugins] = useState<OfficialPlugin[] | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [catalogUnavailable, setCatalogUnavailable] = useState(false);
  const [pending, setPending] = useState<{ id: string; action: PluginAction } | null>(null);
  const [confirmUninstall, setConfirmUninstall] = useState("");
  const [saveError, setSaveError] = useState<{ id: string; message: string } | null>(null);
  const busy = loading || pending !== null;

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

  async function runAction(plugin: OfficialPlugin, action: PluginAction) {
    if (busy || failed || !plugin.can_manage) return;
    setPending({ id: plugin.id, action });
    setSaveError(null);
    const path = `/api/admin/plugins/${encodeURIComponent(plugin.id)}`;
    const messages = actionMessages[action];
    try {
      let updated: OfficialPlugin;
      if (action === "install") {
        updated = await api.post<OfficialPlugin>(`${path}/install`);
      } else if (action === "uninstall") {
        await api.delete<void>(`${path}/installation`);
        updated = { ...plugin, installed: false, enabled: false, can_install: false };
      } else {
        const saved = await api.put<{ enabled: boolean }>(path, { enabled: action === "enable" });
        updated = { ...plugin, enabled: saved.enabled };
      }
      setPlugins((current) => current?.map((entry) => entry.id === plugin.id ? updated : entry) ?? null);
      setConfirmUninstall("");
      if (action === "uninstall") refresh();
    } catch {
      setSaveError({ id: plugin.id, message: messages.failure });
    } finally {
      setPending(null);
    }
  }

  return <div className="plugin-marketplace">
    <PageHeader
      title="插件市场"
      actions={<IconButton label="刷新插件状态" disabled={busy} onClick={refresh}><RefreshCw size={18} /></IconButton>}
    />
    {failed ? <ErrorState message="暂时无法读取插件状态。" onRetry={refresh} /> : null}
    {catalogUnavailable && !failed ? <ErrorState message="暂时无法连接 GitHub 插件目录，仍可管理已安装的插件。" /> : null}
    {loading && !plugins ? <div className="plugin-marketplace-loading"><Spinner label="正在读取插件状态" /></div> : null}
    {plugins?.length === 0 && !failed && !catalogUnavailable ? <EmptyState icon={<Puzzle size={22} />} title="暂无可用插件" /> : null}
    {plugins?.length ? <ul className="plugin-marketplace-grid" role="list" aria-label="官方插件">
      {plugins.map((plugin) => {
        const action = pending?.id === plugin.id ? pending.action : undefined;
        const webssh = plugin.id === "webssh";
        const switchAction = plugin.enabled ? "disable" : "enable";
        return <li key={plugin.id}>
          <article className="plugin-marketplace-card" aria-labelledby={`market-plugin-${plugin.id}`}>
            <div className="plugin-marketplace-card-header">
              <span className="plugin-marketplace-icon" aria-hidden="true">
                {webssh ? <SquareTerminal size={22} /> : <Puzzle size={22} />}
              </span>
              <h2 id={`market-plugin-${plugin.id}`}>{plugin.name}</h2>
              {plugin.installed ? <Badge tone="good">已安装 v{plugin.version}</Badge> : null}
            </div>
            <p className="plugin-marketplace-description">{plugin.description}</p>
            {saveError?.id === plugin.id ? <p className="plugin-marketplace-error" role="alert">{saveError.message}</p> : null}
            <footer className="plugin-marketplace-card-footer">
              <span className="plugin-marketplace-meta">
                {plugin.publisher}{plugin.installed ? "" : ` · v${plugin.version}`}
                {plugin.installed && webssh ? <Badge tone={plugin.enabled ? "good" : "neutral"}>{plugin.enabled ? "全局已启用" : "全局已关闭"}</Badge> : null}
              </span>
              {plugin.can_manage ? <div className="plugin-marketplace-actions">
                {!plugin.installed ? <Button
                  disabled={busy || failed || !plugin.can_install}
                  title={!plugin.can_install && !catalogUnavailable && !loading ? "当前主控版本无法安装此版本的插件" : undefined}
                  onClick={() => void runAction(plugin, "install")}
                >
                  {action === "install" ? <Spinner size={14} label={actionMessages.install.pending} /> : <><Download size={14} />安装</>}
                </Button> : confirmUninstall === plugin.id ? <>
                  <span className="plugin-marketplace-confirmation" role="status">{webssh ? "卸载会断开现有终端。" : "确认卸载此插件？"}</span>
                  <Button variant="secondary" disabled={busy} onClick={() => setConfirmUninstall("")}>取消</Button>
                  <Button variant="danger" disabled={busy || failed} onClick={() => void runAction(plugin, "uninstall")}>
                    {action === "uninstall" ? actionMessages.uninstall.pending : "确认卸载"}
                  </Button>
                </> : <>
                  {webssh ? <>
                    <Button variant="secondary" disabled={busy || failed} onClick={() => void runAction(plugin, switchAction)}
                      title={plugin.enabled ? "全局关闭会断开现有终端" : undefined}
                    >
                      <Power size={14} />{action === switchAction ? actionMessages[switchAction].pending : plugin.enabled ? "全局关闭" : "全局启用"}
                    </Button>
                    <Button variant="secondary" disabled={pending !== null} aria-label="前往服务管理" title="前往服务管理" onClick={onOpenAgents}><ArrowUpRight size={15} /></Button>
                  </> : null}
                  <Button variant="danger" disabled={busy || failed} onClick={() => {
                    setSaveError(null);
                    setConfirmUninstall(plugin.id);
                  }}><Trash2 size={14} />卸载</Button>
                </>}
              </div> : null}
            </footer>
          </article>
        </li>;
      })}
    </ul> : null}
  </div>;
}
