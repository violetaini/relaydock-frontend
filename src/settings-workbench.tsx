import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { getViewCache, invalidateViewCache, setViewCache } from "./view-cache";
import {
  Bell,
  Bot,
  Check,
  Clipboard,
  Code2,
  Copy,
  Cpu,
  Download,
  Eye,
  ExternalLink,
  FileJson,
  Gauge,
  ImageUp,
  KeyRound,
  Link2,
  LockKeyhole,
  Mail,
  Network,
  Palette,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Shield,
  SlidersHorizontal,
  TerminalSquare,
  Users,
  Video,
  X,
} from "lucide-react";
import { api, getToken } from "./api";
import { brandFaviconURL, brandLogoURL, DEFAULT_BRANDING, normalizeBranding, type Branding } from "./brand";
import { BackupPanel, DebugLogsPanel } from "./system-maintenance-panels";
import { TwoFactorSettings } from "./two-factor";
import type { RemoteServer, ServerListResponse } from "./types";
import { Badge, Button, ConfirmDialog, Dialog, ErrorState, Field, IconButton, PageHeader, Spinner, Surface, Toggle } from "./ui";
import { GitHubIcon, GoogleIcon, OIDCIcon } from "./oauth-icons";
import { WebSSHQuickCommandsEditor } from "./webssh-quick-commands-editor";
import { fetchWebSSHQuickCommands, saveWebSSHQuickCommands, type WebSSHQuickCommand } from "./webssh-quick-commands";
import "./settings-workbench.css";

type Notify = (message: string, tone?: "success" | "error") => void;

const MANAGEMENT_FEATURES_PATH = "/api/admin/system-settings/management-features";

async function loadManagementFeatures(): Promise<{ enable_management_features: boolean }> {
  return api.get<{ enable_management_features: boolean }>(MANAGEMENT_FEATURES_PATH);
}

async function saveManagementFeatures(enabled: boolean): Promise<unknown> {
  return api.put(MANAGEMENT_FEATURES_PATH, { enable_management_features: enabled });
}

interface UpdateInfo {
  current_version: string;
  latest_version: string;
  has_update: boolean;
  release_url: string;
  download_url: string;
  release_notes: string;
  deployment_mode?: "docker" | "standalone" | string;
  update_scope?: "none" | "backend_only" | "control_plane_only" | "full" | string;
  external_web_root?: boolean;
  product_release?: string;
  target_release?: string;
  api_contract?: string | number;
  managed_external_web?: boolean;
  transaction_state?: string;
  components?: UpdateComponent[];
  can_apply?: boolean;
  warning?: string;
}

interface UpdateComponent {
  name: string;
  label?: string;
  current_version?: string;
  target_version?: string;
  action?: string;
  status?: string;
  required?: boolean;
}

interface UpdateStatus {
  current_version: string;
  product_release?: string;
  target_release?: string;
  api_contract?: string | number;
  managed_external_web?: boolean;
  transaction_state?: string;
  components?: UpdateComponent[];
}

interface UpdateProgress {
  step: string;
  progress: number;
  message: string;
}

interface MihomoCoreStatus {
  ready: boolean;
  path: string;
  source: "env" | "managed" | "path" | "none" | string;
  current_version: string;
  target_version: string;
  manageable: boolean;
  update_available: boolean;
  latest_error?: string;
}

interface MihomoStatusResponse {
  success: boolean;
  status: MihomoCoreStatus;
}

interface MihomoVersionsResponse {
  success: boolean;
  current_version: string;
  target_version: string;
  latest_version: string;
  manageable: boolean;
  versions: string[];
}

interface ProbeDisguiseSettings {
  enabled: boolean;
  title: string;
  logo: string;
  block_login: boolean;
  server_ids: number[];
  // The API expands this into the current server IDs for display, while the
  // sentinel preserves automatic inclusion of servers created later.
  server_ids_default: boolean;
  show_name: boolean;
  metric_cpu: boolean;
  metric_mem: boolean;
  metric_disk: boolean;
  metric_traffic: boolean;
  metric_speed: boolean;
  show_welcome: boolean;
  hitokoto_enabled: boolean;
  hitokoto_api: string;
}

type BrandingAsset = "logo" | "favicon";

// Base64 data URLs add roughly one third to the original file size. Keep the
// client-side cap below the server's 1 MiB serialized-value limit.
const BRAND_ASSET_MAX_BYTES = 750 * 1024;
const BRAND_ASSET_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/svg+xml",
  "image/x-icon",
  "image/vnd.microsoft.icon",
]);

function isBrandAssetFile(file: File): boolean {
  if (BRAND_ASSET_TYPES.has(file.type)) return true;
  return /\.(?:png|jpe?g|webp|svg|ico)$/i.test(file.name);
}

async function readBrandAsset(file: File): Promise<string> {
  if (!isBrandAssetFile(file)) throw new Error("请上传 PNG、JPG、WEBP、SVG 或 ICO 图片");
  if (file.size > BRAND_ASSET_MAX_BYTES) throw new Error("品牌图片不能超过 750 KB");
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("读取品牌图片失败"));
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("读取品牌图片失败"));
    reader.readAsDataURL(file);
  });
}

type UpdateRunState = "idle" | "running" | "restarting" | "success" | "error";

function normalizedVersion(value: string): string {
  return value.trim().replace(/^v/i, "");
}

function normalizedRelease(value?: string): string {
  return normalizedVersion(value ?? "");
}

function updateTargetRelease(info: UpdateInfo): string {
  return info.target_release?.trim() || "";
}

function updateTargetLabel(info: UpdateInfo): string {
  return updateTargetRelease(info) || info.latest_version;
}

function updateCurrentLabel(info: UpdateInfo): string {
  return info.product_release?.trim() || info.current_version;
}

function updateComponentLabel(component: UpdateComponent): string {
  if (component.label?.trim()) return component.label.trim();
  const labels: Record<string, string> = {
    web: "前端",
    frontend: "前端",
    control_plane: "后端",
    backend: "后端",
    guard: "后端",
    agent: "后端",
    speedtester: "后端",
  };
  return labels[component.name] || component.name;
}

function updateComponentActionLabel(action?: string): string {
  switch (action?.toLowerCase()) {
    case "install":
    case "update":
    case "replace":
    case "upgrade":
      return "更新";
    case "unchanged":
    case "keep":
      return "保持";
    case "skip":
    case "skipped":
      return "跳过";
    case "remove":
      return "移除";
    default:
      return action?.trim() || "待确认";
  }
}

function updateComponentStatusLabel(status?: string): string {
  switch (status?.toLowerCase()) {
    case "pending": return "待更新";
    case "downloading": return "下载中";
    case "verified": return "已校验";
    case "staged": return "已暂存";
    case "staging":
    case "staging_web": return "暂存中";
    case "activating": return "启用中";
    case "active": return "已启用";
    case "current": return "当前";
    case "ready": return "已就绪";
    case "completed":
    case "complete":
    case "committed": return "已完成";
    case "rolling_back": return "回滚中";
    case "rolled_back": return "已回滚";
    case "recovery_required": return "需人工恢复";
    case "failed":
    case "error": return "失败";
    default: return status?.trim() || "待检查";
  }
}

function updateComponentStatusTone(status?: string): "good" | "warn" | "bad" | "info" | "neutral" {
  switch (status?.toLowerCase()) {
    case "active":
    case "current":
    case "ready":
    case "completed":
    case "complete":
    case "committed":
      return "good";
    case "failed":
    case "error":
    case "rolled_back":
    case "recovery_required":
      return "bad";
    case "pending":
      return "warn";
    case "downloading":
    case "verified":
    case "staged":
    case "staging":
    case "staging_web":
    case "activating":
    case "rolling_back":
      return "info";
    default:
      return "neutral";
  }
}

function updateChangesComponent(component: UpdateComponent): boolean {
  return ["install", "update", "replace", "upgrade", "remove"].includes(component.action?.toLowerCase() ?? "");
}

function visibleUpdateComponents(components?: UpdateComponent[]): UpdateComponent[] {
  const source = components ?? [];
  const frontend = source.filter((component) => ["web", "frontend"].includes(component.name));
  const backend = source.filter((component) => !["web", "frontend"].includes(component.name));
  const merge = (name: string, label: string, entries: UpdateComponent[]): UpdateComponent | null => {
    if (entries.length === 0) return null;
    const primary = entries.find((component) => component.name === name) ?? entries[0];
    const changing = entries.find(updateChangesComponent);
    return {
      ...primary,
      name,
      label,
      action: changing?.action ?? primary.action,
      status: changing?.status ?? primary.status,
      required: entries.some((component) => component.required),
    };
  };

  return [
    merge("control_plane", "后端", backend),
    merge("web", "前端", frontend),
  ].filter((component): component is UpdateComponent => component !== null);
}

function updateConfirmationDescription(info: UpdateInfo): string {
  const components = visibleUpdateComponents(info.components);
  const changed = components.filter(updateChangesComponent).map(updateComponentLabel);
  const unchanged = components.filter((component) => !updateChangesComponent(component)).map(updateComponentLabel);
  const transactionPrefix = info.managed_external_web ? "本次会在同一事务中" : "本次会";

  if (changed.length > 0) {
    const unchangedText = unchanged.length > 0 ? `；${unchanged.join("、")}保持当前版本` : "";
    return `${transactionPrefix}更新${changed.join("、")}${unchangedText}。所有发布文件下载和校验通过后才会切换，服务可能短暂重启，请确认已做好数据备份。`;
  }
  if (info.managed_external_web) {
    return "本次会以一个发布事务更新后端及前端。所有文件下载和校验通过后才会切换，服务可能短暂重启，请确认已做好数据备份。";
  }
  if (info.update_scope === "backend_only" || info.external_web_root) {
    return "本次会更新后端，但不会替换前端。更新包校验通过后服务会短暂重启，请确认已做好数据备份。";
  }
  return "更新包校验通过后将替换后端与内嵌面板，并短暂重启服务。数据库和现有配置会保留，建议已做好数据备份。";
}

function transactionHasFailed(state?: string): boolean {
  return ["failed", "error", "rollback", "rolledback", "rolled_back", "rollback_failed", "recovery_required"].includes(state?.toLowerCase() ?? "");
}

function transactionHasCommitted(state?: string): boolean {
  return ["committed", "complete", "completed", "success", "done"].includes(state?.toLowerCase() ?? "");
}

function reloadCurrentPageAfterFrontendRelease(): boolean {
  const runtime = globalThis as typeof globalThis & { process?: { env?: { NODE_ENV?: string } } };
  if (runtime.process?.env?.NODE_ENV === "test") return false;
  window.setTimeout(() => window.location.reload(), 650);
  return true;
}

function updateOverallProgress(progress: UpdateProgress): number {
  const downloadProgress = Math.min(100, Math.max(0, progress.progress || 0));
  switch (progress.step) {
    case "checking": return 5;
    case "downloading": return 10 + Math.round(downloadProgress * 0.55);
    case "staging_web": return 68;
    case "backing_up": return 76;
    case "replacing": return 84;
    case "activating": return 90;
    case "restarting": return 92;
    case "health_check": return 96;
    case "rolling_back": return 94;
    case "done": return 100;
    default: return downloadProgress;
  }
}

function updateScopeLabel(info: UpdateInfo): string {
  if (info.update_scope === "full") return "后端与前端";
  if (info.update_scope === "control_plane_only") return "后端与内嵌前端";
  if (info.update_scope === "backend_only") return "仅后端";
  if (info.deployment_mode === "docker" || info.update_scope === "none") return "容器镜像";
  return info.external_web_root ? "仅后端" : "后端与面板";
}

async function updateResponseError(response: Response): Promise<Error> {
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const body = await response.json().catch(() => null) as { error?: string; message?: string } | null;
    return new Error(body?.error || body?.message || `更新请求失败 (${response.status})`);
  }
  const body = await response.text().catch(() => "");
  return new Error(body.trim() || `更新请求失败 (${response.status})`);
}

function splitSSEEvents(buffer: string, flush = false): { events: string[]; rest: string } {
  const events: string[] = [];
  let rest = buffer;
  while (rest) {
    const lfIndex = rest.indexOf("\n\n");
    const crlfIndex = rest.indexOf("\r\n\r\n");
    const candidates = [lfIndex, crlfIndex].filter((index) => index >= 0);
    if (!candidates.length) break;
    const index = Math.min(...candidates);
    const separatorLength = crlfIndex === index ? 4 : 2;
    events.push(rest.slice(0, index));
    rest = rest.slice(index + separatorLength);
  }
  if (flush && rest.trim()) {
    events.push(rest);
    rest = "";
  }
  return { events, rest };
}

function parseUpdateProgress(rawEvent: string): UpdateProgress | null {
  const data = rawEvent
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart())
    .join("\n");
  if (!data) return null;
  const parsed = JSON.parse(data) as Partial<UpdateProgress>;
  if (typeof parsed.step !== "string" || typeof parsed.message !== "string") {
    throw new Error("更新服务返回了无法识别的进度数据");
  }
  return { step: parsed.step, progress: Number(parsed.progress) || 0, message: parsed.message };
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

interface SecuritySettings {
  login_rate_max_attempts: number;
  login_rate_window_minutes: number;
  login_rate_lock_minutes: number;
  brute_force_enabled: boolean;
  brute_force_max_failures: number;
  brute_force_window_minutes: number;
  brute_force_block_minutes: number;
  sub_rate_enabled: boolean;
  sub_rate_limit: number;
  sub_rate_window_minutes: number;
  skip_local_ip: boolean;
  turnstile_site_key: string;
  turnstile_secret_key: string;
}

interface PermissionSettings {
  pages: string[];
  quota_template: number;
  quota_override: number;
  quota_subscribe: number;
  routed_outbound_enabled: boolean;
  quota_routed_outbound: number;
  daily_limit_routed_outbound: number;
}

interface NotificationSettings {
  notify_enabled: boolean;
  telegram_use_user_bot?: boolean;
  telegram_bot_token: string;
  telegram_chat_id: string;
  email_enabled?: boolean;
  email_provider?: "smtp" | "resend" | "sendgrid" | "mailgun" | "webhook";
  email_from_name?: string;
  email_from_address?: string;
  email_to?: string;
  smtp_host?: string;
  smtp_port?: number;
  smtp_security?: "tls" | "starttls" | "none";
  smtp_username?: string;
  smtp_password?: string;
  smtp_skip_tls_verify?: boolean;
  email_api_key?: string;
  email_api_endpoint?: string;
  mailgun_domain?: string;
  mailgun_region?: "us" | "eu";
  notify_login: boolean;
  notify_subscribe_fetch: boolean;
  notify_daily_traffic: boolean;
  notify_server_offline: boolean;
  notify_server_online: boolean;
  notify_traffic_threshold: boolean;
  notify_daily_traffic_time: string;
  notify_traffic_threshold_percent: number;
  notify_traffic_threshold_80: boolean;
  notify_over_limit: boolean;
  notify_package_expiring: boolean;
  notify_package_expiring_days: number;
  notify_package_expired: boolean;
  notify_user_registered: boolean;
  notify_telegram_bound: boolean;
  notify_cert_result: boolean;
  notify_agent_long_offline: boolean;
  notify_agent_long_offline_minutes: number;
  notify_device_limit_exceeded: boolean;
  notify_server_tolerance_seconds: number;
}

interface TGBotSettings {
  enabled: boolean;
  bot_token: string;
  admin_tg_ids: number[];
  webapp_dev_preview: boolean;
  running: boolean;
  bot_url?: string;
}

interface UserSubscriptionConfig {
  force_sync_external: boolean;
  match_rule: "node_name" | "server_port" | "type_server_port";
  sync_scope: "saved_only" | "all";
  keep_node_name: boolean;
  cache_expire_minutes: number;
  sync_traffic: boolean;
  node_name_filter: string;
  append_sub_info: boolean;
  custom_rules_enabled: boolean;
  enable_short_link: boolean;
  use_new_template_system: boolean;
  enable_proxy_provider: boolean;
  node_order?: number[];
  proxy_groups_source_url: string;
  client_compatibility_mode: boolean;
}

const defaultSecurity: SecuritySettings = {
  login_rate_max_attempts: 5,
  login_rate_window_minutes: 60,
  login_rate_lock_minutes: 60,
  brute_force_enabled: true,
  brute_force_max_failures: 5,
  brute_force_window_minutes: 1440,
  brute_force_block_minutes: 1440,
  sub_rate_enabled: true,
  sub_rate_limit: 60,
  sub_rate_window_minutes: 1,
  skip_local_ip: true,
  turnstile_site_key: "",
  turnstile_secret_key: "",
};

