import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight, Bot, CircleAlert, ExternalLink, History, Link2, Plus, RefreshCw, Settings, TicketCheck, Unlink, UserRoundCheck } from "lucide-react";
import { api } from "./api";
import type { PackageItem } from "./types";
import { Badge, Button, Dialog, EmptyState, ErrorState, IconButton, Spinner, Surface } from "./ui";
import { CreateInviteDialog, formatTGDate, tgBotLink, tgError, TGShareDialog, TGBotInvitesPanel, tgInvitePurpose, tgPath, type InvitePurpose, type TGBotInvite, type TGBotSharing, type TGNotify } from "./tg-bot-invites";
import "./tg-console.css";

type Summary = TGBotSharing & { enabled: boolean; running: boolean; counts: { bound: number; invites: number; failed: number } };
type Activity = { code?: string; username: string; action: string; state: string; message?: string; at: string };
type Account = { telegram_id?: string; handle?: string; bound_at?: string; notify: boolean };
type AccountData = { account: Account; items: Activity[]; package_id?: number };

const activityNames: Record<string, string> = {
  register: "注册账号", bind: "绑定 Telegram", renew: "套餐续期", legacy: "旧版邀请码已使用",
  issued_bind: "发放绑定码", issued_renew: "发放续期码",
  unbind: "用户解绑", admin_unbind: "管理员解绑", notify_on: "开启日常通知", notify_off: "关闭日常通知",
};

function userLink(username: string) {
  return "#/users?" + new URLSearchParams({ focus: username, telegram: "1" });
}
function inviteLink(code: string) {
  return "#/users?" + new URLSearchParams({ view: "invites", code });
}

function TGActivityList({ items, showUser = false, showCode = false }: { items: Activity[]; showUser?: boolean; showCode?: boolean }) {
  if (!items.length) return <EmptyState icon={<History size={21}/>} title="暂无 Telegram 记录"/>;
  return <ol className="tg-event-list">{items.map((item, index) => <li key={[item.at, item.code, item.username, index].join("-")}>
    <span className={"tg-event-icon " + (item.state === "failed" ? "is-error" : "")}>{item.state === "failed" ? <CircleAlert size={17}/> : <History size={17}/>}</span>
    <div><div className="tg-inline"><strong>{activityNames[item.action] || "Telegram 操作"}</strong>{showUser && item.username && <a href={userLink(item.username)} className="tg-text-link">{item.username}<ArrowUpRight size={12}/></a>}
      {showCode && item.code && <a className="tg-text-link tg-event-code" href={inviteLink(item.code)}>{item.code}</a>}</div>
      {item.message && <small>{item.message}</small>}</div>
    <div className="tg-event-meta"><Badge tone={item.state === "failed" ? "bad" : item.state === "pending" ? "warn" : "good"}>{item.state === "failed" ? "失败" : item.state === "pending" ? "处理中" : "成功"}</Badge><time dateTime={item.at}>{formatTGDate(item.at)}</time></div>
  </li>)}</ol>;
}

