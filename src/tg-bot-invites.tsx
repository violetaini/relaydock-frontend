import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Copy, ExternalLink, History, Plus, RefreshCw, Search, Share2, TicketCheck, Trash2, X } from "lucide-react";
import { api } from "./api";
import type { PackageItem, UserItem } from "./types";
import {
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Spinner,
  Surface,
} from "./ui";
import "./operations-panels.css";

export type TGNotify = (message: string, tone?: "success" | "error") => void;
type RemoteActionResponse = { success?: boolean; message?: string; error?: string };

export type InvitePurpose = "register" | "bind" | "renew";
export type TGBotSharing = { bot_url?: string; registration_template?: string };
export const tgPurposeLabels = { register: "注册账号", bind: "绑定 Telegram", renew: "套餐续期" };
export const tgPath = "/api/admin/tgbot";
export function tgBotLink(url?: string) {
  return url?.match(/^https:\/\/t\.me\/([a-zA-Z0-9_]+)\/?$/) ? url.replace(/\/$/, "") : "";
}
export function tgInvitePurpose(invite: TGBotInvite) {
  return invite.purpose ? tgPurposeLabels[invite.purpose] : invite.kind === "bind" ? "绑定 Telegram" : "注册或续期";
}

export interface TGBotInvite {
  purpose?: InvitePurpose;
  code: string;
  kind: "new" | "bind" | string;
  bind_username?: string;
  created_by?: string;
  package_id?: number;
  max_uses: number;
  used_count: number;
  expires_at?: string;
  revoked: boolean;
  remark?: string;
  created_at?: string;
  usable: boolean;
  duration_months?: number;
}

