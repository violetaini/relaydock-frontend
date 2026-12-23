import { Suspense, useEffect, useState } from "react";
import { Activity, AlertTriangle, ArrowUpRight, CheckCircle2, Clapperboard, Download, Power, Puzzle, RefreshCw, SquareTerminal, TerminalSquare, Trash2 } from "lucide-react";
import { api } from "./api";
import { MonitoringChartLoading, MonitoringDetailPage } from "./monitoring-detail-entry";
import { Badge, Button, EmptyState, ErrorState, IconButton, PageHeader, Spinner, Toggle } from "./ui";
import "./plugin-marketplace.css";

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
  compatible?: boolean;
  min_panel_version?: string;
  incompatible_reason?: string;
  latest_version?: string;
  latest_min_panel_version?: string;
  update_available?: boolean;
  update_blocked_reason?: string;
};

type PluginAction = "install" | "upgrade" | "uninstall" | "enable" | "disable";

const actionMessages: Record<PluginAction, { pending: string; failure: string }> = {
  install: { pending: "正在安装…", failure: "安装失败，请刷新目录后重试。" },
  upgrade: { pending: "正在更新…", failure: "更新失败，请刷新目录后重试。" },
  uninstall: { pending: "正在卸载…", failure: "暂时无法卸载插件，请重试。" },
  enable: { pending: "正在启用…", failure: "暂时无法启用插件，请重试。" },
  disable: { pending: "正在关闭…", failure: "暂时无法关闭插件，请重试。" },
};

