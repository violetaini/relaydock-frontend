import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Activity, ArrowUpRight, CheckCircle2, Download, Power, Puzzle, RefreshCw, SquareTerminal, TerminalSquare, Trash2 } from "lucide-react";
import { api } from "./api";
import { Badge, Button, EmptyState, ErrorState, IconButton, PageHeader, Spinner, Toggle } from "./ui";
import "./plugin-marketplace.css";

const MonitoringPanel = lazy(() => import("./monitoring-panel"));
const MonitoringDetailPage = lazy(() => import("./monitoring-panel").then((module) => ({ default: module.MonitoringDetailPage })));

type OfficialPlugin = {
  id: string;
  name: string;
  description: string;
  version: string;
  publisher: string;
  capability?: string;
  installed: boolean;
  enabled: boolean;
  public?: boolean;
  can_manage: boolean;
  can_install: boolean;
  latest_version?: string;
  update_available?: boolean;
};

type PluginAction = "install" | "upgrade" | "uninstall" | "enable" | "disable" | "publish" | "unpublish";

const actionMessages: Record<PluginAction, { pending: string; failure: string }> = {
  install: { pending: "正在安装…", failure: "安装失败，请刷新目录后重试。" },
  upgrade: { pending: "正在更新…", failure: "更新失败，请刷新目录后重试。" },
  uninstall: { pending: "正在卸载…", failure: "暂时无法卸载插件，请重试。" },
  enable: { pending: "正在启用…", failure: "暂时无法启用插件，请重试。" },
  disable: { pending: "正在关闭…", failure: "暂时无法关闭插件，请重试。" },
  publish: { pending: "正在公开…", failure: "暂时无法公开监控图表，请重试。" },
  unpublish: { pending: "正在隐藏…", failure: "暂时无法隐藏监控图表，请重试。" },
};