const defaultPermissions: PermissionSettings = {
  pages: ["subscription", "generator", "nodes", "forwarding", "certificates", "templates", "subscribe-files", "custom-rules"], quota_template: 0, quota_override: 0, quota_subscribe: 0,
  routed_outbound_enabled: false, quota_routed_outbound: 2, daily_limit_routed_outbound: 5,
};

const defaultNotify: NotificationSettings = {
  notify_enabled: false, telegram_use_user_bot: false, telegram_bot_token: "", telegram_chat_id: "",
  email_enabled: false, email_provider: "smtp", email_from_name: "", email_from_address: "", email_to: "",
  smtp_host: "", smtp_port: 587, smtp_security: "starttls", smtp_username: "", smtp_password: "",
  smtp_skip_tls_verify: false, email_api_key: "", email_api_endpoint: "", mailgun_domain: "", mailgun_region: "us",
  notify_login: false,
  notify_subscribe_fetch: false, notify_daily_traffic: false, notify_server_offline: true,
  notify_server_online: true, notify_traffic_threshold: false, notify_daily_traffic_time: "09:00",
  notify_traffic_threshold_percent: 90, notify_traffic_threshold_80: false, notify_over_limit: true,
  notify_package_expiring: true, notify_package_expiring_days: 3, notify_package_expired: true,
  notify_user_registered: false, notify_telegram_bound: false, notify_cert_result: true,
  notify_agent_long_offline: true, notify_agent_long_offline_minutes: 10,
  notify_device_limit_exceeded: true, notify_server_tolerance_seconds: 60,
};

const defaultTGBot: TGBotSettings = {
  enabled: false,
  bot_token: "",
  admin_tg_ids: [],
  webapp_dev_preview: false,
  running: false,
  bot_url: "",
};

function parseTelegramAdminIDs(value: string): number[] {
  const entries = value.trim() ? value.trim().split(/[\s,]+/) : [];
  const ids = entries.map((entry) => Number(entry));
  if (ids.some((id) => !Number.isSafeInteger(id) || id <= 0)) {
    throw new Error("管理员 Telegram ID 必须是正整数");
  }
  return Array.from(new Set(ids));
}

function localMiniAppPreviewURL(): string {
  try {
    const current = new URL(location.href);
    const hostname = current.hostname.toLowerCase();
    if (hostname !== "localhost" && hostname !== "127.0.0.1" && hostname !== "::1") return "";
    return new URL("/tg-app", current.origin).toString();
  } catch {
    return "";
  }
}

const defaultUserSubscription: UserSubscriptionConfig = {
  force_sync_external: false,
  match_rule: "node_name",
  sync_scope: "saved_only",
  keep_node_name: true,
  cache_expire_minutes: 0,
  sync_traffic: false,
  node_name_filter: "剩余|流量|到期|订阅|时间|重置",
  append_sub_info: false,
  custom_rules_enabled: true,
  enable_short_link: false,
  use_new_template_system: true,
  enable_proxy_provider: false,
  proxy_groups_source_url: "",
  client_compatibility_mode: false,
};

const defaultProbeDisguise: ProbeDisguiseSettings = {
  enabled: true,
  title: "",
  logo: "",
  block_login: false,
  server_ids: [],
  server_ids_default: false,
  show_name: false,
  metric_cpu: true,
  metric_mem: true,
  metric_disk: true,
  metric_traffic: true,
  metric_speed: true,
  show_welcome: true,
  hitokoto_enabled: true,
  hitokoto_api: "",
};

function normalizeProbeDisguise(value: Partial<ProbeDisguiseSettings>): ProbeDisguiseSettings {
  return {
    ...defaultProbeDisguise,
    ...value,
    server_ids: Array.isArray(value.server_ids) ? value.server_ids.filter((id): id is number => Number.isInteger(id)) : [],
    server_ids_default: value.server_ids_default === true,
  };
}

function userSubscriptionPayload(config: UserSubscriptionConfig) {
  return {
    force_sync_external: config.force_sync_external,
    match_rule: config.match_rule,
    sync_scope: config.sync_scope,
    keep_node_name: config.keep_node_name,
    cache_expire_minutes: config.cache_expire_minutes,
    sync_traffic: config.sync_traffic,
    node_name_filter: config.node_name_filter,
    append_sub_info: config.append_sub_info,
    custom_rules_enabled: config.custom_rules_enabled,
    enable_short_link: config.enable_short_link,
    use_new_template_system: config.use_new_template_system,
    enable_proxy_provider: config.enable_proxy_provider,
    proxy_groups_source_url: config.proxy_groups_source_url.trim(),
    client_compatibility_mode: config.client_compatibility_mode,
  };
}

function messageOf(reason: unknown, fallback: string) {
  return reason instanceof Error && reason.message ? reason.message : fallback;
}

const SETTINGS_GROUPS = [
  { id: "settings-general", label: "基础" },
  { id: "settings-subscription", label: "订阅" },
  { id: "settings-security", label: "安全" },
  { id: "settings-permissions", label: "权限" },
  { id: "settings-oauth", label: "快捷登录" },
  { id: "settings-tgbot", label: "Telegram Bot" },
  { id: "settings-notifications", label: "通知" },
  { id: "settings-maintenance", label: "维护" },
] as const;

interface OAuthConfigState {
  github_enabled: boolean;
  github_client_id: string;
  github_client_secret: string;

  google_enabled: boolean;
  google_client_id: string;
  google_client_secret: string;

  oidc_enabled: boolean;
  oidc_issuer: string;
  oidc_client_id: string;
  oidc_client_secret: string;
  oidc_display_name: string;

  auto_register: boolean;
  auto_link_email: boolean;

  callback_urls?: Record<string, string>;
}

const defaultOAuthConfig: OAuthConfigState = {
  github_enabled: false,
  github_client_id: "",
  github_client_secret: "",

  google_enabled: false,
  google_client_id: "",
  google_client_secret: "",

  oidc_enabled: false,
  oidc_issuer: "",
  oidc_client_id: "",
  oidc_client_secret: "",
  oidc_display_name: "OIDC",

  auto_register: true,
  auto_link_email: true,
};

type SettingsGroupID = typeof SETTINGS_GROUPS[number]["id"];

function settingsTabID(groupID: SettingsGroupID): string {
  return `${groupID}-tab`;
}

interface SettingsBundleResponse {
  success?: boolean;
  data?: Record<string, unknown>;
  errors?: Record<string, string>;
}

interface SettingsWorkbenchCache {
  masterURL: string;
  agentMasterURL?: string;
  theme: string;
  wallpaper: string;
  branding: Branding;
  intervals: { speed_collect_interval: number; traffic_collect_interval: number; traffic_check_interval: number; heartbeat_interval: number; report_interval: number };
  dashboardRefreshMs: number;
  probe: ProbeDisguiseSettings;
  servers: RemoteServer[];
  shortLink: boolean;
  prefix: { enabled: boolean; left: string; right: string };
  overrideScripts: boolean;
  outputFormat: "yaml" | "json";
  silent: { silent_mode: boolean; silent_mode_timeout: number };
  features: boolean;
  rootShortLinks: boolean;
  agentLog: boolean;
  defaultTemplate: string;
  templates: string[];
  redeemTemplate: string;
  security: SecuritySettings;
  requireEncryption: boolean;
  permissions: PermissionSettings;
  notifications: NotificationSettings;
  tgBot: TGBotSettings;
  apiToken: string;
  userSubscription: UserSubscriptionConfig;
  oauthConfig: OAuthConfigState;
  panelAutoUpdate: boolean;
  serverRecycleDays: number;
}

