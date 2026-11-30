import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ArrowUpRight, Clock3, Megaphone, MonitorCheck, Pencil, Plus, RefreshCw, Send, Smartphone, type LucideIcon } from "lucide-react";
import { AnnouncementAudiencePicker, allRecipients, announcementNodeLabel } from "./announcement-audience";
import { api } from "./api";
import type { NodeItem } from "./types";
import { Badge, Button, ConfirmDialog, Dialog, EmptyState, ErrorState, Field, IconButton, Spinner, Surface } from "./ui";
import { formatTGDate, tgError, tgPath, type TGNotify } from "./tg-bot-invites";
import "./announcement-management.css";

type WebEdition = { title: string; body: string; node_id?: number; expires_at?: string | null };
type BotRecall = { requested: boolean; available: number; pending: number; deleted: number; failed: number; expired: number; untracked: number };
type Announcement = { id: number; title: string; body: string; node_id?: number; created_at: string; expires_at?: string; via_bot: boolean; via_miniapp: boolean; via_web?: boolean; web_read?: number; web_withdrawn?: boolean; web?: WebEdition; pending: number; sent: number; failed: number; bot_recall?: BotRecall };
type AudiencePreview = { recipients: number; web_recipients: number };
function webEdition(item: Announcement): WebEdition {
  return item.web ?? { title: item.title, body: item.body, node_id: item.node_id, expires_at: item.expires_at };
}

function localDateTime(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
}

type AnnouncementOverviewData = {
  total: number; active: number; web_active: number; web_read: number;
  bot_sent: number; bot_pending: number; bot_failed: number; miniapp_active: number;
};

function AnnouncementOverview({ data }: { data: AnnouncementOverviewData | null }) {
  const metrics = [
    { label: "生效公告", value: data?.active, detail: data && "共 " + data.total + " 条公告", icon: Megaphone, tone: "accent" },
    { label: "网页已读", value: data?.web_read, detail: data && data.web_active + " 条网页公告生效", icon: MonitorCheck, tone: "info" },
    { label: "Bot 私信已发", value: data?.bot_sent, detail: data && "待发 " + data.bot_pending + " · 失败 " + data.bot_failed, icon: Send, tone: "good" },
    { label: "生效 Mini App 公告", value: data?.miniapp_active, icon: Smartphone, tone: "info" },
  ];
  return <section className="announcement-overview" aria-labelledby="announcement-overview-heading">
    <h2 id="announcement-overview-heading">公告总览</h2>
    <div className="announcement-overview-grid">
      {metrics.map(({ label, value, detail, icon: Icon, tone }) => <Surface key={label} className="announcement-overview-card">
        <div className="announcement-overview-label"><span>{label}</span><span className={"announcement-overview-icon is-" + tone}><Icon size={18} aria-hidden="true"/></span></div>
        <strong>{value?.toLocaleString("zh-CN") ?? "—"}</strong>
        {detail && <small>{detail}</small>}
      </Surface>)}
    </div>
  </section>;
}

const announcementActions = {
  withdraw: { title: "下架网页弹窗", label: "确认下架", error: "下架失败" },
  delete: { title: "删除网页公告", label: "确认删除", error: "删除失败" },
  miniapp: { title: "移除 Mini App 公告", label: "确认移除", error: "移除失败" },
  recall: { title: "撤回 Bot 私信", label: "确认撤回", error: "无法提交撤回" },
  retry: { title: "重试公告推送", label: "重试失败项", error: "重试失败" },
};

type Recipient = { username: string; state: "sent" | "failed" | "pending" | "cancelled"; at: string };
const recipientStatus = {
  sent: { label: "已发", tone: "good" },
  failed: { label: "失败", tone: "bad" },
  pending: { label: "待发", tone: "warn" },
  cancelled: { label: "已取消投递", tone: "neutral" },
} as const;

