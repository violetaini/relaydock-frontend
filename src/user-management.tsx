import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowDown, ArrowLeftRight, ArrowUp, CalendarDays, CalendarPlus, ChevronDown, ChevronLeft, ChevronRight, Check, CheckCircle2, CircleAlert, Bot, Ellipsis, Layers3, Link2, Megaphone, Package, Pencil, Plus, RefreshCw, Search, Server, ShieldCheck, SlidersHorizontal, Trash2, UserRoundCheck, UserRoundX, Users, X } from "lucide-react";
import { AnnouncementManagement } from "./announcement-management";
import { api } from "./api";
import type { UsersScope } from "./home-navigation";
import { CreateUserDialog, UserSettingsDialog, type ManagedUser } from "./users-workbench";
import { TGConsole, UserTelegram } from "./tg-console";
import { Badge, Button, ConfirmDialog, Dialog, EmptyState, ErrorState, Field, IconButton, PageHeader, Spinner, Surface, formatBytes } from "./ui";
import "./user-management.css";
import { UserOverview, type OverviewData } from "./user-overview";
import { presentUserActivity, type UserActivityRecord } from "./user-activity";
import { UserManagementDashboard, UserManagementFilters, userSegmentLabels, type UserDashboardData, type UserSegment } from "./user-management-dashboard";
import { UserManagementOperations, UserSubscriptionDelivery } from "./user-management-tools";
import { UserQuickActionDialog, setUserStatus, type UserQuickAction } from "./user-quick-actions";

type Notify = (message: string, tone?: "success" | "error") => void;
type Kind = "node" | "server" | "subscription" | "package";
type ResourceKind = Kind | "forwarding";
type Option = { id: number; name: string; eligible?: boolean };
type Resource = Option & { kind: ResourceKind; source: string; expires_at?: string; state: string };
type User = ManagedUser & {
 telegram_bound?: boolean;
 created_at?: string;
 nearest_expiry?: string;
 resources?: Resource[];
 expiry?: { kind: ResourceKind; name: string; at: string; days: number; expired: boolean };
 service_state?: string;
 service_reason?: string;
 expired_package?: { name: string; at: string };
 quota_meter?: { used: number; limit: number; name: string };
 quota_notice?: { name: string; exhausted: boolean };
};
type Listing = { users: User[]; total: number; page: number; pages: number; matching_usernames: string[]; counts: { total: number; active: number }; filter_options: Partial<Record<Kind, Option[]>>; dashboard?: UserDashboardData };
type Filters = { tg: string; status: string; sort: string; order: "asc" | "desc"; from: string; to: string; node: number[]; server: number[]; subscription: number[]; package: number[] };
type ResourceUsage = Resource & { used: number; limit: number; reset: string; limit_note?: string; updated_at?: string; related: boolean; note?: string };
type Detail = { received_at?: number; overview?: OverviewData; user: User; resources: ResourceUsage[]; records: UserActivityRecord[]; as_of: string; usage_note: string };
type BatchResult = { username: string; status: string; error?: string; warnings?: string[] };
const labels: Record<ResourceKind, string> = { node: "节点", server: "服务器", subscription: "订阅", package: "套餐", forwarding: "转发" };
const icons = { node: ShieldCheck, server: Server, subscription: Link2, package: Package, forwarding: ArrowLeftRight };
const initialFilters: Filters = { tg: "all", status: "all", sort: "created", order: "desc", from: "", to: "", node: [], server: [], subscription: [], package: [] };
const expirySort = { sort: "expiry", order: "asc" } as const;
type ExpiryFilter = "all" | "dated" | "due" | "expired";
const defaultSortOrder = (sort: string): "asc" | "desc" => (sort === "name" || sort === "expiry" ? "asc" : "desc");
const emptyListing: Listing = { users: [], total: 0, page: 1, pages: 1, matching_usernames: [], counts: { total: 0, active: 0 }, filter_options: {} };
const kinds: Kind[] = ["package", "server", "subscription", "node"];
function message(reason: unknown) { return reason instanceof Error ? reason.message : "操作失败，请重试"; }
function date(value?: string) { if (!value) return "未设置"; const v = new Date(value); return Number.isFinite(v.getTime()) ? v.toLocaleDateString("zh-CN") : "未设置"; }
function source(value: string) { return value === "package" ? "套餐授权" : value === "server" ? "服务器授权" : "直接授权"; }
function state(value: string) { return ({ invalid: "来源失效", expired: "已到期", user_disabled: "账号停用", scheduled: "尚未生效", quota_exceeded: "额度已用尽", active: "已生效", authorized: "已授权", inactive: "已暂停", unknown: "待确认", over_limit: "额度已用尽", suspended: "已暂停" } as Record<string, string>)[value] || "待同步"; }
const serviceLabels: Record<string, string> = {
 authorized: "服务已授权", paused: "服务暂停", exhausted: "额度已用尽",
 sync_issue: "下发异常", pending: "待下发", expired: "授权已到期", unassigned: "尚未授权",
};
function serviceTone(value?: string): "good" | "warn" | "bad" | "info" | "neutral" {
 if (value === "authorized") return "info";
 if (value === "expired" || value === "pending") return "warn";
 if (value === "exhausted" || value === "sync_issue") return "bad";
 return "neutral";
}
function deadline(user: User) { return user.nearest_expiry || user.package_end_date; }

function initialUserSegment(value: string | null): UserSegment {
 return value && Object.hasOwn(userSegmentLabels, value) ? value as UserSegment : "all";
}

