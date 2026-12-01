import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  Camera,
  Check,
  Clock3,
  Code2,
  Copy,
  Eye,
  EyeOff,
  Image,
  KeyRound,
  Link2,
  Mail,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
  UserRound,
} from "lucide-react";
import { api } from "./api";
import { AvatarCropDialog } from "./avatar-crop-dialog";
import { TwoFactorSettings } from "./two-factor";
import type { Profile } from "./types";
import { GitHubIcon, GoogleIcon, OIDCIcon } from "./oauth-icons";
import {
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  PageHeader,
  Spinner,
  Surface,
  Toggle,
} from "./ui";
import "./account-workbench.css";

type Notify = (message: string, tone?: "success" | "error") => void;

interface TokenBundle {
  token: string;
  user_short_code?: string;
  custom_user_short_code?: string;
}

interface PersonalAPIToken {
  id: number;
  name: string;
  created_at: string;
  last_used_at?: string;
}

interface APITokenListResponse {
  success?: boolean;
  tokens?: PersonalAPIToken[];
  error?: string;
  message?: string;
}

interface APITokenCreateResponse {
  success?: boolean;
  token?: string;
  name?: string;
  error?: string;
  message?: string;
}

function messageOf(reason: unknown, fallback: string): string {
  return reason instanceof Error && reason.message ? reason.message : fallback;
}

function formatDate(value?: string): string {
  if (!value) return "从未使用";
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

async function copyText(value: string, notify: Notify, label: string): Promise<boolean> {
  try {
    if (!navigator.clipboard) throw new Error("clipboard unavailable");
    await navigator.clipboard.writeText(value);
    notify(`${label}已复制`);
    return true;
  } catch {
    notify("复制失败，请手动选择", "error");
    return false;
  }
}

export function AccountWorkbenchPage({ notify }: { notify: Notify }) {
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <>
      <PageHeader
        title="账户中心"
        description="管理个人资料、登录安全与访问凭据"
        actions={<IconButton label="刷新账户信息" onClick={() => setRefreshKey((value) => value + 1)}><RefreshCw size={17} /></IconButton>}
      />
      <div className="account-workbench">
        <ProfilePanel notify={notify} refreshKey={refreshKey} />
        <PasswordPanel notify={notify} />
        <OAuthIdentitiesPanel notify={notify} refreshKey={refreshKey} />
        <SubscriptionCredentialsPanel notify={notify} refreshKey={refreshKey} />
        <PersonalAPITokensPanel notify={notify} refreshKey={refreshKey} />
        <TwoFactorSettings key={refreshKey} notify={notify} />
      </div>
    </>
  );
}

function PanelHeading({ icon, title, description, trailing }: { icon: React.ReactNode; title: string; description: string; trailing?: React.ReactNode }) {
  return (
    <div className="account-panel-heading">
      <span className="settings-icon">{icon}</span>
      <span className="account-panel-title"><h2>{title}</h2><p>{description}</p></span>
      {trailing ? <span className="account-panel-trailing">{trailing}</span> : null}
    </div>
  );
}