export function PluginsMarketplacePage({ onOpenAgents, onOpenProbeManagement, onOpenStreamingManagement, monitoringNode = "" }: { onOpenAgents: () => void; onOpenProbeManagement?: () => void; onOpenStreamingManagement?: () => void; monitoringNode?: string }) {
  const [plugins, setPlugins] = useState<OfficialPlugin[] | null>(null);
  const [panelVersion, setPanelVersion] = useState("");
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

  const busy = loading || pending !== null;
  const isDetail = /^[1-9][0-9]*$/.test(monitoringNode);

  useEffect(() => {
    if (isDetail) return;
    const request = new AbortController();
    const query = revision > 0 ? "?refresh=1" : "";
    api.get<{ plugins: OfficialPlugin[]; catalog_unavailable?: boolean; auto_update_enabled?: boolean; panel_version?: string }>(`/api/admin/plugins${query}`, { signal: request.signal }).then((result) => {
      if (!request.signal.aborted) {
        setPlugins(result.plugins);
        setCatalogUnavailable(result.catalog_unavailable === true);
        if (typeof result.panel_version === "string") {
          setPanelVersion(result.panel_version);
        }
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
        const saved = await api.put<{ enabled: boolean }>(path, { enabled: action === "enable" });
        updated = { ...plugin, ...saved };
      }
      setPlugins((current) => current?.map((entry) => entry.id === plugin.id ? updated : entry) ?? null);
      setConfirmUninstall("");
      window.dispatchEvent(new CustomEvent("relaydock:plugins-changed", { detail: { id: plugin.id, action } }));
      if (action === "uninstall") refresh();
    } catch (err) {
      const serverMsg = err instanceof Error ? err.message.trim() : "";
      setSaveError({ id: plugin.id, message: serverMsg.includes("需要主控") ? serverMsg : messages.failure });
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
    return <Suspense fallback={<MonitoringChartLoading />}>
      <MonitoringDetailPage key={monitoringNode} nodeKey={monitoringNode} backHref="#/plugins" />
    </Suspense>;
  }

  return <div className="plugin-marketplace">
    <PageHeader
      eyebrow="Extensions"
      title="插件市场"
      description="安装并统一管理 RelayDock 官方扩展插件；已安装插件可直接从对应功能区快捷调用。"
      actions={<Button type="button" variant="secondary" aria-label="刷新插件状态" title="刷新插件状态" disabled={busy} onClick={refresh}><RefreshCw size={16} className={loading ? "plugin-marketplace-spin" : undefined} />刷新</Button>}
    />
    {failed ? <ErrorState message="暂时无法读取插件状态。" onRetry={refresh} /> : null}
    {catalogUnavailable && !failed ? <ErrorState message="暂时无法连接 GitHub 插件目录，仍可管理已安装的插件。" /> : null}
    {loading && !plugins ? <div className="plugin-marketplace-loading"><Spinner label="正在读取插件状态" /></div> : null}
    {plugins?.length === 0 && !failed && !catalogUnavailable ? <EmptyState icon={<Puzzle size={22} />} title="暂无可用插件" /> : null}
    {plugins?.length ? <>
      <div className="plugin-marketplace-toolbar">
        <div className="plugin-marketplace-summary" aria-label="插件统计">
          <span><strong>{plugins.length}</strong><small>扩展总数</small></span>
          <span><strong>{installedCount}</strong><small>已安装</small></span>
          <span><strong>{enabledCount}</strong><small>运行中</small></span>
          {panelVersion ? <span><strong>v{panelVersion}</strong><small>主控版本</small></span> : null}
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
          const streaming = plugin.id === "streaming";
          const managedToggle = webssh || monitoring || streaming;
          const switchAction = plugin.enabled ? "disable" : "enable";
          const incompatible = !plugin.installed && plugin.compatible === false;
          const updateBlocked = Boolean(plugin.installed && plugin.update_blocked_reason);
          const versionReq = !plugin.installed
            ? plugin.min_panel_version
            : (updateBlocked ? plugin.latest_min_panel_version : plugin.min_panel_version);
          const capabilityLabel = plugin.capability === "webssh.v1" || plugin.capability === "webssh.v2"
            ? `终端 · ${plugin.capability}`
            : plugin.capability;
          return <li key={plugin.id}>
            <article
              className={`plugin-marketplace-card${plugin.installed ? " is-installed" : ""}${plugin.installed && plugin.enabled ? " is-enabled" : ""}${incompatible ? " is-incompatible" : ""}`}
              aria-labelledby={`market-plugin-${plugin.id}`}
            >
              <div className="plugin-marketplace-card-header">
                <span className={`plugin-marketplace-icon${plugin.installed && plugin.enabled ? " is-active" : ""}`} aria-hidden="true">
                  {webssh ? <SquareTerminal size={24} /> : monitoring ? <Activity size={24} /> : streaming ? <Clapperboard size={24} /> : <Puzzle size={24} />}
                </span>
                <div className="plugin-marketplace-title-wrap">
                  <h2 id={`market-plugin-${plugin.id}`}>{plugin.name}</h2>
                  <div className="plugin-marketplace-submeta">
                    <span>{plugin.publisher}</span>
                    <span>v{plugin.version}</span>
                    {capabilityLabel ? <span className="plugin-marketplace-capability">{capabilityLabel}</span> : null}
                    {versionReq ? (
                      <span className={`plugin-marketplace-min-ver${incompatible || updateBlocked ? " is-blocked" : ""}`}>
                        需主控 ≥ v{versionReq}
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="plugin-marketplace-badges">
                  {plugin.installed ? (
                    managedToggle ? <Badge tone={plugin.enabled ? "good" : "neutral"}>{plugin.enabled ? "全局已启用" : "全局已关闭"}</Badge> : <Badge tone="good">已安装 v{plugin.version}</Badge>
                  ) : incompatible ? (
                    <Badge tone="warn">主控版本过低</Badge>
                  ) : <Badge tone="neutral">官方扩展</Badge>}
                </div>
              </div>
              <div className="plugin-marketplace-card-body">
                <p className="plugin-marketplace-description">{plugin.description}</p>
                {incompatible ? <div className="plugin-marketplace-version-warn" role="note">
                  <AlertTriangle size={15} aria-hidden="true" />
                  <span>{plugin.incompatible_reason || (plugin.min_panel_version ? `需要主控 v${plugin.min_panel_version} 或更高版本` : "当前主控版本不满足此插件最低要求")}，请先升级主控面板后再安装。</span>
                </div> : null}
                {updateBlocked ? <div className="plugin-marketplace-version-warn" role="note">
                  <AlertTriangle size={15} aria-hidden="true" />
                  <span>发现新版本 v{plugin.latest_version}：{plugin.update_blocked_reason}，请先升级主控后再更新插件。</span>
                </div> : null}
                {webssh ? <div className="plugin-marketplace-highlight">
                  <TerminalSquare size={15} aria-hidden="true" />
                  <span>{plugin.installed ? "已在「服务管理」各节点增加 SSH 快捷按钮，支持交互终端与文件管理。" : "支持独立按节点启停、交互终端与文件传输管理；安装后会在「服务管理」增加快捷 SSH 入口。"}</span>
                </div> : null}
                {monitoring ? <div className="plugin-marketplace-highlight">
                  <Activity size={15} aria-hidden="true" />
                  <span>{plugin.installed && plugin.enabled
                    ? "已接入「探针首页」，点击任意服务器卡片即可查看性能与延迟图表。"
                    : "启用后直接接入「探针首页」，点击服务器卡片即可查看性能、网速与延迟图表。"}</span>
                </div> : null}
                {streaming ? <div className="plugin-marketplace-highlight">
                  <Clapperboard size={15} aria-hidden="true" />
                  <span>{plugin.installed && plugin.enabled
                    ? "已启用流媒体与 AI 解锁检测，可在「探针管理 → 流媒体」配置检测间隔、协议栈与公开展示。"
                    : "独立插件：启用后下发检测任务至 Agent，并在「探针首页」展示解锁矩阵与节点详情。"}</span>
                </div> : null}
                {saveError?.id === plugin.id ? <p className="plugin-marketplace-error" role="alert">{saveError.message}</p> : null}
              </div>
              <footer className="plugin-marketplace-card-footer">
                {(!plugin.installed || !managedToggle || !plugin.can_manage) ? <span className="plugin-marketplace-meta">
                  {!plugin.installed ? <span className="plugin-marketplace-publisher-note">{plugin.publisher} · v{plugin.version}</span> : !managedToggle ? <span className="plugin-marketplace-publisher-note">{plugin.publisher} · 已就绪</span> : !plugin.can_manage ? <span className="plugin-marketplace-publisher-note">仅安装创建者可管理</span> : null}
                </span> : null}
                {plugin.can_manage ? <div className="plugin-marketplace-actions">
                  {!plugin.installed ? <Button
                    disabled={busy || failed || !plugin.can_install}
                    title={incompatible ? (plugin.incompatible_reason || "当前主控版本过低，无法安装") : (!plugin.can_install && !catalogUnavailable && !loading ? "当前主控版本无法安装此版本的插件" : undefined)}
                    onClick={() => void runAction(plugin, "install")}
                  >
                    {action === "install" ? <Spinner size={14} label={actionMessages.install.pending} /> : <><Download size={15} /><span>{incompatible ? "需升级主控" : "安装"}</span></>}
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
                    {managedToggle ? <>
                      <Button variant="secondary" disabled={busy || failed} onClick={() => void runAction(plugin, switchAction)}
                        title={plugin.enabled && webssh ? "全局关闭会断开现有终端" : undefined}
                      >
                        <Power size={15} /><span>{action === switchAction ? actionMessages[switchAction].pending : plugin.enabled ? "全局关闭" : "全局启用"}</span>
                      </Button>
                      {webssh ? <Button variant="secondary" disabled={pending !== null} aria-label="前往服务管理" title="前往服务管理" onClick={onOpenAgents}><ArrowUpRight size={15} /><span>服务管理</span></Button> : null}
                      {monitoring && plugin.enabled && onOpenProbeManagement ? <Button variant="secondary" disabled={pending !== null} aria-label="前往探针管理" title="前往探针管理" onClick={onOpenProbeManagement}><ArrowUpRight size={15} /><span>探针管理</span></Button> : null}
                      {monitoring && plugin.enabled ? <Button variant="secondary" disabled={pending !== null} aria-label="前往探针首页" title="前往探针首页" onClick={() => { location.assign("/?probe=1"); }}><ArrowUpRight size={15} /><span>探针首页</span></Button> : null}
                      {streaming && plugin.enabled && onOpenStreamingManagement ? <Button variant="secondary" disabled={pending !== null} aria-label="前往流媒体管理" title="前往流媒体管理" onClick={onOpenStreamingManagement}><ArrowUpRight size={15} /><span>流媒体管理</span></Button> : null}
                      {streaming && plugin.enabled ? <Button variant="secondary" disabled={pending !== null} aria-label="前往探针首页" title="前往探针首页" onClick={() => { location.assign("/?probe=1"); }}><ArrowUpRight size={15} /><span>探针首页</span></Button> : null}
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
    </> : null}
  </div>;
}