export function TGConsole({ notify, focusCode }: { notify: TGNotify; focusCode: string }) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState("");
  const [view, setView] = useState<"invites" | "activity">("invites");
  const [failedOnly, setFailedOnly] = useState(false);
  const [closedCode, setClosedCode] = useState("");
  const load = useCallback(async () => {
    try { setSummary(await api.get<Summary>(tgPath + "/console", { skipCache: true })); setError(""); }
    catch (reason) { setError(tgError(reason, "无法读取 Bot 状态")); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (!focusCode) setClosedCode(""); }, [focusCode]);
  const botURL = tgBotLink(summary?.bot_url);
  const running = summary?.running ?? !!botURL;
  return <div className="tg-console">
    <Surface className="tg-hero">
      <div className="tg-hero-identity"><span className="tg-hero-icon"><Bot size={25}/></span><div><div className="tg-inline"><h2>Telegram Bot</h2>{summary && <Badge tone={running ? "good" : summary.enabled ? "warn" : "neutral"}>{running ? "运行中" : summary.enabled ? "启动异常" : "未启用"}</Badge>}</div>{botURL && <small>@{botURL.split("/").pop()}</small>}</div></div>
      <div className="tg-hero-actions">{botURL && <a className="button button-secondary" href={botURL} target="_blank" rel="noreferrer">打开 Bot<ExternalLink size={15}/></a>}<a className="button button-ghost" href="#/settings?group=tgbot"><Settings size={16}/>Bot 设置</a><IconButton label="刷新 TG 概览" onClick={() => void load()}><RefreshCw size={16}/></IconButton></div>
    </Surface>
    {error && <ErrorState message={error} onRetry={() => void load()}/>}
    <div className="tg-metrics">
      <a href="#/users?tg=bound"><UserRoundCheck size={19}/><span>已绑定用户<strong>{summary?.counts.bound ?? "—"}</strong></span><ArrowUpRight size={15}/></a>
      <button type="button" onClick={() => setView("invites")}><TicketCheck size={19}/><span>可用邀请码<strong>{summary?.counts.invites ?? "—"}</strong></span><ArrowUpRight size={15}/></button>
      <button type="button" onClick={() => { setFailedOnly(true); setView("activity"); }}><CircleAlert size={19}/><span>近 7 天失败兑换<strong>{summary?.counts.failed ?? "—"}</strong></span><ArrowUpRight size={15}/></button>
    </div>
    <div className="tg-subnav" role="tablist" aria-label="TG 控制台">
      {([["invites", "邀请码", TicketCheck], ["activity", "领用记录", History]] as const).map(([id, label, Icon]) =>
        <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => { setFailedOnly(false); setView(id); }}><Icon size={16}/>{label}</button>)}
    </div>
    <div role="tabpanel">
      {view === "invites" && <TGBotInvitesPanel notify={notify} bot={summary ?? {}} onActivity={code => { location.hash = inviteLink(code); }} onOpenUser={username => { location.hash = userLink(username); }} onChange={() => void load()}/>}
      {view === "activity" && <TGActivityPanel failedOnly={failedOnly} onFilter={setFailedOnly}/>}
    </div>
    {!!focusCode && focusCode !== closedCode && <TGActivityDialog key={focusCode} code={focusCode} onClose={() => { setClosedCode(focusCode); location.hash = "/users?view=invites"; }}/>}
  </div>;
}

function useTGActivity(code = "", failed = false) {
  const [data, setData] = useState<{ items: Activity[]; invite?: TGBotInvite } | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    try {
      const query = new URLSearchParams({ code, state: failed ? "failed" : "" });
      setData(await api.get(tgPath + "/activity?" + query, { skipCache: true }));
    } catch (reason) { setError(tgError(reason, "记录加载失败")); }
  }, [code, failed]);
  useEffect(() => { void load(); }, [load]);
  return { data, error, load };
}

function TGActivityPanel({ failedOnly, onFilter }: { failedOnly: boolean; onFilter: (value: boolean) => void }) {
  const { data, error, load } = useTGActivity("", failedOnly);
  return <Surface><div className="surface-heading tg-panel-heading"><h2><History size={18}/>Telegram 记录</h2><div className="tg-inline">
    <label className="tg-checkbox"><input type="checkbox" checked={failedOnly} onChange={e => onFilter(e.target.checked)}/>近 7 天失败</label><IconButton label="刷新领用记录" onClick={() => void load()}><RefreshCw size={16}/></IconButton></div></div>
    {error ? <ErrorState message={error} onRetry={() => void load()}/> : data ? <TGActivityList items={data.items} showUser showCode/> : <div className="center-state"><Spinner/></div>}
  </Surface>;
}

function TGActivityDialog({ code, onClose }: { code: string; onClose: () => void }) {
  const { data, error, load } = useTGActivity(code);
  return <Dialog title={"邀请码 " + code} description={data?.invite ? tgInvitePurpose(data.invite) + " · 已使用 " + data.invite.used_count + " 次" : "领用记录"} onClose={onClose} wide>
    {error ? <ErrorState message={error} onRetry={() => void load()}/> : data ? <TGActivityList items={data.items} showUser/> : <Spinner/>}
  </Dialog>;
}