export function AnnouncementManagement({ notify }: { notify: TGNotify }) {
  const [items, setItems] = useState<Announcement[] | null>(null);
  const [error, setError] = useState("");
  const [create, setCreate] = useState(false);
  const [overview, setOverview] = useState<AnnouncementOverviewData | null>(null);
  const [show, setShow] = useState<Announcement | null>(null);
  const [pending, setPending] = useState<{ kind: keyof typeof announcementActions; item: Announcement } | null>(null);
  const [working, setWorking] = useState(false);
  const load = useCallback(async () => {
    try {
      const result = await api.get<{ items: Announcement[]; overview?: AnnouncementOverviewData }>(tgPath + "/announcements", { skipCache: true });
      setItems(result.items);
      setOverview(result.overview ?? null);
      setError("");
    }
    catch (reason) { setError(tgError(reason, "公告历史加载失败")); }
  }, []);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 10_000);
    return () => window.clearInterval(timer);
  }, [load]);
  const runPending = async () => {
    if (!pending) return;
    setWorking(true);
    const path = tgPath + "/announcements";
    const id = pending.item.id;
    try {
      switch (pending.kind) {
        case "delete":
          await api.delete(path + "/web?id=" + id);
          notify("网页公告已删除");
          break;
        case "miniapp": {
          const result = await api.delete<{ deleted: boolean }>(path + "/miniapp?id=" + id);
          notify(result.deleted ? "Mini App 公告已删除" : "已从 Mini App 移除公告");
          break;
        }
        case "withdraw":
          await api.post(path + "/withdraw-web", { id });
          notify("网页弹窗已下架");
          break;
        case "recall":
          await api.post(path + "/recall", { id });
          notify("Bot 私信已停止后续投递，撤回请求已提交");
          break;
        case "retry": {
          const result = await api.post<{ queued?: number }>(path + "/retry", { id });
          notify(result.queued ? result.queued + " 位失败收件人已重新排队" : "没有可重试的收件人");
          break;
        }
      }
      setPending(null);
      await load();
    } catch (reason) { notify(tgError(reason, announcementActions[pending.kind].error), "error"); }
    finally { setWorking(false); }
  };
  return <div className="announcement-management"><AnnouncementOverview data={overview}/><Surface><div className="surface-heading tg-panel-heading"><h2><Megaphone size={18}/>公告记录</h2><div className="tg-inline"><IconButton label="刷新公告" onClick={() => void load()}><RefreshCw size={16}/></IconButton><Button onClick={() => setCreate(true)}><Plus size={16}/>新建公告</Button></div></div>
    {error ? <ErrorState message={error} onRetry={() => void load()}/> : !items ? <div className="center-state"><Spinner/></div> : !items.length ? <EmptyState icon={<Megaphone size={21}/>} title="暂无公告"/> : <div className="tg-announcement-list">
      {items.map(item => {
        const expired = !!item.expires_at && Date.parse(item.expires_at) <= Date.now();
        const web = item.via_web ? webEdition(item) : null;
        const webExpired = !!web?.expires_at && Date.parse(web.expires_at) <= Date.now();
        const webOnly = item.via_web && !item.via_bot && !item.via_miniapp;
        const miniAppOnly = item.via_miniapp && !item.via_bot && !item.via_web;
        const recall = item.bot_recall;
        const canRecall = item.via_bot && recall && (recall.available > 0 || recall.failed > 0 || (!recall.requested && !expired && item.pending > 0));
        return <article key={item.id} className="tg-announcement-row"><button className="tg-announcement-title" onClick={() => setShow(item)}><strong>{(web ? web.title : item.title) || "公告"}</strong><small>{formatTGDate(item.created_at)} · {[item.via_web && "网页弹窗", item.via_bot && "Bot 私信", item.via_miniapp && "Mini App"].filter(Boolean).join(" + ")}</small></button>
          <div className="tg-announcement-badges">
            {item.via_web && <><Badge tone="info">网页已读 {item.web_read ?? 0}</Badge>{item.web_withdrawn ? <Badge>弹窗已下架</Badge> : webExpired && <Badge>网页已到期</Badge>}</>}
            {item.via_bot && <>
              <Badge tone="good">已发 {item.sent}</Badge>
              {!recall?.requested && <Badge tone="warn">{expired ? "逾期未发" : "待发"} {item.pending}</Badge>}
              <Badge tone={item.failed ? "bad" : "neutral"}>失败 {item.failed}</Badge>
              {recall?.requested && <Badge tone={recall.failed ? "bad" : recall.pending ? "warn" : "neutral"}>
                {recall.pending ? "待撤回 " + recall.pending + " 条" : recall.deleted ? "已撤回 " + recall.deleted + " 条" : "已停止投递"}
              </Badge>}
            </>}
            {expired && (item.via_bot || item.via_miniapp) && <Badge>Telegram 已到期</Badge>}
          </div>
          <div className="tg-inline">
            <Button variant="ghost" onClick={() => setShow(item)}>{item.via_web ? "详情与编辑" : "查看详情"}</Button>
            {item.via_web && !item.web_withdrawn && !webExpired && <Button variant="secondary" onClick={() => setPending({ kind: "withdraw", item })}>{webOnly ? "立即下架" : "仅下架网页"}</Button>}
            {item.via_miniapp && <Button variant="ghost" onClick={() => setPending({ kind: "miniapp", item })}>{miniAppOnly ? "删除 Mini App 公告" : "仅移除 Mini App"}</Button>}
            {webOnly && <Button variant="ghost" onClick={() => setPending({ kind: "delete", item })}>删除</Button>}
            {canRecall && <Button variant="secondary" onClick={() => setPending({ kind: "recall", item })}>{recall.requested ? "重试撤回" : "撤回 Bot 私信"}</Button>}
            {item.failed > 0 && !expired && !recall?.requested && <Button variant="secondary" onClick={() => setPending({ kind: "retry", item })}>重试失败</Button>}
          </div></article>;
      })}
    </div>}
    {create && <AnnouncementForm onClose={() => setCreate(false)} onSaved={() => {
      notify("公告已发布");
      setCreate(false);
      void load();
    }}/>}
    {show && <AnnouncementDetails item={items?.find(item => item.id === show.id) ?? show} onClose={() => setShow(null)} onSaved={() => {
      notify("网页公告已更新");
      return load();
    }}/>}
    {pending && <ConfirmDialog title={announcementActions[pending.kind].title}
      description={pending.kind === "delete" ? "永久删除「" + (webEdition(pending.item).title || "公告") + "」及网页已读记录。此操作不可恢复。"
        : pending.kind === "withdraw" ? "立即停止展示网页弹窗。已读记录会保留。" + (pending.item.via_bot || pending.item.via_miniapp ? " Telegram 渠道会继续按原设置展示或投递。" : "")
        : pending.kind === "miniapp" ? (pending.item.via_bot || pending.item.via_web ? "从 Mini App 移除公告。网页弹窗、Bot 私信与已有的投递记录会保留。" : "永久删除这条 Mini App 公告。此操作不可恢复。")
        : pending.kind === "recall" ? "停止这条公告剩余的 Bot 私信投递，并尝试删除 48 小时内已发出且有记录的 Telegram 消息。网页弹窗和 Mini App 公告会保留。"
        : "将失败的收件人重新排队。已收到公告的用户会保留原投递记录。"}
      confirmLabel={announcementActions[pending.kind].label} tone={pending.kind === "delete" || pending.kind === "recall" ? "danger" : "primary"}
      working={working} onCancel={() => setPending(null)} onConfirm={() => void runPending()}/>}
  </Surface></div>;
}