export function UserManagementPage({ notify, initialScope = "all", initialSegment = null, focusUsername = "", focusTelegram = false, initialTG = "all", inviteCode = "" }: { notify: Notify; initialScope?: UsersScope; initialSegment?: string | null; focusUsername?: string; focusTelegram?: boolean; initialTG?: string; inviteCode?: string }) {
 const [listing, setListing] = useState<Listing>(emptyListing);
 const [loading, setLoading] = useState(true), [error, setError] = useState("");
 const [query, setQuery] = useState(focusUsername), [search, setSearch] = useState(focusUsername);
 const [scope, setScope] = useState(initialScope), [filters, setFilters] = useState<Filters>(() => initialScope === "renewal" || initialSegment === "renewal" ? { ...initialFilters, ...expirySort, tg: initialTG } : { ...initialFilters, tg: initialTG }), [advanced, setAdvanced] = useState(false), [page, setPage] = useState(1);
 const showDirectory = scope === "all" || scope === "renewal";
 const [segment, setSegment] = useState<UserSegment>(() => initialUserSegment(initialSegment));
 const [selected, setSelected] = useState<string[]>([]), [batch, setBatch] = useState(false);
 const [quickAction, setQuickAction] = useState<{ action: UserQuickAction; usernames: string[]; targetName?: string } | null>(null);
 const [create, setCreate] = useState(false), [settings, setSettings] = useState<User | null>(null), [detail, setDetail] = useState<User | null>(null), [pendingDelete, setPendingDelete] = useState<User | null>(null), [working, setWorking] = useState("");
 const [showOperations, setShowOperations] = useState(false);
 const [delivery, setDelivery] = useState<User | null>(null);
 const requestSerial = useRef(0);
 const requestedScope = useRef(initialScope);
 const requestedSegment = useRef(initialSegment);
 const openedFocus = useRef("");
 const [telegramDetail, setTelegramDetail] = useState(false);
 const directoryRef = useRef<HTMLDivElement>(null);
 useEffect(() => {
  if (search === query) return;
  const timer = setTimeout(() => { setSearch(query); setPage(1); setSelected([]); }, 250);
  return () => clearTimeout(timer);
 }, [query, search]);
 useEffect(() => {
  if (requestedScope.current === initialScope) return;
  requestedScope.current = initialScope;
  setScope(initialScope); setShowOperations(false); setDetail(null); setSegment("all"); setPage(1); setSelected([]);
  if (initialScope === "renewal") setFilters(current => ({ ...current, ...expirySort }));
 }, [initialScope]);
 useEffect(() => {
  if (requestedSegment.current === initialSegment) return;
  requestedSegment.current = initialSegment;
  setSegment(initialUserSegment(initialSegment)); setPage(1); setSelected([]);
  if (initialSegment === "renewal") setFilters(current => ({ ...current, ...expirySort }));
 }, [initialSegment]);
 useEffect(() => {
  openedFocus.current = "";
  setFilters(current => ({ ...(focusUsername ? initialFilters : current), tg: initialTG }));
  if (focusUsername) { setSegment("all"); setShowOperations(false); }
  setQuery(focusUsername); setSearch(focusUsername); setPage(1);
 }, [focusUsername, focusTelegram, initialTG]);
 useEffect(() => {
  if (!focusUsername || search !== focusUsername || loading || openedFocus.current === focusUsername) return;
  const target = listing.users.find(user => user.username === focusUsername);
  if (target) { openedFocus.current = focusUsername; setTelegramDetail(focusTelegram); setDetail(target); }
 }, [focusUsername, focusTelegram, search, loading, listing.users]);
 const load = useCallback(async () => {
  const serial = ++requestSerial.current; setLoading(true); setError("");
  const params = new URLSearchParams({ page: String(page), size: "25", sort: filters.sort, order: filters.order });
  if (search.trim()) params.set("q", search.trim()); if (scope === "renewal") params.set("view", "renewal");
  if (segment !== "all") params.set("segment", segment);
  for (const name of ["status", "from", "to", "tg"] as const) if (filters[name] && filters[name] !== "all") params.set(name, filters[name]);
  for (const kind of kinds) if (filters[kind].length) params.set(kind, filters[kind].join(","));
  try { const data = await api.get<Listing>(`/api/admin/users/management?${params}`); if (serial !== requestSerial.current) return;
   setListing({ ...emptyListing, ...data, users: (data.users || []).filter(user => user.role !== "admin") }); return data;
  } catch (reason) { if (serial === requestSerial.current) setError(message(reason)); }
  finally { if (serial === requestSerial.current) setLoading(false); }
 }, [page, scope, filters, search, segment]);
 useEffect(() => { if (showDirectory) void load(); else { requestSerial.current++; setLoading(false); } return () => { requestSerial.current++; }; }, [showDirectory, load]);
 const updateFilters = (values: Partial<Filters>) => {
  setFilters(current => ({ ...current, ...values }));
  setPage(1);
  if (Object.keys(values).some(key => key !== "sort" && key !== "order")) setSelected([]);
 };
 const setScopeAndHash = (value: UsersScope) => {
  requestedScope.current = value;
  setScope(value);
  location.hash = `/users${value === "all" ? "" : `?view=${value}`}`;
 };
 const resetCriteria = () => {
  setFilters(current => ({ ...initialFilters, sort: current.sort, order: current.order }));
  setQuery("");
  setSearch("");
  setSegment("all");
  setPage(1);
  setSelected([]);
 };
 const clearCriteria = () => {
  resetCriteria();
  if (scope === "renewal") setScopeAndHash("all");
 };
 const expiryFilter: ExpiryFilter = scope === "renewal" ? "dated" : segment === "due" || segment === "expired" ? segment : "all";
 const filterByExpiry = (value: ExpiryFilter) => {
  if (value === "dated") setScopeAndHash("renewal");
  else if (scope === "renewal") setScopeAndHash("all");
  setSegment(value === "dated" ? "all" : value);
  if (value !== "all") setFilters(current => ({ ...current, ...expirySort }));
  setPage(1);
  setSelected([]);
 };
 const openSegment = (value: UserSegment) => {
  if (scope === "renewal") setScopeAndHash("all");
  setSegment(value);
  setPage(1);
  setSelected([]);
  if (value === "renewal" || value === "due" || value === "expired") setFilters(current => ({ ...current, ...expirySort }));
 };
 const filterFromDashboard = (value: UserSegment) => {
  openSegment(value);
  directoryRef.current?.focus({ preventScroll: true });
  directoryRef.current?.scrollIntoView?.({ block: "start" });
 };
 const filterTags = kinds.flatMap(kind => filters[kind].map(id => ({
  key: `${kind}-${id}`,
  label: `${labels[kind]} · ${listing.filter_options[kind]?.find(option => option.id === id)?.name || `#${id}`}`,
  remove: () => updateFilters({ [kind]: filters[kind].filter(value => value !== id) }),
 })));
 if (filters.from || filters.to) filterTags.push({ key: "dates", label: `注册日期 · ${filters.from || "不限"} 至 ${filters.to || "不限"}`, remove: () => updateFilters({ from: "", to: "" }) });
 if (filters.tg !== "all") filterTags.push({ key: "tg", label: filters.tg === "bound" ? "已绑定 Telegram" : "未绑定 Telegram", remove: () => updateFilters({ tg: "all" }) });
 if (filters.status !== "all") filterTags.push({ key: "status", label: filters.status === "active" ? "已启用" : "已停用", remove: () => updateFilters({ status: "all" }) });
 if (scope === "renewal") filterTags.unshift({ key: "expiry", label: "有到期日期", remove: () => filterByExpiry("all") });
 if (segment !== "all") filterTags.unshift({ key: "segment", label: userSegmentLabels[segment], remove: () => { setSegment("all"); setPage(1); setSelected([]); } });
 const toggleSelection = (name: string) => setSelected(current => current.includes(name) ? current.filter(v => v !== name) : current.length < 200 ? [...current, name] : current);
 const allPage = listing.users.length > 0 && listing.users.every(user => selected.includes(user.username));
 const togglePage = () => setSelected(current => allPage ? current.filter(name => !listing.users.some(u => u.username === name)) : [...new Set([...current, ...listing.users.map(u => u.username)])].slice(0, 200));
 const afterMutation = async (text: string, tone?: "success" | "error") => { if (tone) notify(text, tone); else notify(text); return await load(); };
 const toggleStatus = async (user: User) => {
  setWorking(user.username); try { const result = await setUserStatus(user.username, !user.is_active); await afterMutation(result.message, result.state === "updated" ? undefined : "error"); setSettings(null); }
  catch (reason) { notify(message(reason), "error"); } finally { setWorking(""); }
 };
 const remove = async () => { if (!pendingDelete) return; setWorking(pendingDelete.username); try { await api.post("/api/admin/users/delete", { username: pendingDelete.username }); setSelected(current => current.filter(v => v !== pendingDelete.username)); setPendingDelete(null); await afterMutation("用户已删除"); } catch (reason) { notify(message(reason), "error"); } finally { setWorking(""); } };
 const segmentOptions: UserSegment[] = segment === "renewal" || segment === "due" || segment === "expired" ? ["renewal", "due", "expired"]
  : segment === "restricted" || segment === "exhausted" || segment === "sync_issues" ? ["restricted", "exhausted", "sync_issues"] : [];
 const switchSegment = (value: UserSegment) => {
  setSegment(value); setPage(1); setSelected([]);
 };
 const openSection = (next: UsersScope) => {
  if (scope === next && !showOperations) return;
  resetCriteria();
  setShowOperations(false);
  setDetail(null);
  setScopeAndHash(next);
 };
 return <>
  <div className="um-page-head"><PageHeader title="用户管理"
   actions={<>
    {showDirectory && <>
     <Button variant="secondary" onClick={() => setShowOperations(value => !value)}>{showOperations ? "返回用户列表" : "操作记录"}</Button>
     <IconButton label="刷新用户" onClick={() => void load()} disabled={loading}><RefreshCw size={18}/></IconButton>
     <Button onClick={() => setCreate(true)}><Plus size={17}/>新建用户</Button>
    </>}
   </>}/></div>
  <div className="tg-main-nav" role="tablist" aria-label="用户管理">
    <button type="button" role="tab" aria-selected={showDirectory} onClick={() => { if (!showDirectory || showOperations) openSection("all"); }}><Users size={17}/>用户列表</button>
    <button type="button" role="tab" aria-selected={scope === "invites"} onClick={() => openSection("invites")}><Bot size={17}/>TG 控制台</button>
    <button type="button" role="tab" aria-selected={scope === "announcements"} onClick={() => openSection("announcements")}><Megaphone size={17}/>公告管理</button>
  </div>
  {scope === "announcements" ? <AnnouncementManagement notify={notify}/> : scope === "invites" ? <TGConsole notify={notify} focusCode={inviteCode}/> : showOperations ? <UserManagementOperations/> : <>
   <UserManagementDashboard data={listing.dashboard} counts={listing === emptyListing ? undefined : listing.counts}
    loading={loading} onSegment={filterFromDashboard}/>
   <div className="um-directory-anchor" ref={directoryRef} tabIndex={-1} role="region" aria-label="用户列表">
   <Surface className="table-surface users-table-surface um-list um-directory">
    <div className="um-directory-overview">
     <UserManagementFilters data={listing.dashboard} counts={listing === emptyListing ? undefined : listing.counts}
      segment={scope === "renewal" && segment === "all" ? undefined : segment} onSegment={openSegment}/>
     <div className="um-directory-meta">
      {!loading && listing.users.length > 0 && <label className="um-mobile-select">
       <input type="checkbox" checked={allPage} onChange={togglePage}/>全选本页
      </label>}
      <span className="um-directory-count" aria-live="polite">{search || filterTags.length ? loading ? "正在筛选…" : `${listing.total} 位匹配用户` : listing === emptyListing ? "" : `${listing.total} 位用户 · ${listing.counts.active} 位启用`}</span>
     </div>
    </div>
    <div className="um-directory-controls">
     <div className="um-toolbar">
      <div className="search-box um-search"><Search size={17}/><input aria-label="搜索用户" placeholder="搜索姓名、账号或邮箱" value={query} onChange={e => setQuery(e.target.value)}/>
       {query && <IconButton label="清空搜索" onClick={() => setQuery("")}><X size={14}/></IconButton>}
      </div>
      <div className="um-toolbar-controls">
       <div className="um-toolbar-select">
        <select aria-label="账号状态" value={filters.status} onChange={event => updateFilters({ status: event.target.value })}>
         <option value="all">全部状态</option><option value="active">已启用</option><option value="disabled">已停用</option>
        </select>
        <ChevronDown size={14} aria-hidden="true"/>
       </div>
       <div className="um-toolbar-select">
        <select aria-label="授权到期筛选" value={expiryFilter} onChange={event => filterByExpiry(event.target.value as ExpiryFilter)}>
         <option value="all">全部到期状态</option><option value="dated">有到期日期</option><option value="due">7 天内到期</option><option value="expired">授权已到期</option>
        </select>
        <ChevronDown size={14} aria-hidden="true"/>
       </div>
       <MultiFilter label="套餐" options={listing.filter_options.package || []} values={filters.package} onChange={values => updateFilters({ package: values })}/>
       <Button variant="secondary" aria-expanded={advanced} onClick={() => setAdvanced(value => !value)}><SlidersHorizontal size={16}/>筛选</Button>
       <div className="um-sort-controls">
        <select aria-label="用户排序" value={filters.sort}
         onChange={e => updateFilters({ sort: e.target.value, order: defaultSortOrder(e.target.value) })}>
         <option value="created">注册时间</option><option value="name">用户姓名</option><option value="traffic">计费用量</option><option value="expiry">授权到期</option>
        </select>
        <button type="button" className="um-sort-order-btn" aria-label={filters.order === "asc" ? "当前正序，点击切换为倒序" : "当前倒序，点击切换为正序"}
         onClick={() => updateFilters({ order: filters.order === "asc" ? "desc" : "asc" })}>
         {filters.order === "asc" ? <><ArrowUp size={13}/>正序</> : <><ArrowDown size={13}/>倒序</>}
        </button>
       </div>
      </div>
     </div>
     {segmentOptions.length > 0 && <div className="um-segment-options" role="group" aria-label="快捷筛选">
      {segmentOptions.map(value => <button type="button" key={value} aria-pressed={segment === value}
        onClick={() => switchSegment(value)}>{value === "renewal" ? "全部待续期" : value === "restricted" ? "全部受限" : userSegmentLabels[value]}</button>)}
     </div>}
     {advanced && <Surface className="um-filters">
      <div className="um-filters-top"><strong>更多筛选</strong><button type="button" className="um-text-button" onClick={clearCriteria}>清空条件</button></div>
      <div className="um-filter-grid">
       <Field label="注册开始日期"><input type="date" value={filters.from} max={filters.to || undefined} onChange={e => updateFilters({ from: e.target.value })}/></Field>
       <Field label="注册结束日期"><input type="date" value={filters.to} min={filters.from || undefined} onChange={e => updateFilters({ to: e.target.value })}/></Field>
       <Field label="Telegram 绑定"><select aria-label="Telegram 绑定" value={filters.tg} onChange={event => updateFilters({ tg: event.target.value })}>
        <option value="all">全部 TG 状态</option><option value="bound">已绑定 TG</option><option value="unbound">未绑定 TG</option>
       </select></Field>
      </div>
      <div className="um-filter-grid um-resource-filters">{kinds.filter(kind => kind !== "package").map(kind =>
       <MultiFilter key={kind} label={labels[kind]} options={listing.filter_options[kind] || []} values={filters[kind]} onChange={values => updateFilters({ [kind]: values })}/>)}
      </div>
      <small className="um-muted">同类条件满足任意一项，不同类型需同时满足。包含套餐内授权。</small>
     </Surface>}
     {filterTags.length > 0 && <div className="um-filter-tags" aria-label="已应用筛选">
      {filterTags.map(tag => <button type="button" key={tag.key} onClick={tag.remove} aria-label={`移除筛选 ${tag.label}`}><span>{tag.label}</span><X size={13} aria-hidden="true"/></button>)}
      <button type="button" className="um-text-button" onClick={clearCriteria}>清空筛选</button>
     </div>}
     {selected.length > 0 && <div className="um-selection-bar">
      <span><button type="button" className="um-selection-clear" aria-label="取消选择" title="取消选择" onClick={() => setSelected([])}><CheckCircle2 size={17}/></button>已选 <strong>{selected.length}</strong> 位用户</span>
      <div>
       {!loading && listing.total > listing.users.length && listing.matching_usernames.length === listing.total && listing.total <= 200 &&
        <button type="button" className="um-text-button" onClick={() => setSelected(listing.matching_usernames)}>选择全部 {listing.total} 个结果</button>}
       <Button variant="secondary" disabled={loading || !!working} onClick={() => setQuickAction({ action: "enable", usernames: selected })}><UserRoundCheck size={16}/>批量启用</Button>
       <Button variant="secondary" disabled={loading || !!working} onClick={() => setQuickAction({ action: "disable", usernames: selected })}><UserRoundX size={16}/>批量停用</Button>
       <Button variant="secondary" disabled={loading || !!working} onClick={() => setQuickAction({ action: "renew", usernames: selected })}><CalendarPlus size={16}/>批量续期</Button>
       <Button onClick={() => setBatch(true)} disabled={loading}><ShieldCheck size={16}/>批量授权</Button>
      </div>
     </div>}
    </div>
    {error ? <ErrorState message={error} onRetry={() => void load()}/> : loading ? <div className="center-state"><Spinner label="正在加载用户"/></div> : listing.users.length === 0 ?
      <EmptyState icon={<Users size={24}/>}
       title={listing.counts.total ? "没有匹配的用户" : "暂无普通用户"}
       description={listing.counts.total ? undefined : "添加用户后，在此管理授权与用量。"}
       action={listing.counts.total ? search || filterTags.length ? <Button variant="secondary" onClick={clearCriteria}>清空筛选</Button> : undefined : <Button onClick={() => setCreate(true)}>新建用户</Button>}/> :
      <div className="table-wrap um-table-wrap"><table aria-label="普通用户">
       <thead><tr>
        <th className="user-select-cell"><input type="checkbox" aria-label="选择本页用户" checked={allPage} onChange={togglePage}/></th>
        <UserSortColumn label="用户" field="name" filters={filters} onSort={updateFilters}/>
        <th scope="col">套餐与授权</th>
        <UserSortColumn label="计费用量" field="traffic" filters={filters} onSort={updateFilters}/>
        <UserSortColumn label="授权到期" field="expiry" filters={filters} onSort={updateFilters}/>
        <th scope="col">账号与服务</th><th scope="col" className="um-actions-column">操作</th>
       </tr></thead>
       <tbody>{listing.users.map(user => <UserListRow key={user.username} user={user} selected={selected.includes(user.username)}
        selectionFull={selected.length >= 200} working={working === user.username}
        onQuickAction={action => setQuickAction({ action, usernames: [user.username], targetName: user.nickname || user.username })}
        onSelect={() => toggleSelection(user.username)} onDetail={() => { setTelegramDetail(false); setDetail(user); }} onTelegram={() => { setTelegramDetail(true); setDetail(user); }} onSettings={() => setSettings(user)}
        onAuthorize={() => { setSelected([user.username]); setBatch(true); }}
        onDelivery={() => setDelivery(user)} onDelete={() => setPendingDelete(user)}/>)}</tbody>
      </table></div>
     }
     {(listing.pages > 1 || selected.length > 0) && <div className="um-pagination">
      <span>共 {listing.total} 位普通用户{selected.length ? ` · 已选 ${selected.length} 位` : ""}</span>
      {listing.pages > 1 && <div>
       <IconButton label="上一页" disabled={loading || listing.page <= 1} onClick={() => setPage(listing.page - 1)}><ChevronLeft size={16}/></IconButton>
       <span>{listing.page} / {listing.pages}</span>
       <IconButton label="下一页" disabled={loading || listing.page >= listing.pages} onClick={() => setPage(listing.page + 1)}><ChevronRight size={16}/></IconButton>
      </div>}
     </div>}
   </Surface>
   </div>
  </>}
  {delivery && <UserSubscriptionDelivery username={delivery.username} name={delivery.nickname || delivery.username}
    onClose={() => setDelivery(null)} onCopy={() => notify("订阅链接已复制")}/>}
  {create && <CreateUserDialog notify={notify} onClose={() => setCreate(false)} onComplete={async text => { setCreate(false); await afterMutation(text); }}/ >}
  {settings && <UserSettingsDialog user={settings} notify={notify} working={working === settings.username} onClose={() => setSettings(null)} onComplete={async (text, tone) => { const refreshed = await afterMutation(text, tone); setSettings(current => refreshed?.users.find(user => user.username === current?.username) || current); }} onToggleStatus={() => toggleStatus(settings)} onDelete={() => { setPendingDelete(settings); setSettings(null); }}/ >}
  {detail && <UserDetail key={detail.username} notify={notify} initialTelegram={telegramDetail} onBindingChange={() => void load()} user={detail} onClose={() => setDetail(null)} onSettings={(latestUser) => { setSettings(latestUser || detail); setDetail(null); }} onAuthorize={() => { setSelected([detail.username]); setDetail(null); setBatch(true); }}/ >}
  {batch && <UserBatchDialog usernames={selected} onClose={() => setBatch(false)} onComplete={async failed => { setBatch(false); await load(); setSelected(failed); }}/ >}
  {quickAction && <UserQuickActionDialog {...quickAction} onClose={() => setQuickAction(null)} onApplied={async () => {
   setSelected(current => current.filter(name => !quickAction.usernames.includes(name)));
   await load();
  }}/>}
  {pendingDelete && <ConfirmDialog title="删除用户" description={`确认删除 ${pendingDelete.username}？节点凭据、授权和登录数据都会清理，无法撤销。`} confirmLabel="确认删除" working={working === pendingDelete.username} onCancel={() => setPendingDelete(null)} onConfirm={() => void remove()}/ >}
 </>;
}