export function UserTelegram({ username, active, notify, onBindingChange, refresh }: { username: string; active: boolean; notify: TGNotify; onBindingChange: () => void; refresh: number }) {
  const [data, setData] = useState<AccountData | null>(null);
  const [error, setError] = useState("");
  const [purpose, setPurpose] = useState<InvitePurpose | null>(null);
  const [packages, setPackages] = useState<PackageItem[]>([]);
  const [referencesLoading, setReferencesLoading] = useState(false);
  const [referencesError, setReferencesError] = useState("");
  const [share, setShare] = useState<{ code: string; purpose: InvitePurpose } | null>(null);
  const [bot, setBot] = useState<TGBotSharing>({});
  const [confirm, setConfirm] = useState(false);
  const [working, setWorking] = useState(false);
  const load = useCallback(async () => {
    try { setData(await api.get<AccountData>(tgPath + "/account?" + new URLSearchParams({ username }), { skipCache: true })); setError(""); }
    catch (reason) { setError(tgError(reason, "Telegram 资料加载失败")); }
  }, [username]);
  useEffect(() => { void load(); }, [load, refresh]);
  const account = data?.account;
  const getPackages = async () => {
    setReferencesLoading(true); setReferencesError("");
    try { setPackages((await api.get<{ packages: PackageItem[] }>("/api/admin/packages")).packages ?? []); }
    catch (reason) { setReferencesError(tgError(reason, "套餐选项加载失败")); }
    finally { setReferencesLoading(false); }
  };
  const openInvite = (value: InvitePurpose) => {
    setPurpose(value);
    if (value === "renew") void getPackages();
    void api.get<Summary>(tgPath + "/console", { skipCache: true }).then(setBot).catch(() => {});
  };
  const unbind = async (rebind = false) => {
    if (!account?.telegram_id) return;
    setWorking(true);
    try {
      await api.post(tgPath + "/account/unbind", { username, telegram_id: account.telegram_id });
      setConfirm(false); notify("Telegram 已解绑"); onBindingChange(); await load();
      if (rebind) openInvite("bind");
    } catch (reason) { notify(tgError(reason, "解绑失败"), "error"); }
    finally { setWorking(false); }
  };
  return <section className="tg-user">
    {error ? <ErrorState message={error} onRetry={() => void load()}/> : !account ? <div className="center-state"><Spinner/></div> : <>
      <Surface className="tg-account">
        <div className="tg-account-top"><div className="tg-hero-identity"><span className="tg-hero-icon"><Link2 size={22}/></span><div className="tg-inline"><h3>{account.telegram_id && account.handle ? "@" + account.handle : "Telegram 账号"}</h3><Badge tone={account.telegram_id ? "good" : "neutral"}>{account.telegram_id ? "已绑定" : "未绑定"}</Badge></div></div>
        <div className="tg-hero-actions">{account.telegram_id ? <><Button variant="ghost" onClick={() => setConfirm(true)}><Unlink size={15}/>解绑</Button>{active && <Button variant="secondary" onClick={() => openInvite("renew")}><TicketCheck size={16}/>发续期码</Button>}</> : active && <Button onClick={() => openInvite("bind")}><Plus size={16}/>发绑定码</Button>}</div></div>
        {account.telegram_id && <dl className="tg-account-facts"><div><dt>Telegram ID</dt><dd className="tg-event-code">{account.telegram_id}</dd></div><div><dt>绑定时间</dt><dd>{formatTGDate(account.bound_at)}</dd></div><div><dt>日常通知</dt><dd>{account.notify ? "用户已开启" : "未开启"}</dd></div></dl>}
      </Surface>
      <Surface><div className="surface-heading tg-panel-heading"><h2><History size={17}/>Telegram 记录</h2></div><TGActivityList items={data?.items ?? []} showCode/></Surface>
    </>}
    {purpose && <CreateInviteDialog key={purpose} target={username} initialPurpose={purpose} packageID={purpose === "renew" ? data?.package_id : undefined} packages={packages} users={[]} referencesLoading={referencesLoading} referencesError={referencesError} onReloadReferences={() => void getPackages()} onClose={() => setPurpose(null)} onCreated={(code, p) => { setPurpose(null); setShare({ code, purpose: p }); notify("邀请码已创建"); void load(); }}/>}
    {share && <TGShareDialog invite={share} bot={bot} notify={notify} onClose={() => setShare(null)}/>}
    {confirm && <Dialog title="确认解绑 Telegram" description={"将解除 " + username + " 的 Telegram 绑定，日常通知同步关闭。"} onClose={() => setConfirm(false)} dismissible={!working}>
      <div className="dialog-actions"><Button variant="ghost" onClick={() => setConfirm(false)} disabled={working}>取消</Button>{active && <Button variant="secondary" onClick={() => void unbind(true)} disabled={working}>解绑并发新码</Button>}<Button variant="danger" onClick={() => void unbind()} disabled={working}>确认解绑</Button></div>
    </Dialog>}
  </section>;
}