export function PluginsMarketplacePage({ onOpenAgents, monitoringNode = "" }: { onOpenAgents: () => void; monitoringNode?: string }) {
  const [plugins, setPlugins] = useState<OfficialPlugin[] | null>(null);
  const [autoUpdateEnabled, setAutoUpdateEnabled] = useState(true);
  const [autoUpdateSaving, setAutoUpdateSaving] = useState(false);
  const [autoUpdateError, setAutoUpdateError] = useState("");
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [catalogUnavailable, setCatalogUnavailable] = useState(false);
  const [pending, setPending] = useState<{ id: string; action: PluginAction } | null>(null);
  const [confirmUninstall, setConfirmUninstall] = useState("");
  const [saveError, setSaveError] = useState<{ id: string; message: string } | null>(null);
  const [showMonitoring, setShowMonitoring] = useState(false);
  const monitoringAnchor = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (showMonitoring) monitoringAnchor.current?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  }, [showMonitoring]);

  const busy = loading || pending !== null;
  const isDetail = /^[1-9][0-9]*$/.test(monitoringNode);

  useEffect(() => {
    if (isDetail) return;
    const request = new AbortController();
    const query = revision > 0 ? "?refresh=1" : "";
    api.get<{ plugins: OfficialPlugin[]; catalog_unavailable?: boolean; auto_update_enabled?: boolean }>(`/api/admin/plugins${query}`, { signal: request.signal }).then((result) => {
      if (!request.signal.aborted) {
        setPlugins(result.plugins);
        setCatalogUnavailable(result.catalog_unavailable === true);
        if (typeof result.auto_update_enabled === "boolean") {
          setAutoUpdateEnabled(result.auto_update_enabled);
        }
        setAutoUpdateError("");
      }
    }).catch(() => {
      if (!request.signal.aborted) setFailed(true);
    }).finally(() => {
      if (!request.signal.aborted) setLoading(false);
    });
    return () => request.abort();
  }, [revision, isDetail]);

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
      } else if (action === "upgrade") {
        updated = await api.post<OfficialPlugin>(`${path}/upgrade`);
      } else if (action === "uninstall") {
        await api.delete<void>(`${path}/installation`);
        updated = { ...plugin, installed: false, enabled: false, can_install: false };
      } else {
        const body = action === "publish" || action === "unpublish" ? { public: action === "publish" } : { enabled: action === "enable" };
        const saved = await api.put<{ enabled: boolean; public?: boolean }>(path, body);
        updated = { ...plugin, ...saved };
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

  const installedCount = plugins ? plugins.filter((item) => item.installed).length : 0;
  const enabledCount = plugins ? plugins.filter((item) => item.installed && item.enabled).length : 0;
  const canManagePlugins = Boolean(plugins?.some((item) => item.can_manage));

  async function toggleAutoUpdate(next: boolean) {
    if (busy || failed || autoUpdateSaving || !canManagePlugins) return;
    setAutoUpdateSaving(true);
    setAutoUpdateError("");
    try {
      const saved = await api.put<{ enabled?: boolean }>("/api/admin/plugins/auto-update", { enabled: next });
      setAutoUpdateEnabled(typeof saved?.enabled === "boolean" ? saved.enabled : next);
    } catch {
      setAutoUpdateError("暂时无法保存插件自动更新设置，请重试。");
    } finally {
      setAutoUpdateSaving(false);
    }
  }

  if (isDetail) {
    return <Suspense fallback={<Spinner label="正在载入节点监控" />}>
      <MonitoringDetailPage key={monitoringNode} nodeKey={monitoringNode} backHref="#/plugins" />
    </Suspense>;
  }

  return <div className="plugin-marketplace">
    <PageHeader
      eyebrow="Extensions"
      title="插件市场"
      description="安装并统一管理 RelayDock 官方扩展插件；已安装插件可直接从对应功能区快捷调用。"
      actions={<IconButton label="刷新插件状态" disabled={busy} onClick={refresh}><RefreshCw size={18} className={loading ? "plugin-marketplace-spin" : undefined} /></IconButton>}
    />
    {failed ? <ErrorState message="暂时无法读取插件状态。" onRetry={refresh} /> : null}
    {catalogUnavailable && !failed ? <ErrorState message="暂时无法连接 GitHub 插件目录，仍可管理已安装的插件。" /> : null}
    {loading && !plugins ? <div className="plugin-marketplace-loading"><Spinner label="正在读取插件状态" /></div> : null}
    {plugins?.length === 0 && !failed && !catalogUnavailable ? <EmptyState icon={<Puzzle size={22} />} title="暂无可用插件" /> : null}
    {plugins?.length ? <>
      <div className="plugin-marketplace-toolbar">
        <div className="plugin-marketplace-summary" aria-label="插件统计">
          <span><Puzzle size={15} aria-hidden="true" />共 {plugins.length} 个扩展</span>
          <span><CheckCircle2 size={15} aria-hidden="true" />已安装 {installedCount}</span>
          <span><Power size={15} aria-hidden="true" />运行中 {enabledCount}</span>
        </div>
        <div className="plugin-marketplace-autoupdate-pill" aria-label="插件自动更新策略">
          {canManagePlugins ? (
            <Toggle
              checked={autoUpdateEnabled}
              disabled={busy || failed || autoUpdateSaving}
              label="自动更新"
              onChange={(next) => void toggleAutoUpdate(next)}
            />
          ) : (
            <span className="plugin-marketplace-autoupdate-readonly">
              <span>自动更新</span>
              <Badge tone={autoUpdateEnabled ? "good" : "neutral"}>{autoUpdateEnabled ? "开" : "关"}</Badge>
            </span>
          )}
        </div>
      </div>
      {autoUpdateError ? <p className="plugin-marketplace-error" role="alert">{autoUpdateError}</p> : null}
      <ul className="plugin-marketplace-grid" role="list" aria-label="官方插件">
        {plugins.map((plugin) => {
          const action = pending?.id === plugin.id ? pending.action : undefined;
          const webssh = plugin.id === "webssh";
          const monitoring = plugin.id === "monitoring";
          const switchAction = plugin.enabled ? "disable" : "enable";
          const capabilityLabel = plugin.capability === "webssh.v1" || plugin.capability === "webssh.v2"
            ? `终端 · ${plugin.capability}`
            : plugin.capability;
          return <li key={plugin.id}>
            <article
              className={`plugin-marketplace-card${plugin.installed ? " is-installed" : ""}${plugin.installed && plugin.enabled ? " is-enabled" : ""}`}
              aria-labelledby={`market-plugin-${plugin.id}`}
            >
              <div className="plugin-marketplace-card-header">
                <span className={`plugin-marketplace-icon${plugin.installed && plugin.enabled ? " is-active" : ""}`} aria-hidden="true">
                  {webssh ? <SquareTerminal size={24} /> : monitoring ? <Activity size={24} /> : <Puzzle size={24} />}
                </span>
                <div className="plugin-marketplace-title-wrap">
                  <h2 id={`market-plugin-${plugin.id}`}>{plugin.name}</h2>
                  <div className="plugin-marketplace-submeta">
                    <span>{plugin.publisher}</span>
                    <span>v{plugin.version}</span>
                    {capabilityLabel ? <span className="plugin-marketplace-capability">{capabilityLabel}</span> : null}
                  </div>
                </div>
                <div className="plugin-marketplace-badges">
                  {plugin.installed ? (
                    (webssh || monitoring) ? <Badge tone={plugin.enabled ? "good" : "neutral"}>{plugin.enabled ? "全局已启用" : "全局已关闭"}</Badge> : <Badge tone="good">已安装 v{plugin.version}</Badge>
                  ) : <Badge tone="neutral">官方扩展</Badge>}
                </div>
              </div>
              <div className="plugin-marketplace-card-body">
                <p className="plugin-marketplace-description">{plugin.description}</p>
                {webssh ? <div className="plugin-marketplace-highlight">
                  <TerminalSquare size={15} aria-hidden="true" />
                  <span>{plugin.installed ? "已在「服务管理」各节点增加 SSH 快捷按钮，支持交互终端与文件管理。" : "支持独立按节点启停、交互终端与文件传输管理；安装后会在「服务管理」增加快捷 SSH 入口。"}</span>
                </div> : null}
                {monitoring && plugin.installed && plugin.enabled ? <div className="plugin-marketplace-highlight">
                  <Activity size={15} aria-hidden="true" />
                  <span>{plugin.public ? "已允许在公开探针首页显示图表" : "历史图表仅面板管理员可见"}</span>
                  {plugin.can_manage ? <Button variant="secondary" disabled={busy || failed}
                    onClick={() => void runAction(plugin, plugin.public ? "unpublish" : "publish")}>
                    {plugin.public ? "关闭公开展示" : "在探针首页展示"}
                  </Button> : null}
                </div> : null}
                {saveError?.id === plugin.id ? <p className="plugin-marketplace-error" role="alert">{saveError.message}</p> : null}
              </div>
              <footer className="plugin-marketplace-card-footer">
                {(!plugin.installed || !webssh || !plugin.can_manage) ? <span className="plugin-marketplace-meta">
                  {!plugin.installed ? <span className="plugin-marketplace-publisher-note">{plugin.publisher} · v{plugin.version}</span> : !webssh ? <span className="plugin-marketplace-publisher-note">{plugin.publisher} · 已就绪</span> : !plugin.can_manage ? <span className="plugin-marketplace-publisher-note">仅安装创建者可管理</span> : null}
                </span> : null}
                {monitoring && plugin.installed && plugin.enabled ? <Button variant="secondary" onClick={() => setShowMonitoring((value) => !value)}
                  aria-expanded={showMonitoring}><Activity size={15} />{showMonitoring ? "收起图表" : "查看图表"}</Button> : null}
                {plugin.can_manage ? <div className="plugin-marketplace-actions">
                  {!plugin.installed ? <Button
                    disabled={busy || failed || !plugin.can_install}
                    title={!plugin.can_install && !catalogUnavailable && !loading ? "当前主控版本无法安装此版本的插件" : undefined}
                    onClick={() => void runAction(plugin, "install")}
                  >
                    {action === "install" ? <Spinner size={14} label={actionMessages.install.pending} /> : <><Download size={15} /><span>安装</span></>}
                  </Button> : confirmUninstall === plugin.id ? <>
                    <span className="plugin-marketplace-confirmation" role="status">{webssh ? "卸载会断开现有终端。" : "确认卸载此插件？"}</span>
                    <Button variant="secondary" disabled={busy} onClick={() => setConfirmUninstall("")}>取消</Button>
                    <Button variant="danger" disabled={busy || failed} onClick={() => void runAction(plugin, "uninstall")}>
                      {action === "uninstall" ? actionMessages.uninstall.pending : "确认卸载"}
                    </Button>
                  </> : <>
                    {plugin.update_available && plugin.latest_version ? (
                      <Button disabled={busy || failed} onClick={() => void runAction(plugin, "upgrade")}>
                        {action === "upgrade" ? <Spinner size={14} label={actionMessages.upgrade.pending} /> : <><Download size={15} /><span>更新至 v{plugin.latest_version}</span></>}
                      </Button>
                    ) : null}
                    {webssh || monitoring ? <>
                      <Button variant="secondary" disabled={busy || failed} onClick={() => void runAction(plugin, switchAction)}
                        title={plugin.enabled && webssh ? "全局关闭会断开现有终端" : undefined}
                      >
                        <Power size={15} /><span>{action === switchAction ? actionMessages[switchAction].pending : plugin.enabled ? "全局关闭" : "全局启用"}</span>
                      </Button>
                      {webssh ? <Button variant="secondary" disabled={pending !== null} aria-label="前往服务管理" title="前往服务管理" onClick={onOpenAgents}><ArrowUpRight size={15} /><span>服务管理</span></Button> : null}
                    </> : null}
                    <Button variant="danger" disabled={busy || failed} onClick={() => {
                      setSaveError(null);
                      setConfirmUninstall(plugin.id);
                    }}><Trash2 size={15} /><span>卸载</span></Button>
                  </>}
                </div> : null}
              </footer>
            </article>
          </li>;
        })}
      </ul>
      {showMonitoring && plugins?.some((plugin) => plugin.id === "monitoring" && plugin.installed && plugin.enabled)
        ? <div ref={monitoringAnchor}><Suspense fallback={<Spinner label="正在载入监控图表" />}><MonitoringPanel /></Suspense></div>
        : null}
    </> : null}
  </div>;
}