function UserSortColumn({ label, field, filters, onSort }: {
 label: string; field: string; filters: Filters; onSort: (values: Partial<Filters>) => void;
}) {
 const active = filters.sort === field;
 const order = filters.order;
 return <th scope="col" aria-sort={active ? order === "asc" ? "ascending" : "descending" : undefined}>
  <button type="button" className="um-column-sort"
   onClick={() => onSort({ sort: field, order: active ? order === "asc" ? "desc" : "asc" : defaultSortOrder(field) })}>
   {label}{active && (order === "asc" ? <ArrowUp size={13} aria-hidden="true"/> : <ArrowDown size={13} aria-hidden="true"/>)}
  </button>
 </th>;
}

function UserListRow({ user, selected, selectionFull, working, onQuickAction, onSelect, onDetail, onTelegram, onSettings, onAuthorize, onDelivery, onDelete }: {
 user: User; selected: boolean; selectionFull: boolean; working: boolean;
 onQuickAction: (action: UserQuickAction) => void;
 onSelect: () => void; onDetail: () => void; onTelegram: () => void; onSettings: () => void; onAuthorize: () => void;
 onDelivery: () => void; onDelete: () => void;
}) {
 const displayName = user.nickname || user.username;
 const account = displayName === user.username ? user.email : [`@${user.username}`, user.email].filter(Boolean).join(" · ");
 const resourceChips = (["server", "node", "subscription", "forwarding"] as ResourceKind[]).flatMap(kind => {
  const count = new Set((user.resources || []).filter(item => item.kind === kind).map(item => item.id)).size;
  return count ? [`${count} ${labels[kind]}`] : [];
 });
 const expiry = user.expiry?.at || deadline(user);
 const expired = user.expiry?.expired ?? (!!expiry && new Date(expiry).getTime() <= Date.now());
 const expiresSoon = user.expiry && !expired && user.expiry.days <= 7;
 const meter = user.quota_meter;
 const usedPercent = meter && meter.limit > 0 ? Math.min(100, Math.round(meter.used / meter.limit * 100)) : 0;
 const notice = user.quota_notice;
 const actions = useRef<HTMLDetailsElement>(null);
 const menuSummaryRef = useRef<HTMLElement>(null);
 const menuItemsRef = useRef<HTMLDivElement>(null);
 const [menuOpen, setMenuOpen] = useState(false);
 const [menuStyle, setMenuStyle] = useState<CSSProperties | undefined>(undefined);
 useEffect(() => {
  if (!menuOpen) {
   setMenuStyle(undefined);
   return;
  }
  const updateMenuPosition = () => {
   const trigger = menuSummaryRef.current;
   const menu = menuItemsRef.current;
   if (!trigger || !menu) return;
   const rect = trigger.getBoundingClientRect();
   if (rect.width === 0 && rect.height === 0) return;
   const menuHeight = menu.offsetHeight || 200;
   const right = Math.max(8, window.innerWidth - rect.right);
   const spaceBelow = window.innerHeight - rect.bottom;
   const openUp = spaceBelow < menuHeight + 12 && rect.top > menuHeight + 12;
   setMenuStyle(openUp
    ? { position: "fixed", right, bottom: window.innerHeight - rect.top + 6, top: "auto", zIndex: 60 }
    : { position: "fixed", right, top: rect.bottom + 6, bottom: "auto", zIndex: 60 });
  };
  updateMenuPosition();
  const closeOutside = (event: PointerEvent) => {
   if (actions.current && !actions.current.contains(event.target as Node)) actions.current.open = false;
  };
  const closeOnScroll = () => {
   if (actions.current) actions.current.open = false;
  };
  document.addEventListener("pointerdown", closeOutside);
  window.addEventListener("scroll", closeOnScroll, true);
  window.addEventListener("resize", updateMenuPosition);
  return () => {
   document.removeEventListener("pointerdown", closeOutside);
   window.removeEventListener("scroll", closeOnScroll, true);
   window.removeEventListener("resize", updateMenuPosition);
  };
 }, [menuOpen]);
 const runAction = (action: () => void) => {
  if (actions.current) actions.current.open = false;
  action();
 };
 return <tr className={selected ? "um-row-selected" : ""}>
  <td className="user-select-cell" data-label="选择"><input type="checkbox" aria-label={`选择用户 ${user.username}`} checked={selected}
   onChange={onSelect} disabled={!selected && selectionFull}/></td>
  <td data-label="用户"><button type="button" className="um-identity" onClick={onDetail}>
   <span className="um-avatar" aria-hidden="true">{Array.from(displayName)[0]?.toUpperCase()}</span>
   <span><strong className="tg-inline">{displayName}{user.telegram_bound && <Badge tone="info" title="已绑定 Telegram"><Bot size={13}/>TG</Badge>}</strong>{account && <small title={account}>{account}</small>}</span>
  </button>{user.remark && <small className="um-row-remark" title={user.remark}>{user.remark}</small>}</td>
  <td data-label="套餐与授权"><button type="button" className="um-grant-summary" onClick={onDetail}>
   <span className={`um-grant-name ${user.package_id ? "is-package" : ""}`}>
    {user.package_id ? <Package size={15} aria-hidden="true"/> : resourceChips.length ? <ShieldCheck size={15} aria-hidden="true"/> : null}
    {user.package_id ? user.package_name || `套餐 #${user.package_id}` : user.expired_package ? user.expired_package.name : resourceChips.length ? "独立授权" : "尚未授权"}
   </span>
   {resourceChips.length > 0 && <small>{resourceChips.join(" · ")}</small>}
  </button></td>
  <td data-label="计费用量"><button type="button" className="um-usage-button" onClick={onDetail}>
   <strong>{formatBytes(user.traffic_used || 0)}</strong>
   {meter && <>
    <small title={meter.name}>{meter.name} · {formatBytes(meter.used)} / {formatBytes(meter.limit)}</small>
    <span className={`um-progress um-list-progress ${usedPercent >= 100 ? "is-full" : ""}`} role="progressbar"
      aria-label={`${displayName} ${meter.name}使用率`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={usedPercent}>
     <span style={{ width: `${usedPercent}%` }}/>
    </span>
    <small className={notice ? `um-list-notice ${notice.exhausted ? "is-exhausted" : ""}` : undefined}>
     {notice?.exhausted ? "额度已用尽" : `剩余 ${formatBytes(Math.max(0, meter.limit - meter.used))}`}
     {notice && !notice.exhausted && " · 接近上限"}
    </small>
   </>}
  </button></td>
  <td data-label="授权到期"><div className={`um-list-expiry ${expired ? "is-expired" : expiresSoon ? "is-soon" : ""}`}>
   <strong>{expiry ? date(expiry) : "—"}</strong>
   {user.expiry ? <small title={user.expiry.name}>{expired ? "已到期" : expiresSoon ? `${user.expiry.days} 天后到期` : labels[user.expiry.kind]}
    {(expired || expiresSoon) && ` · ${labels[user.expiry.kind]}`}{user.expiry.name && ` · ${user.expiry.name}`}</small> :
    expiry ? <small>{expired ? "已到期" : "设有到期日期"}</small> : <small>无到期日期</small>}
  </div></td>
  <td data-label="账号与服务"><div className="um-list-service">
   <div className="um-list-service-badges">
    <Badge tone={user.is_active ? "good" : "neutral"}>{user.is_active ? "已启用" : "已停用"}</Badge>
    {user.service_state && <Badge tone={serviceTone(user.service_state)}>{serviceLabels[user.service_state] || user.service_state}</Badge>}
   </div>
   {user.service_reason && <small className={`um-service-reason um-service-${user.service_state || "neutral"}`} title={user.service_reason}>
    {user.service_reason}
   </small>}
  </div></td>
  <td data-label="操作" className="um-actions-column"><div className="um-row-actions">
    {(!!user.package_id || !!user.expired_package || (user.resources ?? []).some(item => item.expires_at && item.source !== "package" && item.kind !== "subscription")) && <button type="button" className="um-row-quick um-row-quick-renew" disabled={working} onClick={() => onQuickAction("renew")}
     aria-label={`为 ${displayName} 续期`}>续期</button>}
    <button type="button" className="um-row-quick" disabled={working} onClick={() => onQuickAction(user.is_active ? "disable" : "enable")}
     aria-label={`${user.is_active ? "停用" : "启用"} ${displayName}`}>{user.is_active ? "停用" : "启用"}</button>
   <button type="button" className="um-text-button" onClick={onDetail} aria-label={`查看 ${displayName} 详情`}>详情</button>
   <details className="um-row-menu" ref={actions} onToggle={event => setMenuOpen(event.currentTarget.open)} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
   }} onKeyDown={event => {
    if (event.key === "Escape") {
     event.currentTarget.open = false;
     event.currentTarget.querySelector("summary")?.focus();
    }
   }}>
    <summary ref={menuSummaryRef} aria-label={`${displayName} 的更多操作`}><Ellipsis size={18} aria-hidden="true"/></summary>
    <div ref={menuItemsRef} className="um-row-menu-items" style={menuStyle}>
     <button type="button" onClick={() => runAction(onSettings)}><Pencil size={15}/>账号设置</button>
     <button type="button" onClick={() => runAction(onAuthorize)}><ShieldCheck size={15}/>管理授权</button>
     <button type="button" onClick={() => runAction(onTelegram)}><Bot size={15}/>Telegram</button>
     <button type="button" onClick={() => runAction(onDelivery)} disabled={!user.is_active}><Link2 size={15}/>查看用户订阅</button>
     <button type="button" className="is-danger" onClick={() => runAction(onDelete)} disabled={working}><Trash2 size={15}/>删除用户</button>
    </div>
   </details>
  </div></td>
 </tr>;
}