export function formatTGDate(value?: string): string {
  if (!value) return "-";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function tgError(reason: unknown, fallback: string): string {
  return reason instanceof Error && reason.message ? reason.message : fallback;
}

function assertRemoteActionSucceeded(response: RemoteActionResponse, fallback: string) {
  if (response?.success === false) throw new Error(response.error || response.message || fallback);
}

export function normalizeInviteList(response: unknown): TGBotInvite[] {
  if (Array.isArray(response)) return response as TGBotInvite[];
  if (!response || typeof response !== "object") return [];
  const record = response as Record<string, unknown>;
  if (Array.isArray(record.items)) return record.items as TGBotInvite[];
  if (Array.isArray(record.invites)) return record.invites as TGBotInvite[];
  for (const candidate of [record.items, record.data]) {
    if (candidate && typeof candidate === "object") {
      const nested = candidate as Record<string, unknown>;
      if (Array.isArray(nested.items)) return nested.items as TGBotInvite[];
      if (Array.isArray(nested.invites)) return nested.invites as TGBotInvite[];
    }
  }
  return [];
}

function inviteState(invite: TGBotInvite): { label: string; tone: "good" | "warn" | "bad" | "neutral"; usable: boolean } {
  if (invite.revoked) return { label: "已撤销", tone: "bad", usable: false };
  if (invite.max_uses > 0 && invite.used_count >= invite.max_uses) return { label: "已用尽", tone: "neutral", usable: false };
  if (invite.expires_at && new Date(invite.expires_at).getTime() <= Date.now()) return { label: "已过期", tone: "warn", usable: false };
  if (!invite.usable) return { label: "不可用", tone: "neutral", usable: false };
  return { label: "可用", tone: "good", usable: true };
}

type InvitePendingAction = { kind: "revoke" | "delete"; invite: TGBotInvite };

function packageOptionLabel(item: PackageItem): string {
  return `${item.name} · ${item.cycle_days} 天`;
}

function userOptionLabel(item: UserItem): string {
  const nickname = item.nickname?.trim();
  return nickname && nickname !== item.username ? `${nickname}（${item.username}）` : item.username;
}

export function TGBotInvitesPanel({ notify, bot, onActivity, onOpenUser, onChange }: {
  notify: TGNotify; bot: TGBotSharing; onActivity: (code: string) => void; onOpenUser: (username: string) => void; onChange: () => void;
}) {
  const [invites, setInvites] = useState<TGBotInvite[]>([]);
  const [packages, setPackages] = useState<PackageItem[]>([]);
  const [users, setUsers] = useState<UserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [referencesLoading, setReferencesLoading] = useState(true);
  const [referencesError, setReferencesError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "usable" | "unavailable">("all");
  const [showCreate, setShowCreate] = useState(false);
  const [purpose, setPurpose] = useState("");
  const [share, setShare] = useState<{ code: string; purpose?: InvitePurpose } | null>(null);
  const [pending, setPending] = useState<InvitePendingAction | null>(null);
  const [working, setWorking] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await api.get<unknown>("/api/admin/tgbot/invites", { skipCache: true });
      const record = response && typeof response === "object" && !Array.isArray(response) ? response as RemoteActionResponse : null;
      if (record?.success === false) throw new Error(record.error || record.message || "邀请码列表加载失败");
      setInvites(normalizeInviteList(response));
    } catch (reason) {
      setError(tgError(reason, "邀请码列表加载失败"));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadReferences = useCallback(async () => {
    setReferencesLoading(true);
    setReferencesError("");
    const [packageResult, userResult] = await Promise.allSettled([
      api.get<{ packages?: PackageItem[] }>("/api/admin/packages"),
      api.get<{ users?: UserItem[] }>("/api/admin/users"),
    ]);
    const failures: string[] = [];
    if (packageResult.status === "fulfilled") {
      setPackages([...(packageResult.value.packages ?? [])].sort((left, right) => left.name.localeCompare(right.name, "zh-CN")));
    } else {
      failures.push(tgError(packageResult.reason, "套餐选项加载失败"));
    }
    if (userResult.status === "fulfilled") {
      setUsers([...(userResult.value.users ?? [])].sort((left, right) => left.username.localeCompare(right.username, "zh-CN")));
    } else {
      failures.push(tgError(userResult.reason, "用户选项加载失败"));
    }
    setReferencesError(failures.join("；"));
    setReferencesLoading(false);
  }, []);

  useEffect(() => { void load(); void loadReferences(); }, [load, loadReferences]);

  const packagesByID = useMemo(() => new Map(packages.map((item) => [item.id, item])), [packages]);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    return invites.filter((invite) => {
      const state = inviteState(invite);
      if (purpose && (invite.purpose || "legacy") !== purpose) return false;
      if (filter === "usable" && !state.usable) return false;
      if (filter === "unavailable" && state.usable) return false;
      return !query || [invite.code, invite.bind_username, invite.remark, invite.created_by, invite.package_id ? packagesByID.get(invite.package_id)?.name : undefined]
        .some((value) => value?.toLowerCase().includes(query));
    });
  }, [filter, invites, packagesByID, purpose, search]);

  const runPending = async () => {
    if (!pending) return;
    setWorking(true);
    try {
      const path = pending.kind === "revoke" ? "/api/admin/tgbot/invites/revoke" : "/api/admin/tgbot/invites/delete";
      const response = await api.post<RemoteActionResponse>(path, { code: pending.invite.code });
      assertRemoteActionSucceeded(response, pending.kind === "revoke" ? "撤销邀请码失败" : "删除邀请码失败");
      notify(pending.kind === "revoke" ? "邀请码已撤销" : "邀请码已删除");
      setPending(null);
      onChange();
      await load();
    } catch (reason) {
      notify(tgError(reason, pending.kind === "revoke" ? "撤销邀请码失败" : "删除邀请码失败"), "error");
    } finally {
      setWorking(false);
    }
  };

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      notify("邀请码已复制");
    } catch {
      notify("复制失败，请手动复制邀请码", "error");
    }
  };

  return (
    <div className="ops-stack">
      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}
      <Surface className="table-surface ops-invite-surface">
        <div className="surface-heading ops-invite-heading">
          <div><h2><TicketCheck size={17} />邀请码</h2></div>
          <div className="ops-inline-actions"><IconButton label="刷新邀请码" onClick={() => void load()}><RefreshCw size={17} /></IconButton><Button onClick={() => setShowCreate(true)}><Plus size={16} />创建邀请码</Button></div>
        </div>
        <div className="ops-list-filters">
          <label className="search-box"><Search size={16} /><input aria-label="搜索邀请码" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="代码、账号或备注" /></label>
          <Field label="用途"><select value={purpose} onChange={event => setPurpose(event.target.value)}><option value="">全部用途</option>{Object.entries(tgPurposeLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}<option value="legacy">旧版邀请码</option></select></Field>
          <Field label="邀请码状态"><select value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)}><option value="all">全部状态</option><option value="usable">仅可用</option><option value="unavailable">仅不可用</option></select></Field>
        </div>
        {loading ? <div className="center-state"><Spinner /></div> : visible.length === 0 ? <EmptyState icon={<TicketCheck size={22} />} title={invites.length ? "没有匹配的邀请码" : "暂无邀请码"} action={<Button onClick={() => setShowCreate(true)}><Plus size={16} />创建邀请码</Button>} /> : (
          <div className="table-wrap"><table className="invite-table"><thead><tr><th>邀请码</th><th>用途</th><th>使用次数</th><th>有效期</th><th>状态</th><th>备注</th><th aria-label="操作" /></tr></thead><tbody>{visible.map((invite) => { const state = inviteState(invite); return (
            <tr key={invite.code}>
              <td data-label="邀请码"><div className="ops-code-cell"><code className="inline-code">{invite.code}</code><IconButton label={`复制邀请码 ${invite.code}`} onClick={() => void copyCode(invite.code)}><Copy size={15} /></IconButton></div>{invite.created_at && <small className="cell-note">{formatTGDate(invite.created_at)}</small>}</td>
              <td data-label="用途"><div className="tg-inline"><strong>{tgInvitePurpose(invite)}</strong>{!invite.purpose && <Badge>旧版</Badge>}</div>
                {invite.package_id ? <small className="cell-note">{packagesByID.get(invite.package_id)?.name || "已配置套餐"}{invite.duration_months ? ` · ${invite.duration_months} 个月` : ""}</small> : null}
                {invite.bind_username ? <button type="button" className="tg-text-link" onClick={() => onOpenUser(invite.bind_username!)}>{invite.bind_username}</button> : null}</td>
              <td data-label="使用次数">{invite.used_count} / {invite.max_uses || "不限"}</td>
              <td data-label="有效期">{invite.expires_at ? formatTGDate(invite.expires_at) : "长期有效"}</td>
              <td data-label="状态"><Badge tone={state.tone}>{state.label}</Badge></td>
              <td data-label="备注" className={invite.remark ? "tg-invite-remark" : "tg-invite-remark is-empty"}>{invite.remark || "—"}</td>
              <td data-label="操作" className="actions-cell"><div className="ops-row-actions"><IconButton label={"查看使用记录 " + invite.code} onClick={() => onActivity(invite.code)}><History size={16}/></IconButton>{state.usable && <IconButton label={"分享邀请码 " + invite.code} onClick={() => setShare(invite)}><Share2 size={16}/></IconButton>}{state.usable ? <IconButton label={`撤销邀请码 ${invite.code}`} onClick={() => setPending({ kind: "revoke", invite })}><X size={16} /></IconButton> : <IconButton label={`删除邀请码 ${invite.code}`} onClick={() => setPending({ kind: "delete", invite })}><Trash2 size={16} /></IconButton>}</div></td>
            </tr>
          ); })}</tbody></table></div>
        )}
      </Surface>
      {showCreate ? <CreateInviteDialog packages={packages} users={users} referencesLoading={referencesLoading} referencesError={referencesError} onReloadReferences={() => void loadReferences()} onClose={() => setShowCreate(false)} onCreated={async (code, purpose) => { setShowCreate(false); notify("邀请码已创建"); setShare({ code, purpose }); onChange(); await load(); }} /> : null}
      {share && <TGShareDialog invite={share} bot={bot} notify={notify} onClose={() => setShare(null)}/>}
      {pending ? <ConfirmDialog title={pending.kind === "revoke" ? "撤销邀请码" : "删除邀请码"} description={pending.kind === "revoke" ? `撤销“${pending.invite.code}”后将无法继续使用，但会保留历史记录。` : `将永久删除“${pending.invite.code}”，使用记录会保留。`} confirmLabel={pending.kind === "revoke" ? "确认撤销" : "确认删除"} working={working} onCancel={() => setPending(null)} onConfirm={() => void runPending()} /> : null}
    </div>
  );
}