export function SettingsWorkbenchPage({ notify, onBrandingChange, onWallpaperChange, telegramGroup = false }: { notify: Notify; telegramGroup?: boolean; onBrandingChange?: (branding: Branding) => void; onWallpaperChange?: (wallpaper: string) => void }) {
  const initialCache = useMemo(() => getViewCache<SettingsWorkbenchCache>("settings-workbench"), []);
  const [loading, setLoading] = useState(() => !initialCache);
  const [loaded, setLoaded] = useState(() => Boolean(initialCache));
  const [saving, setSaving] = useState<Set<string>>(() => new Set());
  const savingRef = useRef<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [loadFailures, setLoadFailures] = useState<string[]>([]);
  const [masterURL, setMasterURL] = useState(() => initialCache?.masterURL ?? "");
  const [agentMasterURL, setAgentMasterURL] = useState(() => initialCache?.agentMasterURL ?? "");
  const [theme, setTheme] = useState(() => initialCache?.theme ?? "flat");
  const [wallpaper, setWallpaper] = useState(() => initialCache?.wallpaper ?? "");
  const [videoUploading, setVideoUploading] = useState(false);
  const [branding, setBranding] = useState<Branding>(() => initialCache?.branding ?? DEFAULT_BRANDING);
  const [intervals, setIntervals] = useState(() => initialCache?.intervals ?? { speed_collect_interval: 3, traffic_collect_interval: 60, traffic_check_interval: 120, heartbeat_interval: 30, report_interval: 1 });
  const [dashboardRefreshMs, setDashboardRefreshMs] = useState(() => initialCache?.dashboardRefreshMs ?? 1000);
  const [probe, setProbe] = useState<ProbeDisguiseSettings>(() => initialCache?.probe ?? defaultProbeDisguise);
  const [servers, setServers] = useState<RemoteServer[]>(() => initialCache?.servers ?? []);
  const [probeServerPickerOpen, setProbeServerPickerOpen] = useState(false);
  const [probeServerDraft, setProbeServerDraft] = useState<number[]>([]);
  const [probeServerSearch, setProbeServerSearch] = useState("");
  const [shortLink, setShortLink] = useState(() => initialCache?.shortLink ?? true);
  const [prefix, setPrefix] = useState(() => initialCache?.prefix ?? { enabled: false, left: "「", right: "」" });
  const [overrideScripts, setOverrideScripts] = useState(() => initialCache?.overrideScripts ?? false);
  const [outputFormat, setOutputFormat] = useState<"yaml" | "json">(() => initialCache?.outputFormat ?? "yaml");
  const [silent, setSilent] = useState(() => initialCache?.silent ?? { silent_mode: false, silent_mode_timeout: 15 });
  const [features, setFeatures] = useState(() => initialCache?.features ?? true);
  const [rootShortLinks, setRootShortLinks] = useState(() => initialCache?.rootShortLinks ?? false);
  const [agentLog, setAgentLog] = useState(() => initialCache?.agentLog ?? false);
  const [defaultTemplate, setDefaultTemplate] = useState(() => initialCache?.defaultTemplate ?? "");
  const [templates, setTemplates] = useState<string[]>(() => initialCache?.templates ?? []);
  const [redeemTemplate, setRedeemTemplate] = useState(() => initialCache?.redeemTemplate ?? "");
  const [security, setSecurity] = useState<SecuritySettings>(() => initialCache?.security ?? defaultSecurity);
  const [requireEncryption, setRequireEncryption] = useState(() => initialCache?.requireEncryption ?? false);
  const [permissions, setPermissions] = useState<PermissionSettings>(() => initialCache?.permissions ?? defaultPermissions);
  const [notifications, setNotifications] = useState<NotificationSettings>(() => initialCache?.notifications ?? defaultNotify);
  const [tgBot, setTGBot] = useState<TGBotSettings>(() => initialCache?.tgBot ?? defaultTGBot);
  const [tgBotAdminIDs, setTGBotAdminIDs] = useState<number[]>(() => initialCache?.tgBot.admin_tg_ids ?? []);
  const [tgBotAdminIDDraft, setTGBotAdminIDDraft] = useState("");
  const tgBotPreviewURL = localMiniAppPreviewURL();
  const [userSubscription, setUserSubscription] = useState<UserSubscriptionConfig>(() => initialCache?.userSubscription ?? defaultUserSubscription);
  const [oauthConfig, setOAuthConfig] = useState<OAuthConfigState>(() => initialCache?.oauthConfig ?? defaultOAuthConfig);
  const [apiToken, setApiToken] = useState(() => initialCache?.apiToken ?? "");
  const [confirmTokenReset, setConfirmTokenReset] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [updateChecking, setUpdateChecking] = useState(true);
  const [updateCheckError, setUpdateCheckError] = useState("");
  const [updateRunState, setUpdateRunState] = useState<UpdateRunState>("idle");
  const [updateProgress, setUpdateProgress] = useState<UpdateProgress | null>(null);
  const [updateLog, setUpdateLog] = useState<UpdateProgress[]>([]);
  const [updateRunError, setUpdateRunError] = useState("");
  const [confirmUpdate, setConfirmUpdate] = useState(false);
  const [panelAutoUpdate, setPanelAutoUpdate] = useState(() => initialCache?.panelAutoUpdate ?? true);
  const [panelAutoUpdateSaving, setPanelAutoUpdateSaving] = useState(false);
  const [serverRecycleDays, setServerRecycleDays] = useState(() => initialCache?.serverRecycleDays ?? 7);
  const [websshQuickCommandsReadOnly, setWebsshQuickCommandsReadOnly] = useState(false);
  const [mihomoStatus, setMihomoStatus] = useState<MihomoCoreStatus | null>(null);
  const [mihomoLoading, setMihomoLoading] = useState(true);
  const [mihomoWorking, setMihomoWorking] = useState(false);
  const [mihomoError, setMihomoError] = useState("");
  const [mihomoVersionModalOpen, setMihomoVersionModalOpen] = useState(false);
  const [activeGroup, setActiveGroup] = useState<SettingsGroupID>(telegramGroup ? "settings-tgbot" : "settings-general");
  const [visitedGroups, setVisitedGroups] = useState<Set<SettingsGroupID>>(() => new Set([telegramGroup ? "settings-tgbot" : "settings-general"]));
  useEffect(() => {
    if (telegramGroup) {
      setActiveGroup("settings-tgbot");
      setVisitedGroups((prev) => prev.has("settings-tgbot") ? prev : new Set(prev).add("settings-tgbot"));
    }
  }, [telegramGroup]);
  useEffect(() => {
    setVisitedGroups((prev) => prev.has(activeGroup) ? prev : new Set(prev).add(activeGroup));
  }, [activeGroup]);
  const groupTabRefs = useRef<Partial<Record<SettingsGroupID, HTMLButtonElement | null>>>({});
  const maintenanceLoadedRef = useRef(false);

  const selectSettingsGroup = (groupID: SettingsGroupID, focus = false) => {
    setActiveGroup(groupID);
    if (focus) groupTabRefs.current[groupID]?.focus();
  };

  const handleSettingsGroupKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % SETTINGS_GROUPS.length;
    if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + SETTINGS_GROUPS.length) % SETTINGS_GROUPS.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = SETTINGS_GROUPS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    selectSettingsGroup(SETTINGS_GROUPS[nextIndex].id, true);
  };

  const knownProbeServerIDs = servers.map((server) => server.id);
  const knownProbeServerIDSet = new Set(knownProbeServerIDs);
  const validProbeServerIDs = (ids: number[]) => Array.from(new Set(ids.filter((id) => knownProbeServerIDSet.has(id))));
  const selectedProbeServerIDs = probe.server_ids_default ? knownProbeServerIDs : validProbeServerIDs(probe.server_ids);
  const selectedProbeServerCount = selectedProbeServerIDs.length;

  const openProbeServerPicker = () => {
    setProbeServerDraft(selectedProbeServerIDs);
    setProbeServerSearch("");
    setProbeServerPickerOpen(true);
  };

  const visibleProbeServers = servers.filter((server) => {
    const query = probeServerSearch.trim().toLocaleLowerCase();
    if (!query) return true;
    return [server.name, server.ip_address, server.domain].filter(Boolean).join(" ").toLocaleLowerCase().includes(query);
  });
  const visibleProbeServerDraft = validProbeServerIDs(probeServerDraft);
  const allProbeServersSelected = knownProbeServerIDs.length > 0 && knownProbeServerIDs.every((id) => visibleProbeServerDraft.includes(id));

  const toggleProbeServer = (serverID: number) => {
    setProbeServerDraft((current) => {
      const currentIDs = validProbeServerIDs(current);
      return currentIDs.includes(serverID)
        ? currentIDs.filter((id) => id !== serverID)
        : [...currentIDs, serverID];
    });
  };

  const toggleAllProbeServers = () => {
    setProbeServerDraft(allProbeServersSelected ? [] : knownProbeServerIDs);
  };

  const load = useCallback(async (quiet = false) => {
    if (!quiet) {
      setLoading(true);
      setLoaded(false);
    }
    setError("");
    setLoadFailures([]);
    try {
      const failures: string[] = [];
      let successes = 0;
      let agentMasterURLValue: string | undefined;
      let panelAutoUpdateValue: boolean | undefined;
      let serverRecycleDaysValue: number | undefined;

      const applyLoadedSettings = (
        master: { master_url: string },
        themeData: { default_theme: string },
        wall: { login_wallpaper: string },
        brandingData: Branding,
        intervalData: typeof intervals,
        refreshData: { refetch_interval_ms: number },
        probeData: ProbeDisguiseSettings,
        serverData: ServerListResponse,
        shortData: { enable_short_link: boolean },
        prefixData: typeof prefix,
        overrideData: { enable_override_scripts: boolean },
        formatData: { subscription_output_format: string },
        silentData: typeof silent,
        featureData: { enable_management_features: boolean },
        rootLinksData: { enable_root_short_links: boolean },
        logData: { agent_log_enabled: boolean },
        templateData: { templates?: string[] },
        defaultTemplateData: { default_template_filename: string },
        redeemData: { redeem_template: string },
        secData: SecuritySettings,
        encryptData: { require_encryption: boolean },
        permissionData: { config: PermissionSettings },
        notifyData: NotificationSettings,
        tgBotData: TGBotSettings,
        tokenData: { token: string },
        userSubscriptionData: UserSubscriptionConfig,
        oauthData: OAuthConfigState,
      ) => {
        const loadedServers = serverData.servers ?? [];
        const loadedProbe = normalizeProbeDisguise(probeData);
        const loadedServerIDs = new Set(loadedServers.map((server) => server.id));
        const loadedBranding = normalizeBranding(brandingData);
        const nextMasterURL = master.master_url || location.origin;
        const nextProbe: ProbeDisguiseSettings = {
          ...loadedProbe,
          server_ids: loadedProbe.server_ids_default
            ? loadedServers.map((server) => server.id)
            : loadedProbe.server_ids.filter((id) => loadedServerIDs.has(id)),
        };
        const nextOutputFormat: "yaml" | "json" = formatData.subscription_output_format === "json" ? "json" : "yaml";
        const nextPermissions: PermissionSettings = {
          ...permissionData.config,
          pages: [...new Set(permissionData.config.pages.map(page => page === "generator" ? "subscribe-files" : page))],
        };
        const nextTGBot: TGBotSettings = { ...defaultTGBot, ...tgBotData, admin_tg_ids: tgBotData.admin_tg_ids ?? [] };

        setMasterURL(nextMasterURL); setTheme(themeData.default_theme); setWallpaper(wall.login_wallpaper); setBranding(loadedBranding);
        if (!failures.includes("默认主题")) document.documentElement.dataset.styleTheme = themeData.default_theme;
        if (!failures.includes("项目品牌")) onBrandingChange?.(loadedBranding);
        if (!failures.includes("登录壁纸")) onWallpaperChange?.(wall.login_wallpaper);
        setIntervals(intervalData); setDashboardRefreshMs(refreshData.refetch_interval_ms); setProbe(nextProbe); setServers(loadedServers); setShortLink(shortData.enable_short_link);
        setPrefix(prefixData); setOverrideScripts(overrideData.enable_override_scripts); setOutputFormat(nextOutputFormat);
        setSilent(silentData); setFeatures(featureData.enable_management_features); setRootShortLinks(rootLinksData.enable_root_short_links); setAgentLog(logData.agent_log_enabled);
        setTemplates(templateData.templates ?? []); setDefaultTemplate(defaultTemplateData.default_template_filename); setRedeemTemplate(redeemData.redeem_template);
        setSecurity(secData); setRequireEncryption(encryptData.require_encryption); setPermissions(nextPermissions); setNotifications(notifyData);
        setTGBot(nextTGBot); setTGBotAdminIDs(tgBotData.admin_tg_ids ?? []); setTGBotAdminIDDraft("");
        setApiToken(tokenData.token); setUserSubscription(userSubscriptionData); setOAuthConfig(oauthData);
        if (typeof agentMasterURLValue === "string") {
          setAgentMasterURL(agentMasterURLValue);
        }
        if (typeof panelAutoUpdateValue === "boolean") {
          setPanelAutoUpdate(panelAutoUpdateValue);
        }
        if (typeof serverRecycleDaysValue === "number") {
          setServerRecycleDays(serverRecycleDaysValue);
        }
        setLoaded(successes > 0);
        setLoadFailures(failures);
        if (failures.length) {
          setError(successes > 0
            ? `部分设置未能加载：${failures.join("、")}。其余设置仍可查看，保存前请先重试。`
            : "全部设置加载失败，请检查控制端后重试。");
        } else {
          setViewCache<SettingsWorkbenchCache>("settings-workbench", {
            masterURL: nextMasterURL,
            agentMasterURL: typeof agentMasterURLValue === "string" ? agentMasterURLValue : agentMasterURL,
            theme: themeData.default_theme,
            wallpaper: wall.login_wallpaper,
            branding: loadedBranding,
            intervals: intervalData,
            dashboardRefreshMs: refreshData.refetch_interval_ms,
            probe: nextProbe,
            servers: loadedServers,
            shortLink: shortData.enable_short_link,
            prefix: prefixData,
            overrideScripts: overrideData.enable_override_scripts,
            outputFormat: nextOutputFormat,
            silent: silentData,
            features: featureData.enable_management_features,
            rootShortLinks: rootLinksData.enable_root_short_links,
            agentLog: logData.agent_log_enabled,
            defaultTemplate: defaultTemplateData.default_template_filename,
            templates: templateData.templates ?? [],
            redeemTemplate: redeemData.redeem_template,
            security: secData,
            requireEncryption: encryptData.require_encryption,
            permissions: nextPermissions,
            notifications: notifyData,
            tgBot: nextTGBot,
            apiToken: tokenData.token,
            userSubscription: userSubscriptionData,
            oauthConfig: oauthData,
            panelAutoUpdate: typeof panelAutoUpdateValue === "boolean" ? panelAutoUpdateValue : panelAutoUpdate,
            serverRecycleDays: typeof serverRecycleDaysValue === "number" ? serverRecycleDaysValue : serverRecycleDays,
          });
        }
      };

      // 优先走聚合接口（1 次 HTTP 往返替代 28 次分散请求）；旧版控制端或测试环境自动平滑降级。
      let bundleData: Record<string, unknown> | null = null;
      let bundleErrors: Record<string, string> | undefined;
      try {
        const bundle = await api.get<SettingsBundleResponse>("/api/admin/system-settings/bundle");
        if (bundle?.success && bundle.data && typeof bundle.data === "object") {
          bundleData = bundle.data;
          bundleErrors = bundle.errors;
        }
      } catch {
        bundleData = null;
      }

      if (bundleData) {
        const fromBundle = <T,>(key: string, label: string, fallback: T): T => {
          if (Object.prototype.hasOwnProperty.call(bundleData, key) && bundleData[key] != null) {
            successes += 1;
            return bundleData[key] as T;
          }
          failures.push(label);
          return fallback;
        };
        const agentMasterBundle = bundleData.agent_master_url as { agent_master_url?: string } | undefined;
        if (typeof agentMasterBundle?.agent_master_url === "string") {
          agentMasterURLValue = agentMasterBundle.agent_master_url;
        }
        const autoUpdateBundle = bundleData.panel_auto_update as { auto_update_panel?: boolean } | undefined;
        if (typeof autoUpdateBundle?.auto_update_panel === "boolean") {
          panelAutoUpdateValue = autoUpdateBundle.auto_update_panel;
        }
        const recycleBundle = bundleData.server_recycle_bin as { server_recycle_retention_days?: number } | undefined;
        if (typeof recycleBundle?.server_recycle_retention_days === "number") {
          serverRecycleDaysValue = recycleBundle.server_recycle_retention_days;
        }
        const quickCommandsBundle = bundleData.webssh_quick_commands as { commands?: WebSSHQuickCommand[] } | undefined;
        if (Array.isArray(quickCommandsBundle?.commands)) {
          saveWebSSHQuickCommands(quickCommandsBundle.commands);
          setWebsshQuickCommandsReadOnly(false);
        } else if (bundleErrors?.webssh_quick_commands === "Forbidden") {
          setWebsshQuickCommandsReadOnly(true);
        }
        applyLoadedSettings(
          fromBundle("master_url", "公开 URL", { master_url: location.origin }),
          fromBundle("default_theme", "默认主题", { default_theme: "flat" }),
          fromBundle("login_wallpaper", "登录壁纸", { login_wallpaper: "" }),
          fromBundle("branding", "项目品牌", DEFAULT_BRANDING),
          fromBundle("intervals", "采集间隔", { speed_collect_interval: 3, traffic_collect_interval: 60, traffic_check_interval: 120, heartbeat_interval: 30, report_interval: 1 }),
          fromBundle("refetch_interval", "看板刷新", { refetch_interval_ms: 1000 }),
          fromBundle("probe_disguise", "公开探针", defaultProbeDisguise),
          fromBundle("remote_servers", "服务器列表", { success: false, servers: [] }),
          fromBundle("short_link", "订阅短链", { enable_short_link: true }),
          fromBundle("node_name_multiplier_prefix", "节点名前缀", { enabled: false, left: "「", right: "」" }),
          fromBundle("override_scripts", "覆写脚本", { enable_override_scripts: false }),
          fromBundle("subscription_output_format", "订阅格式", { subscription_output_format: "yaml" }),
          fromBundle("silent_mode", "静默模式", { silent_mode: false, silent_mode_timeout: 15 }),
          fromBundle("management_features", "管理功能", { enable_management_features: true }),
          fromBundle("root_short_links", "根路径短链", { enable_root_short_links: false }),
          fromBundle("agent_log", "Agent 日志", { agent_log_enabled: false }),
          fromBundle("rule_templates", "规则模板", { templates: [] }),
          fromBundle("default_template", "默认模板", { default_template_filename: "" }),
          fromBundle("redeem_template", "兑换模板", { redeem_template: "" }),
          fromBundle("security_settings", "登录安全", defaultSecurity),
          fromBundle("require_encryption", "传输加密", { require_encryption: false }),
          fromBundle("user_permissions", "用户权限", { config: defaultPermissions }),
          fromBundle("notify_config", "通知设置", defaultNotify),
          fromBundle("tgbot", "Telegram Bot", defaultTGBot),
          fromBundle("api_token", "API Token", { token: "" }),
          fromBundle("user_config", "用户订阅", defaultUserSubscription),
          fromBundle("oauth_config", "快捷登录", defaultOAuthConfig),
        );
        return;
      }

      const tolerant = async <T,>(label: string, operation: Promise<T>, fallback: T): Promise<T> => {
        try {
          const value = await operation;
          successes += 1;
          return value;
        } catch {
          failures.push(label);
          return fallback;
        }
      };
      const [master, themeData, wall, brandingData, intervalData, refreshData, probeData, serverData, shortData, prefixData, overrideData, formatData, silentData, featureData, rootLinksData, logData, templateData, defaultTemplateData, redeemData, secData, encryptData, permissionData, notifyData, tgBotData, tokenData, userSubscriptionData, oauthData] = await Promise.all([
        tolerant("公开 URL", api.get<{ master_url: string }>("/api/admin/system-settings/master-url"), { master_url: location.origin }),
        tolerant("默认主题", api.get<{ default_theme: string }>("/api/admin/system-settings/default-theme"), { default_theme: "flat" }),
        tolerant("登录壁纸", api.get<{ login_wallpaper: string }>("/api/admin/system-settings/login-wallpaper"), { login_wallpaper: "" }),
        tolerant("项目品牌", api.get<Branding>("/api/admin/system-settings/branding"), DEFAULT_BRANDING),
        tolerant("采集间隔", api.get<typeof intervals>("/api/admin/system-settings/intervals"), { speed_collect_interval: 3, traffic_collect_interval: 60, traffic_check_interval: 120, heartbeat_interval: 30, report_interval: 1 }),
        tolerant("看板刷新", api.get<{ refetch_interval_ms: number }>("/api/system-config/refetch-interval"), { refetch_interval_ms: 1000 }),
        tolerant("公开探针", api.get<ProbeDisguiseSettings>("/api/admin/system-settings/probe-disguise"), defaultProbeDisguise),
        tolerant("服务器列表", api.get<ServerListResponse>("/api/admin/remote-servers"), { success: false, servers: [] }),
        tolerant("订阅短链", api.get<{ enable_short_link: boolean }>("/api/admin/system-settings/short-link"), { enable_short_link: true }),
        tolerant("节点名前缀", api.get<typeof prefix>("/api/admin/system-settings/node-name-multiplier-prefix"), { enabled: false, left: "「", right: "」" }),
        tolerant("覆写脚本", api.get<{ enable_override_scripts: boolean }>("/api/admin/system-settings/override-scripts"), { enable_override_scripts: false }),
        tolerant("订阅格式", api.get<{ subscription_output_format: string }>("/api/admin/system-settings/subscription-output-format"), { subscription_output_format: "yaml" }),
        tolerant("静默模式", api.get<typeof silent>("/api/admin/system-settings/silent-mode"), { silent_mode: false, silent_mode_timeout: 15 }),
        tolerant("管理功能", loadManagementFeatures(), { enable_management_features: true }),
        tolerant("根路径短链", api.get<{ enable_root_short_links: boolean }>("/api/admin/system-settings/root-short-links"), { enable_root_short_links: false }),
        tolerant("Agent 日志", api.get<{ agent_log_enabled: boolean }>("/api/admin/system-settings/agent-log"), { agent_log_enabled: false }),
        tolerant("规则模板", api.get<{ templates?: string[] }>("/api/admin/rule-templates"), { templates: [] }),
        tolerant("默认模板", api.get<{ default_template_filename: string }>("/api/admin/system-settings/default-template"), { default_template_filename: "" }),
        tolerant("兑换模板", api.get<{ redeem_template: string }>("/api/admin/system-settings/redeem-template"), { redeem_template: "" }),
        tolerant("登录安全", api.get<SecuritySettings>("/api/admin/security-settings"), defaultSecurity),
        tolerant("传输加密", api.get<{ require_encryption: boolean }>("/api/admin/system-settings/require-encryption"), { require_encryption: false }),
        tolerant("用户权限", api.get<{ config: PermissionSettings }>("/api/admin/system-settings/user-permissions"), { config: defaultPermissions }),
        tolerant("通知设置", api.get<NotificationSettings>("/api/admin/notify-config"), defaultNotify),
        tolerant("Telegram Bot", api.get<TGBotSettings>("/api/admin/system-settings/tgbot"), defaultTGBot),
        tolerant("API Token", api.get<{ token: string }>("/api/admin/system-settings/api-token"), { token: "" }),
        tolerant("用户订阅", api.get<UserSubscriptionConfig>("/api/user/config"), defaultUserSubscription),
        tolerant("快捷登录", api.get<OAuthConfigState>("/api/admin/oauth/config"), defaultOAuthConfig),
      ]);
      applyLoadedSettings(master, themeData, wall, brandingData, intervalData, refreshData, probeData, serverData, shortData, prefixData, overrideData, formatData, silentData, featureData, rootLinksData, logData, templateData, defaultTemplateData, redeemData, secData, encryptData, permissionData, notifyData, tgBotData, tokenData, userSubscriptionData, oauthData);
      void api.get<{ agent_master_url?: string }>("/api/admin/system-settings/agent-master-url")
        .then((response) => {
          if (typeof response?.agent_master_url === "string") {
            setAgentMasterURL(response.agent_master_url);
          }
        })
        .catch(() => {
          // Keep empty fallback (reuse master_url) when optional agent-master-url endpoint is absent.
        });
      void api.get<{ auto_update_panel?: boolean }>("/api/admin/system-settings/panel-auto-update")
        .then((response) => {
          if (typeof response?.auto_update_panel === "boolean") {
            setPanelAutoUpdate(response.auto_update_panel);
          }
        })
        .catch(() => {
          // Keep default-enabled fallback when optional auto-update endpoint is absent.
        });
      void api.get<{ server_recycle_retention_days?: number }>("/api/admin/system-settings/server-recycle-bin")
        .then((response) => {
          if (typeof response?.server_recycle_retention_days === "number") {
            setServerRecycleDays(response.server_recycle_retention_days);
          }
        })
        .catch(() => {
          // Keep 7-day default fallback when optional recycle-bin setting endpoint is absent.
        });
      void fetchWebSSHQuickCommands().then((res) => {
        if (res.forbidden) setWebsshQuickCommandsReadOnly(true);
      });
    } catch (reason) {
      setLoadFailures(["全部设置"]);
      setError(messageOf(reason, "设置加载失败"));
    } finally { setLoading(false); }
  }, [onBrandingChange, onWallpaperChange]);

  const checkUpdate = useCallback(async (): Promise<UpdateInfo | null> => {
    setUpdateChecking(true);
    setUpdateCheckError("");
    try {
      const info = await api.get<UpdateInfo>("/api/admin/update/check");
      setUpdateInfo(info);
      return info;
    } catch (reason) {
      setUpdateCheckError(messageOf(reason, "检查更新失败"));
      return null;
    } finally {
      setUpdateChecking(false);
    }
  }, []);

  const loadMihomoStatus = useCallback(async () => {
    setMihomoLoading(true);
    setMihomoError("");
    try {
      const response = await api.get<MihomoStatusResponse>("/api/admin/speedtest/mihomo-status");
      setMihomoStatus(response.status);
    } catch (reason) {
      setMihomoError(messageOf(reason, "读取 Mihomo 状态失败"));
    } finally {
      setMihomoLoading(false);
    }
  }, []);

  const togglePanelAutoUpdate = async (enabled: boolean) => {
    if (panelAutoUpdateSaving) return;
    setPanelAutoUpdateSaving(true);
    try {
      const saved = await api.put<{ auto_update_panel?: boolean }>("/api/admin/system-settings/panel-auto-update", {
        auto_update_panel: enabled,
      });
      const next = typeof saved?.auto_update_panel === "boolean" ? saved.auto_update_panel : enabled;
      setPanelAutoUpdate(next);
      invalidateViewCache("settings-workbench");
      notify(next ? "已开启面板自动更新" : "已关闭面板自动更新");
    } catch (reason) {
      notify(messageOf(reason, "更新面板自动更新设置失败"), "error");
    } finally {
      setPanelAutoUpdateSaving(false);
    }
  };

  useEffect(() => {
    void load(Boolean(initialCache));
  }, [initialCache, load]);

  useEffect(() => {
    if (activeGroup !== "settings-maintenance" || maintenanceLoadedRef.current) return;
    maintenanceLoadedRef.current = true;
    void checkUpdate();
    void loadMihomoStatus();
  }, [activeGroup, checkUpdate, loadMihomoStatus]);

  const installMihomo = async (targetVersion?: string) => {
    setMihomoWorking(true);
    setMihomoError("");
    try {
      const response = targetVersion
        ? await api.post<MihomoStatusResponse>("/api/admin/speedtest/mihomo/install", { version: targetVersion })
        : await api.post<MihomoStatusResponse>("/api/admin/speedtest/mihomo/install");
      setMihomoStatus(response.status);
      notify(response.status.current_version
        ? `主控 Mihomo ${response.status.current_version} 已就绪`
        : "主控 Mihomo 已安装");
      return true;
    } catch (reason) {
      const message = messageOf(reason, "Mihomo 安装失败");
      setMihomoError(message);
      notify(message, "error");
      return false;
    } finally {
      setMihomoWorking(false);
    }
  };

  const runSettingBatch = async (operations: Array<{ label: string; run: () => Promise<unknown> }>) => {
    const results = await Promise.allSettled(operations.map((operation) => operation.run()));
    const failed = operations.filter((_, index) => results[index].status === "rejected").map((operation) => operation.label);
    if (!failed.length) return;
    const succeeded = operations.length - failed.length;
    await load();
    throw new Error(`${failed.join("、")}保存失败${succeeded ? `，其余 ${succeeded} 项可能已生效` : ""}；已重新读取控制端实际配置。`);
  };

  const save = async (key: string, operation: () => Promise<unknown>, message: string) => {
    if (savingRef.current.size > 0) return;
    savingRef.current.add(key);
    setSaving(new Set(savingRef.current));
    setError("");
    try { await operation(); invalidateViewCache("settings-workbench"); notify(message); }
    catch (reason) { const text = messageOf(reason, "保存失败"); setError(text); notify(text, "error"); }
    finally {
      savingRef.current.delete(key);
      setSaving(new Set(savingRef.current));
    }
  };

  const saveGeneral = (event: FormEvent) => {
    event.preventDefault();
    void save("general", async () => {
      const normalizedRefreshMs = Number.isFinite(dashboardRefreshMs) ? Math.min(60000, Math.max(1000, dashboardRefreshMs)) : 1000;
      const reportInterval = Math.round(normalizedRefreshMs / 1000);
      const probePayload: Partial<ProbeDisguiseSettings> = { ...probe };
      if (probe.server_ids_default) {
        delete probePayload.server_ids;
      } else {
        probePayload.server_ids = validProbeServerIDs(probe.server_ids);
      }
      const savedBranding = normalizeBranding(branding);
      await runSettingBatch([
        { label: "公开 URL", run: () => api.put("/api/admin/system-settings/master-url", { master_url: masterURL.trim().replace(/\/$/, "") }) },
        { label: "Agent 接入地址", run: () => api.put("/api/admin/system-settings/agent-master-url", { agent_master_url: agentMasterURL.trim().replace(/\/$/, "") }) },
        { label: "默认主题", run: () => api.put("/api/admin/system-settings/default-theme", { default_theme: theme }) },
        { label: "登录壁纸", run: () => api.put("/api/admin/system-settings/login-wallpaper", { login_wallpaper: wallpaper.trim() }) },
        { label: "项目品牌", run: () => api.put("/api/admin/system-settings/branding", savedBranding) },
        { label: "采集间隔", run: () => api.put("/api/admin/system-settings/intervals", { ...intervals, report_interval: reportInterval }) },
        { label: "公开探针", run: () => api.put("/api/admin/system-settings/probe-disguise", probePayload) },
        { label: "看板刷新", run: () => api.put("/api/admin/system-settings/dashboard-refresh", { refetch_interval_ms: normalizedRefreshMs }) },
        { label: "回收站保留时间", run: () => api.put("/api/admin/system-settings/server-recycle-bin", { server_recycle_retention_days: Math.max(0, Math.min(365, Math.round(Number.isFinite(serverRecycleDays) ? serverRecycleDays : 7))) }) },
      ]);
      document.documentElement.dataset.styleTheme = theme;
      setBranding(savedBranding);
      onBrandingChange?.(savedBranding);
      onWallpaperChange?.(wallpaper.trim());
    }, "基础设置已保存");
  };

  const uploadBrandAsset = async (asset: BrandingAsset, file: File | undefined) => {
    if (!file) return;
    try {
      const source = await readBrandAsset(file);
      setBranding((current) => ({ ...current, [asset]: source }));
    } catch (reason) {
      const message = messageOf(reason, "读取品牌图片失败");
      setError(message);
      notify(message, "error");
    }
  };

  const uploadBackgroundVideo = async (file: File | undefined) => {
    if (!file) return;
    setVideoUploading(true);
    setError("");
    try {
      const formData = new FormData();
      formData.append("video", file);
      const res = await api.post<{ success?: boolean; url?: string; message?: string }>("/api/admin/system-settings/background-video", formData, { timeoutMs: 120_000 });
      const uploadedURL = res.url?.trim() || "";
      if (!uploadedURL) throw new Error("服务端未返回视频地址");
      const nextBranding = normalizeBranding({ ...branding, login_background_mode: "video" });
      await runSettingBatch([
        { label: "登录壁纸", run: () => api.put("/api/admin/system-settings/login-wallpaper", { login_wallpaper: uploadedURL }) },
        { label: "项目品牌", run: () => api.put("/api/admin/system-settings/branding", nextBranding) },
      ]);
      setWallpaper(uploadedURL);
      onWallpaperChange?.(uploadedURL);
      setBranding(nextBranding);
      onBrandingChange?.(nextBranding);
      invalidateViewCache("settings-workbench");
      notify(res.message || "背景视频已上传并启用", "success");
    } catch (reason) {
      const message = messageOf(reason, "上传背景视频失败");
      setError(message);
      notify(message, "error");
    } finally {
      setVideoUploading(false);
    }
  };

  const clearBackgroundVideo = async () => {
    setVideoUploading(true);
    setError("");
    try {
      await api.delete("/api/admin/system-settings/background-video");
      await api.put("/api/admin/system-settings/login-wallpaper", { login_wallpaper: "" });
      setWallpaper("");
      onWallpaperChange?.("");
      invalidateViewCache("settings-workbench");
      notify("本地背景视频已清除", "success");
    } catch (reason) {
      const message = messageOf(reason, "清除背景视频失败");
      setError(message);
      notify(message, "error");
    } finally {
      setVideoUploading(false);
    }
  };

  const saveSubscription = (event: FormEvent) => {
    event.preventDefault();
    void save("subscription", () => runSettingBatch([
      { label: "订阅短链", run: () => api.put("/api/admin/system-settings/short-link", { enable_short_link: shortLink }) },
      { label: "节点名前缀", run: () => api.put("/api/admin/system-settings/node-name-multiplier-prefix", prefix) },
      { label: "覆写脚本", run: () => api.put("/api/admin/system-settings/override-scripts", { enable_override_scripts: overrideScripts }) },
      { label: "订阅格式", run: () => api.put("/api/admin/system-settings/subscription-output-format", { subscription_output_format: outputFormat }) },
      { label: "静默模式", run: () => api.put("/api/admin/system-settings/silent-mode", silent) },
      { label: "管理功能", run: () => saveManagementFeatures(features) },
      { label: "根路径短链", run: () => api.put("/api/admin/system-settings/root-short-links", { enable_root_short_links: rootShortLinks }) },
      { label: "Agent 日志", run: () => api.put("/api/admin/system-settings/agent-log", { agent_log_enabled: agentLog }) },
      { label: "默认模板", run: () => api.put("/api/admin/system-settings/default-template", { default_template_filename: defaultTemplate }) },
      { label: "兑换模板", run: () => api.put("/api/admin/system-settings/redeem-template", { redeem_template: redeemTemplate }) },
      { label: "用户订阅", run: () => api.put("/api/user/config", userSubscriptionPayload(userSubscription)) },
    ]), "订阅与功能设置已保存");
  };

  const saveSecurity = (event: FormEvent) => {
    event.preventDefault();
    void save("security", () => runSettingBatch([
      { label: "登录与防爆破", run: () => api.put("/api/admin/security-settings", security) },
      { label: "传输加密", run: () => api.put("/api/admin/system-settings/require-encryption", { require_encryption: requireEncryption }) },
    ]), "安全策略已热更新");
  };

  const savePermissions = (event: FormEvent) => {
    event.preventDefault();
    void save("permissions", () => api.put("/api/admin/system-settings/user-permissions", permissions), "普通用户权限已更新");
  };

  const saveOAuth = (event: FormEvent) => {
    event.preventDefault();
    void save("oauth", () => api.post("/api/admin/oauth/config", oauthConfig), "快捷登录设置已保存");
  };

  const saveTGBot = (event: FormEvent) => {
    event.preventDefault();
    let adminTGIDs: number[];
    try {
      adminTGIDs = Array.from(new Set([
        ...tgBotAdminIDs,
        ...parseTelegramAdminIDs(tgBotAdminIDDraft),
      ]));
    } catch (reason) {
      const message = messageOf(reason, "管理员 Telegram ID 格式无效");
      setError(message);
      notify(message, "error");
      return;
    }
    void save("tgbot", async () => {
      const saved = await api.put<TGBotSettings>("/api/admin/system-settings/tgbot", {
        enabled: tgBot.enabled,
        bot_token: tgBot.bot_token.trim(),
        admin_tg_ids: adminTGIDs,
        webapp_dev_preview: tgBot.webapp_dev_preview,
      });
      const normalized = { ...defaultTGBot, ...saved, admin_tg_ids: saved.admin_tg_ids ?? adminTGIDs };
      setTGBot(normalized);
      setTGBotAdminIDs(normalized.admin_tg_ids);
      setTGBotAdminIDDraft("");
    }, "Telegram 用户 Bot 设置已保存");
  };

  const saveNotifications = (event: FormEvent) => {
    event.preventDefault();
    void save("notifications", () => api.put("/api/admin/notify-config", notifications), "通知设置已保存");
  };

  const regenerateToken = async () => {
    setConfirmTokenReset(false);
    await save("token", async () => { const response = await api.post<{ token: string }>("/api/admin/system-settings/api-token/regenerate"); setApiToken(response.token); }, "API Token 已重新生成");
  };

  const waitForUpdatedRelease = async (expected: UpdateInfo): Promise<UpdateStatus> => {
    const expectedVersion = expected.latest_version.trim();
    const expectedRelease = updateTargetRelease(expected);
    const normalizedExpectedRelease = normalizedRelease(expectedRelease);
    let lastStatus = "";
    for (let attempt = 0; attempt < 46; attempt += 1) {
      if (attempt > 0) await delay(2000);
      let status: UpdateStatus;
      try {
        status = await api.get<UpdateStatus>("/api/admin/update/status", { skipCache: true });
      } catch (reason) {
        lastStatus = messageOf(reason, "后端暂时离线");
        continue;
      }

      if (transactionHasFailed(status.transaction_state)) {
        throw new Error(`发布事务未完成：${status.transaction_state}`);
      }
      if (normalizedExpectedRelease) {
        const productMatches = normalizedRelease(status.product_release) === normalizedExpectedRelease;
        const targetMatches = normalizedRelease(status.target_release) === normalizedExpectedRelease;
        const state = status.transaction_state?.trim().toLowerCase();
        if (productMatches && (!state || state === "idle" || transactionHasCommitted(state))) return status;
        if (targetMatches && transactionHasCommitted(state)) return status;
        const release = status.product_release?.trim() || "旧发布";
        lastStatus = `发布仍在 ${release}${status.transaction_state ? `（${status.transaction_state}）` : ""}`;
        continue;
      }

      if (normalizedVersion(status.current_version) === normalizedVersion(expectedVersion)) return status;
      lastStatus = `后端仍在运行 ${status.current_version || "旧版本"}`;
    }
    throw new Error(`服务重启等待超时。${lastStatus ? `最后状态：${lastStatus}` : "请稍后手动刷新页面确认。"}`);
  };

  const applyUpdate = async () => {
    const expectedVersion = updateInfo?.latest_version.trim() ?? "";
    const expectedRelease = updateInfo ? updateTargetRelease(updateInfo) : "";
    if (!updateInfo || (!expectedVersion && !expectedRelease) || updateInfo.can_apply !== true || !updateInfo.has_update) return;
    setConfirmUpdate(false);
    setUpdateRunState("running");
    setUpdateRunError("");
    setUpdateLog([]);
    setUpdateProgress({ step: "checking", progress: 0, message: "正在启动更新..." });

    let recoveryExpected = false;
    let reportedFailure: Error | null = null;
    try {
      const headers = new Headers({ Accept: "text/event-stream" });
      const token = getToken();
      if (token) headers.set("Authorization", `Bearer ${token}`);
      const query = new URLSearchParams();
      if (expectedVersion) query.set("version", expectedVersion);
      if (expectedRelease) query.set("release", expectedRelease);

      let response: Response;
      try {
        response = await fetch(`/api/admin/update/apply-sse?${query.toString()}`, {
          method: "POST",
          headers,
          credentials: "same-origin",
        });
      } catch {
        throw new Error("无法连接后端，请检查网络或服务状态");
      }
      if (!response.ok) {
        if (response.status === 401) window.dispatchEvent(new CustomEvent("relaydock:unauthorized"));
        throw await updateResponseError(response);
      }
      if (!response.body) throw new Error("浏览器无法读取流式更新进度，请改用命令行更新");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const handleRawEvent = (rawEvent: string) => {
        const progress = parseUpdateProgress(rawEvent);
        if (!progress) return;
        setUpdateProgress(progress);
        setUpdateLog((current) => [...current, progress].slice(-8));
        if (progress.step === "error" || progress.step === "failed" || progress.step === "rolled_back") {
          reportedFailure = new Error(progress.message || "更新失败");
          throw reportedFailure;
        }
        if (["activating", "restarting", "health_check", "rolling_back", "done"].includes(progress.step)) {
          recoveryExpected = true;
          setUpdateRunState("restarting");
        }
      };

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const split = splitSSEEvents(buffer);
          buffer = split.rest;
          split.events.forEach(handleRawEvent);
        }
        buffer += decoder.decode();
        splitSSEEvents(buffer, true).events.forEach(handleRawEvent);
      } catch (reason) {
        if (reportedFailure) throw reportedFailure;
        if (!recoveryExpected) throw reason;
      }

      if (!recoveryExpected) throw new Error(expectedRelease
        ? "更新进度连接提前结束，发布事务尚未进入激活阶段"
        : "更新进度连接提前结束，后端尚未进入重启阶段");
      setUpdateRunState("restarting");
      setUpdateProgress({
        step: expectedRelease ? "health_check" : "restarting",
        progress: 0,
        message: expectedRelease ? "等待发布事务确认..." : "等待新版本后端恢复...",
      });
      const refreshed = await waitForUpdatedRelease(updateInfo);
      const completedRelease = refreshed.product_release?.trim()
        || (expectedRelease && transactionHasCommitted(refreshed.transaction_state) ? expectedRelease : "");
      setUpdateInfo((current) => current ? {
        ...current,
        current_version: refreshed.current_version || current.current_version,
        product_release: completedRelease || current.product_release,
        target_release: refreshed.target_release ?? current.target_release,
        api_contract: refreshed.api_contract ?? current.api_contract,
        managed_external_web: refreshed.managed_external_web ?? current.managed_external_web,
        transaction_state: refreshed.transaction_state,
        components: refreshed.components ?? current.components,
        has_update: false,
      } : current);
      setUpdateRunState("success");
      const completion = completedRelease
        ? `更新完成，当前发布 ${completedRelease}`
        : `更新完成，当前版本 ${refreshed.current_version}`;
      const shouldRefreshCurrentPage = Boolean(completedRelease && (refreshed.managed_external_web ?? updateInfo.managed_external_web));
      const refreshingCurrentPage = shouldRefreshCurrentPage && reloadCurrentPageAfterFrontendRelease();
      setUpdateProgress({ step: "done", progress: 100, message: refreshingCurrentPage ? `${completion}，正在刷新当前页面...` : completion });
      notify(completedRelease ? `系统已更新到 ${completedRelease}` : `系统已更新到 ${refreshed.current_version}`);
      void checkUpdate();
    } catch (reason) {
      const message = messageOf(reason, "系统更新失败");
      setUpdateRunState("error");
      setUpdateRunError(message);
      notify(message, "error");
    }
  };

  return <>
    <PageHeader title="系统设置" description="后端、订阅、安全、权限与通知策略" actions={<Button type="button" variant="secondary" aria-label="重新加载设置" title="重新加载设置" onClick={() => void load()} disabled={loading}><RefreshCw size={16} />刷新</Button>} />
    {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}
    {loading ? <Surface className="center-state"><Spinner label="正在加载全部设置" /></Surface> : loaded ? <div className="settings-workbench">
      <nav className="settings-group-nav" aria-label="设置分组">
        <div className="settings-group-tabs" role="tablist" aria-label="设置分组">
          {SETTINGS_GROUPS.map((group, index) => <button
            id={settingsTabID(group.id)}
            type="button"
            role="tab"
            key={group.id}
            ref={(element) => { groupTabRefs.current[group.id] = element; }}
            aria-controls={group.id}
            aria-selected={activeGroup === group.id}
            tabIndex={activeGroup === group.id ? 0 : -1}
            onClick={() => selectSettingsGroup(group.id)}
            onKeyDown={(event) => handleSettingsGroupKeyDown(event, index)}
          >{group.label}</button>)}
        </div>
      </nav>
      <form id="settings-general" className="settings-settings-group" role="tabpanel" aria-labelledby={settingsTabID("settings-general")} hidden={activeGroup !== "settings-general"} tabIndex={0} onSubmit={saveGeneral}>
        <SettingSection icon={<Network size={19} />} title="后端与采集" description="Agent 回连地址及运行间隔">
          <Field label="公开 URL"><input type="url" required value={masterURL} onChange={(e) => setMasterURL(e.target.value)} /></Field>
          <Field label="Agent 直连地址" hint="留空则默认复用公开 URL。当面板域名启用 Cloudflare / CDN 代理时，可在此填写直连源站的 HTTPS 域名（如 https://agent.example.com）；保存后自动推送至所有已在线 Agent 并用于后续安装与 WebSSH 回连。"><input type="url" value={agentMasterURL} onChange={(e) => setAgentMasterURL(e.target.value)} placeholder="https://agent.example.com（留空复用公开 URL）" /></Field>
          <div className="settings-fields-grid"><Field label="速度采集（秒）"><input type="number" min="1" value={intervals.speed_collect_interval} onChange={(e) => setIntervals({ ...intervals, speed_collect_interval: Number(e.target.value) })} /></Field><Field label="流量采集（秒）"><input type="number" min="10" value={intervals.traffic_collect_interval} onChange={(e) => setIntervals({ ...intervals, traffic_collect_interval: Number(e.target.value) })} /></Field><Field label="流量检查（秒）"><input type="number" min="10" value={intervals.traffic_check_interval} onChange={(e) => setIntervals({ ...intervals, traffic_check_interval: Number(e.target.value) })} /></Field><Field label="心跳（秒）"><input type="number" min="5" value={intervals.heartbeat_interval} onChange={(e) => setIntervals({ ...intervals, heartbeat_interval: Number(e.target.value) })} /></Field><Field label="看板刷新 / Agent 上报（秒）"><input type="number" min="1" max="60" value={dashboardRefreshMs / 1000} onChange={(e) => setDashboardRefreshMs(Number(e.target.value) * 1000)} /></Field><Field label="服务器回收站保留（天）"><input type="number" min="0" max="365" value={serverRecycleDays} onChange={(e) => setServerRecycleDays(Number(e.target.value))} /></Field></div>
        </SettingSection>
        <SettingSection icon={<ImageUp size={19} />} title="项目品牌" description="名称、Logo 与浏览器图标；未设置时沿用 RelayDock 默认标识">
          <Field label="登录页面风格"><select value={branding.login_theme || "glass"} onChange={e=>setBranding({...branding,login_theme:e.target.value})}><option value="glass">玻璃卡片（默认）</option><option value="default">经典双栏</option></select></Field>
          <Field label="界面字体"><select value={branding.font_preset || "classic-serif"} onChange={e=>setBranding({...branding,font_preset:e.target.value})}><option value="classic-serif">华文楷体 / Times New Roman（默认）</option><option value="default">系统无衬线字体</option></select></Field>
          <Field label="登录页标题"><input maxLength={160} value={branding.login_title || ""} onChange={e=>setBranding({...branding,login_title:e.target.value})} /></Field>
          <Field label="登录页副标题"><input maxLength={160} value={branding.login_subtitle || ""} onChange={e=>setBranding({...branding,login_subtitle:e.target.value})} /></Field>
          <Field label="登录页顶部文字"><input maxLength={160} value={branding.login_kicker || ""} onChange={e=>setBranding({...branding,login_kicker:e.target.value})} /></Field>
          <Toggle checked={branding.auto_sso === true} onChange={auto_sso=>setBranding({...branding,auto_sso})} label="登录页自动检测 OIDC 登录状态" />
          <Field label="项目名称" hint="留空时恢复 RelayDock"><input maxLength={64} value={branding.name} onChange={(e) => setBranding({ ...branding, name: e.target.value })} /></Field>
          <BrandAssetField label="项目 Logo" value={branding.logo} preview={brandLogoURL(branding)} onValueChange={(logo) => setBranding({ ...branding, logo })} onUpload={(file) => void uploadBrandAsset("logo", file)} onReset={() => setBranding({ ...branding, logo: "" })} />
          <BrandAssetField label="浏览器图标" value={branding.favicon} preview={brandFaviconURL(branding)} onValueChange={(favicon) => setBranding({ ...branding, favicon })} onUpload={(file) => void uploadBrandAsset("favicon", file)} onReset={() => setBranding({ ...branding, favicon: "" })} />
        </SettingSection>
        <SettingSection icon={<Palette size={19} />} title="界面外观" description="新会话的默认主题；登录页与伪装探针共用背景配置">
          <Field label="默认主题"><select value={theme} onChange={(e) => setTheme(e.target.value)}><option value="flat">扁平</option><option value="pixel">像素</option><option value="anime">动漫</option></select></Field>
          <Field label="台湾地区旗帜"><select value={branding.tw_flag_style || "default"} onChange={(e) => setBranding({ ...branding, tw_flag_style: e.target.value })}><option value="default">默认旗帜</option><option value="olympic">台湾奥运旗（中华台北梅花旗）</option></select></Field>
          <Field label="页面背景模式"><select value={branding.login_background_mode || "fixed"} onChange={e=>setBranding({...branding,login_background_mode:e.target.value})}><option value="gradient">内置渐变</option><option value="fixed">固定壁纸</option><option value="random">随机背景</option><option value="video">视频背景</option></select></Field>
          {branding.login_background_mode === "random" ? (
            <Field label="随机背景图片地址" hint="登录页与伪装探针共用，每次打开随机选择。每行一个图片地址或随机图片接口，最多 30 个；未配置时默认使用必应接口，自定义地址优先。清空或加载失败时使用内置渐变。"><textarea rows={5} placeholder="https://api.timelessq.com/bing/random" value={(branding.login_background_urls || []).join("\n")} onChange={e=>setBranding({...branding,login_background_urls:e.target.value.split("\n")})} onBlur={()=>setBranding({...branding,login_background_urls:(branding.login_background_urls||[]).map(v=>v.trim()).filter(Boolean)})} /></Field>
          ) : null}
          {(branding.login_background_mode || "fixed") === "fixed" ? (
            <Field label="固定背景地址" hint="支持图片或视频链接（.mp4 / .webm / .mov）；留空或加载失败时使用内置渐变。"><input type="text" value={wallpaper} onChange={(e) => setWallpaper(e.target.value)} placeholder="https://..." /></Field>
          ) : null}
          {branding.login_background_mode === "video" ? (
            <div className="field branding-asset-field">
              <span className="field-label">背景视频</span>
              <div className="branding-asset-control">
                <input
                  aria-label="背景视频"
                  type="text"
                  value={wallpaper}
                  onChange={(e) => setWallpaper(e.target.value)}
                  placeholder="https://... 或上传本地视频 (.mp4 / .webm / .mov)"
                />
                <label className="branding-asset-upload" title={videoUploading ? "正在上传视频..." : "上传本地视频"} aria-label="上传本地视频">
                  <Video size={17} />
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
                    disabled={videoUploading}
                    onChange={(event) => {
                      void uploadBackgroundVideo(event.currentTarget.files?.[0]);
                      event.currentTarget.value = "";
                    }}
                  />
                </label>
                <IconButton type="button" label="清除背景视频" onClick={() => void clearBackgroundVideo()} disabled={videoUploading || !wallpaper}>
                  <RotateCcw size={16} />
                </IconButton>
              </div>
              <small>{videoUploading ? "正在上传本地视频，请稍候..." : "支持外链视频 URL 或上传本地 MP4 / WebM / MOV（最大 50 MB）；留空或加载失败时使用内置渐变。"}</small>
            </div>
          ) : null}
        </SettingSection>
        <SettingSection icon={<Eye size={19} />} title="伪装" description="公开状态页只暴露所选服务器的脱敏运行指标">
          <Toggle checked={probe.enabled} onChange={(enabled) => setProbe({ ...probe, enabled })} label="启用公开探针伪装" />
          <Toggle checked={probe.show_name} onChange={(show_name) => setProbe({ ...probe, show_name })} label="显示服务器名称" />
          <Toggle checked={probe.block_login} onChange={(block_login) => setProbe({ ...probe, block_login })} label="隐藏公开页登录入口" />
          <Field label="页面标题"><input value={probe.title} onChange={(e) => setProbe({ ...probe, title: e.target.value })} /></Field>
          <Field label="页面徽标 URL" hint="可留空，支持站内路径或 http(s) 地址"><input value={probe.logo} onChange={(e) => setProbe({ ...probe, logo: e.target.value })} placeholder="/assets/status.svg 或 https://..." /></Field>
          <div className="settings-fields-grid" role="group" aria-label="公开探针指标">
            <Toggle checked={probe.metric_cpu} onChange={(metric_cpu) => setProbe({ ...probe, metric_cpu })} label="公开显示 CPU" />
            <Toggle checked={probe.metric_mem} onChange={(metric_mem) => setProbe({ ...probe, metric_mem })} label="公开显示内存" />
            <Toggle checked={probe.metric_disk} onChange={(metric_disk) => setProbe({ ...probe, metric_disk })} label="公开显示磁盘" />
            <Toggle checked={probe.metric_traffic} onChange={(metric_traffic) => setProbe({ ...probe, metric_traffic })} label="公开显示流量" />
            <Toggle checked={probe.metric_speed} onChange={(metric_speed) => setProbe({ ...probe, metric_speed })} label="公开显示实时速率" />
            <Toggle checked={probe.show_welcome} onChange={(show_welcome) => setProbe({ ...probe, show_welcome })} label="显示访客欢迎卡" />
            <Toggle checked={probe.hitokoto_enabled} onChange={(hitokoto_enabled) => setProbe({ ...probe, hitokoto_enabled })} label="显示一言底栏" />
          </div>
          <Field label="一言接口" hint="留空使用一言官方接口 https://v1.hitokoto.cn/"><input value={probe.hitokoto_api} onChange={(e) => setProbe({ ...probe, hitokoto_api: e.target.value })} placeholder="https://v1.hitokoto.cn/" /></Field>
          <div className="field probe-server-field">
            <span className="field-label">服务器</span>
            <div className="probe-server-summary">
              <span>{probe.server_ids_default ? `默认全部 / ${servers.length}` : selectedProbeServerCount ? `已选择 ${selectedProbeServerCount} / ${servers.length}` : `未选择 / ${servers.length}`}</span>
              <Button type="button" variant="secondary" onClick={openProbeServerPicker}>选择</Button>
            </div>
          </div>
        </SettingSection>
        <SettingSection icon={<TerminalSquare size={19} />} title="WebSSH 常用指令" description="自定义桌面端终端顶部显示的常用指令（同步保存至服务端，手机端自动隐藏）">
          <WebSSHQuickCommandsEditor skipInitialFetch readOnly={websshQuickCommandsReadOnly} />
        </SettingSection>
        <SaveRow label="保存基础设置" saving={saving.has("general")} disabled={saving.size > 0 || loadFailures.length > 0} />
      </form>

      <form id="settings-subscription" className="settings-settings-group" role="tabpanel" aria-labelledby={settingsTabID("settings-subscription")} hidden={activeGroup !== "settings-subscription"} tabIndex={0} onSubmit={saveSubscription}>
        <SettingSection icon={<Link2 size={19} />} title="订阅链接" description="链接格式、短码与节点名称">
          <Toggle checked={shortLink} onChange={setShortLink} label="启用短链接" /><Toggle checked={rootShortLinks} onChange={setRootShortLinks} label="启用根路径短码" /><Toggle checked={prefix.enabled} onChange={(enabled) => setPrefix({ ...prefix, enabled })} label="节点名显示流量倍率" />
          <div className="settings-fields-grid"><Field label="倍率左分隔符"><input maxLength={4} value={prefix.left} onChange={(e) => setPrefix({ ...prefix, left: e.target.value })} /></Field><Field label="倍率右分隔符"><input maxLength={4} value={prefix.right} onChange={(e) => setPrefix({ ...prefix, right: e.target.value })} /></Field></div>
          <Field label="订阅序列化"><select value={outputFormat} onChange={(e) => setOutputFormat(e.target.value as "yaml" | "json")}><option value="yaml">YAML</option><option value="json">JSON</option></select></Field>
        </SettingSection>
        <SettingSection icon={<Code2 size={19} />} title="生成能力" description="模板、覆写与兼容能力">
          <Toggle checked={features} onChange={setFeatures} label="启用高级订阅功能" /><Toggle checked={overrideScripts} onChange={setOverrideScripts} label="允许覆写脚本" /><Toggle checked={agentLog} onChange={setAgentLog} label="记录 Agent 调试日志" />
          <Field label="默认规则模板"><select value={defaultTemplate} onChange={(e) => setDefaultTemplate(e.target.value)}><option value="">系统默认</option>{templates.map((name) => <option key={name} value={name}>{name}</option>)}</select></Field>
        </SettingSection>
        <SettingSection icon={<RefreshCw size={19} />} title="外部订阅同步" description="节点匹配、缓存与流量同步策略">
          <Toggle checked={userSubscription.force_sync_external} onChange={(force_sync_external) => setUserSubscription({ ...userSubscription, force_sync_external })} label="订阅访问时强制同步外部订阅" />
          <Toggle checked={userSubscription.keep_node_name} onChange={(keep_node_name) => setUserSubscription({ ...userSubscription, keep_node_name })} label="同步时保留现有节点名称" />
          <Toggle checked={userSubscription.sync_traffic} onChange={(sync_traffic) => setUserSubscription({ ...userSubscription, sync_traffic })} label="同步外部订阅流量信息" />
          <Toggle checked={userSubscription.append_sub_info} onChange={(append_sub_info) => setUserSubscription({ ...userSubscription, append_sub_info })} label="节点名称附加剩余流量与到期信息" />
          <div className="settings-fields-grid">
            <Field label="节点匹配规则"><select value={userSubscription.match_rule} onChange={(e) => setUserSubscription({ ...userSubscription, match_rule: e.target.value as UserSubscriptionConfig["match_rule"] })}><option value="node_name">节点名称</option><option value="server_port">服务器 + 端口</option><option value="type_server_port">协议 + 服务器 + 端口</option></select></Field>
            <Field label="同步范围"><select value={userSubscription.sync_scope} onChange={(e) => setUserSubscription({ ...userSubscription, sync_scope: e.target.value as UserSubscriptionConfig["sync_scope"] })}><option value="saved_only">仅已保存订阅</option><option value="all">全部外部订阅</option></select></Field>
            <NumberField label="缓存有效期（分钟）" min={0} value={userSubscription.cache_expire_minutes} onChange={(cache_expire_minutes) => setUserSubscription({ ...userSubscription, cache_expire_minutes })} />
          </div>
          <Field label="节点名称过滤表达式"><input value={userSubscription.node_name_filter} onChange={(e) => setUserSubscription({ ...userSubscription, node_name_filter: e.target.value })} /></Field>
        </SettingSection>
        <SettingSection icon={<FileJson size={19} />} title="高级订阅输出" description="模板系统、代理集合与客户端兼容策略">
          <Toggle checked={userSubscription.use_new_template_system} onChange={(use_new_template_system) => setUserSubscription({ ...userSubscription, use_new_template_system })} label="使用新版模板系统" />
          <Toggle checked={userSubscription.enable_proxy_provider} onChange={(enable_proxy_provider) => setUserSubscription({ ...userSubscription, enable_proxy_provider })} label="启用 Proxy Provider 输出" />
          <Toggle checked={userSubscription.client_compatibility_mode} onChange={(client_compatibility_mode) => setUserSubscription({ ...userSubscription, client_compatibility_mode })} label="自动过滤客户端不兼容节点" />
          <Field label="代理组来源 URL" hint="留空使用系统默认"><input type="url" value={userSubscription.proxy_groups_source_url} onChange={(e) => setUserSubscription({ ...userSubscription, proxy_groups_source_url: e.target.value })} placeholder="https://..." /></Field>
        </SettingSection>
        <SettingSection icon={<Gauge size={19} />} title="静默模式" description="短时间合并重复的订阅事件">
          <Toggle checked={silent.silent_mode} onChange={(silent_mode) => setSilent({ ...silent, silent_mode })} label="启用静默模式" /><Field label="静默超时（秒）"><input type="number" min="1" value={silent.silent_mode_timeout} onChange={(e) => setSilent({ ...silent, silent_mode_timeout: Number(e.target.value) })} /></Field>
        </SettingSection>
        <SettingSection icon={<Clipboard size={19} />} title="兑换码文案" description="支持 {兑换码}、{机器人地址}、{主控域名} 占位符"><Field label="复制模板"><textarea className="settings-redeem-template" rows={10} spellCheck={false} value={redeemTemplate} onChange={(e) => setRedeemTemplate(e.target.value)} /></Field></SettingSection>
        <SaveRow label="保存订阅设置" saving={saving.has("subscription")} disabled={saving.size > 0 || loadFailures.length > 0} />
      </form>

      <form id="settings-security" className="settings-settings-group" role="tabpanel" aria-labelledby={settingsTabID("settings-security")} hidden={activeGroup !== "settings-security"} tabIndex={0} onSubmit={saveSecurity}>
        <SettingSection icon={<LockKeyhole size={19} />} title="登录限流" description="连续失败后锁定来源地址"><div className="settings-fields-grid"><NumberField label="最大尝试" value={security.login_rate_max_attempts} onChange={(value) => setSecurity({ ...security, login_rate_max_attempts: value })} /><NumberField label="统计窗口（分钟）" value={security.login_rate_window_minutes} onChange={(value) => setSecurity({ ...security, login_rate_window_minutes: value })} /><NumberField label="锁定（分钟）" value={security.login_rate_lock_minutes} onChange={(value) => setSecurity({ ...security, login_rate_lock_minutes: value })} /></div><Toggle checked={security.skip_local_ip} onChange={(skip_local_ip) => setSecurity({ ...security, skip_local_ip })} label="跳过本地与私有地址" /></SettingSection>
        <SettingSection icon={<Shield size={19} />} title="暴力与订阅防护" description="策略保存后无需重启即可生效"><Toggle checked={security.brute_force_enabled} onChange={(brute_force_enabled) => setSecurity({ ...security, brute_force_enabled })} label="启用暴力枚举防护" /><div className="settings-fields-grid"><NumberField label="失败阈值" value={security.brute_force_max_failures} onChange={(value) => setSecurity({ ...security, brute_force_max_failures: value })} /><NumberField label="检测窗口（分钟）" value={security.brute_force_window_minutes} onChange={(value) => setSecurity({ ...security, brute_force_window_minutes: value })} /><NumberField label="封禁（分钟）" value={security.brute_force_block_minutes} onChange={(value) => setSecurity({ ...security, brute_force_block_minutes: value })} /></div><Toggle checked={security.sub_rate_enabled} onChange={(sub_rate_enabled) => setSecurity({ ...security, sub_rate_enabled })} label="限制订阅请求频率" /><div className="settings-fields-grid"><NumberField label="请求上限" value={security.sub_rate_limit} onChange={(value) => setSecurity({ ...security, sub_rate_limit: value })} /><NumberField label="窗口（分钟）" value={security.sub_rate_window_minutes} onChange={(value) => setSecurity({ ...security, sub_rate_window_minutes: value })} /></div></SettingSection>
        <SettingSection icon={<Check size={19} />} title="Turnstile" description="两项都填写才会在登录页启用"><Field label="Site Key"><input autoComplete="off" value={security.turnstile_site_key} onChange={(e) => setSecurity({ ...security, turnstile_site_key: e.target.value })} /></Field><Field label="Secret Key" hint="已配置时显示掩码；不修改可原样保存"><input type="password" autoComplete="new-password" value={security.turnstile_secret_key} onChange={(e) => setSecurity({ ...security, turnstile_secret_key: e.target.value })} /></Field></SettingSection>
        <SettingSection icon={<Network size={19} />} title="Agent 通道" description="要求已配对 Agent 使用加密通道"><Toggle checked={requireEncryption} onChange={setRequireEncryption} label="强制 Agent 管理通信加密" /></SettingSection>
        <SaveRow label="保存安全设置" saving={saving.has("security")} disabled={saving.size > 0 || loadFailures.length > 0} />
      </form>

      <section id="settings-permissions" className="settings-settings-group" role="tabpanel" aria-labelledby={settingsTabID("settings-permissions")} hidden={activeGroup !== "settings-permissions"} tabIndex={0}>
        <form className="settings-settings-group" onSubmit={savePermissions}>
          <SettingSection icon={<Users size={19} />} title="普通用户页面" description="管理员始终拥有全部页面"><div className="settings-check-list permission-pages">{[["subscription", "查看与使用订阅"], ["nodes", "节点管理"], ["forwarding", "转发管理"], ["certificates", "证书管理"], ["templates", "模板管理"], ["subscribe-files", "创建与管理订阅"], ["custom-rules", "覆写管理"]].map(([key, label]) => <label className="checkbox-row" key={key}><input type="checkbox" checked={permissions.pages.includes(key)} onChange={() => setPermissions({ ...permissions, pages: permissions.pages.includes(key) ? permissions.pages.filter((page) => page !== key) : [...permissions.pages, key] })} /><span>{label}</span></label>)}</div></SettingSection>
          <SettingSection icon={<FileJson size={19} />} title="资源配额" description="0 表示不限数量"><div className="settings-fields-grid"><NumberField label="模板数量" min={0} value={permissions.quota_template} onChange={(value) => setPermissions({ ...permissions, quota_template: value })} /><NumberField label="覆写数量" min={0} value={permissions.quota_override} onChange={(value) => setPermissions({ ...permissions, quota_override: value })} /><NumberField label="订阅数量" min={0} value={permissions.quota_subscribe} onChange={(value) => setPermissions({ ...permissions, quota_subscribe: value })} /></div></SettingSection>
          <SettingSection icon={<Network size={19} />} title="私有路由出站" description="每次操作都会让对应 Agent 重载 Xray"><Toggle checked={permissions.routed_outbound_enabled} onChange={(routed_outbound_enabled) => setPermissions({ ...permissions, routed_outbound_enabled })} label="允许普通用户创建路由出站" /><div className="settings-fields-grid"><NumberField label="每用户数量" min={1} value={permissions.quota_routed_outbound} onChange={(value) => setPermissions({ ...permissions, quota_routed_outbound: value })} /><NumberField label="每日操作次数" min={1} value={permissions.daily_limit_routed_outbound} onChange={(value) => setPermissions({ ...permissions, daily_limit_routed_outbound: value })} /></div></SettingSection>
          <SaveRow label="保存用户权限" saving={saving.has("permissions")} disabled={saving.size > 0 || loadFailures.length > 0} />
        </form>
        <SettingSection icon={<KeyRound size={19} />} title="管理 API Token" description="用于可信自动化调用；重新生成后旧 Token 立即失效"><div className="api-token-row"><code>{apiToken || "尚未生成"}</code><IconButton label="复制 API Token" disabled={!apiToken} onClick={() => void navigator.clipboard.writeText(apiToken).then(() => notify("API Token 已复制"))}><Copy size={16} /></IconButton></div><Button type="button" variant="danger" disabled={loadFailures.length > 0 || saving.size > 0} onClick={() => setConfirmTokenReset(true)}>重新生成 Token</Button></SettingSection>
        {visitedGroups.has("settings-permissions") ? <TwoFactorSettings notify={notify} /> : null}
      </section>

      <form id="settings-oauth" className="settings-settings-group" role="tabpanel" aria-labelledby={settingsTabID("settings-oauth")} hidden={activeGroup !== "settings-oauth"} tabIndex={0} onSubmit={saveOAuth}>

        <SettingSection icon={<Users size={19} />} title="登录策略" description="控制新账号自动注册与已有账号邮箱关联">
          <Toggle checked={oauthConfig.auto_register} onChange={(auto_register) => setOAuthConfig({ ...oauthConfig, auto_register })} label="允许新用户首次登录自动注册账号" />
          <Toggle checked={oauthConfig.auto_link_email} onChange={(auto_link_email) => setOAuthConfig({ ...oauthConfig, auto_link_email })} label="第三方邮箱与已有账号一致时自动关联绑定" />
        </SettingSection>

        <SettingSection icon={<GitHubIcon size={19} />} title="GitHub OAuth" description="支持通过 GitHub 账号快捷登录与身份绑定">
          <Toggle checked={oauthConfig.github_enabled} onChange={(github_enabled) => setOAuthConfig({ ...oauthConfig, github_enabled })} label="启用 GitHub 快捷登录" />
          <Field label="Client ID"><input autoComplete="off" value={oauthConfig.github_client_id} onChange={(e) => setOAuthConfig({ ...oauthConfig, github_client_id: e.target.value })} placeholder="例如 Ov23li..." /></Field>
          <Field label="Client Secret" hint="已配置时显示掩码；不修改可原样保存"><input type="password" autoComplete="new-password" value={oauthConfig.github_client_secret} onChange={(e) => setOAuthConfig({ ...oauthConfig, github_client_secret: e.target.value })} /></Field>
          <Field label="回调地址 (Authorization callback URL)" hint="在 GitHub OAuth App 设置中填入此完整地址">
            <div className="settings-oauth-callback-row">
              <code>{oauthConfig.callback_urls?.github || `${location.origin}/api/oauth/github/callback`}</code>
              <IconButton label="复制回调地址" onClick={() => void navigator.clipboard.writeText(oauthConfig.callback_urls?.github || `${location.origin}/api/oauth/github/callback`).then(() => notify("GitHub 回调地址已复制"))}><Copy size={16} /></IconButton>
            </div>
          </Field>
        </SettingSection>

        <SettingSection icon={<GoogleIcon size={19} />} title="Google OAuth" description="支持通过 Google 账号快捷登录与身份绑定">
          <Toggle checked={oauthConfig.google_enabled} onChange={(google_enabled) => setOAuthConfig({ ...oauthConfig, google_enabled })} label="启用 Google 快捷登录" />
          <Field label="Client ID"><input autoComplete="off" value={oauthConfig.google_client_id} onChange={(e) => setOAuthConfig({ ...oauthConfig, google_client_id: e.target.value })} placeholder="例如 xxx.apps.googleusercontent.com" /></Field>
          <Field label="Client Secret" hint="已配置时显示掩码；不修改可原样保存"><input type="password" autoComplete="new-password" value={oauthConfig.google_client_secret} onChange={(e) => setOAuthConfig({ ...oauthConfig, google_client_secret: e.target.value })} /></Field>
          <Field label="已获授权的重定向 URI" hint="在 Google Cloud Console 凭据设置中填入此完整地址">
            <div className="settings-oauth-callback-row">
              <code>{oauthConfig.callback_urls?.google || `${location.origin}/api/oauth/google/callback`}</code>
              <IconButton label="复制回调地址" onClick={() => void navigator.clipboard.writeText(oauthConfig.callback_urls?.google || `${location.origin}/api/oauth/google/callback`).then(() => notify("Google 回调地址已复制"))}><Copy size={16} /></IconButton>
            </div>
          </Field>
        </SettingSection>

        <SettingSection icon={<OIDCIcon size={19} />} title="通用 OIDC (OpenID Connect)" description="对接 Keycloak, Authentik, Authelia, Cloudflare Access 等统一身份认证">
          <Toggle checked={oauthConfig.oidc_enabled} onChange={(oidc_enabled) => setOAuthConfig({ ...oauthConfig, oidc_enabled })} label="启用 OIDC 快捷登录" />
          <Field label="登录按钮显示名称" hint="默认为 OIDC，可自定义为 Authentik、企业 SSO 等"><input autoComplete="off" value={oauthConfig.oidc_display_name} onChange={(e) => setOAuthConfig({ ...oauthConfig, oidc_display_name: e.target.value })} placeholder="OIDC" /></Field>
          <Field label="Issuer URL (签发者地址)" hint="必须支持 /.well-known/openid-configuration 元数据端点"><input autoComplete="off" value={oauthConfig.oidc_issuer} onChange={(e) => setOAuthConfig({ ...oauthConfig, oidc_issuer: e.target.value })} placeholder="https://sso.example.com" /></Field>
          <Field label="Client ID"><input autoComplete="off" value={oauthConfig.oidc_client_id} onChange={(e) => setOAuthConfig({ ...oauthConfig, oidc_client_id: e.target.value })} /></Field>
          <Field label="Client Secret" hint="已配置时显示掩码；不修改可原样保存"><input type="password" autoComplete="new-password" value={oauthConfig.oidc_client_secret} onChange={(e) => setOAuthConfig({ ...oauthConfig, oidc_client_secret: e.target.value })} /></Field>
          <Field label="重定向 URI (Redirect URI)" hint="在 OIDC 客户端设置中填入此完整地址">
            <div className="settings-oauth-callback-row">
              <code>{oauthConfig.callback_urls?.oidc || `${location.origin}/api/oauth/oidc/callback`}</code>
              <IconButton label="复制回调地址" onClick={() => void navigator.clipboard.writeText(oauthConfig.callback_urls?.oidc || `${location.origin}/api/oauth/oidc/callback`).then(() => notify("OIDC 回调地址已复制"))}><Copy size={16} /></IconButton>
            </div>
          </Field>
        </SettingSection>

        <SaveRow label="保存快捷登录设置" saving={saving.has("oauth")} disabled={saving.size > 0 || loadFailures.length > 0} />
      </form>

      <form id="settings-tgbot" className="settings-settings-group" role="tabpanel" aria-labelledby={settingsTabID("settings-tgbot")} hidden={activeGroup !== "settings-tgbot"} tabIndex={0} onSubmit={saveTGBot}>
        <SettingSection icon={<Bot size={19} />} title="Bot 与 Mini App" description="保存后主控会按新配置启动或重启 Bot">
          <div className="tgbot-status-row">
            <div><span>运行状态</span><Badge tone={tgBot.running ? "good" : tgBot.enabled ? "warn" : "neutral"}>{tgBot.running ? "运行中" : tgBot.enabled ? "未运行" : "未启用"}</Badge></div>
          </div>
          <Toggle checked={tgBot.enabled} onChange={(enabled) => setTGBot({ ...tgBot, enabled })} label="启用 Telegram 用户 Bot" />
          <Field label="Bot Token" hint="从 BotFather 获取；已保存的 Token 会以掩码显示，可原样保存"><input type="password" autoComplete="new-password" value={tgBot.bot_token} onChange={(event) => setTGBot({ ...tgBot, bot_token: event.target.value })} placeholder="123456789:AA..." /></Field>
          <Field label="管理员 Telegram ID" hint="这些账号可使用 Bot 和 Mini App 的管理功能">
            <div className="tgbot-id-input">
              {tgBotAdminIDs.map((id) => <span key={id}>{id}<button type="button" aria-label={`移除管理员 Telegram ID ${id}`} onMouseDown={(event) => event.preventDefault()} onClick={() => setTGBotAdminIDs(tgBotAdminIDs.filter((value) => value !== id))}><X size={12} /></button></span>)}
              <input
                aria-label="管理员 Telegram ID，支持输入多个"
                inputMode="numeric"
                autoComplete="off"
                value={tgBotAdminIDDraft}
                onChange={(event) => setTGBotAdminIDDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" && event.key !== ",") return;
                  event.preventDefault();
                  try {
                    setTGBotAdminIDs(Array.from(new Set([...tgBotAdminIDs, ...parseTelegramAdminIDs(tgBotAdminIDDraft)])));
                    setTGBotAdminIDDraft("");
                  } catch (reason) {
                    const message = messageOf(reason, "管理员 Telegram ID 格式无效");
                    setError(message);
                    notify(message, "error");
                  }
                }}
                placeholder={tgBotAdminIDs.length ? "继续添加" : "输入 Telegram ID"}
              />
            </div>
          </Field>
          <Toggle checked={tgBot.webapp_dev_preview} onChange={(webapp_dev_preview) => setTGBot({ ...tgBot, webapp_dev_preview })} label="允许本机浏览器预览 Mini App" />
          <p className="tgbot-preview-note">仅从主控本机的 localhost 或 127.0.0.1 访问时生效，并使用首个管理员 Telegram ID 模拟登录；公网访问始终要求 Telegram 签名。</p>
          {tgBot.running && (tgBot.bot_url || (tgBot.webapp_dev_preview && tgBotPreviewURL)) ? <div className="tgbot-links">
            {tgBot.bot_url && /^https:\/\/t\.me\/[A-Za-z0-9_]+\/?$/i.test(tgBot.bot_url.trim()) ? <a href={tgBot.bot_url.trim()} target="_blank" rel="noreferrer"><Bot size={16} /><span><strong>Telegram Bot</strong><small>{tgBot.bot_url.trim()}</small></span><ExternalLink size={15} /></a> : null}
            {tgBot.webapp_dev_preview && tgBotPreviewURL ? <a href={tgBotPreviewURL} target="_blank" rel="noreferrer"><ExternalLink size={16} /><span><strong>本机预览 Mini App</strong><small>{tgBotPreviewURL}</small></span><ExternalLink size={15} /></a> : null}
          </div> : null}
        </SettingSection>
        <SaveRow label="保存 Bot 设置" saving={saving.has("tgbot")} disabled={saving.size > 0 || loadFailures.length > 0} />
      </form>

      <form id="settings-notifications" className="settings-settings-group" role="tabpanel" aria-labelledby={settingsTabID("settings-notifications")} hidden={activeGroup !== "settings-notifications"} tabIndex={0} onSubmit={saveNotifications}>
        <SettingSection icon={<Send size={19} />} title="Telegram 管理通知" description="向固定 Chat ID 推送系统事件，支持独立 Bot 或共用用户自助 Bot">
          <Toggle checked={notifications.notify_enabled} onChange={(notify_enabled) => setNotifications({ ...notifications, notify_enabled })} label="启用 Telegram 管理通知" />
          <Toggle checked={Boolean(notifications.telegram_use_user_bot)} onChange={(telegram_use_user_bot) => setNotifications({ ...notifications, telegram_use_user_bot })} label="共用用户自助 Bot（Mini App TG Bot）" />
          {notifications.telegram_use_user_bot ? (
            <p className="tgbot-preview-note">{tgBot.bot_token ? "已关联「Telegram Bot」中的用户自助 Bot Token，保存通知设置后即可直接使用。" : "尚未在「Telegram Bot」中配置 Bot Token，请先前往填写并保存。"}</p>
          ) : (
            <Field label="通知 Bot Token"><input type="password" autoComplete="new-password" value={notifications.telegram_bot_token} onChange={(e) => setNotifications({ ...notifications, telegram_bot_token: e.target.value })} /></Field>
          )}
          <Field label="接收 Chat ID"><input value={notifications.telegram_chat_id} onChange={(e) => setNotifications({ ...notifications, telegram_chat_id: e.target.value })} /></Field>
          <Button type="button" variant="secondary" onClick={() => void save("notify-test", () => api.post("/api/admin/notify-config/test", { channel: "telegram" }), "测试通知已发送")} disabled={saving.size > 0 || loadFailures.length > 0}>{saving.has("notify-test") ? <Spinner label="正在发送" /> : <><Send size={16} />发送测试</>}</Button>
        </SettingSection>
        <SettingSection icon={<Mail size={19} />} title="邮件通知" description="支持自建邮箱 / 通用 SMTP（SSL、STARTTLS、25 端口）及第三方邮件 API（Resend、SendGrid、Mailgun、Webhook）">
          <Toggle checked={Boolean(notifications.email_enabled)} onChange={(email_enabled) => setNotifications({ ...notifications, email_enabled })} label="启用邮件通知" />
          <Field label="发送方式 / 服务商">
            <select
              value={notifications.email_provider || "smtp"}
              onChange={(e) => setNotifications({ ...notifications, email_provider: e.target.value as NotificationSettings["email_provider"] })}
            >
              <option value="smtp">自建邮箱 / 通用 SMTP（SSL / STARTTLS / 25 端口）</option>
              <option value="resend">第三方 API — Resend</option>
              <option value="sendgrid">第三方 API — SendGrid</option>
              <option value="mailgun">第三方 API — Mailgun</option>
              <option value="webhook">自定义 HTTP 邮件接口（Webhook）</option>
            </select>
          </Field>
          <div className="settings-fields-grid-2">
            <Field label="发件人名称"><input value={notifications.email_from_name || ""} onChange={(e) => setNotifications({ ...notifications, email_from_name: e.target.value })} placeholder="RelayDock" /></Field>
            <Field label="发件人邮箱"><input type="email" value={notifications.email_from_address || ""} onChange={(e) => setNotifications({ ...notifications, email_from_address: e.target.value })} placeholder="noreply@example.com" /></Field>
          </div>
          <Field label="接收通知邮箱" hint="多个收件人请用英文逗号分隔"><input value={notifications.email_to || ""} onChange={(e) => setNotifications({ ...notifications, email_to: e.target.value })} placeholder="admin@example.com" /></Field>
          {(notifications.email_provider || "smtp") === "smtp" ? (
            <>
              <div className="settings-fields-grid">
                <Field label="SMTP 传输加密">
                  <select
                    value={notifications.smtp_security || "starttls"}
                    onChange={(e) => {
                      const nextSec = e.target.value as "tls" | "starttls" | "none";
                      const curPort = Number(notifications.smtp_port || 0);
                      const autoPort = nextSec === "tls" ? 465 : nextSec === "none" ? 25 : 587;
                      const nextPort = !curPort || curPort === 25 || curPort === 465 || curPort === 587 ? autoPort : curPort;
                      setNotifications({ ...notifications, smtp_security: nextSec, smtp_port: nextPort });
                    }}
                  >
                    <option value="tls">SMTPS（SSL/TLS 直连 · 默认 465）</option>
                    <option value="starttls">SMTP + STARTTLS（显式加密 · 默认 587）</option>
                    <option value="none">SMTP 明文（无加密 · 默认 25）</option>
                  </select>
                </Field>
                <Field label="SMTP 服务器地址"><input value={notifications.smtp_host || ""} onChange={(e) => setNotifications({ ...notifications, smtp_host: e.target.value })} placeholder="smtp.example.com" /></Field>
                <NumberField label="SMTP 端口" min={1} max={65535} value={notifications.smtp_port ?? 587} onChange={(smtp_port) => setNotifications({ ...notifications, smtp_port })} />
              </div>
              <div className="settings-fields-grid-2">
                <Field label="SMTP 用户名"><input value={notifications.smtp_username || ""} onChange={(e) => setNotifications({ ...notifications, smtp_username: e.target.value })} placeholder="noreply@example.com" /></Field>
                <Field label="SMTP 密码 / 授权码"><input type="password" autoComplete="new-password" value={notifications.smtp_password || ""} onChange={(e) => setNotifications({ ...notifications, smtp_password: e.target.value })} /></Field>
              </div>
              <Toggle checked={Boolean(notifications.smtp_skip_tls_verify)} onChange={(smtp_skip_tls_verify) => setNotifications({ ...notifications, smtp_skip_tls_verify })} label="跳过 TLS 证书校验（自建邮箱自签证书时开启）" />
            </>
          ) : null}
          {(notifications.email_provider === "resend" || notifications.email_provider === "sendgrid") ? (
            <div className="settings-fields-grid-2">
              <Field label={notifications.email_provider === "resend" ? "Resend API Key" : "SendGrid API Key"}><input type="password" autoComplete="new-password" value={notifications.email_api_key || ""} onChange={(e) => setNotifications({ ...notifications, email_api_key: e.target.value })} placeholder={notifications.email_provider === "resend" ? "re_..." : "SG...."} /></Field>
              <Field label="自定义 API 地址（可选）"><input type="url" value={notifications.email_api_endpoint || ""} onChange={(e) => setNotifications({ ...notifications, email_api_endpoint: e.target.value })} placeholder={notifications.email_provider === "resend" ? "https://api.resend.com/emails" : "https://api.sendgrid.com/v3/mail/send"} /></Field>
            </div>
          ) : null}
          {notifications.email_provider === "mailgun" ? (
            <div className="settings-fields-grid-2">
              <Field label="Mailgun API Key"><input type="password" autoComplete="new-password" value={notifications.email_api_key || ""} onChange={(e) => setNotifications({ ...notifications, email_api_key: e.target.value })} /></Field>
              <Field label="Mailgun 发信域名"><input value={notifications.mailgun_domain || ""} onChange={(e) => setNotifications({ ...notifications, mailgun_domain: e.target.value })} placeholder="mg.example.com" /></Field>
              <Field label="Mailgun 区域">
                <select value={notifications.mailgun_region || "us"} onChange={(e) => setNotifications({ ...notifications, mailgun_region: e.target.value as "us" | "eu" })}>
                  <option value="us">美国区域 (api.mailgun.net)</option>
                  <option value="eu">欧洲区域 (api.eu.mailgun.net)</option>
                </select>
              </Field>
              <Field label="自定义 API 地址（可选）"><input type="url" value={notifications.email_api_endpoint || ""} onChange={(e) => setNotifications({ ...notifications, email_api_endpoint: e.target.value })} placeholder="留空则按区域自动拼接" /></Field>
            </div>
          ) : null}
          {notifications.email_provider === "webhook" ? (
            <div className="settings-fields-grid-2">
              <Field label="HTTP 接口地址"><input type="url" value={notifications.email_api_endpoint || ""} onChange={(e) => setNotifications({ ...notifications, email_api_endpoint: e.target.value })} placeholder="https://mail.example.com/api/send" /></Field>
              <Field label="Bearer Token（可选）"><input type="password" autoComplete="new-password" value={notifications.email_api_key || ""} onChange={(e) => setNotifications({ ...notifications, email_api_key: e.target.value })} /></Field>
            </div>
          ) : null}
          <Button type="button" variant="secondary" onClick={() => void save("notify-email-test", () => api.post("/api/admin/notify-config/test", { channel: "email" }), "测试邮件已发送")} disabled={saving.size > 0 || loadFailures.length > 0}>{saving.has("notify-email-test") ? <Spinner label="正在发送" /> : <><Mail size={16} />发送测试邮件</>}</Button>
        </SettingSection>
        <SettingSection icon={<Bell size={19} />} title="事件通知" description="选择需要推送的管理事件"><div className="settings-check-list event-grid">{[["notify_login", "用户登录"], ["notify_subscribe_fetch", "订阅拉取"], ["notify_server_offline", "服务器离线"], ["notify_server_online", "服务器恢复"], ["notify_over_limit", "流量超限"], ["notify_package_expiring", "套餐即将到期"], ["notify_package_expired", "套餐已到期"], ["notify_user_registered", "用户注册"], ["notify_telegram_bound", "Telegram 绑定"], ["notify_cert_result", "证书操作"], ["notify_agent_long_offline", "Agent 长时离线"], ["notify_device_limit_exceeded", "设备数超限"]].map(([key, label]) => <label className="checkbox-row" key={key}><input type="checkbox" checked={Boolean(notifications[key as keyof NotificationSettings])} onChange={(e) => setNotifications({ ...notifications, [key]: e.target.checked })} /><span>{label}</span></label>)}</div></SettingSection>
        <SettingSection icon={<Gauge size={19} />} title="阈值与日报" description="通知触发条件"><Toggle checked={notifications.notify_daily_traffic} onChange={(notify_daily_traffic) => setNotifications({ ...notifications, notify_daily_traffic })} label="发送每日流量摘要" /><Toggle checked={notifications.notify_traffic_threshold} onChange={(notify_traffic_threshold) => setNotifications({ ...notifications, notify_traffic_threshold })} label="启用自定义流量阈值" /><div className="settings-fields-grid"><Field label="日报时间"><input type="time" value={notifications.notify_daily_traffic_time} onChange={(e) => setNotifications({ ...notifications, notify_daily_traffic_time: e.target.value })} /></Field><NumberField label="流量阈值（%）" min={1} max={100} value={notifications.notify_traffic_threshold_percent} onChange={(value) => setNotifications({ ...notifications, notify_traffic_threshold_percent: value })} /><NumberField label="到期提前（天）" min={1} max={365} value={notifications.notify_package_expiring_days} onChange={(value) => setNotifications({ ...notifications, notify_package_expiring_days: value })} /><NumberField label="Agent 离线（分钟）" min={1} max={1440} value={notifications.notify_agent_long_offline_minutes} onChange={(value) => setNotifications({ ...notifications, notify_agent_long_offline_minutes: value })} /><NumberField label="上下线容忍（秒）" min={0} value={notifications.notify_server_tolerance_seconds} onChange={(value) => setNotifications({ ...notifications, notify_server_tolerance_seconds: value })} /></div></SettingSection>
        <SaveRow label="保存通知设置" saving={saving.has("notifications")} disabled={saving.size > 0 || loadFailures.length > 0} />
      </form>

      <section id="settings-maintenance" className="settings-settings-group settings-update-group" role="tabpanel" aria-labelledby={settingsTabID("settings-maintenance")} hidden={activeGroup !== "settings-maintenance"} tabIndex={0}>
        <SystemUpdatePanel
          info={updateInfo}
          checking={updateChecking}
          checkError={updateCheckError}
          runState={updateRunState}
          progress={updateProgress}
          logs={updateLog}
          runError={updateRunError}
          autoUpdateEnabled={panelAutoUpdate}
          autoUpdateSaving={panelAutoUpdateSaving}
          notify={notify}
          onCheck={() => void checkUpdate()}
          onApply={() => setConfirmUpdate(true)}
          onToggleAutoUpdate={(next) => void togglePanelAutoUpdate(next)}
        />
        <MihomoCorePanel
          status={mihomoStatus}
          loading={mihomoLoading}
          working={mihomoWorking}
          error={mihomoError}
          onRefresh={() => void loadMihomoStatus()}
          onInstall={() => void installMihomo()}
          onSwitchVersion={() => setMihomoVersionModalOpen(true)}
        />
        <BackupPanel notify={notify} />
        {visitedGroups.has("settings-maintenance") ? <DebugLogsPanel notify={notify} /> : null}
      </section>
    </div> : null}
    {confirmTokenReset ? <ConfirmDialog title="重新生成 API Token" description="所有使用当前 Token 的脚本和集成都会立即失效，需要逐一替换。" confirmLabel="确认重新生成" working={saving.has("token")} onCancel={() => setConfirmTokenReset(false)} onConfirm={() => void regenerateToken()} /> : null}
    {confirmUpdate && updateInfo ? <ConfirmDialog
      title={`更新到 ${updateTargetLabel(updateInfo)}`}
      description={updateConfirmationDescription(updateInfo)}
      confirmLabel="确认更新"
      tone="primary"
      onCancel={() => setConfirmUpdate(false)}
      onConfirm={() => void applyUpdate()}
    /> : null}
    {mihomoVersionModalOpen ? <MihomoVersionModal currentVersion={mihomoStatus?.current_version || ""} onClose={() => setMihomoVersionModalOpen(false)} onSwitch={installMihomo} /> : null}
    {probeServerPickerOpen ? <Dialog title="选择服务器" description={`已选择 ${visibleProbeServerDraft.length} / ${servers.length}`} onClose={() => setProbeServerPickerOpen(false)} wide>
      <div className="probe-server-picker">
        <div className="probe-server-picker-toolbar">
          <div className="probe-server-picker-search">
            <Search size={17} aria-hidden="true" />
            <input autoFocus value={probeServerSearch} onChange={(event) => setProbeServerSearch(event.target.value)} placeholder="搜索名称、IP 或域名" aria-label="搜索服务器" />
          </div>
          <Button type="button" variant="secondary" aria-pressed={allProbeServersSelected} onClick={toggleAllProbeServers} disabled={!servers.length}>{allProbeServersSelected ? "取消全选" : "全选"}</Button>
        </div>
        <div className="probe-server-picker-list" role="group" aria-label="公开显示服务器">
          {visibleProbeServers.length ? visibleProbeServers.map((server) => <label className="probe-server-picker-option" key={server.id}>
            <input type="checkbox" checked={visibleProbeServerDraft.includes(server.id)} onChange={() => toggleProbeServer(server.id)} />
            <span>
              <strong>{server.name}</strong>
              {server.ip_address || server.domain ? <small>{[server.ip_address, server.domain].filter(Boolean).join(" · ")}</small> : null}
            </span>
          </label>) : <p className="probe-server-picker-empty">没有匹配的服务器</p>}
        </div>
        <div className="probe-server-picker-footer"><span>{visibleProbeServerDraft.length} 台服务器已选择</span><div className="dialog-actions"><Button type="button" variant="secondary" onClick={() => setProbeServerPickerOpen(false)}>取消</Button><Button type="button" onClick={() => {
          const selectedIDs = validProbeServerIDs(probeServerDraft);
          const keepDefaultSelection = knownProbeServerIDs.length === 0
            ? probe.server_ids_default
            : knownProbeServerIDs.every((id) => selectedIDs.includes(id));
          setProbe({ ...probe, server_ids: selectedIDs, server_ids_default: keepDefaultSelection });
          setProbeServerPickerOpen(false);
        }}>完成</Button></div></div>
      </div>
    </Dialog> : null}
  </>;
}

