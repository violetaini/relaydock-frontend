import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { getViewCache, setViewCache } from "./view-cache";
import { parseOutboundShareURI } from "./outbound-uri";
import {
  Activity,
  ArrowDown,
  ArrowLeftRight,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpFromLine,
  Check,
  CheckCircle2,
  ChevronDown,
  Clipboard,
  Cloud,
  Code2,
  Copy,
  Cpu,
  Eye,
  FileKey2,
  Gauge,
  Globe,
  Grid2X2,
  GripVertical,
  HardDrive,
  HardDriveDownload,
  KeyRound,
  List,
  MemoryStick,
  Network,
  Pencil,
  Play,
  Plus,
  Radio,
  Receipt,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  Server,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  TerminalSquare,
  Trash2,
  TriangleAlert,
  UploadCloud,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { api, openDashboardSocket, requestStream } from "./api";
import {
  PortCheckHint,
  isPortCheckBlocking,
  portCheckNetworkForProtocol,
  useDebouncedPortCheck,
} from "./port-check";
import { CountryFlag, GLOBAL_COUNTRY_REGIONS, getCountryRegionLabel } from "./country-flag";
import {
  DEFAULT_GITHUB_PROXY,
  GITHUB_PROXY_PRESETS,
  applyInstallCommandOptions,
  normalizeGitHubProxyInput,
} from "./install-command-options";
import { NAVIGATION_REQUEST_EVENT, type NavigationRequestDetail } from "./navigation-guard";
import { ServerBillingDialog } from "./server-billing-dialog";
import { evaluateServerBilling, formatCurrencyAmount, normalizeDateInput } from "./server-billing";
import type { NginxMode, RealtimeMessage, RemoteServer, ServerListResponse, SharedServerToken } from "./types";
import { isPortableServer } from "./types";
import {
  findBestMatchingCertificate,
  managedTLSHostnameForCertificate,
  certificateMatchRankForHost,
} from "./tls-cert-match";
import {
  buildTrojanInbound,
  buildWireGuardClientProfile,
  buildWireGuardClientConfig,
  buildWireGuardInbound,
  generateWireGuardKeyPair,
  type TrojanCombination,
  type TrojanInboundFields,
  type WireGuardInboundFields,
} from "./xray-inbound-presets";
import {
  applyXrayBasicDefaults,
  freedomDomainStrategies,
  readXrayBasicSettings,
  routingDomainStrategies,
  setXrayBasicRule,
  setXrayFreedomStrategy,
  setXrayLog,
  setXrayRoutingStrategy,
  setXrayTorrentBlocked,
  xrayBlockedDomainPresets,
  xrayDirectDomainPresets,
  xrayIPPresets,
  xrayServicePresets,
  type XrayPresetOption,
} from "./xray-basic-config";
import { WarpManagement } from "./warp-management";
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
  formatBytes,
  relativeTime,
  statusTone,
} from "./ui";
import "./services-workbench.css";
import type { WebSSHStatus } from "./webssh-panel";
import { ServerRecycleBinDialog } from "./server-recycle-bin-dialog";
import { XrayDNSSettings } from "./xray-dns-settings";

let webSSHPanelPreload: Promise<typeof import("./webssh-panel")> | null = null;

function preloadWebSSHPanel() {
  if (!webSSHPanelPreload) {
    webSSHPanelPreload = import("./webssh-panel").catch((reason) => {
      webSSHPanelPreload = null;
      throw reason;
    });
  }
  return webSSHPanelPreload;
}

const WebSSHPanel = lazy(() => preloadWebSSHPanel());

function WebSSHLoadingShell({ serverName, label }: { serverName: string; label: string }) {
  return (
    <div className="service-webssh-shell" aria-live="polite">
      <div className="service-webssh-shell-head">
        <div className="service-webssh-shell-identity">
          <span className="service-webssh-shell-dot" aria-hidden="true" />
          <strong>{serverName}</strong>
          <span className="service-webssh-shell-pill">正在准备终端</span>
        </div>
      </div>
      <div className="service-webssh-shell-body">
        <Spinner label={label} />
      </div>
    </div>
  );
}

type Notify = (message: string, tone?: "success" | "error") => void;
type ViewMode = "cards" | "list";
type StatusFilter = "all" | "online" | "offline" | "xray";

// Long-press drag reorder for server cards/rows. The backend has no server
// sort field, so the order persists locally (same approach as the nav order):
// stored ids first, unknown/new servers appended, deleted ids pruned.
export const SERVER_ORDER_STORAGE_KEY = "relaydock-server-order";

export function mergeServerOrder(serverIDs: number[], order: number[]): number[] {
  const known = new Set(serverIDs);
  const merged: number[] = [];
  for (const id of order) {
    if (known.has(id) && !merged.includes(id)) merged.push(id);
  }
  for (const id of serverIDs) {
    if (!merged.includes(id)) merged.push(id);
  }
  return merged;
}

export function sortServersByOrder<T extends { id: number }>(servers: T[], order: number[]): T[] {
  const rank = new Map(mergeServerOrder(servers.map((server) => server.id), order).map((id, index) => [id, index]));
  return [...servers].sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
}

export function moveServerInOrder(order: number[], fromID: number, toID: number): number[] {
  const from = order.indexOf(fromID);
  const to = order.indexOf(toID);
  if (from < 0 || to < 0 || from === to) return order;
  const next = [...order];
  next.splice(to, 0, next.splice(from, 1)[0]);
  return next;
}

function readStoredServerOrder(): number[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(SERVER_ORDER_STORAGE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === "number" && Number.isFinite(id)) : [];
  } catch {
    return [];
  }
}

// Keep the service-management fallback responsive when the dashboard WebSocket
// is unavailable. Individual refreshes are deduplicated below, so a slow
// controller never turns this cadence into overlapping requests.
const serviceManagementRefreshIntervalMs = 1_000;

interface ManagedServer extends RemoteServer {
  token?: string;
  pull_token?: string;
  agent_token?: string;
  pull_address?: string;
  pull_port?: number;
  traffic_reset_day?: number;
  traffic_used_offset?: number;
  use_443?: boolean;
  steal_mode?: string;
  site_type?: string;
  site_value?: string;
  ddns_enabled?: boolean;
  ddns_provider_id?: number;
  ddns_last_synced_at?: string;
  ddns_last_error?: string;
  ddns_pending?: boolean;
  boot_time?: string;
  system_traffic_updated_at?: string;
}

interface ActionResponse {
  success?: boolean;
  message?: string;
  error?: string;
  output?: string;
}

interface WireGuardCreateResponse extends ActionResponse {
  node_id?: number;
  node?: { id?: number };
  client_config?: string;
}

interface DeleteImpactCounts {
  nodes?: number;
  subaccounts?: number;
  inbound_configs?: number;
  outbounds?: number;
  xray_snapshots?: number;
  batch_inbounds?: number;
  batch_outbounds?: number;
  node_traffic?: number;
  user_traffic?: number;
  user_email_traffic?: number;
  traffic_snapshots?: number;
  node_traffic_snapshots?: number;
  user_traffic_snapshots?: number;
  system_traffic_snapshots?: number;
  stat_records?: number;
  total?: number;
}

type DeleteTaskStatus = "pending" | "dispatched" | "agent_uninstalled" | "failed";

interface DeleteImpact {
  server?: {
    id?: number;
    name?: string;
    ownership?: "owned" | "shared";
    online?: boolean;
    agent_uninstall_v2?: boolean | null;
    xray_mode?: string;
    warp_installed?: boolean;
  };
  counts?: DeleteImpactCounts;
  blocker?: string | null;
  conflicts?: {
    tunnel_templates?: Array<{ id?: number; public_id?: string; name?: string }>;
    forwards?: Array<{ id?: number; public_id?: string; username?: string; name?: string; desired_state?: string; observed_state?: string; last_error?: string }>;
    port_allocations?: number;
    packages?: string[];
    tunnel_template_packages?: string[];
    direct_node_grants?: number;
    user_created_nodes?: number;
    duplicate_server_names?: boolean;
  };
  can_force_delete?: boolean;
  can_cleanup_forwarding?: boolean;
  deletion_task?: {
    status?: DeleteTaskStatus;
    last_error?: string;
    message?: string;
    retry_message?: string;
    expires_at?: string;
  };
}

interface DeleteImpactResponse extends ActionResponse, DeleteImpact {
  impact?: DeleteImpact;
}

interface LineSpeedtestResult {
  ping_ms?: number;
  download_mbps?: number;
  upload_mbps?: number;
  jitter_ms?: number;
  packet_loss_percent?: number;
  isp?: string;
  test_server?: string;
  server_name?: string;
  server_location?: string;
  egress_ip?: string;
  created_at?: string;
  timestamp?: string;
}

interface LineSpeedtestJob {
  id?: string | number;
  job_id?: string | number;
  status?: string;
  error?: string;
  result?: LineSpeedtestResult;
  created_at?: string;
  completed_at?: string;
}

interface LineSpeedtestJobResponse extends LineSpeedtestJob {
  job?: LineSpeedtestJob;
}

interface LineSpeedtestTarget {
  key: string;
  kind: "master" | "remote";
  server_id?: number;
  name: string;
  online: boolean;
  installed: boolean;
  managed: boolean;
  owned?: boolean;
  license_accepted?: boolean;
  supported?: boolean;
  upgrade_required?: boolean;
  implementation?: string;
  version?: string;
  running: boolean;
  last_result?: LineSpeedtestResult;
  last_job?: LineSpeedtestJob;
  error?: string;
}

interface DNSProviderWire {
  id?: number;
  ID?: number;
  name?: string;
  Name?: string;
  provider_type?: string;
  ProviderType?: string;
}

interface DNSProviderOption {
  id: number;
  name: string;
  providerType: string;
}

interface DNSProvidersResponse extends ActionResponse {
  providers?: DNSProviderWire[];
}

interface DDNSStatusResponse extends ActionResponse {
  id?: number;
  name?: string;
  domain?: string;
  ddns_enabled: boolean;
  ddns_provider_id: number;
  ddns_provider_name?: string;
  matched_domain?: string;
  ddns_last_synced_at?: string;
  ddns_last_error?: string;
  ddns_pending: boolean;
  pull_address?: string;
  ip_address?: string;
  ip_address_v6?: string;
}

interface ServiceState {
  installed: boolean;
  running: boolean;
  version?: string;
}

interface ServiceStatusResponse extends ActionResponse {
  xray?: ServiceState;
  nginx?: ServiceState;
}

interface CachedServiceStatus extends ServiceStatusResponse {
  loading: boolean;
  loaded: boolean;
}

interface ServiceTerminalState {
  title: string;
  description: string;
  output: string;
  running: boolean;
  outcome: "running" | "success" | "error";
}

interface RemoteStreamEvent {
  type?: string;
  data?: string;
  message?: string;
  output?: string;
  error?: string;
  hint?: string;
  success?: boolean;
}

interface AgentVersionResponse {
  server_id: number;
  current: string;
  latest: string;
  upgrade_available: boolean;
  current_error?: string;
  latest_error?: string;
}

interface CachedAgentVersion extends Partial<AgentVersionResponse> {
  loading: boolean;
  loaded: boolean;
}

type XrayQuickAction = "start" | "stop" | "restart";

interface QuickXrayConfirmation {
  server: ManagedServer;
  action: "stop";
}

interface SystemInfoResponse extends ActionResponse {
  hostname?: string;
  uptime?: string;
  loadavg?: string;
  agent_version?: string;
  memory?: Record<string, string>;
}

interface XrayConfigResponse extends ActionResponse {
  path?: string;
  config?: string;
}

type XrayResourceKind = "inbound" | "outbound";
type XrayResource = Record<string, unknown>;

interface XrayResourceListResponse extends ActionResponse {
  inbounds?: XrayResource[];
  outbounds?: XrayResource[];
}

interface XrayProtocolCombination {
  dir_name: string;
  protocol: string;
  transport: string;
  security: string;
  has_config: boolean;
}

interface XrayExamplesResponse extends ActionResponse {
  combinations?: XrayProtocolCombination[];
}

interface X25519Response extends ActionResponse {
  privateKey?: string;
  publicKey?: string;
}

interface ManagedCertificateOption {
  id: number;
  domain: string;
  dns_names?: string[];
  remote_server_id?: number;
  remote_server_name?: string;
}

interface ValidCertificatesResponse extends ActionResponse {
  certificates?: ManagedCertificateOption[];
}

interface VlessEncryptionResponse extends ActionResponse {
  decryptionConfig?: string;
  encryption?: string;
}

interface RealityDomainProbe {
  domain: string;
  target?: string;
  success: boolean;
  latency_ms?: number;
  error?: string;
}

interface RealityDomainsResponse extends ActionResponse {
  domains?: RealityDomainProbe[];
}

type XrayRoutingRule = Record<string, unknown>;

interface XrayRoutingResponse extends ActionResponse {
  routing?: {
    rules?: XrayRoutingRule[];
    domainStrategy?: string;
    balancers?: XrayResource[];
    [key: string]: unknown;
  } | null;
}

type ProbeInstallPlatform = "linux" | "windows" | "openwrt";
type PortableProbeCommands = Partial<Record<Exclude<ProbeInstallPlatform, "linux">, string>>;
const installPlatformLabels = { linux: "Linux（systemd）", windows: "Windows", openwrt: "OpenWrt" };
const installPlatforms: readonly ProbeInstallPlatform[] = ["linux", "windows", "openwrt"];
type ServerInstallResponse = ActionResponse & {
  server?: ManagedServer;
  token?: string;
  pull_token?: string;
  agent_token?: string;
  install_command?: string;
  install_commands?: PortableProbeCommands;
};

interface Credentials {
  server: ManagedServer;
  token: string;
  pullToken: string;
  agentToken: string;
  command: string;
  portableCommands?: PortableProbeCommands;
  initialPlatform?: ProbeInstallPlatform;
}

interface UpgradeState {
  targets: AgentUpgradeCandidate[];
  transfer: UpgradeTransfer;
  current: number;
  done: number;
  failed: number;
  logs: string[];
  running: boolean;
}

interface AgentUpgradeCandidate {
  server: ManagedServer;
  current: string;
  latest: string;
}

interface CreateServerForm {
  name: string;
  ipAddress: string;
  pullAddress: string;
  pullPort: string;
  pullToken: string;
  connectionMode: string;
  listenPort: string;
  domain: string;
  xrayMode: string;
  nginxMode: NginxMode;
  trafficLimitGB: string;
  trafficUsedGB: string;
  trafficResetDay: string;
  trafficStatsMode: string;
  trafficSource: string;
  autoUpdateAgent: boolean;
  ipv6Enabled: boolean;
  ddnsEnabled: boolean;
  ddnsProviderID: string;
  countryCode: string;
  stealMode: string;
  siteType: string;
  siteValue: string;
}

const emptyCreateForm: CreateServerForm = {
  name: "",
  ipAddress: "",
  pullAddress: "",
  pullPort: "23889",
  pullToken: "",
  connectionMode: "websocket",
  listenPort: "23889",
  domain: "",
  xrayMode: "embedded",
  nginxMode: "managed",
  trafficLimitGB: "",
  trafficUsedGB: "",
  trafficResetDay: "1",
  trafficStatsMode: "both",
  trafficSource: "system",
  autoUpdateAgent: true,
  ipv6Enabled: true,
  ddnsEnabled: false,
  ddnsProviderID: "0",
  countryCode: "",
  stealMode: "default",
  siteType: "static",
  siteValue: "",
};

function ServerRegionPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (code: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const query = search.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!query) return GLOBAL_COUNTRY_REGIONS;
    return GLOBAL_COUNTRY_REGIONS.filter((item) =>
      item.code.toLowerCase().includes(query) ||
      item.zhName.toLowerCase().includes(query) ||
      item.enName.toLowerCase().includes(query),
    );
  }, [query]);

  const selectedLabel = value ? getCountryRegionLabel(value) : "自动识别（按首次 IP 归属）";
  const showAutoOption = !query || "自动识别按首次ip归属auto".includes(query);

  return (
    <div className="service-region-picker" ref={containerRef}>
      <button
        type="button"
        className="service-region-trigger"
        aria-label="服务器地区"
        aria-expanded={open}
        onClick={() => {
          setOpen((current) => !current);
          setSearch("");
        }}
      >
        <span className="service-region-value">
          <CountryFlag countryCode={value} fallbackSize={16} />
          <span>{selectedLabel}</span>
        </span>
        <ChevronDown size={15} className="service-region-chevron" aria-hidden="true" />
      </button>
      {open ? (
        <div className="service-region-popover" role="listbox" aria-label="选择服务器地区">
          <div className="service-region-search">
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              autoFocus
              aria-label="搜索国家或地区"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="搜索中文名、英文名或代码（如 JP、德国、United States）"
            />
          </div>
          <div className="service-region-list">
            {showAutoOption ? (
              <button
                type="button"
                role="option"
                aria-selected={value === ""}
                className={`service-region-option ${value === "" ? "is-selected" : ""}`}
                onClick={() => {
                  onChange("");
                  setOpen(false);
                }}
              >
                <CountryFlag countryCode="" fallbackSize={15} />
                <span className="service-region-option-names">
                  <strong>自动识别（按首次 IP 归属）</strong>
                  <small>Auto</small>
                </span>
              </button>
            ) : null}
            {filtered.map((item) => {
              const selected = value.toUpperCase() === item.code;
              return (
                <button
                  key={item.code}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`service-region-option ${selected ? "is-selected" : ""}`}
                  onClick={() => {
                    onChange(item.code);
                    setOpen(false);
                  }}
                >
                  <CountryFlag countryCode={item.code} fallbackSize={15} />
                  <span className="service-region-option-names">
                    <strong>{item.zhName}</strong>
                    <small>{item.enName}</small>
                  </span>
                  <span className="service-region-code">{item.code}</span>
                </button>
              );
            })}
            {!showAutoOption && filtered.length === 0 ? (
              <div className="service-region-empty">未找到匹配的国家或地区</div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function assertSuccess<T extends ActionResponse>(response: T, fallback: string): T {
  if (!response || response.success === false) throw new Error(response?.error || response?.message || fallback);
  return response;
}

function messageFrom(reason: unknown, fallback: string): string {
  return reason instanceof Error ? reason.message : fallback;
}

function parseXrayConfigObject(value: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function xrayConfigSection(value: string, key: string): Record<string, unknown> {
  const parsed = parseXrayConfigObject(value);
  const section = parsed?.[key];
  return section && typeof section === "object" && !Array.isArray(section) ? section as Record<string, unknown> : {};
}

function xrayConfigArrayLength(value: unknown): number {
  return Array.isArray(value) ? value.length : 0;
}

function lineSpeedtestMetric(value: number | undefined, suffix: string): string {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? `${numeric.toFixed(1)} ${suffix}` : "-";
}

function lineSpeedtestServer(result: LineSpeedtestResult | undefined): string {
  if (!result) return "-";
  return result.test_server
    || [result.server_name, result.server_location].filter(Boolean).join(" · ")
    || "-";
}

function lineSpeedtestJobState(response: LineSpeedtestJobResponse): { status: string; error: string; result?: LineSpeedtestResult; job: LineSpeedtestJob } {
  const job = response.job ?? response;
  return {
    status: String(job.status || response.status || "running").trim().toLowerCase(),
    error: String(job.error || response.error || "").trim(),
    result: response.result ?? job.result,
    job,
  };
}

function lineSpeedtestNeedsAgentUpgrade(target: LineSpeedtestTarget): boolean {
  return target.upgrade_required === true
    || /(?:升级|upgrade).{0,12}agent|agent.{0,12}(?:过旧|upgrade)|\b404\b/i.test(target.error || "");
}

function normalizeDNSProviders(items: DNSProviderWire[] = []): DNSProviderOption[] {
  return items.flatMap((item) => {
    const id = item.id ?? item.ID;
    const name = item.name ?? item.Name;
    const providerType = item.provider_type ?? item.ProviderType;
    if (!id || !name || !providerType) return [];
    return [{ id, name, providerType }];
  });
}

function isConnected(server: ManagedServer): boolean {
  return Boolean(server.ws_connected || server.status === "connected" || server.status === "online");
}

function gbToBytes(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 1024 ** 3) : 0;
}

function bytesToGB(value?: number): string {
  if (!value || value <= 0) return "";
  return (value / 1024 ** 3).toFixed(2).replace(/\.00$/, "");
}

const trafficDisplayHint = "仅用于展示用量进度，子用户仍受套餐总量、模块总量和单项资源限额约束。";
const trafficDisplayEmpty = "未设展示额度";

export function parseSSELog(raw: string): string {
  if (!raw.trim()) return "操作已完成";
  const lines = raw.split("\n").map((line) => line.trim()).filter(Boolean);
  const messages: string[] = [];
  for (const line of lines) {
    const value = line.startsWith("data:") ? line.slice(5).trim() : line;
    let parsed: RemoteStreamEvent;
    try {
      parsed = JSON.parse(value) as typeof parsed;
    } catch {
      if (!value.startsWith("event:")) messages.push(value);
      continue;
    }
    const resultText = parsed.error || parsed.message || parsed.data || parsed.output || parsed.hint;
    if (resultText) messages.push(resultText);
    if (parsed.success === false || parsed.type?.toLowerCase() === "error") throw new Error(resultText || "远端操作失败");
  }
  return messages.slice(-4).join("\n") || "操作已完成";
}

function stripTerminalControlCodes(value: string): string {
  return value.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/gi, "").replace(/\r/g, "");
}

export async function consumeRemoteServiceStream(response: Response, onOutput: (output: string) => void, requireUpgradeResult = false): Promise<string> {
  if (!response.body) throw new Error("远端未返回可读取的执行日志");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let completed = false;
  let completionMessage = "操作已完成";

  const processFrame = (frame: string) => {
    const payload = frame.split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n")
      .trim();
    if (!payload) return;

    let event: RemoteStreamEvent;
    try {
      event = JSON.parse(payload) as RemoteStreamEvent;
    } catch {
      onOutput(stripTerminalControlCodes(payload));
      return;
    }

    const type = event.type?.toLowerCase() ?? "";
    const message = stripTerminalControlCodes(event.error || event.message || event.hint || "");
    if (type === "error" || event.success === false) throw new Error(message || "远端操作失败");
    if (requireUpgradeResult && type === "complete" && event.success === true) {
      onOutput("等待 Agent 重连并核对版本…");
      return;
    }
    if (type === (requireUpgradeResult ? "result" : "complete")) {
      if (event.success !== true) throw new Error(message || "远端未确认操作成功");
      completed = true;
      completionMessage = message || "操作已完成";
      return;
    }

    const output = stripTerminalControlCodes(event.data || event.output || event.message || event.hint || "");
    if (output) onOutput(output);
  };

  const flushFrames = (flushRemainder = false) => {
    buffer = buffer.replace(/\r\n/g, "\n");
    let boundary = buffer.indexOf("\n\n");
    while (boundary >= 0) {
      processFrame(buffer.slice(0, boundary));
      buffer = buffer.slice(boundary + 2);
      boundary = buffer.indexOf("\n\n");
    }
    if (flushRemainder && buffer.trim()) {
      processFrame(buffer);
      buffer = "";
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      flushFrames();
    }
    buffer += decoder.decode();
    flushFrames(true);
    if (!completed) throw new Error(requireUpgradeResult ? "连接已中断，尚未确认升级后的版本" : "远端日志流在确认完成前中断");
    return completionMessage;
  } catch (error) {
    try {
      await reader.cancel(error);
    } catch {
      // Preserve the operation error when stream cleanup also fails.
    }
    throw error;
  } finally {
    reader.releaseLock();
  }
}

function cleanXrayResource(resource: XrayResource): XrayResource {
  return Object.fromEntries(Object.entries(resource).filter(([key]) => !key.startsWith("_")));
}

function xrayResourceTag(resource: XrayResource): string {
  return typeof resource.tag === "string" ? resource.tag : "";
}

function xrayResourceProtocol(resource: XrayResource): string {
  return typeof resource.protocol === "string" ? resource.protocol : "";
}

type InboundCreationPreset = "reality" | "wss" | "tcp" | "wireguard" | "trojan" | "advanced";
type VlessInboundCreationPreset = Extract<InboundCreationPreset, "reality" | "wss" | "tcp">;

interface SecureInboundDraft {
  uuid: string;
  domain: string;
  certificateId?: string;
  path: string;
  shortId: string;
  privateKey: string;
  publicKey: string;
  enhancedEncryption: boolean;
  decryptionConfig: string;
  encryption: string;
}

type TrojanInboundDraft = Omit<TrojanInboundFields, "tag" | "port">;
type WireGuardInboundDraft = Omit<WireGuardInboundFields, "tag" | "port">;

interface WireGuardCreatedState {
  serverPublicKey: string;
  clientConfig: string;
}

function certificateNameMatchesHost(name: string, host: string): boolean {
  const normalizedName = name.trim().toLowerCase().replace(/\.$/, "");
  const normalizedHost = host.trim().toLowerCase().replace(/\.$/, "");
  if (!normalizedName || !normalizedHost) return false;
  if (!normalizedName.startsWith("*.")) return normalizedName === normalizedHost;
  const suffix = normalizedName.slice(2);
  return normalizedHost.endsWith(`.${suffix}`) && normalizedHost.split(".").length === suffix.split(".").length + 1;
}

function certificateMatchesHost(certificate: ManagedCertificateOption, host: string): boolean {
  const names = certificate.dns_names?.length ? certificate.dns_names : [certificate.domain];
  return names.some((name) => certificateNameMatchesHost(name, host));
}

function randomHex(length: number): string {
  const bytes = new Uint8Array(Math.ceil(length / 2));
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("").slice(0, length);
}

function createUUID(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = randomHex(32).split("");
  bytes[12] = "4";
  bytes[16] = ["8", "9", "a", "b"][Number.parseInt(bytes[16], 16) % 4];
  const value = bytes.join("");
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}

function newSecureInboundDraft(serverDomain = ""): SecureInboundDraft {
  return {
    uuid: createUUID(),
    domain: serverDomain.trim().toLowerCase(),
    certificateId: "",
    path: `/ws/${randomHex(12)}`,
    shortId: randomHex(16),
    privateKey: "",
    publicKey: "",
    enhancedEncryption: false,
    decryptionConfig: "",
    encryption: "",
  };
}

function newTrojanInboundDraft(serverDomain = ""): TrojanInboundDraft {
  return {
    password: randomHex(32),
    domain: serverDomain.trim().toLowerCase(),
    combination: "tcp-tls",
    certificateId: "",
    path: `/trojan/${randomHex(10)}`,
    serviceName: `trojan-${randomHex(8)}`,
    privateKey: "",
    publicKey: "",
    shortId: randomHex(16),
  };
}

function newWireGuardInboundDraft(): WireGuardInboundDraft {
  return {
    serverPrivateKey: "",
    serverPublicKey: "",
    clientPrivateKey: "",
    clientPublicKey: "",
    serverAddress: "10.66.66.1/32",
    clientAddress: "10.66.66.2/32",
    dns: "1.1.1.1, 1.0.0.1",
    mtu: "1420",
    keepAlive: "25",
  };
}

function validUUID(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function validDomain(value: string): boolean {
  const domain = value.trim().toLowerCase();
  if (domain.length < 3 || domain.length > 253 || !domain.includes(".") || domain.includes("..")) return false;
  return domain.split(".").every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

function validWSPath(value: string): boolean {
  return value.length >= 2 && value.length <= 1024 && /^\/[^\s?#]*$/.test(value);
}

function validRealityKey(value: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(value);
}

function validWireGuardKey(value: string): boolean {
  return /^[A-Za-z0-9+/]{43}=$/.test(value);
}

function validXrayWireGuardKey(value: string): boolean {
  const key = value.trim();
  if (/^[0-9a-f]{64}$/i.test(key)) return true;
  if (!/^[A-Za-z0-9+/_-]{43}=?$/.test(key)) return false;
  try {
    const decoded = atob(key.replace(/-/g, "+").replace(/_/g, "/").padEnd(44, "="));
    return decoded.length === 32;
  } catch {
    return false;
  }
}

function validWireGuardEndpoint(value: string): boolean {
  const endpoint = value.trim();
  const match = endpoint.startsWith("[")
    ? endpoint.match(/^\[([^\]]+)]:(\d+)$/)
    : endpoint.match(/^([^\s:/]+):(\d+)$/);
  if (!match || !match[1].trim()) return false;
  const port = Number(match[2]);
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

function buildSecureInbound(
  preset: VlessInboundCreationPreset,
  fields: { tag: string; port: string },
  draft: SecureInboundDraft,
): XrayResource {
  const tag = fields.tag.trim();
  const port = Number(fields.port);
  const domain = draft.domain.trim().toLowerCase();
  const uuid = draft.uuid.trim();
  if (!tag) throw new Error("Tag 不能为空");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("监听端口必须在 1 到 65535 之间");
  if (!validUUID(uuid)) throw new Error("UUID 必须是标准的 36 位格式");
  if (preset !== "tcp" && !validDomain(domain)) throw new Error("域名必须是不含协议、端口和路径的有效主机名");

  const settings: Record<string, unknown> = {
    clients: [{ id: uuid, ...(preset === "reality" ? { flow: "xtls-rprx-vision" } : {}) }],
    decryption: "none",
  };
  if (preset === "tcp") {
    return {
      tag,
      listen: "0.0.0.0",
      port,
      protocol: "vless",
      settings,
      streamSettings: {
        network: "tcp",
        security: "none",
      },
      sniffing: { enabled: true, destOverride: ["http", "tls", "quic"], routeOnly: false },
    };
  }
  if (preset === "reality" && draft.enhancedEncryption) {
    if (!draft.decryptionConfig || !draft.encryption) throw new Error("增强加密密钥尚未生成，请重试或关闭增强加密");
    settings.decryption = draft.decryptionConfig;
    // 控制端在同步节点时读取该客户端参数；Xray 服务端使用 decryption。
    settings.encryption = draft.encryption;
  }

  if (preset === "reality") {
    const shortId = draft.shortId.trim().toLowerCase();
    if (!validRealityKey(draft.privateKey) || !validRealityKey(draft.publicKey)) throw new Error("Reality X25519 密钥不完整，请重新生成");
    if (!/^[0-9a-f]{2,16}$/.test(shortId) || shortId.length % 2 !== 0) throw new Error("Reality Short ID 必须是 2 到 16 位偶数长度十六进制");
    return {
      tag,
      listen: "0.0.0.0",
      port,
      protocol: "vless",
      settings,
      streamSettings: {
        network: "tcp",
        security: "reality",
        realitySettings: {
          show: false,
          target: `${domain}:443`,
          xver: 0,
          serverNames: [domain],
          privateKey: draft.privateKey,
          shortIds: [shortId],
        },
      },
      sniffing: { enabled: true, destOverride: ["http", "tls", "quic"], routeOnly: false },
    };
  }

  const path = draft.path.trim();
  if (!validWSPath(path)) throw new Error("WebSocket 路径必须以 / 开头，且不能包含空格、查询参数或片段");
  return {
    tag,
    listen: "127.0.0.1",
    port,
    protocol: "vless",
    settings,
    streamSettings: {
      network: "ws",
      security: "none",
      wsSettings: { path, host: domain },
    },
    sniffing: { enabled: true, destOverride: ["http", "tls"], routeOnly: false },
  };
}

function routingRuleValues(rule: XrayRoutingRule, key: string): string[] {
  const value = rule[key];
  if (Array.isArray(value)) return value.map((item) => String(item)).filter(Boolean);
  if (typeof value === "string" || typeof value === "number") return String(value).split(",").map((item) => item.trim()).filter(Boolean);
  return [];
}

function parseRoutingValues(value: string): string[] {
  return value
    .split(/[\n,]/)
    .map((item) => item.trim().replace(/^(['"])(.*)\1$/, "$2").trim())
    .filter(Boolean);
}

const xrayRoutingProtocols = ["http", "tls", "bittorrent", "quic"];
const routingMatchFields = new Set([
  "domain", "domains", "ip", "port", "sourceport", "localport", "network",
  "sourceip", "localip", "user", "vlessroute", "inboundtag", "protocol", "process",
]);
const routingFallbackNetwork = "tcp,udp";
const routingFallbackHint = "匹配条件全部留空时，保存会自动补为 TCP + UDP。用作兜底时，规则应放在最后。";

function hasRoutingMatch(rule: XrayRoutingRule): boolean {
  return Object.entries(rule).some(([key, value]) =>
    key.toLowerCase() === "attrs"
      ? value !== null && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length > 0
      : routingMatchFields.has(key.toLowerCase()) && routingRuleValues(rule, key).length > 0,
  );
}

function routingMutationError(reason: unknown, fallback: string): string {
  const message = messageFrom(reason, fallback);
  if (!/no effective fields|is missing match conditions/i.test(message) || /rollback failed/i.test(message)) return message;
  const index = /routing rule #(\d+)/i.exec(message)?.[1];
  const rule = index ? `路由规则 #${index}` : "有路由规则";
  return `${rule}缺少有效匹配条件（网络、域名、IP、端口、入站等）。出站 Tag 和负载均衡 Tag 只指定转发目标。请编辑缺条件的规则并保存。`;
}

function RoutingFormRow({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <div className="routing-compact-row">
    <span className="routing-compact-label">{label}{hint ? <span className="routing-field-help" title={hint} aria-label={`${label}说明`}>?</span> : null}</span>
    <div className="routing-compact-control">{children}</div>
  </div>;
}

function RoutingMultiSelect({ ariaLabel, values, options, onChange, placeholder }: {
  ariaLabel: string;
  values: string[];
  options: string[];
  onChange: (values: string[]) => void;
  placeholder: string;
}) {
  const [open, setOpen] = useState(false);
  const [openAbove, setOpenAbove] = useState(false);
  const [optionsMaxHeight, setOptionsMaxHeight] = useState(220);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape, true);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape, true);
    };
  }, [open]);

  const toggle = (option: string, checked: boolean) => {
    onChange(checked ? [...values, option] : values.filter((value) => value !== option));
  };

  const toggleOpen = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const root = rootRef.current?.getBoundingClientRect();
    const dialogBody = rootRef.current?.closest(".dialog-body")?.getBoundingClientRect();
    if (root && dialogBody) {
      const estimatedHeight = Math.min(220, Math.max(44, options.length * 34 + 12));
      const spaceBelow = Math.max(0, dialogBody.bottom - root.bottom - 6);
      const spaceAbove = Math.max(0, root.top - dialogBody.top - 6);
      const shouldOpenAbove = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;
      setOpenAbove(shouldOpenAbove);
      setOptionsMaxHeight(Math.max(44, Math.min(220, shouldOpenAbove ? spaceAbove : spaceBelow)));
    } else {
      setOpenAbove(false);
      setOptionsMaxHeight(220);
    }
    setOpen(true);
  };

  return <div
    className={`routing-multi-select ${open ? "is-open" : ""} ${openAbove ? "opens-up" : ""}`}
    ref={rootRef}
    style={{ "--routing-options-max-height": `${optionsMaxHeight}px` } as CSSProperties}
  >
    <button ref={triggerRef} type="button" aria-label={ariaLabel} aria-haspopup="listbox" aria-expanded={open} onClick={toggleOpen}>
      <span className={values.length ? "" : "is-placeholder"}>{values.length ? values.join(", ") : placeholder}</span>
      <ChevronDown size={15} />
    </button>
    {open ? <div className="routing-multi-options" role="listbox" aria-label={`${ariaLabel}选项`} aria-multiselectable="true">
      {options.length ? options.map((option) => <button key={option} type="button" role="option" aria-selected={values.includes(option)} onClick={() => toggle(option, !values.includes(option))}>
        <span className="routing-option-check" aria-hidden="true">{values.includes(option) ? <Check size={12} /> : null}</span>
        <span>{option}</span>
      </button>) : <small>暂无可选项</small>}
    </div> : null}
  </div>;
}

type OutboundEditorTab = "basics" | "json";

type OutboundEditorFields = {
  protocol: string;
  tag: string;
  sendThrough: string;
  address: string;
  port: string;
  id: string;
  email: string;
  password: string;
  method: string;
  encryption: string;
  flow: string;
  network: string;
  security: string;
  serverName: string;
  fingerprint: string;
  publicKey: string;
  shortId: string;
  spiderX: string;
  path: string;
  host: string;
  serviceName: string;
  responseType: string;
  domainStrategy: string;
  socksUser: string;
  socksPassword: string;
  secretKey: string;
  tunnelAddress: string;
  peerPublicKey: string;
  peerEndpoint: string;
  allowedIPs: string;
  keepAlive: string;
  mtu: string;
  xhttpMode: string;
  chitandaTransport: string;
  chitandaServerID: string;
  chitandaPath: string;
  chitandaQUICCC: string;
  chitandaFECMode: string;
  chitandaHARQ: boolean;
  chitandaCalibrate: boolean;
  chitandaQUICLook: boolean;
  chitandaLookName: string;
  chitandaCipher: string;
  tsubasaLook: string;
  tsubasaLookName: string;
  tsubasaFEC: boolean;
  tsubasaHARQ: boolean;
  tsubasaPaths: string;
  endpointShape: string;
  credentialPath: string;
  kcpMtu: string;
  kcpTti: string;
  kcpUplinkCapacity: string;
  kcpDownlinkCapacity: string;
  kcpCwndMultiplier: string;
  kcpMaxSendingWindow: string;
};

const xrayOutboundProtocols = [
  "freedom", "blackhole", "dns", "loopback", "socks", "http", "shadowsocks", "vless", "vmess", "trojan", "wireguard", "chitanda", "tsubasa", "anytls", "hysteria", "snell",
] as const;
const xrayChitandaTransports = ["stream", "h1", "h2", "h3", "auto"];
// Protocols with a dedicated basics-form builder. Anything else written via
// advanced JSON (anytls, hysteria, snell, or a future/custom protocol) is
// recognized generically: endpoint + credential are read from whichever
// settings shape is present and written back to that same shape.
const xrayModeledOutboundProtocols = ["freedom", "blackhole", "dns", "loopback", "socks", "http", "shadowsocks", "vless", "vmess", "trojan", "wireguard", "chitanda", "tsubasa"];

// QUIC was removed from current Xray transport support. Reality is accepted
// only by the TCP/RAW, gRPC, and XHTTP stream implementations.
const xrayOutboundNetworks = ["tcp", "ws", "grpc", "httpupgrade", "xhttp", "kcp"];
const xrayRealityOutboundNetworks = ["tcp", "grpc", "xhttp"];
const xrayOutboundSecurities = ["none", "tls", "reality"];
const xrayVMessSecurities = ["auto", "aes-128-gcm", "chacha20-poly1305", "none", "zero"];
const xrayVlessFlows = ["", "xtls-rprx-vision", "xtls-rprx-vision-udp443"];
const xrayShadowsocksMethods = [
  "2022-blake3-aes-128-gcm",
  "2022-blake3-aes-256-gcm",
  "2022-blake3-chacha20-poly1305",
  "aes-128-gcm",
  "aes-256-gcm",
  "chacha20-poly1305",
  "chacha20-ietf-poly1305",
  "xchacha20-poly1305",
  "xchacha20-ietf-poly1305",
  "none",
  "plain",
];
const xrayFingerprints = ["chrome", "firefox", "safari", "ios", "android", "edge", "360", "qq", "random", "randomized", "unsafe"];

function xrayResourceEmails(resources: XrayResource[]): string[] {
  const emails = new Set<string>();
  const visit = (value: unknown, depth = 0) => {
    if (depth > 6 || value === null || value === undefined) return;
    if (Array.isArray(value)) {
      value.forEach((item) => visit(item, depth + 1));
      return;
    }
    if (typeof value !== "object") return;
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (key === "email" && typeof nested === "string" && nested.trim()) emails.add(nested.trim());
      else visit(nested, depth + 1);
    }
  };
  resources.forEach((resource) => visit(resource));
  return [...emails].sort((left, right) => left.localeCompare(right, "zh-CN"));
}

function outboundEditorDefaults(protocol = "freedom"): OutboundEditorFields {
  return {
    protocol, tag: "", sendThrough: "", address: "", port: "", id: "", email: "", password: "", method: "aes-128-gcm", encryption: "none", flow: "",
    network: "tcp", security: "none", serverName: "", fingerprint: "chrome", publicKey: "", shortId: "", spiderX: "/", path: "/", host: "", serviceName: "grpc", responseType: "none", domainStrategy: "AsIs",
    socksUser: "", socksPassword: "", secretKey: "", tunnelAddress: "", peerPublicKey: "", peerEndpoint: "", allowedIPs: "0.0.0.0/0, ::/0", keepAlive: "0", mtu: "1420",
    xhttpMode: "auto", chitandaTransport: "", chitandaServerID: "", chitandaPath: "", chitandaQUICCC: "", chitandaFECMode: "", chitandaHARQ: false, chitandaCalibrate: false, chitandaQUICLook: false, chitandaLookName: "", chitandaCipher: "", tsubasaLook: "quic", tsubasaLookName: "cloudflare.com", tsubasaFEC: true, tsubasaHARQ: true, tsubasaPaths: "1", endpointShape: "", credentialPath: "", kcpMtu: "1350", kcpTti: "20", kcpUplinkCapacity: "5", kcpDownlinkCapacity: "20", kcpCwndMultiplier: "1", kcpMaxSendingWindow: "2097152",
  };
}

function outboundNestedObject(resource: XrayResource, key: string): XrayResource {
  const value = resource[key];
  return value && typeof value === "object" && !Array.isArray(value) ? { ...(value as XrayResource) } : {};
}

function outboundFirstServer(resource: XrayResource): XrayResource {
  const settings = outboundNestedObject(resource, "settings");
  const list = Array.isArray(settings.servers) ? settings.servers : [];
  return list[0] && typeof list[0] === "object" ? { ...(list[0] as XrayResource) } : {};
}

function outboundFirstVnext(resource: XrayResource): XrayResource {
  const settings = outboundNestedObject(resource, "settings");
  const list = Array.isArray(settings.vnext) ? settings.vnext : [];
  return list[0] && typeof list[0] === "object" ? { ...(list[0] as XrayResource) } : {};
}

function outboundFirstUser(resource: XrayResource): XrayResource {
  const target = outboundFirstVnext(resource);
  const users = Array.isArray(target.users) ? target.users : [];
  return users[0] && typeof users[0] === "object" ? { ...(users[0] as XrayResource) } : {};
}

// Chitanda outbounds store the endpoint as a single settings.server
// "host:port" string instead of address/port or servers[]/vnext[].
function splitOutboundEndpoint(endpoint: string): { address: string; port: string } {
  const value = endpoint.trim();
  const bracketed = value.match(/^\[([^\]]+)\](?::(\d+))?$/);
  if (bracketed) return { address: bracketed[1], port: bracketed[2] ?? "" };
  const separator = value.lastIndexOf(":");
  if (separator > 0 && /^\d+$/.test(value.slice(separator + 1))) {
    return { address: value.slice(0, separator), port: value.slice(separator + 1) };
  }
  return { address: value, port: "" };
}

function joinOutboundEndpoint(address: string, port: string): string {
  const host = address.trim();
  const wrapped = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  return `${wrapped}:${port.trim()}`;
}

function outboundEditorFieldsFrom(resource: XrayResource): OutboundEditorFields {
  const protocol = xrayResourceProtocol(resource).toLowerCase() || "freedom";
  const fields = outboundEditorDefaults(protocol);
  const settings = outboundNestedObject(resource, "settings");
  const server = outboundFirstServer(resource);
  const vnext = outboundFirstVnext(resource);
  const user = outboundFirstUser(resource);
  const stream = outboundNestedObject(resource, "streamSettings");
  const tls = outboundNestedObject(stream, "tlsSettings");
  const reality = outboundNestedObject(stream, "realitySettings");
  const ws = outboundNestedObject(stream, "wsSettings");
  const httpUpgrade = outboundNestedObject(stream, "httpupgradeSettings");
  const xhttp = outboundNestedObject(stream, "xhttpSettings");
  const grpc = outboundNestedObject(stream, "grpcSettings");
  const kcp = outboundNestedObject(stream, "kcpSettings");
  const wireguardPeers = Array.isArray(settings.peers) ? settings.peers : [];
  const peer = wireguardPeers[0] && typeof wireguardPeers[0] === "object" ? wireguardPeers[0] as XrayResource : {};
  const serverUsers = Array.isArray(server.users) ? server.users : [];
  const serverUser = serverUsers[0] && typeof serverUsers[0] === "object" ? serverUsers[0] as XrayResource : {};
  const read = (obj: XrayResource, key: string) => obj[key] === undefined || obj[key] === null ? "" : String(obj[key]);
  const arrayText = (value: unknown) => Array.isArray(value) ? value.map(String).join(", ") : value === undefined || value === null ? "" : String(value);
  const wsHeaders = ws.headers && typeof ws.headers === "object" && !Array.isArray(ws.headers) ? ws.headers as XrayResource : {};
  const legacyWSHost = Object.entries(wsHeaders).find(([key]) => key.toLowerCase() === "host")?.[1];
  const direct = settings.address !== undefined && settings.address !== null;
  const target = direct ? settings : protocol === "vless" || protocol === "vmess" ? vnext : server;
  const account = direct ? settings : protocol === "vless" || protocol === "vmess" ? user : server;
  const generic = !xrayModeledOutboundProtocols.includes(protocol);
  let endpointShape = "";
  let genericAddress = "";
  let genericPort = "";
  let credentialPath = "";
  let genericCredential = "";
  if (generic) {
    const serverValue = read(settings, "server");
    const endpointValue = read(settings, "endpoint");
    if (serverValue) {
      const split = splitOutboundEndpoint(serverValue);
      genericAddress = split.address;
      genericPort = split.port || read(settings, "port");
      endpointShape = split.port ? "server" : "serverPort";
    } else if (endpointValue) {
      const split = splitOutboundEndpoint(endpointValue);
      genericAddress = split.address;
      genericPort = split.port || read(settings, "port");
      endpointShape = split.port ? "endpoint" : "endpointPort";
    } else if (direct && typeof settings.address === "string") {
      genericAddress = read(settings, "address");
      genericPort = read(settings, "port");
      endpointShape = "address";
    } else if (read(server, "address")) {
      genericAddress = read(server, "address");
      genericPort = read(server, "port");
      endpointShape = "servers";
    } else if (read(vnext, "address")) {
      genericAddress = read(vnext, "address");
      genericPort = read(vnext, "port");
      endpointShape = "vnext";
    }
    const credentialCandidates: Array<[string, string]> = [
      ["settings.password", read(settings, "password")],
      ["settings.psk", read(settings, "psk")],
      ["settings.auth", read(settings, "auth")],
      ["settings.uuid", read(settings, "uuid")],
      ["settings.id", read(settings, "id")],
      ["servers.password", read(server, "password")],
      ["servers.psk", read(server, "psk")],
      ["servers.auth", read(server, "auth")],
      ["users.id", read(user, "id")],
      ["users.password", read(user, "password")],
    ];
    const found = credentialCandidates.find(([, value]) => value);
    if (found) {
      credentialPath = found[0];
      genericCredential = found[1];
    }
  }
  const chitandaEndpoint = protocol === "chitanda" || protocol === "tsubasa"
    ? splitOutboundEndpoint(read(settings, "server") || (direct ? joinOutboundEndpoint(read(settings, "address"), read(settings, "port")) : ""))
    : null;
  return {
    ...fields,
    tag: xrayResourceTag(resource),
    sendThrough: read(resource, "sendThrough"),
    address: protocol === "loopback" ? read(settings, "inboundTag") : chitandaEndpoint ? chitandaEndpoint.address : generic ? genericAddress : read(target, "address"),
    port: chitandaEndpoint ? chitandaEndpoint.port : generic ? genericPort : read(target, "port"),
    endpointShape,
    credentialPath,
    id: read(account, "id") || read(account, "password"),
    email: read(account, "email"),
    password: protocol === "chitanda" ? read(settings, "psk") : protocol === "tsubasa" ? (read(settings, "password") || read(settings, "psk")) : generic ? genericCredential : read(account, "password"),
    chitandaTransport: read(settings, "transport"),
    chitandaServerID: read(settings, "server_id"),
    chitandaPath: read(settings, "path"),
    chitandaQUICCC: read(settings, "quic_cc"),
    chitandaFECMode: read(settings, "fec_mode") || read(settings, "fec"),
    chitandaHARQ: settings.harq === true,
    chitandaCalibrate: settings.calibrate === true,
    chitandaQUICLook: settings.quic_look === true,
    chitandaLookName: read(settings, "look_name"),
    chitandaCipher: read(settings, "cipher"),
    tsubasaLook: read(settings, "look"),
    tsubasaLookName: read(settings, "look_name") || read(settings, "sni"),
    tsubasaFEC: settings.fec !== false,
    tsubasaHARQ: settings.harq !== false,
    tsubasaPaths: read(settings, "paths") || "1",
    method: read(account, "method"),
    encryption: protocol === "vmess" ? read(account, "security") || "auto" : read(account, "encryption") || "none",
    flow: read(account, "flow"),
    network: protocol === "dns" ? read(settings, "network") || "tcp" : read(stream, "network") || "tcp",
    security: read(stream, "security") || "none",
    serverName: read(tls, "serverName") || read(reality, "serverName"),
    fingerprint: read(tls, "fingerprint") || read(reality, "fingerprint") || "chrome",
    publicKey: read(reality, "password") || read(reality, "publicKey"),
    shortId: read(reality, "shortId"),
    spiderX: read(reality, "spiderX") || "/",
    path: read(ws, "path") || read(httpUpgrade, "path") || read(xhttp, "path") || read(stream, "path") || "/",
    host: read(ws, "host") || read(httpUpgrade, "host") || read(xhttp, "host") || arrayText(legacyWSHost),
    serviceName: read(grpc, "serviceName") || "grpc",
    responseType: read(outboundNestedObject(settings, "response"), "type") || "none",
    domainStrategy: read(settings, "domainStrategy") || "AsIs",
    socksUser: direct ? read(settings, "user") : read(serverUser, "user"),
    socksPassword: direct ? read(settings, "pass") : read(serverUser, "pass"),
    secretKey: read(settings, "secretKey"),
    tunnelAddress: arrayText(settings.address),
    peerPublicKey: read(peer, "publicKey"),
    peerEndpoint: read(peer, "endpoint"),
    allowedIPs: arrayText(peer.allowedIPs) || fields.allowedIPs,
    keepAlive: read(peer, "keepAlive"),
    mtu: read(settings, "mtu"),
    xhttpMode: read(xhttp, "mode") || "auto",
    kcpMtu: read(kcp, "mtu") || fields.kcpMtu,
    kcpTti: read(kcp, "tti") || fields.kcpTti,
    kcpUplinkCapacity: read(kcp, "uplinkCapacity") || fields.kcpUplinkCapacity,
    kcpDownlinkCapacity: read(kcp, "downlinkCapacity") || fields.kcpDownlinkCapacity,
    kcpCwndMultiplier: read(kcp, "cwndMultiplier") || fields.kcpCwndMultiplier,
    kcpMaxSendingWindow: read(kcp, "maxSendingWindow") || fields.kcpMaxSendingWindow,
  };
}

function buildOutboundFromEditor(fields: OutboundEditorFields, draft: string): XrayResource {
  let parsed: XrayResource = {};
  try {
    const candidate = JSON.parse(draft) as unknown;
    if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) parsed = cleanXrayResource(candidate as XrayResource);
  } catch {
    throw new Error("出站高级 JSON 必须是有效的 JSON 对象");
  }
  const originalProtocol = typeof parsed.protocol === "string" ? parsed.protocol.trim().toLowerCase() : "";
  const protocol = fields.protocol.trim().toLowerCase();
  const tag = fields.tag.trim();
  if (!tag) throw new Error("Tag 不能为空");
  if (!protocol) throw new Error("协议不能为空");
  parsed.tag = tag;
  parsed.protocol = protocol;
  if (fields.sendThrough.trim()) parsed.sendThrough = fields.sendThrough.trim();
  else delete parsed.sendThrough;

  const protocolChanged = Boolean(originalProtocol && originalProtocol !== protocol);
  const settings = protocolChanged ? {} : outboundNestedObject(parsed, "settings");
  const stream = outboundNestedObject(parsed, "streamSettings");
  if (protocol === "freedom") {
    settings.domainStrategy = fields.domainStrategy || "AsIs";
    parsed.settings = settings;
    delete parsed.streamSettings;
    return parsed;
  }
  if (protocol === "blackhole") {
    if (fields.responseType && fields.responseType !== "none") settings.response = { type: fields.responseType };
    else delete settings.response;
    parsed.settings = settings;
    delete parsed.streamSettings;
    return parsed;
  }
  if (protocol === "dns") {
    if (fields.address.trim()) {
      settings.network = fields.network === "udp" ? "udp" : "tcp";
      settings.address = fields.address.trim();
    } else {
      delete settings.network;
      delete settings.address;
    }
    const parsedPort = Number(fields.port);
    if (Number.isInteger(parsedPort) && parsedPort > 0) settings.port = parsedPort;
    else delete settings.port;
    parsed.settings = settings;
    delete parsed.streamSettings;
    return parsed;
  }
  if (protocol === "loopback") {
    if (!fields.address.trim()) throw new Error("Loopback 需要填写入站 Tag");
    settings.inboundTag = fields.address.trim();
    parsed.settings = settings;
    delete parsed.streamSettings;
    return parsed;
  }
  if (protocol === "wireguard") {
    if (!validXrayWireGuardKey(fields.secretKey)) throw new Error("WireGuard Secret key 必须是有效的 32 字节密钥");
    if (!validXrayWireGuardKey(fields.peerPublicKey)) throw new Error("WireGuard Peer public key 必须是有效的 32 字节密钥");
    if (!validWireGuardEndpoint(fields.peerEndpoint)) throw new Error("WireGuard Peer endpoint 必须使用 host:port；IPv6 请使用 [address]:port");
    settings.secretKey = fields.secretKey.trim();
    const addresses = parseRoutingValues(fields.tunnelAddress);
    if (addresses.length) settings.address = addresses;
    else delete settings.address;
    const existingPeers = Array.isArray(settings.peers) ? settings.peers.filter((item): item is XrayResource => Boolean(item && typeof item === "object" && !Array.isArray(item))) : [];
    const peer: XrayResource = { ...(existingPeers[0] ?? {}), publicKey: fields.peerPublicKey.trim(), endpoint: fields.peerEndpoint.trim() };
    const allowedIPs = parseRoutingValues(fields.allowedIPs);
    if (allowedIPs.length) peer.allowedIPs = allowedIPs;
    else delete peer.allowedIPs;
    const keepAlive = Number(fields.keepAlive);
    if (Number.isFinite(keepAlive) && keepAlive > 0) peer.keepAlive = keepAlive;
    else delete peer.keepAlive;
    settings.peers = [peer, ...existingPeers.slice(1)];
    const mtu = Number(fields.mtu);
    if (Number.isFinite(mtu) && mtu > 0) settings.mtu = mtu;
    else delete settings.mtu;
    parsed.settings = settings;
    delete parsed.streamSettings;
    return parsed;
  }

  if (protocol === "chitanda") {
    if (!fields.address.trim()) throw new Error("目标地址不能为空");
    const parsedPort = Number(fields.port);
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) throw new Error("目标端口必须在 1 到 65535 之间");
    if (new TextEncoder().encode(fields.password).length < 32) throw new Error("Chitanda PSK 长度至少需要 32 字节");
    settings.server = joinOutboundEndpoint(fields.address, fields.port);
    settings.psk = fields.password;
    if (fields.chitandaTransport.trim()) settings.transport = fields.chitandaTransport.trim();
    else delete settings.transport;
    if (fields.chitandaServerID.trim()) settings.server_id = fields.chitandaServerID.trim();
    else delete settings.server_id;
    if (fields.chitandaPath.trim()) settings.path = fields.chitandaPath.trim();
    else delete settings.path;
    if (fields.chitandaQUICCC.trim()) settings.quic_cc = fields.chitandaQUICCC.trim().toLowerCase();
    else delete settings.quic_cc;
    if (fields.chitandaFECMode.trim()) settings.fec_mode = fields.chitandaFECMode.trim().toLowerCase();
    else delete settings.fec_mode;
    if (fields.chitandaHARQ) settings.harq = true;
    else delete settings.harq;
    if (fields.chitandaCalibrate) settings.calibrate = true;
    else delete settings.calibrate;
    if (fields.chitandaQUICLook) {
      settings.quic_look = true;
      if (fields.chitandaLookName.trim()) settings.look_name = fields.chitandaLookName.trim();
      else delete settings.look_name;
    } else {
      delete settings.quic_look;
      delete settings.look_name;
    }
    if (fields.chitandaCipher.trim()) settings.cipher = fields.chitandaCipher.trim().toLowerCase();
    else delete settings.cipher;
    // Drop shapes from other protocol families so a protocol switch does
    // not leave a stale servers[]/vnext[]/address behind.
    delete settings.servers;
    delete settings.vnext;
    delete settings.address;
    delete settings.port;
    parsed.settings = settings;
    // streamSettings (TLS for h2/h3/auto) is preserved as-is; the basics
    // form does not model it, advanced JSON remains the place to edit it.
    return parsed;
  }
  if (protocol === "tsubasa") {
    if (!fields.address.trim()) throw new Error("目标地址不能为空");
    const portStr = fields.port.trim();
    if (!portStr) throw new Error("目标端口不能为空（支持单端口或端口段如 40000-40015）");
    if (!fields.password.trim()) throw new Error("Tsubasa 密码不能为空");
    settings.server = joinOutboundEndpoint(fields.address, portStr);
    settings.password = fields.password.trim();
    const look = fields.tsubasaLook.trim().toLowerCase();
    if (look) {
      settings.look = look;
      if (fields.tsubasaLookName.trim()) settings.look_name = fields.tsubasaLookName.trim();
      else delete settings.look_name;
      delete settings.obfs;
      delete settings.obfs_prefix;
    } else {
      delete settings.look;
      delete settings.look_name;
    }
    settings.fec = fields.tsubasaFEC;
    settings.harq = fields.tsubasaFEC && fields.tsubasaHARQ;
    settings.reorder = true;
    settings.calibrate = true;
    settings.cc = true;
    const paths = Number(fields.tsubasaPaths);
    if (Number.isInteger(paths) && paths >= 1 && paths <= 4) settings.paths = paths;
    else delete settings.paths;
    delete settings.servers;
    delete settings.vnext;
    delete settings.address;
    delete settings.port;
    delete settings.psk;
    parsed.settings = settings;
    delete parsed.streamSettings;
    return parsed;
  }
  if (!xrayModeledOutboundProtocols.includes(protocol)) {
    // Generic protocol (anytls/hysteria/snell/custom): write the endpoint
    // and credential back to the exact settings shape they were read from
    // and preserve every other field, instead of rebuilding the outbound
    // as if it were a socks-style one.
    const address = fields.address.trim();
    const parsedPort = Number(fields.port);
    const writeEndpoint = (shape: string) => {
      if (!address) return;
      if (shape === "server" || shape === "endpoint") {
        if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) throw new Error("目标端口必须在 1 到 65535 之间");
        settings[shape] = joinOutboundEndpoint(address, fields.port);
      } else if (shape === "serverPort" || shape === "endpointPort") {
        settings[shape === "serverPort" ? "server" : "endpoint"] = address;
        if (Number.isInteger(parsedPort) && parsedPort > 0) settings.port = parsedPort;
        else delete settings.port;
      } else if (shape === "servers" || shape === "vnext") {
        const list = Array.isArray(settings[shape]) ? settings[shape].filter((item): item is XrayResource => Boolean(item && typeof item === "object" && !Array.isArray(item))) : [];
        const first: XrayResource = { ...(list[0] ?? {}), address };
        if (Number.isInteger(parsedPort) && parsedPort > 0) first.port = parsedPort;
        settings[shape] = [first, ...list.slice(1)];
      } else {
        settings.address = address;
        if (Number.isInteger(parsedPort) && parsedPort > 0) settings.port = parsedPort;
        else delete settings.port;
      }
    };
    if (protocolChanged || !fields.endpointShape) {
      // Creating or switching to this protocol: use the direct shape with
      // the credential key this protocol family expects.
      if (address) writeEndpoint("address");
      const credentialKey = protocol === "hysteria" || protocol === "hysteria2" || protocol === "hy2" ? "auth"
        : protocol === "snell" ? "psk" : "password";
      if (fields.password) settings[credentialKey] = fields.password;
      if (protocol === "hysteria" && settings.version === undefined) settings.version = 2;
    } else {
      writeEndpoint(fields.endpointShape);
      if (fields.credentialPath) {
        const [scope, key] = fields.credentialPath.split(".");
        const applyCredential = (holder: XrayResource) => {
          if (fields.password) holder[key] = fields.password;
          else delete holder[key];
        };
        if (scope === "settings") applyCredential(settings);
        else if (scope === "servers" || scope === "users") {
          const listKey = scope === "servers" ? "servers" : "vnext";
          const list = Array.isArray(settings[listKey]) ? settings[listKey].filter((item): item is XrayResource => Boolean(item && typeof item === "object" && !Array.isArray(item))) : [];
          const first: XrayResource = { ...(list[0] ?? {}) };
          if (scope === "users") {
            const users = Array.isArray(first.users) ? first.users.filter((item): item is XrayResource => Boolean(item && typeof item === "object" && !Array.isArray(item))) : [];
            const firstUser: XrayResource = { ...(users[0] ?? {}) };
            applyCredential(firstUser);
            first.users = [firstUser, ...users.slice(1)];
          } else applyCredential(first);
          settings[listKey] = [first, ...list.slice(1)];
        }
      }
    }
    parsed.settings = settings;
    return parsed;
  }

  const remoteProtocol = ["vless", "vmess"].includes(protocol);
  const existingVnext = !protocolChanged && Array.isArray(settings.vnext)
    ? settings.vnext.filter((item): item is XrayResource => Boolean(item && typeof item === "object" && !Array.isArray(item)))
    : [];
  const existingServers = !protocolChanged && Array.isArray(settings.servers)
    ? settings.servers.filter((item): item is XrayResource => Boolean(item && typeof item === "object" && !Array.isArray(item)))
    : [];
  const existingFirstVnextUsers = Array.isArray(existingVnext[0]?.users)
    ? existingVnext[0].users.filter((item): item is XrayResource => Boolean(item && typeof item === "object" && !Array.isArray(item)))
    : [];
  const existingFirstServerUsers = Array.isArray(existingServers[0]?.users)
    ? existingServers[0].users.filter((item): item is XrayResource => Boolean(item && typeof item === "object" && !Array.isArray(item)))
    : [];
  // Xray v26.12.22+ removed legacy nested settings.vnext / settings.servers and
  // Xray v26.3+ already accepts flat settings natively. Emit flat settings by
  // default and only keep nested arrays when editing an existing multi-target
  // or multi-user legacy entry so nothing is silently truncated.
  const preserveLegacyNested = remoteProtocol
    ? existingVnext.length > 1 || existingFirstVnextUsers.length > 1
    : existingServers.length > 1 || existingFirstServerUsers.length > 1;
  const directStyle = !preserveLegacyNested;
  const target: XrayResource = remoteProtocol ? { ...(existingVnext[0] ?? {}) } : { ...(existingServers[0] ?? {}) };
  if (!fields.address.trim()) throw new Error("目标地址不能为空");
  const parsedPort = Number(fields.port);
  if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) throw new Error("目标端口必须在 1 到 65535 之间");
  target.address = fields.address.trim();
  target.port = parsedPort;
  if (remoteProtocol) {
    if (!fields.id.trim()) throw new Error(`${protocol.toUpperCase()} 需要填写 ID`);
    if (directStyle) {
      settings.address = fields.address.trim();
      settings.port = parsedPort;
      settings.id = fields.id.trim();
      if (fields.email.trim()) settings.email = fields.email.trim(); else delete settings.email;
      if (protocol === "vless") {
        settings.encryption = fields.encryption || "none";
        if (fields.flow.trim()) settings.flow = fields.flow.trim(); else delete settings.flow;
      } else {
        settings.security = fields.encryption || "auto";
        delete settings.flow;
      }
      delete settings.vnext;
      delete settings.servers;
    } else {
      const existingUsers = existingFirstVnextUsers;
      const outboundUser = { ...(existingUsers[0] ?? {}) };
      outboundUser.id = fields.id.trim();
      if (fields.email.trim()) outboundUser.email = fields.email.trim(); else delete outboundUser.email;
      if (protocol === "vless") {
        outboundUser.encryption = fields.encryption || "none";
        if (fields.flow.trim()) outboundUser.flow = fields.flow.trim(); else delete outboundUser.flow;
      } else {
        outboundUser.security = fields.encryption || "auto";
        delete outboundUser.flow;
      }
      target.users = [outboundUser, ...existingUsers.slice(1)];
      settings.vnext = [target, ...existingVnext.slice(1)];
    }
  } else {
    const destination = directStyle ? settings : target;
    destination.address = fields.address.trim();
    destination.port = parsedPort;
    if (protocol === "shadowsocks") {
      destination.method = fields.method.trim() || "aes-128-gcm";
      destination.password = fields.password.trim();
      if (!destination.password) throw new Error("Shadowsocks 需要填写密码");
    } else if (protocol === "trojan") {
      destination.password = fields.password.trim();
      if (!destination.password) throw new Error("Trojan 需要填写密码");
      if (fields.email.trim()) destination.email = fields.email.trim(); else delete destination.email;
      delete destination.flow;
    } else if (protocol === "socks" || protocol === "http") {
      if (directStyle) {
        if (fields.socksUser.trim()) destination.user = fields.socksUser.trim(); else delete destination.user;
        if (fields.socksPassword.trim()) destination.pass = fields.socksPassword.trim(); else delete destination.pass;
      } else if (fields.socksUser.trim() || fields.socksPassword.trim()) {
        const existingUsers = existingFirstServerUsers;
        const existingUser = existingUsers[0] ?? {};
        target.users = [{ ...existingUser, user: fields.socksUser.trim(), pass: fields.socksPassword.trim() }, ...existingUsers.slice(1)];
      } else delete target.users;
    }
    if (directStyle) {
      delete settings.servers;
      delete settings.vnext;
    } else {
      settings.servers = [target, ...existingServers.slice(1)];
    }
  }
  parsed.settings = settings;
  stream.network = fields.network || "tcp";
  stream.security = fields.security || "none";
  if (stream.security === "reality") {
    if (!xrayRealityOutboundNetworks.includes(String(stream.network))) throw new Error("Reality 仅支持 TCP、gRPC 或 XHTTP 传输");
    if (!validRealityKey(fields.publicKey.trim())) throw new Error("Reality Public key 必须是有效的 43 位 X25519 公钥");
    if (fields.shortId.trim() && (!/^[0-9a-f]{2,16}$/i.test(fields.shortId.trim()) || fields.shortId.trim().length % 2 !== 0)) throw new Error("Reality Short ID 必须是 2 到 16 位偶数长度十六进制");
  }
  const writePathHostTransport = (key: "wsSettings" | "httpupgradeSettings" | "xhttpSettings") => {
    const transport = outboundNestedObject(stream, key);
    const headers = outboundNestedObject(transport, "headers");
    for (const key of Object.keys(headers)) if (key.toLowerCase() === "host") delete headers[key];
    transport.path = fields.path || "/";
    if (fields.host.trim()) transport.host = fields.host.trim(); else delete transport.host;
    if (Object.keys(headers).length) transport.headers = headers; else delete transport.headers;
    if (key === "xhttpSettings") transport.mode = fields.xhttpMode || "auto";
    stream[key] = transport;
  };
  if (stream.network === "ws") writePathHostTransport("wsSettings");
  else delete stream.wsSettings;
  if (stream.network === "httpupgrade") writePathHostTransport("httpupgradeSettings");
  else delete stream.httpupgradeSettings;
  if (stream.network === "xhttp") writePathHostTransport("xhttpSettings");
  else delete stream.xhttpSettings;
  if (stream.network === "grpc") stream.grpcSettings = { ...(outboundNestedObject(stream, "grpcSettings")), serviceName: fields.serviceName || "grpc" };
  else delete stream.grpcSettings;
  if (stream.network === "kcp") {
    const kcpSettings = outboundNestedObject(stream, "kcpSettings");
    const setKCPNumber = (key: string, value: string, minimum: number, maximum = Number.MAX_SAFE_INTEGER) => {
      const parsedValue = Number(value);
      if (!Number.isInteger(parsedValue) || parsedValue < minimum || parsedValue > maximum) throw new Error(`mKCP ${key} 参数无效`);
      kcpSettings[key] = parsedValue;
    };
    setKCPNumber("mtu", fields.kcpMtu, 576, 1460);
    setKCPNumber("tti", fields.kcpTti, 10, 1000);
    setKCPNumber("uplinkCapacity", fields.kcpUplinkCapacity, 0);
    setKCPNumber("downlinkCapacity", fields.kcpDownlinkCapacity, 0);
    setKCPNumber("cwndMultiplier", fields.kcpCwndMultiplier, 1);
    setKCPNumber("maxSendingWindow", fields.kcpMaxSendingWindow, 0);
    delete kcpSettings.header;
    delete kcpSettings.seed;
    stream.kcpSettings = kcpSettings;
  } else delete stream.kcpSettings;
  if (stream.security === "tls") stream.tlsSettings = { ...(outboundNestedObject(stream, "tlsSettings")), serverName: fields.serverName || fields.address, fingerprint: fields.fingerprint || "chrome" };
  else delete stream.tlsSettings;
  if (stream.security === "reality") {
    const spiderX = fields.spiderX || "/";
    if (!spiderX.startsWith("/")) throw new Error("Reality Spider X 必须以 / 开头");
    const realitySettings: XrayResource = { ...(outboundNestedObject(stream, "realitySettings")), serverName: fields.serverName || fields.address, password: fields.publicKey.trim(), shortId: fields.shortId.trim(), fingerprint: fields.fingerprint || "chrome", spiderX };
    delete realitySettings.publicKey;
    stream.realitySettings = realitySettings;
  } else delete stream.realitySettings;
  parsed.streamSettings = stream;
  return parsed;
}

function outboundTargetSummary(resource: XrayResource): string {
  const protocol = xrayResourceProtocol(resource).toLowerCase();
  const settings = outboundNestedObject(resource, "settings");
  if (protocol === "freedom") return String(settings.domainStrategy || "AsIs");
  if (protocol === "blackhole") return "拒绝流量";
  if (protocol === "dns") {
    const address = String(settings.address || "系统 DNS");
    return settings.port ? `${address}:${String(settings.port)}` : address;
  }
  if (protocol === "loopback") return String(settings.inboundTag || "未指定入站");
  if (protocol === "wireguard") {
    const peers = Array.isArray(settings.peers) ? settings.peers : [];
    const peer = peers[0] && typeof peers[0] === "object" ? peers[0] as XrayResource : {};
    return String(peer.endpoint || "WireGuard peer");
  }
  if (typeof settings.server === "string" && settings.server.trim()) return settings.server.trim();
  const direct = settings.address !== undefined && settings.address !== null;
  const target = direct ? settings : protocol === "vless" || protocol === "vmess" ? outboundFirstVnext(resource) : outboundFirstServer(resource);
  const address = String(target.address || "未配置地址");
  return target.port ? `${address}:${String(target.port)}` : address;
}

function outboundTransportSummary(resource: XrayResource): { network: string; security: string } {
  const protocol = xrayResourceProtocol(resource).toLowerCase();
  const settings = outboundNestedObject(resource, "settings");
  const stream = outboundNestedObject(resource, "streamSettings");
  return {
    network: String(protocol === "dns" ? settings.network || "tcp" : protocol === "chitanda" ? settings.transport || stream.network || "tcp" : protocol === "tsubasa" ? "udp" : stream.network || "tcp").toUpperCase(),
    security: String(stream.security || "none").toUpperCase(),
  };
}

export function ServicesWorkbenchPage({ notify, focusServer = "" }: { notify: Notify; focusServer?: string }) {
  const initialCachedServers = useMemo(() => getViewCache<ManagedServer[]>("services:servers"), []);
  const [servers, setServers] = useState<ManagedServer[]>(() => initialCachedServers ?? []);
  const [recycleBinCount, setRecycleBinCount] = useState(0);
  const [recycleBinOpen, setRecycleBinOpen] = useState(false);
  const [webSSHPlugin, setWebSSHPlugin] = useState<{ installed: boolean; enabled: boolean; capability?: string } | null>(null);
  const [serviceStatuses, setServiceStatuses] = useState<Record<number, CachedServiceStatus>>({});
  const [agentVersions, setAgentVersions] = useState<Record<number, CachedAgentVersion>>({});
  const [dashboardConnected, setDashboardConnected] = useState(false);
  const [loading, setLoading] = useState(() => !initialCachedServers);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<StatusFilter>(() => focusServer === "offline" || focusServer === "xray" ? focusServer : "all");
  const [view, setView] = useState<ViewMode>(() => localStorage.getItem("relaydock-services-view") === "list" ? "list" : "cards");
  const [serverOrder, setServerOrder] = useState<number[]>(readStoredServerOrder);
  const [draggingServerID, setDraggingServerID] = useState<number | null>(null);
  const serverPressTimer = useRef<number | null>(null);
  const serverPressStart = useRef<{ id: number; x: number; y: number } | null>(null);
  const serverDragLastOver = useRef<number | null>(null);
  const suppressServerClickUntil = useRef(0);
  const serverOrderRef = useRef<number[]>(serverOrder);
  serverOrderRef.current = serverOrder;
  const serverIDsRef = useRef<number[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [sharedOpen, setSharedOpen] = useState(false);
  const [editing, setEditing] = useState<ManagedServer | null>(null);
  const [editingTrafficDisplay, setEditingTrafficDisplay] = useState<ManagedServer | null>(null);
  const [editingBilling, setEditingBilling] = useState<ManagedServer | null>(null);
  const [details, setDetails] = useState<{ server: ManagedServer; initialTab: OperationTab } | null>(null);
  const [credentials, setCredentials] = useState<Credentials | null>(null);
  const [credentialsLoading, setCredentialsLoading] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<ManagedServer | null>(null);
  const [deleteWorking, setDeleteWorking] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [deleteRefreshVersion, setDeleteRefreshVersion] = useState(0);
  const [upgrade, setUpgrade] = useState<UpgradeState | null>(null);
  const [upgradeConfirm, setUpgradeConfirm] = useState<AgentUpgradeCandidate[] | null>(null);
  const [quickWorking, setQuickWorking] = useState<{ serverId: number; action: XrayQuickAction } | null>(null);
  const [quickConfirm, setQuickConfirm] = useState<QuickXrayConfirmation | null>(null);
  const [quickTerminal, setQuickTerminal] = useState<ServiceTerminalState | null>(null);
  const serverListRefresh = useRef<Promise<void> | null>(null);
  const serverListGeneration = useRef(0);
  const serviceRefreshes = useRef(new Set<number>());
  const openedFocus = useRef("");

  useEffect(() => {
    if (!focusServer) { openedFocus.current = ""; return; }
    if (openedFocus.current === focusServer) return;
    if (focusServer === "offline" || focusServer === "xray") {
      openedFocus.current = focusServer;
      setFilter(focusServer);
      return;
    }
    const [id, tab] = focusServer.split(":");
    const server = servers.find((item) => String(item.id) === id);
    if (server) {
      openedFocus.current = focusServer;
      setDetails({ server, initialTab: tab === "xray" ? "xray" : tab === "webssh" ? "webssh" : "overview" });
    }
  }, [focusServer, servers]);

  const refreshWebSSHPlugin = useCallback(async () => {
    try {
      const response = await api.get<{ plugins?: Array<{ id: string; installed?: boolean; enabled?: boolean; can_manage?: boolean; capability?: string }> }>("/api/admin/plugins?installed=1");
      const webssh = response?.plugins?.find((item) => item.id === "webssh");
      setWebSSHPlugin(webssh?.installed && webssh?.can_manage ? { installed: true, enabled: Boolean(webssh.enabled), capability: webssh.capability } : null);
    } catch {
      // Optional plugin catalog check should never interrupt server management.
    }
  }, []);

  const load = useCallback(async (quiet = false) => {
    const inFlight = serverListRefresh.current;
    if (inFlight) {
      if (!quiet) await inFlight;
      return;
    }

    const generation = serverListGeneration.current;
    const refresh = (async () => {
      if (!quiet) {
        setLoading(true);
        setError("");
      }
      try {
        const response = assertSuccess(await api.get<ServerListResponse>("/api/admin/remote-servers"), "服务器列表加载失败");
        if (generation !== serverListGeneration.current) return;
        const nextServers = (response.servers ?? []) as ManagedServer[];
        setServers(nextServers);
        if (typeof response.recycle_bin_count === "number") {
          setRecycleBinCount(response.recycle_bin_count);
        }
        setViewCache("services:servers", nextServers);
        setSelected((current) => current.filter((id) => nextServers.some((server) => server.id === id)));
      } catch (reason) {
        if (!quiet) setError(messageFrom(reason, "服务器列表加载失败"));
      } finally {
        if (!quiet) setLoading(false);
      }
    })();
    serverListRefresh.current = refresh;
    try {
      await refresh;
    } finally {
      if (serverListRefresh.current === refresh) serverListRefresh.current = null;
    }
  }, []);

  useEffect(() => {
    void load(Boolean(initialCachedServers));
    void refreshWebSSHPlugin();
  }, [initialCachedServers, load, refreshWebSSHPlugin]);

  useEffect(() => {
    if (webSSHPlugin?.installed) {
      void preloadWebSSHPanel();
    }
  }, [webSSHPlugin?.installed]);

  const refreshServiceStatuses = useCallback(async (serverIDs: number[]) => {
    const targets = [...new Set(serverIDs)].filter((id) => !serviceRefreshes.current.has(id));
    if (!targets.length) return;
    for (const id of targets) serviceRefreshes.current.add(id);
    setServiceStatuses((current) => {
      const next = { ...current };
      for (const id of targets) {
        const previous = current[id];
        next[id] = { ...previous, loading: !previous?.loaded, loaded: previous?.loaded ?? false };
      }
      return next;
    });
    try {
      const results = await Promise.all(targets.map(async (id) => {
        try {
          const status = assertSuccess(await api.get<ServiceStatusResponse>(`/api/admin/remote/services/status?server_id=${id}`), "读取服务状态失败");
          return { id, status };
        } catch {
          return { id, status: null };
        }
      }));
      setServiceStatuses((current) => {
        const next = { ...current };
        for (const result of results) {
          const previous = current[result.id];
          next[result.id] = result.status
            ? { ...result.status, loading: false, loaded: true }
            : { ...previous, loading: false, loaded: previous?.loaded ?? false };
        }
        return next;
      });
    } finally {
      for (const id of targets) serviceRefreshes.current.delete(id);
    }
  }, []);

  const refreshAgentVersions = useCallback(async (serverIDs: number[]) => {
    if (!serverIDs.length) return;
    setAgentVersions((current) => {
      const next = { ...current };
      for (const id of serverIDs) {
        const previous = current[id];
        next[id] = { ...previous, loading: !previous?.loaded, loaded: previous?.loaded ?? false };
      }
      return next;
    });
    const results = await Promise.all(serverIDs.map(async (id) => {
      try {
        return { id, version: await api.get<AgentVersionResponse>(`/api/admin/remote/agent/version-info?server_id=${id}`) };
      } catch {
        return { id, version: null };
      }
    }));
    setAgentVersions((current) => {
      const next = { ...current };
      for (const result of results) {
        const previous = current[result.id];
        next[result.id] = result.version
          ? { ...result.version, loading: false, loaded: true }
          : { ...previous, loading: false, loaded: previous?.loaded ?? false };
      }
      return next;
    });
  }, []);

  useEffect(() => openDashboardSocket((payload) => {
    const message = payload as RealtimeMessage;
    if (message.type === "realtime" && message.servers) {
      serverListGeneration.current += 1;
      const nextServers = message.servers as ManagedServer[];
      setServers(nextServers);
      setViewCache("services:servers", nextServers);
      return;
    }
    if (message.type === "server-status" && message.serverId && message.services?.success !== false) {
      setServiceStatuses((current) => ({
        ...current,
        [message.serverId as number]: {
          xray: message.services?.xray,
          nginx: message.services?.nginx,
          loading: false,
          loaded: true,
        },
      }));
    }
  }, {
    onOpen: () => setDashboardConnected(true),
    onClose: () => setDashboardConnected(false),
  }), []);

  useEffect(() => {
    if (dashboardConnected) return;
    let inFlight = false;
    const poll = async () => {
      if (inFlight) return;
      inFlight = true;
      try { await load(true); } finally { inFlight = false; }
    };
    const timer = window.setInterval(() => { void poll(); }, serviceManagementRefreshIntervalMs);
    return () => window.clearInterval(timer);
  }, [dashboardConnected, load]);

  const connectedKey = servers.filter((server) => server.xray_mode !== "probe" && isConnected(server)).map((server) => server.id).sort((a, b) => a - b).join(",");
  const fallbackStatusKey = servers
    .filter((server) => server.xray_mode !== "probe" && isConnected(server) && (!dashboardConnected || !server.ws_connected))
    .map((server) => server.id)
    .sort((a, b) => a - b)
    .join(",");
  const versionTargetKey = servers
    .filter((server) => isConnected(server) && !server.is_federated)
    .map((server) => server.id)
    .sort((a, b) => a - b)
    .join(",");

  useEffect(() => {
    const connectedIDs = connectedKey.split(",").map(Number).filter(Boolean);
    const connectedSet = new Set(connectedIDs);
    setServiceStatuses((current) => Object.fromEntries(Object.entries(current).filter(([id]) => connectedSet.has(Number(id)))));
    if (!connectedIDs.length) return;
    void refreshServiceStatuses(connectedIDs);
  }, [connectedKey, refreshServiceStatuses]);

  useEffect(() => {
    const fallbackIDs = fallbackStatusKey.split(",").map(Number).filter(Boolean);
    if (!fallbackIDs.length) return;
    let inFlight = false;
    const poll = async () => {
      if (inFlight) return;
      inFlight = true;
      try { await refreshServiceStatuses(fallbackIDs); } finally { inFlight = false; }
    };
    const timer = window.setInterval(() => { void poll(); }, serviceManagementRefreshIntervalMs);
    return () => window.clearInterval(timer);
  }, [fallbackStatusKey, refreshServiceStatuses]);

  useEffect(() => {
    const targetIDs = versionTargetKey.split(",").map(Number).filter(Boolean);
    const targetSet = new Set(targetIDs);
    setAgentVersions((current) => Object.fromEntries(Object.entries(current).filter(([id]) => targetSet.has(Number(id)))));
    if (!targetIDs.length) return;
    let inFlight = false;
    const poll = async () => {
      if (inFlight) return;
      inFlight = true;
      try { await refreshAgentVersions(targetIDs); } finally { inFlight = false; }
    };
    void poll();
    const timer = window.setInterval(() => { void poll(); }, 10 * 60_000);
    return () => window.clearInterval(timer);
  }, [refreshAgentVersions, versionTargetKey]);

  const orderedServers = useMemo(() => sortServersByOrder(servers, serverOrder), [servers, serverOrder]);
  serverIDsRef.current = servers.map((server) => server.id);

  const visible = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return orderedServers.filter((server) => {
      const online = isConnected(server);
      if (filter === "online" && !online) return false;
      if (filter === "offline" && online) return false;
      if (filter === "xray" && (!online || server.xray_mode === "probe" || server.xray_running !== false)) return false;
      if (!keyword) return true;
      return [server.name, server.ip_address, server.ip_address_v6, server.domain, server.pull_address, server.xray_version]
        .some((value) => value?.toLowerCase().includes(keyword));
    });
  }, [filter, orderedServers, query]);

  const online = servers.filter(isConnected);
  const stoppedXray = online.filter((server) => server.xray_mode !== "probe" && server.xray_running === false).length;
  const onlineOwned = online.filter((server) => !server.is_federated);
  const selectedOnline = servers.filter((server) => selected.includes(server.id) && isConnected(server) && !server.is_federated);
  const hasSelection = selected.length > 0;
  const upgradePool = hasSelection ? selectedOnline : onlineOwned;
  const upgradeTargets = upgradePool.filter((server) => canUpgradeAgent(agentVersions[server.id]));
  const allTargetVersionsCurrent = upgradePool.length > 0 && upgradePool.every((server) => agentVersionIsCurrent(agentVersions[server.id]));
  const upgradeLabel = hasSelection
    ? `升级选中 Agent (${upgradeTargets.length}/${selected.length})`
    : upgradeTargets.length
      ? `批量升级 Agent (${upgradeTargets.length})`
      : allTargetVersionsCurrent ? "Agent 已是最新版" : "暂无可用 Agent 更新";

  const changeView = (next: ViewMode) => {
    setView(next);
    localStorage.setItem("relaydock-services-view", next);
  };

  const draggingServerIDRef = useRef<number | null>(null);
  draggingServerIDRef.current = draggingServerID;
  const pressCleanupRef = useRef<(() => void) | null>(null);

  // Long-press (0.6s, same feel as the nav reorder) on a card/row starts a
  // drag; moving over another server live-reorders, releasing persists.
  // Presses starting on interactive elements never start a drag.
  const cancelServerPress = useCallback(() => {
    if (serverPressTimer.current) {
      window.clearTimeout(serverPressTimer.current);
      serverPressTimer.current = null;
    }
    if (pressCleanupRef.current) {
      pressCleanupRef.current();
      pressCleanupRef.current = null;
    }
    serverPressStart.current = null;
  }, []);

  const startServerPress = useCallback((serverID: number) => (event: ReactPointerEvent) => {
    if (event.button !== undefined && event.button !== 0) return;
    if ((event.target as HTMLElement).closest("button, input, select, textarea, a, label, [role='button']")) return;
    cancelServerPress();
    serverPressStart.current = { id: serverID, x: event.clientX, y: event.clientY };
    const onRelease = () => cancelServerPress();
    window.addEventListener("pointerup", onRelease);
    window.addEventListener("pointercancel", onRelease);
    pressCleanupRef.current = () => {
      window.removeEventListener("pointerup", onRelease);
      window.removeEventListener("pointercancel", onRelease);
    };
    serverPressTimer.current = window.setTimeout(() => {
      serverPressTimer.current = null;
      if (pressCleanupRef.current) {
        pressCleanupRef.current();
        pressCleanupRef.current = null;
      }
      serverDragLastOver.current = null;
      draggingServerIDRef.current = serverID;
      setDraggingServerID(serverID);
      if (navigator.vibrate) navigator.vibrate(15);
    }, 600);
  }, [cancelServerPress]);

  const moveServerDrag = useCallback((clientX: number, clientY: number) => {
    const draggingID = draggingServerIDRef.current;
    if (draggingID == null) return;
    const over = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>("[data-server-id]");
    const overID = over ? Number(over.dataset.serverId) : NaN;
    if (!Number.isFinite(overID) || overID === draggingID || overID === serverDragLastOver.current) return;
    serverDragLastOver.current = overID;
    setServerOrder((current) => moveServerInOrder(mergeServerOrder(serverIDsRef.current, current), draggingID, overID));
  }, []);

  const endServerDrag = useCallback(() => {
    cancelServerPress();
    const draggingID = draggingServerIDRef.current;
    if (draggingID != null) {
      const merged = mergeServerOrder(serverIDsRef.current, serverOrderRef.current);
      setServerOrder(merged);
      try { localStorage.setItem(SERVER_ORDER_STORAGE_KEY, JSON.stringify(merged)); } catch { /* storage unavailable */ }
      suppressServerClickUntil.current = Date.now() + 400;
      draggingServerIDRef.current = null;
      setDraggingServerID(null);
    }
  }, [cancelServerPress]);

  useEffect(() => {
    if (draggingServerID == null) return;
    const onMove = (event: PointerEvent) => moveServerDrag(event.clientX, event.clientY);
    const onUp = () => endServerDrag();
    const preventScroll = (event: TouchEvent) => event.preventDefault();
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    document.addEventListener("touchmove", preventScroll, { passive: false });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      document.removeEventListener("touchmove", preventScroll);
    };
  }, [draggingServerID, endServerDrag, moveServerDrag]);

  useEffect(() => cancelServerPress, [cancelServerPress]);

  const serverDragContainerProps = {
    onPointerMove: (event: ReactPointerEvent) => {
      // Moving before the long-press fires means scrolling: cancel the press.
      const start = serverPressStart.current;
      if (start && draggingServerID == null && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) cancelServerPress();
    },
    onPointerUp: () => { if (draggingServerID == null) cancelServerPress(); },
    onPointerCancel: () => { if (draggingServerID == null) cancelServerPress(); },
    onClickCapture: (event: ReactPointerEvent | ReactMouseEvent) => {
      if (Date.now() < suppressServerClickUntil.current) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    onContextMenu: (event: ReactMouseEvent) => {
      if (draggingServerID != null || serverPressStart.current) event.preventDefault();
    },
  };

  const revealCredentials = async (server: ManagedServer) => {
    setCredentialsLoading(server.id);
    try {
      const result = assertSuccess(await api.get<ServerInstallResponse>(`/api/admin/remote-servers/reveal-token?server_id=${server.id}`, { skipCache: true }), "读取凭据失败");
      if (!result.token) throw new Error("服务端未返回服务器 Token");
      if (!result.install_command && !result.install_commands?.windows && !result.install_commands?.openwrt) throw new Error("服务端未返回安装命令");
      setCredentials({
        server,
        token: result.token,
        pullToken: result.pull_token ?? "",
        agentToken: result.agent_token ?? "",
        command: result.install_command ?? "",
        portableCommands: result.install_commands,
      });
    } catch (reason) {
      notify(messageFrom(reason, "读取凭据失败"), "error");
    } finally {
      setCredentialsLoading(null);
    }
  };

  const openDeleteServer = (server: ManagedServer) => {
    setDeleting(server);
    setDeleteError("");
    setDeleteRefreshVersion(0);
  };

  const closeDeleteServer = () => {
    if (deleteWorking) return;
    setDeleting(null);
    setDeleteError("");
    setDeleteRefreshVersion(0);
  };

  const deleteServer = async (shared = Boolean(deleting?.is_federated), force = false, permanent = false) => {
    if (!deleting) return;
    setDeleteWorking(true);
    setDeleteError("");
    try {
      const payload: Record<string, unknown> = force
        ? { id: deleting.id, force: true }
        : shared || deleting.xray_mode === "probe"
          ? { id: deleting.id }
          : { id: deleting.id, uninstall_agent: true };
      if (permanent) {
        payload.permanent = true;
      }
      const response = assertSuccess(await api.post<ActionResponse>("/api/admin/remote-servers/delete", payload), "删除服务器失败");
      notify(response.message || (force
        ? `已强制删除 ${deleting.name} 的面板记录`
        : deleting.xray_mode === "probe"
          ? "已删除面板探针记录"
          : shared
            ? `已解除 ${deleting.name} 的共享接入`
            : `已卸载 ${deleting.name} 的 Agent 并删除关联数据`));
      setDeleting(null);
      setDeleteError("");
      setDeleteRefreshVersion(0);
      await load();
    } catch (reason) {
      const message = messageFrom(reason, "删除服务器失败");
      setDeleteError(message);
      setDeleteRefreshVersion((version) => version + 1);
      notify(message, "error");
    } finally {
      setDeleteWorking(false);
    }
  };

  const requestAgentUpgrade = (targets: ManagedServer[], overrideVersion?: AgentVersionResponse) => {
    const candidates = targets.flatMap((server) => {
      if (isPortableServer(server)) return [];
      const cachedVersion = agentVersions[server.id];
      const usesOverride = Boolean(overrideVersion && targets.length === 1);
      const version = usesOverride ? overrideVersion : cachedVersion;
      if (!version?.upgrade_available || (!usesOverride && !canUpgradeAgent(cachedVersion))) return [];
      const latest = cleanVersion(version.latest);
      if (!latest || version.latest_error) return [];
      return [{ server, current: cleanVersion(version.current) || "未知", latest }];
    });
    if (!candidates.length) {
      notify("没有检测到可用的 Agent 更新", "error");
      return;
    }
    setUpgradeConfirm(candidates);
  };

  const confirmUpgradedAfterStreamDrop = async (serverId: number, previousVersion: string, targetVersion: string): Promise<string | null> => {
    const prev = cleanVersion(previousVersion);
    const target = cleanVersion(targetVersion);
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const info = await api.get<AgentVersionResponse>(`/api/admin/remote/agent/version-info?server_id=${serverId}`, { skipCache: true });
        const current = cleanVersion(info.current);
        if (current && ((target && current === target) || (!info.upgrade_available && (!prev || current !== prev)))) {
          return current;
        }
      } catch {
        // Keep retrying briefly while the Agent restarts and reconnects.
      }
      if (attempt < 4) await new Promise((resolve) => window.setTimeout(resolve, 2000));
    }
    return null;
  };

  const runUpgrade = async (targets: AgentUpgradeCandidate[]) => {
    if (!targets.length) return;
    let done = 0;
    let failed = 0;
    const logs: string[] = [];
    for (const [current, target] of targets.entries()) {
      const { server } = target;
      let transfer: UpgradeTransfer = { stage: 0 };
      let liveOutput = "";
      let sawRestartPhase = false;
      const publish = () => setUpgrade({ targets, transfer, current, done, failed, logs: [...logs, `${server.name}\n${liveOutput}`], running: true });
      publish();
      try {
        const response = await requestStream(`/api/admin/remote/agent/upgrade-stream?server_id=${server.id}`, {
          method: "POST",
          headers: { Accept: "text/event-stream" },
        });
        const result = await consumeRemoteServiceStream(response, (output) => {
          for (const line of output.split("\n").map((text) => text.trim()).filter(Boolean)) {
            if (/Binary replaced|等待 Agent 重连/i.test(line)) sawRestartPhase = true;
            transfer = nextUpgradeTransfer(transfer, line);
            if (!/^Download progress:|^={3,}$|^RelayDock (Portable )?Agent Upgrade/.test(line)) liveOutput += line + "\n";
          }
          publish();
        }, true);
        logs.push(`${server.name}\n${liveOutput}[完成] ${result}`);
        done++;
      } catch (reason) {
        if (sawRestartPhase) {
          const confirmed = await confirmUpgradedAfterStreamDrop(server.id, target.current, target.latest);
          if (confirmed) {
            logs.push(`${server.name}\n${liveOutput}[完成] 升级成功：v${confirmed}（连接中断后已核对版本）`);
            done++;
            continue;
          }
        }
        logs.push(`${server.name}\n${liveOutput}[失败] ${messageFrom(reason, "升级失败")}`);
        failed++;
      }
    }
    setUpgrade({ targets, transfer: { stage: 0 }, current: targets.length, done, failed, logs, running: false });
    notify(failed ? `Agent 升级完成：${done} 成功，${failed} 失败` : `${done} 台 Agent 已完成升级`, failed ? "error" : "success");
    await Promise.all([load(true), refreshAgentVersions(targets.map(({ server }) => server.id))]);
  };

  const executeXrayAction = async (server: ManagedServer, action: XrayQuickAction) => {
    const actionLabel = action === "start" ? "开启" : action === "stop" ? "暂停" : "重启";
    setQuickWorking({ serverId: server.id, action });
    setQuickConfirm(null);
    try {
      assertSuccess(await api.post<ActionResponse>(`/api/admin/remote/services/control?server_id=${server.id}`, { service: "xray", action }), `Xray ${actionLabel}失败`);
      notify(`Xray ${actionLabel}完成`);
      await Promise.all([refreshServiceStatuses([server.id]), load(true)]);
    } catch (reason) {
      notify(messageFrom(reason, `Xray ${actionLabel}失败`), "error");
    } finally {
      setQuickWorking(null);
    }
  };

  const requestXrayAction = (server: ManagedServer, action: XrayQuickAction) => {
    if (!isConnected(server)) {
      notify(`${server.name} 的 Agent 当前离线`, "error");
      return;
    }
    if (server.is_federated) {
      notify("共享服务器只能查看 Xray 状态", "error");
      return;
    }
    if (action === "stop") {
      setQuickConfirm({ server, action });
      return;
    }
    void executeXrayAction(server, action);
  };

  const webSSHAvailable = Boolean(webSSHPlugin?.installed);
  const webSSHEnabled = Boolean(webSSHPlugin?.enabled);
  const refreshDetails = useCallback(() => load(true), [load]);
  const detailsServer = details ? servers.find((server) => server.id === details.server.id) ?? details.server : null;

  return (
    <div className="services-workbench">
      <PageHeader
        eyebrow="Infrastructure"
        title="服务管理"
        description={`${servers.length} 台服务器 · ${online.length} 台在线 · ${servers.length - online.length} 台离线`}
        actions={<>
          <IconButton label="刷新服务器" onClick={() => { void load(); void refreshWebSSHPlugin(); }} disabled={loading}><RefreshCw size={18} /></IconButton>
          <Button variant="secondary" onClick={() => setRecycleBinOpen(true)}><RotateCcw size={17} />{recycleBinCount > 0 ? `回收站 (${recycleBinCount})` : "回收站"}</Button>
          <Button variant="secondary" title={upgradeTargets.length ? `检测到 ${upgradeTargets.length} 台 Agent 可升级` : allTargetVersionsCurrent ? "目标 Agent 均已是最新版" : "未检测到可用的新版本"} onClick={() => requestAgentUpgrade(upgradeTargets)} disabled={!upgradeTargets.length || Boolean(upgrade?.running)}><UploadCloud size={17} />{upgradeLabel}</Button>
          <Button variant="secondary" onClick={() => setSharedOpen(true)}><Cloud size={17} />添加共享服务器</Button>
          <Button onClick={() => setCreateOpen(true)}><Plus size={17} />添加服务器</Button>
        </>}
      />

      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      <Surface className="services-toolbar">
        <div className="services-filters" role="group" aria-label="服务器状态筛选">
          {(["all", "online", "offline", ...(stoppedXray || filter === "xray" ? ["xray"] : [])] as StatusFilter[]).map((value) => (
            <button key={value} className={filter === value ? "is-active" : ""} onClick={() => setFilter(value)}>
              {value === "all" ? `全部 ${servers.length}` : value === "online" ? `在线 ${online.length}` : value === "xray" ? `Xray 未运行 ${stoppedXray}` : `离线 ${servers.length - online.length}`}
            </button>
          ))}
        </div>
        <label className="services-search"><Search size={17} /><input aria-label="搜索服务器" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="名称、IP、域名或版本" /></label>
        <span className={`services-live-state ${dashboardConnected ? "is-live" : "is-fallback"}`} title={dashboardConnected ? "服务器、速率和流量由控制端实时推送" : "实时通道重连中，当前使用 15 秒回退刷新"}><i />{dashboardConnected ? "实时同步" : "回退刷新"}</span>
        <div className="services-view-switch" role="group" aria-label="服务视图">
          <IconButton className={view === "cards" ? "is-active" : ""} label="卡片视图" onClick={() => changeView("cards")}><Grid2X2 size={17} /></IconButton>
          <IconButton className={view === "list" ? "is-active" : ""} label="列表视图" onClick={() => changeView("list")}><List size={18} /></IconButton>
        </div>
      </Surface>

      {loading ? <Surface className="center-state"><Spinner label="正在加载服务器" /></Surface> : visible.length === 0 ? (
        <Surface><EmptyState icon={<Server size={24} />} title={servers.length ? "没有匹配的服务器" : "尚未接入服务器"} description={servers.length ? "调整搜索词或状态筛选" : "创建服务器后会得到 Agent 安装命令"} action={!servers.length ? <Button onClick={() => setCreateOpen(true)}><Plus size={16} />添加服务器</Button> : undefined} /></Surface>
      ) : view === "cards" ? (
        <div className={`services-card-grid${draggingServerID != null ? " is-server-dragging" : ""}`} {...serverDragContainerProps}>
          {visible.map((server, index) => <ServerCard
            key={server.id}
            server={server}
            serviceStatus={serviceStatuses[server.id]}
            agentVersion={agentVersions[server.id]}
            webSSHAvailable={webSSHAvailable}
            webSSHEnabled={webSSHEnabled}
            checked={selected.includes(server.id)}
            credentialsLoading={credentialsLoading === server.id}
            xrayWorking={quickWorking?.serverId === server.id}
            agentWorking={Boolean(upgrade?.running && upgrade.targets.some((target) => target.server.id === server.id))}
            style={{ "--service-card-index": Math.min(index, 8) } as CSSProperties}
            dragging={draggingServerID === server.id}
            onDragPointerDown={startServerPress(server.id)}
            onCheck={(checked) => setSelected((current) => checked ? [...new Set([...current, server.id])] : current.filter((id) => id !== server.id))}
            onOpen={(initialTab) => setDetails({ server, initialTab })}
            onXrayAction={(action) => requestXrayAction(server, action)}
            onAgentUpgrade={() => requestAgentUpgrade([server])}
            onEdit={() => setEditing(server)}
            onEditBilling={() => setEditingBilling(server)}
            onEditTrafficDisplay={() => setEditingTrafficDisplay(server)}
            onCredentials={() => void revealCredentials(server)}
            onDelete={() => openDeleteServer(server)}
          />)}
        </div>
      ) : (
        <ServerTable servers={visible} draggingServerID={draggingServerID} onServerDragPointerDown={startServerPress} dragContainerProps={serverDragContainerProps} serviceStatuses={serviceStatuses} agentVersions={agentVersions} webSSHAvailable={webSSHAvailable} webSSHEnabled={webSSHEnabled} selected={selected} credentialsLoading={credentialsLoading} quickWorking={quickWorking} upgrade={upgrade} onSelect={setSelected} onOpen={(server, initialTab = "overview") => setDetails({ server, initialTab })} onXrayAction={requestXrayAction} onAgentUpgrade={(server) => requestAgentUpgrade([server])} onEdit={setEditing} onEditBilling={setEditingBilling} onEditTrafficDisplay={setEditingTrafficDisplay} onCredentials={(server) => void revealCredentials(server)} onDelete={openDeleteServer} />
      )}

      {createOpen ? <CreateServerDialog onClose={() => setCreateOpen(false)} onCreated={async (result, initialPlatform) => { setCreateOpen(false); await load(); if (result.server) setCredentials({ server: result.server, token: result.server.token ?? "", pullToken: result.server.pull_token ?? "", agentToken: result.server.agent_token ?? "", command: result.install_command ?? "", portableCommands: result.install_commands, initialPlatform }); notify("服务器已创建"); }} /> : null}
      {sharedOpen ? <AddSharedServerDialog onClose={() => setSharedOpen(false)} onCreated={async () => { setSharedOpen(false); notify("共享服务器已接入"); await load(); }} /> : null}
      {editing ? <EditServerDialog server={editing} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); notify("服务器设置已保存"); await load(); }} /> : null}
      {editingTrafficDisplay ? <TrafficDisplayDialog server={editingTrafficDisplay} onClose={() => setEditingTrafficDisplay(null)} onSaved={async (limit, mode) => {
        const modeChanged = mode !== editingTrafficDisplay.traffic_stats_mode;
        const updateLimit = (current: ManagedServer[]) => current.map((server) =>
          server.id === editingTrafficDisplay.id ? { ...server, traffic_limit: limit, traffic_stats_mode: mode } : server,
        );
        serverListGeneration.current += 1;
        setServers(updateLimit);
        const cached = getViewCache<ManagedServer[]>("services:servers");
        if (cached) setViewCache("services:servers", updateLimit(cached));
        setEditingTrafficDisplay(null);
        notify("流量展示额度已保存");
        // 计费方式变化后用量口径改变,重新拉取让已用流量/进度条按新方式显示。
        if (modeChanged) await load(true);
      }} /> : null}
      {editingBilling ? <ServerBillingDialog server={editingBilling} onClose={() => setEditingBilling(null)} onSaved={async () => { notify("账单设置已保存"); await load(true); }} /> : null}
      {details && detailsServer ? <ServerOperationsDialog key={`${details.server.id}-${details.initialTab}`} server={detailsServer} initialTab={details.initialTab} webSSHCapability={webSSHPlugin?.capability} notify={notify} onClose={() => setDetails(null)} onChanged={refreshDetails} onEditBilling={(target) => setEditingBilling(target)} onUpgrade={(version) => requestAgentUpgrade([detailsServer], version)} /> : null}
      {credentials ? <CredentialsDialog value={credentials} notify={notify} onClose={() => setCredentials(null)} onServerChanged={() => void load(true)} /> : null}
      {deleting ? <DeleteServerDialog server={deleting} working={deleteWorking} error={deleteError} refreshVersion={deleteRefreshVersion} notify={notify} onCancel={closeDeleteServer} onConfirm={(shared, force, permanent) => void deleteServer(shared, force, permanent)} /> : null}
      {recycleBinOpen ? <ServerRecycleBinDialog activeServers={servers} notify={notify} onClose={() => setRecycleBinOpen(false)} onChanged={() => void load(true)} onOpenCredentials={(restored) => { setRecycleBinOpen(false); setCredentials(restored); }} /> : null}
      {upgradeConfirm ? <ConfirmDialog title="升级 Agent" description={upgradeConfirm.length === 1 ? `${upgradeConfirm[0].server.name} 将从 ${upgradeConfirm[0].current === "未知" ? "未知版本" : `v${upgradeConfirm[0].current}`} 升级到 v${upgradeConfirm[0].latest}。升级期间 Agent 会短暂重启。` : `将把 ${upgradeConfirm.length} 台 Agent 升级到 ${[...new Set(upgradeConfirm.map((candidate) => `v${candidate.latest}`))].join("、")}。升级期间 Agent 会依次短暂重启。`} confirmLabel="确认升级" tone="primary" onCancel={() => setUpgradeConfirm(null)} onConfirm={() => { const targets = upgradeConfirm; setUpgradeConfirm(null); void runUpgrade(targets); }} /> : null}
      {upgrade ? <UpgradeDialog state={upgrade} onClose={() => !upgrade.running && setUpgrade(null)} /> : null}
      {quickConfirm?.action === "stop" ? <ConfirmDialog title="暂停 Xray" description={`暂停 ${quickConfirm.server.name} 上的 Xray 会立即中断由它承载的连接。`} confirmLabel="确认暂停" working={Boolean(quickWorking)} onCancel={() => !quickWorking && setQuickConfirm(null)} onConfirm={() => void executeXrayAction(quickConfirm.server, "stop")} /> : null}
      {quickTerminal ? <RemoteServiceTerminalDialog terminal={quickTerminal} onClose={() => !quickTerminal.running && setQuickTerminal(null)} /> : null}
    </div>
  );
}

function DeleteServerDialog({ server, working, error, refreshVersion, notify, onCancel, onConfirm }: {
  server: ManagedServer;
  working: boolean;
  error: string;
  refreshVersion: number;
  notify: Notify;
  onCancel: () => void;
  onConfirm: (shared: boolean, force?: boolean, permanent?: boolean) => void;
}) {
  const [impact, setImpact] = useState<DeleteImpact | null>(null);
  const [impactLoading, setImpactLoading] = useState(true);
  const [impactError, setImpactError] = useState("");
  const [impactReload, setImpactReload] = useState(0);
  const [recordOnly, setRecordOnly] = useState(false);
  const [permanent, setPermanent] = useState(false);
  const [cleanupWorking, setCleanupWorking] = useState(false);
  const [cleanupError, setCleanupError] = useState("");
  const busy = working || cleanupWorking;

  useEffect(() => {
    setPermanent(false);
    setRecordOnly(false);
    setCleanupError("");
  }, [server.id]);

  useEffect(() => {
    let current = true;
    setImpactLoading(true);
    setImpactError("");
    void api.get<DeleteImpactResponse>(`/api/admin/remote-servers/delete-impact?server_id=${server.id}${permanent ? "&permanent=true" : ""}`, { skipCache: true })
      .then((response) => {
        if (!current) return;
        const checked = assertSuccess(response, "读取删除影响失败");
        setImpact(checked.impact ?? checked);
      })
      .catch((reason) => {
        if (!current) return;
        setImpact(null);
        setImpactError(messageFrom(reason, "无法核对删除范围"));
      })
      .finally(() => {
        if (current) setImpactLoading(false);
      });
    return () => { current = false; };
  }, [impactReload, refreshVersion, server.id, permanent]);

  const ownership = impact?.server?.ownership ?? (server.is_federated ? "shared" : "owned");
  const shared = ownership === "shared";
  const online = impact?.server?.online ?? isConnected(server);
  const uninstallSupport = impact?.server?.agent_uninstall_v2 ?? server.agent_uninstall_v2;
  const xrayMode = impact?.server?.xray_mode ?? server.xray_mode;
  const probe = xrayMode === "probe";
  const taskStatus = impact?.deletion_task?.status;
  const remoteAlreadyUninstalled = taskStatus === "agent_uninstalled";
  const taskAlreadyRunning = taskStatus === "pending" || taskStatus === "dispatched";
  const owned = !shared && !probe;
  const ready = !impactLoading && !impactError && impact != null;
  const cannotUninstall = owned && !remoteAlreadyUninstalled && !taskAlreadyRunning && (!online || uninstallSupport === false);
  const canForceDelete = owned && !remoteAlreadyUninstalled && ready
    && (impact.can_force_delete ?? (!impact.blocker && (cannotUninstall || taskAlreadyRunning || Boolean(error))));
  // An existing uninstall can still complete. Never silently switch a retry to record-only deletion.
  const canChooseRecordOnly = canForceDelete && !impact.blocker && !cannotUninstall;
  const force = canForceDelete && (!canChooseRecordOnly || recordOnly);
  const blocker = ready && !force
    ? impact.blocker?.replace("勾选「直接彻底删除」", "开启「跳过回收站」")
      || (cannotUninstall ? "当前无法卸载 Agent，请恢复连接或升级后重试。" : "")
    : "";
  const confirmDisabled = busy || !ready || Boolean(blocker);
  const canCleanupForwarding = owned && ready && impact.can_cleanup_forwarding === true;
  const conflicts = impact?.conflicts;
  const detachPackages = owned && permanent && ready && !blocker ? conflicts?.packages : undefined;
  const cleanupForwarding = async () => {
    setCleanupWorking(true);
    setCleanupError("");
    try {
      const response = assertSuccess(
        await api.post<ActionResponse>("/api/admin/remote-servers/cleanup-forwarding", { id: server.id }),
        "清理关联转发配置失败",
      );
      notify(response.message || "已清理关联转发配置");
      setImpactReload((version) => version + 1);
    } catch (reason) {
      const message = messageFrom(reason, "清理关联转发配置失败");
      setCleanupError(message);
      notify(message, "error");
    } finally {
      setCleanupWorking(false);
    }
  };
  const counts = impact?.counts;
  const trafficCount = typeof counts?.stat_records === "number" ? counts.stat_records : sumKnownCounts(counts, [
    "node_traffic", "user_traffic", "user_email_traffic", "traffic_snapshots", "node_traffic_snapshots",
    "user_traffic_snapshots", "system_traffic_snapshots",
  ]);
  const batchCount = sumKnownCounts(counts, ["batch_inbounds", "batch_outbounds"]);
  const displayedCount = sumNumbers([
    counts?.nodes, counts?.subaccounts, counts?.inbound_configs, counts?.outbounds,
    counts?.xray_snapshots, batchCount, trafficCount,
  ]);
  const otherCount = typeof counts?.total === "number"
    ? Math.max(0, counts.total - displayedCount)
    : undefined;
  const metrics: Array<[string, number | undefined]> = [
    ["节点", counts?.nodes],
    ["节点子账号", counts?.subaccounts],
    ["入站", counts?.inbound_configs],
    ["出站", counts?.outbounds],
    ["配置快照", counts?.xray_snapshots],
    ["批量记录", batchCount],
    ["流量与统计", trafficCount],
    ["其他关联", otherCount],
  ];
  const taskMessage = impact?.deletion_task?.retry_message || impact?.deletion_task?.message || impact?.deletion_task?.last_error;
  const confirmLabel = shared ? "解除共享接入"
    : probe ? "删除探针记录"
    : remoteAlreadyUninstalled ? "完成删除"
    : force || cannotUninstall ? (permanent ? "彻底删除记录" : "仅删除面板记录")
    : taskAlreadyRunning ? "继续等待并删除"
    : taskStatus === "failed" ? "重新卸载并删除"
    : "卸载 Agent 并删除";
  const showUninstall = owned && !force && !cannotUninstall && !remoteAlreadyUninstalled && !taskAlreadyRunning;
  const description = shared ? "仅解除本地接入，远端保持原状。"
    : probe ? "仅删除探针记录，需手动卸载远端探针。"
    : remoteAlreadyUninstalled ? "远端 Agent 已卸载，仅待清理面板数据"
    : taskAlreadyRunning && force ? "仅删除面板记录，已下发的卸载任务仍可能执行。"
    : force || cannotUninstall ? (!online ? "仅移除面板记录，远端 Agent 不会卸载。" : "仅删除面板记录，远端服务将继续运行。")
    : taskAlreadyRunning ? "已有卸载任务，继续操作不会重复下发"
    : "卸载 Agent 会中断现有连接，Xray 配置文件仍会保留。";

  return (
    <Dialog
      title={shared ? "解除共享接入" : "删除服务器"}
      headerMeta={<span className="service-delete-target">{server.name}</span>}
      onClose={onCancel}
      dismissible={!busy}
    >
      <div className="service-delete-summary" role="note">
        <span className={online ? "is-online" : "is-offline"}>
          {online ? <Wifi size={14} /> : <WifiOff size={14} />}{online ? "在线" : "离线"}
        </span>
        {description}
      </div>

      <section className="service-delete-impact" aria-label="删除影响预览">
        <div className="service-delete-section-head">
          <span><Trash2 size={16} /><strong>{shared ? "控制端将永久删除" : "影响数据"}</strong></span>
          {impactLoading ? <Spinner label="正在核对删除范围" /> : impactError ? <Button type="button" variant="ghost" onClick={() => setImpactReload((version) => version + 1)}><RefreshCw size={14} />重新核对</Button> : <small>{typeof counts?.total === "number" ? `共 ${counts.total} 条关联数据` : "影响范围已核对"}</small>}
        </div>
        {impactError ? <div className="service-delete-preview-error" role="alert"><TriangleAlert size={16} /><span><strong>无法读取删除影响</strong><small>{impactError}</small></span></div> : (
          <div className={`service-delete-metrics ${impactLoading ? "is-loading" : ""}`} aria-busy={impactLoading}>
            {metrics.map(([label, value]) => <span key={label}><strong>{impactLoading ? "·" : formatImpactCount(value)}</strong><small>{label}</small></span>)}
          </div>
        )}
      </section>

      {probe && !shared ? <details className="service-delete-details">
        <summary><ChevronDown size={15} />查看探针卸载命令</summary>
        <code>sudo systemctl disable --now relaydock-probe.service &amp;&amp; sudo rm -f /etc/systemd/system/relaydock-probe.service /opt/relaydock-probe/&#123;agent,config.yaml,identity&#125; &amp;&amp; sudo rmdir /opt/relaydock-probe &amp;&amp; sudo systemctl daemon-reload</code>
      </details> : showUninstall ? <details className="service-delete-details">
        <summary><ChevronDown size={15} />远端清理明细</summary>
        <div className="service-delete-scope-grid">
          <section className="service-delete-scope is-cleaned">
            <span><TerminalSquare size={18} /></span>
            <div><strong>远端将清理</strong><ul><li>Arcway Agent 与到期守护服务</li><li>WARP 及 Agent 管理的出站</li><li>Arcway 创建的防火墙与端口规则</li></ul></div>
          </section>
          <section className="service-delete-scope is-preserved">
            <span><ShieldCheck size={18} /></span>
            <div><strong>远端将保留</strong><ul><li>Xray 与 Nginx 程序</li><li>证书文件</li><li>Xray/Nginx 配置与其他非 Arcway 数据</li></ul></div>
          </section>
        </div>
      </details> : null}

      {owned && taskStatus === "failed" && !error ? <div className="service-delete-error" role="alert">
        <TriangleAlert size={16} /><span>{taskMessage || "上次卸载未完成"}</span>
      </div> : null}

      {detachPackages?.length ? <div className="service-delete-runtime-note" role="note">
        <TriangleAlert size={16} />
        <span><strong>将自动解绑套餐：{detachPackages.join("、")}</strong>。仅移除此服务器及其节点，保留套餐。</span>
      </div> : null}

      {blocker ? <div className="service-delete-blocker" role="alert">
        <TriangleAlert size={17} />
        <span>
          <span>{blocker}</span>
          {conflicts ? <ul className="service-delete-conflict-list">
            {conflicts.tunnel_templates?.length ? <li>转发模板：{conflicts.tunnel_templates.map((item) => item.name || item.public_id).join("、")}</li> : null}
            {conflicts.forwards?.length ? <li>用户转发：{conflicts.forwards.map((item) => `${item.username ? `${item.username}/` : ""}${item.name || item.public_id}${item.desired_state === "deleted" || item.observed_state === "cleanup_pending" ? "（等待清理）" : ""}`).join("、")}</li> : null}
            {conflicts.port_allocations ? <li>端口分配：{conflicts.port_allocations} 条</li> : null}
            {conflicts.tunnel_template_packages?.length ? <li>关联套餐（引用了上述转发模板）：{conflicts.tunnel_template_packages.join("、")}</li> : null}
            {conflicts.packages?.length ? <li>直接关联套餐：{conflicts.packages.join("、")}</li> : null}
            {conflicts.direct_node_grants ? <li>未撤回/未对齐节点直连授权：{conflicts.direct_node_grants} 条</li> : null}
            {conflicts.user_created_nodes ? <li>用户自建节点记录：{conflicts.user_created_nodes} 条</li> : null}
          </ul> : null}
          {canCleanupForwarding ? <Button type="button" variant="secondary" onClick={() => void cleanupForwarding()} disabled={busy}>
            {cleanupWorking ? <Spinner label="正在清理转发占用" /> : "一键清理关联转发占用"}
          </Button> : null}
        </span>
      </div> : null}

      {cleanupError ? <div className="service-delete-error" role="alert"><TriangleAlert size={16} /><span>{cleanupError}</span></div> : null}

      {error ? <div className="service-delete-error" role="alert"><TriangleAlert size={16} /><span>{error}</span></div> : null}
      {canChooseRecordOnly ? <div className="service-delete-fallback">
        <Toggle label={taskAlreadyRunning ? "不再等待卸载结果" : "仅删除面板记录，跳过卸载"} checked={recordOnly} onChange={setRecordOnly} disabled={busy} />
      </div> : null}

      <div className="dialog-actions service-delete-actions">
        {owned ? <div className="service-delete-option">
          <Toggle label="跳过回收站" checked={permanent} disabled={busy} onChange={(checked) => {
            setImpactLoading(true);
            setPermanent(checked);
          }} />
          {permanent ? <small>删除后无法恢复</small> : null}
        </div> : null}
        <Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>取消</Button>
        <Button type="button" variant="danger" onClick={() => onConfirm(shared, force, permanent)} disabled={confirmDisabled}>
          {working ? <Spinner label={shared ? "正在解除共享接入" : "正在删除"} /> : <><Trash2 size={16} />{confirmLabel}</>}
        </Button>
      </div>
    </Dialog>
  );
}

function sumKnownCounts(counts: DeleteImpactCounts | undefined, keys: Array<keyof DeleteImpactCounts>): number | undefined {
  if (!counts) return undefined;
  const known = keys.map((key) => counts[key]).filter((value): value is number => typeof value === "number");
  return known.length ? known.reduce((total, value) => total + value, 0) : undefined;
}

function sumNumbers(values: Array<number | undefined>): number {
  return values.reduce<number>((total, value) => total + (typeof value === "number" ? value : 0), 0);
}

function formatImpactCount(value: number | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value).toLocaleString() : "—";
}

function cleanVersion(value: string | undefined): string {
  return (value ?? "").trim().replace(/^xray\s+/i, "").replace(/^v(?=\d)/i, "");
}

function cleanXrayVersion(value: string | undefined): string {
  const match = (value ?? "").trim().match(/^xray\s+v?(\d+(?:\.\d+){1,3}(?:[-+][0-9A-Za-z.-]+)?)/i)
    ?? (value ?? "").trim().match(/^v?(\d+(?:\.\d+){1,3}(?:[-+][0-9A-Za-z.-]+)?)/i);
  return match?.[1] ?? "";
}

function connectionPolicyLabel(mode: string): string {
  if (mode === "auto") return "自动";
  if (mode === "pull") return "Pull";
  if (mode === "push" || mode === "http") return "HTTP";
  return "WebSocket";
}

function activeTransport(server: ManagedServer): "WS" | "HTTP" | "Pull" {
  if (server.ws_connected) return "WS";
  if (server.fallback_to_pull || server.connection_mode === "pull") return "Pull";
  return "HTTP";
}

function canUpgradeAgent(version?: CachedAgentVersion): boolean {
  return Boolean(version?.loaded && !version.loading && version.upgrade_available && cleanVersion(version.latest) && !version.latest_error);
}

function agentVersionIsCurrent(version?: CachedAgentVersion): boolean {
  return Boolean(version?.loaded && !version.loading && !version.upgrade_available && cleanVersion(version.latest) && !version.latest_error);
}

function AgentVersionButton({ server, version, working, compact = false, onUpgrade }: {
  server: ManagedServer;
  version?: CachedAgentVersion;
  working: boolean;
  compact?: boolean;
  onUpgrade: () => void;
}) {
  if (server.is_federated) return null;
  const current = cleanVersion(version?.current);
  const latest = cleanVersion(version?.latest);
  const checking = Boolean(version?.loading);
  const upgradeAvailable = canUpgradeAgent(version);
  const currentVersion = agentVersionIsCurrent(version);
  const label = current ? `Agent v${current}` : compact ? "Agent --" : "Agent 未知";
  const title = upgradeAvailable
    ? `Agent 当前 v${current || "未知"}，上游最新 v${latest}；点击后确认升级`
    : currentVersion
      ? `Agent 当前已是上游最新版 v${latest}`
      : version?.latest_error || "尚未读取到可用的新版本";
  const ariaLabel = upgradeAvailable
    ? `升级 ${server.name} Agent`
    : currentVersion
      ? `${server.name} Agent 已是最新版`
      : `暂不可升级 ${server.name} Agent`;
  return <button type="button" className={`service-agent-version ${upgradeAvailable ? "has-update" : ""} ${compact ? "is-compact" : ""}`} aria-label={ariaLabel} title={title} disabled={!isConnected(server) || working || !upgradeAvailable} onClick={onUpgrade}>
    {working || checking ? <RefreshCw className="service-spin" size={13} /> : upgradeAvailable ? <UploadCloud size={13} /> : currentVersion ? <Check size={13} /> : <TriangleAlert size={13} />}
    <span>{working ? "Agent 更新中" : label}</span>
    {upgradeAvailable && !working ? <i aria-hidden="true" /> : null}
  </button>;
}

function XrayQuickControl({ server, status, working, compact = false, onAction }: {
  server: ManagedServer;
  status?: CachedServiceStatus;
  working: boolean;
  compact?: boolean;
  onAction: (action: XrayQuickAction) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const live = status?.loaded ? status.xray : undefined;
  const running = live?.running ?? Boolean(server.xray_running);
  const state = running ? "running" : "stopped";
  const version = cleanXrayVersion(live?.version || server.xray_version);
  const disabled = !isConnected(server) || server.is_federated || working;
  const loading = status?.loading && !status.loaded;

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [menuOpen]);

  const choose = (action: XrayQuickAction) => {
    setMenuOpen(false);
    onAction(action);
  };
  const directAction: XrayQuickAction = !running ? "start" : "restart";
  const ariaLabel = loading
    ? `正在读取 ${server.name} Xray 状态`
    : compact && !running
      ? `启动 ${server.name} Xray`
      : `管理 ${server.name} 内嵌 Xray`;
  const versionTitle = version ? ` v${version}` : "";

  return <div ref={menuRef} className={`service-xray-quick ${compact ? "is-compact" : ""}`}>
    <button type="button" className={`service-xray-state is-${loading ? "loading" : state}`} aria-label={ariaLabel} aria-haspopup={!compact ? "menu" : undefined} aria-expanded={!compact ? menuOpen : undefined} title={loading ? "正在读取 Xray 状态" : `内嵌 Xray${versionTitle} · 点击打开快捷操作`} disabled={disabled || loading} onClick={() => compact ? choose(directAction) : setMenuOpen((open) => !open)}>
      {working || loading ? <RefreshCw className="service-spin" size={13} /> : <i />}
      <span className="service-xray-copy">
        <b>{working ? "处理中" : "Xray"}</b>
      </span>
      {!compact && !working ? <ChevronDown size={12} /> : null}
    </button>
    {menuOpen && !compact ? <div className="service-xray-menu" role="menu" aria-label={`${server.name} Xray 快捷操作`}>
      {running ? <button role="menuitem" onClick={() => choose("restart")}><RotateCw size={14} />重启 Xray</button> : <button role="menuitem" onClick={() => choose("start")}><Play size={14} />开启 Xray</button>}
      {running ? <button role="menuitem" className="is-danger" onClick={() => choose("stop")}><Square size={14} />暂停 Xray</button> : null}
    </div> : null}
  </div>;
}

const ADDRESS_FAMILY_STORAGE_KEY = "relaydock-server-address-family";

function readAddressFamilyPreference(serverId: number): string {
  try {
    const raw = localStorage.getItem(ADDRESS_FAMILY_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) as Record<string, string> : {};
    return parsed[String(serverId)] || "";
  } catch { return ""; }
}

function saveAddressFamilyPreference(serverId: number, family: string) {
  try {
    const raw = localStorage.getItem(ADDRESS_FAMILY_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) as Record<string, string> : {};
    parsed[String(serverId)] = family;
    localStorage.setItem(ADDRESS_FAMILY_STORAGE_KEY, JSON.stringify(parsed));
  } catch { /* ignore */ }
}

function serverAddresses(server: ManagedServer): Array<{ family: string; short: string; value: string }> {
  const values = [
    server.ip_address ? { family: "IPv4", short: "v4", value: server.ip_address } : null,
    server.ipv6_enabled && server.ip_address_v6 ? { family: "IPv6", short: "v6", value: server.ip_address_v6 } : null,
  ].filter((item): item is { family: string; short: string; value: string } => Boolean(item));
  const unique = values.filter((item, index) => values.findIndex((candidate) => candidate.value === item.value) === index);
  if (!unique.length && server.domain) return [{ family: "域名", short: "域名", value: server.domain }];
  return unique;
}

function useServerAddress(server: ManagedServer) {
  const addresses = useMemo(() => serverAddresses(server), [server.ip_address, server.ip_address_v6, server.ipv6_enabled, server.domain]);
  const [family, setFamily] = useState(() => readAddressFamilyPreference(server.id));
  const current = addresses.find((item) => item.family === family) ?? addresses[0] ?? { family: "IPv4", short: "v4", value: "IP 未上报" };
  const switchAddress = () => {
    if (addresses.length < 2) return;
    const next = addresses[(addresses.findIndex((item) => item.family === current.family) + 1) % addresses.length];
    setFamily(next.family);
    saveAddressFamilyPreference(server.id, next.family);
  };
  return { addresses, current, switchAddress };
}

function CopyAddressButton({ server, value, family }: { server: ManagedServer; value: string; family: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async (event: { stopPropagation: () => void }) => {
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1000);
    } catch { /* clipboard unavailable */ }
  };
  return <button type="button" className={`service-address-icon-btn ${copied ? "is-copied" : ""}`} aria-label={`复制 ${server.name} ${family} 地址`} title={copied ? "已复制" : `复制 ${family}`} onClick={(event) => void copy(event)}>{copied ? <Check size={13} /> : <Copy size={13} />}</button>;
}

function ServerAddressCarousel({ server }: { server: ManagedServer }) {
  const { addresses, current, switchAddress } = useServerAddress(server);
  const [overflowing, setOverflowing] = useState(false);
  const viewportRef = useRef<HTMLSpanElement>(null);
  const addressKey = `${current.family}:${current.value}`;

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    viewport.scrollLeft = 0;
    const measure = () => setOverflowing(viewport.scrollWidth > viewport.clientWidth + 1);
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(viewport);
    window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); };
  }, [addressKey]);

  const title = addresses.length > 1 ? addresses.map((item) => `${item.family}: ${item.value}`).join("\n") : `${current.family}: ${current.value}`;
  return <div className={`service-address ${overflowing ? "is-overflowing" : ""}`} title={title}>
    <span className="service-address-family">{current.family}</span>
    <span ref={viewportRef} className="service-address-viewport"><span key={addressKey} className="service-address-value">{current.value}</span></span>
    {addresses.length > 1 ? <button type="button" className="service-address-icon-btn" aria-label={`切换 ${server.name} 地址版本，当前 ${current.family}`} title="切换 IPv4 / IPv6" onClick={switchAddress}><ArrowLeftRight size={13} /></button> : null}
    <CopyAddressButton server={server} value={current.value} family={current.family} />
  </div>;
}

function ServerAddressInline({ server }: { server: ManagedServer }) {
  const { addresses, current, switchAddress } = useServerAddress(server);
  const dual = addresses.length > 1;
  return <span className="service-address-inline">
    <button type="button" className="service-address-inline-value" disabled={!dual} aria-label={dual ? `${server.name} 当前 ${current.family} ${current.value}，点击切换` : `${server.name} ${current.family} ${current.value}`} title={dual ? "点击切换 IPv4 / IPv6" : undefined} onClick={(event) => { event.stopPropagation(); switchAddress(); }}>
      <span>{current.value}</span><small>{current.short}</small>
    </button>
    <CopyAddressButton server={server} value={current.value} family={current.family} />
  </span>;
}

function boundedUsage(value?: number, total?: number): number | undefined {
  if (!Number.isFinite(value)) return undefined;
  const percent = total && total > 0 ? Number(value) / total * 100 : Number(value);
  return Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : undefined;
}

function usageLabel(value?: number) {
  return value === undefined ? "--" : `${value >= 10 ? value.toFixed(0) : value.toFixed(1)}%`;
}

function usageLevelClass(value?: number) {
  if (value === undefined) return " is-unknown";
  if (value >= 90) return " is-critical";
  if (value >= 75) return " is-warning";
  return "";
}

function ServiceHostMetric({ icon, label, value, detail, tone = "blue" }: { icon: ReactNode; label: string; value?: number; detail?: string; tone?: "blue" | "green" | "amber" }) {
  return <div className={`service-host-metric is-${tone}${usageLevelClass(value)}`} style={{ "--service-host-meter": `${value ?? 0}%` } as CSSProperties} title={detail || `${label} 暂无 Agent 上报`} role="meter" aria-label={`${label}使用率`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value === undefined ? undefined : Math.round(value)} aria-valuetext={value === undefined ? "暂无数据" : usageLabel(value)}>
    <span className="service-host-metric-head"><span className="service-host-metric-label"><span className="service-host-metric-icon">{icon}</span><small>{label}</small></span><strong>{usageLabel(value)}</strong></span>
    <i aria-hidden="true"><em /></i>
  </div>;
}

const SERVICE_CARD_EDGE_SELECT_PX = 20;

function isServiceCardEdgeHit(event: {
  target: EventTarget | null;
  currentTarget: EventTarget | null;
  clientX: number;
  clientY: number;
}): boolean {
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest("button, input, select, textarea, a, label, [role='button'], [role='menuitem']")) {
    return false;
  }
  const card = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
  if (!card) return false;
  const rect = card.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) {
    return event.target === event.currentTarget;
  }
  const x = event.clientX;
  const y = event.clientY;
  return (
    x - rect.left <= SERVICE_CARD_EDGE_SELECT_PX
    || rect.right - x <= SERVICE_CARD_EDGE_SELECT_PX
    || y - rect.top <= SERVICE_CARD_EDGE_SELECT_PX
    || rect.bottom - y <= SERVICE_CARD_EDGE_SELECT_PX
  );
}

function ServerCard({ server, serviceStatus, agentVersion, webSSHAvailable = false, webSSHEnabled = false, checked, credentialsLoading, xrayWorking, agentWorking, style, dragging = false, onDragPointerDown, onCheck, onOpen, onXrayAction, onAgentUpgrade, onEdit, onEditBilling, onEditTrafficDisplay, onCredentials, onDelete }: {
  server: ManagedServer;
  serviceStatus?: CachedServiceStatus;
  agentVersion?: CachedAgentVersion;
  webSSHAvailable?: boolean;
  webSSHEnabled?: boolean;
  checked: boolean;
  credentialsLoading: boolean;
  xrayWorking: boolean;
  agentWorking: boolean;
  style?: CSSProperties;
  dragging?: boolean;
  onDragPointerDown?: (event: ReactPointerEvent) => void;
  onCheck: (checked: boolean) => void;
  onOpen: (initialTab: OperationTab) => void;
  onXrayAction: (action: XrayQuickAction) => void;
  onAgentUpgrade: () => void;
  onEdit: () => void;
  onEditBilling: () => void;
  onEditTrafficDisplay: () => void;
  onCredentials: () => void;
  onDelete: () => void;
}) {
  const connected = isConnected(server);
  const probe = server.xray_mode === "probe";
  const showWebSSHQuick = webSSHAvailable && !server.is_federated;
  const sshTitle = !webSSHEnabled
    ? "WebSSH 已在插件市场全局关闭，点击可查看状态"
    : connected
      ? `打开 ${server.name} WebSSH 终端`
      : `${server.name} 当前离线（可进入管理 WebSSH 状态）`;
  const hasTrafficDisplayLimit = server.traffic_limit > 0;
  const usage = hasTrafficDisplayLimit ? Math.max(0, server.traffic_used / server.traffic_limit * 100) : 0;
  const transport = connected ? activeTransport(server) : null;
  const cpuUsage = connected ? boundedUsage(server.cpu_pct) : undefined;
  const memoryUsage = connected ? boundedUsage(server.mem_used, server.mem_total) : undefined;
  const diskUsage = connected ? boundedUsage(server.disk_used, server.disk_total) : undefined;
  return (
    <Surface
      style={style}
      data-server-id={server.id}
      data-selected={checked ? "true" : "false"}
      onPointerDown={onDragPointerDown}
      onPointerMove={(event) => {
        event.currentTarget.classList.toggle("is-edge-hover", isServiceCardEdgeHit(event));
      }}
      onPointerLeave={(event) => {
        event.currentTarget.classList.remove("is-edge-hover");
      }}
      onClick={(event) => {
        if (!isServiceCardEdgeHit(event)) return;
        if (window.getSelection()?.toString()) return;
        onCheck(!checked);
      }}
      title="点击边框可选中，长按可拖动排序"
      className={`service-card ${connected ? "is-online" : "is-offline"} ${checked ? "is-selected" : ""} ${dragging ? "is-dragging" : ""}`}
    >
      <div className="service-card-head">
        <div className="service-card-identity">
          <span className={`service-server-icon ${connected ? "is-online" : ""}`}>{connected ? <Wifi size={19} /> : <WifiOff size={19} />}</span>
          <div className="service-card-title">
            <strong>
              <span className="service-country" title={server.country_code || "地区未知"}><CountryFlag countryCode={server.country_code} /></span>
              <span className="service-country-name">{server.name}</span>
            </strong>
            {server.domain ? <small className="service-domain" title={server.domain}>{server.domain}</small> : null}
            <div className="service-meta-line">
              {server.is_federated ? <span className="service-meta-tag is-info">共享</span> : null}
              <span className={`service-meta-tag ${probe ? "is-neutral" : "is-muted"}`}>{probe ? "纯探针" : isPortableServer(server) ? "内嵌 Xray" : "Agent 全托管"}</span>
              {server.encrypted ? <span className="service-meta-tag is-good"><ShieldCheck size={12} />加密连接</span> : null}
              {server.warp_installed ? <span className="service-meta-tag is-info">WARP</span> : null}
            </div>
          </div>
        </div>
        <span className={`service-status-pill is-${connected ? "online" : statusTone(server.status)}`}>
          <span className="service-status-dot" aria-hidden="true" />
          {connected ? "在线" : "离线"}
        </span>
      </div>
      <div className="service-runtime-row">
        <div className={`service-runtime-controls${probe ? " is-probe" : ""}`}>
          <ServerAddressCarousel server={server} />
          <span className={`service-transport is-${transport ? transport.toLowerCase() : "offline"}`} title={transport ? "当前连接通道（根据 Agent 在线状态推断）" : "Agent 离线，当前没有活动数据通道"}>{transport ? <Wifi size={12} /> : <WifiOff size={12} />}{transport || "--"}</span>
          {!probe && <XrayQuickControl server={server} status={serviceStatus} working={xrayWorking} onAction={onXrayAction} />}
          <AgentVersionButton compact server={server} version={agentVersion} working={agentWorking} onUpgrade={onAgentUpgrade} />
        </div>
      </div>
      <div className="service-live-panel">
        <div className="service-host-metrics" aria-label={`${server.name} 主机资源`}>
          <ServiceHostMetric icon={<Cpu size={13} />} label="CPU" value={cpuUsage} detail={server.loadavg ? `负载 ${server.loadavg}` : undefined} />
          <ServiceHostMetric icon={<MemoryStick size={13} />} label="内存" value={memoryUsage} detail={server.mem_used !== undefined && server.mem_total !== undefined ? `${formatBytes(server.mem_used)} / ${formatBytes(server.mem_total)}` : undefined} tone="green" />
          <ServiceHostMetric icon={<HardDrive size={13} />} label="磁盘" value={diskUsage} detail={server.disk_used !== undefined && server.disk_total !== undefined ? `${formatBytes(server.disk_used)} / ${formatBytes(server.disk_total)}` : undefined} tone="amber" />
        </div>
        <div className="service-net-card">
          <div className="service-speed-row">
            <span className="service-net-label"><Network size={13} /><span>实时网速</span></span>
            <strong><i className="is-up">↑ {formatBytes(server.current_upload_speed, true)}</i><i className="is-down">↓ {formatBytes(server.current_download_speed, true)}</i></strong>
          </div>
          <div className="service-traffic">
            <div className="service-traffic-head">
              <span className="service-net-label"><Gauge size={13} /><span>流量统计</span></span>
              <strong>{formatBytes(server.traffic_used)}{hasTrafficDisplayLimit ? <em> / {formatBytes(server.traffic_limit)}</em> : null}</strong>
            </div>
            {hasTrafficDisplayLimit
              ? <span className="service-traffic-meter" role="meter" aria-label={`${server.name} 流量展示额度使用比例`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, usage)} aria-valuetext={`已使用展示额度的 ${usage.toFixed(1)}%`}><i style={{ width: `${Math.min(100, usage)}%` }} /></span>
              : null}
            <div className="service-traffic-caption">
              <small>{hasTrafficDisplayLimit ? `已用 ${usage.toFixed(0)}% · ` : ""}{server.traffic_reset_day ? `每月 ${server.traffic_reset_day} 日重置` : "无需重置"}</small>
              {!server.is_federated ? <button className="service-traffic-edit" type="button" aria-label={`设置 ${server.name} 流量展示额度`} onClick={onEditTrafficDisplay}><Pencil size={12} />额度</button> : null}
            </div>
          </div>
        </div>
        <div className="service-heartbeat"><span className={`service-heartbeat-dot${connected ? " is-online" : ""}`} aria-hidden="true" /><span>最后心跳：{relativeTime(server.last_heartbeat)}</span></div>
      </div>
      <div className={`service-card-actions${probe ? " is-probe" : ""}${showWebSSHQuick ? " has-ssh" : ""}`}>
        <div className="service-card-primary-actions">
          {!probe && <Button variant="secondary" onClick={() => onOpen("xray")} disabled={!connected}><Settings2 size={16} />Xray 设置</Button>}
          <Button variant="secondary" aria-label={probe ? "探针概览" : "管理"} onClick={() => onOpen("overview")}><Settings2 size={16} />{probe ? "探针概览" : "Agent 管理"}</Button>
          {showWebSSHQuick ? (
            <Button
              variant="secondary"
              className={`service-card-ssh-button${connected && webSSHEnabled ? " is-ready" : ""}`}
              aria-label={`进入 ${server.name} SSH`}
              title={sshTitle}
              onMouseEnter={() => void preloadWebSSHPanel()}
              onFocus={() => void preloadWebSSHPanel()}
              onClick={() => onOpen("webssh")}
            >
              <TerminalSquare size={15} />
              <span>SSH</span>
            </Button>
          ) : null}
        </div>
        <IconButton label={`编辑 ${server.name}`} onClick={onEdit}><Pencil size={15} /><span className="service-card-icon-label">编辑</span></IconButton>
        {!server.is_federated ? <IconButton label={`账单 ${server.name}`} onClick={onEditBilling}><Receipt size={15} /><span className="service-card-icon-label">账单</span></IconButton> : null}
        {!server.is_federated ? <IconButton label={`查看 ${server.name} 安装凭据`} onClick={onCredentials} disabled={credentialsLoading}>{credentialsLoading ? <RefreshCw className="service-spin" size={15} /> : <KeyRound size={15} />}<span className="service-card-icon-label">凭据</span></IconButton> : null}
        <IconButton className="service-card-delete-button" label={`删除 ${server.name}`} onClick={onDelete}><Trash2 size={15} /><span className="service-card-icon-label">删除</span></IconButton>
      </div>
    </Surface>
  );
}

function ServerTable({ servers, serviceStatuses, agentVersions, webSSHAvailable = false, webSSHEnabled = false, selected, credentialsLoading, quickWorking, upgrade, draggingServerID = null, onServerDragPointerDown, dragContainerProps, onSelect, onOpen, onXrayAction, onAgentUpgrade, onEdit, onEditBilling, onEditTrafficDisplay, onCredentials, onDelete }: {
  servers: ManagedServer[];
  serviceStatuses: Record<number, CachedServiceStatus>;
  agentVersions: Record<number, CachedAgentVersion>;
  webSSHAvailable?: boolean;
  webSSHEnabled?: boolean;
  selected: number[];
  credentialsLoading: number | null;
  quickWorking: { serverId: number; action: XrayQuickAction } | null;
  upgrade: UpgradeState | null;
  draggingServerID?: number | null;
  onServerDragPointerDown?: (serverID: number) => (event: ReactPointerEvent) => void;
  dragContainerProps?: Record<string, unknown>;
  onSelect: (ids: number[]) => void;
  onOpen: (server: ManagedServer, initialTab?: OperationTab) => void;
  onXrayAction: (server: ManagedServer, action: XrayQuickAction) => void;
  onAgentUpgrade: (server: ManagedServer) => void;
  onEdit: (server: ManagedServer) => void;
  onEditBilling: (server: ManagedServer) => void;
  onEditTrafficDisplay: (server: ManagedServer) => void;
  onCredentials: (server: ManagedServer) => void;
  onDelete: (server: ManagedServer) => void;
}) {
  const allChecked = servers.length > 0 && servers.every((server) => selected.includes(server.id));
  return (
    <Surface className={`table-surface service-table-surface${webSSHAvailable ? " has-ssh" : ""}${draggingServerID != null ? " is-server-dragging" : ""}`} {...dragContainerProps}><div className="table-wrap"><table><thead><tr><th><input aria-label="选择全部服务器" type="checkbox" checked={allChecked} onChange={(event) => onSelect(event.target.checked ? Array.from(new Set([...selected, ...servers.map((server) => server.id)])) : selected.filter((id) => !servers.some((server) => server.id === id)))} /></th><th>服务器</th><th>连接</th><th>资源</th><th>实时速度</th><th>本期流量</th><th>核心 / Agent</th><th className="service-th-actions">操作</th></tr></thead><tbody>{servers.map((server) => {
      const connected = isConnected(server);
      const transport = activeTransport(server);
      const cpuUsage = connected ? boundedUsage(server.cpu_pct) : undefined;
      const memoryUsage = connected ? boundedUsage(server.mem_used, server.mem_total) : undefined;
      const diskUsage = connected ? boundedUsage(server.disk_used, server.disk_total) : undefined;
      const trafficRatio = server.traffic_limit > 0 ? Math.min(100, Math.max(0, (server.traffic_used / server.traffic_limit) * 100)) : undefined;
      return <tr key={server.id} data-server-id={server.id} className={draggingServerID === server.id ? "is-dragging" : ""} title="长按可拖动排序" onPointerDown={onServerDragPointerDown?.(server.id)}>
        <td><input aria-label={`选择 ${server.name}`} type="checkbox" checked={selected.includes(server.id)} onChange={(event) => onSelect(event.target.checked ? [...new Set([...selected, server.id])] : selected.filter((id) => id !== server.id))} /></td>
        <td><div className="service-name-cell"><span className={`service-server-icon ${connected ? "is-online" : ""}`} title={connected ? "在线" : "离线"}>{connected ? <Wifi size={15} /> : <WifiOff size={15} />}</span><div className="service-name-main"><button className="service-name-button" onClick={() => onOpen(server)}><strong><span className="service-country" title={server.country_code || "地区未知"}><CountryFlag countryCode={server.country_code} fallbackSize={13} /></span><span className="service-country-name">{server.name}</span></strong></button><ServerAddressInline server={server} /></div></div></td>
        <td><div className="service-table-conn"><Badge tone={connected ? "good" : statusTone(server.status)}>{connected ? transport : server.status || "离线"}</Badge></div></td>
        <td><div className="service-resource-compact">
          <div className={`service-res-item is-cpu${usageLevelClass(cpuUsage)}`} role="meter" aria-label={`${server.name} CPU 使用率`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={cpuUsage === undefined ? undefined : Math.round(cpuUsage)}><span className="service-res-head"><span className="service-res-label"><Cpu size={12} />CPU</span><b>{usageLabel(cpuUsage)}</b></span><i className="service-res-bar" aria-hidden="true"><em style={{ width: `${cpuUsage ?? 0}%` }} /></i></div>
          <div className={`service-res-item is-mem${usageLevelClass(memoryUsage)}`} role="meter" aria-label={`${server.name} 内存使用率`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={memoryUsage === undefined ? undefined : Math.round(memoryUsage)}><span className="service-res-head"><span className="service-res-label"><MemoryStick size={12} />内存</span><b>{usageLabel(memoryUsage)}</b></span><i className="service-res-bar" aria-hidden="true"><em style={{ width: `${memoryUsage ?? 0}%` }} /></i></div>
          <div className={`service-res-item is-disk${usageLevelClass(diskUsage)}`} role="meter" aria-label={`${server.name} 磁盘使用率`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={diskUsage === undefined ? undefined : Math.round(diskUsage)}><span className="service-res-head"><span className="service-res-label"><HardDrive size={12} />磁盘</span><b>{usageLabel(diskUsage)}</b></span><i className="service-res-bar" aria-hidden="true"><em style={{ width: `${diskUsage ?? 0}%` }} /></i></div>
        </div></td>
        <td><span className="speed-pair"><small className="is-up"><ArrowUpFromLine size={12} />{formatBytes(server.current_upload_speed, true)}</small><small className="is-down"><ArrowDownToLine size={12} />{formatBytes(server.current_download_speed, true)}</small></span></td>
        <td><div className="service-table-traffic">
          <div className="service-table-traffic-top"><strong>{formatBytes(server.traffic_used)}</strong>{!server.is_federated ? <button className="service-traffic-edit is-inline" type="button" aria-label={`设置 ${server.name} 流量展示额度`} title="设置流量展示额度" onClick={() => onEditTrafficDisplay(server)}><Pencil size={11} /></button> : null}</div>
          {server.traffic_limit > 0 ? <><small className="cell-note">{`额度 ${formatBytes(server.traffic_limit)}`}</small><i className="service-traffic-mini-bar"><em style={{ width: `${trafficRatio ?? 0}%` }} /></i></> : <small className="cell-note">不限额</small>}
        </div></td>
        <td><div className="service-version-stack">{server.xray_mode === "probe" ? <Badge tone="info">纯探针</Badge> : <XrayQuickControl compact server={server} status={serviceStatuses[server.id]} working={quickWorking?.serverId === server.id} onAction={(action) => onXrayAction(server, action)} />}<AgentVersionButton compact server={server} version={agentVersions[server.id]} working={Boolean(upgrade?.running && upgrade.targets.some((target) => target.server.id === server.id))} onUpgrade={() => onAgentUpgrade(server)} /></div></td>
        <td><div className="service-row-actions">{webSSHAvailable && !server.is_federated ? <IconButton className={`service-row-ssh-button${connected && webSSHEnabled ? " is-ready" : ""}`} label={`进入 ${server.name} SSH`} onMouseEnter={() => void preloadWebSSHPanel()} onFocus={() => void preloadWebSSHPanel()} onClick={() => onOpen(server, "webssh")}><TerminalSquare size={15} /></IconButton> : null}<IconButton label={`管理 ${server.name}`} onClick={() => onOpen(server, "overview")}><Settings2 size={15} /></IconButton><IconButton label={`编辑 ${server.name}`} onClick={() => onEdit(server)}><Pencil size={15} /></IconButton>{!server.is_federated ? <IconButton label={`账单 ${server.name}`} onClick={() => onEditBilling(server)}><Receipt size={15} /></IconButton> : null}{!server.is_federated ? <IconButton label={`查看 ${server.name} 安装凭据`} onClick={() => onCredentials(server)} disabled={credentialsLoading === server.id}>{credentialsLoading === server.id ? <RefreshCw className="service-spin" size={15} /> : <KeyRound size={15} />}</IconButton> : null}<IconButton label={`删除 ${server.name}`} onClick={() => onDelete(server)}><Trash2 size={15} /></IconButton></div></td>
      </tr>;
    })}</tbody></table></div></Surface>
  );
}

function ServerFormFields({ form, setForm, editing = false, shared = false, portable = false }: { form: CreateServerForm; setForm: (value: CreateServerForm) => void; editing?: boolean; shared?: boolean; portable?: boolean }) {
  const [dnsProviders, setDNSProviders] = useState<DNSProviderOption[]>([]);
  const [dnsProvidersLoading, setDNSProvidersLoading] = useState(true);
  const [dnsProvidersError, setDNSProvidersError] = useState("");
  const [validCertificates, setValidCertificates] = useState<Array<{ id: number; domain: string; dns_provider_id: number }>>([]);
  const [certPickerOpen, setCertPickerOpen] = useState(false);
  const [certSearchQuery, setCertSearchQuery] = useState("");
  const patch = <K extends keyof CreateServerForm>(key: K, value: CreateServerForm[K]) => setForm({ ...form, [key]: value });

  useEffect(() => {
    let active = true;
    const loadProvidersAndCerts = async () => {
      setDNSProvidersLoading(true);
      setDNSProvidersError("");
      try {
        const [provRes, certRes] = await Promise.allSettled([
          api.get<DNSProvidersResponse>("/api/admin/dns-providers"),
          api.get<{ success?: boolean; certificates?: Array<{ id: number; domain: string; dns_provider_id?: number }> }>("/api/admin/certificates/valid"),
        ]);
        if (active && provRes.status === "fulfilled") {
          const result = assertSuccess(provRes.value, "读取 DNS 提供商失败");
          setDNSProviders(normalizeDNSProviders(result.providers));
        }
        if (active && certRes.status === "fulfilled" && certRes.value?.certificates) {
          setValidCertificates(certRes.value.certificates.map((c) => ({
            id: c.id,
            domain: c.domain,
            dns_provider_id: Number(c.dns_provider_id) || 0,
          })));
        }
      } catch (reason) {
        if (active) setDNSProvidersError(messageFrom(reason, "读取 DNS 提供商失败"));
      } finally {
        if (active) setDNSProvidersLoading(false);
      }
    };
    if (form.xrayMode !== "probe") void loadProvidersAndCerts();
    return () => { active = false; };
  }, [form.xrayMode]);

  const probe = form.xrayMode === "probe";
  const configuredProviderMissing = Number(form.ddnsProviderID) > 0 && !dnsProviders.some((provider) => provider.id === Number(form.ddnsProviderID));
  const selectedProvider = dnsProviders.find((provider) => provider.id === Number(form.ddnsProviderID));

  const isIPAddress = (val: string) => {
    const trimmed = val.trim();
    return /^(?:[0-9]{1,3}\.){3}[0-9]{1,3}$/.test(trimmed) || trimmed.includes(":");
  };

  const inputDomain = form.domain.trim().toLowerCase();
  const isDomainIP = isIPAddress(inputDomain);
  const hasRealDomain = Boolean(inputDomain) && !isDomainIP;

  const certsWithProvider = validCertificates.filter((c) => c.dns_provider_id > 0);
  const matchedCert = hasRealDomain
    ? (certsWithProvider.find((c) => {
        const pattern = c.domain.toLowerCase().trim();
        if (pattern === inputDomain) return true;
        if (pattern.startsWith("*.")) {
          const suffix = pattern.slice(2);
          return inputDomain.endsWith("." + suffix) || inputDomain === suffix;
        }
        return false;
      }) || validCertificates.find((c) => {
        const pattern = c.domain.toLowerCase().trim();
        if (pattern === inputDomain) return true;
        if (pattern.startsWith("*.")) {
          const suffix = pattern.slice(2);
          return inputDomain.endsWith("." + suffix) || inputDomain === suffix;
        }
        return false;
      }))
    : null;

  const matchedProvider = (matchedCert && matchedCert.dns_provider_id > 0)
    ? dnsProviders.find((p) => p.id === matchedCert.dns_provider_id)
    : (dnsProviders.length === 1 ? dnsProviders[0] : null);

  const certDomainOptionLabel = matchedCert
    ? matchedProvider
      ? `根据域名自动匹配：${matchedCert.domain}（${matchedProvider.name}）`
      : `根据域名自动匹配：${matchedCert.domain}（未关联 DNS · 请指定下方提供商）`
    : "根据域名自动匹配（推荐 · 复用证书关联的 DNS 提供商）";

  const applyCertDomain = (certDomain: string) => {
    const base = certDomain.replace(/^\*\./, "").trim();
    const current = form.domain.trim();
    let prefix = "";
    if (current && !isIPAddress(current) && current.includes(".")) {
      prefix = current.split(".")[0];
    }
    if (!prefix || prefix === base) {
      prefix = form.name.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 10) || "node";
    }
    const newDomain = `${prefix}.${base}`;
    setForm({
      ...form,
      domain: newDomain,
      pullAddress: form.connectionMode === "pull" && form.pullAddress ? form.pullAddress : newDomain,
    });
    setCertPickerOpen(false);
  };

  const targetDomainName = form.domain.trim() ? `「${form.domain.trim()}」` : "此节点域名";
  const providerHint = dnsProvidersLoading
    ? "正在读取 DNS 提供商"
    : dnsProvidersError
      ? "提供商列表读取失败；可保留当前配置"
      : selectedProvider
        ? `✔ 已手动指定「${selectedProvider.name}」(${selectedProvider.providerType})：IP 变动时更新 ${targetDomainName} 的 A/AAAA 解析`
        : matchedCert && matchedProvider
          ? `✔ 自动匹配证书「${matchedCert.domain}」：IP 变动时复用「${matchedProvider.name}」更新 ${targetDomainName} 解析`
          : "按节点域名后缀自动查找证书；若无匹配证书可从下方手动指定具体的 DNS 提供商";
  return <>
    {!editing ? (
      <div className="service-quick-banner">
        <div className="service-quick-banner-icon"><Sparkles size={20} /></div>
        <div className="service-quick-banner-content">
          <strong>⚡ 极简接入模式（推荐）</strong>
          <p>只需输入服务器名称，即可一键生成安装命令；公网 IP、系统架构与各项指标将在 Agent 首次连接后自动上报。</p>
        </div>
      </div>
    ) : null}
    <div className="form-grid">
      <Field label="服务器名称">
        <input required autoFocus value={form.name} onChange={(event) => patch("name", event.target.value)} placeholder="Hong Kong 01" />
      </Field>
      <Field label="部署模式" hint={editing ? "可在服务器概览查看运行模式" : portable ? (probe ? "仅采集在线状态、负载、流量与延迟。" : "通过加密 WebSocket 管理内嵌 Xray，核心随 Agent 更新。托管 Nginx 和到期守卫需标准 Linux 安装。") : probe ? "采集在线状态、CPU、内存、磁盘和网卡流量，并提供创始管理员 WebSSH 终端" : "由 Agent 内嵌并托管 Xray 核心，支持多用户凭据隔离、限速与转发"}>
        <select aria-label="部署模式" value={form.xrayMode} disabled={editing} onChange={(event) => patch("xrayMode", event.target.value)}>
          <option value="embedded">{portable ? "Xray（内嵌核心）" : "Agent（全托管 · 自带 Xray，支持多用户与限速）"}</option>
          <option value="probe">{portable ? "纯探针（仅监控）" : "纯探针（无 Xray · 仅监控与终端）"}</option>
        </select>
      </Field>
    </div>
    {editing ? (
      <Field label="服务器地区" hint="支持全球国家/地区搜索；动态 IP 默认保留首次识别的地区，所属节点自动继承">
        <ServerRegionPicker value={form.countryCode} onChange={(code) => patch("countryCode", code)} />
      </Field>
    ) : null}

    <details className="service-advanced-settings-accordion" open={editing}>
      <summary className="service-advanced-settings-summary">
        <span className="summary-title"><SlidersHorizontal size={15} />{probe || portable ? "高级选项（IP / 域名 / 流量）" : "高级与网络选项（IP / 域名 / 端口 / DDNS / Nginx / 流量）"}</span>
        <span className="summary-tip">{editing ? "编辑所有高级参数" : "已预设最优默认值，非特殊拓扑通常保持默认即可"}</span>
      </summary>
      <div className="service-advanced-settings-body">
        {!probe && !portable && form.connectionMode === "pull" ? (
          <div className="form-grid">
            <Field label="公网 IPv4 / 初始地址" hint="允许留空，Agent 首次连接后自动上报">
              <input value={form.ipAddress} onChange={(event) => patch("ipAddress", event.target.value)} placeholder="203.0.113.10" disabled={editing} />
            </Field>
            <Field label="Pull 抓取地址" hint="留空时默认使用下方节点域名或公网 IPv4">
              <input value={form.pullAddress} onChange={(event) => patch("pullAddress", event.target.value)} placeholder="留空默认使用节点域名" />
            </Field>
          </div>
        ) : (
          <Field label="公网 IPv4 / 初始地址" hint="允许留空，Agent 首次连接后自动上报">
            <input value={form.ipAddress} onChange={(event) => patch("ipAddress", event.target.value)} placeholder="203.0.113.10" disabled={editing} />
          </Field>
        )}
        {probe || portable ? <Field label="服务器域名（可选）"><input value={form.domain} onChange={(event) => patch("domain", event.target.value)} /></Field> : <>
        <div className="form-grid">
          <Field label="Agent 监听端口"><input type="number" min="1024" max="65534" value={form.listenPort} onChange={(event) => patch("listenPort", event.target.value)} disabled={editing} /></Field>
          <Field label="Pull 端口"><input type="number" min="1" max="65535" value={form.pullPort} onChange={(event) => patch("pullPort", event.target.value)} disabled={form.connectionMode !== "pull"} /></Field>
        </div>
        <Field label="连接模式">
          <select value={form.connectionMode} onChange={(event) => patch("connectionMode", event.target.value)} disabled={editing}>
            <option value="websocket">WebSocket（推荐）</option>
            <option value="push">HTTP Push</option>
            <option value="pull">HTTP Pull</option>
          </select>
        </Field>
        {!editing && form.connectionMode === "pull" ? <Field label="可选 Agent 认证 Token" hint="留空时由控制端安全生成"><input value={form.pullToken} onChange={(event) => patch("pullToken", event.target.value)} /></Field> : null}

        <fieldset className="service-domain-mode">
          <legend>域名与 DDNS 解析模式</legend>
          <div className="service-domain-mode-options" role="radiogroup" aria-label="域名与 DDNS 解析模式">
            <button
              type="button"
              role="radio"
              aria-checked={!form.ddnsEnabled}
              className={!form.ddnsEnabled ? "is-active" : ""}
              onClick={() => patch("ddnsEnabled", false)}
            >
              <Globe size={18} />
              <span>
                <strong>输入现成域名</strong>
                <small>使用已有外部解析或固定公网域名，面板不自动更新 DNS 记录</small>
              </span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={form.ddnsEnabled}
              className={form.ddnsEnabled ? "is-active" : ""}
              onClick={() => patch("ddnsEnabled", true)}
            >
              <Cloud size={18} />
              <span>
                <strong>启用本面板 DDNS 服务的域名</strong>
                <small>动态公网 IP 变动时，由本面板自动调用 DNS API 更新 A/AAAA 解析</small>
              </span>
            </button>
          </div>
        </fieldset>

        {!form.ddnsEnabled ? (
          <Field
            label="节点域名（现成域名）"
            hint="输入该节点已在外部解析好的域名（如 edge.example.com）"
          >
            <input
              aria-label="节点域名"
              value={form.domain}
              onChange={(event) => {
                const val = event.target.value;
                setForm({ ...form, domain: val, pullAddress: form.connectionMode === "pull" && form.pullAddress ? form.pullAddress : val });
              }}
              placeholder="edge.example.com"
            />
          </Field>
        ) : (
          <div className="form-grid">
            <Field
              label="节点域名（DDNS 动态域名）"
              hint="公网 IP 变动时将自动更新此域名的 A/AAAA 解析"
            >
              <input
                aria-label="节点域名"
                required
                value={form.domain}
                onChange={(event) => {
                  const val = event.target.value;
                  setForm({ ...form, domain: val, pullAddress: form.connectionMode === "pull" && form.pullAddress ? form.pullAddress : val });
                }}
                placeholder="edge.example.com"
              />
              {validCertificates.length > 0 ? (
                <div className="service-cert-helper">
                  {validCertificates.length <= 3 ? (
                    <div className="service-cert-chips">
                      <span className="service-cert-chips-label"><Sparkles size={12} /> 快捷填入根域名：</span>
                      {validCertificates.map((cert) => (
                        <button
                          key={cert.id}
                          type="button"
                          className="service-cert-chip"
                          onClick={() => applyCertDomain(cert.domain)}
                          title={`点击快捷设置基于 ${cert.domain} 的子域名`}
                        >
                          {cert.domain}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="service-cert-picker-wrap">
                      <button
                        type="button"
                        className="service-cert-picker-trigger"
                        onClick={() => setCertPickerOpen(!certPickerOpen)}
                      >
                        <Sparkles size={12} /> 从已签发证书选取 ({validCertificates.length}) <ChevronDown size={12} />
                      </button>
                      {certPickerOpen ? (
                        <div className="service-cert-popover">
                          <div className="service-cert-search">
                            <Search size={13} />
                            <input
                              autoFocus
                              placeholder="搜索证书域名或 DNS..."
                              value={certSearchQuery}
                              onChange={(e) => setCertSearchQuery(e.target.value)}
                            />
                          </div>
                          <div className="service-cert-list">
                            {validCertificates
                              .filter((c) => !certSearchQuery.trim() || c.domain.toLowerCase().includes(certSearchQuery.toLowerCase()))
                              .map((cert) => {
                                const prov = dnsProviders.find((p) => p.id === cert.dns_provider_id);
                                return (
                                  <button
                                    key={cert.id}
                                    type="button"
                                    className="service-cert-item"
                                    onClick={() => applyCertDomain(cert.domain)}
                                  >
                                    <span>{cert.domain}</span>
                                    <small>{prov ? prov.name : "未关联 DNS"}</small>
                                  </button>
                                );
                              })}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              ) : null}
            </Field>
            <Field label="DDNS 提供商" hint={providerHint}>
              <select
                aria-label="DDNS 提供商"
                value={form.ddnsProviderID}
                onChange={(event) => patch("ddnsProviderID", event.target.value)}
              >
                <option value="0">{certDomainOptionLabel}</option>
                {configuredProviderMissing ? <option value={form.ddnsProviderID}>当前配置 #{form.ddnsProviderID}（列表中不可用）</option> : null}
                {dnsProviders.map((provider) => (
                  <option key={provider.id} value={String(provider.id)}>
                    {provider.name}（{provider.providerType}）
                  </option>
                ))}
              </select>
            </Field>
            {isDomainIP ? (
              <div className="service-ddns-status-banner is-warning">
                <TriangleAlert size={15} />
                <span>当前填写的是 IP 地址（{form.domain.trim()}）。DDNS 必须使用完整域名（如 node.chitanda.net），动态公网 IP 变动时面板才能更新解析。</span>
              </div>
            ) : matchedCert ? (
              <div className="service-ddns-status-banner is-success">
                <CheckCircle2 size={15} />
                <span>
                  已智能匹配泛域名证书「<strong>{matchedCert.domain}</strong>」
                  {matchedProvider ? `，动态 IP 变动时将调用「${matchedProvider.name}」` : "（未关联 DNS，请在右侧选择提供商）"}
                  自动更新「{targetDomainName}」解析。
                </span>
              </div>
            ) : form.domain.trim() ? (
              <div className="service-ddns-status-banner is-info">
                <Globe size={15} />
                <span>当前域名「{targetDomainName}」未匹配到本地泛域名证书；可直接在右侧指定要使用的 DNS 提供商（如华为云）。</span>
              </div>
            ) : null}
          </div>
        )}

        <fieldset className="service-nginx-mode"><legend>Nginx 管理模式</legend><div className="service-nginx-mode-options" role="radiogroup" aria-label="Nginx 管理模式"><button type="button" role="radio" aria-checked={form.nginxMode === "managed"} className={form.nginxMode === "managed" ? "is-active" : ""} onClick={() => patch("nginxMode", "managed")}><Server size={18} /><span><strong>Arcway 管理 Nginx</strong><small>由面板安装、启停、更新配置</small></span></button><button type="button" role="radio" aria-checked={form.nginxMode === "reuse_existing"} className={form.nginxMode === "reuse_existing" ? "is-active" : ""} onClick={() => patch("nginxMode", "reuse_existing")}><ShieldCheck size={18} /><span><strong>复用系统已有 Nginx</strong><small>只下发独立站点配置，不接管服务</small></span></button></div>{form.nginxMode === "reuse_existing" ? <div className="service-nginx-mode-note" role="note"><ShieldCheck size={17} /><span><strong>现有 Nginx 保持系统托管</strong><small>Arcway 不会安装、卸载、覆盖主配置或控制服务启停；部署前会预检配置，失败时由服务端回滚。</small></span></div> : null}</fieldset>
        </>}
        <div className="form-grid"><Field label="流量展示额度（GB）" hint={shared ? "由共享服务器的拥有方设置" : trafficDisplayHint}><input type="number" min="0" step="0.01" value={form.trafficLimitGB} disabled={shared} placeholder={trafficDisplayEmpty} onChange={(event) => patch("trafficLimitGB", event.target.value)} /></Field><Field label={editing ? "已用流量校准（GB，可选）" : "初始已用流量（GB）"}><input type="number" min="0" step="0.01" value={form.trafficUsedGB} onChange={(event) => patch("trafficUsedGB", event.target.value)} placeholder={editing ? "留空保持不变" : "0"} /></Field></div>
        <div className="form-grid"><Field label="每月重置日" hint="0 表示不自动重置"><input type="number" min="0" max="31" value={form.trafficResetDay} onChange={(event) => patch("trafficResetDay", event.target.value)} /></Field><Field label="服务器流量来源"><select value={probe ? "system" : form.trafficSource} disabled={probe} onChange={(event) => patch("trafficSource", event.target.value)}><option value="system">系统网卡（VPS 计费口径）</option><option value="xray">Xray 节点聚合</option></select></Field></div>
        <Field label="流量计费方式"><select value={form.trafficStatsMode} onChange={(event) => patch("trafficStatsMode", event.target.value)}><option value="both">双向计算（上行 + 下行）</option><option value="upload">仅计出站</option><option value="max">取最大方向</option><option value="download">仅计入站</option></select></Field>
        {!shared && (
          <AgentAutoUpdateRow
            checked={form.autoUpdateAgent}
            embedded
            onChange={(checked) => patch("autoUpdateAgent", checked)}
          />
        )}
      </div>
    </details>
  </>;
}

function InstallPlatformSelector({ platform, onChange, platforms = installPlatforms, disabled = false }: {
  platform: ProbeInstallPlatform;
  onChange: (platform: ProbeInstallPlatform) => void;
  platforms?: readonly ProbeInstallPlatform[];
  disabled?: boolean;
}) {
  const name = useId();
  return <fieldset className="service-platform-field" disabled={disabled}>
    <legend>安装平台</legend>
    <div className="service-platform-options">
      {platforms.map((option) => <label key={option}>
        <input type="radio" name={name} checked={platform === option} onChange={() => onChange(option)} />
        <span>{option === "linux" ? "Linux" : installPlatformLabels[option]}</span>
      </label>)}
    </div>
  </fieldset>;
}

function CreateServerDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (result: ServerInstallResponse, platform: ProbeInstallPlatform) => void }) {
  const [form, setForm] = useState<CreateServerForm>(emptyCreateForm);
  const [platform, setPlatform] = useState<ProbeInstallPlatform>("linux");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const portable = platform !== "linux";
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setWorking(true);
    setError("");
    try {
      const probe = form.xrayMode === "probe";
      const outboundOnly = probe || portable;
      const effectiveDomain = form.domain.trim();
      const effectivePull = form.pullAddress.trim() || effectiveDomain;
      const response = assertSuccess(await api.post<ServerInstallResponse>("/api/admin/remote-servers/create", {
        name: form.name.trim(),
        ip_address: form.ipAddress.trim(),
        pull_address: outboundOnly ? "" : effectivePull,
        pull_port: outboundOnly ? 0 : Number(form.pullPort) || 23889,
        pull_token: outboundOnly ? "" : form.pullToken.trim(),
        connection_mode: outboundOnly ? "websocket" : form.connectionMode,
        listen_port: outboundOnly ? 0 : Number(form.listenPort) || 0,
        domain: effectiveDomain,
        xray_mode: form.xrayMode,
        install_platform: platform,
        nginx_mode: outboundOnly ? "managed" : form.nginxMode,
        traffic_limit: gbToBytes(form.trafficLimitGB),
        traffic_used_offset: gbToBytes(form.trafficUsedGB),
        traffic_reset_day: Number(form.trafficResetDay) || 0,
        traffic_stats_mode: form.trafficStatsMode,
        traffic_source: probe ? "system" : form.trafficSource,
        auto_update_agent: form.autoUpdateAgent,
        ipv6_enabled: form.ipv6Enabled,
        ddns_enabled: !outboundOnly && form.ddnsEnabled,
        ddns_provider_id: outboundOnly ? 0 : Number(form.ddnsProviderID) || 0,
        steal_self: false,
        front_service: "xray",
        use_443: false,
        steal_mode: "default",
        site_type: "static",
        site_value: "",
      }), "创建服务器失败");
      if (!response.server || (platform === "linux" ? !response.install_command : !response.install_commands?.[platform])) throw new Error("创建成功，但响应缺少服务器信息或所选平台的安装命令");
      onCreated(response, platform);
    } catch (reason) {
      setError(messageFrom(reason, "创建服务器失败"));
    } finally {
      setWorking(false);
    }
  };
  return <Dialog title="添加服务器" description="创建 Agent 身份并生成安装命令" onClose={() => !working && onClose()} wide>
    <form className="form-stack" onSubmit={submit}>
      {error ? <ErrorState message={error} /> : null}
      <InstallPlatformSelector platform={platform} onChange={setPlatform} disabled={working} />
      <ServerFormFields form={form} setForm={setForm} portable={portable} />
      <div className="dialog-actions"><Button type="button" variant="secondary" onClick={onClose} disabled={working}>取消</Button><Button type="submit" disabled={working}>{working ? <Spinner label="正在创建" /> : <><Plus size={16} />创建并生成命令</>}</Button></div>
    </form>
  </Dialog>;
}

function formFromServer(server: ManagedServer): CreateServerForm {
  return {
    ...emptyCreateForm,
    name: server.name,
    ipAddress: server.ip_address ?? "",
    pullAddress: server.pull_address ?? "",
    pullPort: String(server.pull_port || 23889),
    connectionMode: server.connection_mode || "websocket",
    listenPort: String(server.listen_port || 23889),
    domain: server.domain ?? (isPortableServer(server) ? "" : server.pull_address ?? ""),
    xrayMode: server.xray_mode === "probe" ? "probe" : "embedded",
    nginxMode: server.nginx_mode || "managed",
    trafficLimitGB: bytesToGB(server.traffic_limit),
    trafficUsedGB: "",
    trafficResetDay: String(server.traffic_reset_day ?? 0),
    trafficStatsMode: server.traffic_stats_mode || "both",
    trafficSource: server.traffic_source || "system",
    autoUpdateAgent: server.auto_update_agent !== false,
    ipv6Enabled: server.ipv6_enabled,
    ddnsEnabled: Boolean(server.ddns_enabled),
    ddnsProviderID: String(server.ddns_provider_id ?? 0),
    countryCode: (server.country_code || "").toUpperCase(),
    stealMode: server.steal_mode || "default",
    siteType: server.site_type || "static",
    siteValue: server.site_value || "",
  };
}

function EditServerDialog({ server, onClose, onSaved }: { server: ManagedServer; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState<CreateServerForm>(() => formFromServer(server));
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const portable = isPortableServer(server);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setWorking(true);
    setError("");
    try {
      const effectiveDomain = form.domain.trim();
      const effectivePull = form.pullAddress.trim() || effectiveDomain;
      const updatesPullConfig = !portable && (Boolean(effectivePull) || form.connectionMode === "pull");
      let pullToken = "";
      if (updatesPullConfig) {
        const credentials = assertSuccess(await api.get<ActionResponse & { pull_token?: string; agent_token?: string }>(`/api/admin/remote-servers/reveal-token?server_id=${server.id}`), "读取现有 Agent Token 失败");
        pullToken = credentials.pull_token || credentials.agent_token || "";
        if (!pullToken) throw new Error("现有 Agent Token 为空，为避免破坏连接已取消保存");
      }
      const payload: Record<string, unknown> = {
        id: server.id,
        name: form.name.trim(),
        domain: effectiveDomain,
        traffic_reset_day: Number(form.trafficResetDay) || 0,
        connection_mode: form.connectionMode,
        listen_port: portable ? 0 : Number(form.listenPort) || 0,
        pull_address: updatesPullConfig ? effectivePull : "",
        pull_port: updatesPullConfig ? Number(form.pullPort) || 23889 : 0,
        pull_token: pullToken,
        xray_mode: form.xrayMode,
        nginx_mode: form.nginxMode,
        traffic_stats_mode: form.trafficStatsMode,
        traffic_source: form.trafficSource,
        auto_update_agent: form.autoUpdateAgent,
        ipv6_enabled: form.ipv6Enabled,
        ddns_enabled: form.ddnsEnabled,
        ddns_provider_id: Number(form.ddnsProviderID) || 0,
        country_code: form.countryCode.trim().toUpperCase(),
        site_type: form.siteType,
        site_value: form.siteValue.trim(),
      };
      if (!server.is_federated && form.trafficLimitGB !== bytesToGB(server.traffic_limit)) {
        payload.traffic_limit = gbToBytes(form.trafficLimitGB);
      }
      if (form.trafficUsedGB.trim()) payload.traffic_used = gbToBytes(form.trafficUsedGB);
      assertSuccess(await api.put<ActionResponse>("/api/admin/remote-servers/update", payload), "保存服务器设置失败");
      onSaved();
    } catch (reason) {
      setError(messageFrom(reason, "保存服务器设置失败"));
    } finally {
      setWorking(false);
    }
  };
  return <Dialog title={`编辑 ${server.name}`} description={server.xray_mode === "probe" ? "管理探针名称、地址与统计设置" : "管理服务器名称、连接与流量统计"} onClose={() => !working && onClose()} wide><form className="form-stack" onSubmit={submit}>{error ? <ErrorState message={error} /> : null}<ServerFormFields form={form} setForm={setForm} editing shared={server.is_federated} portable={portable} /><div className="dialog-actions"><Button type="button" variant="secondary" onClick={onClose} disabled={working}>取消</Button><Button type="submit" disabled={working}>{working ? <Spinner label="正在保存" /> : <><Check size={16} />保存更改</>}</Button></div></form></Dialog>;
}

function TrafficDisplayDialog({ server, onClose, onSaved }: { server: ManagedServer; onClose: () => void; onSaved: (limit: number, mode: string) => void }) {
  const initialValue = bytesToGB(server.traffic_limit);
  const initialMode = ["both", "upload", "download", "max"].includes(server.traffic_stats_mode) ? server.traffic_stats_mode : "both";
  const [value, setValue] = useState(initialValue);
  const [mode, setMode] = useState(initialMode);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const limit = gbToBytes(value);
    if (!Number.isSafeInteger(limit)) {
      setError("展示额度过大，请输入较小的数值");
      return;
    }
    setWorking(true);
    setError("");
    try {
      assertSuccess(await api.patch<ActionResponse>("/api/admin/remote-servers/update", {
        id: server.id,
        traffic_limit: limit,
        traffic_stats_mode: mode,
      }), "保存流量展示额度失败");
      onSaved(limit, mode);
    } catch (reason) {
      setError(messageFrom(reason, "保存流量展示额度失败"));
    } finally {
      setWorking(false);
    }
  };

  return <Dialog title={`${server.name} 流量展示额度`} description={trafficDisplayHint} onClose={() => !working && onClose()}>
    <form className="form-stack" onSubmit={submit}>
      {error ? <ErrorState message={error} /> : null}
      <Field label="流量展示额度（GB）" hint="输入 0 或清空可取消展示额度">
        <input type="number" min="0" step="0.01" value={value} onChange={(event) => setValue(event.target.value)} disabled={working} />
      </Field>
      <Field label="计费方式" hint="用量与进度条按所选方式计算">
        <select value={mode} onChange={(event) => setMode(event.target.value)} disabled={working}>
          <option value="both">双向计算（上行 + 下行）</option>
          <option value="upload">仅计出站</option>
          <option value="max">取最大方向</option>
          <option value="download">仅计入站</option>
        </select>
      </Field>
      <div className="dialog-actions">
        <Button type="button" variant="secondary" onClick={onClose} disabled={working}>取消</Button>
        <Button type="submit" disabled={working || (value === initialValue && mode === initialMode)}>{working ? <Spinner label="正在保存" /> : "保存展示额度"}</Button>
      </div>
    </form>
  </Dialog>;
}

function AddSharedServerDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [form, setForm] = useState({ ownerURL: "", shareToken: "", name: "", prefix: "" });
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setWorking(true);
    setError("");
    try {
      await api.post("/api/admin/remote-servers/add-shared", { owner_url: form.ownerURL.trim(), share_token: form.shareToken.trim(), name: form.name.trim(), prefix: form.prefix.trim() });
      onCreated();
    } catch (reason) {
      setError(messageFrom(reason, "共享服务器接入失败"));
    } finally {
      setWorking(false);
    }
  };
  return <Dialog title="添加共享服务器" description="使用另一套控制端签发的一次性分享令牌接入服务器" onClose={() => !working && onClose()}><form className="form-stack" onSubmit={submit}>{error ? <ErrorState message={error} /> : null}<Field label="拥有方控制端地址"><input required autoFocus value={form.ownerURL} onChange={(event) => setForm({ ...form, ownerURL: event.target.value })} placeholder="https://panel.example.com" /></Field><Field label="分享令牌"><input required value={form.shareToken} onChange={(event) => setForm({ ...form, shareToken: event.target.value })} autoComplete="off" /></Field><div className="form-grid"><Field label="显示名称（可选）"><input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></Field><Field label="节点名称前缀（可选）"><input value={form.prefix} onChange={(event) => setForm({ ...form, prefix: event.target.value })} placeholder="共享-" /></Field></div><div className="dialog-actions"><Button type="button" variant="secondary" onClick={onClose} disabled={working}>取消</Button><Button type="submit" disabled={working}>{working ? <Spinner label="正在验证令牌" /> : <><Cloud size={16} />验证并接入</>}</Button></div></form></Dialog>;
}

const INSTALL_PROXY_ENABLED_KEY = "relaydock_install_github_proxy_enabled";
const INSTALL_PROXY_URL_KEY = "relaydock_install_github_proxy_url";

function readInstallProxyPreference(): { enabled: boolean; url: string } {
  try {
    const enabled = window.localStorage.getItem(INSTALL_PROXY_ENABLED_KEY) === "1";
    const url = window.localStorage.getItem(INSTALL_PROXY_URL_KEY) || DEFAULT_GITHUB_PROXY;
    return { enabled, url };
  } catch {
    return { enabled: false, url: DEFAULT_GITHUB_PROXY };
  }
}

function writeInstallProxyPreference(enabled: boolean, url: string) {
  try {
    window.localStorage.setItem(INSTALL_PROXY_ENABLED_KEY, enabled ? "1" : "0");
    if (url.trim()) {
      window.localStorage.setItem(INSTALL_PROXY_URL_KEY, url.trim());
    }
  } catch {
    // ignore storage errors in private mode or constrained test environments
  }
}

function CredentialsDialog({ value, notify, onClose, onServerChanged }: {
  value: Credentials;
  notify: Notify;
  onClose: () => void;
  onServerChanged?: () => void;
}) {
  const [onlineServer, setOnlineServer] = useState<ManagedServer>(value.server);
  const [copied, setCopied] = useState(false);
  const initialProxy = useMemo(() => readInstallProxyPreference(), []);
  const [proxyEnabled, setProxyEnabled] = useState(initialProxy.enabled);
  const [proxyURL, setProxyURL] = useState(initialProxy.url);
  const [disableWebSSH, setDisableWebSSH] = useState(false);
  const [autoUpdateSaving, setAutoUpdateSaving] = useState(false);
  const autoUpdateSavingRef = useRef(false);
  autoUpdateSavingRef.current = autoUpdateSaving;
  const commands = { linux: value.command, ...value.portableCommands };
  const platforms = installPlatforms.filter((option) => commands[option]);
  const preferredPlatform = value.initialPlatform ?? value.server.install_platform;
  const [platform, setPlatform] = useState<ProbeInstallPlatform>(() => platforms.find((option) => option === preferredPlatform) ?? platforms[0] ?? "linux");

  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const response = await api.get<ServerListResponse>("/api/admin/remote-servers");
        if (!active || !response) return;
        const found = (response.servers ?? []).find((s) => s.id === value.server.id);
        if (found) {
          setOnlineServer((current) => (autoUpdateSavingRef.current
            ? { ...found, auto_update_agent: current.auto_update_agent }
            : found));
        }
      } catch {
        // quiet poll
      }
    };
    const timer = setInterval(() => { void poll(); }, 2500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [value.server.id]);

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify(`${label}已复制`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      notify("复制失败，请手动选择", "error");
    }
  };

  const connected = isConnected(onlineServer);
  const isProbe = value.server.xray_mode === "probe";
  const canConfigureAutoUpdate = !onlineServer.is_federated;
  const autoUpdateDisabled = canConfigureAutoUpdate ? onlineServer.auto_update_agent === false : true;
  const proxyValidation = useMemo(
    () => (proxyEnabled ? normalizeGitHubProxyInput(proxyURL) : { valid: true, normalized: "", error: "" }),
    [proxyEnabled, proxyURL],
  );
  const rawCommand = commands[platform] ?? "";
  const command = useMemo(
    () =>
      applyInstallCommandOptions(rawCommand, platform, {
        githubProxy: proxyEnabled && proxyValidation.valid ? proxyValidation.normalized : "",
        disableAutoUpdate: canConfigureAutoUpdate && autoUpdateDisabled,
        disableWebSSH,
      }),
    [rawCommand, platform, proxyEnabled, proxyValidation.valid, proxyValidation.normalized, canConfigureAutoUpdate, autoUpdateDisabled, disableWebSSH],
  );
  const platformHints = {
    linux: "在目标设备的 root 终端执行。",
    windows: "在目标设备以管理员身份打开 Windows PowerShell 后执行。支持 x64 和 ARM64。",
    openwrt: `在路由器的 root SSH 终端执行。需已安装 curl 和 CA 证书。多行命令可逐行粘贴。支持 x86_64、ARM64、ARMv7、MIPS 和 MIPSel，需至少 ${isProbe ? 40 : 96} MiB 可写空间。`,
  };

  const handleProxyToggle = (checked: boolean) => {
    const nextURL = checked && !proxyURL.trim() ? DEFAULT_GITHUB_PROXY : proxyURL;
    setProxyEnabled(checked);
    setProxyURL(nextURL);
    setCopied(false);
    writeInstallProxyPreference(checked, nextURL);
  };

  const handleProxyURLChange = (nextURL: string) => {
    setProxyURL(nextURL);
    setCopied(false);
    writeInstallProxyPreference(proxyEnabled, nextURL);
  };

  const toggleDisableAutoUpdate = async (disable: boolean) => {
    if (!canConfigureAutoUpdate || autoUpdateSaving) return;
    const nextEnabled = !disable;
    const prevEnabled = onlineServer.auto_update_agent !== false;
    setAutoUpdateSaving(true);
    setCopied(false);
    setOnlineServer((current) => ({ ...current, auto_update_agent: nextEnabled }));
    try {
      const response = assertSuccess(
        await api.post<ActionResponse & { auto_update_agent?: boolean }>(
          "/api/admin/remote-servers/auto-update",
          { server_id: onlineServer.id, auto_update_agent: nextEnabled },
        ),
        "更新自动更新设置失败",
      );
      const saved = typeof response.auto_update_agent === "boolean" ? response.auto_update_agent : nextEnabled;
      setOnlineServer((current) => ({ ...current, auto_update_agent: saved }));
      notify(saved ? "已开启 Agent 自动更新" : "已禁用 Agent 自动更新");
      onServerChanged?.();
    } catch (reason) {
      setOnlineServer((current) => ({ ...current, auto_update_agent: prevEnabled }));
      notify(messageFrom(reason, "更新自动更新设置失败"), "error");
    } finally {
      setAutoUpdateSaving(false);
    }
  };

  return (
    <Dialog
      title={`${value.server.name} 接入凭据`}
      description="在目标服务器粘贴执行命令，系统将在检测到心跳后自动点亮"
      onClose={onClose}
      wide
    >
      <div className="service-credentials-stack">
        <div className={`service-live-radar ${connected ? "is-online" : ""}`} role="status">
          <div className={`radar-icon-wrap ${connected ? "is-success" : ""}`}>
            {connected ? (
              <CheckCircle2 size={24} />
            ) : (
              <span className="radar-beacon">
                <span className="radar-ping" />
                <Radio size={20} className="radar-center-icon" />
              </span>
            )}
          </div>
          <div className="radar-info">
            <div className="radar-title">
              {connected ? "🎉 Agent 已成功连接上线！" : "📡 等待 Agent 首次回连上线..."}
            </div>
            <div className="radar-sub">
              {connected ? (
                <span className="radar-online-specs">
                  <span>公网 IP: <strong>{onlineServer.ip_address || "已上报"}</strong></span>
                  {onlineServer.country_code ? (
                    <span>
                      <CountryFlag countryCode={onlineServer.country_code} fallbackSize={13} />
                      <strong>{onlineServer.country_code}</strong>
                    </span>
                  ) : null}
                  <span>模式: <strong>{onlineServer.connection_mode || "websocket"}</strong></span>
                  <Badge tone="good">在线运行中</Badge>
                </span>
              ) : (
                "在目标设备执行安装命令。Agent 连接后，这里会显示在线状态。"
              )}
            </div>
          </div>
        </div>

        {platforms.length > 1 ? <InstallPlatformSelector platform={platform} platforms={platforms} onChange={(option) => {
          setPlatform(option);
          setCopied(false);
        }} /> : null}
        <p className="service-platform-hint muted">{platformHints[platform]}</p>

        <div className="service-install-options">
          <div className="service-install-options-head">
            <strong>安装选项</strong>
            <span className="muted">选项变更会实时更新下方命令</span>
          </div>
          <div className="service-install-options-list">
            <div className={`service-install-option-card ${autoUpdateDisabled ? "is-checked" : ""} ${!canConfigureAutoUpdate ? "is-disabled" : ""}`}>
              <label className="service-install-checkbox">
                <input
                  type="checkbox"
                  checked={autoUpdateDisabled}
                  disabled={!canConfigureAutoUpdate || autoUpdateSaving}
                  onChange={(event) => void toggleDisableAutoUpdate(event.target.checked)}
                />
                <span>禁用自动更新</span>
              </label>
              <small className="service-install-option-note muted">
                {canConfigureAutoUpdate
                  ? (autoUpdateSaving ? "正在保存设置…" : autoUpdateDisabled ? (platform === "linux" ? "已关闭后台自动升级，安装命令附加 RELAYDOCK_AUTO_UPDATE='0'" : "已关闭后台自动升级") : "默认开启：检测到新版 Agent 时由主控后台平滑升级")
                  : "共享服务器不支持修改自动更新设置"}
              </small>
            </div>
            <div className={`service-install-option-card ${disableWebSSH ? "is-checked" : ""}`}>
              <label className="service-install-checkbox">
                <input
                  type="checkbox"
                  checked={disableWebSSH}
                  onChange={(event) => {
                    setDisableWebSSH(event.target.checked);
                    setCopied(false);
                  }}
                />
                <span>禁用 WebSSH</span>
              </label>
              <small className="service-install-option-note muted">
                {disableWebSSH
                  ? "已关闭远程终端，安装时将写入 webssh_enabled: false（附加 RELAYDOCK_WEBSSH='0'）"
                  : "默认开启：安装时自动写入受保护的 webssh.yaml 并允许创始管理员终端访问"}
              </small>
            </div>
            <div className={`service-install-option-card ${proxyEnabled ? "is-checked" : ""}`}>
              <div className="service-install-option-top">
                <label className="service-install-checkbox">
                  <input
                    type="checkbox"
                    checked={proxyEnabled}
                    onChange={(event) => handleProxyToggle(event.target.checked)}
                  />
                  <span>GitHub 代理</span>
                </label>
                {proxyEnabled ? (
                  <div className="service-install-proxy-presets" aria-label="常用 GitHub 代理">
                    {GITHUB_PROXY_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className={proxyValidation.normalized === preset ? "is-active" : ""}
                        onClick={() => handleProxyURLChange(preset)}
                      >
                        {preset.replace(/^https:\/\/|\/$/g, "")}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
              {proxyEnabled ? (
                <div className="service-install-proxy-controls">
                  <input
                    type="url"
                    aria-label="GitHub 代理地址"
                    value={proxyURL}
                    onChange={(event) => handleProxyURLChange(event.target.value)}
                    placeholder={DEFAULT_GITHUB_PROXY}
                  />
                  {!proxyValidation.valid ? (
                    <small className="service-install-option-error">{proxyValidation.error}</small>
                  ) : (
                    <small className="service-install-option-note muted">优先通过反代下载 GitHub 发布文件，失败自动回退直连（仍校验 SHA-256）。</small>
                  )}
                </div>
              ) : (
                <small className="service-install-option-note muted">直连 GitHub 超时或被限速时，可勾选此项在命令中加入加速反代地址。</small>
              )}
            </div>
          </div>
        </div>

        <div className="service-install-box">
          <div className="service-install-header">
            <div className="service-install-dots" aria-hidden="true">
              <span className="dot red" />
              <span className="dot yellow" />
              <span className="dot green" />
            </div>
            <span className="service-install-title">{`${isProbe ? "纯探针" : "Xray"}安装命令 · ${installPlatformLabels[platform]}`}</span>
            <button
              type="button"
              className={`service-install-copy-btn ${copied ? "is-copied" : ""}`}
              onClick={() => void copy(command, "安装命令")}
              disabled={!command || (proxyEnabled && !proxyValidation.valid)}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              <span>{copied ? "已复制命令！" : "一键复制命令"}</span>
            </button>
          </div>
          <div className="service-install-code-wrap">
            <code>{command}</code>
          </div>
        </div>
        {isProbe || value.portableCommands ? <small className="service-install-expiry-note muted">安装命令 5 分钟内有效，每条仅可使用一次。过期后重新打开接入凭据可获取新命令。</small> : null}

        <details className="service-tokens-accordion">
          <summary>
            <span>查看原始密钥凭据（服务器 Token & Agent Token）</span>
            <ChevronDown size={14} />
          </summary>
          <div className="service-tokens-body">
            <div className="credential-warning">
              <ShieldCheck size={18} />
              <span><strong>敏感凭据说明</strong><small>Token 具有控制端通信与节点管理权限，只保存在目标服务器配置文件中。</small></span>
            </div>
            <div className="form-grid">
              <Field label="服务器 Token">
                <div className="service-command compact">
                  <code>{value.token || "仅创建时可见"}</code>
                  {value.token ? <IconButton label="复制服务器 Token" onClick={() => void copy(value.token, "服务器 Token")}><Copy size={16} /></IconButton> : null}
                </div>
              </Field>
              <Field label="Agent Token">
                <div className="service-command compact">
                  <code>{value.agentToken || value.pullToken || "未设置"}</code>
                  {value.agentToken || value.pullToken ? <IconButton label="复制 Agent Token" onClick={() => void copy(value.agentToken || value.pullToken, "Agent Token")}><Copy size={16} /></IconButton> : null}
                </div>
              </Field>
            </div>
          </div>
        </details>

        <div className="dialog-actions">
          <Button onClick={onClose}><Check size={16} />{connected ? "已就绪，完成" : "完成"}</Button>
        </div>
      </div>
    </Dialog>
  );
}

interface UpgradeTransfer {
  stage: number;
  host?: string;
  received?: number;
  total?: number;
}

export function nextUpgradeTransfer(previous: UpgradeTransfer, line: string): UpgradeTransfer {
  const source = line.match(/^Downloading from (https?:\/\/\S+)/i);
  if (source) {
    try { return { stage: 1, host: new URL(source[1]).host }; }
    catch { return { stage: 1 }; }
  }
  const bytes = line.match(/^Download progress: (\d+)\/(-?\d+) bytes$/);
  if (bytes) return { stage: 1, host: previous.host, received: Number(bytes[1]), total: Number(bytes[2]) };
  if (/^(Download complete|Verifying signature|Signature OK)/i.test(line)) return { stage: 2 };
  if (/^(Binary replaced|等待 Agent 重连)/i.test(line)) return { stage: 3 };
  if (/^(Mirror download failed|Signature verification failed|.*尝试下一个)/i.test(line)) return { stage: 1 };
  return previous;
}

const upgradeSteps = [
  { label: "检查版本", icon: Search, detail: "正在获取最新稳定版" },
  { label: "下载文件", icon: ArrowDownToLine, detail: "正在连接下载源" },
  { label: "校验签名", icon: ShieldCheck, detail: "正在校验签名与安装文件" },
  { label: "重连确认", icon: Wifi, detail: "等待 Agent 重连并核对版本" },
];

function UpgradeDialog({ state, onClose }: { state: UpgradeState; onClose: () => void }) {
  const { targets, transfer, current, running, done, failed, logs } = state;
  const { stage, host, received, total } = transfer;
  const active = targets[current];
  const logRef = useRef<HTMLPreElement>(null);
  const follow = useRef(true);
  useEffect(() => {
    const log = logRef.current;
    if (log && follow.current) log.scrollTop = log.scrollHeight;
  }, [logs]);

  const percent = received != null && total && total > 0 ? Math.min(100, Math.floor(received * 100 / total)) : undefined;
  const source = host === "github.com" ? "GitHub 直连" : host ? `GitHub 代理 · ${host}` : "";
  const pending = targets.length - done - failed - (running ? 1 : 0);
  return (
    <Dialog title="Agent 批量升级" headerIcon={<HardDriveDownload size={20} />} dismissible={!running} onClose={onClose}
      headerMeta={<span className="agent-upgrade-position">{running ? `第 ${current + 1} / ${targets.length} 台` : `共 ${targets.length} 台`}</span>}>
      <div className="agent-upgrade">
        {active ? (
          <section className="agent-upgrade-task">
            <div className="agent-upgrade-host">
              <span><Server size={18} />{active.server.name}</span>
              <small>{active.current === "未知" ? "未知版本" : `v${active.current}`} <span aria-hidden="true">→</span> <b>v{active.latest}</b></small>
            </div>
            <ol className="agent-upgrade-steps" aria-label="升级步骤">
              {upgradeSteps.map(({ label, icon: Icon }, index) => (
                <li key={label} className={index < stage ? "is-done" : index === stage ? "is-active" : ""} aria-current={index === stage ? "step" : undefined}>
                  <span>{index < stage ? <Check size={16} /> : <Icon size={16} />}</span>{label}
                </li>
              ))}
            </ol>
            <div className="agent-upgrade-detail">
              <span role="status">{source || upgradeSteps[stage].detail}</span>
              {received != null && <strong>{formatBytes(received)}{total != null && total > 0 && ` / ${formatBytes(total)} · ${percent}%`}</strong>}
            </div>
            <div className="agent-upgrade-track" role="progressbar" aria-label={upgradeSteps[stage].label} aria-valuenow={percent}>
              <i style={percent == null ? undefined : { width: `${percent}%` }} />
            </div>
          </section>
        ) : (
          <div role="status" className={`agent-upgrade-result ${failed ? "has-error" : ""}`}>
            {failed ? <TriangleAlert size={22} /> : <CheckCircle2 size={22} />}
            <strong>{failed ? `${failed} 台升级未成功，请查看日志` : `${done} 台 Agent 已完成升级`}</strong>
          </div>
        )}
        {targets.length > 1 && <div className="agent-upgrade-counts">
          <span>成功 <b>{done}</b></span><span>失败 <b>{failed}</b></span><span>排队中 <b>{pending}</b></span>
        </div>}
        <div className="agent-upgrade-terminal">
          <div><TerminalSquare size={15} />升级日志{running && <small>实时</small>}</div>
          <pre ref={logRef} aria-label="Agent 升级日志" tabIndex={0}
            onScroll={(e) => { const box = e.currentTarget; follow.current = box.scrollHeight - box.scrollTop - box.clientHeight < 16; }}>
            {logs.join("\n\n").trim() || "等待远端 Agent 响应…"}
          </pre>
        </div>
        {!running && <div className="dialog-actions"><Button onClick={onClose}>关闭</Button></div>}
      </div>
    </Dialog>
  );
}

function RemoteServiceTerminalDialog({ terminal, onClose }: { terminal: ServiceTerminalState; onClose: () => void }) {
  const outputRef = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const output = outputRef.current;
    if (output) output.scrollTop = output.scrollHeight;
  }, [terminal.output]);
  return <Dialog title={terminal.title} description={terminal.description} onClose={onClose} wide dismissible={!terminal.running}><div className={`service-terminal is-${terminal.outcome}`} aria-busy={terminal.running}><div className="service-terminal-status" role="status"><span /> <strong>{terminal.running ? "正在执行" : terminal.outcome === "success" ? "执行完成" : "执行失败"}</strong></div><pre ref={outputRef} className="service-terminal-output" role="log" aria-label="远端执行日志" aria-live="polite">{terminal.output}{terminal.running ? <span className="service-terminal-cursor">▌</span> : null}</pre><div className="dialog-actions"><Button variant="secondary" aria-label={terminal.running ? "正在执行" : "关闭"} onClick={onClose} disabled={terminal.running}>{terminal.running ? <Spinner label="正在执行" /> : "关闭"}</Button></div></div></Dialog>;
}

function DDNSOverviewPanel({ status, working, onRetry }: { status: DDNSStatusResponse | null; working: boolean; onRetry: () => void }) {
  const enabled = Boolean(status?.ddns_enabled);
  const provider = status?.ddns_provider_id
    ? status.ddns_provider_name || `提供商 #${status.ddns_provider_id}`
    : status?.matched_domain
      ? `证书域名：${status.matched_domain}${status.ddns_provider_name ? ` (${status.ddns_provider_name})` : ""}`
      : status?.ddns_provider_name
        ? status.ddns_provider_name
        : "未关联提供商（请在编辑中选择 DNS 提供商）";
  const state = !status
    ? { label: "状态未知", tone: "neutral" as const }
    : !enabled
      ? { label: "未启用", tone: "neutral" as const }
      : status.ddns_pending
        ? { label: "同步中", tone: "warn" as const }
        : status.ddns_last_error
          ? { label: "同步失败", tone: "bad" as const }
          : status.ddns_last_synced_at
            ? { label: "正常", tone: "good" as const }
            : { label: "等待首次同步", tone: "info" as const };

  return <Surface className="service-ddns-panel">
    <div className="service-ddns-head"><span><Cloud size={17} /><span><strong>动态 DNS</strong><small>{enabled ? "Agent 地址变化后自动更新解析记录" : "在编辑服务器中启用自动同步"}</small></span></span><Badge tone={state.tone}>{state.label}</Badge></div>
    <dl>
      <div><dt>提供商</dt><dd>{enabled ? provider : "未配置"}</dd></div>
      <div><dt>更新域名</dt><dd>{status?.domain || status?.pull_address || "未设置"}</dd></div>
      <div><dt>最近同步</dt><dd>{status?.ddns_last_synced_at ? relativeTime(status.ddns_last_synced_at) : "尚未同步"}</dd></div>
      <div><dt>最近错误</dt><dd className={status?.ddns_last_error ? "is-error" : ""}>{status?.ddns_last_error || "无"}</dd></div>
    </dl>
    <div className="service-ddns-actions"><Button variant="secondary" onClick={onRetry} disabled={!enabled || Boolean(status?.ddns_pending) || working}>{working ? <Spinner label="正在触发" /> : <><RotateCw size={15} />重试 DDNS</>}</Button></div>
  </Surface>;
}

function XraySettingRow({ title, description, children, stacked = false }: { title: string; description?: string; children: ReactNode; stacked?: boolean }) {
  return <div className={`xray-setting-row ${stacked ? "is-stacked" : ""}`}>
    <span className="xray-setting-copy"><strong>{title}</strong>{description ? <small>{description}</small> : null}</span>
    <div className="xray-setting-control">{children}</div>
  </div>;
}

function XrayTagPicker({ label, description, ariaLabel, values, options, onChange }: { label: string; description: string; ariaLabel: string; values: string[]; options: XrayPresetOption[]; onChange: (values: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const add = (value: string) => {
    const additions = value.split(/[\n,]/).map((item) => item.trim()).filter(Boolean);
    if (additions.length) onChange([...new Set([...values, ...additions])]);
    setDraft("");
  };
  const togglePreset = (value: string) => onChange(values.includes(value) ? values.filter((item) => item !== value) : [...values, value]);
  const labelFor = (value: string) => options.find((option) => option.value === value)?.label || value;

  return <XraySettingRow title={label} description={description} stacked>
    <div className="xray-tag-picker">
      <div className="xray-chip-input">
        {values.map((value) => <span key={value} title={value}>{labelFor(value)}<button type="button" aria-label={`移除 ${labelFor(value)}`} onMouseDown={(event) => event.preventDefault()} onClick={() => onChange(values.filter((item) => item !== value))}><X size={12} /></button></span>)}
        <input aria-label={ariaLabel} value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === ",") { event.preventDefault(); add(draft); } }} onBlur={() => add(draft)} placeholder={values.length ? "继续输入" : "输入匹配值后按回车"} />
      </div>
      <div className="xray-preset-options">{options.map((option) => <button type="button" key={option.value} aria-pressed={values.includes(option.value)} title={option.value} className={values.includes(option.value) ? "is-active" : ""} onMouseDown={(event) => event.preventDefault()} onClick={() => togglePreset(option.value)}>{option.label}</button>)}</div>
    </div>
  </XraySettingRow>;
}

type OperationTab = "overview" | "services" | "speedtest" | "xray" | "sharing" | "webssh";
type XraySettingsTab = "basic" | "routing" | "outbounds" | "dns" | "warp" | "advanced";

function handleTabKey<T extends string>(event: ReactKeyboardEvent<HTMLButtonElement>, keys: readonly T[], current: T, select: (next: T) => boolean | void) {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key) || keys.length === 0) return;
  event.preventDefault();
  const currentIndex = Math.max(0, keys.indexOf(current));
  const nextIndex = event.key === "Home"
    ? 0
    : event.key === "End"
      ? keys.length - 1
      : (currentIndex + (event.key === "ArrowRight" ? 1 : -1) + keys.length) % keys.length;
  const next = keys[nextIndex];
  if (select(next) === false) return;
  const tablist = event.currentTarget.parentElement;
  window.requestAnimationFrame(() => {
    Array.from(tablist?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [])
      .find((button) => button.dataset.tabKey === next)
      ?.focus();
  });
}

type ProbeSwitchStatus = "idle" | "switching" | "success" | "failed" | "timeout";

function ProbeSwitchControl({ server, notify, onChanged }: {
  server: ManagedServer;
  notify: Notify;
  onChanged: () => Promise<void>;
}) {
  const [status, setStatus] = useState<ProbeSwitchStatus>("idle");
  const [supported, setSupported] = useState<boolean | null>(null);
  const [reason, setReason] = useState("");
  const [confirmTarget, setConfirmTarget] = useState<"probe" | "embedded" | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const probe = server.xray_mode === "probe";
  const endpoint = "/api/admin/remote-servers/probe-switch";

  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    async function readStatus() {
      try {
        const result = await api.get<{ status: ProbeSwitchStatus; supported: boolean; reason?: string }>(endpoint + "?server_id=" + server.id, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setSupported(Boolean(result.supported));
        setReason(result.reason ?? "");
        setStatus(result.status || "idle");
        if (result.status === "switching") {
          timer = window.setTimeout(() => void readStatus(), 2500);
          return;
        }
        if (status === "switching") {
          void onChanged();
          if (result.status === "success") notify("运行模式已切换");
          else setError(result.status === "timeout" ? "等待 Agent 确认超时，请刷新节点状态。" : "模式切换失败，请检查服务器上的切换服务日志。");
        }
      } catch {
        if (!controller.signal.aborted && status === "switching") {
          timer = window.setTimeout(() => void readStatus(), 2500);
        }
      }
    }
    if (status === "switching") timer = window.setTimeout(() => void readStatus(), 1500);
    else void readStatus();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [server.id, server.status, server.encrypted, server.xray_mode, status, onChanged, notify]);

  const submit = async () => {
    if (!confirmTarget) return;
    setSubmitting(true);
    setError("");
    try {
      const result = assertSuccess(await api.post<ActionResponse & { status: ProbeSwitchStatus }>(endpoint, {
        id: server.id,
        mode: confirmTarget,
      }), "无法开始切换");
      setConfirmTarget(null);
      setStatus(result.status);
      if (result.status === "success") void onChanged();
    } catch (reason) {
      setError(messageFrom(reason, "无法开始切换"));
      setConfirmTarget(null);
    } finally {
      setSubmitting(false);
    }
  };

  if (supported === null) return null;
  const switching = status === "switching";
  const confirmDestination = confirmTarget === "embedded" ? "Agent（全托管）" : "纯探针";
  const agentDisabled = !probe || !supported || switching;
  const probeDisabled = probe || !supported || switching;
  return <>
    <Surface className="service-mode-switch-card" role="region" aria-label="运行模式切换">
      <div className="service-mode-switch-head">
        <span className="service-mode-switch-title">
          <strong>运行模式</strong>
          <small>支持在线双向切换，切换期间会保留节点凭据、配置与 ID</small>
        </span>
        <Badge tone={switching ? "warn" : supported ? "good" : "neutral"}>
          {switching ? "切换中…" : probe ? "当前：纯探针" : "当前：Agent 全托管"}
        </Badge>
      </div>
      <div className="service-nginx-mode-options service-mode-switch-options" role="group" aria-label="运行模式选项">
        <button
          type="button"
          className={!probe ? "is-active" : ""}
          aria-pressed={!probe}
          title={!probe ? "当前已处于 Agent 全托管模式" : !supported ? reason || "当前节点暂不支持切换" : "切换为 Agent（全托管）"}
          disabled={agentDisabled}
          onClick={() => setConfirmTarget("embedded")}
        >
          <Server size={18} />
          <span>
            <strong>Agent（全托管）</strong>
            <small>内嵌 Xray 核心，支持多用户、限速与转发</small>
          </span>
        </button>
        <button
          type="button"
          className={probe ? "is-active" : ""}
          aria-pressed={probe}
          title={probe ? "当前已处于纯探针模式" : !supported ? reason || "当前节点暂不支持切换" : "切换为纯探针"}
          disabled={probeDisabled}
          onClick={() => setConfirmTarget("probe")}
        >
          <Activity size={18} />
          <span>
            <strong>纯探针</strong>
            <small>不运行 Xray，仅采集主机监控并保留终端</small>
          </span>
        </button>
      </div>
      {switching ? (
        <div className="service-mode-switch-status"><Spinner label="正在等待目标模式上线…" /></div>
      ) : !supported && reason ? (
        <div className="service-mode-switch-reason" role="note">
          <TriangleAlert size={15} />
          <span>{reason}</span>
        </div>
      ) : null}
    </Surface>
    {error ? <ErrorState message={error} /> : null}
    {confirmTarget ? <ConfirmDialog
      title={"切换为" + confirmDestination}
      description={confirmTarget === "embedded" ? "面板会恢复原有 Xray 配置。首次启用时会补齐全托管组件，期间 Agent 会短暂重启。" : "暂停 Xray 会中断当前代理连接。Xray 配置和节点凭据会保留，切回 Agent 全托管时恢复。"}
      confirmLabel="确认切换"
      working={submitting}
      onCancel={() => !submitting && setConfirmTarget(null)}
      onConfirm={() => void submit()}
    /> : null}
  </>;
}

function AgentAutoUpdateRow({
  checked,
  saving = false,
  embedded = false,
  onChange,
}: {
  checked: boolean;
  saving?: boolean;
  embedded?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Surface className={`service-autoupdate-panel ${checked ? "is-enabled" : ""} ${embedded ? "is-embedded" : ""}`.trim()}>
      <div className="service-autoupdate-head">
        <span className="service-autoupdate-icon" aria-hidden="true">
          <RefreshCw size={15} />
        </span>
        <div className="service-autoupdate-copy">
          <div className="service-autoupdate-title">
            <strong>Agent 自动更新</strong>
            <span className={`service-autoupdate-status ${checked ? "is-on" : ""}`}>
              {saving ? "保存中…" : checked ? "已启用" : "已关闭"}
            </span>
          </div>
          <small className="muted">检测到新版本 Agent 时，由控制端在后台自动执行平滑升级（默认开启）</small>
        </div>
      </div>
      <Toggle
        label={saving ? "正在保存…" : checked ? "已启用 Agent 自动更新" : "已关闭 Agent 自动更新"}
        checked={checked}
        disabled={saving}
        onChange={onChange}
      />
    </Surface>
  );
}

function AgentAutoUpdateControl({ server, notify, onChanged }: { server: ManagedServer; notify: Notify; onChanged: () => Promise<void> }) {
  const [saving, setSaving] = useState(false);
  const [enabled, setEnabled] = useState(() => server.auto_update_agent !== false);
  useEffect(() => {
    setEnabled(server.auto_update_agent !== false);
  }, [server.id, server.auto_update_agent]);

  const toggle = async (next: boolean) => {
    if (saving) return;
    const prev = enabled;
    setEnabled(next);
    setSaving(true);
    try {
      const response = assertSuccess(
        await api.post<ActionResponse & { auto_update_agent?: boolean }>("/api/admin/remote-servers/auto-update", {
          server_id: server.id,
          auto_update_agent: next,
        }),
        "保存自动更新设置失败",
      );
      const saved = typeof response.auto_update_agent === "boolean" ? response.auto_update_agent : next;
      setEnabled(saved);
      notify(saved ? "已启用 Agent 后台自动更新" : "已关闭 Agent 后台自动更新", "success");
      await onChanged();
    } catch (reason) {
      setEnabled(prev);
      notify(messageFrom(reason, "保存自动更新设置失败"), "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AgentAutoUpdateRow
      checked={enabled}
      saving={saving}
      onChange={(next) => void toggle(next)}
    />
  );
}

function BillingOverviewPanel({ server, onEdit }: { server: ManagedServer; onEdit: () => void }) {
  const calc = evaluateServerBilling(server, "CNY");
  const dateText = normalizeDateInput(server.expired_at);
  return (
    <Surface className="service-billing-panel">
      <div className="service-billing-panel-head">
        <span className="service-billing-panel-title">
          <Receipt size={16} />
          <span>
            <strong>账单与续费</strong>
            <small>{calc.isVisible ? "已同步至公开探针页面" : "未设置账单，探针前台将隐藏价格标签"}</small>
          </span>
        </span>
        <Button type="button" variant="secondary" onClick={onEdit}>
          <Pencil size={14} />
          编辑账单
        </Button>
      </div>
      {calc.isVisible ? (
        <div className="service-billing-panel-body">
          {calc.priceTag ? <span className={`billing-pill ${calc.isFree ? "is-free" : "is-price"}`}>{calc.priceTag}</span> : null}
          {calc.expiryLabel ? <span className={`billing-pill is-tone-${calc.expiryTone}`}>{calc.expiryLabel}</span> : null}
          {dateText && !calc.isLongTerm ? <span className="service-billing-meta">到期 {dateText}</span> : null}
          {server.auto_renewal ? <span className="billing-pill is-renew"><RefreshCw size={10} />自动续费</span> : null}
          {calc.isPaid && calc.remainingValue > 0 ? (
            <span className="service-billing-meta">剩余价值约 {formatCurrencyAmount(calc.remainingValue, "CNY")}</span>
          ) : null}
        </div>
      ) : null}
    </Surface>
  );
}

function ProbeOverview({ server, version, notify, onRefresh, onEditBilling, onUpgrade }: { server: ManagedServer; version?: AgentVersionResponse | null; notify: Notify; onRefresh: () => Promise<void>; onEditBilling?: () => void; onUpgrade?: (version: AgentVersionResponse) => void }) {
  const connected = isConnected(server);
  const agentUpgradeAvailable = Boolean(version?.upgrade_available && cleanVersion(version.latest) && !version.latest_error);
  const agentVersionCurrent = Boolean(version && !version.upgrade_available && cleanVersion(version.latest) && !version.latest_error);
  return <div id="service-panel-overview" role="tabpanel" aria-labelledby="service-operation-overview" className="service-overview">
    <div className="service-overview-grid">
      <InfoTile label="连接状态" value={connected ? "在线" : "离线"} detail={relativeTime(server.last_heartbeat)} icon={<Wifi size={18} />} />
      {version ? <InfoTile label="Agent 版本" value={version.current || "未知"} detail={version.latest ? `最新 ${version.latest}` : version.latest_error || "未读取最新版本"} icon={<UploadCloud size={18} />} /> : null}
      <InfoTile label="CPU" value={usageLabel(boundedUsage(server.cpu_pct))} detail={server.loadavg ? "负载 " + server.loadavg : ""} icon={<Cpu size={18} />} />
      <InfoTile label="内存" value={usageLabel(boundedUsage(server.mem_used, server.mem_total))} detail={server.mem_used != null && server.mem_total != null ? formatBytes(server.mem_used) + " / " + formatBytes(server.mem_total) : ""} icon={<MemoryStick size={18} />} />
      <InfoTile label="磁盘" value={usageLabel(boundedUsage(server.disk_used, server.disk_total))} detail={server.disk_used != null && server.disk_total != null ? formatBytes(server.disk_used) + " / " + formatBytes(server.disk_total) : ""} icon={<HardDrive size={18} />} />
    </div>
    <Surface className="service-address-panel"><h3>网卡流量</h3><dl>
      <div><dt>上行速度</dt><dd>{formatBytes(server.current_upload_speed, true)}</dd></div>
      <div><dt>下行速度</dt><dd>{formatBytes(server.current_download_speed, true)}</dd></div>
      <div><dt>本期流量</dt><dd>{formatBytes(server.traffic_used)}</dd></div>
    </dl></Surface>
    {!server.is_federated && onEditBilling ? <BillingOverviewPanel server={server} onEdit={onEditBilling} /> : null}
    {!server.is_federated ? <AgentAutoUpdateControl server={server} notify={notify} onChanged={onRefresh} /> : null}
    {!server.is_federated ? <ProbeSwitchControl server={server} notify={notify} onChanged={onRefresh} /> : null}
    <div className="dialog-actions"><Button variant="secondary" onClick={() => void onRefresh()}><RefreshCw size={16} />刷新状态</Button>{!server.is_federated && version && onUpgrade ? <Button title={agentUpgradeAvailable ? `升级到 v${cleanVersion(version.latest)}` : agentVersionCurrent ? "当前已是最新版" : version.latest_error || "未读取到可用的新版本"} onClick={() => onUpgrade(version)} disabled={!connected || !agentUpgradeAvailable}><UploadCloud size={16} />{agentUpgradeAvailable ? "升级 Agent" : agentVersionCurrent ? "已是最新版" : "暂不可升级"}</Button> : null}</div>
  </div>;
}

function ServerOperationsDialog({ server, initialTab = "overview", webSSHCapability, notify, onClose, onChanged, onEditBilling, onUpgrade }: { server: ManagedServer; initialTab?: OperationTab; webSSHCapability?: string; notify: Notify; onClose: () => void; onChanged: () => Promise<void>; onEditBilling?: (server: ManagedServer) => void; onUpgrade: (version: AgentVersionResponse) => void }) {
  const probe = server.xray_mode === "probe";
  const portable = isPortableServer(server);
  const [tab, setTab] = useState<OperationTab>(probe && initialTab !== "webssh" ? "overview" : initialTab);
  const [webSSH, setWebSSH] = useState<WebSSHStatus | null>(null);
  const [webSSHState, setWebSSHState] = useState<"loading" | "ready" | "unavailable">(() => server.is_federated ? "unavailable" : "loading");
  const webSSHCapabilityRef = useRef(webSSHCapability);
  webSSHCapabilityRef.current = webSSHCapability;
  useEffect(() => {
    if (server.is_federated) {
      setWebSSH(null);
      setWebSSHState("unavailable");
      return;
    }
    void preloadWebSSHPanel();
    const request = new AbortController();
    setWebSSHState("loading");
    api.get<WebSSHStatus>(`/api/admin/plugins/webssh/${server.id}`, { signal: request.signal }).then((value) => {
      if (!request.signal.aborted) {
        const capability = value.capability || webSSHCapabilityRef.current;
        setWebSSH(capability ? { ...value, capability } : value);
        setWebSSHState("ready");
      }
    }).catch(() => {
      if (!request.signal.aborted) {
        setWebSSH(null);
        setWebSSHState("unavailable");
      }
    });
    return () => request.abort();
  }, [server.id, server.connection_mode, server.encrypted, server.is_federated]);
  const [xrayTab, setXrayTab] = useState<XraySettingsTab>("basic");
  const [status, setStatus] = useState<ServiceStatusResponse | null>(null);
  const [version, setVersion] = useState<AgentVersionResponse | null>(null);
  const [system, setSystem] = useState<SystemInfoResponse | null>(null);
  const [ddnsStatus, setDDNSStatus] = useState<DDNSStatusResponse | null>(null);
  const [ddnsPollAttempt, setDDNSPollAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [working, setWorking] = useState("");
  const [terminal, setTerminal] = useState<ServiceTerminalState | null>(null);
  const [confirm, setConfirm] = useState<{ service: "xray" | "nginx"; action: "stop" | "remove" } | null>(null);
  const [config, setConfig] = useState("");
  const [savedConfig, setSavedConfig] = useState("");
  const [configPath, setConfigPath] = useState("");
  const [configLoaded, setConfigLoaded] = useState(false);
  const [configDirty, setConfigDirty] = useState(false);
  const [discardIntent, setDiscardIntent] = useState<{ kind: "close" | "reload" | "tab" | "xray-tab" | "navigation"; tab?: OperationTab; xrayTab?: XraySettingsTab; proceed?: () => void } | null>(null);
  const [hotMutationWorking, setHotMutationWorking] = useState(false);
  const [dnsDraft, setDNSDraft] = useState("{}");
  const [dnsDraftError, setDNSDraftError] = useState("");
  const [resetBasicConfirm, setResetBasicConfirm] = useState(false);
  const configLoadAttempted = useRef(false);
  const configReadRevision = useRef(0);
  const allowNextNavigation = useRef(false);
  const [shares, setShares] = useState<SharedServerToken[]>([]);
  const [shareLabel, setShareLabel] = useState("");
  const [newShareToken, setNewShareToken] = useState("");
  const reusesExistingNginx = server.nginx_mode === "reuse_existing";

  const refreshDDNSStatus = useCallback(async () => {
    const result = assertSuccess(await api.get<DDNSStatusResponse>(`/api/admin/servers/${server.id}/ddns-status`, { skipCache: true }), "读取 DDNS 状态失败");
    setDDNSStatus(result);
    return result;
  }, [server.id]);

  const loadStatus = useCallback(async () => {
    if (probe) {
      setLoading(false);
      if (!server.is_federated && isConnected(server)) {
        try {
          setVersion(await api.get<AgentVersionResponse>(`/api/admin/remote/agent/version-info?server_id=${server.id}`));
        } catch {
          // Ignore version probe errors on probe overview so status panel stays usable
        }
      }
      return;
    }
    setLoading(true);
    setError("");
    const results = await Promise.allSettled([
      api.get<ServiceStatusResponse>(`/api/admin/remote/services/status?server_id=${server.id}`),
      api.get<AgentVersionResponse>(`/api/admin/remote/agent/version-info?server_id=${server.id}`),
      api.get<SystemInfoResponse>(`/api/admin/remote/system/info?server_id=${server.id}`),
      refreshDDNSStatus(),
    ]);
    if (results[0].status === "fulfilled") setStatus(results[0].value);
    if (results[1].status === "fulfilled") setVersion(results[1].value);
    if (results[2].status === "fulfilled") setSystem(results[2].value);
    if (results.slice(0, 3).every((result) => result.status === "rejected")) setError("Agent 当前不可达，远程运维操作暂不可用");
    setLoading(false);
  }, [probe, refreshDDNSStatus, server.id]);

  useEffect(() => { void loadStatus(); }, [loadStatus]);

  useEffect(() => {
    if (ddnsPollAttempt <= 0) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void refreshDDNSStatus().then((result) => {
        if (!active) return;
        setDDNSPollAttempt((current) => current >= 10 || (current >= 2 && !result.ddns_pending) ? 0 : current + 1);
      }).catch(() => {
        if (active) setDDNSPollAttempt(0);
      });
    }, ddnsPollAttempt === 1 ? 200 : 1000);
    return () => { active = false; window.clearTimeout(timer); };
  }, [ddnsPollAttempt, refreshDDNSStatus]);

  const triggerDDNS = async () => {
    setWorking("ddns-test");
    setError("");
    try {
      assertSuccess(await api.post<ActionResponse>(`/api/admin/servers/${server.id}/ddns-test`), "触发 DDNS 同步失败");
      setDDNSStatus((current) => current ? { ...current, ddns_pending: true, ddns_last_error: "" } : current);
      setDDNSPollAttempt(1);
      notify("DDNS 同步已触发，正在刷新状态");
    } catch (reason) {
      setError(messageFrom(reason, "触发 DDNS 同步失败"));
    } finally {
      setWorking("");
    }
  };

  const serviceAction = async (service: "xray" | "nginx", action: "start" | "stop" | "restart" | "install" | "remove") => {
    if (service === "nginx" && portable) return;
    if (service === "nginx" && reusesExistingNginx) {
      setError("当前服务器复用系统已有 Nginx，Arcway 不会安装、卸载或控制该服务。");
      return;
    }
    const key = `${service}-${action}`;
    const serviceLabel = service === "xray" ? "Xray" : "Nginx";
    const actionLabel = action === "install" ? "安装" : action === "remove" ? "卸载" : action === "start" ? "启动" : action === "stop" ? "停止" : "重启";
    const streamed = service === "nginx" && (action === "install" || action === "remove");
    let streamCompleted = false;
    setWorking(key);
    setError("");
    if (streamed) {
      setConfirm(null);
      setTerminal({
        title: `${actionLabel} ${serviceLabel}`,
        description: `${server.name} · 远端实时执行日志`,
        output: `正在连接 ${server.name}...\n`,
        running: true,
        outcome: "running",
      });
    }
    try {
      if (streamed) {
        const response = await requestStream(`/api/admin/remote/${service}/${action === "remove" ? "remove-stream" : "install-stream"}?server_id=${server.id}`, {
          method: "POST",
          headers: { Accept: "text/event-stream" },
        });
        const completionMessage = await consumeRemoteServiceStream(response, (output) => {
          setTerminal((current) => current ? {
            ...current,
            output: `${current.output}${current.output.endsWith("\n") ? "" : "\n"}${output}${output.endsWith("\n") ? "" : "\n"}`,
          } : current);
        });
        streamCompleted = true;
        setTerminal((current) => current ? {
          ...current,
          output: `${current.output}${current.output.endsWith("\n") ? "" : "\n"}[完成] ${completionMessage}\n`,
          running: false,
          outcome: "success",
        } : current);
      } else {
        assertSuccess(await api.post<ActionResponse>(`/api/admin/remote/services/control?server_id=${server.id}`, { service, action }), `${service} ${action} 失败`);
      }
      notify(`${serviceLabel} ${actionLabel}完成`);
      setConfirm(null);
      await loadStatus();
      await onChanged();
    } catch (reason) {
      const message = messageFrom(reason, "远程服务操作失败");
      if (streamed && !streamCompleted) {
        setTerminal((current) => current ? {
          ...current,
          output: `${current.output}${current.output.endsWith("\n") ? "" : "\n"}[失败] ${message}\n`,
          running: false,
          outcome: "error",
        } : current);
      }
      setError(message);
      notify(message, "error");
    } finally {
      setWorking("");
    }
  };

  const loadConfig = useCallback(async () => {
    const revision = ++configReadRevision.current;
    setWorking("config-load");
    setError("");
    try {
      const result = assertSuccess(await api.get<XrayConfigResponse>(`/api/admin/remote/xray/config?server_id=${server.id}`, { skipCache: true }), "读取 Xray 配置失败");
      if (revision !== configReadRevision.current) return false;
      const nextConfig = result.config ?? "";
      setConfig(nextConfig);
      setSavedConfig(nextConfig);
      setConfigPath(result.path ?? "");
      setConfigLoaded(true);
      setConfigDirty(false);
      setDNSDraft(JSON.stringify(xrayConfigSection(nextConfig, "dns"), null, 2));
      setDNSDraftError("");
      return true;
    } catch (reason) {
      if (revision === configReadRevision.current) setError(messageFrom(reason, "读取 Xray 配置失败"));
      return false;
    } finally {
      if (revision === configReadRevision.current) setWorking("");
    }
  }, [server.id]);

  useEffect(() => {
    if (tab !== "xray" || xrayTab === "routing" || configLoaded || configLoadAttempted.current) return;
    configLoadAttempted.current = true;
    void loadConfig();
  }, [configLoaded, loadConfig, tab, xrayTab]);

  useEffect(() => {
    if (!configDirty) return;
    const preventDiscard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", preventDiscard);
    const preventNavigation = (event: Event) => {
      if (allowNextNavigation.current) {
        allowNextNavigation.current = false;
        return;
      }
      const request = event as CustomEvent<NavigationRequestDetail>;
      event.preventDefault();
      setDiscardIntent({ kind: "navigation", proceed: request.detail.proceed });
    };
    window.addEventListener(NAVIGATION_REQUEST_EVENT, preventNavigation);
    return () => {
      window.removeEventListener("beforeunload", preventDiscard);
      window.removeEventListener(NAVIGATION_REQUEST_EVENT, preventNavigation);
    };
  }, [configDirty]);

  const updateConfigObject = (update: (draft: Record<string, unknown>) => void) => {
    const parsed = parseXrayConfigObject(config);
    if (!parsed) {
      setError("当前 Xray 配置不是有效的 JSON 对象，请先在高级配置中修正");
      return;
    }
    update(parsed);
    setConfig(JSON.stringify(parsed, null, 2));
    setConfigDirty(true);
    setError("");
  };

  const applyXrayTab = (next: XraySettingsTab) => {
    if (next === "dns") setDNSDraft(JSON.stringify(xrayConfigSection(config, "dns"), null, 2));
    if (next !== "dns") setDNSDraftError("");
    setXrayTab(next);
  };

  const selectXrayTab = (next: XraySettingsTab): boolean => {
    if (next === xrayTab) return true;
    if (hotMutationWorking) return false;
    if (configDirty && (next === "routing" || next === "outbounds")) {
      setDiscardIntent({ kind: "xray-tab", xrayTab: next });
      return false;
    }
    applyXrayTab(next);
    return true;
  };

  const restoreSavedConfig = () => {
    setConfig(savedConfig);
    setConfigDirty(false);
    setDNSDraft(JSON.stringify(xrayConfigSection(savedConfig, "dns"), null, 2));
    setDNSDraftError("");
  };

  const performDiscardIntent = (intent: NonNullable<typeof discardIntent>) => {
    setDiscardIntent(null);
    if (intent.kind === "close") {
      onClose();
      return;
    }
    restoreSavedConfig();
    if (intent.kind === "navigation") {
      allowNextNavigation.current = true;
      intent.proceed?.();
      return;
    }
    if (intent.kind === "reload") {
      void loadConfig();
      return;
    }
    if (intent.kind === "xray-tab" && intent.xrayTab) {
      applyXrayTab(intent.xrayTab);
      return;
    }
    if (intent.tab) setTab(intent.tab);
  };

  const requestDiscardIntent = (intent: NonNullable<typeof discardIntent>) => {
    if (working || hotMutationWorking) return;
    if (configDirty) {
      setDiscardIntent(intent);
      return;
    }
    performDiscardIntent(intent);
  };

  const selectOperationTab = (next: OperationTab): boolean => {
    if (hotMutationWorking) return false;
    if (next !== tab && tab === "xray" && configDirty) {
      requestDiscardIntent({ kind: "tab", tab: next });
      return false;
    }
    setTab(next);
    return true;
  };

  const syncHotXrayMutation = async () => {
    const synced = await loadConfig();
    await onChanged();
    if (!synced) {
      setConfigLoaded(false);
      throw new Error("热更新已生效，但完整配置重新读取失败，请重新读取后再继续编辑");
    }
  };

  const invalidateXrayConfig = () => {
    configReadRevision.current += 1;
    configLoadAttempted.current = false;
    setConfigLoaded(false);
    setWorking((current) => current === "config-load" ? "" : current);
  };
  const updateDNS = (value: string) => {
    setDNSDraft(value);
    try {
      const nextDNS = JSON.parse(value) as unknown;
      if (!nextDNS || typeof nextDNS !== "object" || Array.isArray(nextDNS)) throw new Error("DNS 配置必须是 JSON 对象");
      updateConfigObject((draft) => { draft.dns = nextDNS; });
      setDNSDraftError("");
    } catch (reason) {
      setDNSDraftError(messageFrom(reason, "DNS 配置不是有效的 JSON 对象"));
    }
  };

  const testConfig = async () => {
    setWorking("config-test");
    setError("");
    try {
      if (dnsDraftError) throw new Error(dnsDraftError);
      JSON.parse(config);
      assertSuccess(await api.post<ActionResponse>(`/api/admin/remote/xray/test-config?server_id=${server.id}`, { config, path: configPath }), "Xray 配置预检失败");
      notify("Xray 配置预检通过");
    } catch (reason) {
      setError(messageFrom(reason, "Xray 配置预检失败"));
    } finally {
      setWorking("");
    }
  };

  const saveConfig = async () => {
    setWorking("config-save");
    setError("");
    try {
      if (dnsDraftError) throw new Error(dnsDraftError);
      JSON.parse(config);
      assertSuccess(await api.post<ActionResponse>(`/api/admin/remote/xray/test-config?server_id=${server.id}`, { config, path: configPath }), "Xray 配置预检失败");
      assertSuccess(await api.post<ActionResponse>(`/api/admin/remote/xray/config?server_id=${server.id}`, { config, path: configPath }), "保存 Xray 配置失败");
      try {
        assertSuccess(await api.post<ActionResponse>(`/api/admin/remote/services/control?server_id=${server.id}`, { service: "xray", action: "restart" }), "Xray 重启失败");
      } catch (reason) {
        if (!savedConfig.trim()) throw new Error(`配置已写入，但 Xray 未能重启：${messageFrom(reason, "远端服务不可用")}`);
        try {
          assertSuccess(await api.post<ActionResponse>(`/api/admin/remote/xray/config?server_id=${server.id}`, { config: savedConfig, path: configPath }), "恢复旧配置失败");
          assertSuccess(await api.post<ActionResponse>(`/api/admin/remote/services/control?server_id=${server.id}`, { service: "xray", action: "restart" }), "恢复旧配置后重启失败");
          setConfig(savedConfig);
          setConfigDirty(false);
          setDNSDraft(JSON.stringify(xrayConfigSection(savedConfig, "dns"), null, 2));
          throw new Error(`新配置未能启动，已自动恢复旧配置：${messageFrom(reason, "远端服务不可用")}`);
        } catch (rollbackReason) {
          if (rollbackReason instanceof Error && rollbackReason.message.startsWith("新配置未能启动")) throw rollbackReason;
          throw new Error(`Xray 未能启动，自动恢复也失败：${messageFrom(rollbackReason, "请检查远端服务")}`);
        }
      }
      setConfigDirty(false);
      setSavedConfig(config);
      notify("Xray 配置已保存，服务已重启");
      await loadStatus();
      await onChanged();
    } catch (reason) {
      setError(messageFrom(reason, "保存 Xray 配置失败"));
    } finally {
      setWorking("");
    }
  };

  const restartXray = async () => {
    if (configDirty) {
      setError("存在未保存修改，请先保存配置再重启 Xray");
      return;
    }
    setWorking("config-restart");
    setError("");
    try {
      assertSuccess(await api.post<ActionResponse>(`/api/admin/remote/services/control?server_id=${server.id}`, { service: "xray", action: "restart" }), "Xray 重启失败");
      notify("Xray 已重启");
      await loadStatus();
      await onChanged();
    } catch (reason) {
      setError(messageFrom(reason, "Xray 重启失败"));
    } finally {
      setWorking("");
    }
  };

  const loadShares = useCallback(async () => {
    if (server.is_federated) return;
    try {
      const result = await api.get<{ shares?: SharedServerToken[] }>(`/api/admin/server-share/list?server_id=${server.id}`);
      setShares(result.shares ?? []);
    } catch (reason) {
      setError(messageFrom(reason, "分享令牌加载失败"));
    }
  }, [server.id, server.is_federated]);

  useEffect(() => { if (tab === "sharing") void loadShares(); }, [loadShares, tab]);

  const createShare = async (event: FormEvent) => {
    event.preventDefault();
    setWorking("share-create");
    setError("");
    try {
      const result = await api.post<{ share_token?: string }>("/api/admin/server-share/create", { server_id: server.id, label: shareLabel.trim() });
      if (!result.share_token) throw new Error("创建成功，但服务端未返回分享令牌");
      setNewShareToken(result.share_token);
      setShareLabel("");
      await loadShares();
    } catch (reason) {
      setError(messageFrom(reason, "创建分享令牌失败"));
    } finally {
      setWorking("");
    }
  };

  const revokeShare = async (id: number) => {
    setWorking(`share-${id}`);
    try {
      await api.post("/api/admin/server-share/revoke", { id });
      notify("分享令牌已吊销");
      await loadShares();
    } catch (reason) {
      setError(messageFrom(reason, "吊销分享令牌失败"));
    } finally {
      setWorking("");
    }
  };

  const handleWebSSHUninstalled = useCallback(() => {
    setWebSSH(null);
    setWebSSHState("unavailable");
    setTab("overview");
  }, []);

  const tabs: Array<{ key: OperationTab; label: string; icon: ReactNode }> = [
    { key: "overview", label: "概览", icon: <Activity size={16} /> },
    ...(!probe ? [
      { key: "services" as const, label: "服务控制", icon: <TerminalSquare size={16} /> },
      { key: "speedtest" as const, label: "Speedtest", icon: <Gauge size={16} /> },
      { key: "xray" as const, label: "Xray 设置", icon: <Settings2 size={16} /> },
    ] : []),
    ...(webSSH || tab === "webssh" ? [{ key: "webssh" as const, label: "终端", icon: <TerminalSquare size={16} /> }] : []),
    ...(!probe && !server.is_federated ? [{ key: "sharing" as const, label: "服务器分享", icon: <Network size={16} /> }] : []),
  ];
  const xrayTabs: Array<{ key: XraySettingsTab; label: string; icon: ReactNode }> = [
    { key: "basic", label: "基础设置", icon: <Settings2 size={15} /> },
    { key: "routing", label: "路由规则", icon: <Network size={15} /> },
    { key: "outbounds", label: "出站规则", icon: <ArrowUpFromLine size={15} /> },
    { key: "dns", label: "DNS", icon: <Server size={15} /> },
    ...(!server.is_federated ? [{ key: "warp" as const, label: "WARP", icon: <Cloud size={15} /> }] : []),
    { key: "advanced", label: "高级配置", icon: <Code2 size={15} /> },
  ];
  const parsedConfig = parseXrayConfigObject(config);
  const basicSettings = parsedConfig ? readXrayBasicSettings(parsedConfig) : null;
  const accessLogOptions = [...new Set(["", "none", "./access.log", basicSettings?.accessLog || ""])];
  const errorLogOptions = [...new Set(["", "none", "./error.log", basicSettings?.errorLog || ""])];
  const routingConfig = xrayConfigSection(config, "routing");
  const routingRules = Array.isArray(routingConfig.rules) ? routingConfig.rules : [];
  const dnsConfig = xrayConfigSection(config, "dns");
  const dnsServers = Array.isArray(dnsConfig.servers) ? dnsConfig.servers : [];
  const confirmServiceLabel = confirm?.service === "xray" ? "Xray" : "Nginx";
  const confirmTitle = confirm?.action === "remove" ? `卸载 ${confirmServiceLabel}` : `停止 ${confirmServiceLabel}`;
  const confirmDescription = confirm?.action === "remove"
    ? `将从 ${server.name} 卸载 ${confirmServiceLabel}，现有配置和节点可能立即不可用。`
    : `停止 ${confirmServiceLabel} 会中断由该服务承载的连接。`;
  const needsExtraWideDialog = tab === "xray" || tab === "webssh";
  const agentUpgradeAvailable = Boolean(version?.upgrade_available && cleanVersion(version.latest) && !version.latest_error);
  const agentVersionCurrent = Boolean(version && !version.upgrade_available && cleanVersion(version.latest) && !version.latest_error);

  return <Dialog title={server.name} description={`${probe ? "纯探针 · " : ""}${server.domain || server.ip_address || server.ip_address_v6 || "地址待上报"} · ${isConnected(server) ? "Agent 在线" : "Agent 离线"}`} onClose={() => requestDiscardIntent({ kind: "close" })} wide extraWide={needsExtraWideDialog}><div className="service-operation-tabs" role="tablist" aria-label="服务器管理分类">{tabs.map((item) => <button type="button" id={`service-operation-${item.key}`} data-tab-key={item.key} key={item.key} role="tab" tabIndex={tab === item.key ? 0 : -1} aria-selected={tab === item.key} aria-controls={`service-panel-${item.key}`} className={tab === item.key ? "is-active" : ""} disabled={hotMutationWorking && tab !== item.key} onKeyDown={(event) => handleTabKey(event, tabs.map((entry) => entry.key), tab, selectOperationTab)} onClick={() => selectOperationTab(item.key)}>{item.icon}{item.label}</button>)}</div>{error && tab !== "webssh" ? <ErrorState message={error} onRetry={() => tab === "xray" ? requestDiscardIntent({ kind: "reload" }) : void loadStatus()} /> : null}{loading && tab !== "webssh" ? <div className="center-state"><Spinner label="正在读取 Agent 状态" /></div> : null}
    {!loading && tab === "overview" ? probe ? <ProbeOverview server={server} version={version} notify={notify} onRefresh={onChanged} onEditBilling={onEditBilling ? () => onEditBilling(server) : undefined} onUpgrade={onUpgrade} /> : <div id="service-panel-overview" role="tabpanel" aria-labelledby="service-operation-overview" className="service-overview"><div className="service-overview-grid"><InfoTile label="连接状态" value={isConnected(server) ? "在线" : "离线"} detail={server.encrypted ? "加密 WebSocket" : server.connection_mode} icon={<Wifi size={18} />} /><InfoTile label="Agent 版本" value={version?.current || system?.agent_version || "未知"} detail={version?.latest ? `最新 ${version.latest}` : version?.latest_error || "未读取最新版本"} icon={<UploadCloud size={18} />} /><InfoTile label="主机名" value={system?.hostname || server.name} detail={system?.uptime ? `运行 ${Math.floor(Number(system.uptime) / 3600)} 小时` : relativeTime(server.last_heartbeat)} icon={<Server size={18} />} /><InfoTile label="系统负载" value={system?.loadavg?.split(" ").slice(0, 3).join(" / ") || "暂无"} detail={system?.memory?.MemAvailable ? `可用内存 ${system.memory.MemAvailable}` : "Agent 未上报内存"} icon={<Gauge size={18} />} /></div><Surface className="service-address-panel"><h3>连接与流量</h3><dl><div><dt>IPv4</dt><dd>{server.ip_address || "未上报"}</dd></div><div><dt>IPv6</dt><dd>{server.ipv6_enabled ? server.ip_address_v6 || "未上报" : "已关闭"}</dd></div><div><dt>节点域名</dt><dd>{server.domain || "未设置"}</dd></div><div><dt>{portable ? "管理通道" : "Agent 端口"}</dt><dd>{portable ? "加密 WebSocket" : server.listen_port || 23889}</dd></div><div><dt>统计口径</dt><dd>{server.traffic_source === "system" ? "系统网卡" : "Xray 聚合"} / {server.traffic_stats_mode || "both"}</dd></div><div><dt>本期流量</dt><dd>{formatBytes(server.traffic_used)}{server.traffic_limit > 0 ? ` / ${formatBytes(server.traffic_limit)} 展示额度` : ""}</dd></div></dl></Surface><DDNSOverviewPanel status={ddnsStatus} working={working === "ddns-test"} onRetry={() => void triggerDDNS()} />{!server.is_federated && onEditBilling ? <BillingOverviewPanel server={server} onEdit={() => onEditBilling(server)} /> : null}{!server.is_federated ? <AgentAutoUpdateControl server={server} notify={notify} onChanged={onChanged} /> : null}{!server.is_federated && !portable && server.xray_mode === "embedded" ? <ProbeSwitchControl server={server} notify={notify} onChanged={onChanged} /> : null}<div className="dialog-actions"><Button variant="secondary" onClick={() => void loadStatus()}><RefreshCw size={16} />刷新状态</Button>{!server.is_federated ? <Button title={agentUpgradeAvailable ? `升级到 v${cleanVersion(version?.latest)}` : agentVersionCurrent ? "当前已是最新版" : version?.latest_error || "未读取到可用的新版本"} onClick={() => version && onUpgrade(version)} disabled={!isConnected(server) || !agentUpgradeAvailable}><UploadCloud size={16} />{agentUpgradeAvailable ? "升级 Agent" : agentVersionCurrent ? "已是最新版" : "暂不可升级"}</Button> : null}</div></div> : null}
    {!loading && tab === "services" ? <div id="service-panel-services" role="tabpanel" aria-labelledby="service-operation-services" className="service-control-stack">{reusesExistingNginx ? <div className="service-nginx-reuse-notice" role="note"><ShieldCheck size={18} /><span><strong>正在复用系统已有 Nginx</strong><small>Arcway 仅下发独立站点配置并执行预检与安全重载，不安装、不卸载、不覆盖主配置，也不接管服务启停。</small></span></div> : null}<ServiceControlCard name="Xray" state={status?.xray} fallbackVersion={server.xray_version} working={working} embeddedCore allowCoreMaintenance={!server.is_federated} onAction={(action) => action === "stop" ? setConfirm({ service: "xray", action }) : void serviceAction("xray", action)} onRemove={() => {}} />{!portable ? <ServiceControlCard name="Nginx" state={status?.nginx} working={working} externallyManaged={reusesExistingNginx} onAction={(action) => action === "stop" ? setConfirm({ service: "nginx", action }) : void serviceAction("nginx", action)} onRemove={() => setConfirm({ service: "nginx", action: "remove" })} /> : null}</div> : null}
    {!loading && tab === "speedtest" ? <div id="service-panel-speedtest" role="tabpanel" aria-labelledby="service-operation-speedtest"><ServerSpeedtestPanel server={server} notify={notify} /></div> : null}
    {tab === "webssh" ? <div id="service-panel-webssh" role="tabpanel" aria-labelledby="service-operation-webssh">{webSSH ? <Suspense fallback={<WebSSHLoadingShell serverName={server.name} label="正在加载终端" />}><WebSSHPanel key={server.id} serverId={server.id} serverName={server.name} initialStatus={webSSH} onUninstalled={handleWebSSHUninstalled} /></Suspense> : webSSHState === "loading" ? <WebSSHLoadingShell serverName={server.name} label="正在检查 WebSSH 状态" /> : <EmptyState icon={<TerminalSquare size={22} />} title="WebSSH 暂不可用" description="WebSSH 插件未安装、已被卸载或当前账号无权访问此节点终端。" action={<Button variant="secondary" onClick={() => setTab("overview")}>返回概览</Button>} />}</div> : null}
    {!loading && tab === "xray" ? <div id="service-panel-xray" role="tabpanel" aria-labelledby="service-operation-xray" className="xray-settings-shell">
      <div className="xray-settings-tabs" role="tablist" aria-label="Xray 设置分类">{xrayTabs.map((item) => <button type="button" id={`xray-setting-${item.key}`} data-tab-key={item.key} key={item.key} role="tab" tabIndex={xrayTab === item.key ? 0 : -1} aria-selected={xrayTab === item.key} aria-controls={`xray-panel-${item.key}`} className={xrayTab === item.key ? "is-active" : ""} disabled={hotMutationWorking && xrayTab !== item.key} onKeyDown={(event) => handleTabKey(event, xrayTabs.map((entry) => entry.key), xrayTab, selectXrayTab)} onClick={() => selectXrayTab(item.key)}>{item.icon}{item.label}</button>)}</div>
      {xrayTab === "routing" ? <div id="xray-panel-routing" role="tabpanel" aria-labelledby="xray-setting-routing"><XrayRoutingWorkbench serverId={server.id} notify={notify} onChanged={syncHotXrayMutation} onReordered={invalidateXrayConfig} onMutationStateChange={setHotMutationWorking} /></div> : null}
      {xrayTab === "outbounds" ? <div id="xray-panel-outbounds" role="tabpanel" aria-labelledby="xray-setting-outbounds"><XrayResourcesWorkbench serverId={server.id} serverDomain={server.domain} serverIPv4={server.ip_address} serverIPv6={server.ip_address_v6} kind="outbound" notify={notify} onChanged={syncHotXrayMutation} onMutationStateChange={setHotMutationWorking} /></div> : null}
      {xrayTab === "warp" && !server.is_federated ? <div id="xray-panel-warp" role="tabpanel" aria-labelledby="xray-setting-warp"><WarpManagement server={server} notify={notify} configDirty={configDirty} onSaveConfig={saveConfig} onChanged={async () => { await loadConfig(); await onChanged(); }} /></div> : null}
      {xrayTab === "basic" || xrayTab === "dns" || xrayTab === "advanced" ? <div id={`xray-panel-${xrayTab}`} role="tabpanel" aria-labelledby={`xray-setting-${xrayTab}`} className="service-config-panel">
        {!configLoaded ? <EmptyState icon={<Code2 size={23} />} title={working === "config-load" ? "正在读取 Xray 配置" : "暂未读取 Xray 配置"} description="配置直接来自目标服务器。" action={working === "config-load" ? <Spinner label="正在读取" /> : <Button onClick={() => void loadConfig()}><Clipboard size={16} />读取配置</Button>} /> : <>
          <div className="service-config-head xray-settings-toolbar">{configDirty ? <span><small className="is-dirty">存在未保存更改</small></span> : null}<div><Button variant="secondary" onClick={() => requestDiscardIntent({ kind: "reload" })} disabled={Boolean(working)}><RefreshCw size={15} />重新读取</Button><Button variant="secondary" onClick={() => void testConfig()} disabled={Boolean(working) || !config.trim() || Boolean(dnsDraftError)}>{working === "config-test" ? <Spinner label="预检中" /> : <><ShieldCheck size={15} />预检</>}</Button><Button onClick={() => void saveConfig()} disabled={Boolean(working) || !configDirty || Boolean(dnsDraftError)}>{working === "config-save" ? <Spinner label="应用中" /> : <><Check size={15} />保存并应用</>}</Button><Button variant="secondary" title={configDirty ? "请先保存配置" : "重启当前 Xray 服务"} onClick={() => void restartXray()} disabled={Boolean(working) || configDirty}>{working === "config-restart" ? <Spinner label="重启中" /> : <><RotateCw size={15} />重启 Xray</>}</Button></div></div>
          {xrayTab === "basic" ? parsedConfig && basicSettings ? <div className="xray-basic-settings">
            <div className="xray-settings-summary"><div><small>Xray 状态</small><strong>{status?.xray?.running ? "运行中" : "已停止"}</strong></div><div><small>入站</small><strong>{xrayConfigArrayLength(parsedConfig.inbounds)}</strong></div><div><small>出站</small><strong>{xrayConfigArrayLength(parsedConfig.outbounds)}</strong></div><div><small>路由规则</small><strong>{routingRules.length}</strong></div><div><small>DNS 服务器</small><strong>{dnsServers.length}</strong></div></div>
            <details className="xray-settings-group" open><summary><span><strong>常规配置</strong><small>域名解析与路由匹配策略</small></span><ChevronDown size={17} /></summary><div className="xray-setting-list">
              <XraySettingRow title="Freedom 域名策略" description="控制 direct 出站解析域名时使用的 IP 类型"><select aria-label="Freedom 域名策略" value={basicSettings.freedomStrategy} onChange={(event) => updateConfigObject((draft) => setXrayFreedomStrategy(draft, event.target.value))}>{freedomDomainStrategies.map((strategy) => <option value={strategy} key={strategy}>{strategy}</option>)}</select></XraySettingRow>
              <XraySettingRow title="路由域名策略" description="决定路由匹配过程中何时解析域名"><select aria-label="路由域名策略" value={basicSettings.routingStrategy} onChange={(event) => updateConfigObject((draft) => setXrayRoutingStrategy(draft, event.target.value))}>{routingDomainStrategies.map((strategy) => <option value={strategy} key={strategy}>{strategy}</option>)}</select></XraySettingRow>
            </div></details>
            <details className="xray-settings-group"><summary><span><strong>流量统计</strong><small>Arcway 系统托管</small></span><ChevronDown size={17} /></summary><div className="xray-setting-list">
              <XraySettingRow title="入站上传统计" description="用于节点与用户流量核算"><Toggle checked={basicSettings.statsInboundUplink} disabled onChange={() => {}} label="入站上传统计" /></XraySettingRow>
              <XraySettingRow title="入站下载统计" description="用于节点与用户流量核算"><Toggle checked={basicSettings.statsInboundDownlink} disabled onChange={() => {}} label="入站下载统计" /></XraySettingRow>
              <XraySettingRow title="出站上传统计" description="由 Agent 根据统计口径维护"><Toggle checked={basicSettings.statsOutboundUplink} disabled onChange={() => {}} label="出站上传统计" /></XraySettingRow>
              <XraySettingRow title="出站下载统计" description="由 Agent 根据统计口径维护"><Toggle checked={basicSettings.statsOutboundDownlink} disabled onChange={() => {}} label="出站下载统计" /></XraySettingRow>
            </div></details>
            <details className="xray-settings-group"><summary><span><strong>日志</strong><small>级别、输出与隐私设置</small></span><ChevronDown size={17} /></summary><div className="xray-setting-list">
              <XraySettingRow title="日志级别"><select aria-label="Xray 日志级别" value={basicSettings.logLevel} onChange={(event) => updateConfigObject((draft) => setXrayLog(draft, "loglevel", event.target.value))}><option value="none">关闭日志</option><option value="debug">Debug</option><option value="info">Info</option><option value="warning">Warning</option><option value="error">Error</option></select></XraySettingRow>
              <XraySettingRow title="访问日志"><select aria-label="Xray 访问日志" value={basicSettings.accessLog} onChange={(event) => updateConfigObject((draft) => setXrayLog(draft, "access", event.target.value))}>{accessLogOptions.map((value) => <option value={value} key={value || "empty"}>{value || "使用 Xray 默认值"}</option>)}</select></XraySettingRow>
              <XraySettingRow title="错误日志"><select aria-label="Xray 错误日志" value={basicSettings.errorLog} onChange={(event) => updateConfigObject((draft) => setXrayLog(draft, "error", event.target.value))}>{errorLogOptions.map((value) => <option value={value} key={value || "empty"}>{value || "使用 Xray 默认值"}</option>)}</select></XraySettingRow>
              <XraySettingRow title="地址脱敏"><select aria-label="Xray 地址脱敏" value={basicSettings.maskAddress} onChange={(event) => updateConfigObject((draft) => setXrayLog(draft, "maskAddress", event.target.value))}><option value="">关闭</option><option value="quarter">隐藏四分之一</option><option value="half">隐藏一半</option><option value="full">完全隐藏</option></select></XraySettingRow>
              <XraySettingRow title="DNS 查询日志" description="将 Xray DNS 查询写入日志"><Toggle checked={basicSettings.dnsLog} onChange={(enabled) => updateConfigObject((draft) => setXrayLog(draft, "dnsLog", enabled))} label="DNS 查询日志" /></XraySettingRow>
            </div></details>
            <details className="xray-settings-group"><summary><span><strong>基础路由</strong><small>常用规则快捷设置</small></span><ChevronDown size={17} /></summary><div className="xray-setting-list">
              <XraySettingRow title="屏蔽 BitTorrent" description={`通过 ${basicSettings.blockOutboundTag} 出站拒绝 BitTorrent 流量`}><Toggle checked={basicSettings.torrentBlocked} onChange={(enabled) => updateConfigObject((draft) => setXrayTorrentBlocked(draft, enabled))} label="屏蔽 BitTorrent" /></XraySettingRow>
              <XrayTagPicker label="阻止 IP" description="匹配后交给黑洞出站" ariaLabel="添加阻止 IP 规则" values={basicSettings.blockedIPs} options={xrayIPPresets} onChange={(values) => updateConfigObject((draft) => setXrayBasicRule(draft, "blockedIPs", values))} />
              <XrayTagPicker label="阻止域名" description="广告与内容分类可直接选择" ariaLabel="添加阻止域名规则" values={basicSettings.blockedDomains} options={xrayBlockedDomainPresets} onChange={(values) => updateConfigObject((draft) => setXrayBasicRule(draft, "blockedDomains", values))} />
              <XrayTagPicker label="直接连接 IP" description="匹配后使用 direct 出站" ariaLabel="添加直连 IP 规则" values={basicSettings.directIPs} options={xrayIPPresets} onChange={(values) => updateConfigObject((draft) => setXrayBasicRule(draft, "directIPs", values))} />
              <XrayTagPicker label="直接连接域名" description="匹配后使用 direct 出站" ariaLabel="添加直连域名规则" values={basicSettings.directDomains} options={xrayDirectDomainPresets} onChange={(values) => updateConfigObject((draft) => setXrayBasicRule(draft, "directDomains", values))} />
              <XrayTagPicker label="强制 IPv4" description="自动使用 freedom / UseIPv4 出站" ariaLabel="添加强制 IPv4 域名规则" values={basicSettings.ipv4Domains} options={xrayServicePresets} onChange={(values) => updateConfigObject((draft) => setXrayBasicRule(draft, "ipv4Domains", values))} />
              {basicSettings.warpAvailable ? <XrayTagPicker label="WARP 路由" description="匹配后使用 warp 出站" ariaLabel="添加 WARP 域名规则" values={basicSettings.warpDomains} options={xrayServicePresets} onChange={(values) => updateConfigObject((draft) => setXrayBasicRule(draft, "warpDomains", values))} /> : null}
              {basicSettings.warpIPv4Available ? <XrayTagPicker label="WARP IPv4 路由" description="匹配后使用 warp-v4 出站" ariaLabel="添加 WARP IPv4 域名规则" values={basicSettings.warpIPv4Domains} options={xrayServicePresets} onChange={(values) => updateConfigObject((draft) => setXrayBasicRule(draft, "warpIPv4Domains", values))} /> : null}
              {basicSettings.warpIPv6Available ? <XrayTagPicker label="WARP IPv6 路由" description="匹配后使用 warp-v6 出站" ariaLabel="添加 WARP IPv6 域名规则" values={basicSettings.warpIPv6Domains} options={xrayServicePresets} onChange={(values) => updateConfigObject((draft) => setXrayBasicRule(draft, "warpIPv6Domains", values))} /> : null}
              {!server.is_federated && !basicSettings.warpAvailable && !basicSettings.warpIPv4Available && !basicSettings.warpIPv6Available ? <XraySettingRow title="WARP 路由" description="未配置 WARP 出站（原生 WireGuard 核心协议出站，无需在系统安装客户端）"><Button aria-label="管理 WARP" variant="secondary" onClick={() => selectXrayTab("warp")}><Cloud size={15} />配置 WARP</Button></XraySettingRow> : null}
            </div></details>
            <details className="xray-settings-group"><summary><span><strong>恢复默认</strong><small>仅恢复本页基础项</small></span><ChevronDown size={17} /></summary><div className="xray-reset-panel"><TriangleAlert size={18} /><span><strong>恢复 Arcway 基础默认值</strong><small>数据库入站、DNS、自定义复杂路由和其他出站保持不变。</small></span><Button variant="secondary" onClick={() => setResetBasicConfirm(true)}>恢复基础默认值</Button></div></details>
          </div> : <ErrorState message="当前配置不是有效的 JSON 对象，请在高级配置中修正" /> : null}
          {xrayTab === "dns" ? <XrayDNSSettings config={parsedConfig} updateConfigObject={updateConfigObject} dnsDraft={dnsDraft} dnsDraftError={dnsDraftError} onDNSDraftChange={updateDNS} onEnterJSONMode={() => { setDNSDraft(JSON.stringify(xrayConfigSection(config, "dns"), null, 2)); setDNSDraftError(""); }} /> : null}
          {xrayTab === "advanced" ? <textarea className="service-code-editor" aria-label="Xray 配置 JSON" spellCheck={false} value={config} onChange={(event) => { setConfig(event.target.value); setConfigDirty(true); }} /> : null}
        </>}
      </div> : null}
    </div> : null}
    {!loading && tab === "sharing" ? <div id="service-panel-sharing" role="tabpanel" aria-labelledby="service-operation-sharing" className="service-sharing"><form onSubmit={createShare} className="service-share-create"><Field label="令牌备注"><input required value={shareLabel} onChange={(event) => setShareLabel(event.target.value)} placeholder="提供给分控制端 A" /></Field><Button type="submit" disabled={working === "share-create"}>{working === "share-create" ? <Spinner label="生成中" /> : <><FileKey2 size={16} />生成分享令牌</>}</Button></form>{newShareToken ? <div className="credential-warning"><KeyRound size={19} /><span><strong>仅显示一次</strong><code>{newShareToken}</code></span><IconButton label="复制新分享令牌" onClick={() => navigator.clipboard.writeText(newShareToken).then(() => notify("分享令牌已复制")).catch(() => notify("复制失败", "error"))}><Copy size={17} /></IconButton></div> : null}<div className="service-share-list">{shares.length ? shares.map((share) => <div key={share.id}><span><strong>{share.label || `令牌 #${share.id}`}</strong><small>{share.revoked_at ? `已于 ${share.revoked_at} 吊销` : `创建于 ${share.created_at}`}</small></span><Badge tone={share.revoked_at ? "neutral" : "good"}>{share.revoked_at ? "已吊销" : "有效"}</Badge>{!share.revoked_at ? <IconButton label={`吊销 ${share.label || share.id}`} onClick={() => void revokeShare(share.id)} disabled={working === `share-${share.id}`}><Trash2 size={16} /></IconButton> : null}</div>) : <EmptyState icon={<FileKey2 size={22} />} title="暂无分享令牌" description="生成后可在其他 Arcway 控制端接入这台服务器" />}</div></div> : null}
    {confirm ? <ConfirmDialog title={confirmTitle} description={confirmDescription} confirmLabel={confirm.action === "remove" ? "确认卸载" : "确认停止"} working={Boolean(working)} onCancel={() => !working && setConfirm(null)} onConfirm={() => void serviceAction(confirm.service, confirm.action)} /> : null}
    {resetBasicConfirm ? <ConfirmDialog title="恢复 Xray 基础默认值" description="只恢复常规策略、统计、日志和本页快捷路由；数据库入站、DNS、自定义复杂路由及其他出站不会改变。恢复后仍需保存并应用。" confirmLabel="确认恢复" working={false} onCancel={() => setResetBasicConfirm(false)} onConfirm={() => { updateConfigObject((draft) => applyXrayBasicDefaults(draft)); setResetBasicConfirm(false); }} /> : null}
    {discardIntent ? <ConfirmDialog title="丢弃未保存的 Xray 配置" description="当前修改尚未写入 Agent。继续后将恢复最近一次保存的配置。" confirmLabel="丢弃修改" working={false} onCancel={() => setDiscardIntent(null)} onConfirm={() => performDiscardIntent(discardIntent)} /> : null}
    {terminal ? <RemoteServiceTerminalDialog terminal={terminal} onClose={() => !terminal.running && setTerminal(null)} /> : null}
  </Dialog>;
}

type XrayEditorMode = "create" | "view" | "edit";

function defaultXrayResource(kind: XrayResourceKind): XrayResource {
  if (kind === "inbound") {
    return { tag: "", listen: "0.0.0.0", port: 1080, protocol: "socks", settings: { auth: "noauth", udp: true } };
  }
  return { tag: "", protocol: "freedom", settings: {} };
}

function XrayResourcesWorkbench({ serverId, serverDomain = "", serverIPv4 = "", serverIPv6 = "", nginxMode = "managed", kind, notify, onChanged, onMutationStateChange }: { serverId: number; serverDomain?: string; serverIPv4?: string; serverIPv6?: string; nginxMode?: NginxMode; kind: XrayResourceKind; notify: Notify; onChanged: () => Promise<void>; onMutationStateChange: (working: boolean) => void }) {
  const plural = kind === "inbound" ? "inbounds" : "outbounds";
  const label = kind === "inbound" ? "入站" : "出站";
  const endpoint = `/api/admin/remote/${plural}?server_id=${serverId}`;
  const [items, setItems] = useState<XrayResource[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [editor, setEditor] = useState<{ mode: XrayEditorMode; original?: XrayResource } | null>(null);
  const [tag, setTag] = useState("");
  const [protocol, setProtocol] = useState("");
  const [listen, setListen] = useState("");
  const [port, setPort] = useState("");
  const [jsonDraft, setJsonDraft] = useState("");
  const [outboundEditorTab, setOutboundEditorTab] = useState<OutboundEditorTab>("basics");
  const [outboundFields, setOutboundFields] = useState<OutboundEditorFields>(() => outboundEditorDefaults());
  const [outboundURIDraft, setOutboundURIDraft] = useState("");
  const [outboundURIMessage, setOutboundURIMessage] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [creationPreset, setCreationPreset] = useState<InboundCreationPreset>("advanced");
  const [secureDraft, setSecureDraft] = useState<SecureInboundDraft>(() => newSecureInboundDraft());
  const [trojanDraft, setTrojanDraft] = useState<TrojanInboundDraft>(() => newTrojanInboundDraft());
  const [wireGuardDraft, setWireGuardDraft] = useState<WireGuardInboundDraft>(() => newWireGuardInboundDraft());
  const [wireGuardCreated, setWireGuardCreated] = useState<WireGuardCreatedState | null>(null);
  const [certificates, setCertificates] = useState<ManagedCertificateOption[]>([]);
  const [certificatesLoading, setCertificatesLoading] = useState(false);
  const [certificatesError, setCertificatesError] = useState("");
  const [examples, setExamples] = useState<XrayProtocolCombination[]>([]);
  const [examplesLoading, setExamplesLoading] = useState(false);
  const [examplesError, setExamplesError] = useState("");
  const [realityDomains, setRealityDomains] = useState<RealityDomainProbe[]>([]);
  const [domainsLoading, setDomainsLoading] = useState(false);
  const [domainsError, setDomainsError] = useState("");
  const [keyWorking, setKeyWorking] = useState<"reality" | "encryption" | "">("");
  const [trojanKeyWorking, setTrojanKeyWorking] = useState(false);
  const [wireGuardKeyWorking, setWireGuardKeyWorking] = useState(false);
  const wireGuardKeyGeneration = useRef(0);
  const [editorError, setEditorError] = useState("");
  const [working, setWorking] = useState(false);
  const [deleting, setDeleting] = useState<XrayResource | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setListError("");
    try {
      const result = assertSuccess(await api.get<XrayResourceListResponse>(endpoint), `${label}列表加载失败`);
      setItems(result[plural] ?? []);
    } catch (reason) {
      setListError(messageFrom(reason, `${label}列表加载失败`));
    } finally {
      setLoading(false);
    }
  }, [endpoint, label, plural]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => () => { wireGuardKeyGeneration.current += 1; }, []);

  const loadExamples = useCallback(async () => {
    setExamplesLoading(true);
    setExamplesError("");
    try {
      const result = assertSuccess(await api.get<XrayExamplesResponse>("/api/admin/xray-examples"), "读取 Xray 协议模板失败");
      setExamples(result.combinations ?? []);
    } catch (reason) {
      setExamplesError(messageFrom(reason, "协议模板暂不可用"));
    } finally {
      setExamplesLoading(false);
    }
  }, []);

  const loadRealityDomains = useCallback(async () => {
    setDomainsLoading(true);
    setDomainsError("");
    try {
      const result = assertSuccess(await api.get<RealityDomainsResponse>(`/api/admin/remote/reality-domains?server_id=${serverId}`), "探测 Reality 域名失败");
      const candidates = result.domains ?? [];
      setRealityDomains(candidates);
    } catch (reason) {
      setDomainsError(messageFrom(reason, "域名探测暂不可用，可手动填写"));
    } finally {
      setDomainsLoading(false);
    }
  }, [serverId]);

  const loadCertificates = useCallback(async () => {
    setCertificatesLoading(true);
    setCertificatesError("");
    try {
      const result = assertSuccess(await api.get<ValidCertificatesResponse>("/api/admin/certificates/valid"), "读取托管证书失败");
      const available = (result.certificates ?? []).filter((certificate) => {
        const owner = Number(certificate.remote_server_id) || 0;
        return owner === 0 || owner === serverId;
      });
      setCertificates(available);
      const matchingCertificate = findBestMatchingCertificate(available, serverDomain, serverId)?.certificate;
      const initialCertId = matchingCertificate ? String(matchingCertificate.id) : "";
      setTrojanDraft((current) => current.certificateId || available.length === 0
        ? current
        : { ...current, certificateId: initialCertId });
      setSecureDraft((current) => current.certificateId || available.length === 0
        ? current
        : { ...current, certificateId: initialCertId });
    } catch (reason) {
      setCertificatesError(messageFrom(reason, "托管证书暂不可用"));
    } finally {
      setCertificatesLoading(false);
    }
  }, [serverDomain, serverId]);

  const generateRealityKeys = useCallback(async () => {
    setKeyWorking("reality");
    setEditorError("");
    try {
      const result = assertSuccess(await api.post<X25519Response>("/api/admin/xray/generate-x25519"), "生成 Reality 密钥失败");
      if (!result.privateKey || !result.publicKey) throw new Error("服务端未返回完整的 X25519 密钥对");
      setSecureDraft((current) => ({ ...current, privateKey: result.privateKey ?? "", publicKey: result.publicKey ?? "" }));
    } catch (reason) {
      setEditorError(messageFrom(reason, "生成 Reality 密钥失败"));
    } finally {
      setKeyWorking("");
    }
  }, []);

  const generateTrojanRealityKeys = useCallback(async () => {
    setTrojanKeyWorking(true);
    setEditorError("");
    try {
      const result = assertSuccess(await api.post<X25519Response>("/api/admin/xray/generate-x25519"), "生成 Trojan Reality 密钥失败");
      if (!result.privateKey || !result.publicKey) throw new Error("服务端未返回完整的 X25519 密钥对");
      setTrojanDraft((current) => ({ ...current, privateKey: result.privateKey ?? "", publicKey: result.publicKey ?? "" }));
    } catch (reason) {
      setEditorError(messageFrom(reason, "生成 Trojan Reality 密钥失败"));
    } finally {
      setTrojanKeyWorking(false);
    }
  }, []);

  const generateWireGuardKeys = useCallback(async () => {
    const generation = ++wireGuardKeyGeneration.current;
    setWireGuardKeyWorking(true);
    setEditorError("");
    try {
      const [serverPair, clientPair] = await Promise.all([
        generateWireGuardKeyPair(),
        generateWireGuardKeyPair(),
      ]);
      if (!serverPair.privateKey || !serverPair.publicKey || !clientPair.privateKey || !clientPair.publicKey) {
        throw new Error("浏览器未生成两组完整的 WireGuard 密钥对");
      }
      if (wireGuardKeyGeneration.current !== generation) return;
      setWireGuardDraft((current) => ({
        ...current,
        serverPrivateKey: serverPair.privateKey,
        serverPublicKey: serverPair.publicKey,
        clientPrivateKey: clientPair.privateKey,
        clientPublicKey: clientPair.publicKey,
      }));
    } catch (reason) {
      if (wireGuardKeyGeneration.current === generation) {
        setEditorError(messageFrom(reason, "生成 WireGuard 密钥失败"));
      }
    } finally {
      if (wireGuardKeyGeneration.current === generation) setWireGuardKeyWorking(false);
    }
  }, []);

  const generateVlessEncryption = useCallback(async () => {
    setKeyWorking("encryption");
    setEditorError("");
    try {
      const result = assertSuccess(await api.post<VlessEncryptionResponse>("/api/admin/xray/generate-keys", {
        type: "mlkem768x25519plus",
        encryptionType: "x25519",
        appearance: "native",
        ticketLifetime: "600s",
        padding: "0rtt",
      }), "生成 VLESS 增强加密密钥失败");
      if (!result.decryptionConfig || !result.encryption) throw new Error("服务端未返回完整的 VLESS 增强加密参数");
      setSecureDraft((current) => ({ ...current, decryptionConfig: result.decryptionConfig ?? "", encryption: result.encryption ?? "" }));
    } catch (reason) {
      setEditorError(messageFrom(reason, "生成 VLESS 增强加密密钥失败"));
    } finally {
      setKeyWorking("");
    }
  }, []);

  const openEditor = (mode: XrayEditorMode, resource?: XrayResource) => {
    wireGuardKeyGeneration.current += 1;
    setWireGuardKeyWorking(false);
    const value = cleanXrayResource(resource ?? defaultXrayResource(kind));
    setEditor({ mode, original: resource });
    const secureCreate = kind === "inbound" && mode === "create";
    setCreationPreset(secureCreate ? "reality" : "advanced");
    setSecureDraft(newSecureInboundDraft());
    setTrojanDraft(newTrojanInboundDraft(serverDomain));
    setWireGuardDraft(newWireGuardInboundDraft());
    setWireGuardCreated(null);
    setTag(secureCreate ? "vless-reality" : xrayResourceTag(value));
    setProtocol(secureCreate ? "vless" : kind === "outbound" ? xrayResourceProtocol(value).toLowerCase() : xrayResourceProtocol(value));
    setListen(secureCreate ? "0.0.0.0" : typeof value.listen === "string" ? value.listen : "");
    setPort(secureCreate ? "443" : typeof value.port === "number" || typeof value.port === "string" ? String(value.port) : "");
    setJsonDraft(JSON.stringify(value, null, 2));
    setOutboundEditorTab("basics");
    setOutboundFields(kind === "outbound" ? outboundEditorFieldsFrom(value) : outboundEditorDefaults());
    setOutboundURIDraft("");
    setOutboundURIMessage(null);
    setEditorError("");
    setExamplesError("");
    setDomainsError("");
    setCertificatesError("");
    if (secureCreate) {
      void loadExamples();
      void loadRealityDomains();
      void generateRealityKeys();
    }
  };

  const selectCreationPreset = (preset: InboundCreationPreset) => {
    if (preset !== "wireguard") {
      wireGuardKeyGeneration.current += 1;
      setWireGuardKeyWorking(false);
    }
    setCreationPreset(preset);
    setEditorError("");
    setWireGuardCreated(null);
    if (preset === "advanced") {
      const value = defaultXrayResource("inbound");
      setTag(xrayResourceTag(value));
      setProtocol(xrayResourceProtocol(value));
      setListen(String(value.listen ?? ""));
      setPort(String(value.port ?? ""));
      setJsonDraft(JSON.stringify(value, null, 2));
      return;
    }
    const generatedTags = new Set(["vless-reality", "vless-wss", "vless-tcp", "wireguard-in", "trojan-in"]);
    if (preset === "wireguard") {
      setTag((current) => !current || generatedTags.has(current) ? "wireguard-in" : current);
      setProtocol("wireguard");
      setListen("0.0.0.0");
      setPort("51820");
      if (!validWireGuardKey(wireGuardDraft.serverPrivateKey) || !validWireGuardKey(wireGuardDraft.clientPrivateKey)) {
        void generateWireGuardKeys();
      }
      return;
    }
    if (preset === "trojan") {
      setTag((current) => !current || generatedTags.has(current) ? "trojan-in" : current);
      setProtocol("trojan");
      setListen(trojanDraft.combination === "ws-tls" ? "127.0.0.1" : "0.0.0.0");
      setPort(trojanDraft.combination === "tcp-tls" || trojanDraft.combination === "grpc-tls" ? "8443" : "443");
      setTrojanDraft((current) => ({ ...current, domain: current.domain || serverDomain.trim().toLowerCase() }));
      if (trojanDraft.combination === "tcp-tls" || trojanDraft.combination === "grpc-tls" || trojanDraft.combination === "ws-tls") void loadCertificates();
      return;
    }
    setTag((current) => !current || generatedTags.has(current) ? `vless-${preset}` : current);
    setProtocol("vless");
    setListen(preset === "wss" ? "127.0.0.1" : "0.0.0.0");
    setPort("443");
    if (preset === "wss") {
      setSecureDraft((current) => ({ ...current, domain: current.domain || serverDomain.trim().toLowerCase() }));
      void loadCertificates();
    }
    if (preset === "reality") {
      if (creationPreset !== "reality") setSecureDraft((current) => ({ ...current, domain: "" }));
      void loadRealityDomains();
      if (!secureDraft.privateKey || !secureDraft.publicKey) void generateRealityKeys();
    }
  };

  const selectTrojanCombination = (combination: TrojanCombination) => {
    setEditorError("");
    setTrojanDraft((current) => ({
      ...current,
      combination,
      domain: combination === "tcp-reality" ? "" : current.domain || serverDomain.trim().toLowerCase(),
    }));
    setListen(combination === "ws-tls" ? "127.0.0.1" : "0.0.0.0");
    setPort(combination === "tcp-tls" || combination === "grpc-tls" ? "8443" : "443");
    if (combination === "tcp-tls" || combination === "grpc-tls" || combination === "ws-tls") void loadCertificates();
    if (combination === "tcp-reality") {
      void loadRealityDomains();
      if (!trojanDraft.privateKey || !trojanDraft.publicKey) void generateTrojanRealityKeys();
    }
  };

  const closeEditor = () => {
    if (working) return;
    wireGuardKeyGeneration.current += 1;
    setWireGuardKeyWorking(false);
    setEditor(null);
    setEditorError("");
    setWireGuardCreated(null);
    setWireGuardDraft(newWireGuardInboundDraft());
  };

  const copyGenerated = async (value: string, copyLabel: string) => {
    try {
      await navigator.clipboard.writeText(value);
      notify(`${copyLabel}已复制`);
    } catch {
      notify("复制失败，请手动选择", "error");
    }
  };

  const matchingExample = useMemo(() => {
    if (creationPreset !== "reality" && creationPreset !== "wss") return undefined;
    return examples.find((item) => {
      const signature = `${item.dir_name} ${item.transport} ${item.security}`.toLowerCase();
      if (!item.has_config || item.protocol.toLowerCase() !== "vless") return false;
      return creationPreset === "reality"
        ? signature.includes("reality")
        : (signature.includes("ws") || signature.includes("websocket")) && (signature.includes("tls") || signature.includes("nginx") || signature.includes("caddy"));
    });
  }, [creationPreset, examples]);

  const wireGuardFields = useMemo<WireGuardInboundFields>(() => ({ ...wireGuardDraft, tag, port }), [port, tag, wireGuardDraft]);
  const trojanFields = useMemo<TrojanInboundFields>(() => ({ ...trojanDraft, tag, port }), [port, tag, trojanDraft]);
  const wireGuardEndpoint = serverDomain.trim() || serverIPv4.trim() || serverIPv6.trim();
  const wireGuardEndpointDisplay = wireGuardEndpoint.includes(":") && !wireGuardEndpoint.startsWith("[") ? `[${wireGuardEndpoint}]` : wireGuardEndpoint;
  const setOutboundField = <K extends keyof OutboundEditorFields>(key: K, value: OutboundEditorFields[K]) => {
    setOutboundFields((current) => ({ ...current, [key]: value }));
  };
  const applyOutboundShareURI = (raw: string) => {
    const parsed = parseOutboundShareURI(raw);
    if (!parsed.ok) {
      setOutboundURIMessage({ tone: "bad", text: parsed.error });
      return;
    }
    const { protocol: nextProtocol, suggestedTag, fields, remark } = parsed.value;
    const nextTag = tag.trim() || suggestedTag;
    const nextFields: OutboundEditorFields = {
      ...outboundEditorDefaults(nextProtocol),
      ...fields,
      protocol: nextProtocol,
      tag: nextTag,
      sendThrough: outboundFields.sendThrough,
    };
    setProtocol(nextProtocol);
    setTag(nextTag);
    setOutboundFields(nextFields);
    setOutboundEditorTab("basics");
    try {
      setJsonDraft(JSON.stringify(buildOutboundFromEditor(nextFields, "{}"), null, 2));
    } catch {
      // Keep draft as-is if optional validation fails before user fills remaining fields.
    }
    setEditorError("");
    const endpoint = fields.address && fields.port ? `${fields.address}:${fields.port}` : fields.address || "";
    setOutboundURIMessage({
      tone: "good",
      text: `已导入 ${nextProtocol}${endpoint ? ` · ${endpoint}` : ""}${remark ? `（${remark}）` : ""}`,
    });
  };
  const selectOutboundProtocol = (next: string) => {
    setProtocol(next);
    setOutboundFields((current) => ({
      ...current,
      protocol: next,
      network: next === "dns" && current.protocol !== "dns"
        ? "tcp"
        : current.protocol === "dns" && next !== "dns"
          ? "tcp"
          : current.network,
      encryption: next === "vmess" && current.protocol !== "vmess"
        ? "auto"
        : next === "vless" && current.protocol !== "vless"
          ? "none"
          : current.encryption,
    }));
  };

  // Advanced JSON is authoritative for shapes the basics form does not
  // model, so whenever it parses, re-derive the basics fields from it.
  // That is what makes a JSON-written outbound (any protocol) show up
  // recognized when switching back to 基础设置.
  const syncOutboundFromJSON = (text: string) => {
    try {
      const candidate = JSON.parse(text) as unknown;
      if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return;
      const resource = cleanXrayResource(candidate as XrayResource);
      setTag(xrayResourceTag(resource));
      setProtocol(xrayResourceProtocol(resource).toLowerCase());
      setOutboundFields(outboundEditorFieldsFrom(resource));
    } catch {
      // Incomplete JSON while typing: keep the last recognized fields.
    }
  };
  const selectOutboundTab = (tab: OutboundEditorTab) => {
    if (tab === outboundEditorTab) return;
    if (tab === "basics") {
      syncOutboundFromJSON(jsonDraft);
    } else {
      try {
        setJsonDraft(JSON.stringify(buildOutboundFromEditor({ ...outboundFields, tag, protocol }, jsonDraft), null, 2));
      } catch {
        // Basics are incomplete; show the JSON as-is rather than blocking.
      }
    }
    setOutboundEditorTab(tab);
  };
  const syncInboundFromJSON = (text: string) => {
    // Field-level diff against the previous draft: only values that
    // actually changed inside the JSON overwrite the top fields, so an
    // edit made in the top fields is not clobbered by stale JSON.
    try {
      const candidate = JSON.parse(text) as unknown;
      if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return;
      const resource = cleanXrayResource(candidate as XrayResource);
      let previous: XrayResource = {};
      try {
        const parsedPrevious = JSON.parse(jsonDraft) as unknown;
        if (parsedPrevious && typeof parsedPrevious === "object" && !Array.isArray(parsedPrevious)) previous = cleanXrayResource(parsedPrevious as XrayResource);
      } catch { /* previous draft was incomplete */ }
      if (xrayResourceTag(resource) !== xrayResourceTag(previous)) setTag(xrayResourceTag(resource));
      if (xrayResourceProtocol(resource) !== xrayResourceProtocol(previous)) setProtocol(xrayResourceProtocol(resource));
      const listen = typeof resource.listen === "string" ? resource.listen : "";
      const previousListen = typeof previous.listen === "string" ? previous.listen : "";
      if (listen !== previousListen) setListen(listen);
      const port = typeof resource.port === "number" || typeof resource.port === "string" ? String(resource.port) : "";
      const previousPort = typeof previous.port === "number" || typeof previous.port === "string" ? String(previous.port) : "";
      if (port !== previousPort) setPort(port);
    } catch {
      // Incomplete JSON while typing: keep the last recognized fields.
    }
  };

  const securePreview = useMemo(() => {
    if (kind !== "inbound" || editor?.mode !== "create" || creationPreset === "advanced") return "";
    try {
      const resource = creationPreset === "wireguard"
        ? buildWireGuardInbound(wireGuardFields)
        : creationPreset === "trojan"
          ? buildTrojanInbound(trojanFields)
          : buildSecureInbound(creationPreset, { tag, port }, secureDraft);
      return JSON.stringify(resource, null, 2);
    } catch {
      return "";
    }
  }, [creationPreset, editor?.mode, kind, port, secureDraft, tag, trojanFields, wireGuardFields]);

  const parseDraft = (): XrayResource => {
    if (kind === "inbound" && editor?.mode === "create" && creationPreset !== "advanced") {
      if (creationPreset === "wireguard") return buildWireGuardInbound(wireGuardFields);
      if (creationPreset === "trojan") return buildTrojanInbound(trojanFields);
      return buildSecureInbound(creationPreset, { tag, port }, secureDraft);
    }
    if (kind === "outbound" && outboundEditorTab === "basics") {
      return buildOutboundFromEditor({ ...outboundFields, tag, protocol }, jsonDraft);
    }
    const parsed = JSON.parse(jsonDraft) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(`${label}配置必须是 JSON 对象`);
    const resource = cleanXrayResource(parsed as XrayResource);
    const normalizedTag = tag.trim();
    const normalizedProtocol = protocol.trim();
    if (!normalizedTag) throw new Error("Tag 不能为空");
    if (!normalizedProtocol) throw new Error("协议不能为空");
    if (kind === "inbound" && editor?.mode === "create" && normalizedProtocol.toLowerCase() === "snell") throw new Error("Snell 当前不在支持范围内");
    resource.tag = normalizedTag;
    resource.protocol = normalizedProtocol;
    if (kind === "inbound") {
      const parsedPort = Number(port);
      if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) throw new Error("监听端口必须在 1 到 65535 之间");
      resource.port = parsedPort;
      if (listen.trim()) resource.listen = listen.trim();
      else delete resource.listen;
    }
    return resource;
  };

  const inboundPortProtocol = useMemo(() => {
    if (kind !== "inbound" || !editor || editor.mode === "view") return "";
    if (editor.mode === "create" && creationPreset !== "advanced") {
      if (creationPreset === "wireguard") return "wireguard";
      if (creationPreset === "trojan") return trojanDraft.combination === "ws-tls" ? "trojan-wss" : "trojan";
      if (creationPreset === "wss") return "vless-wss";
      return "vless";
    }
    return protocol.trim();
  }, [creationPreset, editor, kind, protocol, trojanDraft.combination]);

  const inboundPortNetwork = useMemo(() => {
    if (!inboundPortProtocol && kind === "inbound") {
      try {
        const parsed = JSON.parse(jsonDraft) as { settings?: { network?: unknown } };
        if (typeof parsed?.settings?.network === "string" && parsed.settings.network.trim()) {
          return parsed.settings.network.trim();
        }
      } catch {
        // Ignore transient invalid JSON while editing raw mode.
      }
    }
    return portCheckNetworkForProtocol(inboundPortProtocol);
  }, [inboundPortProtocol, jsonDraft, kind]);

  const inboundPortIgnoreTag = editor?.mode === "edit" && editor.original ? xrayResourceTag(editor.original) : "";
  const inboundPortCheckURL = kind === "inbound" && editor && editor.mode !== "view" && port.trim()
    ? `/api/admin/remote/port-check?server_id=${serverId}&port=${encodeURIComponent(port.trim())}&protocol=${encodeURIComponent(inboundPortProtocol)}&network=${encodeURIComponent(inboundPortNetwork)}${inboundPortIgnoreTag ? `&ignore_tag=${encodeURIComponent(inboundPortIgnoreTag)}` : ""}`
    : null;
  const inboundPortCheck = useDebouncedPortCheck({
    enabled: kind === "inbound" && Boolean(editor && editor.mode !== "view"),
    url: inboundPortCheckURL,
    port,
  });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editor || editor.mode === "view") return;
    if (kind === "inbound" && isPortCheckBlocking(inboundPortCheck)) {
      setEditorError(inboundPortCheck.message || "该监听端口不可用");
      return;
    }
    setEditorError("");
    let resource: XrayResource;
    let generatedWireGuardClientConfig = "";
    try {
      resource = parseDraft();
      if (kind === "inbound" && editor.mode === "create" && creationPreset === "wireguard") {
        generatedWireGuardClientConfig = buildWireGuardClientConfig(wireGuardFields, wireGuardEndpoint);
      }
      if (editor.mode === "create" && items.some((item) => xrayResourceTag(item) === xrayResourceTag(resource))) {
        throw new Error(`Tag “${xrayResourceTag(resource)}” 已存在，请使用唯一 Tag`);
      }
    } catch (reason) {
      setEditorError(messageFrom(reason, `${label}配置格式错误`));
      return;
    }

    setWorking(true);
    onMutationStateChange(true);
    try {
      if (editor.mode === "edit" && editor.original) {
        const original = cleanXrayResource(editor.original);
        const originalTag = xrayResourceTag(original);
        if (!originalTag) throw new Error("该配置没有可操作的原始 Tag");
        assertSuccess(await api.post<ActionResponse>(endpoint, { action: "remove", tag: originalTag }), `删除旧${label}失败`);
        try {
          assertSuccess(await api.post<ActionResponse>(endpoint, { action: "add", [kind]: resource }), `添加新${label}失败`);
        } catch (reason) {
          try {
            assertSuccess(await api.post<ActionResponse>(endpoint, { action: "add", [kind]: original }), `回滚旧${label}失败`);
            throw new Error(`${messageFrom(reason, `添加新${label}失败`)}；旧配置已自动恢复`);
          } catch (rollbackReason) {
            if (rollbackReason instanceof Error && rollbackReason.message.endsWith("旧配置已自动恢复")) throw rollbackReason;
            throw new Error(`${messageFrom(reason, `添加新${label}失败`)}；自动恢复旧配置也失败：${messageFrom(rollbackReason, "未知错误")}`);
          }
        }
      } else if (kind === "inbound" && editor.mode === "create" && creationPreset === "wireguard") {
        const response = await api.post<WireGuardCreateResponse>(`/api/admin/managed-inbound-resources/wireguard?server_id=${serverId}`, {
          action: "add",
          display_name: tag.trim(),
          inbound: resource,
          client: buildWireGuardClientProfile(wireGuardFields),
        });
        assertSuccess(response, `创建${label}失败`);
        if (!(response.node_id ?? response.node?.id)) throw new Error("WireGuard 创建完成但控制端未返回节点记录");
        generatedWireGuardClientConfig = response.client_config || generatedWireGuardClientConfig;
      } else {
        const isWSSInbound = kind === "inbound" && editor.mode === "create" && (
          creationPreset === "wss" || (creationPreset === "trojan" && trojanDraft.combination === "ws-tls")
        );
        const wssDomain = isWSSInbound
          ? (creationPreset === "wss" ? secureDraft.domain.trim() : trojanDraft.domain.trim())
          : "";
        const rawWSSCert = creationPreset === "wss" ? secureDraft.certificateId : trojanDraft.certificateId;
        const matchedCert = isWSSInbound && !rawWSSCert && wssDomain
          ? findBestMatchingCertificate(certificates, wssDomain, serverId)?.certificate?.id
          : undefined;
        const wssCertID = Number(rawWSSCert || matchedCert) || undefined;
        const addPayload: Record<string, unknown> = { action: "add", [kind]: resource };
        if (wssDomain) addPayload.wss_domain = wssDomain;
        if (wssCertID) addPayload.wss_cert_id = wssCertID;
        assertSuccess(await api.post<ActionResponse>(endpoint, addPayload), `创建${label}失败`);
      }
      notify(editor.mode === "edit" ? `${label}已更新` : `${label}已创建`);
      if (editor.mode === "create" && creationPreset === "wireguard") {
        setWireGuardCreated({
          serverPublicKey: wireGuardFields.serverPublicKey,
          clientConfig: generatedWireGuardClientConfig,
        });
      } else {
        setEditor(null);
      }
      await load();
      await onChanged();
    } catch (reason) {
      setEditorError(messageFrom(reason, `${label}保存失败`));
    } finally {
      setWorking(false);
      onMutationStateChange(false);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    const deletingTag = xrayResourceTag(deleting);
    setWorking(true);
    onMutationStateChange(true);
    setEditorError("");
    try {
      assertSuccess(await api.post<ActionResponse>(endpoint, { action: "remove", tag: deletingTag }), `删除${label}失败`);
      notify(`${label} ${deletingTag} 已删除`);
      setDeleting(null);
      if (editor?.original === deleting) setEditor(null);
      await load();
      await onChanged();
    } catch (reason) {
      setDeleting(null);
      setListError(messageFrom(reason, `删除${label}失败`));
    } finally {
      setWorking(false);
      onMutationStateChange(false);
    }
  };

  const protocols = kind === "inbound"
    ? ["vless", "vmess", "trojan", "shadowsocks", "socks", "http", "dokodemo-door", "wireguard", "hysteria2", "anytls"]
    : ["freedom", "blackhole", "vless", "vmess", "trojan", "shadowsocks", "socks", "http", "wireguard", "dns"];

  return <div className="xray-resource-workbench">
    <div className="xray-resource-head">
      <span><strong>{label}管理</strong><small>目标服务器 #{serverId} · {items.length} 项</small></span>
      <div><Button variant="ghost" onClick={() => void load()} disabled={loading || working}><RefreshCw size={15} />刷新</Button><Button onClick={() => openEditor("create")} disabled={working}><Plus size={16} />添加{label}</Button></div>
    </div>
    {listError ? <ErrorState message={listError} onRetry={() => void load()} /> : null}
    {loading ? <div className="center-state"><Spinner label={`正在加载${label}`} /></div> : items.length === 0 ? <EmptyState icon={kind === "inbound" ? <ArrowDownToLine size={23} /> : <ArrowUpFromLine size={23} />} title={`暂无${label}`} description={`此列表直接读取服务器 #${serverId} 当前 Xray 配置`} action={<Button onClick={() => openEditor("create")}><Plus size={16} />添加{label}</Button>} /> : kind === "outbound" ? <div className="xray3-table-wrap" role="region" aria-label="出站列表"><table className="xray3-table xray3-outbound-table"><thead><tr><th>#</th><th>Tag</th><th>协议</th><th>目标</th><th>传输</th><th>安全</th><th aria-label="操作" /></tr></thead><tbody>
      {items.map((item, index) => {
        const itemTag = xrayResourceTag(item);
        const itemProtocol = xrayResourceProtocol(item);
        const generated = item._generated_tag === true;
        const transport = outboundTransportSummary(item);
        return <tr key={`${itemTag}-${index}`}><td><span className="xray3-rule-order"><strong>{index + 1}</strong></span></td><td><strong className="xray3-primary">{itemTag || "未命名出站"}</strong></td><td><Badge tone="info">{itemProtocol || "未知"}</Badge></td><td title={outboundTargetSummary(item)}>{outboundTargetSummary(item)}</td><td>{transport.network}</td><td><Badge tone={transport.security === "NONE" ? "neutral" : "good"}>{transport.security}</Badge></td><td><div className="xray3-row-actions"><IconButton label={`查看出站 ${itemTag || index + 1}`} onClick={() => openEditor("view", item)}><Eye size={15} /></IconButton><IconButton label={`编辑出站 ${itemTag || index + 1}`} onClick={() => openEditor("edit", item)} disabled={!itemTag || generated || working}><Pencil size={15} /></IconButton><IconButton label={`删除出站 ${itemTag || index + 1}`} onClick={() => setDeleting(item)} disabled={!itemTag || generated || working}><Trash2 size={15} /></IconButton></div></td></tr>;
      })}
    </tbody></table></div> : <div className="xray-resource-list" role="list" aria-label={`${label}列表`}>
      {items.map((item, index) => {
        const itemTag = xrayResourceTag(item);
        const itemProtocol = xrayResourceProtocol(item);
        const generated = item._generated_tag === true;
        const runtime = item._runtime_status === "running";
        const protectedWireGuard = kind === "inbound" && itemProtocol.toLowerCase() === "wireguard";
        const editLabel = protectedWireGuard
          ? `WireGuard 入站 ${itemTag || index + 1} 不能直接编辑，请删除后重新创建`
          : `编辑${label} ${itemTag || index + 1}`;
        return <Surface className="xray-resource-row" key={`${itemTag}-${index}`}><span className="xray-resource-icon">{kind === "inbound" ? <ArrowDownToLine size={17} /> : <ArrowUpFromLine size={17} />}</span><span className="xray-resource-main"><strong>{itemTag || `未命名${label}`}</strong><small>{itemProtocol || "未知协议"}{kind === "inbound" && item.port ? ` · ${String(item.listen || "0.0.0.0")}:${String(item.port)}` : ""}</small></span>{kind === "inbound" ? <Badge tone={runtime ? "good" : "warn"}>{runtime ? "运行中" : item._source === "runtime_only" ? "仅运行时" : "未运行"}</Badge> : null}<div className="xray-resource-actions"><Button variant="ghost" onClick={() => openEditor("view", item)}><Eye size={15} />查看</Button><IconButton label={editLabel} onClick={() => openEditor("edit", item)} disabled={!itemTag || generated || protectedWireGuard || working}><Pencil size={15} /></IconButton><IconButton label={`删除${label} ${itemTag || index + 1}`} onClick={() => setDeleting(item)} disabled={!itemTag || generated || working}><Trash2 size={15} /></IconButton></div></Surface>;
      })}
    </div>}
    {editor ? <Dialog title={editor.mode === "create" ? `添加${label}` : editor.mode === "edit" ? `编辑${label}` : `${label}详情`} description={editor.mode === "edit" ? "保存时会安全重建，失败自动回滚" : editor.mode === "view" ? "只读查看服务器返回的完整配置" : kind === "inbound" && creationPreset !== "advanced" ? "安全向导生成完整的 Xray 入站配置" : "基础字段会覆盖高级 JSON 中的同名字段"} onClose={closeEditor} dismissible={!working && !wireGuardCreated} wide={!wireGuardCreated} extraWide={Boolean(wireGuardCreated)}><div className="xray-resource-dialog">
      {kind === "inbound" && editor.mode === "create" ? <div className="secure-inbound-presets" role="tablist" aria-label="入站创建方式">
        <button type="button" role="tab" disabled={working || Boolean(wireGuardCreated)} aria-selected={creationPreset === "reality"} className={creationPreset === "reality" ? "is-active" : ""} onClick={() => selectCreationPreset("reality")}><ShieldCheck size={16} /><span><strong>VLESS + Reality</strong><small>xtls-rprx-vision · X25519</small></span></button>
        <button type="button" role="tab" disabled={working || Boolean(wireGuardCreated)} aria-selected={creationPreset === "wss"} className={creationPreset === "wss" ? "is-active" : ""} onClick={() => selectCreationPreset("wss")}><Cloud size={16} /><span><strong>VLESS + WS + TLS</strong><small>Nginx · 443</small></span></button>
        <button type="button" role="tab" disabled={working || Boolean(wireGuardCreated)} aria-selected={creationPreset === "tcp"} className={creationPreset === "tcp" ? "is-active" : ""} onClick={() => selectCreationPreset("tcp")}><Network size={16} /><span><strong>VLESS + TCP</strong><small>无 TLS · 直连/中转</small></span></button>
        <button type="button" role="tab" disabled={working || Boolean(wireGuardCreated)} aria-selected={creationPreset === "wireguard"} className={creationPreset === "wireguard" ? "is-active" : ""} onClick={() => selectCreationPreset("wireguard")}><Network size={16} /><span><strong>WireGuard</strong><small>Xray 原生入站</small></span></button>
        <button type="button" role="tab" disabled={working || Boolean(wireGuardCreated)} aria-selected={creationPreset === "trojan"} className={creationPreset === "trojan" ? "is-active" : ""} onClick={() => selectCreationPreset("trojan")}><ShieldCheck size={16} /><span><strong>Trojan</strong><small>TLS · WS · gRPC · Reality</small></span></button>
        <button type="button" role="tab" disabled={working || Boolean(wireGuardCreated)} aria-selected={creationPreset === "advanced"} className={creationPreset === "advanced" ? "is-active" : ""} onClick={() => selectCreationPreset("advanced")}><Code2 size={16} /><span><strong>高级 JSON</strong><small>全部协议</small></span></button>
      </div> : null}
      {editorError ? <ErrorState message={editorError} /> : null}
      {wireGuardCreated ? <div className="wireguard-created-state" role="status" aria-label="WireGuard 已创建">
        <div className="wireguard-created-head"><span><Check size={18} /></span><div><strong>WireGuard 节点已创建</strong><small>客户端凭据已加密存储，可在节点管理、套餐和订阅中正常使用。</small></div></div>
        <Field label="WireGuard 服务端公钥"><div className="generated-secret"><code>{wireGuardCreated.serverPublicKey}</code><IconButton type="button" label="复制 WireGuard 服务端公钥" onClick={() => void copyGenerated(wireGuardCreated.serverPublicKey, "服务端公钥")}><Copy size={16} /></IconButton></div></Field>
        <Field label="WireGuard 客户端配置"><div className="wireguard-client-config"><textarea className="service-code-editor" aria-label="WireGuard 客户端配置" readOnly value={wireGuardCreated.clientConfig} /><IconButton type="button" label="复制 WireGuard 客户端配置" onClick={() => void copyGenerated(wireGuardCreated.clientConfig, "客户端配置")}><Copy size={16} /></IconButton></div></Field>
        <div className="dialog-actions"><Button type="button" onClick={closeEditor}><Check size={16} />完成</Button></div>
      </div> : editor.mode === "view" ? <textarea className="service-code-editor xray-resource-json" aria-label={`${label}只读 JSON`} readOnly value={jsonDraft} /> : <form className="form-stack" onSubmit={submit}>
        {kind === "inbound" && editor.mode === "create" && creationPreset !== "advanced" ? <>
          <div className="secure-inbound-reference"><span><Badge tone={creationPreset === "wireguard" || creationPreset === "trojan" || creationPreset === "tcp" ? "good" : matchingExample ? "good" : examplesError ? "warn" : "neutral"}>{creationPreset === "wireguard" ? "Xray 原生" : creationPreset === "trojan" || creationPreset === "tcp" ? "常用组合" : examplesLoading ? "模板读取中" : matchingExample ? "官方模板" : "内置模板"}</Badge><strong>{creationPreset === "wireguard" ? "WireGuard 入站与客户端配置" : creationPreset === "trojan" ? "Trojan 安全传输向导" : creationPreset === "tcp" ? "VLESS TCP（无 TLS）直连/中转入站" : matchingExample?.dir_name || (creationPreset === "reality" ? "VLESS TCP Reality" : "VLESS WSS")}</strong></span>{creationPreset !== "wireguard" && creationPreset !== "trojan" && creationPreset !== "tcp" && examplesError ? <small>{examplesError}</small> : null}</div>
          {nginxMode === "reuse_existing" && (creationPreset === "wss" || (creationPreset === "trojan" && trojanDraft.combination === "ws-tls")) ? <div className="service-nginx-reuse-notice" role="note"><ShieldCheck size={17} /><span><strong>此入站将复用系统已有 Nginx</strong><small>Arcway 只添加独立站点配置并安全重载，不会覆盖主配置或接管 Nginx 服务。</small></span></div> : null}
          <div className="form-grid two"><Field label="Tag"><input required aria-label="入站 Tag" value={tag} onChange={(event) => setTag(event.target.value)} placeholder={creationPreset === "wireguard" ? "wireguard-in" : creationPreset === "trojan" ? "trojan-in" : creationPreset === "tcp" ? "vless-tcp" : creationPreset === "reality" ? "vless-reality" : "vless-wss"} /></Field><div className="port-field-group"><Field label={creationPreset === "wss" || (creationPreset === "trojan" && trojanDraft.combination === "ws-tls") ? "外部 TLS 端口" : "监听端口"}><input type="number" min="1" max="65535" required aria-label="入站监听端口" value={port} onChange={(event) => setPort(event.target.value)} /></Field><PortCheckHint state={inboundPortCheck} /></div></div>
          {creationPreset === "wireguard" ? <>
            <div className="secure-key-status wireguard-key-status"><span><Badge tone={validWireGuardKey(wireGuardDraft.serverPrivateKey) && validWireGuardKey(wireGuardDraft.clientPrivateKey) ? "good" : "warn"}>{validWireGuardKey(wireGuardDraft.serverPrivateKey) && validWireGuardKey(wireGuardDraft.clientPrivateKey) ? "两组密钥已生成" : "密钥未就绪"}</Badge><small>客户端凭据将由控制端加密存储</small></span><Button type="button" variant="secondary" disabled={wireGuardKeyWorking} onClick={() => void generateWireGuardKeys()}>{wireGuardKeyWorking ? <Spinner label="生成中" /> : <><KeyRound size={15} />重新生成密钥</>}</Button></div>
            <div className="form-grid two"><Field label="服务端隧道地址"><input required aria-label="WireGuard 服务端地址" value={wireGuardDraft.serverAddress} onChange={(event) => setWireGuardDraft((current) => ({ ...current, serverAddress: event.target.value }))} /></Field><Field label="客户端隧道地址"><input required aria-label="WireGuard 客户端地址" value={wireGuardDraft.clientAddress} onChange={(event) => setWireGuardDraft((current) => ({ ...current, clientAddress: event.target.value }))} /></Field></div>
            <div className="form-grid three"><Field label="客户端 DNS"><input aria-label="WireGuard 客户端 DNS" value={wireGuardDraft.dns} onChange={(event) => setWireGuardDraft((current) => ({ ...current, dns: event.target.value }))} /></Field><Field label="MTU"><input type="number" min="576" max="9000" aria-label="WireGuard MTU" value={wireGuardDraft.mtu} onChange={(event) => setWireGuardDraft((current) => ({ ...current, mtu: event.target.value }))} /></Field><Field label="Keepalive"><input type="number" min="0" max="65535" aria-label="WireGuard Keepalive" value={wireGuardDraft.keepAlive} onChange={(event) => setWireGuardDraft((current) => ({ ...current, keepAlive: event.target.value }))} /></Field></div>
            <div className="form-grid two"><Field label="服务端公钥"><div className="generated-secret"><code>{wireGuardDraft.serverPublicKey || "生成中..."}</code></div></Field><Field label="客户端 Endpoint" hint="按节点域名、IPv4、IPv6 的顺序选择"><input aria-label="WireGuard 客户端 Endpoint" readOnly value={wireGuardEndpointDisplay ? `${wireGuardEndpointDisplay}:${port}` : "服务器尚未上报可连接地址"} /></Field></div>
          </> : creationPreset === "trojan" ? <>
            <div className="form-grid two"><Field label="传输与安全"><select aria-label="Trojan 传输与安全" value={trojanDraft.combination} onChange={(event) => selectTrojanCombination(event.target.value as TrojanCombination)}><option value="tcp-tls">TCP + TLS</option><option value="ws-tls">WebSocket + TLS（Nginx）</option><option value="grpc-tls">gRPC + TLS</option><option value="tcp-reality">TCP + Reality</option></select></Field><Field label="Trojan 密码"><div className="secure-field-action"><input required aria-label="Trojan 密码" value={trojanDraft.password} onChange={(event) => setTrojanDraft((current) => ({ ...current, password: event.target.value }))} /><IconButton type="button" label="重新生成 Trojan 密码" onClick={() => setTrojanDraft((current) => ({ ...current, password: randomHex(32) }))}><RefreshCw size={15} /></IconButton></div></Field></div>
            <Field label={trojanDraft.combination === "tcp-reality" ? "Reality 伪装目标 / SNI" : "TLS 节点域名"} hint={trojanDraft.combination === "ws-tls" ? "创建时同步节点域名并自动匹配/下发 Nginx TLS 证书" : undefined}><div className="secure-field-action"><input required aria-label={trojanDraft.combination === "tcp-reality" ? "Trojan Reality 伪装目标 / SNI" : "Trojan TLS 节点域名"} list={trojanDraft.combination === "tcp-reality" ? `trojan-reality-domains-${serverId}` : undefined} value={trojanDraft.domain} onChange={(event) => { const next = event.target.value.trim().toLowerCase(); const matched = findBestMatchingCertificate(certificates, next, serverId); setTrojanDraft((current) => ({ ...current, domain: next, certificateId: matched ? String(matched.certificate.id) : current.certificateId })); }} placeholder="edge.example.com" />{trojanDraft.combination === "tcp-reality" ? <IconButton type="button" label="重新探测 Trojan Reality 域名" disabled={domainsLoading} onClick={() => void loadRealityDomains()}>{domainsLoading ? <Spinner /> : <RefreshCw size={15} />}</IconButton> : null}</div></Field>
            {trojanDraft.combination === "tcp-tls" || trojanDraft.combination === "grpc-tls" || trojanDraft.combination === "ws-tls" ? <Field label="托管 TLS 证书" hint="自动匹配覆盖该域名的单域名或泛域名证书"><select required={trojanDraft.combination !== "ws-tls"} aria-label="Trojan TLS 证书" value={trojanDraft.certificateId || ""} onChange={(event) => { const certId = event.target.value; const cert = certificates.find((item) => String(item.id) === certId); setTrojanDraft((current) => ({ ...current, certificateId: certId, domain: managedTLSHostnameForCertificate(cert, serverDomain ? { domain: serverDomain, id: serverId } : undefined, current.domain) })); }}><option value="">{certificatesLoading ? "正在读取证书..." : trojanDraft.combination === "ws-tls" ? "自动匹配或选择证书" : "请选择证书"}</option>{certificates.map((certificate) => <option key={certificate.id} value={certificate.id}>{certificate.domain} · {Number(certificate.remote_server_id) ? certificate.remote_server_name || `服务器 #${certificate.remote_server_id}` : "主控通用"}</option>)}</select>{certificatesError ? <small className="secure-inline-error">{certificatesError}</small> : null}</Field> : null}
            {trojanDraft.combination === "ws-tls" ? <Field label="WebSocket 路径" hint="Agent 保存时会安全随机化最终路径"><input required aria-label="Trojan WebSocket 路径" value={trojanDraft.path || ""} onChange={(event) => setTrojanDraft((current) => ({ ...current, path: event.target.value }))} /></Field> : null}
            {trojanDraft.combination === "grpc-tls" ? <Field label="gRPC Service Name"><input required aria-label="Trojan gRPC Service Name" value={trojanDraft.serviceName || ""} onChange={(event) => setTrojanDraft((current) => ({ ...current, serviceName: event.target.value }))} /></Field> : null}
            {trojanDraft.combination === "tcp-reality" ? <>
              <datalist id={`trojan-reality-domains-${serverId}`}>{realityDomains.map((item) => <option key={item.domain} value={item.domain}>{item.success ? `443 可达 · ${item.latency_ms ?? "-"} ms` : item.error || "探测失败"}</option>)}</datalist>
              {domainsError ? <small className="secure-inline-error">{domainsError}</small> : null}
              <div className="form-grid two"><Field label="Reality Short ID"><input required aria-label="Trojan Reality Short ID" value={trojanDraft.shortId || ""} onChange={(event) => setTrojanDraft((current) => ({ ...current, shortId: event.target.value.trim().toLowerCase() }))} /></Field><Field label="Reality X25519 密钥"><div className="secure-key-status"><Badge tone={validRealityKey(trojanDraft.privateKey || "") && validRealityKey(trojanDraft.publicKey || "") ? "good" : "warn"}>{validRealityKey(trojanDraft.privateKey || "") && validRealityKey(trojanDraft.publicKey || "") ? "已生成" : "未就绪"}</Badge><Button type="button" variant="secondary" disabled={trojanKeyWorking} onClick={() => void generateTrojanRealityKeys()}>{trojanKeyWorking ? <Spinner label="生成中" /> : <><KeyRound size={15} />重新生成</>}</Button></div></Field></div>
              <Field label="Reality 客户端公钥"><div className="generated-secret"><code>{trojanDraft.publicKey || "生成中..."}</code>{trojanDraft.publicKey ? <IconButton type="button" label="复制 Trojan Reality 公钥" onClick={() => void copyGenerated(trojanDraft.publicKey || "", "Reality 公钥")}><Copy size={16} /></IconButton> : null}</div></Field>
            </> : null}
          </> : creationPreset === "tcp" ? <>
            <Field label="客户端 UUID"><div className="secure-field-action"><input required aria-label="客户端 UUID" value={secureDraft.uuid} onChange={(event) => setSecureDraft({ ...secureDraft, uuid: event.target.value.trim() })} /><IconButton type="button" label="重新生成客户端 UUID" onClick={() => setSecureDraft({ ...secureDraft, uuid: createUUID() })}><RefreshCw size={15} /></IconButton></div></Field>
          </> : <>
            <div className="form-grid two"><Field label="客户端 UUID"><div className="secure-field-action"><input required aria-label="客户端 UUID" value={secureDraft.uuid} onChange={(event) => setSecureDraft({ ...secureDraft, uuid: event.target.value.trim() })} /><IconButton type="button" label="重新生成客户端 UUID" onClick={() => setSecureDraft({ ...secureDraft, uuid: createUUID() })}><RefreshCw size={15} /></IconButton></div></Field><Field label={creationPreset === "reality" ? "Reality 伪装目标 / SNI" : "TLS 节点域名"} hint={creationPreset === "reality" ? "必须明确选择目标；优先使用同 ASN 且证书覆盖该 SNI 的 TLS 站点" : "创建时同步节点域名并自动匹配/下发 Nginx TLS 证书"}><div className="secure-field-action"><input required aria-label={creationPreset === "reality" ? "Reality 伪装目标 / SNI" : "TLS 节点域名"} list={creationPreset === "reality" ? `reality-domains-${serverId}` : undefined} value={secureDraft.domain} onChange={(event) => { const next = event.target.value.trim().toLowerCase(); const matched = findBestMatchingCertificate(certificates, next, serverId); setSecureDraft((current) => ({ ...current, domain: next, certificateId: matched ? String(matched.certificate.id) : current.certificateId })); }} placeholder="edge.example.com" />{creationPreset === "reality" ? <IconButton type="button" label="重新探测 Reality 域名" disabled={domainsLoading} onClick={() => void loadRealityDomains()}>{domainsLoading ? <Spinner /> : <RefreshCw size={15} />}</IconButton> : null}</div></Field></div>
            {creationPreset === "reality" ? <>
              <datalist id={`reality-domains-${serverId}`}>{realityDomains.map((item) => <option key={item.domain} value={item.domain}>{item.success ? `443 可达 · ${item.latency_ms ?? "-"} ms` : item.error || "探测失败"}</option>)}</datalist>
              {domainsError ? <small className="secure-inline-error">{domainsError}</small> : null}
              <div className="form-grid two"><Field label="Reality Short ID" hint="2-16 位偶数长度十六进制"><input required aria-label="Reality Short ID" value={secureDraft.shortId} onChange={(event) => setSecureDraft({ ...secureDraft, shortId: event.target.value.trim().toLowerCase() })} /></Field><Field label="X25519 密钥对"><div className="secure-key-status"><Badge tone={validRealityKey(secureDraft.privateKey) && validRealityKey(secureDraft.publicKey) ? "good" : "warn"}>{validRealityKey(secureDraft.privateKey) && validRealityKey(secureDraft.publicKey) ? "已生成" : "未就绪"}</Badge><Button type="button" variant="secondary" disabled={keyWorking !== ""} onClick={() => void generateRealityKeys()}>{keyWorking === "reality" ? <Spinner label="生成中" /> : <><KeyRound size={15} />重新生成</>}</Button></div></Field></div>
              <div className="secure-encryption-row"><Toggle checked={secureDraft.enhancedEncryption} disabled={keyWorking !== ""} label="VLESS 后量子增强加密" onChange={(checked) => { setSecureDraft((current) => ({ ...current, enhancedEncryption: checked })); if (checked && (!secureDraft.decryptionConfig || !secureDraft.encryption)) void generateVlessEncryption(); }} />{secureDraft.enhancedEncryption ? <span><Badge tone={secureDraft.decryptionConfig && secureDraft.encryption ? "good" : "warn"}>{secureDraft.decryptionConfig && secureDraft.encryption ? "增强密钥已生成" : "增强密钥未就绪"}</Badge><Button type="button" variant="ghost" disabled={keyWorking !== ""} onClick={() => void generateVlessEncryption()}>{keyWorking === "encryption" ? <Spinner label="生成中" /> : <><RefreshCw size={14} />重生成</>}</Button></span> : null}</div>
            </> : <>
              <Field label="托管 TLS 证书" hint="自动匹配覆盖该域名的单域名或泛域名证书">
                <select
                  aria-label="VLESS WSS 托管证书"
                  value={secureDraft.certificateId || ""}
                  onChange={(event) => {
                    const certId = event.target.value;
                    const cert = certificates.find((item) => String(item.id) === certId);
                    setSecureDraft((current) => ({
                      ...current,
                      certificateId: certId,
                      domain: managedTLSHostnameForCertificate(cert, serverDomain ? { domain: serverDomain, id: serverId } : undefined, current.domain),
                    }));
                  }}
                >
                  <option value="">{certificatesLoading ? "正在读取证书..." : "自动匹配或选择证书"}</option>
                  {certificates.map((certificate) => (
                    <option key={certificate.id} value={certificate.id}>
                      {certificate.domain} · {Number(certificate.remote_server_id) ? certificate.remote_server_name || `服务器 #${certificate.remote_server_id}` : "主控通用"}
                    </option>
                  ))}
                </select>
                {certificatesError ? <small className="secure-inline-error">{certificatesError}</small> : null}
              </Field>
              <Field label="WebSocket 路径" hint="必须以 / 开头；Agent 保存时会安全随机化最终路径"><input required aria-label="WebSocket 路径" value={secureDraft.path} onChange={(event) => setSecureDraft({ ...secureDraft, path: event.target.value })} placeholder="/ws/path" /></Field>
            </>}
          </>}
          <details className="secure-inbound-preview"><summary>查看生成的 Xray JSON</summary>{securePreview ? <textarea className="service-code-editor xray-resource-json" aria-label="生成的入站 JSON" readOnly value={securePreview} /> : <small>字段与密钥完整后显示最终配置</small>}</details>
        </> : kind === "outbound" ? <>
          {editor.mode === "create" ? <div className="outbound-uri-import">
            <div className="outbound-uri-import-row">
              <input
                type="text"
                aria-label="粘贴节点分享链接"
                value={outboundURIDraft}
                onChange={(event) => {
                  const val = event.target.value;
                  setOutboundURIDraft(val);
                  if (!val.trim()) setOutboundURIMessage(null);
                }}
                onPaste={(event) => {
                  const pasted = event.clipboardData.getData("text");
                  if (pasted && /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(pasted.trim())) {
                    event.preventDefault();
                    setOutboundURIDraft(pasted.trim());
                    applyOutboundShareURI(pasted);
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    applyOutboundShareURI(outboundURIDraft);
                  }
                }}
                placeholder="粘贴节点链接自动填入：chitanda://、tsubasa://、vless://、vmess://、trojan://、ss://、socks5://、http://"
              />
              <Button type="button" variant="secondary" disabled={!outboundURIDraft.trim()} onClick={() => applyOutboundShareURI(outboundURIDraft)}><Clipboard size={15} />解析填入</Button>
            </div>
            {outboundURIMessage ? <small className={`outbound-uri-import-msg is-${outboundURIMessage.tone}`} role={outboundURIMessage.tone === "bad" ? "alert" : "status"}>{outboundURIMessage.text}</small> : null}
          </div> : null}
          <div className="xray-editor-tabs" role="tablist" aria-label="出站编辑模式"><button type="button" role="tab" aria-selected={outboundEditorTab === "basics"} className={outboundEditorTab === "basics" ? "is-active" : ""} onClick={() => selectOutboundTab("basics")}>基础设置</button><button type="button" role="tab" aria-selected={outboundEditorTab === "json"} className={outboundEditorTab === "json" ? "is-active" : ""} onClick={() => selectOutboundTab("json")}>JSON</button></div>
          <div className="form-grid two"><Field label="Tag"><input required aria-label="出站 Tag" value={tag} onChange={(event) => { setTag(event.target.value); setOutboundField("tag", event.target.value); }} placeholder="unique-tag" /></Field><Field label="协议"><select aria-label="出站协议" value={protocol} onChange={(event) => selectOutboundProtocol(event.target.value)}><option value="">选择协议</option>{protocol && !(xrayOutboundProtocols as readonly string[]).includes(protocol) ? <option value={protocol}>{protocol}（当前配置）</option> : null}{xrayOutboundProtocols.map((value) => <option key={value} value={value}>{value}</option>)}</select></Field></div>
          {outboundEditorTab === "basics" ? <>
            <div className="form-grid two"><Field label="Send through" hint="可选，本地出站地址"><input aria-label="出站 Send through" value={outboundFields.sendThrough} onChange={(event) => setOutboundField("sendThrough", event.target.value)} placeholder="local IP" /></Field>{["freedom", "blackhole", "dns", "loopback", "wireguard"].includes(protocol) ? <Field label={protocol === "loopback" ? "Inbound tag" : "说明"} hint={protocol === "loopback" ? "将流量回送到指定入站" : protocol === "wireguard" ? "连接目标请在下方 Peer endpoint 填写" : "此协议无需远端地址"}><input aria-label={protocol === "loopback" ? "Loopback 入站 Tag" : "出站说明"} value={protocol === "loopback" ? outboundFields.address : ""} onChange={(event) => protocol === "loopback" && setOutboundField("address", event.target.value)} placeholder={protocol === "loopback" ? "inbound-tag" : "由协议决定"} disabled={protocol !== "loopback"} /></Field> : <Field label="目标地址"><input required={["socks", "http", "shadowsocks", "vless", "vmess", "trojan", "chitanda", "tsubasa"].includes(protocol) || Boolean(outboundFields.endpointShape)} aria-label="出站目标地址" value={outboundFields.address} onChange={(event) => setOutboundField("address", event.target.value)} placeholder="server.example.com" /></Field>}</div>
            {["freedom"].includes(protocol) ? <Field label="Freedom 域名策略"><select aria-label="Freedom 域名策略（出站）" value={outboundFields.domainStrategy} onChange={(event) => setOutboundField("domainStrategy", event.target.value)}><option>AsIs</option><option>UseIP</option><option>UseIPv4</option><option>UseIPv6</option><option>ForceIPv4</option><option>ForceIPv6</option></select></Field> : null}
            {["blackhole"].includes(protocol) ? <Field label="响应类型"><select aria-label="Blackhole 响应类型" value={outboundFields.responseType} onChange={(event) => setOutboundField("responseType", event.target.value)}><option value="none">无</option><option value="http">HTTP 403</option></select></Field> : null}
            {["dns"].includes(protocol) ? <div className="form-grid three"><Field label="DNS 地址"><input aria-label="DNS 出站地址" value={outboundFields.address} onChange={(event) => setOutboundField("address", event.target.value)} placeholder="1.1.1.1" /></Field><Field label="端口"><input type="number" min="1" max="65535" aria-label="DNS 出站端口" value={outboundFields.port} onChange={(event) => setOutboundField("port", event.target.value)} placeholder="53" /></Field><Field label="网络"><select aria-label="DNS 出站网络" value={outboundFields.network} onChange={(event) => setOutboundField("network", event.target.value)}><option value="tcp">TCP</option><option value="udp">UDP</option></select></Field></div> : null}
            {["loopback"].includes(protocol) ? null : null}
            {["socks", "http", "shadowsocks", "vless", "vmess", "trojan"].includes(protocol) ? <div className="form-grid two"><Field label="端口"><input type="number" min="1" max="65535" required aria-label="出站目标端口" value={outboundFields.port} onChange={(event) => setOutboundField("port", event.target.value)} placeholder="443" /></Field>{["socks", "http"].includes(protocol) ? <Field label="用户名"><input aria-label="出站用户名" value={outboundFields.socksUser} onChange={(event) => setOutboundField("socksUser", event.target.value)} /></Field> : <Field label={protocol === "shadowsocks" ? "加密方法" : "Email / 备注"}>{protocol === "shadowsocks" ? <select aria-label="Shadowsocks 加密方法" value={outboundFields.method} onChange={(event) => setOutboundField("method", event.target.value)}>{outboundFields.method && !xrayShadowsocksMethods.includes(outboundFields.method) ? <option value={outboundFields.method}>{outboundFields.method}（当前配置）</option> : null}{xrayShadowsocksMethods.map((method) => <option key={method} value={method}>{method}</option>)}</select> : <input aria-label="出站 Email" value={outboundFields.email} onChange={(event) => setOutboundField("email", event.target.value)} placeholder="optional" />}</Field>}</div> : null}
            {["socks", "http"].includes(protocol) ? <Field label="密码"><input type="password" aria-label="出站密码" value={outboundFields.socksPassword} onChange={(event) => setOutboundField("socksPassword", event.target.value)} /></Field> : null}
            {["shadowsocks", "trojan"].includes(protocol) ? <Field label="密码"><input type="password" aria-label={protocol === "trojan" ? "Trojan 密码" : "Shadowsocks 密码"} value={outboundFields.password} onChange={(event) => setOutboundField("password", event.target.value)} /></Field> : null}
            {["vless", "vmess"].includes(protocol) ? <><div className="form-grid two"><Field label="ID / UUID"><input required aria-label="出站 ID" value={outboundFields.id} onChange={(event) => setOutboundField("id", event.target.value)} placeholder="UUID" /></Field><Field label={protocol === "vmess" ? "Security" : "Encryption"}>{protocol === "vmess" ? <select aria-label="出站 VMess Security" value={outboundFields.encryption} onChange={(event) => setOutboundField("encryption", event.target.value)}>{outboundFields.encryption && !xrayVMessSecurities.includes(outboundFields.encryption) ? <option value={outboundFields.encryption}>{outboundFields.encryption}（当前配置）</option> : null}{xrayVMessSecurities.map((security) => <option key={security} value={security}>{security}</option>)}</select> : <><input list={`xray-vless-encryption-${serverId}`} aria-label="出站 Encryption" value={outboundFields.encryption} onChange={(event) => setOutboundField("encryption", event.target.value)} placeholder="none" /><datalist id={`xray-vless-encryption-${serverId}`}><option value="none" /></datalist></>}</Field></div>{protocol === "vless" ? <Field label="Flow" hint="Reality Vision 使用 xtls-rprx-vision"><select aria-label="出站 VLESS Flow" value={outboundFields.flow} onChange={(event) => setOutboundField("flow", event.target.value)}>{outboundFields.flow && !xrayVlessFlows.includes(outboundFields.flow) ? <option value={outboundFields.flow}>{outboundFields.flow}（当前配置）</option> : null}{xrayVlessFlows.map((flow) => <option key={flow || "none"} value={flow}>{flow || "无"}</option>)}</select></Field> : null}</> : null}
            {["vless", "vmess", "trojan", "shadowsocks", "socks", "http"].includes(protocol) ? <div className="form-grid two"><Field label="Transmission"><select aria-label="出站传输" value={outboundFields.network} onChange={(event) => { const next = event.target.value; setOutboundFields((current) => ({ ...current, network: next, security: current.security === "reality" && !xrayRealityOutboundNetworks.includes(next) ? "none" : current.security })); }}>{xrayOutboundNetworks.map((value) => <option key={value} value={value}>{value === "tcp" ? "TCP (RAW)" : value.toUpperCase()}</option>)}</select></Field><Field label="Security"><div className="xray-security-segments" role="group" aria-label="出站安全">{xrayOutboundSecurities.map((value) => { const realityDisabled = value === "reality" && !xrayRealityOutboundNetworks.includes(outboundFields.network); return <button key={value} type="button" className={outboundFields.security === value ? "is-active" : ""} aria-pressed={outboundFields.security === value} disabled={realityDisabled} title={realityDisabled ? "Reality 仅支持 TCP、gRPC 或 XHTTP" : undefined} onClick={() => setOutboundField("security", value)}>{value === "none" ? "None" : value === "tls" ? "TLS" : "Reality"}</button>; })}</div></Field></div> : null}
            {["ws", "httpupgrade", "xhttp"].includes(outboundFields.network) ? <div className="form-grid two"><Field label={`${outboundFields.network === "ws" ? "WebSocket" : outboundFields.network === "httpupgrade" ? "HTTPUpgrade" : "XHTTP"} 路径`}><input aria-label={`出站 ${outboundFields.network === "ws" ? "WebSocket" : outboundFields.network === "httpupgrade" ? "HTTPUpgrade" : "XHTTP"} 路径`} value={outboundFields.path} onChange={(event) => setOutboundField("path", event.target.value)} placeholder="/" /></Field><Field label="Host"><input aria-label="出站 Host" value={outboundFields.host} onChange={(event) => setOutboundField("host", event.target.value)} /></Field></div> : null}
            {outboundFields.network === "xhttp" ? <Field label="XHTTP Mode"><select aria-label="出站 XHTTP Mode" value={outboundFields.xhttpMode} onChange={(event) => setOutboundField("xhttpMode", event.target.value)}><option value="auto">auto</option><option value="packet-up">packet-up</option><option value="stream-up">stream-up</option><option value="stream-one">stream-one</option></select></Field> : null}
            {outboundFields.network === "grpc" ? <Field label="gRPC Service Name"><input aria-label="出站 gRPC Service Name" value={outboundFields.serviceName} onChange={(event) => setOutboundField("serviceName", event.target.value)} /></Field> : null}
            {outboundFields.network === "kcp" ? <div className="form-grid three"><Field label="mKCP MTU"><input type="number" min="576" max="1460" aria-label="出站 mKCP MTU" value={outboundFields.kcpMtu} onChange={(event) => setOutboundField("kcpMtu", event.target.value)} /></Field><Field label="TTI (ms)"><input type="number" min="10" max="1000" aria-label="出站 mKCP TTI" value={outboundFields.kcpTti} onChange={(event) => setOutboundField("kcpTti", event.target.value)} /></Field><Field label="拥塞窗口倍数"><input type="number" min="1" aria-label="出站 mKCP 拥塞窗口倍数" value={outboundFields.kcpCwndMultiplier} onChange={(event) => setOutboundField("kcpCwndMultiplier", event.target.value)} /></Field><Field label="上行容量 (Mbps)"><input type="number" min="0" aria-label="出站 mKCP 上行容量" value={outboundFields.kcpUplinkCapacity} onChange={(event) => setOutboundField("kcpUplinkCapacity", event.target.value)} /></Field><Field label="下行容量 (Mbps)"><input type="number" min="0" aria-label="出站 mKCP 下行容量" value={outboundFields.kcpDownlinkCapacity} onChange={(event) => setOutboundField("kcpDownlinkCapacity", event.target.value)} /></Field><Field label="最大发送窗口"><input type="number" min="0" aria-label="出站 mKCP 最大发送窗口" value={outboundFields.kcpMaxSendingWindow} onChange={(event) => setOutboundField("kcpMaxSendingWindow", event.target.value)} /></Field></div> : null}
            {outboundFields.security === "tls" || outboundFields.security === "reality" ? <div className="form-grid two"><Field label="Server name / SNI"><input aria-label="出站 Server name" value={outboundFields.serverName} onChange={(event) => setOutboundField("serverName", event.target.value)} placeholder={outboundFields.address || "example.com"} /></Field><Field label="Fingerprint"><><input list={`xray-fingerprints-${serverId}`} aria-label="出站 Fingerprint" value={outboundFields.fingerprint} onChange={(event) => setOutboundField("fingerprint", event.target.value)} /><datalist id={`xray-fingerprints-${serverId}`}>{xrayFingerprints.filter((fingerprint) => outboundFields.security !== "reality" || fingerprint !== "unsafe").map((fingerprint) => <option key={fingerprint} value={fingerprint} />)}</datalist></></Field></div> : null}
            {outboundFields.security === "reality" ? <div className="form-grid three"><Field label="Public key" hint="43 位 X25519 公钥"><input required aria-label="出站 Reality Public key" value={outboundFields.publicKey} onChange={(event) => setOutboundField("publicKey", event.target.value)} /></Field><Field label="Short ID" hint="可留空；填写时为偶数长度十六进制"><input aria-label="出站 Reality Short ID" value={outboundFields.shortId} onChange={(event) => setOutboundField("shortId", event.target.value)} /></Field><Field label="Spider X"><input aria-label="出站 Reality Spider X" value={outboundFields.spiderX} onChange={(event) => setOutboundField("spiderX", event.target.value)} /></Field></div> : null}
            {protocol === "wireguard" ? <><div className="form-grid two"><Field label="Secret key" hint="64 位十六进制或 32 字节 Base64 密钥"><input type="password" required aria-label="WireGuard Secret key" value={outboundFields.secretKey} onChange={(event) => setOutboundField("secretKey", event.target.value)} /></Field><Field label="隧道地址" hint="多个地址用逗号分隔"><input aria-label="WireGuard 隧道地址" value={outboundFields.tunnelAddress} onChange={(event) => setOutboundField("tunnelAddress", event.target.value)} placeholder="10.0.0.2/32" /></Field></div><div className="form-grid two"><Field label="Peer public key" hint="保留原有预共享密钥与其他 Peer"><input required aria-label="WireGuard Peer public key" value={outboundFields.peerPublicKey} onChange={(event) => setOutboundField("peerPublicKey", event.target.value)} /></Field><Field label="Peer endpoint" hint="IPv6 使用 [address]:port"><input required aria-label="WireGuard Peer endpoint" value={outboundFields.peerEndpoint} onChange={(event) => setOutboundField("peerEndpoint", event.target.value)} placeholder="host:51820" /></Field></div><div className="form-grid three"><Field label="Allowed IPs"><input aria-label="WireGuard Allowed IPs" value={outboundFields.allowedIPs} onChange={(event) => setOutboundField("allowedIPs", event.target.value)} /></Field><Field label="Keepalive"><input type="number" min="0" max="4294967295" aria-label="WireGuard Keepalive" value={outboundFields.keepAlive} onChange={(event) => setOutboundField("keepAlive", event.target.value)} /></Field><Field label="MTU"><input type="number" min="576" max="9000" aria-label="WireGuard 出站 MTU" value={outboundFields.mtu} onChange={(event) => setOutboundField("mtu", event.target.value)} /></Field></div></> : null}
            {protocol === "chitanda" ? <><div className="form-grid two"><Field label="端口"><input type="number" min="1" max="65535" required aria-label="出站目标端口" value={outboundFields.port} onChange={(event) => setOutboundField("port", event.target.value)} placeholder="28443" /></Field><Field label="传输模式"><select aria-label="Chitanda 传输模式" value={outboundFields.chitandaTransport} onChange={(event) => setOutboundField("chitandaTransport", event.target.value)}><option value="">未设置（核心默认）</option>{outboundFields.chitandaTransport && !xrayChitandaTransports.includes(outboundFields.chitandaTransport) ? <option value={outboundFields.chitandaTransport}>{outboundFields.chitandaTransport}（当前配置）</option> : null}{xrayChitandaTransports.map((value) => <option key={value} value={value}>{value}</option>)}</select></Field></div><Field label="PSK" hint="至少 32 字节，与对端入站一致"><input type="password" required aria-label="Chitanda PSK" value={outboundFields.password} onChange={(event) => setOutboundField("password", event.target.value)} /></Field><div className="form-grid two"><Field label="Server ID" hint="可选，与对端 server_id 一致"><input aria-label="Chitanda Server ID" value={outboundFields.chitandaServerID} onChange={(event) => setOutboundField("chitandaServerID", event.target.value)} placeholder="hk" /></Field><Field label="Path" hint="可选，h2/h3/auto 使用"><input aria-label="Chitanda Path" value={outboundFields.chitandaPath} onChange={(event) => setOutboundField("chitandaPath", event.target.value)} placeholder="/api/v1/sync" /></Field></div><div className="form-grid three"><Field label="H3 拥塞控制"><select aria-label="Chitanda QUIC CC" value={outboundFields.chitandaQUICCC} onChange={(event) => setOutboundField("chitandaQUICCC", event.target.value)}><option value="">核心默认（BBR）</option><option value="bbr">bbr（推荐 · 抗丢包）</option><option value="cubic">cubic（经典）</option></select></Field><Field label="智能 FEC (UDP v3)"><select aria-label="Chitanda FEC Mode" value={outboundFields.chitandaFECMode} onChange={(event) => setOutboundField("chitandaFECMode", event.target.value)}><option value="">关闭（兼容 v2）</option><option value="auto">auto（无丢包 0 冗余）</option><option value="on">on（常驻 GF(256)）</option><option value="off">off</option></select></Field><Field label="UDP 加密套件"><select aria-label="Chitanda Cipher" value={outboundFields.chitandaCipher} onChange={(event) => setOutboundField("chitandaCipher", event.target.value)}><option value="">XChaCha20（默认 v2）</option><option value="aes-256-gcm">AES-256-GCM (VAES)</option></select></Field></div><div className="form-grid three"><Toggle checked={outboundFields.chitandaHARQ} onChange={(v) => setOutboundFields((cur) => ({ ...cur, chitandaHARQ: v }))} label="HARQ 补包" /><Toggle checked={outboundFields.chitandaCalibrate} onChange={(v) => setOutboundFields((cur) => ({ ...cur, chitandaCalibrate: v }))} label="Drop-Window 校准" /><Toggle checked={outboundFields.chitandaQUICLook} onChange={(v) => setOutboundFields((cur) => ({ ...cur, chitandaQUICLook: v }))} label="QUIC Look 伪装" /></div>{outboundFields.chitandaQUICLook ? <Field label="QUIC Look SNI"><input aria-label="Chitanda Look Name" value={outboundFields.chitandaLookName} onChange={(event) => setOutboundField("chitandaLookName", event.target.value)} placeholder="cloudflare.com" /></Field> : null}</> : null}
            {protocol === "tsubasa" ? <><div className="form-grid two"><Field label="端口 / 端口段" hint="支持单端口或 40000-40015"><input required aria-label="出站目标端口" value={outboundFields.port} onChange={(event) => setOutboundField("port", event.target.value)} placeholder="40000" /></Field><Field label="外层伪装 (Look)"><select aria-label="Tsubasa Look" value={outboundFields.tsubasaLook} onChange={(event) => setOutboundField("tsubasaLook", event.target.value)}><option value="quic">quic（Chrome QUIC 握手伪装 · 推荐）</option><option value="">关闭（纯随机/TLS 前缀）</option></select></Field></div><Field label="密码 (Password)" hint="与对端 Tsubasa 入站用户密码一致"><input type="password" required aria-label="Tsubasa 密码" value={outboundFields.password} onChange={(event) => setOutboundField("password", event.target.value)} /></Field><div className="form-grid two"><Field label="伪装 SNI (Look Name)" hint="look=quic 时必填，与对端 look_target 对应"><input aria-label="Tsubasa SNI" value={outboundFields.tsubasaLookName} onChange={(event) => setOutboundField("tsubasaLookName", event.target.value)} placeholder="cloudflare.com" /></Field><Field label="多路并发路径 (Paths)" hint="1–4 条独立 UDP 路径自动选优"><input type="number" min="1" max="4" aria-label="Tsubasa Paths" value={outboundFields.tsubasaPaths} onChange={(event) => setOutboundField("tsubasaPaths", event.target.value)} /></Field></div><div className="form-grid two"><Toggle checked={outboundFields.tsubasaFEC} onChange={(v) => setOutboundFields((cur) => ({ ...cur, tsubasaFEC: v }))} label="开启自适应 GF(256) FEC 抗丢包" /><Toggle checked={outboundFields.tsubasaHARQ} disabled={!outboundFields.tsubasaFEC} onChange={(v) => setOutboundFields((cur) => ({ ...cur, tsubasaHARQ: v }))} label="开启 HARQ 选择性重传修复" /></div></> : null}
            {protocol && !xrayModeledOutboundProtocols.includes(protocol) ? <><div className="form-grid two"><Field label="端口"><input type="number" min="1" max="65535" required={Boolean(outboundFields.endpointShape)} aria-label="出站目标端口" value={outboundFields.port} onChange={(event) => setOutboundField("port", event.target.value)} placeholder="443" /></Field><Field label="密码 / 认证" hint="按原配置的字段写回，其余字段在高级 JSON 中编辑并原样保留"><input type="password" aria-label="出站密码" value={outboundFields.password} onChange={(event) => setOutboundField("password", event.target.value)} /></Field></div></> : null}
          </> : null}
          <details className="xray-advanced-disclosure" open={outboundEditorTab === "json"}><summary>高级 JSON（可选）</summary><Field label="高级 JSON" hint="用于保留协议尚未覆盖的 Xray 字段；基础字段保存时会覆盖同名字段。"><textarea className="service-code-editor xray-resource-json" aria-label="出站高级 JSON" spellCheck={false} value={jsonDraft} onChange={(event) => { setJsonDraft(event.target.value); setOutboundEditorTab("json"); }} /></Field></details>
        </> : <>
          <div className="form-grid two"><Field label="Tag"><input required aria-label={`${label} Tag`} value={tag} onChange={(event) => setTag(event.target.value)} placeholder="vless-in" /></Field><Field label="协议"><select aria-label={`${label}协议`} value={protocol} onChange={(event) => setProtocol(event.target.value)}>{protocol && !protocols.includes(protocol) ? <option value={protocol}>{protocol}</option> : null}{protocols.map((value) => <option key={value} value={value}>{value}</option>)}</select></Field></div>
          <div className="form-grid two"><Field label="监听地址"><input aria-label="入站监听地址" value={listen} onChange={(event) => setListen(event.target.value)} placeholder="0.0.0.0" /></Field><div className="port-field-group"><Field label="监听端口"><input type="number" min="1" max="65535" required aria-label="入站监听端口" value={port} onChange={(event) => setPort(event.target.value)} /></Field>{kind === "inbound" ? <PortCheckHint state={inboundPortCheck} /> : null}</div></div>
          <Field label="高级 JSON" hint="可配置完整 Xray 入站字段；必须是单个对象。"><textarea className="service-code-editor xray-resource-json" aria-label={`${label}高级 JSON`} spellCheck={false} value={jsonDraft} onChange={(event) => { setJsonDraft(event.target.value); if (kind === "inbound") syncInboundFromJSON(event.target.value); }} /></Field>
        </>}
        <div className="dialog-actions"><Button type="button" variant="secondary" onClick={closeEditor} disabled={working}>取消</Button><Button type="submit" disabled={working || (kind === "inbound" && isPortCheckBlocking(inboundPortCheck)) || (creationPreset === "reality" && keyWorking !== "") || (creationPreset === "wireguard" && wireGuardKeyWorking) || (creationPreset === "trojan" && trojanDraft.combination === "tcp-reality" && trojanKeyWorking)}>{working ? <Spinner label="正在保存" /> : <><Check size={16} />{editor.mode === "edit" ? "保存并重建" : `创建${label}`}</>}</Button></div>
      </form>}
    </div></Dialog> : null}
    {deleting ? <ConfirmDialog title={`删除${label}`} description={`将从服务器 #${serverId} 的 Xray 运行时和配置文件中删除“${xrayResourceTag(deleting)}”。`} confirmLabel="确认删除" working={working} onCancel={() => !working && setDeleting(null)} onConfirm={() => void remove()} /> : null}
  </div>;
}

function routingTags(values: Array<string | undefined>) {
  return [...new Set(values.map((value) => value?.trim() || "").filter(Boolean))]
    .sort((left, right) => left.localeCompare(right, "zh-CN"));
}

function XrayRoutingWorkbench({ serverId, notify, onChanged, onReordered, onMutationStateChange }: {
  serverId: number;
  notify: Notify;
  onChanged: () => Promise<void>;
  onReordered: () => void;
  onMutationStateChange: (working: boolean) => void;
}) {
  const endpoint = `/api/admin/remote/routing?server_id=${serverId}`;
  const [rules, setRules] = useState<XrayRoutingRule[]>([]);
  const [domainStrategy, setDomainStrategy] = useState("");
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [domain, setDomain] = useState("");
  const [ip, setIP] = useState("");
  const [port, setPort] = useState("");
  const [sourceIP, setSourceIP] = useState("");
  const [sourcePort, setSourcePort] = useState("");
  const [attributes, setAttributes] = useState<Array<[string, string]>>([]);
  const [network, setNetwork] = useState("");
  const [inboundTag, setInboundTag] = useState("");
  const [user, setUser] = useState("");
  const [protocol, setProtocol] = useState("");
  const [outboundTag, setOutboundTag] = useState("");
  const [balancerTag, setBalancerTag] = useState("");
  const [inboundTags, setInboundTags] = useState<string[]>([]);
  const [userSuggestions, setUserSuggestions] = useState<string[]>([]);
  const [outboundTags, setOutboundTags] = useState<string[]>([]);
  const [balancerTags, setBalancerTags] = useState<string[]>([]);
  const [editorOptionSeeds, setEditorOptionSeeds] = useState({ protocols: [] as string[], inboundTags: [] as string[], outboundTags: [] as string[], balancerTags: [] as string[] });
  const [jsonDraft, setJsonDraft] = useState("{\n  \"type\": \"field\"\n}");
  const [editorError, setEditorError] = useState("");
  const [working, setWorking] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const dragPointer = useRef<{ id: number; from: number; startY: number; active: boolean } | null>(null);
  const [deleting, setDeleting] = useState<{ index: number; rule: XrayRoutingRule } | null>(null);
  const [editing, setEditing] = useState<{ index: number; rule: XrayRoutingRule } | null>(null);
  const ruleActionsDisabled = loading || working || needsRefresh;

  const applyRoutingSnapshot = useCallback((routing: XrayRoutingResponse["routing"]) => {
    setRules(Array.isArray(routing?.rules) ? routing.rules : []);
    const balancers = Array.isArray(routing?.balancers) ? routing.balancers : [];
    setBalancerTags(routingTags(balancers.map(xrayResourceTag)));
    setDomainStrategy(typeof routing?.domainStrategy === "string" ? routing.domainStrategy : "");
    setNeedsRefresh(false);
  }, []);

  const load = useCallback(async () => {
    dragPointer.current = null;
    setDrag(null);
    setLoading(true);
    setListError("");
    try {
      const [routingResponse, outboundResponse, inboundResponse] = await Promise.all([
        api.get<XrayRoutingResponse>(endpoint, { skipCache: true }),
        api.get<XrayResourceListResponse>(`/api/admin/remote/outbounds?server_id=${serverId}`),
        api.get<XrayResourceListResponse>(`/api/admin/remote/inbounds?server_id=${serverId}`).catch(() => null),
      ]);
      const result = assertSuccess(routingResponse, "路由规则加载失败");
      const outbounds = assertSuccess(outboundResponse, "出站 Tag 加载失败").outbounds ?? [];
      const inbounds = inboundResponse?.success === false ? [] : inboundResponse?.inbounds ?? [];
      applyRoutingSnapshot(result.routing);
      setInboundTags(routingTags(inbounds.map(xrayResourceTag)));
      setUserSuggestions(xrayResourceEmails(inbounds));
      setOutboundTags(routingTags(outbounds.map(xrayResourceTag)));
    } catch (reason) {
      setListError(messageFrom(reason, "路由规则加载失败"));
    } finally {
      setLoading(false);
    }
  }, [applyRoutingSnapshot, endpoint, serverId]);

  useEffect(() => { void load(); }, [load]);

  const resetEditor = () => {
    setDomain("");
    setIP("");
    setPort("");
    setSourceIP("");
    setSourcePort("");
    setAttributes([]);
    setNetwork("");
    setInboundTag("");
    setUser("");
    setProtocol("");
    setOutboundTag("");
    setBalancerTag("");
    setEditorOptionSeeds({ protocols: [], inboundTags: [], outboundTags: [], balancerTags: [] });
    setJsonDraft("{\n  \"type\": \"field\"\n}");
    setEditorError("");
  };

  const openEditor = (existing?: { index: number; rule: XrayRoutingRule }) => {
    resetEditor();
    setEditing(existing ?? null);
    if (existing) {
      const rule = existing.rule;
      const read = (key: string) => routingRuleValues(rule, key).join(", ");
      setDomain(read("domain"));
      setIP(read("ip"));
      setPort(read("port"));
      const usesSourceIP = rule.sourceIP !== undefined && rule.sourceIP !== null;
      setSourceIP(read(usesSourceIP ? "sourceIP" : "source"));
      setSourcePort(read("sourcePort"));
      setInboundTag(read("inboundTag"));
      setUser(read("user"));
      setProtocol(read("protocol"));
      setOutboundTag(typeof rule.outboundTag === "string" ? rule.outboundTag : "");
      setBalancerTag(typeof rule.balancerTag === "string" ? rule.balancerTag : "");
      setEditorOptionSeeds({
        protocols: parseRoutingValues(read("protocol")),
        inboundTags: parseRoutingValues(read("inboundTag")),
        outboundTags: typeof rule.outboundTag === "string" && rule.outboundTag ? [rule.outboundTag] : [],
        balancerTags: typeof rule.balancerTag === "string" && rule.balancerTag ? [rule.balancerTag] : [],
      });
      setNetwork(routingRuleValues(rule, "network").join(","));
      const existingAttributes = rule.attrs && typeof rule.attrs === "object" && !Array.isArray(rule.attrs)
        ? Object.entries(rule.attrs as Record<string, unknown>).map(([key, value]) => [key, String(value)] as [string, string])
        : [];
      setAttributes(existingAttributes);
      setJsonDraft(JSON.stringify(rule, null, 2));
    }
    setEditorOpen(true);
  };

  const closeEditor = () => {
    if (working) return;
    setEditorOpen(false);
    setEditing(null);
    setEditorError("");
  };

  const buildRule = (): XrayRoutingRule => {
    const parsed = JSON.parse(jsonDraft) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("路由规则高级配置必须是 JSON 对象");
    const rule = cleanXrayResource(parsed as XrayRoutingRule);
    rule.type = "field";

    const listFields: Array<[string, string]> = [
      ["domain", domain],
      ["ip", ip],
      ["inboundTag", inboundTag],
      ["user", user],
      ["protocol", protocol],
    ];
    for (const [key, value] of listFields) {
      const normalized = parseRoutingValues(value);
      if (normalized.length) rule[key] = normalized;
      else delete rule[key];
    }

    const normalizedSourceIPs = parseRoutingValues(sourceIP);
    if (normalizedSourceIPs.length) rule.sourceIP = normalizedSourceIPs;
    else delete rule.sourceIP;
    delete rule.source;

    if (port.trim()) rule.port = port.trim();
    else delete rule.port;
    if (sourcePort.trim()) rule.sourcePort = sourcePort.trim();
    else delete rule.sourcePort;
    if (network.trim()) rule.network = network.trim();
    else delete rule.network;
    const normalizedAttributes: Record<string, string> = {};
    for (const [rawKey, rawValue] of attributes) {
      const key = rawKey.trim();
      if (!key && !rawValue.trim()) continue;
      if (!key) throw new Error("路由属性名称不能为空");
      if (Object.prototype.hasOwnProperty.call(normalizedAttributes, key)) throw new Error(`路由属性名称重复：${key}`);
      normalizedAttributes[key] = rawValue;
    }
    if (Object.keys(normalizedAttributes).length) rule.attrs = normalizedAttributes;
    else delete rule.attrs;

    const normalizedOutbound = outboundTag.trim();
    const normalizedBalancer = balancerTag.trim();
    if (!normalizedOutbound && !normalizedBalancer) throw new Error("出站 Tag 与负载均衡 Tag 至少填写一项");
    if (normalizedOutbound) {
      rule.outboundTag = normalizedOutbound;
      delete rule.balancerTag;
    } else {
      rule.balancerTag = normalizedBalancer;
      delete rule.outboundTag;
    }
    return rule;
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setEditorError("");
    let rule: XrayRoutingRule;
    try {
      rule = buildRule();
    } catch (reason) {
      setEditorError(messageFrom(reason, "路由规则格式错误"));
      return;
    }

    const filledFallback = !hasRoutingMatch(rule);
    if (filledFallback) rule.network = routingFallbackNetwork;
    setWorking(true);
    onMutationStateChange(true);
    try {
      const request = editing
        ? { action: "replace_rule_hot", index: editing.index, expected_rule: editing.rule, rule }
        : { action: "add_rule_hot", rule };
      assertSuccess(await api.post<ActionResponse>(endpoint, request), editing ? "更新路由规则失败" : "创建路由规则失败");
      const success = editing ? "路由规则已更新" : "路由规则已创建";
      notify(filledFallback ? `${success}，匹配条件留空时已自动补为 TCP + UDP。` : success);
      setEditorOpen(false);
      setEditing(null);
      await load();
      await onChanged();
    } catch (reason) {
      setEditorError(routingMutationError(reason, "保存路由规则失败"));
    } finally {
      setWorking(false);
      onMutationStateChange(false);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setWorking(true);
    onMutationStateChange(true);
    setListError("");
    try {
      assertSuccess(await api.post<ActionResponse>(endpoint, { action: "remove_rule_hot", index: deleting.index, expected_rule: deleting.rule }), "删除路由规则失败");
      notify(`路由规则 #${deleting.index + 1} 已删除`);
      setDeleting(null);
      await load();
      await onChanged();
    } catch (reason) {
      setDeleting(null);
      setListError(routingMutationError(reason, "删除路由规则失败"));
    } finally {
      setWorking(false);
      onMutationStateChange(false);
    }
  };

  const moveRule = async (from: number, to: number) => {
    if (ruleActionsDisabled || from === to || !rules[from] || !rules[to]) return;
    const previous = rules;
    const next = [...previous];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    setRules(next);
    setSavingOrder(true);
    setWorking(true);
    onMutationStateChange(true);
    setListError("");
    try {
      const result = assertSuccess(await api.post<XrayRoutingResponse>(endpoint, {
        action: "move_rule_hot", from, to, expected_rule: previous[from],
      }), "调整路由顺序失败");
      onReordered();
      notify("路由顺序已调整");
      setSavingOrder(false);
      if (result.routing) {
        applyRoutingSnapshot(result.routing);
      } else {
        try {
          const snapshot = assertSuccess(await api.get<XrayRoutingResponse>(endpoint, { skipCache: true }), "读取路由规则失败");
          applyRoutingSnapshot(snapshot.routing);
        } catch {
          setNeedsRefresh(true);
          setListError("顺序已保存，列表同步失败，请刷新后继续调整。");
        }
      }
    } catch (reason) {
      setRules(previous);
      setNeedsRefresh(true);
      onReordered();
      setListError(routingMutationError(reason, "调整路由顺序失败"));
    } finally {
      setSavingOrder(false);
      setWorking(false);
      onMutationStateChange(false);
    }
  };

  const rowAtPointer = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const row = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLTableRowElement>("tr[data-routing-index]");
    return row && row.parentElement === event.currentTarget.closest("tbody") ? Number(row.dataset.routingIndex) : null;
  };

  const startRuleDrag = (event: ReactPointerEvent<HTMLButtonElement>, from: number) => {
    if (ruleActionsDisabled || rules.length < 2 || !event.isPrimary || event.button !== 0) return;
    dragPointer.current = { id: event.pointerId, from, startY: event.clientY, active: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveRuleDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const pointer = dragPointer.current;
    if (!pointer || pointer.id !== event.pointerId) return;
    if (!pointer.active && Math.abs(pointer.startY - event.clientY) < 5) return;
    pointer.active = true;
    const to = rowAtPointer(event);
    setDrag(to === null ? null : { from: pointer.from, to });
  };

  const endRuleDrag = (event: ReactPointerEvent<HTMLButtonElement>, drop: boolean) => {
    const pointer = dragPointer.current;
    if (!pointer || pointer.id !== event.pointerId) return;
    dragPointer.current = null;
    setDrag(null);
    if (!drop || !pointer.active) return;
    const to = rowAtPointer(event);
    if (to !== null) void moveRule(pointer.from, to);
  };

  const selectedProtocols = parseRoutingValues(protocol);
  const protocolOptions = [...new Set([...xrayRoutingProtocols, ...editorOptionSeeds.protocols, ...selectedProtocols])];
  const selectedInboundTags = parseRoutingValues(inboundTag);
  const selectableInboundTags = [...new Set([...inboundTags, ...editorOptionSeeds.inboundTags, ...selectedInboundTags])];
  const selectableOutboundTags = [...new Set([...outboundTags, ...editorOptionSeeds.outboundTags, ...(outboundTag ? [outboundTag] : [])])];
  const selectableBalancerTags = [...new Set([...balancerTags, ...editorOptionSeeds.balancerTags, ...(balancerTag ? [balancerTag] : [])])];

  return <div className="xray-resource-workbench xray-routing-workbench">
    <div className="xray-resource-head">
      <span><strong>路由规则管理</strong><small>目标服务器 #{serverId} · {rules.length} 条{domainStrategy ? ` · ${domainStrategy}` : ""}</small></span>
      <div>{savingOrder ? <Spinner label="正在应用顺序…" size={14} /> : null}<Button variant="ghost" onClick={() => void load()} disabled={loading || working}><RefreshCw size={15} />刷新</Button><Button onClick={() => openEditor()} disabled={ruleActionsDisabled}><Plus size={16} />添加规则</Button></div>
    </div>
    {listError ? <ErrorState message={listError} onRetry={working ? undefined : () => void load()} /> : null}
    {loading ? <div className="center-state"><Spinner label="正在加载路由规则" /></div> : rules.length === 0 ? <EmptyState icon={<Network size={23} />} title="暂无路由规则" description={`此列表直接读取服务器 #${serverId} 当前 Xray 配置`} action={<Button onClick={() => openEditor()} disabled={ruleActionsDisabled}><Plus size={16} />添加规则</Button>} /> : <div className="xray3-table-wrap" role="region" aria-label="路由规则列表" aria-busy={savingOrder}><table className="xray3-table"><thead><tr><th>#</th><th>来源</th><th>网络</th><th>目标</th><th>入站</th><th>出站</th><th>负载均衡</th><th aria-label="操作" /></tr></thead><tbody>
      {rules.map((rule, index) => {
        const target = typeof rule.outboundTag === "string" ? rule.outboundTag : "—";
        const balancer = typeof rule.balancerTag === "string" ? rule.balancerTag : "—";
        const networkValue = routingRuleValues(rule, "network").join(" · ") || "—";
        const valuesCell = (...keys: string[]) => {
          const entries = keys.flatMap((key) => routingRuleValues(rule, key).map((value) => ({ key, value })));
          return entries.length ? entries.map((entry, entryIndex) => <span key={`${entry.key}-${entry.value}-${entryIndex}`}>{entry.value}</span>) : "—";
        };
        const sourceKey = rule.sourceIP !== undefined && rule.sourceIP !== null ? "sourceIP" : "source";
        const drop = drag?.to === index && drag.from !== index ? (drag.from > index ? "before" : "after") : undefined;
        return <tr key={`${target}-${index}`} data-routing-index={index} data-drop={drop} data-dragging={drag?.from === index || undefined}>
          <td><button type="button" className="xray3-rule-order" aria-label={`拖动路由规则 ${index + 1}`} title="拖动调整顺序，也可按上、下箭头移动"
            disabled={ruleActionsDisabled || rules.length < 2}
            onPointerDown={(event) => startRuleDrag(event, index)}
            onPointerMove={moveRuleDrag}
            onPointerUp={(event) => endRuleDrag(event, true)}
            onPointerCancel={(event) => endRuleDrag(event, false)}
            onLostPointerCapture={(event) => endRuleDrag(event, false)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
              event.preventDefault();
              void moveRule(index, index + (event.key === "ArrowUp" ? -1 : 1));
            }}><GripVertical size={14} aria-hidden="true" /><strong>{index + 1}</strong></button></td>
          <td><span className="xray3-cell-stack">{valuesCell(sourceKey, "sourcePort")}</span></td>
          <td>{networkValue}</td>
          <td><span className="xray3-cell-stack">{valuesCell("ip", "domain", "port")}</span></td>
          <td><span className="xray3-cell-stack">{valuesCell("inboundTag", "user")}</span></td>
          <td><Badge tone={target === "—" ? "neutral" : "good"}>{target}</Badge></td>
          <td><Badge tone={balancer === "—" ? "neutral" : "info"}>{balancer}</Badge></td>
          <td><div className="xray3-row-actions">
            <IconButton label={`上移路由规则 ${index + 1}`} onClick={() => void moveRule(index, index - 1)} disabled={ruleActionsDisabled || index === 0}><ArrowUp size={14} /></IconButton>
            <IconButton label={`下移路由规则 ${index + 1}`} onClick={() => void moveRule(index, index + 1)} disabled={ruleActionsDisabled || index === rules.length - 1}><ArrowDown size={14} /></IconButton>
            <IconButton label={`编辑路由规则 ${index + 1}`} onClick={() => openEditor({ index, rule })} disabled={ruleActionsDisabled}><Pencil size={15} /></IconButton>
            <IconButton label={`删除路由规则 ${index + 1}`} onClick={() => setDeleting({ index, rule })} disabled={ruleActionsDisabled}><Trash2 size={15} /></IconButton>
          </div></td>
        </tr>;
      })}
    </tbody></table></div>}
    {editorOpen ? <Dialog title={editing ? "编辑路由规则" : "添加路由规则"} onClose={closeEditor} dismissible={!working} medium><div className="xray-resource-dialog routing-rule-editor">
      {editorError ? <ErrorState message={editorError} /> : null}
      <form className="form-stack routing-compact-form" onSubmit={submit}>
        <RoutingFormRow label="Source IPs" hint="多个值使用逗号分隔"><input aria-label="路由来源 IP" value={sourceIP} onChange={(event) => setSourceIP(event.target.value)} placeholder="0.0.0.0/8, geoip:private" /></RoutingFormRow>
        <RoutingFormRow label="Source Port" hint="支持端口及端口范围"><input aria-label="路由来源端口" value={sourcePort} onChange={(event) => setSourcePort(event.target.value)} placeholder="53,443,1000-2000" /></RoutingFormRow>
        <RoutingFormRow label="Network">
          <select aria-label="路由网络" aria-describedby={`routing-network-hint-${serverId}`} value={network} onChange={(event) => setNetwork(event.target.value)}>
            <option value="">不限</option><option value="tcp">TCP</option><option value="udp">UDP</option><option value={routingFallbackNetwork}>TCP + UDP</option>
          </select>
          <small id={`routing-network-hint-${serverId}`} className="routing-network-hint">{routingFallbackHint}</small>
        </RoutingFormRow>
        <RoutingFormRow label="Protocol"><RoutingMultiSelect ariaLabel="路由协议" values={selectedProtocols} options={protocolOptions} onChange={(values) => setProtocol(values.join(","))} placeholder="请选择协议" /></RoutingFormRow>
        <RoutingFormRow label="Attributes"><IconButton type="button" label="添加路由属性" onClick={() => setAttributes((current) => [...current, ["", ""]])}><Plus size={15} /></IconButton></RoutingFormRow>
        {attributes.length ? <div className="routing-attribute-list routing-compact-attributes">{attributes.map(([key, value], index) => <div className="routing-attribute-row" key={index}><span>{index + 1}</span><input aria-label={`路由属性名称 ${index + 1}`} value={key} onChange={(event) => setAttributes((current) => current.map((item, itemIndex) => itemIndex === index ? [event.target.value, item[1]] : item))} placeholder="名称" /><input aria-label={`路由属性值 ${index + 1}`} value={value} onChange={(event) => setAttributes((current) => current.map((item, itemIndex) => itemIndex === index ? [item[0], event.target.value] : item))} placeholder="值" /><IconButton type="button" label={`删除路由属性 ${index + 1}`} onClick={() => setAttributes((current) => current.filter((_, itemIndex) => itemIndex !== index))}><Trash2 size={14} /></IconButton></div>)}</div> : null}
        <RoutingFormRow label="IP" hint="多个值使用逗号分隔"><input aria-label="路由 IP" value={ip} onChange={(event) => setIP(event.target.value)} placeholder="geoip:private, 10.0.0.0/8" /></RoutingFormRow>
        <RoutingFormRow label="Domain" hint="多个值使用逗号分隔"><input aria-label="路由域名" value={domain} onChange={(event) => setDomain(event.target.value)} placeholder="domain:example.com, geosite:google" /></RoutingFormRow>
        <RoutingFormRow label="User" hint="可从入站用户选择；也支持逗号分隔或 regexp:"><><input list={`xray-routing-users-${serverId}`} aria-label="路由用户" value={user} onChange={(event) => setUser(event.target.value)} placeholder="user@example.com" /><datalist id={`xray-routing-users-${serverId}`}>{userSuggestions.map((email) => <option key={email} value={email} />)}</datalist></></RoutingFormRow>
        <RoutingFormRow label="Port" hint="支持端口及端口范围"><input aria-label="路由端口" value={port} onChange={(event) => setPort(event.target.value)} placeholder="80,443,1000-2000" /></RoutingFormRow>
        <RoutingFormRow label="Inbound Tags"><RoutingMultiSelect ariaLabel="路由入站 Tag" values={selectedInboundTags} options={selectableInboundTags} onChange={(values) => setInboundTag(values.join(","))} placeholder="请选择入站 Tag" /></RoutingFormRow>
        <RoutingFormRow label="Outbound Tag"><select aria-label="路由出站 Tag" value={outboundTag} onChange={(event) => { setOutboundTag(event.target.value); if (event.target.value) setBalancerTag(""); }}><option value="">(不使用)</option>{selectableOutboundTags.map((tag) => <option key={tag} value={tag}>{tag}{!outboundTags.includes(tag) ? "（已不存在）" : ""}</option>)}</select></RoutingFormRow>
        <RoutingFormRow label="Balancer Tag" hint="与 Outbound Tag 二选一"><select aria-label="路由负载均衡 Tag" value={balancerTag} onChange={(event) => { setBalancerTag(event.target.value); if (event.target.value) setOutboundTag(""); }}><option value="">(不使用)</option>{selectableBalancerTags.map((tag) => <option key={tag} value={tag}>{tag}{!balancerTags.includes(tag) ? "（已不存在）" : ""}</option>)}</select></RoutingFormRow>
        <details className="routing-advanced-disclosure"><summary>高级条件</summary><div className="routing-advanced-content">
          <RoutingFormRow label="高级 JSON"><textarea className="service-code-editor xray-resource-json" aria-label="路由规则高级 JSON" spellCheck={false} value={jsonDraft} onChange={(event) => setJsonDraft(event.target.value)} /></RoutingFormRow>
        </div></details>
        <div className="dialog-actions"><Button type="button" variant="secondary" onClick={closeEditor} disabled={working}>取消</Button><Button type="submit" disabled={working}>{working ? <Spinner label="正在保存" /> : <><Check size={16} />{editing ? "保存规则" : "创建规则"}</>}</Button></div>
      </form>
    </div></Dialog> : null}
    {deleting ? <ConfirmDialog title="删除路由规则" description={`将从服务器 #${serverId} 删除规则 #${deleting.index + 1}（${String(deleting.rule.outboundTag || deleting.rule.balancerTag || "未指定目标")}）。`} confirmLabel="确认删除" working={working} onCancel={() => !working && setDeleting(null)} onConfirm={() => void remove()} /> : null}
  </div>;
}

function ServerSpeedtestPanel({ server, notify }: { server: ManagedServer; notify: Notify }) {
  const [target, setTarget] = useState<LineSpeedtestTarget | null>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState<"install" | "remove" | "run" | "">("");
  const [jobID, setJobID] = useState("");
  const [error, setError] = useState("");
  const [licenseOpen, setLicenseOpen] = useState(false);
  const [licenseAccepted, setLicenseAccepted] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError("");
    try {
      const response = await api.get<{ targets?: LineSpeedtestTarget[] | null }>("/api/admin/line-speedtest/targets");
      const next = (response.targets ?? []).find((item) => item.kind === "remote" && Number(item.server_id) === server.id) ?? null;
      setTarget(next);
      const runningJobID = String(next?.last_job?.job_id ?? next?.last_job?.id ?? "").trim();
      if (next?.running && runningJobID) setJobID((current) => current || runningJobID);
    } catch (reason) {
      setError(messageFrom(reason, "服务器测速能力加载失败"));
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [server.id]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!jobID) return;
    let active = true;
    let timer = 0;
    const poll = async () => {
      try {
        const response = await api.get<LineSpeedtestJobResponse>(`/api/admin/line-speedtest/jobs/${encodeURIComponent(jobID)}`, { skipCache: true });
        if (!active) return;
        const state = lineSpeedtestJobState(response);
        if (["completed", "complete", "ok", "success", "succeeded", "done"].includes(state.status)) {
          setTarget((current) => current ? { ...current, running: false, error: "", last_result: state.result ?? current.last_result, last_job: state.job } : current);
          setJobID("");
          notify(`${server.name} 线路测速完成`);
          return;
        }
        if (["failed", "error", "cancelled", "canceled"].includes(state.status)) {
          const failure = state.error || "线路测速失败";
          setTarget((current) => current ? { ...current, running: false, error: failure, last_job: state.job } : current);
          setError(failure);
          setJobID("");
          notify(`${server.name}：${failure}`, "error");
          return;
        }
        setTarget((current) => current ? { ...current, running: true, error: state.error, last_job: state.job } : current);
        timer = window.setTimeout(() => void poll(), 2000);
      } catch (reason) {
        if (!active) return;
        const failure = messageFrom(reason, "测速任务状态刷新失败");
        setError(failure);
        setJobID("");
      }
    };
    timer = window.setTimeout(() => void poll(), 500);
    return () => { active = false; window.clearTimeout(timer); };
  }, [jobID, notify, server.name]);

  const install = async () => {
    if (!target) return;
    setWorking("install");
    setError("");
    try {
      await api.post("/api/admin/line-speedtest/install", { kind: "remote", server_id: server.id, accept_license: true });
      setLicenseOpen(false);
      setLicenseAccepted(false);
      notify(`${server.name} Ookla Speedtest ${target.installed ? "许可已确认" : "安装完成"}`);
      await load(true);
    } catch (reason) {
      setError(messageFrom(reason, "Ookla Speedtest 安装失败"));
    } finally {
      setWorking("");
    }
  };

  const remove = async () => {
    setWorking("remove");
    setError("");
    try {
      await api.post("/api/admin/line-speedtest/remove", { kind: "remote", server_id: server.id });
      setRemoveOpen(false);
      notify(`${server.name} Ookla Speedtest 已卸载`);
      await load(true);
    } catch (reason) {
      setError(messageFrom(reason, "Ookla Speedtest 卸载失败"));
    } finally {
      setWorking("");
    }
  };

  const run = async () => {
    if (!target) return;
    setWorking("run");
    setError("");
    try {
      const response = await api.post<LineSpeedtestJobResponse>("/api/admin/line-speedtest/run", { kind: "remote", server_id: server.id });
      const nextJobID = String(response.job_id ?? response.job?.job_id ?? response.id ?? response.job?.id ?? "").trim();
      if (!nextJobID) throw new Error("服务端未返回线路测速任务编号");
      const startedJob = response.job ?? response;
      setTarget({ ...target, running: true, error: "", last_job: { ...startedJob, id: startedJob.id ?? nextJobID, status: startedJob.status || response.status || "running" } });
      setJobID(nextJobID);
      notify(`${server.name} 线路测速已开始`);
    } catch (reason) {
      setError(messageFrom(reason, "线路测速启动失败"));
    } finally {
      setWorking("");
    }
  };

  const result = target?.last_result;
  const needsLicense = target?.license_accepted === false;
  const needsUpgrade = target ? lineSpeedtestNeedsAgentUpgrade(target) : false;
  const testing = Boolean(target?.running || jobID || working === "run");

  return <div className="service-speedtest-workbench">
    <div className="xray-resource-head"><span><strong>服务器线路测速</strong><small>直接使用 {server.name} 的公网出口运行官方 Ookla Speedtest</small></span><IconButton label="刷新服务器测速状态" onClick={() => void load()} disabled={loading || Boolean(working)}><RefreshCw size={16} /></IconButton></div>
    {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}
    {loading ? <div className="center-state"><Spinner label="正在读取 Speedtest 状态" /></div> : !target ? <EmptyState icon={<Gauge size={23} />} title="当前服务器未提供测速能力" description="请先升级 Agent，再刷新当前页面。" /> : <Surface className="service-speedtest-panel">
      <div className="service-speedtest-head"><span className="service-control-icon"><Gauge size={21} /></span><span><strong>{target.implementation || "Ookla Speedtest CLI"}</strong><small>{target.version || "版本待检测"}</small></span><div><Badge tone={target.online ? "good" : "neutral"}>{target.online ? "在线" : "离线"}</Badge><Badge tone={target.installed ? "info" : "neutral"}>{target.installed ? "CLI 就绪" : "未安装"}</Badge>{needsLicense ? <Badge tone="warn">需确认许可</Badge> : null}{needsUpgrade ? <Badge tone="warn">需升级 Agent</Badge> : null}{testing ? <Badge tone="warn">测速中</Badge> : null}</div></div>
      <div className="service-speedtest-metrics"><span><small>Ping</small><strong>{lineSpeedtestMetric(result?.ping_ms, "ms")}</strong></span><span><small>抖动</small><strong>{lineSpeedtestMetric(result?.jitter_ms, "ms")}</strong></span><span><small>下载</small><strong>↓ {lineSpeedtestMetric(result?.download_mbps, "Mbps")}</strong></span><span><small>上传</small><strong>↑ {lineSpeedtestMetric(result?.upload_mbps, "Mbps")}</strong></span><span><small>丢包</small><strong>{lineSpeedtestMetric(result?.packet_loss_percent, "%")}</strong></span></div>
      <div className="service-speedtest-route"><span><small>测试点</small><strong>{lineSpeedtestServer(result)}</strong></span><span><small>运营商 / 出口</small><strong>{result?.isp || "-"}{result?.egress_ip ? ` · ${result.egress_ip}` : ""}</strong></span><span><small>最近测速</small><strong>{result?.created_at || result?.timestamp ? relativeTime(result.created_at || result.timestamp) : "尚未测速"}</strong></span></div>
      {target.error ? <p className="service-speedtest-error">{target.error}</p> : null}
      <div className="dialog-actions">{!target.installed || needsLicense ? <Button onClick={() => { setLicenseAccepted(false); setLicenseOpen(true); }} disabled={!target.online || needsUpgrade || Boolean(working)}><HardDriveDownload size={16} />{needsLicense ? "确认许可" : "安装 Speedtest"}</Button> : <><IconButton label={`卸载 ${server.name} Ookla Speedtest`} onClick={() => setRemoveOpen(true)} disabled={!target.online || testing || Boolean(working)}><Trash2 size={16} /></IconButton><Button onClick={() => void run()} disabled={!target.online || needsUpgrade || testing || Boolean(working)}>{testing ? <Spinner label="测速中" /> : <><Play size={16} />开始测速</>}</Button></>}</div>
    </Surface>}
    {licenseOpen && target ? <Dialog title={target.installed ? "确认 Ookla Speedtest 许可" : "安装 Ookla Speedtest"} description={`目标服务器：${server.name}`} onClose={() => !working && setLicenseOpen(false)} dismissible={!working}><div className="form-stack service-speedtest-license"><label><input type="checkbox" checked={licenseAccepted} onChange={(event) => setLicenseAccepted(event.target.checked)} /><span>我确认本次使用符合 Ookla 的许可范围，并已阅读和接受其 <a href="https://www.speedtest.net/about/eula" target="_blank" rel="noreferrer">最终用户许可协议</a> 与 <a href="https://www.speedtest.net/about/privacy" target="_blank" rel="noreferrer">隐私政策</a>。</span></label><div className="dialog-actions"><Button variant="secondary" onClick={() => setLicenseOpen(false)} disabled={Boolean(working)}>取消</Button><Button onClick={() => void install()} disabled={!licenseAccepted || Boolean(working)}>{working === "install" ? <Spinner label="安装中" /> : <><HardDriveDownload size={16} />同意并继续</>}</Button></div></div></Dialog> : null}
    {removeOpen ? <ConfirmDialog title="卸载 Ookla Speedtest" description={`将从 ${server.name} 移除由面板管理的 Ookla Speedtest。`} confirmLabel="确认卸载" working={working === "remove"} onCancel={() => !working && setRemoveOpen(false)} onConfirm={() => void remove()} /> : null}
  </div>;
}

function InfoTile({ label, value, detail, icon }: { label: string; value: string; detail: string; icon: ReactNode }) {
  return <Surface className="service-info-tile"><span>{icon}</span><div><small>{label}</small><strong>{value}</strong><p>{detail}</p></div></Surface>;
}

function ServiceControlCard({ name, state, fallbackVersion, working, externallyManaged = false, embeddedCore = false, allowCoreMaintenance = true, onAction, onRemove }: { name: "Xray" | "Nginx"; state?: ServiceState; fallbackVersion?: string; working: string; externallyManaged?: boolean; embeddedCore?: boolean; allowCoreMaintenance?: boolean; onAction: (action: "start" | "stop" | "restart" | "install") => void; onRemove: () => void }) {
  const key = name.toLowerCase();
  const installed = state?.installed ?? (name === "Xray" && Boolean(fallbackVersion));
  const running = state?.running ?? false;
  const controlsLocked = Boolean(working) || externallyManaged;
  const xrayCoreLocked = name === "Xray" && (embeddedCore || !allowCoreMaintenance);
  const coreNote = embeddedCore ? "内嵌核心随 Agent 更新，不单独安装、更新或卸载。" : name === "Xray" && !allowCoreMaintenance ? "共享服务器的核心由拥有方控制端管理。" : "";
  const rawVersion = state?.version || fallbackVersion;
  const displayVersion = name === "Xray" ? cleanXrayVersion(rawVersion) : rawVersion;
  const activeAction = working.startsWith(`${key}-`) ? working.slice(key.length + 1) : "";
  const visualState = activeAction ? "working" : running ? "running" : installed ? "stopped" : "missing";
  const statusLabel = activeAction
    ? `${activeAction === "install" ? "安装" : activeAction === "remove" ? "卸载" : activeAction === "start" ? "启动" : activeAction === "stop" ? "停止" : "重启"}中`
    : running ? "运行中" : installed ? "已停止" : "未安装";
  const actionContent = (action: string, label: string, icon: ReactNode) => activeAction === action
    ? <Spinner label={`${label}中`} />
    : <>{icon}{label}</>;

  return <Surface className={`service-control-card is-${visualState}${externallyManaged ? " is-externally-managed" : ""}`}>
    <div className="service-control-summary">
      <div className="service-control-icon">{activeAction ? <RotateCw className="service-spin" size={20} /> : name === "Xray" ? <Network size={21} /> : <Server size={21} />}</div>
      <div className="service-control-main">
        <div><h3>{name}</h3><span className={`service-control-state is-${visualState}`} aria-live="polite">{activeAction ? <RotateCw className="service-spin" size={12} /> : !installed ? <Trash2 size={12} /> : <i />}{statusLabel}</span>{embeddedCore ? <Badge tone="info">内嵌核心</Badge> : null}{externallyManaged ? <Badge tone="info">系统托管</Badge> : null}</div>
        <p>{displayVersion ? `${name === "Xray" ? "v" : ""}${displayVersion}` : "未检测到版本信息"}</p>
        {coreNote ? <small>{coreNote}</small> : externallyManaged ? <small>服务操作已锁定，防止影响服务器上的现有网站。</small> : null}
      </div>
    </div>
    <div className={`service-control-actions${!installed ? " is-install" : ""}`}>
      {!installed ? (!xrayCoreLocked ? <Button onClick={() => onAction("install")} disabled={controlsLocked}>{actionContent("install", "安装", <Plus size={15} />)} {name}</Button> : null) : <>
        <Button variant="secondary" aria-label={`启动 ${name}`} onClick={() => onAction("start")} disabled={controlsLocked || running}>{actionContent("start", "启动", <Play size={15} />)}</Button>
        <Button variant="secondary" aria-label={`停止 ${name}`} onClick={() => onAction("stop")} disabled={controlsLocked || !running}>{actionContent("stop", "停止", <Square size={14} />)}</Button>
        <Button variant="secondary" aria-label={`重启 ${name}`} onClick={() => onAction("restart")} disabled={controlsLocked}>{actionContent("restart", "重启", <RotateCw size={15} />)}</Button>
        {!xrayCoreLocked ? <Button variant="danger" aria-label={`卸载 ${name}`} onClick={onRemove} disabled={controlsLocked}>{actionContent("remove", "卸载", <Trash2 size={15} />)}</Button> : null}
      </>}
    </div>
  </Surface>;
}