export function TGShareDialog({ invite, bot, onClose, notify }: {
  invite: { code: string; purpose?: InvitePurpose }; bot: TGBotSharing; onClose: () => void; notify: TGNotify;
}) {
  const base = tgBotLink(bot.bot_url);
  const link = base ? `${base}?start=${encodeURIComponent(invite.code)}` : "";
  const label = invite.purpose ? tgPurposeLabels[invite.purpose] : "使用邀请码";
  const text = invite.purpose === "register" && bot.registration_template
    ? bot.registration_template.replaceAll("{兑换码}", () => invite.code).replaceAll("{机器人地址}", () => link || "Telegram Bot").replaceAll("{主控域名}", () => location.origin)
    : [`请在 Telegram 完成${label}`, link || `/start ${invite.code}`].join("\n");
  const copy = async (value: string, label: string) => {
    try { await navigator.clipboard.writeText(value); notify(`已复制${label}`); }
    catch { notify("无法访问剪贴板，请手动复制", "error"); }
  };
  return <Dialog title="分享邀请码" description={label} onClose={onClose}>
    <div className="form-stack"><div className="tg-share-code"><code>{invite.code}</code><IconButton label="复制邀请码" onClick={() => void copy(invite.code, "邀请码")}><Copy size={17}/></IconButton></div>
      {link ? <div className="tg-inline"><a className="tg-text-link" href={link} target="_blank" rel="noreferrer">在 Telegram 打开 <ExternalLink size={14}/></a><Button variant="ghost" onClick={() => void copy(link, "链接")}>复制链接</Button></div> : <small>Bot 未运行时，可先复制邀请码。</small>}
      <Field label="分享文案"><textarea readOnly rows={5} value={text}/></Field>
      <div className="dialog-actions"><Button onClick={() => void copy(text, "分享文案")}><Copy size={16}/>复制文案</Button></div>
    </div>
  </Dialog>;
}