function MultiFilter({ label, options, values, onChange }: { label: string; options: Option[]; values: number[]; onChange: (values: number[]) => void }) {
 const [search, setSearch] = useState("");
 return <details className="um-multi"><summary>{label}<span>{values.length ? `已选 ${values.length}` : "全部"}</span><ChevronRight size={14}/></summary><div className="um-multi-menu"><input aria-label={`搜索${label}`} placeholder={`搜索${label}`} value={search} onChange={e => setSearch(e.target.value)}/><div>{options.filter(v => v.name.toLowerCase().includes(search.toLowerCase())).map(v => <label key={v.id}><input type="checkbox" checked={values.includes(v.id)} onChange={() => onChange(values.includes(v.id) ? values.filter(id => id !== v.id) : [...values, v.id])}/>{v.name}</label>)}{!options.length && <small>暂无可筛选的{label}</small>}</div>{values.length > 0 && <button className="um-text-button" onClick={() => onChange([])}>清空已选</button>}</div></details>;
}

function UserDetail({ user, onClose, onSettings, onAuthorize, notify, initialTelegram, onBindingChange }: { user: User; onClose: () => void; onSettings: (latestUser?: User) => void; onAuthorize: () => void; notify: Notify; initialTelegram: boolean; onBindingChange: () => void }) {
 const [tab, setTab] = useState(initialTelegram ? "telegram" : "overview"), [data, setData] = useState<Detail | null>(null), [error, setError] = useState(""), [attempt, setAttempt] = useState(0), [kind, setKind] = useState("all");
 useEffect(() => {
  const controller = new AbortController(); let canceled = false, inFlight = false;
  setError(""); setData(null);
  const refresh = async () => {
   if (inFlight) return; inFlight = true; setData(current => current ? {...current} : current);
   try { const next = await api.get<Detail>(`/api/admin/users/${encodeURIComponent(user.username)}/management`, { signal: controller.signal, skipCache: true }); if (!canceled) { setData({...next,received_at:Date.now()}); setError(""); } }
   catch (reason) { if (!canceled) setError(message(reason)); }
   finally { inFlight = false; }
  };
  void refresh(); const whenVisible = () => {if(!document.hidden)void refresh();};const timer = window.setInterval(whenVisible,15_000);document.addEventListener("visibilitychange",whenVisible);
  return () => { canceled = true; controller.abort(); window.clearInterval(timer);document.removeEventListener("visibilitychange",whenVisible); };
 }, [user.username, attempt]);
 const resources = data?.resources || [];const shownUser = data?.user || user;
 const displayName = shownUser.nickname || shownUser.username;
 const identity = [shownUser.nickname && shownUser.nickname !== shownUser.username ? `@${shownUser.username}` : "", shownUser.email || "未设置邮箱"].filter(Boolean).join(" · ");
 const activity = presentUserActivity(data?.records || []);
 return <Dialog title={displayName} description={identity} headerIcon={<span className="um-detail-avatar" aria-hidden="true">{Array.from(displayName)[0]?.toUpperCase()}</span>} headerMeta={<><Badge tone={shownUser.is_active ? "good" : "neutral"}>{shownUser.is_active ? "已启用" : "已停用"}</Badge><span className="um-detail-registered">注册于 {date(shownUser.created_at)}</span></>} onClose={onClose} extraWide><div className="um-detail"><div className="um-detail-toolbar"><div className="um-detail-tabs" role="tablist">{[["overview", "概览"], ["resources", "授权资源"], ["traffic", "流量明细"], ["records", "操作记录"], ["telegram", "Telegram"]].map(([value, label]) => <button key={value} role="tab" aria-selected={tab === value} className={tab === value ? "is-active" : ""} onClick={() => {setTab(value);if(value === "resources" || value === "traffic")setKind("all");}}>{label}</button>)}</div><div className="um-detail-actions"><IconButton label="刷新用户详情" onClick={() => setAttempt(v => v + 1)}><RefreshCw size={16}/></IconButton><Button variant="secondary" onClick={() => onSettings(shownUser)}><Pencil size={15}/>账户设置</Button><Button onClick={onAuthorize}><Plus size={16}/>管理授权</Button></div></div>
 {tab === "telegram" ? <div role="tabpanel" className="um-detail-body"><UserTelegram username={shownUser.username} active={shownUser.is_active} notify={notify} onBindingChange={onBindingChange} refresh={attempt}/></div> : <>{error && <ErrorState message={error} onRetry={() => setAttempt(v => v + 1)}/ >}{!data ? error ? null : <div className="center-state"><Spinner label="正在加载用户详情"/></div> : <div role="tabpanel" className="um-detail-body">
 {tab === "overview" && <UserOverview user={data.user} resources={resources} overview={data.overview} asOf={data.as_of} receivedAt={data.received_at} onNavigate={(next,selectedKind) => {setTab(next);setKind(selectedKind || "all");}} onSettings={() => onSettings(shownUser)} onAuthorize={onAuthorize}/>}
 {(tab === "resources" || tab === "traffic") && <><div className="um-detail-filter"><div className="um-kind-tabs">{[["all", "全部"], ...[...kinds, ...(resources.some(v=>v.kind==="forwarding") ? ["forwarding" as const] : [])].map(v => [v, labels[v]])].map(([value, label]) => <button key={value} className={kind === value ? "is-active" : ""} onClick={() => setKind(value)}>{label}</button>)}</div><small className="um-muted">更新于 {new Date(data.as_of).toLocaleTimeString("zh-CN")}</small></div>{tab === "traffic" && <p className="um-info"><Layers3 size={16}/>服务器包含其下所选节点；订阅显示关联用量。套餐及关联项不再累加到用户总量。</p>}<div className="um-resource-table">{resources.filter(v => kind === "all" || kind === v.kind).map(v => <ResourceCard key={`${v.kind}-${v.id}`} resource={v} detailed/>)}{!resources.filter(v => kind === "all" || kind === v.kind).length && <EmptyState icon={<Layers3 size={24}/>} title="暂无此类授权"/>}</div></>}
 {tab === "records" && <><div className="um-activity-heading"><h3>授权变更</h3><p>展示最近 100 条授权记录，同一时刻的同类系统同步已合并。</p></div>{activity.length ? <ol className="um-activity-list" aria-label="用户授权操作记录">{activity.map((v, i) => {
  const ActivityIcon = v.automatic ? RefreshCw : ShieldCheck;
  const at = new Date(v.at), validTime = Number.isFinite(at.getTime());
  return <li key={i} className={v.automatic ? "is-automatic" : ""}><span className="um-activity-icon"><ActivityIcon size={18}/></span><div className="um-activity-content"><div className="um-activity-title"><strong>{v.title}</strong>{v.automatic && <span className="um-activity-tag">自动同步</span>}</div><p>{v.description}</p><div className="um-activity-meta"><span>{v.operator}</span>{v.count > 1 && <span>已合并 {v.count} 条同步记录</span>}</div></div><time className="um-activity-time" dateTime={validTime ? at.toISOString() : undefined}><span>{validTime ? date(v.at) : "时间未记录"}</span>{validTime && <span>{at.toLocaleTimeString("zh-CN", { hour12: false })}</span>}</time></li>;
 })}</ol> : <EmptyState icon={<CalendarDays size={24}/>} title="暂无授权变更" description="新增、调整或撤销授权后，记录会显示在这里。"/>}</>}
 </div>}</>}</div></Dialog>;
}
function ResourceCard({ resource: v, detailed = false }: { resource: ResourceUsage; detailed?: boolean }) {
 const Icon = icons[v.kind]; const percent = v.limit > 0 ? Math.min(100, Math.max(0, v.used / v.limit * 100)) : 0;
 return <article className={`um-resource-card ${detailed ? "is-detailed" : ""}`}><div className="um-resource-name"><span className={`um-resource-icon is-${v.kind}`}><Icon size={18}/></span><span><strong>{v.name || `${labels[v.kind]} #${v.id}`}</strong><small>{labels[v.kind]} · {source(v.source)}{v.related ? " · 关联项" : ""}</small></span><Badge tone={v.state === "active" || v.state === "authorized" ? "good" : "neutral"}>{state(v.state)}</Badge></div><div className="um-resource-meter"><div><strong>{formatBytes(v.used)}</strong><small>{v.limit > 0 ? ` / ${formatBytes(v.limit)}` : v.kind === "package" ? "套餐未设总限额" : v.kind === "subscription" ? "订阅关联用量" : v.limit_note || "不限额"}</small></div>{v.limit > 0 && <div className={`um-progress ${percent >= 100 ? "is-full" : ""}`} role="progressbar" aria-label={`${v.name} 流量使用率`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}><span style={{ width: `${percent}%` }}/></div>}</div>{detailed && <div className="um-resource-meta"><span>{v.reset}</span><span>{v.expires_at ? `${date(v.expires_at)} 到期` : "长期有效"}</span>{v.updated_at && <span>{v.source === "server" ? "计量更新" : "状态更新"} {new Date(v.updated_at).toLocaleString("zh-CN")}</span>}{v.note && <small>{v.note}</small>}</div>}</article>;
}