function SettingSection({ icon, title, description, children }: { icon: ReactNode; title: string; description: string; children: ReactNode }) {
  return <Surface className="settings-workbench-section"><div className="settings-heading"><span className="settings-icon">{icon}</span><div><h3>{title}</h3><p>{description}</p></div></div><div className="settings-section-body">{children}</div></Surface>;
}

function BrandAssetField({ label, value, preview, onValueChange, onUpload, onReset }: {
  label: string;
  value: string;
  preview: string;
  onValueChange: (value: string) => void;
  onUpload: (file: File | undefined) => void;
  onReset: () => void;
}) {
  const inputLabel = `${label} URL`;
  return <div className="field branding-asset-field">
    <span className="field-label">{inputLabel}</span>
    <div className="branding-asset-control">
      <span className="branding-asset-preview" aria-hidden="true"><img src={preview} alt="" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.src = "/brand.png"; }} /></span>
      <input aria-label={inputLabel} value={value} onChange={(event) => onValueChange(event.target.value)} placeholder="https://... 或 /assets/brand.png" />
      <label className="branding-asset-upload" title={`上传${label}`} aria-label={`上传${label}`}>
        <ImageUp size={17} />
        <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon,image/vnd.microsoft.icon,.ico" onChange={(event) => {
          onUpload(event.currentTarget.files?.[0]);
          event.currentTarget.value = "";
        }} />
      </label>
      <IconButton type="button" label={`恢复默认${label}`} onClick={onReset}><RotateCcw size={16} /></IconButton>
    </div>
    <small>支持站内路径、http(s) 地址或上传 PNG、JPG、WEBP、SVG、ICO（最大 750 KB）</small>
  </div>;
}