function announcementRecallSummary(recall?: BotRecall) {
  if (!recall) return undefined;
  const parts = [];
  if (recall.requested) {
    parts.push("后续投递已停止", "已撤回 " + recall.deleted + " 条");
    if (recall.pending) parts.push("待撤回 " + recall.pending + " 条");
    if (recall.failed) parts.push("撤回失败 " + recall.failed + " 条");
  }
  if (recall.expired) parts.push("超过 48 小时 " + recall.expired + " 条");
  if (recall.untracked) parts.push(recall.untracked + " 人的私信缺少消息 ID");
  return parts.length ? parts.join(" · ") : undefined;
}

function AnnouncementDetails({ item, onClose, onSaved }: { item: Announcement; onClose: () => void; onSaved: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [working, setWorking] = useState(false);
  const web = item.via_web ? webEdition(item) : null;
  return <Dialog title={editing ? "编辑网页公告" : (web ? web.title : item.title) || "公告"}
    onClose={editing ? () => setEditing(false) : onClose} dismissible={!working} wide>
    <div className="announcement-detail-dialog">
      {editing ? <AnnouncementForm item={item} inline onWorkingChange={setWorking} onClose={() => setEditing(false)} onSaved={async () => {
        await onSaved();
        setEditing(false);
      }}/> : <AnnouncementDetailsContent item={item} web={web} onEdit={() => setEditing(true)}/>}
    </div>
  </Dialog>;
}

function AnnouncementDetailsContent({ item, web, onEdit }: { item: Announcement; web: WebEdition | null; onEdit: () => void }) {
  const [nodes, setNodes] = useState<NodeItem[]>([]);
  const [webAudience, setWebAudience] = useState<{ nodeId: number; count: number } | null>(null);
  const webNodeId = web?.node_id ?? 0;
  const telegramNodeId = item.node_id ?? 0;
  const hasTelegram = item.via_bot || item.via_miniapp;
  const targeted = webNodeId !== 0 || (hasTelegram && telegramNodeId !== 0);
  const webExpired = !!web?.expires_at && Date.parse(web.expires_at) <= Date.now();
  const telegramExpired = !!item.expires_at && Date.parse(item.expires_at) <= Date.now();
  const webActive = !!web && !webExpired && !item.web_withdrawn;
  const hasDifferentTelegramCopy = web && hasTelegram && (web.title !== item.title || web.body !== item.body);

  useEffect(() => {
    if (!targeted) return;
    const controller = new AbortController();
    void api.get<{ nodes: NodeItem[] }>("/api/admin/nodes", { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setNodes(data.nodes ?? []);
    }).catch(() => {});
    return () => controller.abort();
  }, [targeted]);

  useEffect(() => {
    if (!webActive) return;
    const controller = new AbortController();
    void api.get<AudiencePreview>(tgPath + "/announcements/preview?node_id=" + webNodeId, {
      signal: controller.signal, skipCache: true,
    }).then(data => {
      if (!controller.signal.aborted) setWebAudience({ nodeId: webNodeId, count: data.web_recipients });
    }).catch(() => {});
    return () => controller.abort();
  }, [webActive, webNodeId]);

  const scope = (nodeId: number, all: string) => {
    if (!nodeId) return all;
    const node = nodes.find(node => node.id === nodeId);
    return "套餐包含 " + (node ? announcementNodeLabel(node) : "节点 #" + nodeId) + " 的用户";
  };
  const count = webActive && webAudience?.nodeId === webNodeId ? webAudience.count : undefined;
  const botScope = scope(telegramNodeId, "所有符合 Bot 私信条件的已绑定用户");
  const miniAppScope = scope(telegramNodeId, "所有符合条件的 Mini App 套餐用户");

  return <div className="announcement-detail">
    <div className="announcement-published">
      <Clock3 size={17} aria-hidden="true"/>
      <span>发布时间</span>
      <time dateTime={item.created_at}>{formatTGDate(item.created_at)}</time>
    </div>
    <div className="announcement-channel-grid">
      {web && <AnnouncementChannel label="网页弹窗" icon={MonitorCheck}
        scope={scope(webNodeId, allRecipients)} expiresAt={web.expires_at}
        status={item.web_withdrawn ? "已下架" : webExpired ? "已到期" : "生效中"}
        active={webActive} metrics={[
          { label: "网页已读", count: item.web_read ?? 0 },
          ...(count === undefined ? [] : [{ label: "当前符合范围", count }]),
        ]}/>}
      {item.via_bot && <AnnouncementChannel label="Bot 私信" icon={Send} scope={botScope} expiresAt={item.expires_at}
        status={item.bot_recall?.requested ? "已停止投递" : telegramExpired ? "已到期" : "有效"}
        active={!telegramExpired && !item.bot_recall?.requested} note={announcementRecallSummary(item.bot_recall)} metrics={[
          { label: "已发", count: item.sent },
          { label: telegramExpired ? "逾期未发" : "待发", count: item.pending },
          { label: "失败", count: item.failed },
        ]}/>}
      {item.via_miniapp && <AnnouncementChannel label="Mini App" icon={Smartphone} scope={miniAppScope} expiresAt={item.expires_at}
        status={telegramExpired ? "已到期" : "生效中"} active={!telegramExpired} note="暂无已读统计"/>}
    </div>
    <section className="announcement-detail-section" aria-label="公告正文">
      <h3>公告正文</h3>
      <div className="tg-announcement-message">{web ? web.body : item.body}</div>
      {hasDifferentTelegramCopy && <div className="tg-announcement-message"><strong>Telegram 公告 · {item.title || "公告"}</strong>{item.body}</div>}
    </section>
    {item.via_bot && <AnnouncementBotRecipients id={item.id} deliveryVersion={[item.sent, item.pending, item.failed].join("/")}/>}
    {web && <div className="dialog-actions"><Button onClick={onEdit}><Pencil size={15}/>编辑网页</Button></div>}
  </div>;
}

function AnnouncementChannel({ label, icon: Icon, active, status, scope, expiresAt, metrics, note }: {
  label: string;
  icon: LucideIcon;
  active: boolean;
  status: string;
  scope: string;
  expiresAt?: string | null;
  metrics?: { label: string; count: number }[];
  note?: string;
}) {
  return <section className="announcement-channel" aria-label={label}>
    <div className="announcement-channel-heading">
      <h3><Icon size={17} aria-hidden="true"/>{label}</h3>
      <Badge tone={active ? "good" : "neutral"}>{status}</Badge>
    </div>
    <div className="announcement-channel-body">
      <div className="announcement-channel-stats">
        {metrics && <dl className="announcement-channel-fields announcement-channel-metrics">
          {metrics.map(metric => <div key={metric.label}>
            <dt>{metric.label}</dt>
            <dd>{metric.count.toLocaleString("zh-CN")} <span>人</span></dd>
          </div>)}
        </dl>}
        {note && <small className="announcement-channel-note">{note}</small>}
      </div>
      <dl className="announcement-channel-fields announcement-channel-meta">
        <div><dt>发布范围</dt><dd>{scope}</dd></div>
        <div><dt>到期时间</dt><dd>{expiresAt ? <time dateTime={expiresAt}>{formatTGDate(expiresAt)}</time> : "长期有效"}</dd></div>
      </dl>
    </div>
  </section>;
}

function AnnouncementBotRecipients({ id, deliveryVersion }: { id: number; deliveryVersion: string }) {
  const [recipients, setRecipients] = useState<Recipient[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void api.get<{ items: Recipient[] }>(tgPath + "/announcements/recipients?id=" + id, { skipCache: true }).then(result => {
      if (!active) return;
      setRecipients(result.items ?? []);
      setError("");
    }).catch(reason => {
      if (active) setError(tgError(reason, "收件人加载失败"));
    });
    return () => { active = false; };
  }, [id, deliveryVersion]);
  return <section className="announcement-detail-section" aria-label="Bot 收件记录">
    <h3>Bot 收件记录</h3>
    {error ? <ErrorState message={error}/> : recipients === null ? <Spinner/> : recipients.length === 0 ? <p className="tg-muted">暂无收件记录</p> :
      <ul className="tg-recipient-list">{recipients.map(row => {
        const status = recipientStatus[row.state] ?? recipientStatus.pending;
        return <li key={row.username}>
          <a className="tg-text-link" href={"#/users?" + new URLSearchParams({ focus: row.username, telegram: "1" })}>{row.username}<ArrowUpRight size={13}/></a>
          <Badge tone={status.tone}>{status.label}</Badge>
          <time dateTime={row.at}>{formatTGDate(row.at)}</time>
        </li>;
      })}</ul>}
  </section>;
}