function ProfilePanel({ notify, refreshKey }: { notify: Notify; refreshKey: number }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [draft, setDraft] = useState({ username: "", email: "", nickname: "", avatar_url: "" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [pendingAvatarFile, setPendingAvatarFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await api.get<Profile>("/api/user/profile");
      if (!response?.username) throw new Error("个人资料响应无效");
      setProfile(response);
      setDraft({
        username: response.username,
        email: response.email ?? "",
        nickname: response.nickname ?? "",
        avatar_url: response.avatar_url ?? "",
      });
    } catch (reason) {
      setError(messageOf(reason, "个人资料加载失败"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load, refreshKey]);

  const changed = useMemo(() => Boolean(profile) && (
    draft.username.trim() !== profile?.username
    || draft.email.trim() !== (profile?.email ?? "")
    || draft.nickname.trim() !== (profile?.nickname ?? "")
    || draft.avatar_url.trim() !== (profile?.avatar_url ?? "")
  ), [draft, profile]);

  const uploadAvatarFile = async (file: File) => {
    if (file.size > 5 * 1024 * 1024) {
      notify("头像图片大小不能超过 5MB", "error");
      return;
    }

    setUploadingAvatar(true);
    try {
      const formData = new FormData();
      formData.append("avatar", file);
      const res = await api.post<{ success: boolean; avatar_url: string; profile?: Profile }>("/api/user/avatar", formData);
      if (res?.avatar_url) {
        setDraft((prev) => ({ ...prev, avatar_url: res.avatar_url }));
        if (res.profile) {
          setProfile(res.profile);
          window.dispatchEvent(new CustomEvent("arcway:profile-updated", { detail: res.profile }));
        } else {
          window.dispatchEvent(new CustomEvent("arcway:profile-updated", { detail: { avatar_url: res.avatar_url } }));
        }
        setPendingAvatarFile(null);
        notify("自定义头像已上传");
      }
    } catch (reason) {
      notify(messageOf(reason, "头像上传失败"), "error");
    } finally {
      setUploadingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleAvatarFile = (file: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      notify("仅支持上传图片文件 (JPG, PNG, GIF, WEBP, SVG)", "error");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      notify("原始图片大小不能超过 15MB", "error");
      return;
    }
    if (fileInputRef.current) fileInputRef.current.value = "";

    // SVG 矢量图无需位图裁剪，直接上传
    if (file.type === "image/svg+xml") {
      void uploadAvatarFile(file);
      return;
    }

    setPendingAvatarFile(file);
  };

  const handleAvatarRemove = async () => {
    setUploadingAvatar(true);
    try {
      const res = await api.delete<{ success: boolean; avatar_url: string; profile?: Profile }>("/api/user/avatar");
      setDraft((prev) => ({ ...prev, avatar_url: "" }));
      if (res?.profile) {
        setProfile(res.profile);
        window.dispatchEvent(new CustomEvent("arcway:profile-updated", { detail: res.profile }));
      } else {
        window.dispatchEvent(new CustomEvent("arcway:profile-updated", { detail: { avatar_url: "" } }));
      }
      notify("已恢复默认头像");
    } catch (reason) {
      notify(messageOf(reason, "恢复默认头像失败"), "error");
    } finally {
      setUploadingAvatar(false);
    }
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!profile) return;
    setSaving(true);
    setError("");
    try {
      const payload = {
        username: draft.username.trim(),
        email: draft.email.trim(),
        nickname: draft.nickname.trim(),
        avatar_url: draft.avatar_url.trim(),
      };
      const response = await api.put<{ profile?: Profile }>("/api/user/settings", payload);
      if (!response?.profile?.username) throw new Error("个人资料更新响应无效");
      setProfile(response.profile);
      setDraft({
        username: response.profile.username,
        email: response.profile.email ?? "",
        nickname: response.profile.nickname ?? "",
        avatar_url: response.profile.avatar_url ?? "",
      });
      window.dispatchEvent(new CustomEvent("arcway:profile-updated", { detail: response.profile }));
      notify("个人资料已更新");
    } catch (reason) {
      const message = messageOf(reason, "个人资料更新失败");
      setError(message);
      notify(message, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Surface className="account-panel account-profile-panel">
      <PanelHeading
        icon={<UserRound size={19} />}
        title="个人资料"
        description="控制账户显示信息与联系方式"
        trailing={profile ? <Badge tone={profile.is_admin ? "info" : "neutral"}>{profile.is_admin ? "管理员" : "用户"}</Badge> : undefined}
      />
      {loading ? <div className="account-loading"><Spinner label="正在加载资料" /></div> : null}
      {!loading && error && !profile ? <ErrorState message={error} onRetry={() => void load()} /> : null}
      {!loading && profile ? (
        <form className="account-form" onSubmit={save}>
          {error ? <ErrorState message={error} /> : null}
          <div className="account-identity">
            <input
              type="file"
              ref={fileInputRef}
              accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
              style={{ display: "none" }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleAvatarFile(file);
              }}
            />
            <div
              className={`account-avatar-wrapper ${isDragging ? "is-dragging" : ""} ${uploadingAvatar ? "is-uploading" : ""}`}
              onClick={() => !uploadingAvatar && fileInputRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
              onDragLeave={(e) => { e.preventDefault(); setIsDragging(false); }}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const file = e.dataTransfer.files?.[0];
                if (file) handleAvatarFile(file);
              }}
              title="点击或拖拽图片更换自定义头像"
              role="button"
              tabIndex={0}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (!uploadingAvatar) fileInputRef.current?.click(); } }}
            >
              <span className="account-avatar-preview" aria-hidden="true">
                <span>{(draft.nickname || draft.username || "U").slice(0, 1).toUpperCase()}</span>
                {draft.avatar_url ? <img src={draft.avatar_url} alt="" onLoad={(event) => { event.currentTarget.hidden = false; }} onError={(event) => { event.currentTarget.hidden = true; }} /> : null}
              </span>
              <div className="account-avatar-overlay">
                {uploadingAvatar ? <Spinner label="" size={20} /> : <><Camera size={16} /><span>更换</span></>}
              </div>
            </div>
            <div className="account-identity-info">
              <div className="account-identity-name">
                <strong>{draft.nickname || draft.username}</strong>
                <small>{profile.role || "user"}</small>
              </div>
              <div className="account-avatar-actions">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={uploadingAvatar}
                  onClick={() => fileInputRef.current?.click()}
                  title="选择本地图片上传为头像"
                >
                  <Upload size={13} />
                  {uploadingAvatar ? "上传中..." : "上传头像"}
                </Button>
                {draft.avatar_url ? (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={uploadingAvatar}
                    onClick={() => void handleAvatarRemove()}
                    title="恢复为默认字母头像"
                  >
                    <Trash2 size={13} />
                    恢复默认
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
          <div className="account-field-grid">
            <Field label="用户名" hint={profile.is_admin ? "管理员用户名不可修改" : "修改后当前登录会话保持有效"}>
              <div className="input-with-icon"><UserRound size={16} /><input aria-label="用户名" required disabled={profile.is_admin} autoComplete="username" value={draft.username} onChange={(event) => setDraft({ ...draft, username: event.target.value })} /></div>
            </Field>
            <Field label="昵称">
              <div className="input-with-icon"><UserRound size={16} /><input autoComplete="name" value={draft.nickname} onChange={(event) => setDraft({ ...draft, nickname: event.target.value })} /></div>
            </Field>
            <Field label="邮箱">
              <div className="input-with-icon"><Mail size={16} /><input type="email" autoComplete="email" value={draft.email} onChange={(event) => setDraft({ ...draft, email: event.target.value })} /></div>
            </Field>
            <Field label="头像 URL">
              <div className="input-with-icon input-with-action">
                <Image size={16} />
                <input aria-label="头像 URL" type="url" inputMode="url" placeholder="https://example.com/avatar.png" value={draft.avatar_url} onChange={(event) => setDraft({ ...draft, avatar_url: event.target.value })} />
                <button
                  type="button"
                  className="input-inline-action"
                  title="上传本地图片作为头像"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadingAvatar}
                >
                  <Upload size={13} />
                  <span>上传</span>
                </button>
              </div>
            </Field>
          </div>
          <div className="account-panel-actions"><Button type="submit" disabled={saving || !changed || !draft.username.trim()}>{saving ? <Spinner label="正在保存" /> : <><Save size={16} />保存资料</>}</Button></div>
        </form>
      ) : null}
      {pendingAvatarFile ? (
        <AvatarCropDialog
          file={pendingAvatarFile}
          uploading={uploadingAvatar}
          onCancel={() => { if (!uploadingAvatar) setPendingAvatarFile(null); }}
          onConfirm={(croppedFile) => void uploadAvatarFile(croppedFile)}
        />
      ) : null}
    </Surface>
  );
}

function PasswordPanel({ notify }: { notify: Notify }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (newPassword.length < 8) {
      setError("新密码至少需要 8 个字符");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("两次输入的新密码不一致");
      return;
    }
    setWorking(true);
    try {
      await api.post("/api/user/password", {
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      notify("密码已更新");
    } catch (reason) {
      const message = messageOf(reason, "密码更新失败");
      setError(message);
      notify(message, "error");
    } finally {
      setWorking(false);
    }
  };

  return (
    <Surface className="account-panel account-password-panel">
      <PanelHeading icon={<KeyRound size={19} />} title="修改密码" description="使用当前密码确认身份" />
      <form className="account-form" onSubmit={submit}>
        {error ? <ErrorState message={error} /> : null}
        <Field label="当前密码"><PasswordInput label="当前密码" autoComplete="current-password" value={currentPassword} show={showPasswords} onChange={setCurrentPassword} /></Field>
        <Field label="新密码" hint="至少 8 个字符"><PasswordInput label="新密码" autoComplete="new-password" value={newPassword} show={showPasswords} minLength={8} onChange={setNewPassword} /></Field>
        <Field label="确认新密码"><PasswordInput label="确认新密码" autoComplete="new-password" value={confirmPassword} show={showPasswords} minLength={8} onChange={setConfirmPassword} /></Field>
        <div className="account-password-footer">
          <IconButton type="button" label={showPasswords ? "隐藏密码" : "显示密码"} onClick={() => setShowPasswords((value) => !value)}>{showPasswords ? <EyeOff size={16} /> : <Eye size={16} />}</IconButton>
          <Button type="submit" disabled={working || !currentPassword || !newPassword || !confirmPassword}>{working ? <Spinner label="正在更新" /> : <><ShieldCheck size={16} />更新密码</>}</Button>
        </div>
      </form>
    </Surface>
  );
}

function PasswordInput({ label, value, onChange, show, autoComplete, minLength }: { label: string; value: string; onChange: (value: string) => void; show: boolean; autoComplete: string; minLength?: number }) {
  return <input aria-label={label} required type={show ? "text" : "password"} autoComplete={autoComplete} minLength={minLength} value={value} onChange={(event) => onChange(event.target.value)} />;
}

interface OAuthIdentityItem {
  id: number;
  username: string;
  provider: string;
  oauth_id: string;
  email: string;
  name: string;
  avatar_url: string;
  created_at: string;
}

function OAuthIdentitiesPanel({ notify, refreshKey }: { notify: Notify; refreshKey: number }) {
  const [identities, setIdentities] = useState<OAuthIdentityItem[]>([]);
  const [providers, setProviders] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [binding, setBinding] = useState<string | null>(null);
  const [unbinding, setUnbinding] = useState<string | null>(null);
  const [confirmUnbind, setConfirmUnbind] = useState<string | null>(null);
  const [ssoOnlyLogin, setSSOOnlyLogin] = useState(false);
  const [savingPolicy, setSavingPolicy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [pubRes, identRes, policyRes] = await Promise.all([
        api.get<{ providers: { id: string; name: string }[] }>("/api/public/oauth/providers").catch(() => ({ providers: [] })),
        api.get<OAuthIdentityItem[]>("/api/user/oauth/identities").catch(() => []),
        api.get<{ sso_only_login?: boolean }>("/api/user/oauth/login-policy").catch(() => ({ sso_only_login: false })),
      ]);
      setProviders(pubRes?.providers ?? []);
      setIdentities(Array.isArray(identRes) ? identRes : []);
      setSSOOnlyLogin(Boolean(policyRes?.sso_only_login));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load, refreshKey]);

  const bindProvider = async (provider: string) => {
    setBinding(provider);
    try {
      const res = await api.post<{ url: string }>("/api/user/oauth/prepare-bind", { provider });
      if (res?.url) {
        window.location.href = res.url;
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "发起绑定失败", "error");
      setBinding(null);
    }
  };

  const executeUnbind = async (provider: string) => {
    setUnbinding(provider);
    try {
      await api.post("/api/user/oauth/unbind", { provider });
      notify("已解除绑定", "success");
      setConfirmUnbind(null);
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : "解除绑定失败", "error");
    } finally {
      setUnbinding(null);
    }
  };

  const toggleSSOOnly = async (next: boolean) => {
    setSavingPolicy(true);
    try {
      const res = await api.put<{ sso_only_login?: boolean }>("/api/user/oauth/login-policy", { sso_only_login: next });
      const applied = res?.sso_only_login ?? next;
      setSSOOnlyLogin(Boolean(applied));
      notify(applied ? "已关闭账密登录，仅允许 SSO 等三方登录" : "已恢复账密登录");
    } catch (err) {
      notify(err instanceof Error ? err.message : "更新登录策略失败", "error");
    } finally {
      setSavingPolicy(false);
    }
  };

  const allProviderIDs = Array.from(new Set([
    ...providers.map((p) => p.id),
    ...identities.map((i) => i.provider),
  ]));

  return (
    <Surface className="account-panel account-oauth-panel">
      <PanelHeading
        icon={<Link2 size={19} />}
        title="第三方快捷登录"
        description="绑定或解绑 GitHub、Google 与 OIDC 账号"
      />
      {loading ? (
        <Spinner label="正在读取第三方绑定信息" />
      ) : allProviderIDs.length === 0 ? (
        <EmptyState icon={<Link2 size={24} />} title="未配置第三方快捷登录" description="当前控制端暂未启用任何第三方 OAuth/SSO 登录通道。" />
      ) : (
        <div className="account-oauth-list">
          {allProviderIDs.map((providerId) => {
            const bound = identities.find((i) => i.provider === providerId);
            const providerMeta = providers.find((p) => p.id === providerId);
            const displayName = providerMeta?.name || (providerId === "github" ? "GitHub" : providerId === "google" ? "Google" : "OIDC");

            return (
              <div key={providerId} className="account-oauth-row">
                <div className="account-oauth-info">
                  <span className={`oauth-icon-wrapper oauth-icon-${providerId}`}>
                    {providerId === "github" ? <GitHubIcon size={20} /> : providerId === "google" ? <GoogleIcon size={20} /> : <OIDCIcon size={20} />}
                  </span>
                  <div className="account-oauth-details">
                    <div className="account-oauth-name">
                      <strong>{displayName}</strong>
                      <Badge tone={bound ? "good" : "neutral"}>{bound ? "已绑定" : "未绑定"}</Badge>
                    </div>
                    {bound ? (
                      <p className="account-oauth-meta">
                        {bound.name || bound.email ? (
                          <>
                            {bound.name ? <span>{bound.name}</span> : null}
                            {bound.email ? <span className="meta-email">({bound.email})</span> : null}
                          </>
                        ) : (
                          <span>ID: {bound.oauth_id}</span>
                        )}
                      </p>
                    ) : (
                      <p className="account-oauth-meta">暂未绑定该第三方账号</p>
                    )}
                  </div>
                </div>
                <div className="account-oauth-action">
                  {bound ? (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setConfirmUnbind(providerId)}
                      disabled={unbinding === providerId || (ssoOnlyLogin && identities.length <= 1)}
                    >
                      {unbinding === providerId ? <Spinner label="正在解绑" /> : "解除绑定"}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => void bindProvider(providerId)}
                      disabled={binding === providerId}
                    >
                      {binding === providerId ? <Spinner label="正在跳转" /> : "立即绑定"}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
          <div className="account-oauth-policy">
            <Toggle
              checked={ssoOnlyLogin}
              disabled={savingPolicy || (!ssoOnlyLogin && identities.length === 0)}
              onChange={(next) => void toggleSSOOnly(next)}
              label="关闭账密登录（仅允许 SSO 等三方登录）"
            />
            <p className="account-oauth-policy-note">
              {identities.length === 0
                ? "请先绑定至少一个第三方快捷登录账号后，再开启此开关。"
                : ssoOnlyLogin
                  ? "已开启仅限第三方登录：当前账号已禁用用户名和密码登录，如需解绑最后一个第三方账号请先关闭此开关。"
                  : "开启后，当前账号将禁用用户名和密码登录，仅允许通过已绑定的第三方快捷登录进入。"}
            </p>
          </div>
        </div>
      )}

      {confirmUnbind ? (
        <ConfirmDialog
          title="解除第三方账号绑定"
          description={`确定要解除与 ${confirmUnbind} 的绑定关系吗？解除后将无法直接通过该第三方账号单点登录。`}
          confirmLabel="确认解除"
          working={unbinding === confirmUnbind}
          onConfirm={() => void executeUnbind(confirmUnbind)}
          onCancel={() => setConfirmUnbind(null)}
        />
      ) : null}
    </Surface>
  );
}

function SubscriptionCredentialsPanel({ notify, refreshKey }: { notify: Notify; refreshKey: number }) {
  const [bundle, setBundle] = useState<TokenBundle | null>(null);
  const [shortCode, setShortCode] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState("");
  const [error, setError] = useState("");
  const [confirmReset, setConfirmReset] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await api.get<TokenBundle>("/api/user/token");
      if (!response?.token) throw new Error("订阅凭据响应无效");
      setBundle(response);
      setShortCode(response.custom_user_short_code ?? "");
    } catch (reason) {
      setError(messageOf(reason, "订阅凭据加载失败"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load, refreshKey]);

  const updateShortCode = async (event: FormEvent) => {
    event.preventDefault();
    const code = shortCode.trim();
    if (code && !/^[A-Za-z0-9_-]{2,16}$/.test(code)) {
      setError("短码只能含字母、数字、下划线或横杠，长度 2-16 位");
      return;
    }
    setWorking("short-code");
    setError("");
    try {
      const response = await api.put<TokenBundle>("/api/user/token", { custom_user_short_code: code });
      if (!response?.token) throw new Error("短码更新响应无效");
      setBundle(response);
      setShortCode(response.custom_user_short_code ?? "");
      notify(code ? "订阅短码已更新" : "已恢复系统订阅短码");
    } catch (reason) {
      const message = messageOf(reason, "订阅短码更新失败");
      setError(message);
      notify(message, "error");
    } finally {
      setWorking("");
    }
  };

  const resetToken = async () => {
    setWorking("reset-token");
    setError("");
    try {
      const response = await api.post<TokenBundle>("/api/user/token");
      if (!response?.token) throw new Error("订阅 Token 重置响应无效");
      setBundle(response);
      setShortCode(response.custom_user_short_code ?? "");
      setShowToken(true);
      setConfirmReset(false);
      notify("订阅 Token 已重置");
    } catch (reason) {
      const message = messageOf(reason, "订阅 Token 重置失败");
      setError(message);
      notify(message, "error");
    } finally {
      setWorking("");
    }
  };

  return (
    <Surface className="account-panel account-subscription-panel">
      <PanelHeading icon={<Link2 size={19} />} title="订阅凭据" description="管理订阅 Token 与个人短码" />
      {loading ? <div className="account-loading"><Spinner label="正在加载订阅凭据" /></div> : null}
      {!loading && error && !bundle ? <ErrorState message={error} onRetry={() => void load()} /> : null}
      {!loading && bundle ? (
        <div className="account-form">
          {error ? <ErrorState message={error} /> : null}
          <Field label="订阅 Token">
            <div className="account-copy-field">
              <input aria-label="订阅 Token" readOnly type={showToken ? "text" : "password"} value={bundle.token} />
              <IconButton type="button" label={showToken ? "隐藏订阅 Token" : "显示订阅 Token"} onClick={() => setShowToken((value) => !value)}>{showToken ? <EyeOff size={16} /> : <Eye size={16} />}</IconButton>
              <IconButton type="button" label="复制订阅 Token" onClick={() => void copyText(bundle.token, notify, "订阅 Token")}><Copy size={16} /></IconButton>
            </div>
          </Field>
          <form className="account-short-code-form" onSubmit={updateShortCode}>
            <Field label="自定义短码" hint="留空后恢复系统短码；支持 2-16 位字母、数字、下划线或横杠">
              <div className="account-short-code-row">
                <input aria-label="自定义短码" pattern="[A-Za-z0-9_-]{2,16}" value={shortCode} onChange={(event) => setShortCode(event.target.value)} placeholder={bundle.user_short_code || "系统自动生成"} />
                <Button type="submit" variant="secondary" disabled={working !== "" || shortCode.trim() === (bundle.custom_user_short_code ?? "")}>{working === "short-code" ? <Spinner label="正在保存" /> : <><Save size={16} />保存短码</>}</Button>
              </div>
            </Field>
          </form>
          <div className="account-effective-code">
            <span><small>当前生效短码</small><code>{bundle.user_short_code || "尚未生成"}</code></span>
            <IconButton type="button" label="复制当前短码" disabled={!bundle.user_short_code} onClick={() => void copyText(bundle.user_short_code ?? "", notify, "订阅短码")}><Copy size={16} /></IconButton>
          </div>
          <div className="account-panel-actions"><Button type="button" variant="danger" onClick={() => setConfirmReset(true)} disabled={working !== ""}><RotateCcw size={16} />重置订阅 Token</Button></div>
        </div>
      ) : null}
      {confirmReset ? <ConfirmDialog title="重置订阅 Token" description="旧 Token 订阅地址会立即失效；使用个人短码的地址不受影响。" confirmLabel="确认重置" working={working === "reset-token"} onCancel={() => setConfirmReset(false)} onConfirm={() => void resetToken()} /> : null}
    </Surface>
  );
}

function PersonalAPITokensPanel({ notify, refreshKey }: { notify: Notify; refreshKey: number }) {
  const [tokens, setTokens] = useState<PersonalAPIToken[]>([]);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState("");
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [newSecret, setNewSecret] = useState("");
  const [secretName, setSecretName] = useState("");
  const [secretAcknowledged, setSecretAcknowledged] = useState(false);
  const [secretCopyFailed, setSecretCopyFailed] = useState(false);
  const [pendingRevoke, setPendingRevoke] = useState<PersonalAPIToken | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await api.get<APITokenListResponse>("/api/user/api-tokens");
      if (response?.success === false) throw new Error(response.error || response.message || "API Token 列表加载失败");
      if (!Array.isArray(response?.tokens)) throw new Error("API Token 列表响应无效");
      setTokens(response.tokens);
    } catch (reason) {
      setError(messageOf(reason, "API Token 列表加载失败"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load, refreshKey]);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    const tokenName = name.trim();
    if (!tokenName) return;
    setWorking("create");
    setError("");
    try {
      const response = await api.post<APITokenCreateResponse>("/api/user/api-tokens", { name: tokenName });
      if (response?.success === false) throw new Error(response.error || response.message || "API Token 创建失败");
      if (!response?.token) throw new Error("服务端未返回 API Token 明文");
      setNewSecret(response.token);
      setSecretName(response.name || tokenName);
      setSecretAcknowledged(false);
      setSecretCopyFailed(false);
      setName("");
      notify("个人 API Token 已创建");
      await load();
    } catch (reason) {
      const message = messageOf(reason, "API Token 创建失败");
      setError(message);
      notify(message, "error");
    } finally {
      setWorking("");
    }
  };

  const copySecret = async () => {
    const copied = await copyText(newSecret, notify, "API Token");
    setSecretCopyFailed(!copied);
  };

  const closeSecret = () => {
    if (!secretAcknowledged) return;
    setNewSecret("");
    setSecretName("");
    setSecretAcknowledged(false);
    setSecretCopyFailed(false);
  };

  const revoke = async () => {
    if (!pendingRevoke) return;
    const token = pendingRevoke;
    setWorking(`revoke-${token.id}`);
    setError("");
    try {
      const response = await api.delete<{ success?: boolean; error?: string; message?: string }>(`/api/user/api-tokens/${token.id}`);
      if (response?.success === false) throw new Error(response.error || response.message || "API Token 吊销失败");
      setTokens((items) => items.filter((item) => item.id !== token.id));
      setPendingRevoke(null);
      notify("个人 API Token 已吊销");
    } catch (reason) {
      const message = messageOf(reason, "API Token 吊销失败");
      setError(message);
      notify(message, "error");
    } finally {
      setWorking("");
    }
  };

  return (
    <Surface className="account-panel account-api-panel">
      <PanelHeading icon={<Code2 size={19} />} title="个人 API Token" description="供 MCP 与个人自动化调用" trailing={<Badge tone="info">{tokens.length} 枚</Badge>} />
      <form className="account-token-create" onSubmit={create}>
        <Field label="Token 名称"><input required maxLength={64} value={name} onChange={(event) => setName(event.target.value)} placeholder="例如：部署脚本" /></Field>
        <Button type="submit" disabled={working !== "" || !name.trim()}>{working === "create" ? <Spinner label="正在创建" /> : <><Plus size={16} />创建 Token</>}</Button>
      </form>
      {error ? <ErrorState message={error} onRetry={!tokens.length ? () => void load() : undefined} /> : null}
      {loading ? <div className="account-loading"><Spinner label="正在加载 API Token" /></div> : null}
      {!loading && !error && tokens.length === 0 ? <EmptyState icon={<KeyRound size={22} />} title="还没有个人 API Token" description="创建后可用于受支持的自动化客户端" /> : null}
      {!loading && tokens.length ? (
        <div className="account-token-list">
          {tokens.map((token) => (
            <article key={token.id}>
              <span className="account-token-icon"><KeyRound size={17} /></span>
              <span className="account-token-main"><strong>{token.name}</strong><small><Clock3 size={12} />创建于 {formatDate(token.created_at)}</small></span>
              <span className="account-token-used"><small>最近使用</small><strong>{formatDate(token.last_used_at)}</strong></span>
              <Badge tone={token.last_used_at ? "good" : "neutral"}>{token.last_used_at ? "已使用" : "未使用"}</Badge>
              <IconButton type="button" label={`吊销 ${token.name}`} disabled={working !== ""} onClick={() => setPendingRevoke(token)}><Trash2 size={16} /></IconButton>
            </article>
          ))}
        </div>
      ) : null}
      {pendingRevoke ? <ConfirmDialog title="吊销个人 API Token" description={`“${pendingRevoke.name}”吊销后无法恢复，使用它的客户端会立即失去访问权限。`} confirmLabel="确认吊销" working={working === `revoke-${pendingRevoke.id}`} onCancel={() => setPendingRevoke(null)} onConfirm={() => void revoke()} /> : null}
      {newSecret ? (
        <Dialog title="保存个人 API Token" description="明文只显示这一次" onClose={closeSecret} dismissible={false} wide>
          <div className="form-stack">
            <div className="account-one-time-warning"><KeyRound size={20} /><span><strong>{secretName}</strong><p>关闭后无法再次查看，请立即保存到安全位置。</p></span></div>
            <div className="account-secret-box"><code>{newSecret}</code><IconButton type="button" label="复制新 API Token" onClick={() => void copySecret()}><Copy size={17} /></IconButton></div>
            {secretCopyFailed ? <ErrorState message="无法访问剪贴板，请手动选择并保存上方 Token。" /> : null}
            <label className="checkbox-row account-secret-ack"><input type="checkbox" checked={secretAcknowledged} onChange={(event) => setSecretAcknowledged(event.target.checked)} />我已将这个 Token 保存在安全位置</label>
            <div className="dialog-actions"><Button type="button" onClick={closeSecret} disabled={!secretAcknowledged}><Check size={16} />完成</Button></div>
          </div>
        </Dialog>
      ) : null}
    </Surface>
  );
}