export function CreateInviteDialog({ packages, users, referencesLoading, referencesError, onReloadReferences, target, initialPurpose = "register", packageID, onClose, onCreated }: {
  packages: PackageItem[]; users: UserItem[]; referencesLoading: boolean; referencesError: string; onReloadReferences: () => void;
  target?: string; initialPurpose?: InvitePurpose; packageID?: number; onClose: () => void; onCreated: (code: string, purpose: InvitePurpose) => void;
}) {
  const [form, setForm] = useState({
    purpose: initialPurpose, bind_username: target || "", package_id: packageID ? String(packageID) : "",
    max_uses: "1", expires_at: "", remark: "", duration_months: "0", allow_package_change: false,
  });
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const set = (fields: Partial<typeof form>) => setForm(current => ({ ...current, ...fields }));
  const isBind = form.purpose === "bind", isRenew = form.purpose === "renew";
  const ordinaryUsers = users.filter(item => item.role !== "admin" && item.is_active);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setWorking(true);
    try {
      const response = await api.post<RemoteActionResponse & { code?: string }>(tgPath + "/invites", {
        purpose: form.purpose,
        bind_username: form.purpose === "register" ? "" : form.bind_username,
        package_id: !isBind && form.package_id ? Number(form.package_id) : null,
        max_uses: form.bind_username ? 1 : Number(form.max_uses),
        expires_at: form.expires_at ? new Date(form.expires_at).toISOString() : "",
        remark: form.remark.trim(),
        duration_months: !isBind && form.package_id ? Number(form.duration_months) : 0,
        allow_package_change: isRenew && form.allow_package_change,
      });
      assertRemoteActionSucceeded(response, "创建邀请码失败");
      if (!response.code) throw new Error("服务器未返回邀请码");
      onCreated(response.code, form.purpose);
    } catch (reason) {
      setError(tgError(reason, "创建邀请码失败"));
    } finally {
      setWorking(false);
    }
  };
  return <Dialog title={target ? `为 ${target} 创建${tgPurposeLabels[initialPurpose]}码` : "创建邀请码"} onClose={onClose} dismissible={!working}>
    <form className="form-stack" onSubmit={submit}>
      {error && <ErrorState message={error}/>}
      {referencesError && <ErrorState message={referencesError} onRetry={onReloadReferences}/>}
      {!target && <div className="tg-purpose-picker" role="group" aria-label="邀请码用途">{Object.entries(tgPurposeLabels).map(([key, label]) =>
        <button key={key} type="button" aria-pressed={form.purpose === key} onClick={() => set({ purpose: key as InvitePurpose, bind_username: "", package_id: "", allow_package_change: false })}>{label}</button>)}</div>}
      {!target && (isBind || isRenew) && <Field label="指定账号"><select required={isBind} disabled={referencesLoading || (isBind && ordinaryUsers.length === 0)} value={form.bind_username} onChange={event => set({ bind_username: event.target.value })}>
        <option value="">{isBind ? ordinaryUsers.length ? "选择现有用户" : "没有可绑定的有效普通用户" : "任意已绑定的普通用户"}</option>
        {ordinaryUsers.map(item => <option key={item.username} value={item.username}>{userOptionLabel(item)}</option>)}
      </select></Field>}
      {!isBind && <div className="form-grid"><Field label={isRenew ? "续期套餐" : "注册套餐"}><select required={isRenew} disabled={referencesLoading} value={form.package_id} onChange={event => set({ package_id: event.target.value })}>
        <option value="">{isRenew ? "选择套餐" : "不分配套餐"}</option>{packages.map(item => <option key={item.id} value={item.id}>{packageOptionLabel(item)}</option>)}
      </select></Field><Field label="有效月数" hint="0 使用套餐周期"><input type="number" min="0" max="120" disabled={!form.package_id} value={form.duration_months} onChange={event => set({ duration_months: event.target.value })}/></Field></div>}
      {isRenew && <label className="tg-checkbox"><input type="checkbox" checked={form.allow_package_change} onChange={event => set({ allow_package_change: event.target.checked })}/>允许兑换时更换套餐</label>}
      <div className="form-grid"><Field label="最大使用次数"><input required type="number" min="1" max="10000" disabled={!!form.bind_username} value={form.bind_username ? "1" : form.max_uses} onChange={event => set({ max_uses: event.target.value })}/></Field>
        <Field label="过期时间" hint="留空表示长期有效"><input type="datetime-local" value={form.expires_at} onChange={event => set({ expires_at: event.target.value })}/></Field></div>
      <Field label="备注"><input maxLength={200} value={form.remark} onChange={event => set({ remark: event.target.value })} placeholder="用途或发放对象"/></Field>
      <div className="dialog-actions"><Button type="button" variant="secondary" onClick={onClose} disabled={working}>取消</Button><Button type="submit" disabled={working || referencesLoading}>{working ? <Spinner label="正在创建"/> : <><Plus size={16}/>创建邀请码</>}</Button></div>
    </form>
  </Dialog>;
}