function AnnouncementForm({ item, inline = false, onClose, onSaved, onWorkingChange }: { item?: Announcement; inline?: boolean; onClose: () => void; onSaved: () => void | Promise<void>; onWorkingChange?: (working: boolean) => void }) {
  const original = item ? webEdition(item) : null;
  const originalExpiry = localDateTime(original?.expires_at);
  const [form, setForm] = useState(() => ({
    title: original?.title ?? "", body: original?.body ?? "", node_id: String(original?.node_id ?? 0),
    expires_minutes: "1440", expires_at: originalExpiry, via_web: true, via_bot: false, via_miniapp: false,
  }));
  const set = (fields: Partial<typeof form>) => { setForm(prev => ({ ...prev, ...fields })); };
  const [nodes, setNodes] = useState<NodeItem[] | null>(null);
  const [nodesError, setNodesError] = useState("");
  const [preview, setPreview] = useState<(AudiencePreview & { botRunning?: boolean }) | null>(null);
  const [working, setWorking] = useState(false);
  const busy = (value: boolean) => { setWorking(value); onWorkingChange?.(value); };
  const [error, setError] = useState("");
  useEffect(() => {
    void api.get<{ nodes: NodeItem[] }>("/api/admin/nodes").then(data => setNodes(data.nodes || [])).catch(() => setNodesError("节点列表加载失败"));
  }, []);
  const prepare = async (event: FormEvent) => {
    event.preventDefault();
    if (!form.via_web && !form.via_bot && !form.via_miniapp) { setError("请选择发布渠道"); return; }
    if (!form.body.trim()) { setError("请输入公告正文"); return; }
    busy(true); setError("");
    try {
      const [counts, bot] = await Promise.all([
        api.get<AudiencePreview>(tgPath + "/announcements/preview?node_id=" + form.node_id, { skipCache: true }),
        form.via_bot ? api.get<{ running?: boolean }>(tgPath + "/console", { skipCache: true }).catch(() => null) : null,
      ]);
      setPreview({ ...counts, botRunning: bot?.running });
    } catch (reason) { setError(tgError(reason, "无法预览收件范围")); }
    finally { busy(false); }
  };
  const publish = async () => {
    busy(true); setError("");
    try {
      const { title, body, node_id, expires_at, expires_minutes, via_web, via_bot, via_miniapp } = form;
      const content = { title, body, node_id: Number(node_id) };
      if (item) {
        const expiry = expires_at === originalExpiry ? (original?.expires_at ?? null)
          : expires_at ? new Date(expires_at).toISOString() : null;
        await api.put(tgPath + "/announcements/web?id=" + item.id, { ...content, expires_at: expiry });
      } else {
        await api.post(tgPath + "/announcements", { ...content, expires_minutes: Number(expires_minutes), via_web, via_bot, via_miniapp });
      }
      await onSaved();
    } catch (reason) { setError(tgError(reason, item ? "保存修改失败" : "公告发布失败")); }
    finally { busy(false); }
  };
  const selected = nodes?.find(node => String(node.id) === form.node_id);
  const target = form.node_id === "0" ? allRecipients : selected ? announcementNodeLabel(selected) : "节点 #" + form.node_id;
  const content = <>
    {error && <ErrorState message={error}/>}
    {preview === null ? <form onSubmit={prepare}><fieldset className="form-stack announcement-form-fields" disabled={working}>
      <Field label="标题"><input value={form.title} maxLength={100} onChange={e => set({ title: e.target.value })} placeholder="例如 线路维护通知"/></Field>
      <Field label="正文"><textarea required rows={6} maxLength={1800} value={form.body} onChange={e => set({ body: e.target.value })}/></Field>
      <div className="form-grid"><AnnouncementAudiencePicker nodes={nodes} value={form.node_id} onChange={node_id => set({ node_id })} error={nodesError}/>
        {item ? <Field label="网页到期时间" hint="留空表示长期有效"><input type="datetime-local" step="1" value={form.expires_at}
          onChange={e => set({ expires_at: e.target.value })}/></Field> : <Field label="有效期"><select value={form.expires_minutes} onChange={e => set({ expires_minutes: e.target.value })}><option value="60">1 小时</option><option value="1440">24 小时</option><option value="10080">7 天</option><option value="0">长期有效</option></select></Field>}</div>
      {item ? <small>{item.web_withdrawn ? "此公告的网页弹窗已下架。" : "网页已读记录会保留。"}</small> : <div className="tg-inline" role="group" aria-label="发布渠道"><label className="tg-checkbox"><input type="checkbox" checked={form.via_web} onChange={e => set({ via_web: e.target.checked })}/>网页登录弹窗</label><label className="tg-checkbox"><input type="checkbox" checked={form.via_bot} onChange={e => set({ via_bot: e.target.checked })}/>Bot 私信</label><label className="tg-checkbox"><input type="checkbox" checked={form.via_miniapp} onChange={e => set({ via_miniapp: e.target.checked })}/>Mini App</label></div>}
      <div className="dialog-actions"><Button variant="ghost" onClick={onClose} disabled={working}>取消</Button><Button type="submit" disabled={working}>{item ? "预览修改" : "预览发布"}</Button></div>
    </fieldset></form> : <div className="form-stack">{inline && <h3>修改预览</h3>}<div className="tg-announcement-message"><strong>{form.title.trim() || "公告"}</strong><div>{form.body.trim()}</div></div>
      <div className="tg-inline"><Badge>{target}</Badge>{item && <Badge>{form.expires_at ? "到期 " + formatTGDate(form.expires_at) : "长期有效"}</Badge>}{form.via_web && <Badge tone="info">网页登录弹窗 · {preview.web_recipients} 位</Badge>}{form.via_bot && <Badge>Bot 私信 · {preview.recipients} 位</Badge>}{form.via_miniapp && <Badge>Mini App · {preview.recipients} 位可见</Badge>}</div>
      {form.via_bot && preview.botRunning === false && <p className="tg-muted">Bot 当前未运行，私信将在 Bot 恢复后继续处理。</p>}
      <div className="dialog-actions"><Button variant="secondary" onClick={() => { setPreview(null); setError(""); }} disabled={working}>返回修改</Button><Button onClick={() => void publish()} disabled={working}><Send size={16}/>{item ? "保存修改" : "确认发布"}</Button></div>
    </div>}
  </>;
  return inline ? content : <Dialog title={preview === null ? "新建公告" : "发布预览"} onClose={onClose} dismissible={!working} wide>{content}</Dialog>;
}