function SystemUpdatePanel({ info, checking, checkError, runState, progress, logs, runError, autoUpdateEnabled, autoUpdateSaving, notify, onCheck, onApply, onToggleAutoUpdate }: {
  info: UpdateInfo | null;
  checking: boolean;
  checkError: string;
  runState: UpdateRunState;
  progress: UpdateProgress | null;
  logs: UpdateProgress[];
  runError: string;
  autoUpdateEnabled: boolean;
  autoUpdateSaving: boolean;
  notify: Notify;
  onCheck: () => void;
  onApply: () => void;
  onToggleAutoUpdate: (enabled: boolean) => void;
}) {
  const running = runState === "running" || runState === "restarting";
  const docker = info?.deployment_mode === "docker" || info?.update_scope === "none";
  const canApply = Boolean(info?.has_update && info.can_apply === true && !docker);
  const overallProgress = progress ? updateOverallProgress(progress) : 0;
  const progressHeading = progress?.step === "rolling_back"
    ? "正在回滚发布"
    : runState === "restarting"
      ? "正在等待服务恢复"
      : runState === "success"
        ? "更新完成"
        : runState === "error"
          ? "更新未完成"
          : "正在更新";
  const releaseAware = Boolean(info?.product_release || info?.target_release);
  const managedExternalWeb = info?.managed_external_web === true;
  const warning = info?.warning || (info?.external_web_root && !managedExternalWeb
      ? "当前前端未由受管发布目录管理，一键更新不会替换前端；前端需要单独发布。"
    : info?.has_update && info.can_apply !== true
      ? "当前后端尚未提供安全的网页更新能力，请先按 README 使用命令行更新。"
      : "");
  const composeCommand = "docker compose pull && docker compose up -d";

  return <SettingSection icon={<RefreshCw size={19} />} title="系统更新" description="从 GitHub Release 检查并安装已发布的正式版本">
    <div className="system-update-versions" aria-label="系统版本状态">
      <div><span>{releaseAware ? "当前发布" : "当前版本"}</span><strong>{info ? updateCurrentLabel(info) : (checking ? "读取中" : "未知")}</strong></div>
      <div><span>{releaseAware ? "目标发布" : "最新版本"}</span><strong>{info ? updateTargetLabel(info) : (checking ? "检查中" : "未知")}</strong></div>
      <div><span>更新范围</span><strong>{info ? updateScopeLabel(info) : "待检查"}</strong>{info?.api_contract !== undefined ? <small>兼容协议 {String(info.api_contract)}</small> : null}</div>
      <div className="system-update-status"><span>状态</span>{checking
        ? <Badge tone="info">正在检查</Badge>
        : transactionHasFailed(info?.transaction_state)
          ? <Badge tone="bad">上次未完成</Badge>
        : info?.has_update
          ? <Badge tone="warn">发现新版本</Badge>
          : info
            ? <Badge tone="good">已是最新</Badge>
            : <Badge tone="neutral">检查失败</Badge>}</div>
    </div>

    {visibleUpdateComponents(info?.components).length ? <div className="system-update-components" aria-label="发布组件">
      <div className="system-update-components-heading"><strong>发布组件</strong><span>{managedExternalWeb ? "统一事务" : "组件状态"}</span></div>
      {visibleUpdateComponents(info?.components).map((component, index) => {
        const current = component.current_version?.trim() || "未安装";
        const target = component.target_version?.trim() || current;
        return <div className="system-update-component" key={`${component.name}-${index}`}>
          <div className="system-update-component-name"><strong>{updateComponentLabel(component)}</strong><small>{component.required ? "必需组件" : "可选组件"}</small></div>
          <div className="system-update-component-versions"><small>{current}</small><strong>{target}</strong></div>
          <div className="system-update-component-state"><small>{updateComponentActionLabel(component.action)}</small><Badge tone={updateComponentStatusTone(component.status)}>{updateComponentStatusLabel(component.status)}</Badge></div>
        </div>;
      })}
    </div> : null}

    {warning ? <div className="system-update-notice" role="note"><Shield size={17} /><span>{warning}</span></div> : null}
    {docker ? <div className="system-update-command">
      <div><strong>请在 Docker 宿主机更新</strong><span>容器内替换程序无法持久保存，因此面板不会直接执行更新。</span></div>
      <div className="system-update-command-line"><code>{composeCommand}</code><IconButton label="复制 Docker 更新命令" onClick={() => void navigator.clipboard.writeText(composeCommand).then(() => notify("Docker 更新命令已复制")).catch(() => notify("复制失败，请手动复制命令", "error"))}><Copy size={16} /></IconButton></div>
    </div> : null}

    {info?.release_notes ? <details className="system-update-notes">
      <summary>查看发布说明</summary>
      <div>{info.release_notes}</div>
    </details> : null}

    {checkError ? <div className="system-update-error" role="alert">{checkError}</div> : null}
    {runError ? <div className="system-update-error" role="alert">{runError}</div> : null}
    {progress && runState !== "idle" ? <div className={`system-update-progress is-${runState}`} role="status" aria-live="polite">
      <div className="system-update-progress-heading"><strong>{progressHeading}</strong><span>{overallProgress}%</span></div>
      <div className="system-update-progress-track" role="progressbar" aria-label="系统更新进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={overallProgress}><span style={{ width: `${overallProgress}%` }} /></div>
      <p>{progress.message}</p>
      {logs.length > 1 ? <ol className="system-update-log">{logs.map((entry, index) => <li key={`${entry.step}-${index}`}>{entry.message}</li>)}</ol> : null}
    </div> : null}

    <div className="system-update-footer">
      <div className="system-update-autoupdate-inline">
        <Toggle
          checked={autoUpdateEnabled}
          disabled={autoUpdateSaving || running}
          label="自动更新"
          onChange={onToggleAutoUpdate}
        />
        {docker ? <span className="system-update-autoupdate-note">仅非 Docker 生效</span> : null}
      </div>
      <div className="system-update-actions">
        {info?.release_url && /^https?:\/\//i.test(info.release_url.trim()) ? <a className="button button-secondary" href={info.release_url.trim()} target="_blank" rel="noreferrer"><ExternalLink size={16} />查看发布页</a> : null}
        <Button type="button" variant="secondary" onClick={onCheck} disabled={checking || running}><RefreshCw size={16} />{checking ? "正在检查" : "检查更新"}</Button>
        <Button type="button" onClick={onApply} disabled={!canApply || running}><Download size={16} />立即更新</Button>
      </div>
    </div>
  </SettingSection>;
}

function MihomoCorePanel({ status, loading, working, error, onRefresh, onInstall, onSwitchVersion }: {
  status: MihomoCoreStatus | null;
  loading: boolean;
  working: boolean;
  error: string;
  onRefresh: () => void;
  onInstall: () => void;
  onSwitchVersion: () => void;
}) {
  const sourceLabel = status?.source === "managed"
    ? "Arcway 管理"
    : status?.source === "env"
      ? "MIHOMO_BIN"
      : status?.source === "path"
        ? "系统 PATH"
        : "未安装";
  const actionLabel = status?.ready
    ? status.update_available && status.target_version
      ? `更新到 ${status.target_version}`
      : "检查并更新"
    : `安装 ${status?.target_version || "后端目标版本"}`;
  const canInstall = Boolean(status?.manageable);

  return <SettingSection icon={<Cpu size={19} />} title="主控 Mihomo 核心" description="仅供主控本机节点测速使用；家用测速端和远程 Agent 各自管理核心">
    <div className="system-update-versions" aria-label="Mihomo 核心状态">
      <div><span>当前版本</span><strong>{status?.current_version || (loading ? "读取中" : "未安装")}</strong></div>
      <div><span>后端目标版本</span><strong>{status?.target_version || (loading ? "读取中" : status && !status.manageable ? "不支持自动安装" : status?.latest_error ? "检查失败" : "尚未配置")}</strong></div>
      <div><span>来源</span><strong>{sourceLabel}</strong></div>
      <div className="system-update-status"><span>状态</span>{loading
        ? <Badge tone="info">正在检查</Badge>
        : status?.ready && status.update_available
          ? <Badge tone="warn">可更新</Badge>
          : status?.ready
            ? <Badge tone="good">已就绪</Badge>
            : status?.manageable
              ? <Badge tone="neutral">待安装</Badge>
              : <Badge tone="neutral">外部管理</Badge>}</div>
    </div>
    {status?.source === "env" || status?.source === "path" ? <div className="system-update-notice" role="note"><Shield size={17} /><span>当前核心由 {sourceLabel} 提供，Arcway 不会覆盖它；请在对应位置自行更新。</span></div> : null}
    {status?.source === "none" && status.manageable ? <div className="system-update-command"><div><strong>新装机按需安装</strong><span>可现在安装后端指定版本；若暂不安装，首次从主控执行节点测速时仍会自动安装。</span></div></div> : null}
    {status?.source === "none" && !status.manageable ? <div className="system-update-notice" role="note"><Shield size={17} /><span>当前平台不支持自动安装 Mihomo；请通过 MIHOMO_BIN 提供兼容核心。</span></div> : null}
    {status?.latest_error ? <div className="system-update-notice" role="note"><Shield size={17} /><span>暂时无法读取后端目标版本；点击检查并更新时会再次尝试。{status.latest_error}</span></div> : null}
    {status?.path ? <div className="system-update-command-line"><code>{status.path}</code></div> : null}
    {error ? <div className="system-update-error" role="alert">{error}</div> : null}
    <div className="system-update-actions">
      <Button type="button" variant="secondary" onClick={onRefresh} disabled={loading || working}><RefreshCw size={16} />刷新状态</Button>
      {canInstall ? <Button type="button" variant="secondary" onClick={onSwitchVersion} disabled={loading || working}><RotateCcw size={16} />切换版本</Button> : null}
      {canInstall ? <Button type="button" onClick={onInstall} disabled={working}>{working ? <Spinner label={status?.ready ? "更新中" : "安装中"} /> : <><Download size={16} />{actionLabel}</>}</Button> : null}
    </div>
  </SettingSection>;
}

function MihomoVersionModal({
  currentVersion,
  onClose,
  onSwitch,
}: {
  currentVersion: string;
  onClose: () => void;
  onSwitch: (version: string) => Promise<boolean>;
}) {
  const [loading, setLoading] = useState(true);
  const [versions, setVersions] = useState<string[]>([]);
  const [selectedVersion, setSelectedVersion] = useState("");
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await api.get<MihomoVersionsResponse>("/api/admin/speedtest/mihomo/versions");
        if (active) {
          setVersions(res.versions || []);
          if (res.versions && res.versions.length > 0) {
            setSelectedVersion(res.versions[0]);
          }
        }
      } catch (e) {
        if (active) {
          setError(messageOf(e, "获取版本列表失败"));
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedVersion) return;
    setSwitching(true);
    setError("");
    const success = await onSwitch(selectedVersion);
    setSwitching(false);
    if (success) {
      onClose();
    }
  };

  return (
    <Dialog
      title="切换 Mihomo 核心版本"
      description="支持在线切换到内核的任意稳定版本。"
      onClose={onClose}
      dismissible={!switching}
    >
      <form onSubmit={handleSubmit} className="form-stack">
        {error ? <div className="system-update-error" role="alert">{error}</div> : null}
        <div className="system-update-versions" aria-label="核心当前版本">
          <div><span>当前已安装</span><strong>{currentVersion || "未安装"}</strong></div>
        </div>

        <Field label="目标版本" hint="选择要安装或切换的内核版本">
          {loading ? (
            <div className="center-state"><Spinner label="正在获取版本列表..." /></div>
          ) : (
            <select
              value={selectedVersion}
              onChange={(e) => setSelectedVersion(e.target.value)}
              disabled={switching || versions.length === 0}
            >
              {versions.map((ver, idx) => (
                <option key={ver} value={ver}>
                  {ver} {idx === 0 ? "（最新 Release）" : ""} {ver === `v${currentVersion}` || ver === currentVersion ? "— 当前版本" : ""}
                </option>
              ))}
            </select>
          )}
        </Field>

        <div className="system-update-notice" role="note">
          <Shield size={17} />
          <span>点击确认切换后将自动下载对应架构内核并解压校验，完成后立即对后续节点测速生效。</span>
        </div>

        <div className="dialog-actions">
          <Button type="button" variant="secondary" onClick={onClose} disabled={switching}>
            取消
          </Button>
          <Button type="submit" disabled={switching || loading || !selectedVersion}>
            {switching ? <Spinner label="正在下载切换..." /> : <><Download size={16} />确认切换</>}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function NumberField({ label, value, onChange, min = 1, max }: { label: string; value: number; onChange: (value: number) => void; min?: number; max?: number }) {
  return <Field label={label}><input type="number" min={min} max={max} value={value} onChange={(event) => onChange(Number(event.target.value))} /></Field>;
}

function SaveRow({ label, saving, disabled = false }: { label: string; saving: boolean; disabled?: boolean }) {
  return <div className="settings-save-row"><Button type="submit" disabled={disabled}>{saving ? <Spinner label="正在保存" /> : <><Save size={16} />{label}</>}</Button></div>;
}