export function UserBatchDialog({ usernames, onClose, onComplete }: { usernames: string[]; onClose: () => void; onComplete: (failed: string[]) => Promise<void> }) {
 const [step, setStep] = useState(0), [kind, setKind] = useState<Kind>("node"), [operation, setOperation] = useState("append"), [options, setOptions] = useState<Partial<Record<Kind, Option[]>>>({}), [ids, setIDs] = useState<number[]>([]), [search, setSearch] = useState("");
 const [loading, setLoading] = useState(true), [error, setError] = useState(""), [attempt, setAttempt] = useState(0), [working, setWorking] = useState(false), [expires, setExpires] = useState(""), [traffic, setTraffic] = useState(""), [reset, setReset] = useState("0"), [replace, setReplace] = useState(false), [results, setResults] = useState<BatchResult[]>([]);
 useEffect(() => { let canceled = false; setLoading(true); setError(""); Promise.all([api.get<{ nodes: (Option & { node_name?: string; enabled: boolean; direct_grant_eligible?: boolean })[] }>("/api/admin/nodes"), api.get<{ servers: (Option & { is_federated?: boolean })[] }>("/api/admin/remote-servers"), api.get<{ files: Option[] }>("/api/admin/subscribe-files"), api.get<{ packages: Option[] }>("/api/admin/packages")]).then(([n, s, f, p]) => { if (!canceled) setOptions({ node: (n.nodes || []).map(v => ({ id: v.id, name: v.node_name || v.name, eligible: v.enabled && v.direct_grant_eligible === true })), server: (s.servers || []).filter(v => !v.is_federated), subscription: f.files || [], package: p.packages || [] }); }, reason => { if (!canceled) setError(message(reason)); }).finally(() => { if (!canceled) setLoading(false); }); return () => { canceled = true; }; }, [attempt]);
 const payload = { usernames, kind, operation, ids, expires_at: expires ? new Date(`${expires}T23:59:59`).toISOString() : null, traffic_gb: traffic === "" ? null : Number(traffic), reset_day: Number(reset), replace_authorization: replace };
 const run = async (preview: boolean, names = usernames) => { setWorking(true); setError(""); try { if (traffic !== "" && (!Number.isFinite(Number(traffic)) || Number(traffic) < 0)) throw new Error("请输入有效的流量额度"); if (expires && new Date(`${expires}T23:59:59`) <= new Date()) throw new Error("到期日期必须晚于当前时间"); const data = await api.post<{ results: BatchResult[] }>("/api/admin/users/management/batch", { ...payload, usernames: names, preview }, { timeoutMs: 180_000, idempotencyKey: preview ? undefined : crypto.randomUUID() });
  setResults(previous => !preview && names.length < usernames.length ? [...previous.filter(v => !names.includes(v.username)), ...data.results] : data.results); setStep(preview ? 2 : 3);
 } catch (reason) { setError(message(reason)); } finally { setWorking(false); } };
 const failed = results.filter(v => v.error).map(v => v.username), pending = results.filter(v => v.warnings?.length).length;
 return <Dialog title={`${usernames.length > 1 ? "批量" : "管理"}授权`} description={`为 ${usernames.length} 位用户${operation === "revoke" ? "撤销" : "分配"}服务，每位用户独立计费`} onClose={onClose} wide dismissible={!working}><div className="um-batch"><div className="um-steps">{["选择资源", "有效期与额度", "确认变更"].map((v, i) => <span key={v} className={step >= i ? "is-active" : ""}><b>{step > i ? <Check size={13}/> : i + 1}</b>{v}</span>)}</div><div className="um-batch-recipients" title={usernames.join("、")}><Users size={15}/>{usernames.slice(0, 6).join("、")}{usernames.length > 6 ? ` 等 ${usernames.length} 位用户` : ""}</div>
 {error && <ErrorState message={error} onRetry={loading ? undefined : () => setAttempt(v => v + 1)}/ >}
 {loading ? <div className="center-state"><Spinner label="正在加载授权选项"/></div> : <>
 {step === 0 && <><div className="um-kind-selector">{kinds.map(v => { const Icon = icons[v]; return <button className={kind === v ? "is-active" : ""} key={v} onClick={() => { setKind(v); setIDs([]); setSearch(""); setReplace(false); setTraffic(""); }}><Icon size={19}/>{labels[v]}</button>; })}</div><div className="um-batch-operation"><label><input type="radio" name="operation" checked={operation === "append"} onChange={() => { setOperation("append"); setIDs([]); }}/>追加授权</label><label><input type="radio" name="operation" checked={operation === "revoke"} onChange={() => { setOperation("revoke"); setIDs([]); }}/>撤销所选授权</label></div><div className="search-box"><Search size={16}/><input aria-label="搜索授权资源" value={search} onChange={e => setSearch(e.target.value)} placeholder={`搜索${labels[kind]}`}/></div><div className="um-resource-picker">{(options[kind] || []).filter(v => (operation === "revoke" || v.eligible !== false) && v.name.toLowerCase().includes(search.toLowerCase())).map(v => <label key={v.id} className={ids.includes(v.id) ? "is-selected" : ""}><input type={kind === "package" ? "radio" : "checkbox"} name="batch-resource" checked={ids.includes(v.id)} onChange={() => setIDs(current => kind === "package" ? [v.id] : current.includes(v.id) ? current.filter(id => id !== v.id) : [...current, v.id])}/><span>{v.name}</span>{ids.includes(v.id) && <Check size={16}/>}</label>)}{!(options[kind] || []).length && <p className="um-muted">暂无可授权的{labels[kind]}。节点需支持按用户计费。</p>}</div><small className="um-muted">已选择 {ids.length} 个{labels[kind]} · 追加会保留已有资源及其设置。</small></>}
 {step === 1 && <><div className="um-review-summary"><strong>{operation === "append" ? "分配" : "撤销"} {ids.length} 个{labels[kind]}</strong><p>{(options[kind] || []).filter(v => ids.includes(v.id)).map(v => v.name).join("、")}</p></div>{operation === "append" && kind !== "subscription" && <div className="um-filter-grid"><Field label="到期日期" hint={kind === "package" ? "留空跟随套餐时长" : "留空表示长期有效"}><input type="date" value={expires} min={new Date().toLocaleDateString("en-CA")} onChange={e => setExpires(e.target.value)}/></Field>{kind !== "package" && <Field label={`每位用户、每个${labels[kind]}的额度（GB）`} hint="留空使用默认值，0 表示不限额；已有授权保持原设置"><input aria-label="每用户资源额度" type="number" min="0" step="any" value={traffic} placeholder="使用默认额度" onChange={e => setTraffic(e.target.value)}/></Field>}{kind === "server" && <Field label="额度重置"><select value={reset} onChange={e => setReset(e.target.value)}><option value="0">不自动重置</option>{Array.from({ length: 31 }, (_, i) => <option key={i + 1} value={i + 1}>每月 {i + 1} 日重置</option>)}</select></Field>}</div>}
 {kind === "subscription" ? <p className="um-info"><CircleAlert size={16}/>订阅使用用户已获授权的节点，额度跟随节点或服务器；不会额外授予未授权节点。不可按用户统计的共享订阅会被拦截。</p> : <label className="um-confirm-change"><input type="checkbox" checked={replace} onChange={e => setReplace(e.target.checked)}/><span>{kind === "package" ? operation === "revoke" ? "确认撤销套餐，并改为自定义授权" : "确认用此套餐替换现有服务授权" : "若用户正在使用套餐，确认撤销套餐并改为自定义授权"}<small>套餐与独立服务授权互斥。未确认的冲突用户会在预览中标出。</small></span></label>}
 {operation === "revoke" && <p className="um-info"><CircleAlert size={16}/>仅撤销所选资源，其他授权保持不变。套餐包含的资源需通过套餐调整。</p>}</>}
 {(step === 2 || step === 3) && <><div className="um-review-summary"><strong>{step === 2 ? "检查后再应用" : "授权处理结果"}</strong><p>{step === 2 ? `将对 ${usernames.length} 位用户${operation === "revoke" ? "撤销" : "分配"} ${ids.length} 个${labels[kind]}。` : `${results.length - failed.length} 位已处理${pending ? `，其中 ${pending} 位有下发提示` : ""}，${failed.length} 位失败。`}{traffic !== "" && kind !== "subscription" && ` 每位用户、每个资源 ${traffic === "0" ? "不限额" : `${traffic} GB`}。`}</p></div><div className="um-batch-results">{results.map(v => <div key={v.username} className={v.error ? "is-error" : ""}>{v.error ? <CircleAlert size={17}/> : <CheckCircle2 size={17}/>}<span><strong>{v.username}</strong><small>{v.error || (v.warnings?.length ? `已保存 · 等待下发：${v.warnings.join("；")}` : step === 2 ? "可以应用" : "已应用")}</small></span></div>)}</div>{step === 2 && failed.length > 0 && <p className="um-info">请返回调整冲突后重新预览，所有用户通过检查后再应用。</p>}</>}
 </>}
 <div className="um-batch-footer"><Button variant="secondary" disabled={working} onClick={() => step === 0 ? onClose() : step === 3 ? void onComplete(failed) : setStep(step - 1)}>{step === 0 ? "取消" : step === 3 ? "完成" : "上一步"}</Button><span>{step < 3 ? `${step + 1} / 3` : ""}</span>{step === 0 && <Button disabled={loading || Boolean(error) || !ids.length} onClick={() => setStep(1)}>下一步 <ChevronRight size={16}/></Button>}{step === 1 && <Button disabled={working || (kind === "package" && !replace)} onClick={() => void run(true)}>{working ? <Spinner label="正在检查"/> : "预览变更"}</Button>}{step === 2 && <Button variant={operation === "revoke" ? "danger" : "primary"} disabled={working || failed.length > 0 || !results.length} onClick={() => void run(false)}>{working ? <Spinner label="正在应用"/> : "确认应用"}</Button>}{step === 3 && failed.length > 0 && <Button disabled={working} onClick={() => void run(false, failed)}>{working ? <Spinner label="重试中"/> : "仅重试失败用户"}</Button>}</div>
 </div></Dialog>;
}
