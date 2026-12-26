import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { getViewCache, setViewCache } from "./view-cache";
import { ManagedInboundEditor, inferInboundIPVersionHint } from "./managed-inbound-editor";
import { createPortal } from "react-dom";
import QRCode from "qrcode";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ArrowLeft,
  ArrowRight,
  ArrowDownToLine,
  ArrowUpFromLine,
  ChevronRight,
  Cable,
  Check,
  ChevronDown,
  CirclePause,
  CirclePlay,
  Clock3,
  Clipboard,
  Copy,
  Download,
  Edit3,
  Eye,
  FileDown,
  Gauge,
  Globe2,
  HardDriveDownload,
  History,
  KeyRound,
  Link2,
  ListFilter,
  MapPin,
  MoreHorizontal,
  Network,
  Play,
  Plus,
  Power,
  PowerOff,
  QrCode,
  RefreshCw,
  RotateCcw,
  Route,
  Search,
  Server,
  Settings2,
  ShieldCheck,
  Shield,
  Shuffle,
  Tag,
  Terminal,
  Trash2,
  Upload,
  UserRound,
  Wifi,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import { api } from "./api";
import {
  ForwardWizard,
  ForwardEditDialog,
  extractList,
  forwardEntries,
  forwardEntry,
  type ForwardEntryAddress,
  forwardState,
  stateLabel,
  stateTone,
  copyToClipboard,
  resourceID,
  sameID,
  idempotencyKey,
  tunnelForGrant,
  type ForwardRule,
  type TunnelGrant,
  type TunnelTemplate,
} from "./forwarding-management";
import { forwardingOrderGroups, forwardingRows, forwardingTargetID, isForwardingEntry } from "./node-forwarding-view";
import {
  PortCheckHint,
  isPortCheckBlocking,
  portCheckNetworkForProtocol,
  useDebouncedPortCheck,
} from "./port-check";
import {
  formatProxyToClashJSON,
  formatProxyToClashYAML,
  parseClashProxyInput,
  readClashYAMLStyle,
  saveClashYAMLStyle,
  type ClashYAMLStyle,
} from "./clash-yaml";
import {
  buildManagedInboundRequest,
  buildManagedWireGuardClientProfile,
  buildManagedWireGuardClientConfig,
  buildManagedWireGuardInbound,
  isManagedGRPCProtocol,
  isManagedPlainWSProtocol,
  isManagedRealityProtocol,
  isManagedUUIDProtocol,
  isManagedWSSProtocol,
  isShadowsocksClassicMultiUserCipher,
  isShadowsocks2022Cipher,
  shadowsocks2022ChaChaCipher,
  managedProtocolOptions,
  newManagedInboundDraft,
  protocolBadgeText,
  protocolDefaults,
  randomBase64,
  createManagedUUID,
  randomHex,
  type ManagedInboundDraft,
  type ManagedProtocol,
  type ManagedProtocolFamily,
} from "./managed-node-presets";
import type { ManagedGrantProtocol, ManagedGrantProtocolProfile } from "./managed-grant-protocols";
import { OutboundPolicyEditor, hasOutboundPolicy, type OutboundPolicy } from "./node-outbound-policy";
import { generateWireGuardKeyPair } from "./xray-inbound-presets";
import {
  certificateMatchRankForHost,
  defaultDomainAndCertificateForTLS,
  findBestMatchingCertificate,
  isTLSCertificateUsable,
  managedCertificateCoversServer,
  managedCertificateNameMatchesHost as matchCertificateNameToHost,
  managedTLSHostnameForCertificate as resolveTLSHostnameForCertificate,
} from "./tls-cert-match";
import { SelfServiceNodes } from "./self-service-nodes";
import type { NodeItem, RemoteServer, ServerListResponse } from "./types";
import { isPortableServer } from "./types";
import { CountryFlag, normalizeCountryCode } from "./country-flag";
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
} from "./ui";
import "./nodes-workbench.css";

export type NodesWorkbenchNotify = (message: string, tone?: "success" | "error") => void;

export interface NodesWorkbenchProps {
  isAdmin: boolean;
  notify: NodesWorkbenchNotify;
}

export interface WorkbenchNode {
  id: number;
  raw_url: string;
  node_name: string;
  protocol: string;
  parsed_config: string;
  clash_config: string;
  managed_multi_user?: boolean;
  credential_state?: "ready" | "pending";
  enabled: boolean;
  tag: string;
  tags?: string[];
  original_server: string;
  original_domain: string;
  inbound_tag: string;
  chain_proxy_node_id?: number | null;
  node_type?: string;
  parent_node_id?: number | null;
  forward_node_id?: number | null;
  forward_target_host?: string;
  routed_outbound_tag?: string;
  routed_owner?: string;
  created_by?: string;
  relay_orig_server?: string;
  relay_orig_port?: number;
  outbound_policy?: OutboundPolicy;
  traffic_used?: number;
  traffic_uplink?: number;
  traffic_downlink?: number;
  created_at?: string;
  updated_at?: string;
}

interface SpeedResult {
  id: number;
  node_id: number;
  node_name: string;
  source: "master_local" | "home_tester" | string;
  down_mbps: number;
  latency_ms: number;
  test_bytes: number;
  status: "running" | "ok" | "failed" | string;
  error?: string;
  egress_ip?: string;
  tested_by?: string;
  created_at: string;
}

interface SpeedTester {
  id: number;
  name: string;
  created_by?: string;
  online: boolean;
  last_seen?: string;
  created_at?: string;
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

interface TCPingResult {
  success: boolean;
  latency: number;
  error?: string;
  loading?: boolean;
  probe?: string;
}

interface NodeURI {
  username: string;
  node_id: number;
  node_name: string;
  protocol: string;
  node_type: string;
  uri: string;
}

interface ExternalSubscription {
  id: number;
  username?: string;
  name: string;
  url: string;
  user_agent: string;
  node_count: number;
  last_sync_at?: string | null;
  upload: number;
  download: number;
  total: number;
  expire?: string | null;
  traffic_mode: string;
  created_at?: string;
  updated_at?: string;
}

interface ParseNodesResponse {
  proxies?: Record<string, unknown>[];
  suggested_tag?: string;
}

interface TempSubscriptionResponse {
  id: string;
  url: string;
  max_access: number;
  expire_at: string;
}

type SortMode = "recent" | "custom" | "name" | "protocol" | "server" | "traffic" | "latency" | "speed";
type SourceFilter = "all" | "managed" | "imported" | "routed";
type WorkbenchDialog =
  | { kind: "managed-create"; initialServerID?: number }
  | { kind: "edit"; node: WorkbenchNode }
  | { kind: "config"; node: WorkbenchNode; readOnly?: boolean }
  | { kind: "import" }
  | { kind: "relay"; node: WorkbenchNode }
  | { kind: "anydoor"; node: WorkbenchNode }
  | { kind: "chain"; node: WorkbenchNode }
  | { kind: "resolve"; node: WorkbenchNode }
  | { kind: "region"; node: WorkbenchNode }
  | { kind: "rename"; nodes: WorkbenchNode[] }
  | { kind: "tags"; nodes: WorkbenchNode[] }
  | { kind: "speed"; nodeIDs: number[] }
  | { kind: "history"; nodeID?: number }
  | { kind: "uris" }
  | { kind: "subscriptions" }
  | { kind: "testers" }
  | { kind: "route"; node: WorkbenchNode }
  | {
      kind: "qr";
      node: WorkbenchNode;
      overrideAddress?: { host?: string; port?: number };
      displayName?: string;
      protocolLabel?: string;
    }
  | { kind: "temp-sub"; nodes: WorkbenchNode[] }
  | { kind: "duplicates"; groups: DuplicateNodeGroup[] }
  | null;

interface DuplicateNodeGroup {
  key: string;
  nodes: WorkbenchNode[];
}

interface PendingAction {
  title: string;
  description: string;
  confirmLabel: string;
  tone?: "danger" | "primary";
  run: () => Promise<void>;
}

interface UserNodeConfig extends Record<string, unknown> {
  node_order?: number[];
}

interface UserRoutedOutboundStatus {
  items?: WorkbenchNode[];
  enabled: boolean;
  quota: { used: number; max: number };
  daily: { used: number; max: number };
}

const protocols = ["vmess", "vless", "trojan", "ss", "socks5", "http", "hysteria2", "tuic", "anytls", "wireguard", "chitanda", "tsubasa"];

function isSnellProxy(proxy: Record<string, unknown>): boolean {
  return String(proxy.type || proxy.protocol || "").trim().toLowerCase() === "snell";
}

export interface ManagedCertificate {
  id: number;
  domain: string;
  status: string;
  expiry_date?: string | null;
  remote_server_id?: number;
  dns_names?: string[];
}

interface X25519Response {
  privateKey?: string;
  publicKey?: string;
  success?: boolean;
  error?: string;
}

interface RealityDomainProbe {
  domain: string;
  success?: boolean;
  latency_ms?: number;
}

interface ManagedCreateResponse {
  outbound_policy_warning?: string;
  success?: boolean;
  error?: string;
  message?: string;
  warning?: string;
  runtime_warning?: string;
  node_id?: number;
  node?: WorkbenchNode;
}

interface ManagedWireGuardCreateResponse extends ManagedCreateResponse {
  client_config?: string;
}

interface WireGuardCreatedState {
  clientConfig: string;
  filename: string;
}

interface ManagedInboundInventoryResponse {
  inbounds?: Array<{
    tag?: string;
    protocol?: string;
    port?: number;
    uplink?: number;
    downlink?: number;
  }>;
}

interface UserManagedCreationGrant {
  id: number;
  state: string;
  expires_at?: string | null;
  max_active_nodes?: number;
  active_node_count?: number;
  speed_limit_mbps?: number;
  connection_limit?: number;
  traffic_limit_bytes?: number;
  billing_mode?: string;
  allowed_protocols?: ManagedGrantProtocol[];
  allowed_protocol_profiles?: ManagedGrantProtocolProfile[];
}

interface UserManagedCreationServer extends RemoteServer {
  grant: UserManagedCreationGrant;
  inbound_error?: string;
}

interface UserManagedCreationContext {
  servers?: UserManagedCreationServer[];
  certificates?: ManagedCertificate[];
  creations?: UserManagedCreation[];
}

interface UserManagedCreation {
  id: number;
  grant_id?: number;
  node_id?: number;
  node_name?: string;
  server_id?: number;
  inbound_tag?: string;
}

function readConfig(node: WorkbenchNode): Record<string, unknown> {
  for (const raw of [node.clash_config, node.parsed_config]) {
    if (!raw?.trim()) continue;
    try {
      const config = parseClashProxyInput(raw);
      if (Object.keys(config).length > 0) return config;
    } catch { /* Keep trying fallbacks. */ }
  }
  return {};
}

function stableJSONValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableJSONValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, entry]) => [key, stableJSONValue(entry)]));
}

export function nodeDuplicateIdentity(node: WorkbenchNode): string {
  const config = { ...readConfig(node) };
  delete config.name;
  if (Object.keys(config).length === 0) return `unknown-node:${node.id}`;
  return JSON.stringify(stableJSONValue(config));
}

function nodeAddress(node: WorkbenchNode): { host: string; port: number } {
  const config = readConfig(node);
  return { host: typeof config.server === "string" ? config.server : "", port: Number(config.port) || 0 };
}

function resolveNodeIPAddresses(
  node: WorkbenchNode,
  server?: RemoteServer,
  servers: RemoteServer[] = [],
): { ipv4: string; ipv6: string } {
  const matched = server || (
    node.original_server
      ? servers.find(s => s.name === node.original_server || String(s.id) === node.original_server)
      : undefined
  ) || servers.find(s => {
    const host = nodeAddress(node).host?.trim().toLowerCase();
    return Boolean(host && (
      s.ip_address?.trim().toLowerCase() === host ||
      s.ip_address_v6?.trim().toLowerCase() === host ||
      s.domain?.trim().toLowerCase() === host
    ));
  });

  const configHost = nodeAddress(node).host;
  let ipv4 = matched?.ip_address || "";
  let ipv6 = matched?.ip_address_v6 || "";

  if (!ipv4 && configHost && !configHost.includes(":")) {
    ipv4 = configHost;
  }
  if (!ipv6 && configHost && configHost.includes(":")) {
    ipv6 = configHost.replace(/^\[|\]$/g, "");
  }

  return { ipv4, ipv6 };
}

function IPVersionSlider({
  value,
  onChange,
  ipv4,
  ipv6,
}: {
  value: "v4" | "v6";
  onChange: (v: "v4" | "v6") => void;
  ipv4: string;
  ipv6: string;
}) {
  const hasV6 = Boolean(ipv6 && ipv6.trim());
  return (
    <div className="nw-ip-slider-container">
      <div className="nw-ip-slider" role="tablist" aria-label="IP 版本切换">
        <div className={`nw-ip-slider-thumb ${value === "v6" ? "is-v6" : ""}`} />
        <button
          type="button"
          role="tab"
          aria-selected={value === "v4"}
          className={`nw-ip-slider-btn ${value === "v4" ? "is-active" : ""}`}
          onClick={() => onChange("v4")}
        >
          <span className="nw-ip-slider-title">IPv4 地址</span>
          <span className="nw-ip-slider-sub" title={ipv4 || undefined}>{ipv4 || "默认公网 IPv4"}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={value === "v6"}
          disabled={!hasV6}
          title={!hasV6 ? "该节点服务器暂无 IPv6 地址" : undefined}
          className={`nw-ip-slider-btn ${value === "v6" ? "is-active" : ""}`}
          onClick={() => { if (hasV6) onChange("v6"); }}
        >
          <span className="nw-ip-slider-title">
            IPv6 地址
            {!hasV6 ? <span className="nw-ip-slider-badge">无 IPv6</span> : null}
          </span>
          <span className="nw-ip-slider-sub" title={hasV6 ? ipv6 : undefined}>{hasV6 ? ipv6 : "未配置或不支持"}</span>
        </button>
      </div>
    </div>
  );
}

function tcpingResultLabel(result: TCPingResult | undefined): string {
  if (result?.loading) return "测试中";
  if (result?.success && result.probe === "mihomo_url_test") return `${result.latency.toFixed(1)} ms · 代理实测`;
  if (result?.success) return `${result.latency.toFixed(1)} ms`;
  if (result?.error) return "失败";
  return "测延迟";
}

function tcpingResultTitle(result: TCPingResult | undefined): string {
  if (result?.error) return result.error;
  if (result?.success && result.probe === "mihomo_url_test") {
    return `Mihomo HTTPS 204 代理实测：${result.latency.toFixed(1)} ms，包含协议握手、代理出口和测试站响应，不是纯网络 RTT`;
  }
  if (result?.success) return `延迟测试完成：${result.latency.toFixed(1)} ms`;
  return "点击使用 Mihomo 发起 HTTPS 204 代理实测；包含协议握手、代理出口和测试站响应，不是纯网络 RTT";
}

function isIPHost(host: string): boolean {
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(":");
}

function nodeTags(node: WorkbenchNode): string[] {
  const tags = Array.isArray(node.tags) ? node.tags.filter(Boolean) : [];
  if (tags.length) return tags;
  return node.tag ? [node.tag] : [];
}

function nodeSource(node: WorkbenchNode): Exclude<SourceFilter, "all"> {
  if (node.node_type === "routed") return "routed";
  if (node.original_server && node.inbound_tag) return "managed";
  return "imported";
}

export interface WorkbenchServerRow {
  key: string;
  name: string;
  server?: RemoteServer;
  isExternal?: boolean;
  isRouted?: boolean;
  nodes: WorkbenchNode[];
  enabledCount: number;
  protocols: string[];
  connected: boolean;
  endpoint: string;
  countryCode?: string;
  uploadSpeed: number;
  downloadSpeed: number;
  trafficUsed: number;
  trafficLimit: number;
  lastHeartbeat?: string;
}

export function inferCountryCode(serverName: string, nodes: WorkbenchNode[] = [], explicitCode?: string): string | undefined {
  if (explicitCode) {
    const normalized = normalizeCountryCode(explicitCode);
    if (normalized) return normalized;
  }
  const match = serverName.match(/(?:^|[-_])(hk|jp|tw|kr|us|sg|ru|gb|de|fr|ca|au|in|nl)(?:[-_]|$)/i);
  if (match) return match[1].toUpperCase();
  for (const node of nodes) {
    for (const tag of nodeTags(node)) {
      const normalized = normalizeCountryCode(tag);
      if (normalized) return normalized;
    }
  }
  return undefined;
}

export function nodeServerName(node: WorkbenchNode): string {
  const srv = node.original_server?.trim();
  if (srv) return srv;
  if (node.node_type === "routed") return "路由出站";
  return "外部导入";
}

function nodeProtocolKey(protocol: string): string {
  switch (protocol.trim().toLowerCase()) {
    case "shadowsocks": return "ss";
    case "socks": return "socks5";
    case "wg": return "wireguard";
    case "hysteria":
    case "hy2": return "hysteria2";
    case "chitanda": return "chitanda";
    case "tsubasa": return "tsubasa";
    case "dokodemo-door":
    case "anydoor":
    case "tunnel": return "tunnel";
    default: return protocol.trim().toLowerCase();
  }
}

function isTunnelNode(node: WorkbenchNode | undefined): boolean {
  return isForwardingEntry(node);
}

function displayedNodeProtocol(node: WorkbenchNode): string {
  return isTunnelNode(node) ? "tunnel" : nodeProtocolKey(node.protocol);
}

function chitandaFallbackType(fallback?: string): string {
  const fb = (fallback || "").trim();
  if (!fb || fb === "default" || fb === "builtin" || fb === "embed") return "default";
  if (fb === "127.0.0.1:80") return "127.0.0.1:80";
  if (fb === "127.0.0.1:8080") return "127.0.0.1:8080";
  if (fb === "unix:/run/nginx.sock") return "unix:/run/nginx.sock";
  if (fb === "/var/www/html") return "/var/www/html";
  return "custom";
}

function ChitandaFallbackControl({
  value,
  onChange,
}: {
  value?: string;
  onChange: (val: string) => void;
}) {
  const currentType = chitandaFallbackType(value);
  const isBuiltinDefault = currentType === "default" || !value || value === "default" || value === "builtin" || value === "embed";

  return (
    <Field label="隐藏伪装站 (Fallback 目标)" hint="主动探测或非法握手时回退防探测目标">
      <div style={{ display: "flex", gap: "8px" }}>
        <select
          aria-label="回退目标预设模板"
          style={{ width: "45%" }}
          value={currentType}
          onChange={(event) => {
            const val = event.target.value;
            if (val === "default") {
              onChange("default");
            } else if (val === "127.0.0.1:80") {
              onChange("127.0.0.1:80");
            } else if (val === "127.0.0.1:8080") {
              onChange("127.0.0.1:8080");
            } else if (val === "unix:/run/nginx.sock") {
              onChange("unix:/run/nginx.sock");
            } else if (val === "/var/www/html") {
              onChange("/var/www/html");
            } else {
              if (isBuiltinDefault) {
                onChange("");
              }
            }
          }}
        >
          <option value="default">🏢 内置防探测默认页</option>
          <option value="127.0.0.1:80">🌐 本地端口反代 (80)</option>
          <option value="127.0.0.1:8080">🌐 本地端口反代 (8080)</option>
          <option value="unix:/run/nginx.sock">🔌 Nginx UDS 反代</option>
          <option value="/var/www/html">📁 本地静态目录</option>
          <option value="custom">✏️ 自定义目标</option>
        </select>
        <input
          aria-label="回退目标地址"
          style={{ width: "55%" }}
          value={value ?? "default"}
          onChange={(event) => onChange(event.target.value.trim())}
          placeholder="default 或 127.0.0.1:8080"
        />
      </div>
      {isBuiltinDefault && (
        <div style={{ fontSize: "12px", color: "#52c41a", marginTop: "5px", display: "flex", alignItems: "center", gap: "4px" }}>
          <Check size={14} /> 已启用 Vanguard Global Operations Hub 内置伪装 ERP 响应式门户
        </div>
      )}
    </Field>
  );
}

function MarqueeLine({
  children,
  title,
  className = "",
}: {
  children: ReactNode;
  title?: string;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLSpanElement | null>(null);
  const [overflowPx, setOverflowPx] = useState(0);

  useEffect(() => {
    const measure = () => {
      const container = containerRef.current;
      const track = trackRef.current;
      if (!container || !track) return;
      const diff = Math.ceil(track.scrollWidth - container.clientWidth);
      setOverflowPx(diff > 2 ? diff : 0);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    if (containerRef.current) observer.observe(containerRef.current);
    if (trackRef.current) observer.observe(trackRef.current);
    return () => observer.disconnect();
  }, [children]);

  const durationSeconds = Math.max(5, Math.min(18, 4 + overflowPx / 18));

  return (
    <div
      ref={containerRef}
      title={title}
      className={`nw-marquee-box ${overflowPx > 0 ? "is-overflowing" : ""} ${className}`.trim()}
    >
      <span
        ref={trackRef}
        className="nw-marquee-track"
        style={
          overflowPx > 0
            ? ({
                "--marquee-offset": `-${overflowPx}px`,
                "--marquee-duration": `${durationSeconds.toFixed(1)}s`,
              } as CSSProperties)
            : undefined
        }
      >
        {children}
      </span>
    </div>
  );
}

function nodePayload(node: WorkbenchNode, patch: Partial<WorkbenchNode> = {}) {
  const next = { ...node, ...patch };
  const renameConfig = (raw: string) => {
    if (!patch.node_name || patch.node_name === node.node_name) return raw;
    try {
      const parsed = JSON.parse(raw || "{}");
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return raw;
      parsed.name = patch.node_name;
      return JSON.stringify(parsed);
    } catch { return raw; }
  };
  return {
    raw_url: next.raw_url || "",
    node_name: next.node_name,
    protocol: next.protocol,
    parsed_config: renameConfig(next.parsed_config),
    clash_config: renameConfig(next.clash_config),
    enabled: next.enabled,
    tag: next.tag || nodeTags(next)[0] || "",
    tags: nodeTags(next),
    inbound_tag: next.inbound_tag || "",
    chain_proxy_node_id: next.chain_proxy_node_id ?? null,
    outbound_policy: next.outbound_policy,
  };
}

function reconcileNodeOrder(order: number[] | undefined, nodes: WorkbenchNode[]): number[] {
  const visibleIDs = new Set(nodes.map((node) => node.id));
  const seen = new Set<number>();
  const result: number[] = [];
  for (const id of order ?? []) {
    if (!visibleIDs.has(id) || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  for (const node of nodes) if (!seen.has(node.id)) result.push(node.id);
  return result;
}

function formatDate(value?: string | null): string {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString("zh-CN", { hour12: false }) : value;
}

function speedTone(result?: SpeedResult): "good" | "warn" | "bad" | "neutral" {
  if (result?.status === "ok") return "good";
  if (result?.status === "running") return "warn";
  if (result?.status === "failed") return "bad";
  return "neutral";
}

function resultLabel(result?: SpeedResult): string {
  if (!result) return "未测速";
  if (result.status === "running") return "进行中";
  if (result.status === "failed") return "失败";
  return result.down_mbps > 0 ? `${result.down_mbps.toFixed(1)} Mbps` : `${result.latency_ms} ms`;
}

async function copyText(value: string): Promise<void> {
  if (!navigator.clipboard) throw new Error("clipboard unavailable");
  await navigator.clipboard.writeText(value);
}

function safeDownloadBasename(value: string): string {
  return value.trim().replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").slice(0, 80) || "node";
}

function downloadText(filename: string, content: string): void {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.hidden = true;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

interface NodesWorkbenchCache {
  nodes: WorkbenchNode[];
  latest: Record<number, SpeedResult>;
  userConfig: UserNodeConfig | null;
  userRouted: UserRoutedOutboundStatus | null;
  userCreationContext: UserManagedCreationContext | null;
  remoteServers: RemoteServer[];
  forwards: ForwardRule[];
  templates: TunnelTemplate[];
  userGrants: TunnelGrant[];
}

export function NodesWorkbench({ isAdmin, notify }: NodesWorkbenchProps) {
  const cacheKey = isAdmin ? "nodes:admin" : "nodes:user";
  const initialCache = useMemo(() => getViewCache<NodesWorkbenchCache>(cacheKey), [cacheKey]);
  const cacheDraftRef = useRef<NodesWorkbenchCache>(initialCache ?? {
    nodes: [],
    latest: {},
    userConfig: null,
    userRouted: null,
    userCreationContext: null,
    remoteServers: [],
    forwards: [],
    templates: [],
    userGrants: [],
  });
  const [nodes, setNodes] = useState<WorkbenchNode[]>(() => initialCache?.nodes ?? []);
  const [latest, setLatest] = useState<Record<number, SpeedResult>>(() => initialCache?.latest ?? {});
  const [tcping, setTCPing] = useState<Record<string | number, TCPingResult>>({});
  const [userConfig, setUserConfig] = useState<UserNodeConfig | null>(() => initialCache?.userConfig ?? null);
  const [userRouted, setUserRouted] = useState<UserRoutedOutboundStatus | null>(() => initialCache?.userRouted ?? null);
  const [userCreationContext, setUserCreationContext] = useState<UserManagedCreationContext | null>(() => initialCache?.userCreationContext ?? null);
  const [userCreationError, setUserCreationError] = useState("");
  const [manualOrder, setManualOrder] = useState<number[]>(() => initialCache ? reconcileNodeOrder(initialCache.userConfig?.node_order, initialCache.nodes) : []);
  const [orderDirty, setOrderDirty] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);
  const orderDirtyRef = useRef(false);
  const [loading, setLoading] = useState(() => !initialCache);
  const [error, setError] = useState("");
  const [viewMode, setViewMode] = useState<"nodes" | "servers">(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("relaydock-nodes-view-mode");
      if (saved === "servers" || saved === "nodes") return saved;
    }
    return "nodes";
  });
  const [selectedServerName, setSelectedServerName] = useState<string | null>(null);
  const [expandedServers, setExpandedServers] = useState<Set<string>>(() => new Set());
  const [remoteServers, setRemoteServers] = useState<RemoteServer[]>(() => initialCache?.remoteServers ?? []);
  const [search, setSearch] = useState("");
  const [source, setSource] = useState<SourceFilter>("all");
  const [server, setServer] = useState("all");
  const [protocol, setProtocol] = useState("all");
  const [tag, setTag] = useState("all");
  const [sort, setSort] = useState<SortMode>("recent");
  const [enabledOnly, setEnabledOnly] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [forwards, setForwards] = useState<ForwardRule[]>(() => initialCache?.forwards ?? []);
  const [templates, setTemplates] = useState<TunnelTemplate[]>(() => initialCache?.templates ?? []);
  const [userGrants, setUserGrants] = useState<TunnelGrant[]>(() => initialCache?.userGrants ?? []);
  const [editingForward, setEditingForward] = useState<ForwardRule | undefined>();
  const [deletingForward, setDeletingForward] = useState<ForwardRule | undefined>();
  const [workingForwardID, setWorkingForwardID] = useState<string | number | null>(null);
  const [forwardWizardOpen, setForwardWizardOpen] = useState(false);
  const [wizardTargetNodeID, setWizardTargetNodeID] = useState<number | undefined>();
  const [dialog, setDialog] = useState<WorkbenchDialog>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [working, setWorking] = useState(false);
  const [showTools, setShowTools] = useState(false);
  const toolMenuRef = useRef<HTMLDivElement>(null);
  const toolButtonRef = useRef<HTMLButtonElement>(null);
  const loadRequestRef = useRef(0);

  const load = useCallback(async (quiet = false) => {
    const requestID = ++loadRequestRef.current;
    if (!quiet) setLoading(true);
    setError("");
    if (!isAdmin) setUserCreationError("");

    const persistCache = (patch: Partial<NodesWorkbenchCache>) => {
      cacheDraftRef.current = { ...cacheDraftRef.current, ...patch };
      setViewCache(cacheKey, cacheDraftRef.current);
    };

    // 全部请求同时发出，但只阻塞首屏渲染所必需的核心数据（节点列表 + 用户配置），
    // 测速/服务器/转发/隧道模板到达后渐进回填，避免任一慢接口拖慢整个模块打开。
    const nodePromise = api.get<{ nodes?: WorkbenchNode[] }>("/api/admin/nodes");
    const configPromise = api.get<UserNodeConfig>("/api/user/config");
    const routedPromise = isAdmin ? Promise.resolve(null) : api.get<UserRoutedOutboundStatus>("/api/user/routed-outbound");
    const speedPromise = isAdmin
      ? api.get<{ results?: SpeedResult[] | null }>("/api/admin/speedtest/results?latest=1").catch(() => ({ results: [] }))
      : Promise.resolve({ results: [] as SpeedResult[] });
    const creationPromise = isAdmin
      ? Promise.resolve({ context: null as UserManagedCreationContext | null, error: "" })
      : api.get<UserManagedCreationContext>("/api/user/managed-node-creation")
        .then((context) => ({ context, error: "" }))
        .catch((reason) => ({ context: null as UserManagedCreationContext | null, error: reasonMessage(reason, "服务器创建授权加载失败") }));
    const serverPromise = isAdmin
      ? api.get<ServerListResponse>("/api/admin/remote-servers").catch(() => ({ success: false, servers: [] }))
      : Promise.resolve({ success: true, servers: [] as RemoteServer[] });
    const forwardPromise = api.get<{ forwards?: ForwardRule[] }>(isAdmin ? "/api/admin/forwards" : "/api/user/forwards").catch(() => ({ forwards: [] as ForwardRule[] }));
    const templateOrGrantPromise = isAdmin
      ? api.get<unknown>("/api/admin/tunnel-templates").catch(() => ({ templates: [] }))
      : api.get<unknown>("/api/user/tunnel-grants").catch(() => ({ grants: [] }));

    void speedPromise.then((speedResponse) => {
      if (requestID !== loadRequestRef.current) return;
      const nextLatest = Object.fromEntries((speedResponse.results ?? []).map((item) => [item.node_id, item]));
      setLatest(nextLatest);
      persistCache({ latest: nextLatest });
    });
    void Promise.all([serverPromise, creationPromise]).then(([serverResponse, creationResponse]) => {
      if (requestID !== loadRequestRef.current) return;
      const nextServers = serverResponse?.servers ?? creationResponse?.context?.servers ?? [];
      setUserCreationContext(creationResponse.context);
      setUserCreationError(creationResponse.error);
      setRemoteServers(nextServers);
      persistCache({ userCreationContext: creationResponse.context, remoteServers: nextServers });
    });
    void forwardPromise.then((forwardResponse) => {
      if (requestID !== loadRequestRef.current) return;
      const nextForwards = forwardResponse?.forwards ?? [];
      setForwards(nextForwards);
      persistCache({ forwards: nextForwards });
    });
    void templateOrGrantPromise.then((templateOrGrantPayload) => {
      if (requestID !== loadRequestRef.current) return;
      if (isAdmin) {
        const nextTemplates = extractList<TunnelTemplate>(templateOrGrantPayload, "tunnels", "templates");
        setTemplates(nextTemplates);
        persistCache({ templates: nextTemplates });
      } else {
        const grts = extractList<TunnelGrant>(templateOrGrantPayload, "grants", "tunnel_grants");
        const nextTemplates = grts.map((g) => tunnelForGrant(g, [])).filter((item): item is TunnelTemplate => Boolean(item));
        setUserGrants(grts);
        setTemplates(nextTemplates);
        persistCache({ userGrants: grts, templates: nextTemplates });
      }
    });

    try {
      const [nodeResponse, configResponse, routedResponse] = await Promise.all([
        nodePromise,
        configPromise,
        routedPromise,
      ]);
      if (requestID !== loadRequestRef.current) return;
      const list = nodeResponse.nodes ?? [];
      setNodes(list);
      setUserConfig(configResponse);
      setUserRouted(routedResponse);
      setManualOrder((current) => reconcileNodeOrder(orderDirtyRef.current ? current : configResponse.node_order, list));
      setSelected((current) => new Set([...current].filter((id) => list.some((node) => node.id === id))));
      persistCache({ nodes: list, userConfig: configResponse, userRouted: routedResponse });
    } catch (reason) {
      if (requestID !== loadRequestRef.current) return;
      setError(reason instanceof Error ? reason.message : "节点列表加载失败");
    } finally {
      if (requestID === loadRequestRef.current) setLoading(false);
    }
  }, [cacheKey, isAdmin]);

  const activeGrants: TunnelGrant[] = useMemo(() => {
    if (isAdmin) {
      const activeTemplates = templates.filter((t) => (t.state || "active") === "active");
      return activeTemplates.map((t) => ({
        id: `admin_auto_${resourceID(t)}`,
        public_id: `admin_auto_${resourceID(t)}`,
        username: typeof userConfig?.username === "string" ? userConfig.username : "admin",
        tunnel_id: resourceID(t),
        tunnel: t,
        enabled: true,
        effective_state: "active" as const,
        state: "active",
        max_active_forwards: 100,
        route: t.hops || t.route,
      }));
    }
    return userGrants.filter(
      (grant) =>
        (grant.effective_state ||
          grant.state ||
          (grant.enabled === false ? "suspended" : "active")) === "active",
    );
  }, [isAdmin, templates, userGrants, userConfig?.username]);

  const forwardsByTargetNodeID = useMemo(() => {
    const map = new Map<number, ForwardRule[]>();
    for (const fwd of forwards) {
      const targetID = fwd.target_node_id;
      if (targetID && Number(targetID) > 0) {
        const list = map.get(Number(targetID)) || [];
        list.push(fwd);
        map.set(Number(targetID), list);
      }
    }
    return map;
  }, [forwards]);

  const copyForwardEntry = async (fwd: ForwardRule, selected?: ForwardEntryAddress) => {
    const entry = selected ?? forwardEntry(fwd, remoteServers, templates);
    if (!entry.host || !entry.port) {
      notify("入口尚未生成，请稍后重试", "error");
      return;
    }
    const text = `${entry.host}:${entry.port}`;
    const ok = await copyToClipboard(text);
    if (ok) {
      notify(`入口已复制：${text}`);
    } else {
      notify(`复制受限，入口地址为：${text}`);
    }
  };

  const toggleForwardStatus = async (fwd: ForwardRule) => {
    const state = forwardState(fwd);
    const action = state === "active" ? "suspend" : "resume";
    setWorkingForwardID(fwd.id);
    try {
      const endpoint = isAdmin
        ? `/api/admin/forwards/${encodeURIComponent(resourceID(fwd))}/${action}`
        : `/api/user/forwards/${encodeURIComponent(resourceID(fwd))}/${action}`;
      await api.post(endpoint, {}, { idempotencyKey: idempotencyKey() });
      notify(action === "suspend" ? "转发已暂停" : "转发恢复任务已提交");
      await load(true);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "状态操作失败", "error");
    } finally {
      setWorkingForwardID(null);
    }
  };

  const retryForward = async (fwd: ForwardRule) => {
    setWorkingForwardID(fwd.id);
    try {
      const endpoint = isAdmin
        ? `/api/admin/forwards/${encodeURIComponent(resourceID(fwd))}/retry`
        : `/api/user/forwards/${encodeURIComponent(resourceID(fwd))}/retry`;
      await api.post(endpoint, {}, { idempotencyKey: idempotencyKey() });
      notify("转发重试任务已提交");
      await load(true);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "重试失败", "error");
    } finally {
      setWorkingForwardID(null);
    }
  };

  const openCreateTunnelForward = (node: WorkbenchNode) => {
    if (activeGrants.length === 0) {
      notify(
        isAdmin
          ? "暂无可用隧道，请先在隧道模板中创建并启用隧道"
          : "暂无可用的隧道授权，请联系管理员分配隧道",
        "error",
      );
      return;
    }
    setWizardTargetNodeID(node.id);
    setForwardWizardOpen(true);
  };

  const openForwardConfig = (targetNode: WorkbenchNode, forward: ForwardRule) => {
    const entry = forwardEntry(forward, remoteServers, templates);
    let clashConfig = targetNode.clash_config || "{}";
    try {
      const parsed = parseClashProxyInput(clashConfig);
      parsed.name = forward.name;
      if (entry.host) parsed.server = entry.host;
      if (entry.port) parsed.port = entry.port;
      clashConfig = JSON.stringify(parsed);
    } catch {
      // fallback
    }
    const syntheticNode: WorkbenchNode = {
      ...targetNode,
      node_name: forward.name,
      clash_config: clashConfig,
    };
    setDialog({ kind: "config", node: syntheticNode, readOnly: true });
  };

  useEffect(() => { void load(Boolean(initialCache)); }, [initialCache, load]);
  useEffect(() => {
    if (!showTools) return;
    const closeOnPointerDown = (event: PointerEvent) => {
      if (!toolMenuRef.current?.contains(event.target as Node)) setShowTools(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setShowTools(false);
      window.requestAnimationFrame(() => toolButtonRef.current?.focus());
    };
    document.addEventListener("pointerdown", closeOnPointerDown);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnPointerDown);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [showTools]);
  const focusToolItem = useCallback((last = false) => {
    window.requestAnimationFrame(() => {
      const items = Array.from(toolMenuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
      if (!items.length) return;
      (last ? items[items.length - 1] : items[0]).focus();
    });
  }, []);
  const openTools = useCallback((last = false) => {
    setShowTools(true);
    focusToolItem(last);
  }, [focusToolItem]);
  const chooseTool = useCallback((next: Exclude<WorkbenchDialog, null>) => {
    // Dialog focus restoration uses the active trigger as its opener.
    toolButtonRef.current?.focus();
    setShowTools(false);
    setDialog(next);
  }, []);
  const onToolMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    if (!items.length) return;
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        items[(current + 1 + items.length) % items.length].focus();
        break;
      case "ArrowUp":
        event.preventDefault();
        items[(current - 1 + items.length) % items.length].focus();
        break;
      case "Home":
        event.preventDefault();
        items[0].focus();
        break;
      case "End":
        event.preventDefault();
        items[items.length - 1].focus();
        break;
      case "Escape":
        event.preventDefault();
        setShowTools(false);
        toolButtonRef.current?.focus();
        break;
      case "Tab":
        setShowTools(false);
        break;
      default:
        break;
    }
  };
  const hasRunning = Object.values(latest).some((result) => result.status === "running");
  useEffect(() => {
    if (!hasRunning) return;
    let inFlight = false;
    const poll = async () => {
      if (inFlight) return;
      inFlight = true;
      try { await load(true); }
      finally { inFlight = false; }
    };
    const timer = window.setInterval(() => void poll(), 1800);
    return () => window.clearInterval(timer);
  }, [hasRunning, load]);

  const changeViewMode = (mode: "nodes" | "servers") => {
    setViewMode(mode);
    setSelectedServerName(null);
    if (typeof window !== "undefined") {
      localStorage.setItem("relaydock-nodes-view-mode", mode);
    }
  };

  const toggleExpandServer = (name: string) => {
    setExpandedServers((current) => {
      const next = new Set(current);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const serverRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    const map = new Map<string, WorkbenchServerRow>();

    for (const srv of remoteServers) {
      map.set(srv.name, {
        key: `server-${srv.id}`,
        name: srv.name,
        server: srv,
        isExternal: false,
        isRouted: false,
        nodes: [],
        enabledCount: 0,
        protocols: [],
        connected: Boolean(srv.ws_connected || srv.status === "online" || srv.status === "connected"),
        endpoint: srv.domain || srv.ip_address || "地址待上报",
        countryCode: inferCountryCode(srv.name, [], srv.country_code),
        uploadSpeed: srv.current_upload_speed || 0,
        downloadSpeed: srv.current_download_speed || 0,
        trafficUsed: srv.traffic_used || 0,
        trafficLimit: srv.traffic_limit || 0,
        lastHeartbeat: srv.last_heartbeat,
      });
    }

    for (const node of nodes) {
      const srvName = nodeServerName(node);
      let row = map.get(srvName);
      if (!row) {
        const isExt = srvName === "外部导入";
        const isRtd = srvName === "路由出站";
        row = {
          key: `group-${srvName}`,
          name: srvName,
          isExternal: isExt,
          isRouted: isRtd,
          nodes: [],
          enabledCount: 0,
          protocols: [],
          connected: true,
          endpoint: isExt ? "外部订阅 / 手动导入" : isRtd ? "落地出站" : "自建服务器",
          countryCode: inferCountryCode(srvName, [node]),
          uploadSpeed: 0,
          downloadSpeed: 0,
          trafficUsed: 0,
          trafficLimit: 0,
        };
        map.set(srvName, row);
      }
      row.nodes.push(node);
      if (node.enabled) row.enabledCount += 1;
      const proto = displayedNodeProtocol(node);
      if (!row.protocols.includes(proto)) row.protocols.push(proto);
      if (!row.countryCode) row.countryCode = inferCountryCode(srvName, row.nodes);
    }

    let list = Array.from(map.values());
    if (enabledOnly) {
      list = list.filter((row) => row.enabledCount > 0);
    }
    if (query) {
      list = list.filter((row) => {
        if (row.name.toLowerCase().includes(query)) return true;
        if (row.endpoint.toLowerCase().includes(query)) return true;
        if (row.countryCode?.toLowerCase().includes(query)) return true;
        if (row.protocols.some((p) => p.toLowerCase().includes(query))) return true;
        return row.nodes.some((n) => {
          const addr = nodeAddress(n);
          return [n.node_name, n.protocol, addr.host, ...nodeTags(n)].some((t) => t?.toLowerCase().includes(query));
        });
      });
    }

    return list.sort((a, b) => {
      const aIsSpecial = a.isExternal || a.isRouted;
      const bIsSpecial = b.isExternal || b.isRouted;
      if (aIsSpecial !== bIsSpecial) return aIsSpecial ? 1 : -1;
      return a.name.localeCompare(b.name, "zh-CN");
    });
  }, [enabledOnly, nodes, remoteServers, search]);

  const activeServerRow = useMemo(() => {
    if (!selectedServerName) return null;
    return serverRows.find((r) => r.name === selectedServerName) ?? null;
  }, [selectedServerName, serverRows]);

  const selectedServerNodes = useMemo(() => {
    if (!selectedServerName) return [];
    return activeServerRow?.nodes ?? nodes.filter((n) => nodeServerName(n) === selectedServerName);
  }, [activeServerRow, nodes, selectedServerName]);

  const selectedServerEnabledCount = useMemo(() => {
    return selectedServerNodes.filter((n) => n.enabled).length;
  }, [selectedServerNodes]);

  const sourceScopedNodes = useMemo(() => source === "all" ? nodes : nodes.filter((node) => nodeSource(node) === source), [nodes, source]);
  const serverCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const node of sourceScopedNodes) {
      const srv = nodeServerName(node);
      counts[srv] = (counts[srv] || 0) + 1;
    }
    return counts;
  }, [sourceScopedNodes]);
  const serverFilterOptions = useMemo(() => {
    return Object.keys(serverCounts).sort((a, b) => a.localeCompare(b, "zh-CN"));
  }, [serverCounts]);
  const serverScopedNodes = useMemo(() => {
    if (server === "all") return sourceScopedNodes;
    return sourceScopedNodes.filter((node) => nodeServerName(node) === server);
  }, [server, sourceScopedNodes]);
  const protocolCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const node of serverScopedNodes) counts[displayedNodeProtocol(node)] = (counts[displayedNodeProtocol(node)] || 0) + 1;
    return counts;
  }, [serverScopedNodes]);
  const protocolFilterOptions = useMemo(() => Array.from(new Set([...protocols, ...Object.keys(protocolCounts)])).filter((item) => item !== "snell" && protocolCounts[item]), [protocolCounts]);
  const protocolScopedNodes = useMemo(() => protocol === "all" ? serverScopedNodes : serverScopedNodes.filter((node) => displayedNodeProtocol(node) === protocol), [protocol, serverScopedNodes]);
  const allTags = useMemo(() => Array.from(new Set(protocolScopedNodes.flatMap(nodeTags))).sort((a, b) => a.localeCompare(b, "zh-CN")), [protocolScopedNodes]);
  const knownTags = useMemo(() => Array.from(new Set(nodes.flatMap(nodeTags))).sort((a, b) => a.localeCompare(b, "zh-CN")), [nodes]);
  const sourceCounts = useMemo(() => {
    const counts: Record<Exclude<SourceFilter, "all">, number> = { managed: 0, imported: 0, routed: 0 };
    for (const node of nodes) counts[nodeSource(node)] += 1;
    return counts;
  }, [nodes]);
  useEffect(() => {
    if (server !== "all" && !serverCounts[server]) setServer("all");
  }, [server, serverCounts]);
  useEffect(() => {
    if (protocol !== "all" && !protocolCounts[protocol]) setProtocol("all");
  }, [protocol, protocolCounts]);
  useEffect(() => {
    if (tag !== "all" && !allTags.includes(tag)) setTag("all");
  }, [allTags, tag]);
  const serverByNameOrHost = useMemo(() => {
    const map = new Map<string, RemoteServer>();
    for (const s of remoteServers) {
      if (s.name) map.set(s.name.trim().toLowerCase(), s);
      if (s.domain) map.set(s.domain.trim().toLowerCase(), s);
      if (s.ip_address) map.set(s.ip_address.trim().toLowerCase(), s);
    }
    return map;
  }, [remoteServers]);

  const getServerForNode = useCallback((node: WorkbenchNode): RemoteServer | undefined => {
    const srvName = node.original_server?.trim().toLowerCase();
    if (srvName && serverByNameOrHost.has(srvName)) {
      return serverByNameOrHost.get(srvName);
    }
    const addr = nodeAddress(node);
    if (addr.host) {
      const hostLower = addr.host.trim().toLowerCase();
      if (serverByNameOrHost.has(hostLower)) {
        return serverByNameOrHost.get(hostLower);
      }
    }
    if (node.original_domain) {
      const domLower = node.original_domain.trim().toLowerCase();
      if (serverByNameOrHost.has(domLower)) {
        return serverByNameOrHost.get(domLower);
      }
    }
    return undefined;
  }, [serverByNameOrHost]);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = nodes.filter((node) => {
      if (source !== "all" && nodeSource(node) !== source) return false;
      if (server !== "all" && nodeServerName(node) !== server) return false;
      if (protocol !== "all" && displayedNodeProtocol(node) !== protocol) return false;
      if (tag !== "all" && !nodeTags(node).includes(tag)) return false;
      if (enabledOnly && !node.enabled) return false;
      if (!query) return true;
      const address = nodeAddress(node);
      const nodeFwds = forwardsByTargetNodeID.get(node.id) || [];
      const forwardMatch = nodeFwds.some((fwd) => {
        const entry = forwardEntry(fwd, remoteServers, templates);
        return [fwd.name, fwd.tunnel_name, entry.host, ...(fwd.route || [])]
          .some((val) => val?.toLowerCase().includes(query));
      });
      return forwardMatch || [node.node_name, node.protocol, displayedNodeProtocol(node), node.original_server, node.inbound_tag, address.host, ...nodeTags(node)]
        .some((value) => value?.toLowerCase().includes(query));
    });
    const orderIndex = new Map(manualOrder.map((id, index) => [id, index]));
    return filtered.sort((a, b) => {
      if (sort === "custom") return (orderIndex.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (orderIndex.get(b.id) ?? Number.MAX_SAFE_INTEGER);
      if (sort === "name") return a.node_name.localeCompare(b.node_name, "zh-CN");
      if (sort === "protocol") return displayedNodeProtocol(a).localeCompare(displayedNodeProtocol(b)) || a.node_name.localeCompare(b.node_name, "zh-CN");
      if (sort === "server") return nodeAddress(a).host.localeCompare(nodeAddress(b).host) || a.node_name.localeCompare(b.node_name, "zh-CN");
      if (sort === "traffic") {
        const trafficA = a.traffic_used ?? (getServerForNode(a)?.traffic_used || 0);
        const trafficB = b.traffic_used ?? (getServerForNode(b)?.traffic_used || 0);
        if (trafficB !== trafficA) return trafficB - trafficA;
        return a.node_name.localeCompare(b.node_name, "zh-CN");
      }
      if (sort === "latency") return (latest[a.id]?.latency_ms || Number.MAX_SAFE_INTEGER) - (latest[b.id]?.latency_ms || Number.MAX_SAFE_INTEGER);
      if (sort === "speed") return (latest[b.id]?.down_mbps || -1) - (latest[a.id]?.down_mbps || -1);
      return new Date(b.updated_at || b.created_at || 0).getTime() - new Date(a.updated_at || a.created_at || 0).getTime();
    });
  }, [enabledOnly, getServerForNode, latest, manualOrder, nodes, protocol, search, server, sort, source, tag, forwardsByTargetNodeID, remoteServers, templates]);

  const selectedNodes = useMemo(() => nodes.filter((node) => selected.has(node.id)), [nodes, selected]);
  const canCreateOnGrantedServer = !isAdmin && Boolean(userCreationContext?.servers?.some((server) => userCreationGrant(server)?.state === "active"));
  const userCreationByNodeID = useMemo(() => new Map((userCreationContext?.creations ?? []).flatMap((creation) =>
    creation.node_id && creation.node_id > 0 ? [[creation.node_id, creation] as const] : [])), [userCreationContext]);
  const allVisibleSelected = visible.length > 0 && visible.every((node) => selected.has(node.id));
  const toggleSelection = (id: number) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleVisible = () => setSelected((current) => {
    const next = new Set(current);
    if (allVisibleSelected) visible.forEach((node) => next.delete(node.id)); else visible.forEach((node) => next.add(node.id));
    return next;
  });

  const update = async (node: WorkbenchNode, patch: Partial<WorkbenchNode>, successMessage: string) => {
    await api.put(`/api/admin/nodes/${node.id}`, nodePayload(node, patch));
    notify(successMessage);
    await load(true);
  };

  const moveManualNode = (id: number, direction: -1 | 1) => {
    orderDirtyRef.current = true;
    setOrderDirty(true);
    setManualOrder((current) => {
      const byID = new Map(nodes.map(node => [node.id, node]));
      const groups = forwardingOrderGroups(current.flatMap(key => byID.has(key) ? [byID.get(key)!] : []));
      const index = groups.findIndex(group => group.some(node => node.id === id));
      const target = index + direction;
      if (index < 0 || target < 0 || target >= groups.length) return current;
      const next = [...groups];
      [next[index], next[target]] = [next[target], next[index]];
      return next.flatMap(group => group.map(node => node.id));
    });
  };

  const saveManualOrder = async () => {
    if (!userConfig) return notify("用户配置尚未加载，无法安全保存节点顺序", "error");
    setSavingOrder(true);
    try {
      const payload: UserNodeConfig = { ...userConfig, node_order: manualOrder };
      const saved = await api.put<UserNodeConfig>("/api/user/config", payload);
      setUserConfig(saved && typeof saved === "object" ? saved : payload);
      orderDirtyRef.current = false;
      setOrderDirty(false);
      notify("节点顺序已保存");
    } catch (reason) { notify(reasonMessage(reason, "节点顺序保存失败"), "error"); }
    finally { setSavingOrder(false); }
  };

  const runPending = async () => {
    if (!pending) return;
    setWorking(true);
    try { await pending.run(); setPending(null); }
    catch (reason) { notify(reason instanceof Error ? reason.message : "操作失败", "error"); }
    finally { setWorking(false); }
  };

  const removeNode = (node: WorkbenchNode) => setPending({
    title: "删除节点",
    description: `将删除“${node.node_name}”，并同步清理关联订阅与可定位的远程配置。此操作无法撤销。`,
    confirmLabel: "确认删除",
    run: async () => { await api.delete(`/api/admin/nodes/${node.id}`); notify("节点已删除"); await load(true); },
  });

  const removeUserRouted = (node: WorkbenchNode) => setPending({
    title: "删除私有路由出站",
    description: `将删除“${node.node_name}”，并从对应 Agent 清理客户端、出站与路由规则。此操作计入今日操作次数。`,
    confirmLabel: "确认删除",
    run: async () => {
      await api.delete(`/api/user/routed-outbound?id=${encodeURIComponent(node.id)}`);
      notify("私有路由出站已删除");
      await load(true);
    },
  });

  const removeUserManagedCreation = (node: WorkbenchNode, creation: UserManagedCreation) => setPending({
    title: "删除服务器节点",
    description: `将删除“${node.node_name}”，并从授权服务器清理对应入站。此操作无法撤销。`,
    confirmLabel: "确认删除",
    run: async () => {
      await api.delete(`/api/user/managed-node-creation/${creation.id}`);
      notify("服务器节点已删除");
      await load(true);
    },
  });

  const batchStatus = (enabled: boolean) => setPending({
    title: enabled ? "批量启用节点" : "批量停用节点",
    description: `将${enabled ? "启用" : "停用"}选中的 ${selectedNodes.length} 个节点，并同步订阅可用状态。`,
    confirmLabel: enabled ? "确认启用" : "确认停用",
    tone: "primary",
    run: async () => {
      const action = enabled ? "启用" : "停用";
      try {
        const results = await Promise.allSettled(selectedNodes.map((node) => api.put(`/api/admin/nodes/${node.id}`, nodePayload(node, { enabled }))));
        const succeeded = results.filter((result) => result.status === "fulfilled").length;
        const failed = results.length - succeeded;
        if (failed) notify(`批量${action}完成：成功 ${succeeded}，失败 ${failed}`, "error");
        else notify(`已${action} ${succeeded} 个节点`);
      } finally {
        await load(true);
      }
    },
  });

  const batchDelete = () => setPending({
    title: "批量删除节点",
    description: `将删除选中的 ${selectedNodes.length} 个节点，相关订阅和可定位的远程入站也会被清理。此操作无法撤销。`,
    confirmLabel: `删除 ${selectedNodes.length} 个节点`,
    run: async () => {
      try {
        const result = await api.post<{ deleted?: number; total?: number }>("/api/admin/nodes/batch-delete", { node_ids: selectedNodes.map((node) => node.id) });
        notify(`已删除 ${result.deleted ?? selectedNodes.length}/${result.total ?? selectedNodes.length} 个节点`);
      } finally {
        setPending(null);
        setSelected(new Set());
        await load(true);
      }
    },
  });

  const pingOne = async (node: WorkbenchNode) => {
    setTCPing((current) => ({ ...current, [node.id]: { success: false, latency: 0, loading: true } }));
    try {
      const result = await api.post<TCPingResult>("/api/admin/tcping", { node_id: node.id, timeout: 5000 });
      setTCPing((current) => ({ ...current, [node.id]: result }));
    } catch (reason) {
      setTCPing((current) => ({ ...current, [node.id]: { success: false, latency: 0, error: reason instanceof Error ? reason.message : "测试失败" } }));
    }
  };

  const pingBatch = async () => {
    const targets = selectedNodes.length ? selectedNodes : visible;
    if (!targets.length) return notify("当前没有可测试的节点", "error");
    setTCPing((current) => ({ ...current, ...Object.fromEntries(targets.map((node) => [node.id, { success: false, latency: 0, loading: true }])) }));
    try {
      const results = await api.post<TCPingResult[]>("/api/admin/tcping/batch", targets.map((node) => ({ node_id: node.id, timeout: 5000 })));
      setTCPing((current) => ({ ...current, ...Object.fromEntries(targets.map((node, index) => [node.id, results[index]])) }));
      notify(`延迟测试完成：成功 ${results.filter((result) => result.success).length}，失败 ${results.filter((result) => !result.success).length}`);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "批量延迟测试失败", "error");
      setTCPing((current) => ({ ...current, ...Object.fromEntries(targets.map((node) => [node.id, { success: false, latency: 0, error: "批量测试失败" }])) }));
    }
  };

  const pingForward = async (rootNode: WorkbenchNode, fwd: ForwardRule, entry: { host?: string; port?: number }) => {
    if (!entry.host || !entry.port) {
      notify("隧道入口地址尚未就绪", "error");
      return;
    }
    const fwdKey = `fwd-${fwd.id}`;
    setTCPing((current) => ({ ...current, [fwdKey]: { success: false, latency: 0, loading: true } }));
    try {
      const result = await api.post<TCPingResult>("/api/admin/tcping", {
        node_id: rootNode.id,
        override_server: entry.host,
        override_port: entry.port,
        timeout: 5000,
      });
      setTCPing((current) => ({ ...current, [fwdKey]: result }));
    } catch (reason) {
      setTCPing((current) => ({
        ...current,
        [fwdKey]: { success: false, latency: 0, error: reason instanceof Error ? reason.message : "测试失败" },
      }));
    }
  };

  const restoreDomain = (node: WorkbenchNode) => setPending({
    title: "恢复原始域名",
    description: `将“${node.node_name}”当前服务器地址恢复为 ${node.original_domain}。`,
    confirmLabel: "确认恢复",
    tone: "primary",
    run: async () => { await api.put(`/api/admin/nodes/${node.id}/restore-server`, {}); notify("已恢复原始域名"); await load(true); },
  });

  const cancelRelay = (node: WorkbenchNode) => setPending({
    title: "取消节点中转",
    description: `将“${node.node_name}”恢复直连 ${node.relay_orig_server}:${node.relay_orig_port || "原端口"}，当前中转立即失效。`,
    confirmLabel: "取消中转",
    run: async () => { await api.delete(`/api/admin/nodes/${node.id}/relay`); notify("已取消节点中转"); await load(true); },
  });

  const deleteDuplicates = () => {
    const groups = new Map<string, WorkbenchNode[]>();
    for (const node of nodes) {
      const key = nodeDuplicateIdentity(node);
      groups.set(key, [...(groups.get(key) ?? []), node]);
    }
    const duplicateGroups = [...groups.entries()]
      .filter(([, items]) => items.length > 1)
      .map(([key, items]) => ({ key, nodes: [...items].sort((left, right) => left.id - right.id) }));
    if (!duplicateGroups.length) return notify("未发现重复节点");
    setDialog({ kind: "duplicates", groups: duplicateGroups });
  };

  const deleteDuplicateSelection = async (nodeIDs: number[]) => {
    try {
      const result = await api.post<{ deleted?: number; total?: number }>("/api/admin/nodes/batch-delete", { node_ids: nodeIDs });
      notify(`已删除 ${result.deleted ?? nodeIDs.length}/${result.total ?? nodeIDs.length} 个重复节点`);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "重复节点删除失败", "error");
    } finally {
      setDialog(null);
      setSelected(new Set());
      await load(true);
    }
  };

  const renderNodeTable = (rowNodes: WorkbenchNode[], isCompact = false) => {
    const byID = new Map(nodes.map(node => [node.id, node]));
    const orderGroups = forwardingOrderGroups(manualOrder.flatMap(id => byID.has(id) ? [byID.get(id)!] : []));
    const isAllSelected = rowNodes.length > 0 && rowNodes.every((node) => selected.has(node.id));
    const toggleVisibleScope = () => {
      setSelected((current) => {
        const next = new Set(current);
        if (isAllSelected) rowNodes.forEach((node) => next.delete(node.id));
        else rowNodes.forEach((node) => next.add(node.id));
        return next;
      });
    };

    if (rowNodes.length === 0) {
      return (
        <EmptyState
          icon={<Route size={24} />}
          title="该范围内暂无节点"
          description="从受管服务器创建节点，或调整筛选条件"
          action={!nodes.length ? (
            <Button onClick={() => isAdmin || canCreateOnGrantedServer ? setDialog({ kind: "managed-create" }) : setDialog({ kind: "import" })}>
              {isAdmin || canCreateOnGrantedServer ? <Server size={16} /> : <Upload size={16} />}
              {isAdmin || canCreateOnGrantedServer ? "在服务器创建" : "导入节点"}
            </Button>
          ) : undefined}
        />
      );
    }

    return (
      <div className={`table-wrap nw-node-table-scroll ${isCompact ? "is-compact-table" : ""}`}>
        <table className="nw-node-table">
          <thead>
            <tr>
              <th className="nw-check-col">
                <input
                  aria-label="选择当前结果"
                  type="checkbox"
                  checked={isAllSelected}
                  onChange={toggleVisibleScope}
                />
              </th>
              {sort === "custom" && viewMode === "nodes" && !isCompact ? (
                <th className="nw-order-col">顺序</th>
              ) : null}
              <th>协议 / 节点</th>
              <th>标签与归属</th>
              <th>服务器地址</th>
              <th>连通性</th>
              <th>流量消耗</th>
              <th>状态</th>
              <th aria-label="操作" />
            </tr>
          </thead>
          <tbody>
            {forwardingRows(rowNodes).map(({node, depth}, index, allRows) => {
              const targetID = forwardingTargetID(node);
              const forwardTarget = nodes.find(item => item.id === targetID);
              const anydoorCount = rowNodes.filter(item => forwardingTargetID(item) === node.id).length;
              const nodeTunnelForwards = forwardsByTargetNodeID.get(node.id) || [];
              const totalChildCount = anydoorCount + nodeTunnelForwards.length;
              const address = nodeAddress(node);
              const ping = tcping[node.id];
              const speed = latest[node.id];
              const orderIndex = orderGroups.findIndex(group => group[0]?.id === node.id);

              const isFamilyEnd = index === allRows.length - 1 || allRows[index + 1].depth === 0;
              let rootNode = node;
              if (depth > 0) {
                for (let j = index - 1; j >= 0; j--) {
                  if (allRows[j].depth === 0) {
                    rootNode = allRows[j].node;
                    break;
                  }
                }
              }
              const trailingForwards = isFamilyEnd
                ? [
                    ...(forwardsByTargetNodeID.get(rootNode.id) || []),
                    ...(rootNode.id !== node.id ? (forwardsByTargetNodeID.get(node.id) || []) : []),
                  ]
                : [];
              return (
                <Fragment key={node.id}>
                  <tr
                    key={node.id}
                    data-forward-target={targetID}
                    className={`${selected.has(node.id) ? "is-selected" : ""} ${depth ? "nw-forward-child" : ""}`}
                    onClick={(event) => {
                      if (typeof window === "undefined" || !window.matchMedia?.("(max-width: 760px)")?.matches) return;
                      if ((event.target as HTMLElement | null)?.closest("button, a, input, select, textarea, label, [role='button'], [role='menuitem']")) return;
                      if (window.getSelection?.()?.toString()) return;
                      toggleSelection(node.id);
                    }}
                  >
                    <td className="nw-cell-check">
                      <input
                        aria-label={`选择 ${node.node_name}`}
                        type="checkbox"
                        checked={selected.has(node.id)}
                        onChange={() => toggleSelection(node.id)}
                      />
                    </td>
                    {sort === "custom" && viewMode === "nodes" && !isCompact ? (
                      <td className="nw-order-col nw-cell-order" data-label="顺序">
                        <span>{orderIndex < 0 ? "↳" : orderIndex + 1}</span>
                        <IconButton label={`上移 ${node.node_name}`} disabled={orderIndex <= 0} onClick={() => moveManualNode(node.id, -1)}><ArrowUp size={14} /></IconButton>
                        <IconButton label={`下移 ${node.node_name}`} disabled={orderIndex < 0 || orderIndex >= orderGroups.length - 1} onClick={() => moveManualNode(node.id, 1)}><ArrowDown size={14} /></IconButton>
                      </td>
                    ) : null}
                    <td className="nw-cell-primary">
                      <div className="nw-node-primary" style={depth ? {paddingInlineStart: Math.min(depth, 4) * 20} : undefined}>
                        {depth ? <span className="nw-forward-branch" aria-hidden="true">↳</span> : null}
                        <Badge tone="info" className="nw-protocol-badge" title={displayedNodeProtocol(node) === "tunnel" ? "TUNNEL" : node.protocol.toUpperCase() || "UNKNOWN"}>{protocolBadgeText(displayedNodeProtocol(node))}</Badge>
                        <span>
                          <strong>{node.node_name}</strong>
                          <small title={isTunnelNode(node) && nodeProtocolKey(node.protocol) !== "tunnel" ? `目标客户端协议：${node.protocol.toUpperCase()}（订阅沿用目标节点的协议与凭据）` : undefined}>#{node.id}{isTunnelNode(node) ? " · 任意门转发" : node.node_type === "routed" ? " · 路由出站" : ""}{forwardTarget ? ` → ${forwardTarget.node_name}` : targetID ? ` → 节点 #${targetID}` : ""}{totalChildCount ? ` · ${totalChildCount} 个转发入口` : ""}{node.relay_orig_server ? " · 已中转" : ""}</small>
                        </span>
                        {node.credential_state === "pending" ? <Badge tone="warn">凭据待下发</Badge> : null}
                      </div>
                    </td>
                    <td className="nw-cell-owner">
                      <div className="nw-node-tags">
                        {nodeTags(node).length ? nodeTags(node).slice(0, 3).map((item) => <Badge key={item}>{item}</Badge>) : <span className="muted">未分类</span>}
                      </div>
                      <small className="cell-note">{node.original_server || node.created_by || "外部导入"}{node.inbound_tag ? ` · ${node.inbound_tag}` : ""}</small>
                    </td>
                    <td className="nw-cell-address" data-label="服务器">
                      <code className="nw-address">{address.host || "-"}:{address.port || "-"}</code>
                      {node.relay_orig_server ? <small className="cell-note">原站 {node.relay_orig_server}:{node.relay_orig_port || "-"}</small> : node.original_domain ? <small className="cell-note">原域名 {node.original_domain}</small> : null}
                    </td>
                    <td className="nw-cell-latency" data-label="连通性">
                      <button className={`nw-result-button ${ping?.success ? "is-good" : ping?.error ? "is-bad" : ""}`} disabled={ping?.loading} title={tcpingResultTitle(ping)} onClick={() => void pingOne(node)}>
                        {ping?.loading ? <Spinner label="" /> : <Zap size={14} />}
                        {tcpingResultLabel(ping)}
                      </button>
                    </td>
                    <td className="nw-cell-traffic nw-cell-speed" data-label="流量">
                      {(() => {
                        const srv = getServerForNode(node);
                        const hasNodeTraffic = typeof node.traffic_used === "number";
                        const nodeTraffic = hasNodeTraffic ? (node.traffic_used || 0) : (srv?.traffic_used || 0);
                        if (srv || hasNodeTraffic) {
                          const tooltipLines = [
                            `节点：${node.node_name}`,
                            `Xray 节点跑量：${formatBytes(nodeTraffic)}${hasNodeTraffic ? ` (上行 ${formatBytes(node.traffic_uplink || 0)} / 下行 ${formatBytes(node.traffic_downlink || 0)})` : ""}`,
                            "统计周期：月度（次月 1 号重置）",
                          ];
                          if (srv) {
                            tooltipLines.push(`所属服务器：${srv.name} (总跑量 ${formatBytes(srv.traffic_used || 0)}${srv.traffic_limit > 0 ? ` / 限额 ${formatBytes(srv.traffic_limit)}` : " / 不限额"})`);
                          }
                          return (
                            <div
                              className="nw-traffic-cell"
                              title={tooltipLines.join("\n")}
                            >
                              <strong>{formatBytes(nodeTraffic)}</strong>
                              <small className="cell-note">
                                {srv?.traffic_limit && srv.traffic_limit > 0 ? `限额 ${formatBytes(srv.traffic_limit)}` : "不限额"}
                              </small>
                            </div>
                          );
                        }
                        return (
                          <div className="nw-traffic-cell">
                            <span className="muted">-</span>
                            <small className="cell-note">{node.node_type === "routed" ? "出站路由" : "外部导入"}</small>
                          </div>
                        );
                      })()}
                    </td>
                    <td className="nw-cell-status" data-label="状态">
                      {isAdmin ? (
                        <button className="nw-status-button" title={`点击${node.enabled ? "停用" : "启用"}`} onClick={() => void update(node, { enabled: !node.enabled }, node.enabled ? "节点已停用" : "节点已启用")}>
                          <span className={node.enabled ? "is-on" : ""} />
                          {node.enabled ? "启用" : "停用"}
                        </button>
                      ) : (
                        <Badge tone={node.enabled ? "good" : "neutral"}>{node.enabled ? "启用" : "停用"}</Badge>
                      )}
                    </td>
                    <td className="nw-cell-actions">
                      <NodeActions
                        node={node}
                        isAdmin={isAdmin}
                        userRouted={userRouted}
                        userManagedCreation={userCreationByNodeID.get(node.id)}
                        onEdit={() => setDialog({ kind: "edit", node })}
                        onConfig={() => setDialog({ kind: "config", node })}
                        onQRCode={() => setDialog({ kind: "qr", node })}
                        onRelay={() => setDialog({ kind: "relay", node })}
                        onAnyDoor={() => setDialog({ kind: "anydoor", node })}
                        onTunnelForward={() => openCreateTunnelForward(node)}
                        onCancelRelay={() => cancelRelay(node)}
                        onChain={() => setDialog({ kind: "chain", node })}
                        onResolve={() => setDialog({ kind: "resolve", node })}
                        onRegion={() => setDialog({ kind: "region", node })}
                        onRestore={() => restoreDomain(node)}
                        onRoute={() => setDialog({ kind: "route", node })}
                        onTempSub={() => setDialog({ kind: "temp-sub", nodes: [node] })}
                        onDelete={() => {
                          const creation = userCreationByNodeID.get(node.id);
                          if (isAdmin) removeNode(node);
                          else if (creation) removeUserManagedCreation(node, creation);
                          else removeUserRouted(node);
                        }}
                      />
                    </td>
                  </tr>
                  {trailingForwards.map((fwd) => {
                    const entries = forwardEntries(fwd, remoteServers, templates);
                    const entry = entries[0] ?? forwardEntry(fwd, remoteServers, templates);
                    const fwdState = forwardState(fwd);
                    const fwdActive = fwdState === "active";
                    const routeHopsText = fwd.route?.length ? fwd.route.join(" ⇄ ") : "";
                    const routeDetail = fwd.tunnel_name && routeHopsText
                      ? `${fwd.tunnel_name} (${routeHopsText})`
                      : fwd.tunnel_name || routeHopsText;
                    const fwdPingKey = `fwd-${fwd.id}`;
                    const fwdPing = tcping[fwdPingKey];
                    const targetTunnel = fwd.tunnel || templates.find((item) => sameID(resourceID(item), fwd.tunnel_id)) || templates.find((item) => item.name === fwd.tunnel_name);
                    const targetTunnelID = targetTunnel ? resourceID(targetTunnel) : fwd.tunnel_id;
                    const tunnelQuery = `${targetTunnelID ? `&tunnel_id=${encodeURIComponent(String(targetTunnelID))}` : ""}${fwd.tunnel_name ? `&tunnel_name=${encodeURIComponent(fwd.tunnel_name)}` : ""}`;
                    return (
                      <tr key={`fwd-${fwd.id}`} data-forward-target={rootNode.id} className="nw-forward-child">
                        <td className="nw-cell-check" />
                        {sort === "custom" && viewMode === "nodes" && !isCompact ? (
                          <td className="nw-order-col nw-cell-order" data-label="顺序">
                            <span>↳</span>
                          </td>
                        ) : null}
                        <td className="nw-cell-primary">
                          <div className="nw-node-primary" style={{ paddingInlineStart: 20 }}>
                            <span className="nw-forward-branch" aria-hidden="true">↳</span>
                            <Badge tone="info" className="nw-protocol-badge" title="TUNNEL">TU</Badge>
                            <span>
                              <strong>{fwd.name}</strong>
                              <MarqueeLine title={routeHopsText || routeDetail} className="nw-forward-subtitle">
                                <a
                                  href={`#/forwarding?tab=${isAdmin ? "templates" : "grants"}${tunnelQuery}`}
                                  className="nw-tunnel-link"
                                  title="点击跳转到对应的隧道"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                  }}
                                >
                                  隧道转发
                                </a>
                                {" → "}
                                {rootNode.node_name}
                                {routeDetail ? ` · ${routeDetail}` : ""}
                              </MarqueeLine>
                            </span>
                            {!fwdActive ? <Badge tone={stateTone(fwdState)} title={fwd.last_error_detail || fwd.last_error_code || undefined}>{stateLabel(fwdState)}</Badge> : null}
                          </div>
                        </td>
                        <td className="nw-cell-owner">
                          <div className="nw-node-tags">
                            <Badge tone="neutral">隧道转发</Badge>
                            {fwd.network ? <Badge>{fwd.network.toUpperCase()}</Badge> : null}
                          </div>
                          <small className="cell-note" title={fwd.route?.join(" → ")}>
                            {fwd.tunnel_name || (fwd.route?.length ? fwd.route.join(" → ") : "隧道转发")}
                          </small>
                        </td>
                        <td className="nw-cell-address" data-label="服务器">
                          {entries.length ? (
                            <span className="nw-entry-list">
                              {entries.map((item) => (
                                <button
                                  key={`${item.host}:${item.port}`}
                                  type="button"
                                  className="nw-entry-address"
                                  title={`复制入口 ${item.host}:${item.port}`}
                                  aria-label={`复制入口 ${item.host}:${item.port}`}
                                  onClick={() => void copyForwardEntry(fwd, item)}
                                >
                                  <code className="nw-address">{item.host}:{item.port}</code>
                                </button>
                              ))}
                              
                            </span>
                          ) : (
                            <span className="muted">入口尚未可用</span>
                          )}
                          {fwd.requested_entry_port && fwd.requested_entry_port !== entry.port ? (
                            <small className="cell-note">指定端口 {fwd.requested_entry_port}</small>
                          ) : null}
                        </td>
                        <td className="nw-cell-latency" data-label="连通性">
                          <button
                            className={`nw-result-button ${fwdPing?.success ? "is-good" : fwdPing?.error ? "is-bad" : ""}`}
                            disabled={fwdPing?.loading || !entry.host || !entry.port}
                            title={
                              !entry.host || !entry.port
                                ? "入口尚未可用，无法测延迟"
                                : fwdPing?.success || fwdPing?.error
                                ? tcpingResultTitle(fwdPing)
                                : `测试隧道链路延迟: ${fwd.name} (${entry.host}:${entry.port})`
                            }
                            onClick={() => void pingForward(rootNode, fwd, entry)}
                          >
                            {fwdPing?.loading ? <Spinner label="" /> : <Zap size={14} />}
                            {tcpingResultLabel(fwdPing)}
                          </button>
                        </td>
                        <td className="nw-cell-traffic nw-cell-speed" data-label="流量">
                          <div
                            className="nw-traffic-cell"
                            title={`隧道跑量：${formatBytes(fwd.traffic_used_bytes || 0)}\n限速：${fwd.speed_limit_mbps ? `${fwd.speed_limit_mbps} Mbps` : "不限速"}\n连接限制：${fwd.connection_limit ? `${fwd.connection_limit} 连接` : "不限连接"}`}
                          >
                            <strong>{formatBytes(fwd.traffic_used_bytes || 0)}</strong>
                            <small className="cell-note">
                              {fwd.speed_limit_mbps ? `${fwd.speed_limit_mbps} Mbps` : "不限速"}
                            </small>
                          </div>
                        </td>
                        <td className="nw-cell-status" data-label="状态">
                          <button
                            className="nw-status-button"
                            title={fwd.last_error_detail && !fwdActive ? `${fwd.last_error_detail}（点击${fwdActive ? "停用" : "启用"}）` : `点击${fwdActive ? "停用" : "启用"}`}
                            disabled={sameID(workingForwardID, fwd.id)}
                            onClick={() => void toggleForwardStatus(fwd)}
                          >
                            <span className={fwdActive ? "is-on" : ""} />
                            {fwdActive ? "启用" : stateLabel(fwdState)}
                          </button>
                        </td>
                        <td className="nw-cell-actions">
                          <ForwardRowActions
                            forward={fwd}
                            isAdmin={isAdmin}
                            state={fwdState}
                            entry={entry}
                            onConfig={() => openForwardConfig(rootNode, fwd)}
                            onQRCode={() => setDialog({
                              kind: "qr",
                              node: rootNode,
                              overrideAddress: { host: entry.host, port: entry.port },
                              displayName: fwd.name,
                              protocolLabel: "TU",
                            })}
                            onEdit={() => setEditingForward(fwd)}
                            onCopy={() => void copyForwardEntry(fwd)}
                            onToggleStatus={() => void toggleForwardStatus(fwd)}
                            onRetry={() => void retryForward(fwd)}
                            onDelete={() => setDeletingForward(fwd)}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  const closeDialog = () => setDialog(null);
  return (
    <div className="nodes-workbench">
      <PageHeader
        title="节点管理"
        description={isAdmin
          ? `${nodes.length} 个节点 · 管理、连通性与测速工作台`
          : `${nodes.length} 个可用节点 · ${nodes.filter((node) => node.enabled).length} 个启用`}
        actions={<>
          <IconButton label="刷新节点数据" onClick={() => void load()} disabled={loading}><RefreshCw size={18} /></IconButton>
          <Button variant="secondary" onClick={() => { location.hash = "/forwarding"; }}><Network size={17} />转发管理</Button>
          <Button variant="secondary" onClick={() => setDialog({ kind: "import" })}><Upload size={17} />导入已有节点</Button>
          {isAdmin || canCreateOnGrantedServer ? <Button onClick={() => setDialog({ kind: "managed-create" })}><Server size={17} />在服务器创建</Button> : null}
        </>}
      />

      {!isAdmin && userCreationError ? <ErrorState message={`${userCreationError}；服务器创建入口暂不可用，不能据此判断账号没有授权。`} onRetry={() => void load()} /> : null}

      {!isAdmin ? <SelfServiceNodes notify={notify} onChanged={() => load(true)} /> : null}
      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}
      <Surface className="nw-command-surface">
        <div className="nw-command-row">
          <div className="search-box nw-search"><Search size={17} /><input aria-label="搜索节点" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="名称、地址、协议、标签或服务器" /></div>
          <div className="segmented-control nw-view-mode-switch" role="tablist" aria-label="视图模式">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "nodes"}
              className={viewMode === "nodes" ? "is-active" : ""}
              onClick={() => changeViewMode("nodes")}
            >
              <Route size={15} />按节点选择 ({nodes.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "servers"}
              className={viewMode === "servers" ? "is-active" : ""}
              onClick={() => changeViewMode("servers")}
            >
              <Server size={15} />按服务器选择 ({serverRows.length})
            </button>
          </div>
          {viewMode === "nodes" ? (
            <Field label="排序"><select aria-label="节点排序" value={sort} onChange={(event) => setSort(event.target.value as SortMode)}><option value="recent">最近更新</option><option value="custom">自定义顺序</option><option value="name">节点名称</option><option value="protocol">协议</option><option value="server">服务器地址</option><option value="traffic">流量消耗</option><option value="latency">延迟</option><option value="speed">下载速度</option></select></Field>
          ) : null}
          <label className="nw-compact-check"><input type="checkbox" checked={enabledOnly} onChange={(event) => setEnabledOnly(event.target.checked)} />仅启用</label>
          <div className="nw-tool-menu" ref={toolMenuRef}>
            <button ref={toolButtonRef} type="button" className="button button-secondary" aria-haspopup="menu" aria-expanded={showTools} onClick={() => showTools ? setShowTools(false) : openTools()} onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                openTools(event.key === "ArrowUp");
              }
            }}><Settings2 size={16} />工具<ChevronDown size={14} /></button>
            {showTools ? <div className="nw-tool-popover" role="menu" aria-label="节点工具" onKeyDown={onToolMenuKeyDown}>
              {isAdmin ? <button role="menuitem" onClick={() => chooseTool({ kind: "speed", nodeIDs: selectedNodes.map((node) => node.id) })}><Gauge size={16} />节点测速</button> : null}
              {isAdmin ? <button role="menuitem" onClick={() => chooseTool({ kind: "history" })}><History size={16} />测速结果</button> : null}
              {isAdmin ? <button role="menuitem" onClick={() => chooseTool({ kind: "testers" })}><Wifi size={16} />测速端管理</button> : null}
              {isAdmin ? <button role="menuitem" onClick={() => chooseTool({ kind: "uris" })}><Link2 size={16} />URI 管理器</button> : null}
              <button role="menuitem" onClick={() => chooseTool({ kind: "subscriptions" })}><Globe2 size={16} />外部订阅</button>
              {isAdmin ? <button role="menuitem" onClick={() => { toolButtonRef.current?.focus(); setShowTools(false); deleteDuplicates(); }}><ListFilter size={16} />删除重复</button> : null}
              {!isAdmin && userRouted ? <span className="nw-tool-status"><Route size={15} />私有出站 {userRouted.quota.used}/{userRouted.quota.max} · 今日 {userRouted.daily.used}/{userRouted.daily.max}</span> : null}
            </div> : null}
          </div>
        </div>
        {viewMode === "nodes" ? (
          <>
            {isAdmin ? <div className="nw-parity-actions" role="toolbar" aria-label="节点快捷操作">
              <Button aria-label="创建节点路由出站" variant="secondary" onClick={() => selectedNodes.length === 1 ? setDialog({ kind: "route", node: selectedNodes[0] }) : notify("请先选择一个基础节点创建路由出站", "error")}><Route size={16} />路由出站</Button>
              <Button aria-label="打开测速工作台" variant="secondary" onClick={() => setDialog({ kind: "speed", nodeIDs: selectedNodes.map((node) => node.id) })}><Gauge size={16} />节点测速</Button>
              <Button aria-label="打开分享 URI 工具" variant="secondary" onClick={() => setDialog({ kind: "uris" })}><Link2 size={16} />URI 管理</Button>
              <Button aria-label="打开订阅同步工作台" variant="secondary" onClick={() => setDialog({ kind: "subscriptions" })}><Globe2 size={16} />同步外部订阅</Button>
            </div> : null}
            <div className="nw-filter-group nw-source-filter" aria-label="节点来源">
              <button className={source === "all" ? "is-active" : ""} onClick={() => setSource("all")}><ListFilter size={14} />全部节点 <span>{nodes.length}</span></button>
              <button className={source === "managed" ? "is-active" : ""} onClick={() => setSource("managed")}><Server size={14} />服务器创建 <span>{sourceCounts.managed}</span></button>
              <button className={source === "imported" ? "is-active" : ""} onClick={() => setSource("imported")}><Upload size={14} />外部导入 <span>{sourceCounts.imported}</span></button>
              <button className={source === "routed" ? "is-active" : ""} onClick={() => setSource("routed")}><Route size={14} />路由出站 <span>{sourceCounts.routed}</span></button>
            </div>
            {serverFilterOptions.length > 0 ? (
              <div className="nw-filter-group nw-server-filters" aria-label="服务器筛选">
                <button className={server === "all" ? "is-active" : ""} onClick={() => setServer("all")}>
                  <Server size={14} />全部服务器 <span>{sourceScopedNodes.length}</span>
                </button>
                {serverFilterOptions.length > 4 ? (
                  <span className={`nw-server-select-wrap ${server !== "all" ? "is-active" : ""}`}>
                    <ListFilter size={14} className="nw-server-select-icon" aria-hidden="true" />
                    <span className="nw-server-select-label" aria-hidden="true">
                      {server === "all" ? "下拉直选" : server}
                      <span className="nw-server-select-count">
                        {server === "all" ? serverFilterOptions.length : serverCounts[server]}
                      </span>
                    </span>
                    <ChevronDown size={13} className="nw-server-select-chevron" aria-hidden="true" />
                    <select
                      aria-label="快速选择服务器"
                      className={`nw-server-select ${server !== "all" ? "is-active" : ""}`}
                      value={server}
                      onChange={(event) => setServer(event.target.value)}
                    >
                      <option value="all">下拉直选 ({serverFilterOptions.length})</option>
                      {serverFilterOptions.map((item) => (
                        <option key={item} value={item}>
                          {item} ({serverCounts[item]})
                        </option>
                      ))}
                    </select>
                  </span>
                ) : null}
                {serverFilterOptions.map((item) => (
                  <button key={item} className={server === item ? "is-active" : ""} onClick={() => setServer(item)}>
                    {item === "外部导入" ? <Upload size={14} /> : item === "路由出站" ? <Route size={14} /> : <Server size={14} />}
                    {item} <span>{serverCounts[item]}</span>
                  </button>
                ))}
              </div>
            ) : null}
            <div className="nw-filter-group" aria-label="协议筛选">
              <button className={protocol === "all" ? "is-active" : ""} onClick={() => setProtocol("all")}>全部协议 <span>{serverScopedNodes.length}</span></button>
              {protocolFilterOptions.map((item) => <button key={item} className={protocol === item ? "is-active" : ""} onClick={() => setProtocol(item)} title={item.toUpperCase()}>{protocolBadgeText(item)} <span>{protocolCounts[item]}</span></button>)}
            </div>
            {allTags.length ? <div className="nw-filter-group nw-tag-filters" aria-label="标签筛选"><button className={tag === "all" ? "is-active" : ""} onClick={() => setTag("all")}>全部标签</button>{allTags.map((item) => <button key={item} className={tag === item ? "is-active" : ""} onClick={() => setTag(item)}><Tag size={13} />{item}</button>)}</div> : null}
            {sort === "custom" ? <div className="nw-order-toolbar"><span><ArrowUp size={15} />使用每行的上下箭头调整订阅节点顺序</span><Button variant={orderDirty ? "primary" : "secondary"} disabled={savingOrder || !orderDirty} onClick={() => void saveManualOrder()}>{savingOrder ? <Spinner label="正在保存" /> : <><Check size={15} />保存节点顺序</>}</Button></div> : null}
          </>
        ) : null}
      </Surface>

      {selectedNodes.length ? <div className="nw-batchbar" role="toolbar" aria-label="批量操作">
        <strong>已选 {selectedNodes.length} 项</strong>
        <Button variant="ghost" onClick={() => setDialog({ kind: "rename", nodes: selectedNodes })}><Edit3 size={15} />改名</Button>
        {isAdmin ? <Button variant="ghost" onClick={() => setDialog({ kind: "tags", nodes: selectedNodes })}><Tag size={15} />标签</Button> : null}
        <Button variant="ghost" onClick={() => void pingBatch()}><Zap size={15} />延迟</Button>
        {isAdmin ? <Button variant="ghost" onClick={() => setDialog({ kind: "speed", nodeIDs: selectedNodes.map((node) => node.id) })}><Gauge size={15} />测速</Button> : null}
        <Button variant="ghost" onClick={() => setDialog({ kind: "temp-sub", nodes: selectedNodes })}><Link2 size={15} />临时订阅</Button>
        {isAdmin ? <Button variant="ghost" onClick={() => batchStatus(true)}><Power size={15} />启用</Button> : null}
        {isAdmin ? <Button variant="ghost" onClick={() => batchStatus(false)}><PowerOff size={15} />停用</Button> : null}
        {isAdmin ? <Button variant="danger" onClick={batchDelete}><Trash2 size={15} />删除</Button> : null}
        <IconButton label="清除选择" onClick={() => setSelected(new Set())}><X size={16} /></IconButton>
      </div> : null}

      <Surface className="table-surface nw-node-surface">
        {loading ? (
          <div className="center-state"><Spinner label="正在加载节点" /></div>
        ) : viewMode === "nodes" ? (
          visible.length === 0 ? (
            <EmptyState
              icon={<Route size={24} />}
              title={nodes.length ? "没有匹配的节点" : "暂无节点"}
              description={nodes.length ? "调整筛选条件后重试" : "从受管服务器创建节点，或导入已经建好的外部节点"}
              action={!nodes.length ? (
                <Button onClick={() => isAdmin || canCreateOnGrantedServer ? setDialog({ kind: "managed-create" }) : setDialog({ kind: "import" })}>
                  {isAdmin || canCreateOnGrantedServer ? <Server size={16} /> : <Upload size={16} />}
                  {isAdmin || canCreateOnGrantedServer ? "在服务器创建" : "导入节点"}
                </Button>
              ) : undefined}
            />
          ) : (
            renderNodeTable(visible)
          )
        ) : selectedServerName ? (
          <div className="nw-server-drilldown-wrap">
            <div className="nw-server-drilldown-header">
              <Button variant="secondary" onClick={() => setSelectedServerName(null)}>
                <ArrowLeft size={16} />返回服务器列表
              </Button>
              <div className="nw-server-drilldown-title">
                <span className={`service-server-icon ${activeServerRow?.connected ? "is-online" : ""}`}>
                  {activeServerRow?.isExternal ? <Upload size={16} /> : activeServerRow?.isRouted ? <Route size={16} /> : activeServerRow?.connected ? <Wifi size={16} /> : <WifiOff size={16} />}
                </span>
                <div>
                  <strong>
                    {activeServerRow?.countryCode ? (
                      <span className="service-country" title={activeServerRow.countryCode}>
                        <CountryFlag countryCode={activeServerRow.countryCode} />
                      </span>
                    ) : null}
                    <span className="service-country-name">{selectedServerName}</span>
                  </strong>
                  <small>{activeServerRow?.endpoint || "服务器"} · 共 {selectedServerNodes.length} 个节点（{selectedServerEnabledCount} 个已启用）</small>
                </div>
              </div>
              <div className="nw-server-drilldown-actions">
                {isAdmin && activeServerRow?.server?.id ? (
                  <Button onClick={() => setDialog({ kind: "managed-create", initialServerID: activeServerRow.server?.id })}>
                    <Plus size={16} />在此服务器创建节点
                  </Button>
                ) : null}
              </div>
            </div>
            {renderNodeTable(selectedServerNodes)}
          </div>
        ) : serverRows.length === 0 ? (
          <EmptyState
            icon={<Server size={24} />}
            title="没有匹配的服务器"
            description="调整搜索词后重试，或添加新服务器"
          />
        ) : (
          <div className="table-wrap nw-server-table-scroll">
            <table className="nw-server-table" aria-label="服务器列表">
              <thead>
                <tr>
                  <th className="nw-server-expand-th" aria-label="展开" />
                  <th>服务器</th>
                  <th>状态</th>
                  <th>承载节点</th>
                  <th>协议</th>
                  <th>实时速率</th>
                  <th>本期流量</th>
                  <th aria-label="操作">操作</th>
                </tr>
              </thead>
              <tbody>
                {serverRows.map((row) => {
                  const isExpanded = expandedServers.has(row.name);
                  return (
                    <Fragment key={row.key}>
                      <tr className={isExpanded ? "is-expanded-parent" : ""}>
                        <td className="nw-server-expand-cell">
                          <button
                            type="button"
                            className="nw-server-expand-btn"
                            aria-label={isExpanded ? `折叠 ${row.name} 节点` : `展开 ${row.name} 节点`}
                            title={isExpanded ? "折叠节点" : "展开节点"}
                            aria-expanded={isExpanded}
                            onClick={() => toggleExpandServer(row.name)}
                          >
                            {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                          </button>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="service-name-button"
                            title={`查看 ${row.name} 的节点`}
                            onClick={() => setSelectedServerName(row.name)}
                          >
                            <span className={`service-server-icon ${row.connected ? "is-online" : ""}`}>
                              {row.isExternal ? <Upload size={16} /> : row.isRouted ? <Route size={16} /> : row.connected ? <Wifi size={16} /> : <WifiOff size={16} />}
                            </span>
                            <span>
                              <strong>
                                {row.countryCode ? (
                                  <span className="service-country" title={row.countryCode}>
                                    <CountryFlag countryCode={row.countryCode} />
                                  </span>
                                ) : null}
                                <span className="service-country-name">{row.name}</span>
                              </strong>
                              <small>{row.endpoint}</small>
                            </span>
                          </button>
                        </td>
                        <td>
                          <Badge tone={row.connected ? "good" : "neutral"}>
                            {row.connected ? "在线" : "离线"}
                          </Badge>
                          {row.lastHeartbeat ? (
                            <small className="cell-note">{relativeTime(row.lastHeartbeat)}</small>
                          ) : null}
                        </td>
                        <td>
                          <div className="nw-server-node-count-col">
                            <strong>{row.nodes.length} 个节点</strong>
                            <small className="cell-note">{row.enabledCount} 个启用</small>
                          </div>
                        </td>
                        <td>
                          <div className="nw-server-protocols-col">
                            {row.protocols.map((p) => (
                              <Badge key={p} tone="info" className="nw-protocol-badge" title={p.toUpperCase()}>{protocolBadgeText(p)}</Badge>
                            ))}
                            {!row.protocols.length ? <span className="muted">暂无</span> : null}
                          </div>
                        </td>
                        <td>
                          <span className="speed-pair">
                            <small><ArrowUpFromLine size={13} />{formatBytes(row.uploadSpeed, true)}</small>
                            <small><ArrowDownToLine size={13} />{formatBytes(row.downloadSpeed, true)}</small>
                          </span>
                        </td>
                        <td>
                          <strong>{formatBytes(row.trafficUsed)}</strong>
                          <small className="cell-note">{row.trafficLimit > 0 ? `限额 ${formatBytes(row.trafficLimit)}` : "不限额"}</small>
                        </td>
                        <td className="nw-server-actions-col">
                          <div className="nw-row-actions">
                            <Button
                              variant="secondary"
                              onClick={() => setSelectedServerName(row.name)}
                            >
                              <Route size={14} />查看节点 ({row.nodes.length})
                            </Button>
                            {isAdmin && row.server?.id ? (
                              <IconButton
                                label={`在 ${row.name} 创建入站`}
                                onClick={() => setDialog({ kind: "managed-create", initialServerID: row.server?.id })}
                              >
                                <Plus size={16} />
                              </IconButton>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                      {isExpanded ? (
                        <tr className="nw-server-inline-row">
                          <td colSpan={8} className="nw-server-inline-cell">
                            <div className="nw-inline-node-box">
                              <div className="nw-inline-node-box-header">
                                <span><strong>{row.name}</strong> 的节点列表 ({row.nodes.length})</span>
                                <Button variant="ghost" onClick={() => setSelectedServerName(row.name)}>
                                  进入独立视图 <ArrowRight size={14} />
                                </Button>
                              </div>
                              {renderNodeTable(row.nodes, true)}
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Surface>

      {dialog?.kind === "managed-create" ? <ManagedNodeWizard nodes={nodes} isAdmin={isAdmin} initialServerID={dialog.initialServerID} userContext={userCreationContext ?? undefined} onClose={closeDialog} onComplete={async (message, tone) => { closeDialog(); if (tone) notify(message, tone); else notify(message); await load(true); }} /> : null}
      {dialog?.kind === "edit" ? <NodeEditor node={dialog.node} isAdmin={isAdmin} forwardTarget={nodes.find(item => item.id === forwardingTargetID(dialog.node))} availableNodes={nodes} availableServers={remoteServers} availableTags={knownTags} onClose={closeDialog} onComplete={async (message) => { closeDialog(); notify(message); await load(true); }} /> : null}
      {dialog?.kind === "config" ? <ConfigDialog node={dialog.node} editable={isAdmin && !dialog.readOnly} server={getServerForNode(dialog.node)} servers={remoteServers} onClose={closeDialog} onComplete={async () => { closeDialog(); notify("节点配置已更新"); await load(true); }} /> : null}
      {dialog?.kind === "import" ? <ImportDialog onClose={closeDialog} onComplete={async (count) => { closeDialog(); notify(`已导入 ${count} 个节点`); await load(true); }} /> : null}
      {dialog?.kind === "relay" ? <RelayDialog node={dialog.node} onClose={closeDialog} onComplete={async () => { closeDialog(); notify("节点中转已更新"); await load(true); }} /> : null}
      {dialog?.kind === "anydoor" ? <AnyDoorForwardDialog node={dialog.node} onClose={closeDialog} onComplete={async () => { closeDialog(); notify("任意门转发已创建"); await load(true); }} /> : null}
      {dialog?.kind === "chain" ? <ChainProxyDialog node={dialog.node} nodes={nodes} onClose={closeDialog} onComplete={async () => { closeDialog(); notify("链式代理已更新"); await load(true); }} /> : null}
      {dialog?.kind === "resolve" ? <ResolveIPDialog node={dialog.node} onClose={closeDialog} onComplete={async () => { closeDialog(); notify("节点服务器地址已更新"); await load(true); }} /> : null}
      {dialog?.kind === "region" ? <RegionEmojiDialog node={dialog.node} onClose={closeDialog} onComplete={async () => { closeDialog(); notify("节点地区标识已更新"); await load(true); }} /> : null}
      {dialog?.kind === "rename" ? <BatchRenameDialog nodes={dialog.nodes} onClose={closeDialog} onComplete={async (succeeded, failed) => { closeDialog(); if (failed) notify(`批量改名完成：成功 ${succeeded}，失败 ${failed}`, "error"); else notify(`已修改 ${succeeded} 个节点名称`); await load(true); }} /> : null}
      {dialog?.kind === "tags" ? <BatchTagsDialog nodes={dialog.nodes} available={allTags} onClose={closeDialog} onComplete={async (succeeded, failed) => { closeDialog(); if (failed) notify(`批量标签更新完成：成功 ${succeeded}，失败 ${failed}`, "error"); else notify(`已更新 ${succeeded} 个节点标签`); await load(true); }} /> : null}
      {dialog?.kind === "speed" ? <SpeedDialog nodes={nodes} initialNodeIDs={dialog.nodeIDs} latest={latest} notify={notify} onClose={closeDialog} onRefresh={() => load(true)} onOpenHistory={(nodeID) => setDialog({ kind: "history", nodeID })} onManageTesters={() => setDialog({ kind: "testers" })} /> : null}
      {dialog?.kind === "history" ? <SpeedHistoryDialog initialNodeID={dialog.nodeID} onClose={closeDialog} /> : null}
      {dialog?.kind === "testers" ? <TestersDialog notify={notify} onClose={closeDialog} /> : null}
      {dialog?.kind === "uris" ? <URIManagerDialog notify={notify} onClose={closeDialog} /> : null}
      {dialog?.kind === "subscriptions" ? <ExternalSubscriptionsDialog notify={notify} onClose={closeDialog} onNodesChanged={() => load(true)} /> : null}
      {dialog?.kind === "route" ? <RoutedOutboundDialog node={dialog.node} nodes={nodes} isAdmin={isAdmin} userStatus={userRouted} onClose={closeDialog} onComplete={async () => { closeDialog(); notify(isAdmin ? "路由出站已创建" : "私有路由出站已创建"); await load(true); }} /> : null}
      {dialog?.kind === "qr" ? (
        <NodeShareQRCodeDialog
          node={dialog.node}
          server={getServerForNode(dialog.node)}
          servers={remoteServers}
          overrideAddress={dialog.overrideAddress}
          displayName={dialog.displayName}
          protocolLabel={dialog.protocolLabel}
          notify={notify}
          onClose={closeDialog}
        />
      ) : null}
      {dialog?.kind === "temp-sub" ? <TempSubscriptionDialog nodes={dialog.nodes} notify={notify} onClose={closeDialog} /> : null}
      {dialog?.kind === "duplicates" ? <DuplicateNodesDialog groups={dialog.groups} onClose={closeDialog} onDelete={deleteDuplicateSelection} /> : null}
      {editingForward ? (
        <ForwardEditDialog
          admin={isAdmin}
          forward={editingForward}
          nodes={nodes.filter((n) => n.enabled) as unknown as NodeItem[]}
          servers={remoteServers}
          templates={templates}
          onClose={() => setEditingForward(undefined)}
          onComplete={async () => {
            setEditingForward(undefined);
            notify("转发已更新");
            await load(true);
          }}
        />
      ) : null}
      {forwardWizardOpen ? (
        <ForwardWizard
          grants={activeGrants}
          initialTargetNodeID={wizardTargetNodeID}
          nodes={nodes.filter((n) => n.enabled) as unknown as NodeItem[]}
          templates={templates}
          onClose={() => {
            setForwardWizardOpen(false);
            setWizardTargetNodeID(undefined);
          }}
          onComplete={async () => {
            setForwardWizardOpen(false);
            setWizardTargetNodeID(undefined);
            notify("转发创建任务已提交");
            await load(true);
          }}
        />
      ) : null}
      {deletingForward ? (
        <ConfirmDialog
          title="删除转发"
          description={`将停止“${deletingForward.name}”入口并清理每一跳端口。此操作无法撤销。`}
          confirmLabel="确认删除"
          tone="danger"
          working={sameID(workingForwardID, deletingForward.id)}
          onCancel={() => !workingForwardID && setDeletingForward(undefined)}
          onConfirm={async () => {
            setWorkingForwardID(deletingForward.id);
            try {
              const endpoint = isAdmin
                ? `/api/admin/forwards/${encodeURIComponent(resourceID(deletingForward))}`
                : `/api/user/forwards/${encodeURIComponent(resourceID(deletingForward))}`;
              await api.delete(endpoint, undefined, { idempotencyKey: idempotencyKey() });
              notify("转发删除任务已提交");
              setDeletingForward(undefined);
              await load(true);
            } catch (reason) {
              notify(reason instanceof Error ? reason.message : "删除转发失败", "error");
            } finally {
              setWorkingForwardID(null);
            }
          }}
        />
      ) : null}
      {pending ? <ConfirmDialog title={pending.title} description={pending.description} confirmLabel={pending.confirmLabel} tone={pending.tone} working={working} onCancel={() => !working && setPending(null)} onConfirm={() => void runPending()} /> : null}
    </div>
  );
}

function DuplicateNodesDialog({ groups, onClose, onDelete }: { groups: DuplicateNodeGroup[]; onClose: () => void; onDelete: (nodeIDs: number[]) => Promise<void> }) {
  const [survivors, setSurvivors] = useState<Record<string, number>>(() => Object.fromEntries(groups.map((group) => [group.key, group.nodes[0].id])));
  const [working, setWorking] = useState(false);
  const deleteIDs = groups.flatMap((group) => group.nodes.filter((node) => node.id !== survivors[group.key]).map((node) => node.id));
  const submit = async () => {
    setWorking(true);
    try {
      await onDelete(deleteIDs);
    } finally {
      setWorking(false);
    }
  };
  return (
    <Dialog title="确认删除重复节点" description={`发现 ${groups.length} 组重复配置。请确认每组要保留的节点。`} onClose={onClose} wide dismissible={!working}>
      <div className="nw-duplicate-groups">
        {groups.map((group, index) => (
          <fieldset key={group.key}>
            <legend>重复组 {index + 1}</legend>
            {group.nodes.map((node) => {
              const tags = node.tags?.length ? node.tags : node.tag ? [node.tag] : [];
              const keep = survivors[group.key] === node.id;
              return <label key={node.id} className={keep ? "is-survivor" : ""}>
                <input type="radio" name={`duplicate-${index}`} aria-label={`保留 ${node.node_name}`} checked={keep} onChange={() => setSurvivors((current) => ({ ...current, [group.key]: node.id }))} />
                <span><strong>{node.node_name}</strong><small>#{node.id} · {nodeSource(node) === "managed" ? "受管节点" : nodeSource(node) === "routed" ? "路由出站" : "导入节点"}{tags.length ? ` · ${tags.join("、")}` : " · 无标签"}</small></span>
                <Badge tone={keep ? "good" : "warn"}>{keep ? "保留" : "删除"}</Badge>
              </label>;
            })}
          </fieldset>
        ))}
      </div>
      <div className="dialog-actions">
        <Button type="button" variant="secondary" onClick={onClose} disabled={working}>取消</Button>
        <Button type="button" variant="danger" onClick={() => void submit()} disabled={working || !deleteIDs.length}>{working ? <Spinner label="正在删除" /> : `删除 ${deleteIDs.length} 个节点`}</Button>
      </div>
    </Dialog>
  );
}

function NodeActions({ node, isAdmin, userRouted, userManagedCreation, onEdit, onConfig, onQRCode, onRelay, onAnyDoor, onTunnelForward, onCancelRelay, onChain, onResolve, onRegion, onRestore, onRoute, onTempSub, onDelete }: {
  node: WorkbenchNode;
  isAdmin: boolean;
  userRouted: UserRoutedOutboundStatus | null;
  userManagedCreation?: UserManagedCreation;
  onEdit: () => void;
  onConfig: () => void;
  onQRCode: () => void;
  onRelay: () => void;
  onAnyDoor: () => void;
  onTunnelForward?: () => void;
  onCancelRelay: () => void;
  onChain: () => void;
  onResolve: () => void;
  onRegion: () => void;
  onRestore: () => void;
  onRoute: () => void;
  onTempSub: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState({ top: 8, left: 8, maxHeight: 320, above: false });
  const triggerWrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const userQuotaAvailable = Boolean(userRouted?.enabled)
    && (userRouted?.quota.max ?? 0) > (userRouted?.quota.used ?? 0)
    && (userRouted?.daily.max ?? 0) > (userRouted?.daily.used ?? 0);
  const canCreateRoute = node.node_type !== "routed" && Boolean(node.original_server && node.inbound_tag) && (isAdmin || userQuotaAvailable);
  const canDeleteUserRoute = !isAdmin && node.node_type === "routed" && node.routed_owner === "user";
  const canDeleteUserManagedCreation = !isAdmin && Boolean(userManagedCreation);
  const isManaged = nodeSource(node) === "managed";
  const credentialPending = node.credential_state === "pending";

  const positionMenu = useCallback(() => {
    const trigger = triggerWrapRef.current?.querySelector("button");
    const menu = menuRef.current;
    if (!trigger || !menu) return;
    const margin = 8;
    const gap = 4;
    const triggerRect = trigger.getBoundingClientRect();
    const menuWidth = menu.offsetWidth || 210;
    const menuHeight = menu.offsetHeight || 360;
    const spaceBelow = Math.max(0, window.innerHeight - triggerRect.bottom - gap - margin);
    const spaceAbove = Math.max(0, triggerRect.top - gap - margin);
    const above = spaceBelow < Math.min(menuHeight, 240) && spaceAbove > spaceBelow;
    const maxHeight = above ? spaceAbove : spaceBelow;
    const renderedHeight = Math.min(menuHeight, maxHeight);
    const maxLeft = Math.max(margin, window.innerWidth - menuWidth - margin);
    const left = Math.min(Math.max(triggerRect.right - menuWidth, margin), maxLeft);
    const top = above
      ? Math.max(margin, triggerRect.top - gap - renderedHeight)
      : Math.min(triggerRect.bottom + gap, window.innerHeight - margin - renderedHeight);
    setMenuPosition({ top, left, maxHeight, above });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    positionMenu();
    menuRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target || triggerWrapRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      triggerWrapRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    window.addEventListener("resize", positionMenu);
    window.addEventListener("scroll", positionMenu, true);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("resize", positionMenu);
      window.removeEventListener("scroll", positionMenu, true);
    };
  }, [open, positionMenu]);

  const choose = (action: () => void) => {
    triggerWrapRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    setOpen(false);
    action();
  };
  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    if (!items.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const offset = event.key === "ArrowDown" ? 1 : -1;
      items[(current + offset + items.length) % items.length].focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      items[event.key === "Home" ? 0 : items.length - 1].focus();
    }
  };
  const menu = open ? createPortal(
    <div
      ref={menuRef}
      className={`nw-row-popover is-portal ${menuPosition.above ? "is-above" : ""}`}
      role="menu"
      aria-label={`${node.node_name} 节点操作`}
      style={{ top: menuPosition.top, left: menuPosition.left, maxHeight: menuPosition.maxHeight }}
      onKeyDown={onMenuKeyDown}
    >
      <button role="menuitem" disabled={credentialPending} onClick={() => choose(onQRCode)}><QrCode size={15} />二维码导入</button>
      <button role="menuitem" disabled={credentialPending} onClick={() => choose(onTempSub)}><Link2 size={15} />临时订阅</button>
      {isAdmin && isManaged && nodeAddress(node).host && nodeAddress(node).port ? <button role="menuitem" onClick={() => choose(onAnyDoor)}><Cable size={15} />任意门转发</button> : null}
      {onTunnelForward && nodeAddress(node).host && nodeAddress(node).port ? <button role="menuitem" onClick={() => choose(onTunnelForward)}><Route size={15} />隧道转发</button> : null}
      {isAdmin && isManaged ? <button role="menuitem" onClick={() => choose(onRelay)}><Shuffle size={15} />{node.relay_orig_server ? "修改中转" : "设置中转"}</button> : null}
      {isAdmin && isManaged && node.relay_orig_server ? <button role="menuitem" onClick={() => choose(onCancelRelay)}><RotateCcw size={15} />取消中转</button> : null}
      {isAdmin && isManaged ? <button role="menuitem" onClick={() => choose(onChain)}><Route size={15} />{node.chain_proxy_node_id ? "修改链式代理" : "设置链式代理"}</button> : null}
      {isAdmin && nodeAddress(node).host && !isIPHost(nodeAddress(node).host) ? <button role="menuitem" onClick={() => choose(onResolve)}><Network size={15} />解析域名为 IP</button> : null}
      {isAdmin ? <button role="menuitem" onClick={() => choose(onRegion)}><MapPin size={15} />地区 Emoji</button> : null}
      {isAdmin && node.original_domain ? <button role="menuitem" onClick={() => choose(onRestore)}><Globe2 size={15} />恢复原域名</button> : null}
      {canCreateRoute ? <button role="menuitem" onClick={() => choose(onRoute)}><Route size={15} />{isAdmin ? "创建路由出站" : "创建私有路由出站"}</button> : null}
      {isAdmin || canDeleteUserRoute || canDeleteUserManagedCreation ? <button role="menuitem" className="is-danger" onClick={() => choose(onDelete)}><Trash2 size={15} />{canDeleteUserRoute ? "删除私有路由出站" : canDeleteUserManagedCreation ? "删除服务器节点" : "删除节点"}</button> : null}
    </div>,
    document.body,
  ) : null;

  return <div className="nw-row-actions">
    <IconButton label={credentialPending ? `${node.node_name} 凭据待下发` : `查看 ${node.node_name} 配置`} disabled={credentialPending} onClick={onConfig}><Eye size={16} /></IconButton>
    {isAdmin ? <IconButton label={`编辑 ${node.node_name}`} onClick={onEdit}><Edit3 size={16} /></IconButton> : null}
    <div ref={triggerWrapRef} className="nw-row-menu">
      <IconButton label={`更多 ${node.node_name} 操作`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)}><MoreHorizontal size={17} /></IconButton>
    </div>
    {menu}
  </div>;
}

function ForwardRowActions({
  forward,
  isAdmin: _isAdmin,
  state,
  entry,
  onConfig,
  onQRCode,
  onEdit,
  onCopy,
  onToggleStatus,
  onRetry,
  onDelete,
}: {
  forward: ForwardRule;
  isAdmin: boolean;
  state: string;
  entry: { host?: string; port?: number };
  onConfig: () => void;
  onQRCode?: () => void;
  onEdit: () => void;
  onCopy: () => void;
  onToggleStatus: () => void;
  onRetry: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState({ top: 8, left: 8, maxHeight: 320, above: false });
  const triggerWrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const positionMenu = useCallback(() => {
    const trigger = triggerWrapRef.current?.querySelector("button");
    const menu = menuRef.current;
    if (!trigger || !menu) return;
    const margin = 8;
    const gap = 4;
    const triggerRect = trigger.getBoundingClientRect();
    const menuWidth = menu.offsetWidth || 210;
    const menuHeight = menu.offsetHeight || 360;
    const spaceBelow = Math.max(0, window.innerHeight - triggerRect.bottom - gap - margin);
    const spaceAbove = Math.max(0, triggerRect.top - gap - margin);
    const above = spaceBelow < Math.min(menuHeight, 240) && spaceAbove > spaceBelow;
    const maxHeight = above ? spaceAbove : spaceBelow;
    const renderedHeight = Math.min(menuHeight, maxHeight);
    const maxLeft = Math.max(margin, window.innerWidth - menuWidth - margin);
    const left = Math.min(Math.max(triggerRect.right - menuWidth, margin), maxLeft);
    const top = above
      ? Math.max(margin, triggerRect.top - gap - renderedHeight)
      : Math.min(triggerRect.bottom + gap, window.innerHeight - margin - renderedHeight);
    setMenuPosition({ top, left, maxHeight, above });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    positionMenu();
    menuRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target || triggerWrapRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      triggerWrapRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    window.addEventListener("resize", positionMenu);
    window.addEventListener("scroll", positionMenu, true);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("resize", positionMenu);
      window.removeEventListener("scroll", positionMenu, true);
    };
  }, [open, positionMenu]);

  const choose = (action: () => void) => {
    triggerWrapRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    setOpen(false);
    action();
  };
  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    if (!items.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const offset = event.key === "ArrowDown" ? 1 : -1;
      items[(current + offset + items.length) % items.length].focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      items[event.key === "Home" ? 0 : items.length - 1].focus();
    }
  };

  const canCopy = state === "active" && Boolean(entry.host && entry.port);

  const menu = open ? createPortal(
    <div
      ref={menuRef}
      className={`nw-row-popover is-portal ${menuPosition.above ? "is-above" : ""}`}
      role="menu"
      aria-label={`${forward.name} 转发操作`}
      style={{ top: menuPosition.top, left: menuPosition.left, maxHeight: menuPosition.maxHeight }}
      onKeyDown={onMenuKeyDown}
    >
      <button role="menuitem" disabled={!canCopy} onClick={() => choose(onCopy)}>
        <Copy size={15} />复制入口地址
      </button>
      {onQRCode ? (
        <button role="menuitem" disabled={!canCopy} onClick={() => choose(onQRCode)}>
          <QrCode size={15} />二维码导入
        </button>
      ) : null}
      <button role="menuitem" onClick={() => choose(onConfig)}>
        <Eye size={15} />查看客户端配置
      </button>
      <button role="menuitem" onClick={() => choose(onEdit)}>
        <Edit3 size={15} />编辑转发
      </button>
      <button role="menuitem" onClick={() => choose(onToggleStatus)}>
        {state === "active" ? <CirclePause size={15} /> : <CirclePlay size={15} />}
        {state === "active" ? "暂停转发" : "恢复转发"}
      </button>
      {["error", "degraded"].includes(state) ? (
        <button role="menuitem" onClick={() => choose(onRetry)}>
          <RotateCcw size={15} />重试下发
        </button>
      ) : null}
      <button role="menuitem" className="is-danger" onClick={() => choose(onDelete)}>
        <Trash2 size={15} />删除转发
      </button>
    </div>,
    document.body,
  ) : null;

  return (
    <div className="nw-row-actions">
      <IconButton label={`查看 ${forward.name} 配置`} onClick={onConfig}>
        <Eye size={16} />
      </IconButton>
      <IconButton label={`编辑 ${forward.name}`} onClick={onEdit}>
        <Edit3 size={16} />
      </IconButton>
      <div ref={triggerWrapRef} className="nw-row-menu">
        <IconButton label={`更多 ${forward.name} 操作`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          <MoreHorizontal size={17} />
        </IconButton>
      </div>
      {menu}
    </div>
  );
}

export function NodeEditor({ node, isAdmin = false, forwardTarget, availableNodes = [], availableServers = [], availableTags = [], onClose, onComplete }: { node?: WorkbenchNode; isAdmin?: boolean; forwardTarget?: WorkbenchNode; availableNodes?: WorkbenchNode[]; availableServers?: Array<Pick<RemoteServer, "id" | "name" | "domain" | "ip_address">>; availableTags?: string[]; onClose: () => void; onComplete: (message: string) => void }) {
  const initial = node ? readConfig(node) : { name: "", type: "vless", server: "", port: 443 };
  const [editorTab, setEditorTab] = useState<"meta" | "inbound">("meta");
  const [configFormat, setConfigFormat] = useState<"yaml" | "json">("yaml");
  const [yamlStyle, setYamlStyle] = useState<ClashYAMLStyle>(() => readClashYAMLStyle());
  const [form, setForm] = useState({
    name: node?.node_name || String(initial.name || ""),
    protocol: node?.protocol || String(initial.type || "vless"),
    server: String(initial.server || ""),
    port: String(initial.port || 443),
    rawURL: node?.raw_url || "",
    enabled: node?.enabled ?? true,
    config: formatProxyToClashYAML(initial, readClashYAMLStyle()),
  });
  const [tags, setTags] = useState(() => nodeTags(node ?? {} as WorkbenchNode));
  const [tagInput, setTagInput] = useState("");
  const [outboundPolicy, setOutboundPolicy] = useState<OutboundPolicy>(() => node?.outbound_policy ?? {});
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const tunnelNode = isTunnelNode(node);
  const [targetID, setTargetID] = useState(node?.forward_node_id || forwardTarget?.id || 0);
  const [targetAddressMode, setTargetAddressMode] = useState(node?.forward_target_host ? "domain" : "node");
  const [targetDomain, setTargetDomain] = useState(node?.forward_target_host || "");
  const targetCandidates = [...new Map([...availableNodes, ...(forwardTarget ? [forwardTarget] : [])].map(item => [item.id, item])).values()].filter(item => item.id !== node?.id && item.enabled && item.original_server && item.inbound_tag && item.node_type !== "routed" && !isTunnelNode(item) && nodeProtocolKey(item.protocol) !== "wireguard");
  const selectedTarget = targetCandidates.find(item => item.id === targetID);
  const selectedTargetServer = availableServers.find(item => item.name === selectedTarget?.original_server);
  const configuredTargetDomain = selectedTargetServer?.domain?.trim() || "";
  const effectiveTargetDomain = configuredTargetDomain || targetDomain.trim();
  const effectiveTargetIP = selectedTargetServer?.ip_address || (selectedTarget ? String(readConfig(selectedTarget).server || "") : "");
  const chooseTarget = (id: number) => {
    setTargetID(id); setError("");
    setTargetAddressMode("node"); setTargetDomain("");
    const target = targetCandidates.find(item => item.id === id);
    if (!target) return;
    const inherited = readConfig(target);
    delete inherited["x-relaydock-managed-users"];
    delete inherited["x-arcway-managed-users"];
    setForm(current => {
      const previous = targetCandidates.find(item => item.id === targetID);
      const name = previous && current.name === `${previous.node_name} | Tunnel` ? `${target.node_name} | Tunnel` : current.name;
      return { ...current, name, protocol: target.protocol, config: formatProxyToClashYAML({ ...inherited, name, server: current.server, port: Number(current.port) }, yamlStyle) };
    });
  };
  const protocolOptions = form.protocol && !protocols.includes(form.protocol.toLowerCase()) ? [form.protocol, ...protocols] : protocols;
  const switchConfigFormat = (nextFormat: "yaml" | "json", nextStyle: ClashYAMLStyle = yamlStyle) => {
    if (nextFormat === configFormat && (nextFormat === "json" || nextStyle === yamlStyle)) return;
    setError("");
    try {
      const parsed = parseClashProxyInput(form.config || "{}");
      setForm((current) => ({
        ...current,
        config: nextFormat === "yaml" ? formatProxyToClashYAML(parsed, nextStyle) : formatProxyToClashJSON(parsed),
      }));
      setConfigFormat(nextFormat);
      if (nextFormat === "yaml") {
        setYamlStyle(nextStyle);
        saveClashYAMLStyle(nextStyle);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "配置格式转换失败");
    }
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setWorking(true);
    setError("");
    try {
      if (tunnelNode && node) {
        if (!selectedTarget) throw new Error("请选择已启用的受管代理节点作为转发目标");
        if (!form.name.trim()) throw new Error("请填写节点名称");
        if (targetAddressMode === "domain" && !selectedTargetServer) throw new Error("未读取到目标服务器信息，请刷新后重试");
        if (targetAddressMode === "domain" && !effectiveTargetDomain) throw new Error("请填写目标域名，保存后将同步到服务器管理");
        const result = await api.post<{ success?: boolean; warning?: string }>(`/api/admin/forward-nodes/${node.id}/target`, {
          target_node_id: targetID, expected_target_node_id: node.forward_node_id || forwardTarget?.id || 0,
          target_host: targetAddressMode === "domain" ? effectiveTargetDomain : "", expected_target_host: node.forward_target_host || "",
          use_server_domain: targetAddressMode === "domain", expected_server_domain: selectedTargetServer?.domain,
          node_name: form.name.trim(), tags, enabled: form.enabled,
        }, { timeoutMs: 90000 });
        if (result.success !== true) throw new Error("服务器未确认转发目标已更新，请刷新后检查");
        onComplete(result.warning || "转发目标与绑定关系已更新");
        return;
      }
      const config = parseClashProxyInput(form.config || "{}");
      const portNum = Number(form.port);
      config.name = form.name.trim();
      if (!tunnelNode) config.type = form.protocol.trim().toLowerCase();
      config.server = form.server.trim();
      config.port = portNum;
      if (!config.name || !config.type || !config.server || !portNum) throw new Error("名称、协议、服务器地址和端口均为必填项");
      if (portNum < 1 || portNum > 65535) throw new Error("端口必须在 1-65535 之间");
      const configJSON = JSON.stringify(config);
      const payload = {
        raw_url: form.rawURL.trim(),
        node_name: form.name.trim(),
        protocol: form.protocol.trim().toLowerCase(),
        parsed_config: configJSON,
        clash_config: configJSON,
        enabled: form.enabled,
        tag: tags[0] || "",
        tags,
        inbound_tag: node?.inbound_tag || "",
        chain_proxy_node_id: node?.chain_proxy_node_id ?? null,
        ...(node?.original_server && node?.inbound_tag && !tunnelNode ? { outbound_policy: outboundPolicy } : {}),
      };
      const result = node
        ? await api.put<{ outbound_policy_warning?: string }>(`/api/admin/nodes/${node.id}`, payload)
        : await api.post<{ outbound_policy_warning?: string }>("/api/admin/nodes", payload);

      if (result.outbound_policy_warning) {
        setError(result.outbound_policy_warning);
        return;
      }
      onComplete(node ? "节点已更新" : "节点已创建");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "保存失败");
    } finally { setWorking(false); }
  };
  const addTag = (value: string) => {
    const clean = value.trim();
    if (clean && !tags.includes(clean)) setTags((current) => [...current, clean]);
    setTagInput("");
  };
  const managedServer = node?.original_server ? availableServers.find((item) => item.name === node.original_server) : undefined;
  const canEditServerInbound = Boolean(
    isAdmin &&
    node &&
    managedServer?.id &&
    node.inbound_tag &&
    !tunnelNode &&
    node.node_type !== "routed" &&
    nodeProtocolKey(node.protocol) !== "wireguard",
  );
  const siblingInboundHosts = node?.original_server && node?.inbound_tag
    ? availableNodes
        .filter((item) => item.id !== node.id && item.original_server === node.original_server && item.inbound_tag === node.inbound_tag)
        .map((item) => String(readConfig(item).server || ""))
    : [];
  const ipVersionHint = inferInboundIPVersionHint(String(initial.server || ""), siblingInboundHosts);
  return <Dialog title={node ? `编辑 ${node.node_name}` : "手工添加节点"} description={tunnelNode ? "任意门转发入口，客户端协议与凭据沿用目标节点" : canEditServerInbound ? "可修改节点信息，也可直接调整服务端入站参数（流控、密钥、传输与端口）" : "基础字段会同步写回完整 Clash 节点配置"} onClose={onClose} wide>
    {canEditServerInbound ? (
      <div className="nw-tabs" role="tablist" aria-label="节点编辑分区">
        <button type="button" role="tab" aria-selected={editorTab === "meta"} className={editorTab === "meta" ? "is-active" : ""} onClick={() => setEditorTab("meta")}>基础信息</button>
        <button type="button" role="tab" aria-selected={editorTab === "inbound"} className={editorTab === "inbound" ? "is-active" : ""} onClick={() => setEditorTab("inbound")}>服务端入站</button>
      </div>
    ) : null}
    {canEditServerInbound && editorTab === "inbound" && managedServer && node ? (
      <ManagedInboundEditor
        serverId={managedServer.id}
        serverName={managedServer.name}
        inboundTag={node.inbound_tag}
        ipVersionHint={ipVersionHint}
        relayServer={node.relay_orig_server ? String(initial.server || "") : undefined}
        relayPort={node.relay_orig_server ? Number(initial.port || 0) : undefined}
        onCancel={onClose}
        onSaved={(message) => onComplete(message)}
      />
    ) : <form className="form-stack" onSubmit={submit}>
      {error ? <ErrorState message={error} /> : null}
      <div className="form-grid"><Field label="节点名称"><input autoFocus required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></Field>{tunnelNode ? <Field label="节点类型"><input readOnly value="任意门转发（TCP + UDP）" /></Field> : <Field label="协议"><select value={form.protocol} onChange={(event) => setForm({ ...form, protocol: event.target.value })}>{protocolOptions.map((item) => <option value={item} key={item}>{item.toUpperCase()}</option>)}</select></Field>}</div>
      {tunnelNode ? <><Field label="转发目标" hint="选择现有受管代理节点；保存后同步切换实际转发、订阅配置和列表分组。"><select aria-label="转发目标" required disabled={working} value={targetID} onChange={event => chooseTarget(Number(event.target.value))}>{!selectedTarget ? <option value={targetID}>{targetID ? `节点 #${targetID}（不可用，请重新选择）` : "请选择转发目标"}</option> : null}{targetCandidates.map(item => <option key={item.id} value={item.id}>{item.node_name} · #{item.id} · {item.protocol.toUpperCase()} · {item.original_server}</option>)}</select></Field><div className="form-grid"><Field label="转发地址" hint="目标节点的端口、协议和凭据保持继承。"><select aria-label="转发地址" value={targetAddressMode} disabled={working} onChange={event => setTargetAddressMode(event.target.value)}><option value="node">使用服务器 IP（默认）</option><option value="domain">使用服务器节点域名（DDNS）</option></select></Field>{targetAddressMode === "domain" ? <Field label="目标域名" hint={configuredTargetDomain ? `来自服务器管理 · ${selectedTargetServer?.name}；如需修改，请前往服务器管理。` : selectedTargetServer ? "服务器尚未填写节点域名；保存后将同步到服务器管理的“节点域名”。" : "未读取到目标服务器信息，请刷新后重试。"}><input aria-label="目标域名" required readOnly={Boolean(configuredTargetDomain)} disabled={working || !selectedTargetServer} type="text" spellCheck={false} autoCapitalize="none" value={configuredTargetDomain || targetDomain} onChange={event => setTargetDomain(event.target.value)} placeholder="例如 node.example.com" /></Field> : null}</div>{selectedTarget ? <div className="nw-inline-note" role="status"><Link2 size={16} /><span>转发至：<strong>{selectedTarget.node_name}</strong> · {targetAddressMode === "domain" ? effectiveTargetDomain || "待填写域名" : effectiveTargetIP}:{String(readConfig(selectedTarget).port || "")} · {selectedTarget.protocol.toUpperCase()}{targetID !== node?.forward_node_id || (targetAddressMode === "domain" ? effectiveTargetDomain : "") !== (node?.forward_target_host || "") ? "（保存后生效）" : ""}</span></div> : null}</> : null}
      <div className="form-grid"><Field label="服务器地址" hint={tunnelNode ? "入口地址与端口由服务器上的任意门入站维护" : undefined}><input aria-label="服务器地址" required readOnly={tunnelNode} value={form.server} onChange={(event) => setForm({ ...form, server: event.target.value })} placeholder="example.com 或 IP" /></Field><Field label="端口"><input required readOnly={tunnelNode} type="number" min="1" max="65535" value={form.port} onChange={(event) => setForm({ ...form, port: event.target.value })} /></Field></div>
      <Field label="标签" hint="选择已有标签，或输入新标签后按回车"><div className="nw-chip-input">{tags.map((item) => <span key={item}>{item}<button type="button" aria-label={`移除标签 ${item}`} onClick={() => setTags((current) => current.filter((tag) => tag !== item))}><X size={12} /></button></span>)}<input aria-label="添加标签" value={tagInput} onChange={(event) => setTagInput(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === ",") { event.preventDefault(); addTag(tagInput); } }} onBlur={() => addTag(tagInput)} placeholder={tags.length ? "继续输入" : "输入标签后按回车"} /></div></Field>
      {availableTags.length ? <div className="nw-tag-choices" aria-label="已有标签">{availableTags.map((item) => <button type="button" key={item} className={tags.includes(item) ? "is-active" : ""} aria-pressed={tags.includes(item)} onClick={() => setTags((current) => current.includes(item) ? current.filter((tag) => tag !== item) : [...current, item])}>{item}</button>)}</div> : null}
      {!tunnelNode ? <Field label="原始 URI（可选）"><input value={form.rawURL} onChange={(event) => setForm({ ...form, rawURL: event.target.value })} placeholder="vless://..." /></Field> : null}
      {node?.original_server ? <div className="nw-inline-note"><Server size={16} /><span>受管服务器：<strong>{node.original_server}</strong>{node.inbound_tag ? ` · 入站 ${node.inbound_tag}` : ""}</span></div> : null}
      {node?.original_server && node?.inbound_tag && !tunnelNode ? (
        <OutboundPolicyEditor value={outboundPolicy} onChange={setOutboundPolicy} disabled={working} />
      ) : null}
      {tunnelNode ? <details className="nw-forward-config"><summary>客户端订阅配置（继承目标节点）</summary><p>客户端协议：{form.protocol.toUpperCase()}。这是供客户端连接转发入口的配置，任意门入口本身不会变成该协议。</p><pre>{form.config}</pre></details> : <><div className="nw-tabs" role="tablist" aria-label="节点配置格式">
        <button type="button" role="tab" aria-selected={configFormat === "yaml" && yamlStyle === "block"} className={configFormat === "yaml" && yamlStyle === "block" ? "is-active" : ""} onClick={() => switchConfigFormat("yaml", "block")}>YAML 竖版</button>
        <button type="button" role="tab" aria-selected={configFormat === "yaml" && yamlStyle === "flow"} className={configFormat === "yaml" && yamlStyle === "flow" ? "is-active" : ""} onClick={() => switchConfigFormat("yaml", "flow")}>YAML 单行</button>
        <button type="button" role="tab" aria-selected={configFormat === "json"} className={configFormat === "json" ? "is-active" : ""} onClick={() => switchConfigFormat("json")}>JSON</button>
      </div>
      <Field label={configFormat === "yaml" ? "标准 Clash 节点配置 (YAML)" : "Clash JSON 配置"} hint="支持标准 Clash YAML（proxies: - ...）或 JSON 格式，保存前自动以顶部基础字段覆盖 name/type/server/port"><textarea className="nw-code-editor" rows={14} spellCheck={false} value={form.config} onChange={(event) => setForm({ ...form, config: event.target.value })} /></Field></>}
      <div className="nw-node-enabled-toggle"><Toggle checked={form.enabled} onChange={(enabled) => setForm({ ...form, enabled })} label="启用节点" /></div>
      <div className="dialog-actions"><Button type="button" variant="secondary" onClick={onClose} disabled={working}>取消</Button><Button type="submit" disabled={working}>{working ? <Spinner label="正在保存" /> : <><Check size={16} />保存节点</>}</Button></div>
    </form>}
  </Dialog>;
}

function serverReady(server: RemoteServer): boolean {
  return Boolean(server.ws_connected || server.status === "online" || server.status === "connected");
}

function managedCertificateUsable(certificate: ManagedCertificate): boolean {
  return isTLSCertificateUsable(certificate);
}

export function managedCertificateNameMatchesHost(name: string, hostname: string): boolean {
  return matchCertificateNameToHost(name, hostname);
}

export function managedCertificateMatchesServer(certificate: ManagedCertificate, server: RemoteServer | undefined): boolean {
  return managedCertificateUsable(certificate) && managedCertificateCoversServer(certificate, server);
}

export function managedTLSHostnameForCertificate(certificate: ManagedCertificate | undefined, server: RemoteServer | undefined, current: string): string {
  return resolveTLSHostnameForCertificate(certificate, server, current);
}

function protocolLabel(value: ManagedProtocol): string {
  return managedProtocolOptions.find((item) => item.value === value)?.label ?? value;
}

const managedProtocolFamilies = Array.from(new Map(managedProtocolOptions.map((item) => [item.family, item.familyLabel])).entries());

const managedProtocolGrantScopes: Partial<Record<ManagedProtocol, { family: ManagedGrantProtocol; profile: ManagedGrantProtocolProfile }>> = {
  vless: { family: "vless", profile: "vless-tcp-none" },
  "vless-reality": { family: "vless", profile: "vless-reality" },
  "vless-tls": { family: "vless", profile: "vless-tcp-tls" },
  "vless-grpc-tls": { family: "vless", profile: "vless-grpc-tls" },
  "vless-wss": { family: "vless", profile: "vless-wss" },
  "vless-ws": { family: "vless", profile: "vless-ws" },
  vmess: { family: "vmess", profile: "vmess-tcp-none" },
  "vmess-tls": { family: "vmess", profile: "vmess-tcp-tls" },
  "vmess-grpc-tls": { family: "vmess", profile: "vmess-grpc-tls" },
  "vmess-wss": { family: "vmess", profile: "vmess-wss" },
  "vmess-ws": { family: "vmess", profile: "vmess-ws" },
  trojan: { family: "trojan", profile: "trojan-tcp-tls" },
  "trojan-reality": { family: "trojan", profile: "trojan-reality" },
  "trojan-grpc-tls": { family: "trojan", profile: "trojan-grpc-tls" },
  "trojan-wss": { family: "trojan", profile: "trojan-wss" },
  hysteria2: { family: "hysteria", profile: "hysteria2" },
  socks5: { family: "socks", profile: "socks5" },
  http: { family: "http", profile: "http" },
};

export function managedGrantAllowsProtocol(grant: UserManagedCreationGrant | undefined, protocol: ManagedProtocol, ssCipher?: ManagedInboundDraft["ssCipher"]): boolean {
  if (!grant) return false;
  if (protocol === "wireguard" || protocol === "anydoor") return false;
  if (protocol === "shadowsocks" && (ssCipher === "chacha20-ietf-poly1305" || ssCipher === shadowsocks2022ChaChaCipher)) return false;
  const scopes = protocol === "shadowsocks"
    ? (ssCipher
      ? [{
          family: "shadowsocks" as const,
          profile: (ssCipher.startsWith("2022-") ? "shadowsocks-2022" : "shadowsocks-classic") as ManagedGrantProtocolProfile,
        }]
      : [
          { family: "shadowsocks" as const, profile: "shadowsocks-classic" as const },
          { family: "shadowsocks" as const, profile: "shadowsocks-2022" as const },
        ])
    : managedProtocolGrantScopes[protocol] ? [managedProtocolGrantScopes[protocol]!] : [];
  if (!scopes.length) return false;
  const families = grant.allowed_protocols ?? [];
  const profiles = grant.allowed_protocol_profiles ?? [];
  return scopes.some(({ family, profile }) =>
    (families.length === 0 || families.includes(family)) && (profiles.length === 0 || profiles.includes(profile)));
}

function userCreationGrant(server: RemoteServer | undefined): UserManagedCreationGrant | undefined {
  return server && "grant" in server ? (server as UserManagedCreationServer).grant : undefined;
}

function serverCreateReady(server: RemoteServer, isAdmin: boolean): boolean {
  if (server.xray_mode === "probe") return false;
  if (!serverReady(server)) return false;
  if (isAdmin) return true;
  if ((server as UserManagedCreationServer).inbound_error) return false;
  const grant = userCreationGrant(server);
  if (!grant || grant.state !== "active") return false;
  return !grant.max_active_nodes || (grant.active_node_count ?? 0) < grant.max_active_nodes;
}

function availableInboundPort(server: RemoteServer | undefined, protocol: ManagedProtocol): string {
  // The server's HTTPS listener multiplexes WSS on public port 443.
  if (isManagedWSSProtocol(protocol)) return "443";
  const used = new Set((server?.inbounds ?? []).map((inbound) => Number(inbound.port)).filter(Boolean));
  const preferred = protocol === "anydoor"
    ? [2033]
    : protocol === "wireguard"
    ? [51820, 51821, 51822]
    : protocol === "hysteria2"
    ? [8443, 24443]
    : isManagedPlainWSProtocol(protocol)
      ? [8080, 2082, 8880, 8081, 2052]
      : [443, 8443, 10443, 18443, 24443];
  const selected = preferred.find((port) => !used.has(port));
  if (selected) return String(selected);
  for (let port = 20000; port <= 60000; port += 1) if (!used.has(port)) return String(port);
  return "443";
}

function protocolRequiresManagedTLSCert(
  protocol: ManagedProtocol,
  chitandaTransport?: ManagedInboundDraft["chitandaTransport"],
): boolean {
  if (isManagedWSSProtocol(protocol)) return true;
  if (protocol === "chitanda") {
    return chitandaTransport !== "stream" && chitandaTransport !== "h1";
  }
  return Boolean(managedProtocolOptions.find((item) => item.value === protocol)?.requiresCertificate);
}

function managedInboundPreview(draft: ManagedInboundDraft, isAdmin: boolean): Record<string, unknown> {
  const inbound = draft.protocol === "wireguard"
    ? buildManagedWireGuardInbound(draft)
    : buildManagedInboundRequest(draft, { omitWSSServerOverrides: !isAdmin }).inbound;
  if (isAdmin) return inbound;
  const preview = JSON.parse(JSON.stringify(inbound)) as Record<string, unknown>;
  const settings = preview.settings && typeof preview.settings === "object" && !Array.isArray(preview.settings)
    ? preview.settings as Record<string, unknown>
    : undefined;
  if (!settings) return preview;
  for (const key of ["clients", "users", "accounts"]) {
    const entries = settings[key];
    if (!Array.isArray(entries)) continue;
    settings[key] = entries.map((entry) => {
      const source = entry && typeof entry === "object" && !Array.isArray(entry) ? entry as Record<string, unknown> : {};
      return {
        credential: "创建后由服务端自动生成",
        ...Object.fromEntries(["flow", "level", "version"].filter((field) => source[field] !== undefined).map((field) => [field, source[field]])),
      };
    });
  }
  for (const key of ["password", "user", "pass", "auth", "psk"]) {
    if (settings[key] !== undefined) settings[key] = "创建后由服务端自动生成";
  }
  return preview;
}

function ManagedNodeWizard({ nodes, isAdmin, initialServerID, userContext, onClose, onComplete }: { nodes: WorkbenchNode[]; isAdmin: boolean; initialServerID?: number; userContext?: UserManagedCreationContext; onClose: () => void; onComplete: (message: string, tone?: "success" | "error") => void }) {
  const wizardRef = useRef<HTMLDivElement>(null);
  const inventoryRequestRef = useRef(0);
  const realityDomainsRequestRef = useRef(0);
  const wireGuardKeyGenerationRef = useRef(0);
  const [step, setStep] = useState(1);
  const [servers, setServers] = useState<RemoteServer[]>([]);
  const [certificates, setCertificates] = useState<ManagedCertificate[]>([]);
  const [serverID, setServerID] = useState(() => initialServerID ? String(initialServerID) : "");
  const [draft, setDraft] = useState<ManagedInboundDraft>(() => newManagedInboundDraft());
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [keyWorking, setKeyWorking] = useState(false);
  const [wireGuardKeyWorking, setWireGuardKeyWorking] = useState(false);
  const [domainWorking, setDomainWorking] = useState(false);
  const [inventoryWorking, setInventoryWorking] = useState(false);
  const [inventoryServerID, setInventoryServerID] = useState("");
  const [realityDomains, setRealityDomains] = useState<RealityDomainProbe[]>([]);
  const [wireGuardCreated, setWireGuardCreated] = useState<WireGuardCreatedState | null>(null);
  const [outboundPolicy, setOutboundPolicy] = useState<OutboundPolicy>({});
  const [error, setError] = useState("");
  const selectedServer = servers.find((server) => String(server.id) === serverID);
  const portable = isPortableServer(selectedServer);
  const selectedGrant = userCreationGrant(selectedServer);
  const readyServers = servers.filter((server) => serverCreateReady(server, isAdmin));
  const allowedProtocolOptions = isAdmin ? managedProtocolOptions
    : managedProtocolOptions.filter((item) => managedGrantAllowsProtocol(selectedGrant, item.value));
  const selectedProtocol = managedProtocolOptions.find((item) => item.value === draft.protocol);
  const selectedFamily = selectedProtocol?.family ?? "vless";
  const familyProtocols = allowedProtocolOptions.filter((item) => item.family === selectedFamily);
  const allowedProtocolFamilies = Array.from(new Map(allowedProtocolOptions.map((item) => [item.family, item.familyLabel])).entries());
  const forwardingCandidates = nodes.filter((node) => {
    const address = nodeAddress(node);
    return nodeSource(node) === "managed" && Boolean(address.host && address.port);
  });
  const selectedForwardNode = forwardingCandidates.find((node) => String(node.id) === draft.forwardNodeId);
  const validCertificates = certificates.filter((certificate) => isTLSCertificateUsable(certificate, Date.now(), selectedServer?.id));
  const matchingWSSCertificates = certificates.filter((certificate) => managedCertificateMatchesServer(certificate, selectedServer));
  const isWSS = isManagedWSSProtocol(draft.protocol);
  const wssReady = Boolean(selectedServer?.domain?.trim() && matchingWSSCertificates.length);
  const requiresTLSCert = protocolRequiresManagedTLSCert(draft.protocol, draft.chitandaTransport);
  const selectedTLSCertificate = validCertificates.find((item) => String(item.id) === draft.certificateId);
  const autoMatchedTLSCert = draft.domain.trim()
    ? findBestMatchingCertificate(validCertificates, draft.domain, selectedServer?.id)
    : undefined;
  const selectedTLSCertRank = selectedTLSCertificate && draft.domain.trim()
    ? certificateMatchRankForHost(selectedTLSCertificate, draft.domain)
    : -1;
  const tlsMatchHint = !validCertificates.length
    ? "暂无可用托管证书，请先到证书管理申请或上传"
    : draft.domain.trim()
      ? selectedTLSCertificate && selectedTLSCertRank >= 0
        ? `已自动匹配${selectedTLSCertRank === 0 ? "单域名" : "泛域名"}证书（${selectedTLSCertificate.domain}）`
        : autoMatchedTLSCert
          ? `已自动匹配${autoMatchedTLSCert.matchKind === "exact" ? "单域名" : "泛域名"}证书（${autoMatchedTLSCert.certificate.domain}）`
          : "未匹配到覆盖当前域名的有效证书，请调整域名或手动选择"
      : "填写域名后将自动匹配单域名或泛域名证书";

  const updateTLSDomain = (nextDomain: string) => {
    const matched = findBestMatchingCertificate(validCertificates, nextDomain, selectedServer?.id);
    setDraft((current) => ({
      ...current,
      domain: nextDomain,
      certificateId: matched ? String(matched.certificate.id) : "",
    }));
  };

  const chooseTLSCertificate = (nextCertID: string) => {
    const certificate = validCertificates.find((item) => String(item.id) === nextCertID);
    setDraft((current) => ({
      ...current,
      certificateId: nextCertID,
      domain: managedTLSHostnameForCertificate(certificate, selectedServer, current.domain),
    }));
  };

  useEffect(() => {
    if (!requiresTLSCert || !selectedServer) return;
    setDraft((current) => {
      if (!protocolRequiresManagedTLSCert(current.protocol, current.chitandaTransport)) return current;
      const currentCert = validCertificates.find((item) => String(item.id) === current.certificateId);
      const currentDomain = current.domain.trim();
      if (currentDomain && currentCert && certificateMatchRankForHost(currentCert, currentDomain) >= 0) {
        return current;
      }
      if (currentDomain) {
        const matched = findBestMatchingCertificate(validCertificates, currentDomain, selectedServer.id);
        if (!matched || String(matched.certificate.id) === current.certificateId) return current;
        return { ...current, certificateId: String(matched.certificate.id) };
      }
      const defaults = defaultDomainAndCertificateForTLS(validCertificates, selectedServer, "");
      if (!defaults.domain && !defaults.certificateId) return current;
      if (defaults.domain === current.domain && defaults.certificateId === current.certificateId) return current;
      return {
        ...current,
        domain: defaults.domain || current.domain,
        certificateId: defaults.certificateId || current.certificateId,
      };
    });
  }, [draft.chitandaTransport, draft.protocol, requiresTLSCert, selectedServer, validCertificates]);
  const isPlainWS = isManagedPlainWSProtocol(draft.protocol);
  const isReality = isManagedRealityProtocol(draft.protocol);
  const isGRPC = isManagedGRPCProtocol(draft.protocol);
  const isTunnel = draft.protocol === "anydoor";
  const isWireGuard = draft.protocol === "wireguard";
  const wireGuardEndpoint = selectedServer?.domain?.trim() || selectedServer?.ip_address?.trim() || selectedServer?.ip_address_v6?.trim() || "";
  const isDedicatedShadowsocks2022 = draft.protocol === "shadowsocks" && draft.ssCipher === shadowsocks2022ChaChaCipher;

  useEffect(() => {
    const dialogBody = wizardRef.current?.closest<HTMLElement>(".dialog-body");
    if (dialogBody) dialogBody.scrollTop = 0;
  }, [step]);

  const generateRealityKeys = useCallback(async () => {
    setKeyWorking(true);
    setError("");
    try {
      const response = await api.post<X25519Response>(isAdmin ? "/api/admin/xray/generate-x25519" : "/api/user/managed-node-creation/x25519");
      if (!response.privateKey || !response.publicKey) throw new Error(response.error || "服务端未返回完整的 X25519 密钥对");
      setDraft((current) => ({ ...current, privateKey: response.privateKey ?? "", publicKey: response.publicKey ?? "" }));
    } catch (reason) { setError(reasonMessage(reason, "Reality 密钥生成失败")); }
    finally { setKeyWorking(false); }
  }, [isAdmin]);

  const generateWireGuardKeys = useCallback(async () => {
    const generation = ++wireGuardKeyGenerationRef.current;
    setWireGuardKeyWorking(true);
    setError("");
    try {
      const [serverPair, clientPair] = await Promise.all([
        generateWireGuardKeyPair(),
        generateWireGuardKeyPair(),
      ]);
      if (wireGuardKeyGenerationRef.current !== generation) return;
      setDraft((current) => ({
        ...current,
        wireGuardServerPrivateKey: serverPair.privateKey,
        wireGuardServerPublicKey: serverPair.publicKey,
        wireGuardClientPrivateKey: clientPair.privateKey,
        wireGuardClientPublicKey: clientPair.publicKey,
      }));
    } catch (reason) {
      if (wireGuardKeyGenerationRef.current === generation) setError(reasonMessage(reason, "WireGuard 密钥生成失败"));
    } finally {
      if (wireGuardKeyGenerationRef.current === generation) setWireGuardKeyWorking(false);
    }
  }, []);

  const loadRealityDomains = useCallback(async (id: string) => {
    if (!id) return;
    const requestID = realityDomainsRequestRef.current + 1;
    realityDomainsRequestRef.current = requestID;
    setDomainWorking(true);
    try {
      const endpoint = isAdmin ? "/api/admin/remote/reality-domains" : "/api/user/managed-node-creation/reality-domains";
      const response = await api.get<{ domains?: RealityDomainProbe[] }>(`${endpoint}?server_id=${id}`);
      if (realityDomainsRequestRef.current !== requestID) return;
      const domains = response.domains ?? [];
      setRealityDomains(domains);
    } catch {
      if (realityDomainsRequestRef.current === requestID) setRealityDomains([]);
    } finally {
      if (realityDomainsRequestRef.current === requestID) setDomainWorking(false);
    }
  }, [isAdmin]);

  const loadInboundInventory = useCallback(async (server: RemoteServer) => {
    const requestID = inventoryRequestRef.current + 1;
    inventoryRequestRef.current = requestID;
    setInventoryWorking(true);
    setInventoryServerID("");
    if (!isAdmin) {
      setDraft((current) => ({ ...current, port: availableInboundPort(server, current.protocol) }));
      setInventoryServerID(String(server.id));
      setInventoryWorking(false);
      return;
    }
    try {
      const response = await api.get<ManagedInboundInventoryResponse>(`/api/admin/remote/inbounds?server_id=${server.id}`);
      if (inventoryRequestRef.current !== requestID) return;
      const inbounds = (response.inbounds ?? []).map((inbound) => ({
        tag: inbound.tag ?? "",
        protocol: inbound.protocol ?? "",
        port: Number(inbound.port) || 0,
        uplink: Number(inbound.uplink) || 0,
        downlink: Number(inbound.downlink) || 0,
      }));
      const enrichedServer = { ...server, inbounds };
      setServers((current) => current.map((item) => item.id === server.id ? enrichedServer : item));
      setDraft((current) => ({ ...current, port: availableInboundPort(enrichedServer, current.protocol) }));
      setInventoryServerID(String(server.id));
    } catch (reason) {
      if (inventoryRequestRef.current === requestID) setError(reasonMessage(reason, "读取服务器入站端口失败，请重新选择服务器后重试"));
    } finally {
      if (inventoryRequestRef.current === requestID) setInventoryWorking(false);
    }
  }, [isAdmin]);

  const chooseServer = useCallback((server: RemoteServer) => {
    setError("");
    setServerID(String(server.id));
    setDraft((current) => {
      const grant = userCreationGrant(server);
      const currentAllowed = isAdmin || managedGrantAllowsProtocol(grant, current.protocol, current.protocol === "shadowsocks" ? current.ssCipher : undefined);
      const firstAllowed = managedProtocolOptions.find((item) => isAdmin || managedGrantAllowsProtocol(grant, item.value));
      const protocol = currentAllowed ? current.protocol : firstAllowed?.value ?? current.protocol;
      const defaults = currentAllowed ? {} : protocolDefaults(protocol);
      const next = { ...current, ...defaults, protocol };
      if (!isAdmin && protocol === "shadowsocks" && !managedGrantAllowsProtocol(userCreationGrant(server), protocol, next.ssCipher)) {
        next.ssCipher = "aes-128-gcm";
      }
      return {
        ...next,
        domain: isManagedWSSProtocol(protocol)
          ? server.domain?.trim() || ""
          : isManagedRealityProtocol(protocol)
            ? ""
            : protocolRequiresManagedTLSCert(protocol, next.chitandaTransport)
              ? server.domain?.trim() || ""
              : next.domain,
        certificateId: protocolRequiresManagedTLSCert(protocol, next.chitandaTransport) ? "" : next.certificateId,
      };
    });
    void loadInboundInventory(server);
  }, [isAdmin, loadInboundInventory]);

  useEffect(() => {
    let active = true;
    if (!isAdmin) {
      const nextServers = (userContext?.servers ?? []).filter((server) => userCreationGrant(server)?.state === "active");
      setServers(nextServers);
      setCertificates(userContext?.certificates ?? []);
      const preferred = nextServers.find((server) => serverCreateReady(server, false));
      if (preferred) chooseServer(preferred);
      setLoading(false);
      return () => { active = false; };
    }
    Promise.all([
      api.get<ServerListResponse>("/api/admin/remote-servers"),
      api.get<{ certificates?: ManagedCertificate[] }>("/api/admin/certificates").catch(() => ({ certificates: [] })),
    ]).then(([serverResponse, certificateResponse]) => {
      if (!active) return;
      const nextServers = serverResponse.servers ?? [];
      setServers(nextServers);
      setCertificates(certificateResponse.certificates ?? []);
      const preferred = nextServers.find((server) => serverCreateReady(server, true));
      if (preferred) chooseServer(preferred);
    }).catch((reason) => active && setError(reasonMessage(reason, "创建资源加载失败"))).finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [chooseServer, isAdmin, userContext]);

  useEffect(() => {
    if (!serverID || !isManagedRealityProtocol(draft.protocol)) return;
    void loadRealityDomains(serverID);
    if (!draft.privateKey || !draft.publicKey) void generateRealityKeys();
  // The protocol or selected server is the workflow trigger; key changes must not re-run it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.protocol, serverID]);

  useEffect(() => {
    if (draft.protocol !== "wireguard") return;
    if (draft.wireGuardServerPrivateKey && draft.wireGuardServerPublicKey && draft.wireGuardClientPrivateKey && draft.wireGuardClientPublicKey) return;
    void generateWireGuardKeys();
  }, [draft.protocol, draft.wireGuardClientPrivateKey, draft.wireGuardClientPublicKey, draft.wireGuardServerPrivateKey, draft.wireGuardServerPublicKey, generateWireGuardKeys]);

  useEffect(() => () => { wireGuardKeyGenerationRef.current += 1; }, []);

  useEffect(() => {
    if (!selectedServer) return;
    if (isManagedWSSProtocol(draft.protocol)) {
      setDraft((current) => ({
        ...current,
        domain: current.domain || selectedServer.domain?.trim() || "",
        wssSiteType: isAdmin ? (current.wssSiteType || (selectedServer.site_type === "proxy" ? "proxy" : "static")) : undefined,
        wssSiteValue: isAdmin ? (current.wssSiteValue ?? (selectedServer.site_value || "")) : undefined,
      }));
    }
  }, [draft.protocol, isAdmin, selectedServer]);

  const chooseProtocol = (protocol: ManagedProtocol) => {
    if (!isAdmin && !managedGrantAllowsProtocol(selectedGrant, protocol)) {
      setError("当前服务器授权不允许创建该协议组合");
      return;
    }
    const defaults = protocolDefaults(protocol);
    setDraft((current) => {
      const forwardNode = forwardingCandidates.find((node) => String(node.id) === current.forwardNodeId) ?? forwardingCandidates[0];
      const forwardAddress = forwardNode ? nodeAddress(forwardNode) : { host: "", port: 0 };
      let ssCipher = defaults.ssCipher ?? current.ssCipher;
      if (!isAdmin && protocol === "shadowsocks" && !managedGrantAllowsProtocol(selectedGrant, protocol, ssCipher)) ssCipher = "aes-128-gcm";
      const ssKeyLength = ssCipher === "2022-blake3-aes-128-gcm" ? 16 : 32;
      const wasTLSCert = protocolRequiresManagedTLSCert(current.protocol, current.chitandaTransport);
      const nextIsTLSCert = protocolRequiresManagedTLSCert(protocol, defaults.chitandaTransport ?? current.chitandaTransport);
      const nextDomain = isManagedWSSProtocol(protocol)
        ? (wasTLSCert && current.domain.trim() ? current.domain.trim() : selectedServer?.domain?.trim() || "")
        : isManagedPlainWSProtocol(protocol) || (isManagedRealityProtocol(protocol) && !isManagedRealityProtocol(current.protocol))
          ? ""
          : nextIsTLSCert
            ? (wasTLSCert && current.domain.trim() ? current.domain.trim() : selectedServer?.domain?.trim() || "")
            : current.domain;
      const matched = nextIsTLSCert ? findBestMatchingCertificate(validCertificates, nextDomain, selectedServer?.id) : undefined;
      const defaultsTLS = nextIsTLSCert && !nextDomain ? defaultDomainAndCertificateForTLS(validCertificates, selectedServer, "") : undefined;
      const resolvedDomain = defaultsTLS?.domain || nextDomain;
      const resolvedCertId = matched ? String(matched.certificate.id) : (defaultsTLS?.certificateId || "");
      const next = {
        ...current,
        ...defaults,
        tag: `${defaults.tag ?? protocol}-${randomHex(6)}`,
        port: availableInboundPort(selectedServer, protocol),
        uuid: isManagedUUIDProtocol(protocol) ? current.uuid || createManagedUUID() : current.uuid,
        password: protocol === "shadowsocks" ? randomBase64(ssKeyLength) : current.password || createManagedUUID(),
        ssUserPassword: protocol === "shadowsocks" ? randomBase64(ssKeyLength) : current.ssUserPassword,
        domain: resolvedDomain,
        certificateId: nextIsTLSCert ? resolvedCertId : "",
        forwardNodeId: protocol === "anydoor" ? String(forwardNode?.id || "") : current.forwardNodeId,
        targetAddress: protocol === "anydoor" ? forwardAddress.host : current.targetAddress,
        targetPort: protocol === "anydoor" ? String(forwardAddress.port || 2033) : current.targetPort,
      };
      return next;
    });
  };

  const chooseForwardNode = (nodeID: string) => {
    const node = forwardingCandidates.find((item) => String(item.id) === nodeID);
    const address = node ? nodeAddress(node) : { host: "", port: 0 };
    setDraft((current) => ({
      ...current,
      forwardNodeId: nodeID,
      targetAddress: address.host,
      targetPort: address.port ? String(address.port) : "",
    }));
  };

  const chooseSSCipher = (cipher: ManagedInboundDraft["ssCipher"]) => {
    if (!isAdmin && !managedGrantAllowsProtocol(selectedGrant, "shadowsocks", cipher)) {
      setError("当前服务器授权不允许该 Shadowsocks 组合");
      return;
    }
    setError("");
    const is2022 = isShadowsocks2022Cipher(cipher);
    const keyLength = cipher === "2022-blake3-aes-128-gcm" ? 16 : 32;
    setDraft((current) => ({
      ...current,
      ssCipher: cipher,
      password: randomBase64(is2022 ? keyLength : 32),
      ssUserPassword: is2022 && cipher !== shadowsocks2022ChaChaCipher ? randomBase64(keyLength) : current.ssUserPassword,
    }));
  };

  const portCheckURL = step === 3 && serverID && draft.port.trim()
    ? `${isAdmin ? "/api/admin/remote/port-check" : "/api/user/managed-node-creation/port-check"}?server_id=${encodeURIComponent(serverID)}&port=${encodeURIComponent(draft.port.trim())}&protocol=${encodeURIComponent(draft.protocol)}&network=${encodeURIComponent(portCheckNetworkForProtocol(draft.protocol))}`
    : null;
  const portCheck = useDebouncedPortCheck({
    enabled: step === 3 && Boolean(serverID),
    url: portCheckURL,
    port: draft.port,
  });

  const validateStep = () => {
    setError("");
    try {
      if (step === 1) {
        if (!selectedServer) throw new Error("请选择目标服务器");
        if (!serverCreateReady(selectedServer, isAdmin)) throw new Error(isAdmin ? "目标服务器或 Xray 当前不在线" : "目标服务器当前不可创建，可能已离线或节点名额已满");
        if (inventoryServerID !== serverID) throw new Error("服务器入站端口尚未读取完成，请稍后重试");
        setStep(2);
        return;
      }
      if (step === 2) {
        if (!isAdmin && !managedGrantAllowsProtocol(selectedGrant, draft.protocol, draft.protocol === "shadowsocks" ? draft.ssCipher : undefined)) throw new Error("当前服务器授权不允许创建该协议组合");
        if (isReality && (!draft.privateKey || !draft.publicKey)) throw new Error("Reality 密钥尚未生成完成");
        if (isWireGuard && (!draft.wireGuardServerPrivateKey || !draft.wireGuardServerPublicKey || !draft.wireGuardClientPrivateKey || !draft.wireGuardClientPublicKey)) throw new Error("WireGuard 密钥尚未生成完成");
        if (!isAdmin && selectedProtocol?.requiresCertificate && validCertificates.length === 0) throw new Error("该协议需要托管 TLS 证书，请先到证书管理申请或上传证书");
        setStep(3);
        return;
      }
      if (isPortCheckBlocking(portCheck)) {
        throw new Error(portCheck.message || "该监听端口不可用");
      }
      if (isWireGuard) {
        buildManagedWireGuardInbound(draft);
        buildManagedWireGuardClientConfig(draft, wireGuardEndpoint);
      } else {
        if (requiresTLSCert) {
          const matchedDomain = draft.domain.trim();
          if (!matchedDomain) throw new Error("请填写节点域名");
          const cert = validCertificates.find((item) => String(item.id) === draft.certificateId)
            ?? findBestMatchingCertificate(validCertificates, matchedDomain, selectedServer?.id)?.certificate;
          if (!cert) {
            throw new Error("未找到或未选择覆盖当前域名的有效托管 TLS 证书，请先在证书管理申请或上传证书");
          }
          if (certificateMatchRankForHost(cert, matchedDomain) < 0) {
            throw new Error(`所选证书（${cert.domain}）不覆盖域名 ${matchedDomain}，请更换域名或证书`);
          }
          if (!draft.certificateId) {
            setDraft((current) => ({ ...current, certificateId: String(cert.id) }));
          }
        }
        buildManagedInboundRequest(
          isAdmin ? draft : { ...draft, wssSiteType: undefined, wssSiteValue: undefined },
        );
      }
      setStep(4);
    } catch (reason) { setError(reasonMessage(reason, "请补全当前步骤")); }
  };

  const submit = async () => {
    if (!selectedServer) return;
    setWorking(true);
    setError("");
    try {
      if (!isAdmin && !managedGrantAllowsProtocol(selectedGrant, draft.protocol, draft.protocol === "shadowsocks" ? draft.ssCipher : undefined)) {
        throw new Error("当前服务器授权不允许创建该协议组合");
      }
      if (isWireGuard) {
        const inbound = buildManagedWireGuardInbound(draft);
        const clientConfig = buildManagedWireGuardClientConfig(draft, wireGuardEndpoint);
        const response = await api.post<ManagedWireGuardCreateResponse>(`/api/admin/managed-inbound-resources/wireguard?server_id=${selectedServer.id}`, {
          action: "add",
          display_name: draft.name.trim(),
          inbound,
          client: buildManagedWireGuardClientProfile(draft),
        });
        const nodeID = response.node_id ?? response.node?.id;
        if (response.success !== true || !nodeID) throw new Error(response.error || response.message || "WireGuard 创建完成但控制端未返回节点记录");
        setWireGuardCreated({
          clientConfig: response.client_config || clientConfig,
          filename: `${draft.name.trim().replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "wireguard"}.conf`,
        });
        return;
      }
      const effectiveCertId = requiresTLSCert && !draft.certificateId
        ? findBestMatchingCertificate(validCertificates, draft.domain.trim(), selectedServer.id)?.certificate?.id
        : undefined;
      const submitDraft = effectiveCertId ? { ...draft, certificateId: String(effectiveCertId) } : draft;
      const payload = buildManagedInboundRequest(
        isAdmin ? submitDraft : { ...submitDraft, wssSiteType: undefined, wssSiteValue: undefined },
      );
      if (isAdmin && !isTunnel && !isWireGuard && hasOutboundPolicy(outboundPolicy)) {
        (payload as unknown as Record<string, unknown>).outbound_policy = outboundPolicy;
      }
      const createEndpoint = isAdmin ? "/api/admin/managed-nodes/create" : "/api/user/managed-node-creation";
      const response = await api.post<ManagedCreateResponse>(`${createEndpoint}?server_id=${selectedServer.id}`, payload);
      if (isTunnel && response.success !== true) throw new Error(response.error || response.message || "任意门转发创建失败：服务端未确认事务成功");
      if (isTunnel && (response.runtime_warning?.trim() || response.warning?.trim())) throw new Error(response.runtime_warning?.trim() || response.message?.trim() || response.warning?.trim() || "任意门转发创建失败");
      const nodeID = response.node_id ?? response.node?.id;
      if (!nodeID) throw new Error(response.message || "节点创建完成但控制端未返回节点记录");
      if (response.outbound_policy_warning) {
        onComplete(response.outbound_policy_warning, "error");
        return;
      }
      onComplete(isTunnel ? "任意门转发已创建" : isAdmin ? "受管节点已创建" : "节点已在授权服务器创建");
    } catch (reason) { setError(reasonMessage(reason, isTunnel ? "任意门转发创建失败" : isWireGuard ? "WireGuard 节点创建失败" : isAdmin ? "受管节点创建失败" : "节点创建失败")); }
    finally { setWorking(false); }
  };

  if (wireGuardCreated) {
    return <Dialog title="WireGuard 节点已创建" description="客户端凭据已加密存储，节点会正常进入节点管理、套餐与订阅。" onClose={() => onComplete("WireGuard 节点已创建")} extraWide>
      <div className="form-stack nw-wireguard-created">
        {error ? <ErrorState message={error} /> : null}
        <div className="nw-inline-note"><KeyRound size={16} /><span>配置已保存为正常节点；你也可以立即复制或下载客户端配置。</span></div>
        <Field label="WireGuard 客户端配置"><textarea className="nw-code-editor" aria-label="WireGuard 客户端配置" rows={16} readOnly spellCheck={false} value={wireGuardCreated.clientConfig} /></Field>
        <div className="dialog-actions"><Button variant="secondary" onClick={() => void copyText(wireGuardCreated.clientConfig).catch((reason) => setError(reasonMessage(reason, "复制客户端配置失败")))}><Copy size={16} />复制</Button><Button variant="secondary" onClick={() => { try { downloadText(wireGuardCreated.filename, wireGuardCreated.clientConfig); } catch (reason) { setError(reasonMessage(reason, "下载客户端配置失败")); } }}><FileDown size={16} />下载 .conf</Button><Button onClick={() => onComplete("WireGuard 节点已创建")}><Check size={16} />完成</Button></div>
      </div>
    </Dialog>;
  }

  return <Dialog title="在服务器创建节点" description={isAdmin ? "选择受管服务器后创建真实入站和可用的订阅节点。" : "在已授权服务器创建自己的节点；服务器、协议和额度由授权范围限制。"} onClose={onClose} wide dismissible={!working}>
    <div className="managed-node-wizard" ref={wizardRef}>
      <ol className="managed-stepper" aria-label="创建进度">
        {["服务器", "协议", "配置", "确认"].map((label, index) => <li key={label} className={step === index + 1 ? "is-active" : step > index + 1 ? "is-done" : ""}><span>{step > index + 1 ? <Check size={14} /> : index + 1}</span><strong>{label}</strong></li>)}
      </ol>
      {error ? <ErrorState message={error} /> : null}
      {loading ? <div className="center-state"><Spinner label="正在读取服务器与证书" /></div> : step === 1 ? <section className="managed-wizard-step">
        <div className="managed-step-heading"><span><Server size={19} /></span><div><h3>选择运行节点的服务器</h3><p>地址由服务器配置自动生成，不需要手工填写 IP 或域名。</p></div></div>
        {readyServers.length ? <div className="managed-server-grid">{readyServers.map((server) => {
          const ready = serverCreateReady(server, isAdmin);
          const grant = userCreationGrant(server);
          const full = !isAdmin && Boolean(grant?.max_active_nodes) && (grant?.active_node_count ?? 0) >= (grant?.max_active_nodes ?? 0);
          const inventoryFailed = !isAdmin && Boolean((server as UserManagedCreationServer).inbound_error);
          return <button key={server.id} type="button" aria-pressed={serverID === String(server.id)} className={serverID === String(server.id) ? "is-selected" : ""} disabled={!ready} onClick={() => chooseServer(server)}>
            <span className={`managed-server-icon ${ready ? "is-online" : ""}`}><Server size={18} /></span><span><strong>{server.name}</strong><small>{server.domain || server.ip_address || "地址待上报"}</small></span><Badge tone={ready ? "good" : "bad"}>{serverID === String(server.id) && inventoryWorking ? "读取配置" : ready ? "可创建" : inventoryFailed ? "读取入站失败" : full ? "名额已满" : "不可创建"}</Badge>
          </button>;
        })}</div> : <EmptyState icon={<Server size={23} />} title={isAdmin ? "没有可创建节点的服务器" : "当前没有可创建节点的服务器授权"} description={isAdmin ? "仅探针、离线或 Xray 未运行的服务器已自动剔除；请先在服务器管理添加并安装 Agent，或恢复 Xray 在线。" : "仅探针、离线、未运行 Xray 或节点名额已满的授权服务器已自动剔除，请联系管理员调整授权。"} />}
      </section> : step === 2 ? <section className="managed-wizard-step">
        <div className="managed-step-heading"><span><Network size={19} /></span><div><h3>选择协议与安全组合</h3><p>仅显示当前 Agent 可安全创建的协议组合。</p></div></div>
        {allowedProtocolOptions.length ? <div className="form-grid"><Field label="协议"><select aria-label="节点协议" value={selectedFamily} onChange={(event) => { const family = event.target.value as ManagedProtocolFamily; const first = allowedProtocolOptions.find((item) => item.family === family); if (first) chooseProtocol(first.value); }}>{(isAdmin ? managedProtocolFamilies : allowedProtocolFamilies).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field><Field label="传输与安全预设"><select aria-label="节点传输与安全预设" value={draft.protocol} onChange={(event) => chooseProtocol(event.target.value as ManagedProtocol)}>{familyProtocols.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></Field></div> : <ErrorState message="当前授权没有可由面板创建的协议组合，请联系管理员调整授权。" />}
        <div className="managed-import-only"><span><Shield size={16} /></span><div><strong>{selectedProtocol?.label}</strong><small>{selectedProtocol?.detail}</small></div></div>
        <div className="managed-import-only"><span><Upload size={16} /></span><div><strong>TUIC、AnyTLS 与外部节点</strong><small>已有节点统一使用“导入已有节点”，仅用于订阅、测速和用户分配。</small></div></div>
      </section> : step === 3 ? <section className="managed-wizard-step">
        <div className="managed-step-heading"><span><Settings2 size={19} /></span><div><h3>配置 {protocolLabel(draft.protocol)}</h3><p>界面只展示当前协议需要的字段。</p></div></div>
        <div className="form-grid"><Field label="节点名称"><input autoFocus required value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder={`${selectedServer?.name || "节点"} ${protocolLabel(draft.protocol)}`} /></Field><Field label="入站标识（Tag）" hint="Xray 内部唯一标识，同一服务器不可重复"><input required value={draft.tag} onChange={(event) => setDraft({ ...draft, tag: event.target.value })} /></Field></div>
        <div className="form-grid"><div className="port-field-group"><Field label="监听端口"><input required type="number" min="1" max="65535" value={draft.port} onChange={(event) => setDraft({ ...draft, port: event.target.value })} /></Field><PortCheckHint state={portCheck} /></div>{isTunnel ? <Field label="转发网络"><input readOnly value="TCP + UDP" /></Field> : isWireGuard ? <Field label="客户端 Endpoint"><input readOnly value={wireGuardEndpoint ? `${wireGuardEndpoint.includes(":") && !wireGuardEndpoint.startsWith("[") ? `[${wireGuardEndpoint}]` : wireGuardEndpoint}:${draft.port}` : "服务器尚未上报可连接地址"} /></Field> : <Field label="客户端地址"><select value={draft.ipVersion} onChange={(event) => setDraft({ ...draft, ipVersion: event.target.value as ManagedInboundDraft["ipVersion"] })}><option value="v4">IPv4</option>{selectedServer?.ipv6_enabled && selectedServer.ip_address_v6 ? <option value="v6">IPv6</option> : null}{selectedServer?.ipv6_enabled && selectedServer.ip_address_v6 ? <option value="both">IPv4 + IPv6</option> : null}</select></Field>}</div>
        {!isAdmin ? <div className="nw-inline-note"><KeyRound size={16} /><span><strong>节点凭据由服务端自动生成</strong><small>客户端 UUID、密码和代理账号会在提交时替换并绑定当前账号，创建后可在节点配置中查看。</small></span></div> : null}
        {isTunnel ? <><div className="form-grid"><Field label="目标节点"><select value={draft.forwardNodeId} onChange={(event) => chooseForwardNode(event.target.value)}><option value="">请选择已有节点</option>{forwardingCandidates.map((node) => { const address = nodeAddress(node); return <option key={node.id} value={node.id}>{node.node_name} · {address.host}:{address.port}</option>; })}</select></Field><Field label="目标地址"><input readOnly value={draft.targetAddress && draft.targetPort ? `${draft.targetAddress}:${draft.targetPort}` : ""} /></Field></div>{forwardingCandidates.length ? <div className="nw-inline-note"><Cable size={16} /><span><strong>TCP + UDP</strong> · {selectedForwardNode ? <code>{draft.targetAddress}:{draft.targetPort}</code> : "请选择目标节点"}</span></div> : <ErrorState message="当前没有可转发的受管节点，请先在服务器上创建节点" />}</> : null}
        {isWireGuard ? <><div className="form-grid"><Field label="服务端隧道地址"><input aria-label="WireGuard 服务端地址" value={draft.wireGuardServerAddress} onChange={(event) => setDraft({ ...draft, wireGuardServerAddress: event.target.value })} placeholder="10.66.66.1/32" /></Field><Field label="客户端隧道地址"><input aria-label="WireGuard 客户端地址" value={draft.wireGuardClientAddress} onChange={(event) => setDraft({ ...draft, wireGuardClientAddress: event.target.value })} placeholder="10.66.66.2/32" /></Field></div><div className="form-grid three"><Field label="客户端 DNS"><input aria-label="WireGuard 客户端 DNS" value={draft.wireGuardDNS} onChange={(event) => setDraft({ ...draft, wireGuardDNS: event.target.value })} /></Field><Field label="MTU"><input type="number" min="576" max="9000" aria-label="WireGuard MTU" value={draft.wireGuardMTU} onChange={(event) => setDraft({ ...draft, wireGuardMTU: event.target.value })} /></Field><Field label="Keepalive"><input type="number" min="0" max="65535" aria-label="WireGuard Keepalive" value={draft.wireGuardKeepAlive} onChange={(event) => setDraft({ ...draft, wireGuardKeepAlive: event.target.value })} /></Field></div><div className="managed-key-state"><span><KeyRound size={16} /><span><strong>WireGuard 密钥</strong><small>{draft.wireGuardServerPrivateKey && draft.wireGuardClientPrivateKey ? "两组密钥已生成；客户端凭据将加密存储" : "等待在浏览器中生成"}</small></span></span><Button type="button" variant="secondary" disabled={wireGuardKeyWorking} onClick={() => void generateWireGuardKeys()}>{wireGuardKeyWorking ? <Spinner label="正在生成" /> : <><RefreshCw size={15} />重新生成</>}</Button></div></> : null}
        {draft.protocol === "vless-reality" ? <div className="form-grid">{isAdmin ? <Field label="客户端 UUID"><div className="nw-copy-field"><input value={draft.uuid} onChange={(event) => setDraft({ ...draft, uuid: event.target.value })} /><IconButton label="重新生成 UUID" onClick={() => setDraft({ ...draft, uuid: createManagedUUID() })}><RefreshCw size={15} /></IconButton></div></Field> : null}<Field label="流控"><select aria-label="Reality 流控" value={draft.flow} onChange={(event) => setDraft({ ...draft, flow: event.target.value as ManagedInboundDraft["flow"] })}><option value="xtls-rprx-vision">xtls-rprx-vision（推荐）</option><option value="">无流控</option></select></Field></div> : draft.protocol === "trojan-reality" && isAdmin ? <Field label="认证密码"><input value={draft.password} onChange={(event) => setDraft({ ...draft, password: event.target.value })} /></Field> : null}
        {isReality ? <>
          <div className="form-grid"><Field label="伪装目标域名 / SNI" hint="必须明确选择；优先使用同 ASN 且证书覆盖该 SNI 的 TLS 站点"><div className="nw-copy-field"><input list="managed-reality-domains" value={draft.domain} onChange={(event) => setDraft({ ...draft, domain: event.target.value })} placeholder="www.example.com" /><IconButton label="重新探测 Reality 目标域名" disabled={domainWorking} onClick={() => void loadRealityDomains(serverID)}><RefreshCw size={15} /></IconButton></div></Field><Field label="Short ID" hint="2-16 位偶数长度十六进制"><input value={draft.shortId} onChange={(event) => setDraft({ ...draft, shortId: event.target.value })} /></Field></div>
          <datalist id="managed-reality-domains">{realityDomains.map((item) => <option key={item.domain} value={item.domain}>{item.success ? `443 可达 · ${item.latency_ms ?? "-"} ms` : "探测失败"}</option>)}</datalist>
          <div className="managed-key-state"><span><KeyRound size={16} /><span><strong>X25519 密钥</strong><small>{draft.privateKey && draft.publicKey ? "已安全生成" : "等待生成"}</small></span></span><Button type="button" variant="secondary" disabled={keyWorking} onClick={() => void generateRealityKeys()}>{keyWorking ? <Spinner label="正在生成" /> : <><RefreshCw size={15} />重新生成</>}</Button></div>
        </> : null}
        {draft.protocol === "vless-tls" ? <div className="form-grid">{isAdmin ? <Field label="客户端 UUID"><div className="nw-copy-field"><input value={draft.uuid} onChange={(event) => setDraft({ ...draft, uuid: event.target.value })} /><IconButton label="重新生成 UUID" onClick={() => setDraft({ ...draft, uuid: createManagedUUID() })}><RefreshCw size={15} /></IconButton></div></Field> : null}<Field label="流控"><select aria-label="VLESS TLS 流控" value={draft.flow} onChange={(event) => setDraft({ ...draft, flow: event.target.value as ManagedInboundDraft["flow"] })}><option value="xtls-rprx-vision">XTLS Vision（推荐）</option><option value="">无流控</option></select></Field></div> : (draft.protocol === "vless" || draft.protocol === "vless-grpc-tls" || draft.protocol === "vless-ws" || draft.protocol === "vless-wss") && isAdmin ? <Field label="客户端 UUID"><div className="nw-copy-field"><input value={draft.uuid} onChange={(event) => setDraft({ ...draft, uuid: event.target.value })} /><IconButton label="重新生成 UUID" onClick={() => setDraft({ ...draft, uuid: createManagedUUID() })}><RefreshCw size={15} /></IconButton></div></Field> : null}
        {draft.protocol === "vmess" || draft.protocol === "vmess-tls" || draft.protocol === "vmess-grpc-tls" || draft.protocol === "vmess-ws" || draft.protocol === "vmess-wss" ? <div className="form-grid">{isAdmin ? <Field label="客户端 UUID"><div className="nw-copy-field"><input value={draft.uuid} onChange={(event) => setDraft({ ...draft, uuid: event.target.value })} /><IconButton label="重新生成 UUID" onClick={() => setDraft({ ...draft, uuid: createManagedUUID() })}><RefreshCw size={15} /></IconButton></div></Field> : null}<Field label="客户端加密"><select value={draft.vmessCipher} onChange={(event) => setDraft({ ...draft, vmessCipher: event.target.value as ManagedInboundDraft["vmessCipher"] })}><option value="auto">Auto（推荐）</option><option value="aes-128-gcm">AES-128-GCM</option><option value="chacha20-poly1305">ChaCha20-Poly1305</option></select></Field></div> : null}
        {draft.protocol === "trojan-wss" && isAdmin ? <Field label="认证密码"><input value={draft.password} onChange={(event) => setDraft({ ...draft, password: event.target.value })} /></Field> : null}
        {isGRPC ? <Field label="gRPC Service Name" hint="客户端必须填写相同值；无需以 / 开头"><input value={draft.wsPath} onChange={(event) => setDraft({ ...draft, wsPath: event.target.value })} placeholder="grpc-service" /></Field> : null}
        {isWSS ? <>
          <div className="form-grid">
            <Field label="TLS 节点域名" hint="创建时同步节点域名并自动匹配、下发 TLS 证书">
              <input value={draft.domain} onChange={(event) => updateTLSDomain(event.target.value)} placeholder="node.example.com" />
            </Field>
            <Field label="托管 TLS 证书" hint={tlsMatchHint}>
              <select aria-label="托管证书" value={draft.certificateId} onChange={(event) => chooseTLSCertificate(event.target.value)}>
                <option value="">请选择证书</option>
                {validCertificates.map((item) => (
                  <option value={item.id} key={item.id}>{item.domain}</option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="WebSocket 路径"><input value={draft.wsPath} onChange={(event) => setDraft({ ...draft, wsPath: event.target.value })} /></Field>
          {isAdmin ? <>
            <div className="form-grid">
              <Field label="WSS 伪装站点类型" hint="非 WebSocket 路径访问 443 时的伪装响应">
                <select aria-label="WSS 伪装站点类型" value={draft.wssSiteType || "static"} onChange={(event) => setDraft({ ...draft, wssSiteType: event.target.value as "static" | "proxy" })}>
                  <option value="static">静态页面 / 默认 404</option>
                  <option value="proxy">反向代理指定伪装网站</option>
                </select>
              </Field>
              <Field label={draft.wssSiteType === "proxy" ? "反代伪装网站地址" : "静态站点目录（可选）"} hint={draft.wssSiteType === "proxy" ? "填入可直连的 HTTP 或 HTTPS 源站" : portable ? "填写 Agent 安装目录下 site 的相对路径，留空使用内置页面" : "留空默认返回 404 或 /usr/local/nginx/html"}>
                <input aria-label="WSS 伪装站点目标" value={draft.wssSiteValue || ""} onChange={(event) => setDraft({ ...draft, wssSiteValue: event.target.value })} placeholder={draft.wssSiteType === "proxy" ? "https://www.example.com" : portable ? "例如 portal" : "留空使用默认 404"} />
              </Field>
            </div>
            {draft.wssSiteType === "proxy" ? <div className="nw-inline-note"><ShieldCheck size={16} /><span>系统会检查源站的 Cloudflare 域名和 CDN IP。HTTPS 反代使用源站域名，WebSocket 升级仅开放给节点路径。</span></div> : null}
          </> : null}
        </> : isPlainWS ? <div className="form-grid"><Field label="WebSocket Host（可选）" hint="留空即可直接使用服务器 IP 或节点地址"><input value={draft.domain} onChange={(event) => setDraft({ ...draft, domain: event.target.value })} placeholder="可留空" /></Field><Field label="WebSocket 路径"><input value={draft.wsPath} onChange={(event) => setDraft({ ...draft, wsPath: event.target.value })} /></Field></div> : null}
        {draft.protocol === "vless" ? <div className="nw-inline-note"><Shield size={16} /><span>VLESS TCP（无 TLS）未启用传输加密，支持直接通过 IP 监听或作为中转落地节点。</span></div> : null}
        {draft.protocol === "vless-ws" ? <div className="nw-inline-note"><Shield size={16} /><span>VLESS WS 未启用传输加密，适合受信或私有链路；公网优先使用 Reality 或 WSS。</span></div> : null}
        {draft.protocol === "shadowsocks" ? <>
          <Field label="加密方式">
            <select aria-label="Shadowsocks 加密方式" value={draft.ssCipher} onChange={(event) => chooseSSCipher(event.target.value as ManagedInboundDraft["ssCipher"])}>
              <optgroup label="经典 AEAD">
                <option value="aes-128-gcm" disabled={!isAdmin && !managedGrantAllowsProtocol(selectedGrant, "shadowsocks", "aes-128-gcm")}>AES-128-GCM（多用户）</option>
                <option value="aes-256-gcm" disabled={!isAdmin && !managedGrantAllowsProtocol(selectedGrant, "shadowsocks", "aes-256-gcm")}>AES-256-GCM（多用户）</option>
                <option value="chacha20-ietf-poly1305" disabled={!isAdmin}>ChaCha20-IETF-Poly1305（共享密码）</option>
              </optgroup>
              <optgroup label="Shadowsocks 2022">
                <option value="2022-blake3-aes-128-gcm" disabled={!isAdmin && !managedGrantAllowsProtocol(selectedGrant, "shadowsocks", "2022-blake3-aes-128-gcm")}>2022 BLAKE3 AES-128-GCM（多用户）</option>
                <option value="2022-blake3-aes-256-gcm" disabled={!isAdmin && !managedGrantAllowsProtocol(selectedGrant, "shadowsocks", "2022-blake3-aes-256-gcm")}>2022 BLAKE3 AES-256-GCM（多用户）</option>
                {isAdmin ? <option value={shadowsocks2022ChaChaCipher}>2022 BLAKE3 ChaCha20-Poly1305（独立端口）</option> : null}
              </optgroup>
            </select>
          </Field>
          {isAdmin ? isDedicatedShadowsocks2022 ? (
            <Field label="节点密钥" hint="使用一组 32 字节 Base64 密钥，切换加密方式时自动生成">
              <input value={draft.password} onChange={(event) => setDraft({ ...draft, password: event.target.value.trim() })} />
            </Field>
          ) : isShadowsocks2022Cipher(draft.ssCipher) ? (
            <div className="form-grid">
              <Field label="服务端主密钥" hint="切换加密方式时自动生成"><input value={draft.password} onChange={(event) => setDraft({ ...draft, password: event.target.value.trim() })} /></Field>
              <Field label="初始用户密钥" hint="管理员节点凭据"><input value={draft.ssUserPassword} onChange={(event) => setDraft({ ...draft, ssUserPassword: event.target.value.trim() })} /></Field>
            </div>
          ) : isShadowsocksClassicMultiUserCipher(draft.ssCipher) ? (
            <Field label="初始用户密码" hint="管理员节点凭据；后续用户使用独立密码"><input value={draft.password} onChange={(event) => setDraft({ ...draft, password: event.target.value })} /></Field>
          ) : (
            <Field label="节点共享密码" hint="旧式共享凭据"><input value={draft.password} onChange={(event) => setDraft({ ...draft, password: event.target.value })} /></Field>
          ) : null}
        </> : null}
        {isAdmin && (draft.protocol === "socks5" || draft.protocol === "http") ? <div className="form-grid"><Field label="初始用户名"><input value={draft.accountUsername} onChange={(event) => setDraft({ ...draft, accountUsername: event.target.value.trim() })} /></Field><Field label="初始密码"><input value={draft.password} onChange={(event) => setDraft({ ...draft, password: event.target.value })} /></Field></div> : null}
                {draft.protocol === "chitanda" ? (
          <>
            <div className="form-grid">
              <Field label="传输模式 (Transport)" hint="Chitanda 5 大底层传输载荷模式">
                <select
                  aria-label="Chitanda 传输模式"
                  value={draft.chitandaTransport || "h2"}
                  onChange={(event) => {
                    const nextTransport = event.target.value as ManagedInboundDraft["chitandaTransport"];
                    setDraft((current) => {
                      const suffix = current.tag.split("-").slice(2).join("-") || current.tag.split("-")[1] || randomHex(6);
                      return {
                        ...current,
                        chitandaTransport: nextTransport,
                        tag: current.tag.startsWith("chitanda-") ? `chitanda-${nextTransport}-${suffix}` : current.tag,
                      };
                    });
                  }}
                >
                  <option value="h2">h2 · HTTP/2 (TLS 1.3 多路复用 - 推荐)</option>
                  <option value="stream">stream · RawStream (专线极速 · AES-128-GCM · 免证书/纯IP)</option>
                  <option value="h3">h3 · HTTP/3 (QUIC Stream · 抗丢包弱网 · 需TLS)</option>
                  <option value="auto">auto · 自适应容灾 (H2 ↔ H3 自动切换 · 需TLS)</option>
                  <option value="h1">h1 · 纯 IP 全双工 (HTTP/1.1 · PSK-AEAD · 免证书)</option>
                </select>
              </Field>
              <Field label="PSK 共享密钥 (Pre-Shared Key)" hint="主用户初始凭据（至少 32 字节）">
                <div className="nw-copy-field">
                  <input
                    value={draft.password}
                    onChange={(event) => setDraft({ ...draft, password: event.target.value.trim() })}
                    placeholder="至少 32 字节预共享密钥"
                  />
                  <IconButton
                    label="生成随机 32 字节 PSK"
                    onClick={() => setDraft({ ...draft, password: randomHex(32) })}
                  >
                    <RefreshCw size={15} />
                  </IconButton>
                </div>
              </Field>
            </div>

            {draft.chitandaTransport === "stream" ? (
              <>
                <div className="nw-inline-note">
                  <Shield size={16} />
                  <span>
                    <strong>RawStream 专线极速模式</strong>：基于硬件 AES-128-GCM + 动态 Padding 混淆，单端口支持 TCP/UDP。无 TLS 开销，抗主动探测（非法探测即刻 RST 断开）。<strong>完全无需 SSL 证书与域名</strong>。
                  </span>
                </div>
                <Field label="节点标识 (Server ID)（可选）" hint="绑定节点身份，防范跨节点握手重放；可留空自动继承服务器标识">
                  <input
                    value={draft.serverID || ""}
                    onChange={(event) => setDraft({ ...draft, serverID: event.target.value.trim() })}
                    placeholder={selectedServer?.name || "tokyo-node-01"}
                  />
                </Field>
                <div className="form-grid">
                  <Field label="UDP 智能 FEC（可选）" hint="auto：专线无丢包 0 冗余，弱网自动开启 SIMD GF(256)">
                    <select
                      aria-label="Chitanda UDP FEC"
                      value={draft.chitandaFECMode || ""}
                      onChange={(event) => setDraft({ ...draft, chitandaFECMode: event.target.value as ManagedInboundDraft["chitandaFECMode"] })}
                    >
                      <option value="">关闭（兼容旧版 Wire v2）</option>
                      <option value="auto">auto（智能检测 · 推荐）</option>
                      <option value="on">on（常驻 GF(256)）</option>
                      <option value="off">off</option>
                    </select>
                  </Field>
                  <Field label="UDP 加密套件（可选）" hint="新 Intel/AMD CPU 可选 AES-256-GCM 触发 VAES 加速">
                    <select
                      aria-label="Chitanda UDP Cipher"
                      value={draft.chitandaCipher || ""}
                      onChange={(event) => setDraft({ ...draft, chitandaCipher: event.target.value as ManagedInboundDraft["chitandaCipher"] })}
                    >
                      <option value="">XChaCha20-Poly1305（默认）</option>
                      <option value="aes-256-gcm">AES-256-GCM (VAES)</option>
                    </select>
                  </Field>
                </div>
                <div className="form-grid">
                  <Toggle checked={Boolean(draft.chitandaHARQ)} onChange={(v) => setDraft({ ...draft, chitandaHARQ: v })} label="启用 HARQ 按需补包" />
                  <Toggle checked={Boolean(draft.chitandaCalibrate)} onChange={(v) => setDraft({ ...draft, chitandaCalibrate: v })} label="启用 Drop-Window 校准" />
                </div>
                <Toggle checked={Boolean(draft.chitandaQUICLook)} onChange={(v) => setDraft({ ...draft, chitandaQUICLook: v })} label="启用 UDP QUIC Look 伪装（X25519+ML-KEM-768）" />
                {draft.chitandaQUICLook ? (
                  <Field label="HTTP/3 回源目标（look_target）" hint="未认证 QUIC 探测透明转发至真实 HTTP/3 站点">
                    <input
                      value={draft.chitandaLookTarget || ""}
                      onChange={(event) => setDraft({ ...draft, chitandaLookTarget: event.target.value.trim() })}
                      placeholder="cloudflare.com:443"
                    />
                  </Field>
                ) : null}
              </>
            ) : draft.chitandaTransport === "h1" ? (
              <>
                <div className="nw-inline-note">
                  <Shield size={16} />
                  <span>
                    <strong>纯 IP 直连免证书模式 (H1)</strong>：内层采用 ChaCha20-Poly1305 AEAD 加密，伪装成全双工 HTTP/1.1。<strong>无需配置 SSL 证书与 SNI 域名</strong>。
                  </span>
                </div>
                <div className="form-grid">
                  <Field label="分流路径 (Secret Path)" hint="私密防探测握手入口">
                    <input
                      value={draft.wsPath}
                      onChange={(event) => setDraft({ ...draft, wsPath: event.target.value.trim() })}
                      placeholder="/api/v1/sync"
                    />
                  </Field>
                  <ChitandaFallbackControl
                    value={draft.fallbackSite}
                    onChange={(fallbackSite) => setDraft({ ...draft, fallbackSite })}
                  />
                </div>
              </>
            ) : (
              <>
                <div className="nw-inline-note">
                  <ShieldCheck size={16} />
                  <span>
                    <strong>TLS 1.3 传输加密 ({draft.chitandaTransport?.toUpperCase() || "H2"})</strong>：使用标准 TLS 伪装并自动注入 ALPN（{draft.chitandaTransport === "h3" ? "h3" : draft.chitandaTransport === "auto" ? "h2, h3, http/1.1" : "h2, http/1.1"}）。<strong>必须绑定有效的托管证书与 SNI</strong>。
                  </span>
                </div>
                <div className="form-grid">
                  <Field label="分流路径 (Secret Path)" hint="私密防探测握手入口">
                    <input
                      value={draft.wsPath}
                      onChange={(event) => setDraft({ ...draft, wsPath: event.target.value.trim() })}
                      placeholder="/api/v1/sync"
                    />
                  </Field>
                  <ChitandaFallbackControl
                    value={draft.fallbackSite}
                    onChange={(fallbackSite) => setDraft({ ...draft, fallbackSite })}
                  />
                </div>
                <div className="form-grid">
                  <Field label="托管 TLS 证书" hint={tlsMatchHint}>
                    <select
                      aria-label="托管证书"
                      value={draft.certificateId}
                      onChange={(event) => chooseTLSCertificate(event.target.value)}
                    >
                      <option value="">请选择证书</option>
                      {validCertificates.map((item) => (
                        <option value={item.id} key={item.id}>
                          {item.domain}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="TLS SNI / 伪装域名" hint="客户端 TLS 握手域名">
                    <input
                      value={draft.domain}
                      onChange={(event) => updateTLSDomain(event.target.value)}
                      placeholder="status.chitanda.org"
                    />
                  </Field>
                </div>
                <Toggle
                  checked={draft.skipCertVerify}
                  onChange={(skipCertVerify) => setDraft({ ...draft, skipCertVerify })}
                  label="客户端跳过证书校验 (Skip Cert Verify)"
                />
                {draft.chitandaTransport === "h3" || draft.chitandaTransport === "auto" ? (
                  <Field label="H3 拥塞控制（quic_cc）" hint="默认 BBR，丢包环境下吞吐显著优于 Cubic">
                    <select
                      aria-label="Chitanda H3 拥塞控制"
                      value={draft.chitandaQUICCC || "bbr"}
                      onChange={(event) => setDraft({ ...draft, chitandaQUICCC: event.target.value as "bbr" | "cubic" })}
                    >
                      <option value="bbr">bbr（推荐 · 抗丢包）</option>
                      <option value="cubic">cubic（经典）</option>
                    </select>
                  </Field>
                ) : null}
              </>
            )}
          </>
        ) : null}
        {draft.protocol === "tsubasa" ? (
          <>
            <div className="form-grid">
              <Field label="外层伪装 (Look)" hint="Chrome QUIC 握手伪装，未认证探测透明转发至真实 HTTP/3 站点">
                <select
                  aria-label="Tsubasa 伪装模式"
                  value={draft.tsubasaLook ?? "quic"}
                  onChange={(event) => setDraft({ ...draft, tsubasaLook: event.target.value as "" | "quic" })}
                >
                  <option value="quic">quic · Chrome QUIC 伪装（推荐）</option>
                  <option value="">关闭 · TLS 前缀混淆</option>
                </select>
              </Field>
              <Field label="初始用户密码 (Password)" hint="主用户凭据；后续用户独立分配，兼容 tsubasa:// 分享链接">
                <div className="nw-copy-field">
                  <input
                    value={draft.password}
                    onChange={(event) => setDraft({ ...draft, password: event.target.value.trim() })}
                    placeholder="强随机密码"
                  />
                  <IconButton
                    label="生成随机密码"
                    onClick={() => setDraft({ ...draft, password: randomHex(24) })}
                  >
                    <RefreshCw size={15} />
                  </IconButton>
                </div>
              </Field>
            </div>
            {(draft.tsubasaLook ?? "quic") === "quic" ? (
              <Field label="伪装回退站点 (Look Target)" hint="未认证 QUIC 探测透明转发到的真实 HTTP/3 目标（host:port）">
                <input
                  value={draft.tsubasaLookTarget ?? "cloudflare.com:443"}
                  onChange={(event) => setDraft({ ...draft, tsubasaLookTarget: event.target.value.trim() })}
                  placeholder="cloudflare.com:443"
                />
              </Field>
            ) : null}
            <div className="form-grid">
              <Toggle
                checked={draft.tsubasaFEC !== false}
                onChange={(v) => setDraft({ ...draft, tsubasaFEC: v })}
                label="自适应 GF(256) FEC 抗丢包"
              />
              <Toggle
                checked={draft.tsubasaHARQ !== false}
                disabled={draft.tsubasaFEC === false}
                onChange={(v) => setDraft({ ...draft, tsubasaHARQ: v })}
                label="HARQ 选择性修复"
              />
            </div>
            <div className="nw-inline-note">
              <Shield size={16} />
              <span>
                <strong>Tsubasa 弱网抗丢包 UDP</strong>：原生支持运行时丢包窗口探测、GF(256) 前向纠错、HARQ 及后量子 X25519+ML-KEM-768 密钥交换，<strong>无需域名与 SSL 证书</strong>。
              </span>
            </div>
          </>
        ) : null}
        {selectedProtocol?.requiresCertificate && draft.protocol !== "chitanda" && draft.protocol !== "tsubasa" && !isWSS ? <>{isManagedUUIDProtocol(draft.protocol) ? <Field label="托管证书" hint={tlsMatchHint}><select aria-label="托管证书" value={draft.certificateId} onChange={(event) => chooseTLSCertificate(event.target.value)}><option value="">请选择证书</option>{validCertificates.map((item) => <option value={item.id} key={item.id}>{item.domain}</option>)}</select></Field> : <div className="form-grid">{isAdmin ? <Field label="认证密码"><input value={draft.password} onChange={(event) => setDraft({ ...draft, password: event.target.value })} /></Field> : null}<Field label="托管证书" hint={tlsMatchHint}><select aria-label="托管证书" value={draft.certificateId} onChange={(event) => chooseTLSCertificate(event.target.value)}><option value="">请选择证书</option>{validCertificates.map((item) => <option value={item.id} key={item.id}>{item.domain}</option>)}</select></Field></div>}<Field label="TLS SNI"><input value={draft.domain} onChange={(event) => updateTLSDomain(event.target.value)} placeholder="edge.example.com" /></Field><Toggle checked={draft.skipCertVerify} onChange={(skipCertVerify) => setDraft({ ...draft, skipCertVerify })} label="客户端跳过证书校验" /></> : null}
        {isAdmin && !isTunnel && !isWireGuard ? (
          <OutboundPolicyEditor value={outboundPolicy} onChange={setOutboundPolicy} disabled={working} />
        ) : null}
      </section> : <section className="managed-wizard-step">
        <div className="managed-step-heading"><span><ShieldCheck size={19} /></span><div><h3>确认创建</h3><p>创建会写入远程 Xray，并在控制端生成对应节点。</p></div></div>
        <dl className="managed-review">
          <div><dt>服务器</dt><dd>{selectedServer?.name}</dd></div>
          <div><dt>节点名称</dt><dd>{draft.name}</dd></div>
          <div><dt>协议</dt><dd>{protocolLabel(draft.protocol)}</dd></div>
          <div><dt>监听</dt><dd>{draft.port} · {isTunnel ? "TCP + UDP" : isWireGuard ? "UDP" : draft.ipVersion.toUpperCase()}</dd></div>
          <div><dt>入站标识（Tag）</dt><dd><code>{draft.tag}</code></dd></div>
          {draft.protocol === "chitanda" ? <div><dt>传输模式</dt><dd><code>{draft.chitandaTransport || "h2"}</code> ({draft.chitandaTransport === "stream" ? "RawStream 专线极速 · 免证书" : draft.chitandaTransport === "h1" ? "纯 IP 全双工 · 免证书" : "TLS 1.3 传输加密"})</dd></div> : null}
          {draft.protocol === "chitanda" && draft.chitandaTransport !== "stream" ? <div><dt>回退防探测</dt><dd><code>{draft.fallbackSite || "default"}</code> {chitandaFallbackType(draft.fallbackSite) === "default" ? "(Vanguard ERP 内置页)" : ""}</dd></div> : null}
          {draft.protocol === "tsubasa" ? <div><dt>伪装与抗丢包</dt><dd><code>{(draft.tsubasaLook ?? "quic") === "quic" ? `look=quic (${draft.tsubasaLookTarget || "silent"})` : "obfs=tls"}</code> · {draft.tsubasaFEC !== false ? (draft.tsubasaHARQ !== false ? "FEC + HARQ" : "FEC") : "无 FEC"}</dd></div> : null}
          {isTunnel ? <div><dt>目标节点</dt><dd>{selectedForwardNode?.node_name} · <code>{draft.targetAddress}:{draft.targetPort}</code></dd></div> : !isAdmin ? <div><dt>授权归属</dt><dd>当前账号专用</dd></div> : null}
        </dl>
        <details className="secure-inbound-preview"><summary>{isAdmin ? "查看将提交的 Xray JSON" : "查看入站结构（凭据由服务端替换）"}</summary><textarea className="nw-code-editor" aria-label="受管节点 Xray JSON" rows={16} readOnly spellCheck={false} value={JSON.stringify(managedInboundPreview(draft, isAdmin), null, 2)} /></details>
      </section>}
      {!loading ? <div className="dialog-actions managed-wizard-actions"><Button type="button" variant="secondary" onClick={step === 1 ? onClose : () => { setError(""); setStep((current) => current - 1); }} disabled={working}><ArrowLeft size={16} />{step === 1 ? "取消" : "上一步"}</Button>{step < 4 ? <Button type="button" onClick={validateStep} disabled={working || (step === 1 && (!readyServers.length || inventoryWorking || inventoryServerID !== serverID)) || (step === 2 && !allowedProtocolOptions.length) || (step === 3 && isPortCheckBlocking(portCheck)) || keyWorking || wireGuardKeyWorking}>下一步<ArrowRight size={16} /></Button> : <Button type="button" onClick={() => void submit()} disabled={working}>{working ? <Spinner label="正在创建并校验" /> : <><Server size={16} />创建节点</>}</Button>}</div> : null}
    </div>
  </Dialog>;
}

export function ConfigDialog({
  node,
  editable,
  server,
  servers,
  onClose,
  onComplete,
}: {
  node: WorkbenchNode;
  editable: boolean;
  server?: RemoteServer;
  servers?: RemoteServer[];
  onClose: () => void;
  onComplete: () => void;
}) {
  const [format, setFormat] = useState<"yaml" | "json">("yaml");
  const [yamlStyle, setYamlStyle] = useState<ClashYAMLStyle>(() => readClashYAMLStyle());
  const addresses = useMemo(() => resolveNodeIPAddresses(node, server, servers), [node, server, servers]);
  const initialIsV6 = useMemo(() => {
    try {
      const parsed = parseClashProxyInput(node.clash_config || "{}");
      const host = String(parsed?.server || "");
      return Boolean(addresses.ipv6 && (host === addresses.ipv6 || host.includes(":")));
    } catch {
      return false;
    }
  }, [node.clash_config, addresses.ipv6]);
  const [ipVersion, setIpVersion] = useState<"v4" | "v6">(initialIsV6 ? "v6" : "v4");
  const [config, setConfig] = useState(() => {
    try {
      const yamlText = formatProxyToClashYAML(node.clash_config || "{}", readClashYAMLStyle());
      return yamlText !== "proxies: []\n" ? yamlText : (node.clash_config || "");
    } catch {
      return node.clash_config || "";
    }
  });
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  const handleIPVersionChange = (nextVersion: "v4" | "v6") => {
    if (nextVersion === ipVersion) return;
    setIpVersion(nextVersion);
    const targetAddr = nextVersion === "v6" ? addresses.ipv6 : addresses.ipv4;
    if (!targetAddr) return;
    try {
      const parsed = parseClashProxyInput(config);
      parsed.server = targetAddr;
      setConfig(format === "yaml" ? formatProxyToClashYAML(parsed, yamlStyle) : formatProxyToClashJSON(parsed));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "切换地址失败");
    }
  };

  const switchFormat = (nextFormat: "yaml" | "json", nextStyle: ClashYAMLStyle = yamlStyle) => {
    if (nextFormat === format && (nextFormat === "json" || nextStyle === yamlStyle)) return;
    setError("");
    try {
      const parsed = parseClashProxyInput(config);
      setConfig(nextFormat === "yaml" ? formatProxyToClashYAML(parsed, nextStyle) : formatProxyToClashJSON(parsed));
      setFormat(nextFormat);
      if (nextFormat === "yaml") {
        setYamlStyle(nextStyle);
        saveClashYAMLStyle(nextStyle);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "配置格式转换失败");
    }
  };
  const save = async () => {
    setWorking(true); setError("");
    try {
      const parsed = parseClashProxyInput(config);
      for (const key of ["name", "type", "server", "port"]) if (parsed[key] === undefined || parsed[key] === "") throw new Error(`配置缺少必需字段：${key}`);
      await api.put(`/api/admin/nodes/${node.id}/config`, { clash_config: JSON.stringify(parsed) });
      onComplete();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "配置保存失败"); }
    finally { setWorking(false); }
  };
  const copy = async () => {
    try { await copyText(config); } catch { setError("复制失败，请手动选择配置"); }
  };
  return <Dialog title={`Clash 配置 · ${node.node_name}`} description={editable ? "修改后会同步节点名称和共享订阅" : "当前账户仅可查看配置"} onClose={onClose} wide>
    <div className="form-stack">
      {error ? <ErrorState message={error} /> : null}
      <IPVersionSlider
        value={ipVersion}
        onChange={handleIPVersionChange}
        ipv4={addresses.ipv4}
        ipv6={addresses.ipv6}
      />
      <div className="nw-tabs" role="tablist" aria-label="Clash 配置格式">
        <button type="button" role="tab" aria-selected={format === "yaml" && yamlStyle === "block"} className={format === "yaml" && yamlStyle === "block" ? "is-active" : ""} onClick={() => switchFormat("yaml", "block")}>YAML 竖版</button>
        <button type="button" role="tab" aria-selected={format === "yaml" && yamlStyle === "flow"} className={format === "yaml" && yamlStyle === "flow" ? "is-active" : ""} onClick={() => switchFormat("yaml", "flow")}>YAML 单行</button>
        <button type="button" role="tab" aria-selected={format === "json"} className={format === "json" ? "is-active" : ""} onClick={() => switchFormat("json")}>JSON</button>
      </div>
      <Field label={format === "yaml" ? "标准 Clash 节点配置 (YAML)" : "JSON 配置"} hint={editable ? "支持标准 Clash YAML（proxies: - ...）或 JSON 格式保存" : undefined}>
        <textarea className="nw-code-editor" aria-label="Clash 节点配置" rows={20} readOnly={!editable} spellCheck={false} value={config} onChange={(event) => setConfig(event.target.value)} />
      </Field>
      <div className="dialog-actions"><Button variant="secondary" onClick={() => void copy()}><Copy size={16} />复制</Button><Button variant="secondary" onClick={onClose}>关闭</Button>{editable ? <Button onClick={() => void save()} disabled={working}>{working ? <Spinner label="正在保存" /> : <><Check size={16} />保存配置</>}</Button> : null}</div>
    </div>
  </Dialog>;
}

function ImportDialog({ onClose, onComplete }: { onClose: () => void; onComplete: (count: number) => void }) {
  const [mode, setMode] = useState<"content" | "url">("content");
  const [content, setContent] = useState("");
  const [url, setURL] = useState("");
  const [userAgent, setUserAgent] = useState("clash-meta/2.4.0");
  const [tag, setTag] = useState("");
  const [skipCert, setSkipCert] = useState(false);
  const [proxies, setProxies] = useState<Record<string, unknown>[]>([]);
  const [ignoredSnell, setIgnoredSnell] = useState(0);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const parse = async () => {
    setWorking(true); setError(""); setIgnoredSnell(0);
    try {
      const response = mode === "url"
        ? await api.post<ParseNodesResponse>("/api/admin/nodes/fetch-subscription", { url: url.trim(), user_agent: userAgent.trim(), force_node_skip_cert: skipCert })
        : await api.post<ParseNodesResponse>("/api/admin/nodes/parse-uris", { content, force_node_skip_cert: skipCert });
      const parsed = response.proxies ?? [];
      const supported = parsed.filter((proxy) => !isSnellProxy(proxy));
      const ignored = parsed.length - supported.length;
      setIgnoredSnell(ignored);
      if (!supported.length && ignored) throw new Error("Snell 当前不在支持范围内，未导入任何节点");
      setProxies(supported);
      if (!tag && response.suggested_tag) setTag(response.suggested_tag);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "解析失败"); }
    finally { setWorking(false); }
  };
  const save = async () => {
    setWorking(true); setError("");
    try {
      if (proxies.some(isSnellProxy)) throw new Error("Snell 当前不在支持范围内，已阻止导入");
      const tags = tag.trim() ? [tag.trim()] : [];
      const nodes = proxies.map((proxy, index) => {
        const normalized: Record<string, unknown> = { ...proxy, name: String(proxy.name || `未命名节点 ${index + 1}`) };
        return { raw_url: "", node_name: normalized.name, protocol: String(normalized.type || "unknown"), parsed_config: JSON.stringify(normalized), clash_config: JSON.stringify(normalized), enabled: true, tag: tags[0] || "", tags };
      });
      const response = await api.post<{ nodes?: WorkbenchNode[] }>("/api/admin/nodes/batch", { nodes });
      onComplete(response.nodes?.length ?? nodes.length);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "导入失败"); }
    finally { setWorking(false); }
  };
  return <Dialog title="导入外部节点" description="支持分享链接、Clash YAML、Base64、Surge 行与订阅 URL" onClose={onClose} wide>
    <div className="form-stack">{error ? <ErrorState message={error} /> : null}{ignoredSnell && proxies.length ? <div className="nw-inline-note"><Shield size={16} /><span>已忽略 {ignoredSnell} 个 Snell 节点；当前版本不支持创建或导入 Snell。</span></div> : null}<div className="nw-tabs" role="tablist"><button role="tab" aria-selected={mode === "content"} className={mode === "content" ? "is-active" : ""} onClick={() => { setMode("content"); setProxies([]); setIgnoredSnell(0); }}><Clipboard size={16} />粘贴内容</button><button role="tab" aria-selected={mode === "url"} className={mode === "url" ? "is-active" : ""} onClick={() => { setMode("url"); setProxies([]); setIgnoredSnell(0); }}><Globe2 size={16} />订阅 URL</button></div>
      {!proxies.length ? <>
        {mode === "content" ? <Field label="节点内容"><textarea autoFocus rows={12} value={content} onChange={(event) => setContent(event.target.value)} placeholder="vless://...&#10;trojan://...&#10;或粘贴完整 Clash YAML" /></Field> : <><Field label="订阅地址"><input autoFocus required type="url" value={url} onChange={(event) => setURL(event.target.value)} placeholder="https://example.com/subscribe" /></Field><Field label="User-Agent"><input value={userAgent} onChange={(event) => setUserAgent(event.target.value)} /></Field></>}
        <div className="form-grid"><Field label="分类标签"><input value={tag} onChange={(event) => setTag(event.target.value)} placeholder="例如：机场 A" /></Field><div className="field toggle-field"><span className="field-label">TLS 选项</span><Toggle checked={skipCert} onChange={setSkipCert} label="强制跳过证书校验" /></div></div>
        <div className="dialog-actions"><Button variant="secondary" onClick={onClose}>取消</Button><Button disabled={working || (mode === "content" ? !content.trim() : !url.trim())} onClick={() => void parse()}>{working ? <Spinner label="正在解析" /> : <><ListFilter size={16} />解析并预览</>}</Button></div>
      </> : <>
        <div className="nw-import-summary"><span><strong>识别到 {proxies.length} 个节点</strong><small>保存前可返回修改来源、标签与证书选项</small></span><Badge tone="good">解析成功</Badge></div>
        <div className="nw-preview-list">{proxies.slice(0, 100).map((proxy, index) => <div key={`${String(proxy.name)}-${index}`}><span><strong>{String(proxy.name || `未命名 ${index + 1}`)}</strong><small>{String(proxy.server || "-")}:{String(proxy.port || "-")}</small></span><Badge tone="info">{String(proxy.type || "unknown").toUpperCase()}</Badge></div>)}</div>
        <div className="dialog-actions"><Button variant="secondary" onClick={() => setProxies([])}>返回修改</Button><Button disabled={working} onClick={() => void save()}>{working ? <Spinner label="正在导入" /> : <><Upload size={16} />保存 {proxies.length} 个节点</>}</Button></div>
      </>}
    </div>
  </Dialog>;
}

function RelayDialog({ node, onClose, onComplete }: { node: WorkbenchNode; onClose: () => void; onComplete: () => void }) {
  const address = nodeAddress(node);
  const [server, setServer] = useState(node.relay_orig_server ? address.host : "");
  const [port, setPort] = useState(node.relay_orig_server ? String(address.port) : "");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setWorking(true); setError("");
    try { await api.put(`/api/admin/nodes/${node.id}/relay`, { relay_server: server.trim(), relay_port: Number(port) || 0 }); onComplete(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "中转配置失败"); }
    finally { setWorking(false); }
  };
  return <Dialog title={`${node.relay_orig_server ? "修改" : "设置"}节点中转`} description={`节点 ${node.node_name} 的客户端连接地址将切换到中转服务器`} onClose={onClose}>
    <form className="form-stack" onSubmit={submit}>{error ? <ErrorState message={error} /> : null}<div className="nw-inline-note"><Network size={16} /><span>当前目标：<code>{address.host}:{address.port}</code>{node.relay_orig_server ? ` · 原站 ${node.relay_orig_server}:${node.relay_orig_port}` : ""}</span></div><Field label="中转服务器"><input autoFocus required value={server} onChange={(event) => setServer(event.target.value)} placeholder="relay.example.com 或 IP" /></Field><Field label="中转端口" hint="留空沿用节点端口"><input type="number" min="1" max="65535" value={port} onChange={(event) => setPort(event.target.value)} /></Field><div className="dialog-actions"><Button type="button" variant="secondary" onClick={onClose}>取消</Button><Button type="submit" disabled={working}>{working ? <Spinner label="正在更新" /> : <><Shuffle size={16} />应用中转</>}</Button></div></form>
  </Dialog>;
}

export function AnyDoorForwardDialog({ node, onClose, onComplete }: {
  node: WorkbenchNode;
  onClose: () => void;
  onComplete: () => void | Promise<void>;
}) {
  const target = nodeAddress(node);
  const [servers, setServers] = useState<RemoteServer[]>([]);
  const [serverID, setServerID] = useState(0);
  const [tag, setTag] = useState(`anydoor-node-${node.id}`);
  const [port, setPort] = useState("2033");
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const response = await api.get<ServerListResponse>("/api/admin/remote-servers");
        if (!active) return;
        const ready = (response.servers ?? []).filter((server) => server.xray_mode !== "probe" && serverReady(server));
        setServers(ready);
        setServerID(ready[0]?.id || 0);
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "服务器列表加载失败");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const portCheckURL = serverID && port.trim()
    ? `/api/admin/remote/port-check?server_id=${serverID}&port=${encodeURIComponent(port.trim())}&protocol=tunnel&network=tcp,udp`
    : null;
  const portCheck = useDebouncedPortCheck({
    enabled: Boolean(serverID) && !loading,
    url: portCheckURL,
    port,
  });

  const listenPort = Number(port);
  const valid = Boolean(serverID && target.host && target.port && /^[A-Za-z0-9_-]{2,64}$/.test(tag.trim()) && Number.isInteger(listenPort) && listenPort >= 1 && listenPort <= 65535 && !isPortCheckBlocking(portCheck));
  const tunnelNodeName = `${node.node_name.trim() || `节点 ${node.id}`} | Tunnel`;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!valid) return;
    setWorking(true);
    setError("");
    try {
      const response = await api.post<ManagedCreateResponse>(`/api/admin/managed-nodes/create?server_id=${serverID}`, {
        action: "add",
        node_name: tunnelNodeName,
        forward_node_id: node.id,
        inbound: {
          tag: tag.trim(),
          protocol: "tunnel",
          port: listenPort,
          settings: { address: target.host, port: target.port, network: "tcp,udp" },
        },
      });
      if (response.success !== true) throw new Error(response.error || response.message || "任意门转发创建失败：服务端未确认事务成功");
      const runtimeWarning = response.runtime_warning?.trim();
      const warning = response.warning?.trim();
      if (runtimeWarning || warning) throw new Error(runtimeWarning || response.message?.trim() || warning || "任意门转发创建失败");
      const hasNodeID = (response.node_id ?? 0) > 0 || (response.node?.id ?? 0) > 0;
      if (!hasNodeID) throw new Error("任意门转发创建失败：服务端未返回有效节点记录");
      await onComplete();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "任意门转发创建失败");
    } finally {
      setWorking(false);
    }
  };

  return <Dialog title={`任意门转发 · ${node.node_name}`} description={`将入口同时转发 TCP 与 UDP 到 ${target.host}:${target.port}`} onClose={onClose} dismissible={!working}>
    <form className="form-stack" onSubmit={(event) => void submit(event)}>
      {error ? <ErrorState message={error} /> : null}
      <Field label="入口服务器"><select autoFocus value={serverID || ""} disabled={loading || working} onChange={(event) => setServerID(Number(event.target.value))}><option value="">选择在线服务器</option>{servers.map((server) => <option key={server.id} value={server.id}>{server.name} · {server.domain || server.ip_address || "地址待上报"}</option>)}</select></Field>
      <div className="form-grid"><Field label="入站标识（Tag）" hint="Xray 内部唯一标识，同一服务器不可重复"><input required value={tag} onChange={(event) => setTag(event.target.value)} /></Field><div className="port-field-group"><Field label="监听端口"><input required type="number" min="1" max="65535" value={port} onChange={(event) => setPort(event.target.value)} /></Field><PortCheckHint state={portCheck} /></div></div>
      <div className="nw-inline-note"><Cable size={16} /><span><strong>TCP + UDP</strong> · <code>{target.host}:{target.port}</code></span></div>
      {!loading && servers.length === 0 ? <ErrorState message="没有可用的在线受管服务器" /> : null}
      <div className="dialog-actions"><Button type="button" variant="secondary" disabled={working} onClick={onClose}>取消</Button><Button type="submit" disabled={!valid || loading || working}>{working ? <Spinner label="正在创建" /> : <><Cable size={16} />创建任意门</>}</Button></div>
    </form>
  </Dialog>;
}

export function ChainProxyDialog({ node, nodes, onClose, onComplete }: {
  node: WorkbenchNode;
  nodes: WorkbenchNode[];
  onClose: () => void;
  onComplete: () => void | Promise<void>;
}) {
  const targets = useMemo(() => nodes.filter((item) => item.id !== node.id && nodeSource(item) === "managed"), [node.id, nodes]);
  const [targetID, setTargetID] = useState(targets.some((item) => item.id === node.chain_proxy_node_id) ? String(node.chain_proxy_node_id) : "");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setWorking(true); setError("");
    try {
      const chainProxyNodeID = targetID ? Number(targetID) : null;
      if (chainProxyNodeID === node.id || (chainProxyNodeID && !targets.some((item) => item.id === chainProxyNodeID))) throw new Error("请选择有效的前置代理节点");
      await api.put(`/api/admin/nodes/${node.id}`, nodePayload(node, { chain_proxy_node_id: chainProxyNodeID }));
      await onComplete();
    } catch (reason) { setError(reasonMessage(reason, "链式代理更新失败")); }
    finally { setWorking(false); }
  };
  const selectedTarget = targets.find((item) => item.id === Number(targetID));
  return <Dialog title={`链式代理 · ${node.node_name}`} description="让当前节点先通过另一个节点拨号，订阅会自动注入 dialer-proxy" onClose={onClose}>
    <form className="form-stack" onSubmit={submit}>
      {error ? <ErrorState message={error} /> : null}
      <div className="nw-inline-note"><Route size={16} /><span>当前节点不会出现在候选列表中，选择“直接连接”可清除已有链式代理。</span></div>
      <Field label="前置代理节点"><select aria-label="前置代理节点" value={targetID} onChange={(event) => setTargetID(event.target.value)}><option value="">直接连接（不使用链式代理）</option>{targets.map((item) => { const address = nodeAddress(item); return <option key={item.id} value={item.id}>{item.node_name} · {item.protocol.toUpperCase()} · {address.host || "地址未知"}{item.enabled ? "" : "（已停用）"}</option>; })}</select></Field>
      {selectedTarget ? <div className="nw-chain-preview"><Badge tone="info">{selectedTarget.protocol.toUpperCase()}</Badge><span><strong>{node.node_name}</strong><small>经由 {selectedTarget.node_name} 建立连接</small></span></div> : null}
      {!targets.length ? <ErrorState message="没有其他节点可作为前置代理" /> : null}
      <div className="dialog-actions"><Button type="button" variant="secondary" onClick={onClose} disabled={working}>取消</Button><Button type="submit" disabled={working}>{working ? <Spinner label="正在保存" /> : <><Check size={16} />保存链式代理</>}</Button></div>
    </form>
  </Dialog>;
}

export function ResolveIPDialog({ node, onClose, onComplete }: {
  node: WorkbenchNode;
  onClose: () => void;
  onComplete: () => void | Promise<void>;
}) {
  const hostname = nodeAddress(node).host;
  const [ips, setIPs] = useState<string[]>([]);
  const [selectedIP, setSelectedIP] = useState("");
  const [resolving, setResolving] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const resolve = async () => {
    if (!hostname) return setError("节点缺少服务器域名");
    setResolving(true); setError(""); setIPs([]); setSelectedIP("");
    try {
      const response = await api.get<{ ips?: string[] }>(`/api/dns/resolve?hostname=${encodeURIComponent(hostname)}`);
      const resolved = Array.from(new Set((response.ips ?? []).filter(Boolean)));
      if (!resolved.length) throw new Error("DNS 未返回可用 IP");
      setIPs(resolved); setSelectedIP(resolved[0]);
    } catch (reason) { setError(reasonMessage(reason, "域名解析失败")); }
    finally { setResolving(false); }
  };
  const apply = async () => {
    if (!selectedIP) return setError("请先选择一个解析结果");
    setWorking(true); setError("");
    try {
      await api.put(`/api/admin/nodes/${node.id}/server`, { server: selectedIP });
      await onComplete();
    } catch (reason) { setError(reasonMessage(reason, "服务器地址更新失败")); }
    finally { setWorking(false); }
  };
  return <Dialog title={`解析域名为 IP · ${node.node_name}`} description="固定节点服务器地址；原域名会被保留，可随时从更多菜单恢复" onClose={onClose}>
    <div className="form-stack">
      {error ? <ErrorState message={error} /> : null}
      <div className="nw-inline-note"><Globe2 size={16} /><span>待解析域名：<code>{hostname || "-"}</code></span></div>
      <Button variant="secondary" onClick={() => void resolve()} disabled={resolving || working || !hostname}>{resolving ? <Spinner label="正在解析" /> : <><Network size={16} />解析域名</>}</Button>
      {ips.length ? <fieldset className="nw-ip-list"><legend>选择服务器 IP</legend>{ips.map((ip) => <label key={ip}><input type="radio" name="resolved-ip" aria-label={`使用 ${ip}`} checked={selectedIP === ip} onChange={() => setSelectedIP(ip)} /><span><code>{ip}</code><Badge tone="neutral">{ip.includes(":") ? "IPv6" : "IPv4"}</Badge></span></label>)}</fieldset> : null}
      <div className="dialog-actions"><Button variant="secondary" onClick={onClose} disabled={working}>取消</Button><Button onClick={() => void apply()} disabled={working || !selectedIP}>{working ? <Spinner label="正在应用" /> : <><Check size={16} />应用 IP</>}</Button></div>
    </div>
  </Dialog>;
}

const regionEmojis = [
  { emoji: "🇭🇰", label: "香港" }, { emoji: "🇹🇼", label: "台湾" }, { emoji: "🇯🇵", label: "日本" },
  { emoji: "🇸🇬", label: "新加坡" }, { emoji: "🇰🇷", label: "韩国" }, { emoji: "🇺🇸", label: "美国" },
  { emoji: "🇬🇧", label: "英国" }, { emoji: "🇩🇪", label: "德国" }, { emoji: "🇫🇷", label: "法国" },
  { emoji: "🇨🇦", label: "加拿大" }, { emoji: "🇦🇺", label: "澳大利亚" }, { emoji: "🇮🇳", label: "印度" },
  { emoji: "🌐", label: "全球" },
] as const;

function withoutRegionEmoji(name: string): string {
  const trimmed = name.trim();
  const prefix = regionEmojis.find((item) => trimmed.startsWith(item.emoji));
  return prefix ? trimmed.slice(prefix.emoji.length).trimStart() : trimmed;
}

export function RegionEmojiDialog({ node, onClose, onComplete }: {
  node: WorkbenchNode;
  onClose: () => void;
  onComplete: () => void | Promise<void>;
}) {
  const current = regionEmojis.find((item) => node.node_name.trim().startsWith(item.emoji))?.emoji ?? "";
  const [emoji, setEmoji] = useState(current);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const baseName = withoutRegionEmoji(node.node_name);
  const nextName = emoji ? `${emoji} ${baseName}` : baseName;
  const save = async () => {
    if (!nextName) return setError("节点名称不能为空");
    setWorking(true); setError("");
    try {
      await api.put(`/api/admin/nodes/${node.id}`, nodePayload(node, { node_name: nextName }));
      await onComplete();
    } catch (reason) { setError(reasonMessage(reason, "地区标识更新失败")); }
    finally { setWorking(false); }
  };
  return <Dialog title={`地区 Emoji · ${node.node_name}`} description="为节点名称添加或替换统一的地区前缀" onClose={onClose}>
    <div className="form-stack">
      {error ? <ErrorState message={error} /> : null}
      <div className="nw-region-grid"><button type="button" className={!emoji ? "is-active" : ""} onClick={() => setEmoji("")}><span>—</span><small>无标识</small></button>{regionEmojis.map((item) => <button type="button" key={item.emoji} aria-label={`${item.label} ${item.emoji}`} className={emoji === item.emoji ? "is-active" : ""} onClick={() => setEmoji(item.emoji)}><span>{item.emoji}</span><small>{item.label}</small></button>)}</div>
      <div className="nw-inline-note"><MapPin size={16} /><span>名称预览：<strong>{nextName}</strong></span></div>
      <div className="dialog-actions"><Button variant="secondary" onClick={onClose} disabled={working}>取消</Button><Button onClick={() => void save()} disabled={working}>{working ? <Spinner label="正在保存" /> : <><Check size={16} />保存地区标识</>}</Button></div>
    </div>
  </Dialog>;
}

export function BatchRenameDialog({ nodes, onClose, onComplete }: { nodes: WorkbenchNode[]; onClose: () => void; onComplete: (succeeded: number, failed: number) => void | Promise<void> }) {
  const [names, setNames] = useState(nodes.map((node) => node.node_name));
  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const [prefix, setPrefix] = useState("");
  const [suffix, setSuffix] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const applyNames = async () => {
    if (names.length !== nodes.length || names.some((name) => !name.trim())) return setError(`名称必须正好 ${nodes.length} 行且不能为空`);
    setWorking(true); setError("");
    try {
      const result = await api.post<{ success?: number; failed?: number }>("/api/admin/nodes/batch-rename", { updates: nodes.map((node, index) => ({ node_id: node.id, new_name: names[index].trim() })) });
      await onComplete(result.success ?? Math.max(0, nodes.length - (result.failed ?? 0)), result.failed ?? 0);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "批量改名失败"); }
    finally { setWorking(false); }
  };
  return <Dialog title="批量修改节点名称" description={`按当前选择顺序修改 ${nodes.length} 个节点`} onClose={onClose} wide><div className="form-stack">{error ? <ErrorState message={error} /> : null}<div className="nw-rename-tools"><Field label="查找"><input value={find} onChange={(event) => setFind(event.target.value)} /></Field><Field label="替换为"><input value={replace} onChange={(event) => setReplace(event.target.value)} /></Field><Button variant="secondary" disabled={!find} onClick={() => setNames(names.map((name) => name.split(find).join(replace)))}>替换</Button></div><div className="nw-rename-tools"><Field label="前缀"><input value={prefix} onChange={(event) => setPrefix(event.target.value)} /></Field><Field label="后缀"><input value={suffix} onChange={(event) => setSuffix(event.target.value)} /></Field><Button variant="secondary" disabled={!prefix && !suffix} onClick={() => setNames(names.map((name) => `${prefix}${name}${suffix}`))}>应用</Button></div><Field label={`节点名称（每行一个，共 ${nodes.length} 行）`}><textarea rows={Math.min(16, Math.max(6, nodes.length + 1))} value={names.join("\n")} onChange={(event) => setNames(event.target.value.split("\n"))} /></Field><div className="dialog-actions"><Button variant="secondary" onClick={onClose}>取消</Button><Button disabled={working} onClick={() => void applyNames()}>{working ? <Spinner label="正在修改" /> : <><Edit3 size={16} />确认修改</>}</Button></div></div></Dialog>;
}

function BatchTagsDialog({ nodes, available, onClose, onComplete }: { nodes: WorkbenchNode[]; available: string[]; onClose: () => void; onComplete: (succeeded: number, failed: number) => Promise<void> }) {
  const same = nodes.length && nodes.every((node) => JSON.stringify(nodeTags(node)) === JSON.stringify(nodeTags(nodes[0])));
  const [tags, setTags] = useState<string[]>(same ? nodeTags(nodes[0]) : []);
  const [input, setInput] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const add = (value: string) => { const clean = value.trim(); if (clean && !tags.includes(clean)) setTags([...tags, clean]); setInput(""); };
  const save = async () => {
    setWorking(true); setError("");
    try {
      const results = await Promise.allSettled(nodes.map((node) => api.put(`/api/admin/nodes/${node.id}`, nodePayload(node, { tags, tag: tags[0] || "" }))));
      const succeeded = results.filter((result) => result.status === "fulfilled").length;
      await onComplete(succeeded, results.length - succeeded);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "标签更新失败"); }
    finally { setWorking(false); }
  };
  return <Dialog title={nodes.length === 1 ? `修改 ${nodes[0].node_name} 标签` : "批量修改标签"} description={`标签将覆盖选中的 ${nodes.length} 个节点`} onClose={onClose}><div className="form-stack">{error ? <ErrorState message={error} /> : null}<Field label="标签"><div className="nw-chip-input">{tags.map((item) => <span key={item}>{item}<button aria-label={`移除标签 ${item}`} onClick={() => setTags(tags.filter((tag) => tag !== item))}><X size={12} /></button></span>)}<input value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === ",") { event.preventDefault(); add(input); } }} onBlur={() => add(input)} placeholder={tags.length ? "继续输入" : "输入标签后按回车"} /></div></Field>{available.length ? <div className="nw-tag-choices">{available.map((item) => <button key={item} className={tags.includes(item) ? "is-active" : ""} onClick={() => tags.includes(item) ? setTags(tags.filter((tag) => tag !== item)) : setTags([...tags, item])}>{item}</button>)}</div> : null}<div className="dialog-actions"><Button variant="secondary" onClick={onClose}>取消</Button><Button disabled={working} onClick={() => void save()}>{working ? <Spinner label="正在保存" /> : <><Tag size={16} />保存标签</>}</Button></div></div></Dialog>;
}

function reasonMessage(reason: unknown, fallback: string): string {
  return reason instanceof Error && reason.message ? reason.message : fallback;
}

function DialogStatusBar({ children }: { children: ReactNode }) {
  return <div className="nw-dialog-status">{children}</div>;
}

function lineSpeedtestTargetPayload(target: LineSpeedtestTarget, acceptLicense = false): { kind: LineSpeedtestTarget["kind"]; server_id?: number; accept_license?: true } {
  const payload = target.kind === "remote" && typeof target.server_id === "number"
    ? { kind: target.kind, server_id: target.server_id }
    : { kind: target.kind };
  return acceptLicense ? { ...payload, accept_license: true } : payload;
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

function lineSpeedtestNeedsAgentUpgrade(target: LineSpeedtestTarget): boolean {
  return target.upgrade_required === true
    || (target.kind === "remote" && /(?:升级|upgrade).{0,12}agent|agent.{0,12}(?:过旧|upgrade)|\b404\b/i.test(target.error || ""));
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

function LineSpeedtestView({ notify }: { notify: NodesWorkbenchNotify }) {
  const [targets, setTargets] = useState<LineSpeedtestTarget[]>([]);
  const [activeJobs, setActiveJobs] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState<{ key: string; action: "install" | "remove" | "run" } | null>(null);
  const [pendingInstall, setPendingInstall] = useState<LineSpeedtestTarget | null>(null);
  const [pendingRemove, setPendingRemove] = useState<LineSpeedtestTarget | null>(null);
  const [licenseAccepted, setLicenseAccepted] = useState(false);
  const [error, setError] = useState("");
  const targetNamesRef = useRef<Record<string, string>>({});
  const loadTargetsRequestRef = useRef(0);

  const loadTargets = useCallback(async (quiet = false) => {
    const requestID = ++loadTargetsRequestRef.current;
    if (!quiet) setLoading(true);
    setError("");
    try {
      const response = await api.get<{ targets?: LineSpeedtestTarget[] | null }>("/api/admin/line-speedtest/targets", { skipCache: true });
      if (requestID !== loadTargetsRequestRef.current) return;
      setTargets(response.targets ?? []);
    } catch (reason) {
      if (requestID !== loadTargetsRequestRef.current) return;
      setError(reasonMessage(reason, "线路测速目标加载失败"));
    } finally {
      if (requestID === loadTargetsRequestRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => { void loadTargets(); }, [loadTargets]);
  useEffect(() => {
    targetNamesRef.current = Object.fromEntries(targets.map((target) => [target.key, target.name]));
  }, [targets]);

  useEffect(() => {
    const jobs = Object.entries(activeJobs);
    if (!jobs.length) return;
    let cancelled = false;
    let polling = false;
    const poll = async () => {
      if (polling) return;
      polling = true;
      const responses = await Promise.all(jobs.map(async ([key, jobID]): Promise<{ key: string; response: LineSpeedtestJobResponse } | { key: string; error: string }> => {
        try {
          const response = await api.get<LineSpeedtestJobResponse>(`/api/admin/line-speedtest/jobs/${encodeURIComponent(jobID)}`, { skipCache: true });
          return { key, response };
        } catch (reason) {
          return { key, error: reasonMessage(reason, "任务状态刷新失败") };
        }
      }));
      if (cancelled) { polling = false; return; }
      const states = new Map<string, { status: string; error: string; result?: LineSpeedtestResult; job?: LineSpeedtestJob }>(responses.map((item) => [item.key, "response" in item ? lineSpeedtestJobState(item.response) : { status: "running", error: item.error }]));
      const succeeded = new Set<string>();
      const failed = new Map<string, string>();
      for (const [key, state] of states) {
        if (["completed", "complete", "ok", "success", "succeeded", "done"].includes(state.status)) succeeded.add(key);
        if (["failed", "error", "cancelled", "canceled"].includes(state.status)) failed.set(key, state.error || "线路测速失败");
      }
      setTargets((current) => current.map((target) => {
        const state = states.get(target.key);
        if (!state) return target;
        if (succeeded.has(target.key)) return { ...target, running: false, error: "", last_result: state.result ?? target.last_result, last_job: state.job ?? target.last_job };
        if (failed.has(target.key)) return { ...target, running: false, error: failed.get(target.key), last_job: state.job ?? target.last_job };
        return { ...target, running: true, error: state.error || "", last_job: state.job ?? target.last_job };
      }));
      if (succeeded.size || failed.size) {
        setActiveJobs((current) => {
          const next = { ...current };
          for (const key of succeeded) delete next[key];
          for (const key of failed.keys()) delete next[key];
          return next;
        });
        for (const key of succeeded) notify(`${targetNamesRef.current[key] || "线路"}测速完成`);
        for (const [key, message] of failed) notify(`${targetNamesRef.current[key] || "线路"}：${message}`, "error");
      }
      polling = false;
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 2000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [activeJobs, notify]);

  const hasUntrackedRunningTarget = targets.some((target) => target.running && !activeJobs[target.key]);
  useEffect(() => {
    if (!hasUntrackedRunningTarget) return;
    let cancelled = false;
    let timer = 0;
    const poll = async () => {
      await loadTargets(true);
      if (!cancelled) timer = window.setTimeout(() => void poll(), 2500);
    };
    timer = window.setTimeout(() => void poll(), 2500);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [hasUntrackedRunningTarget, loadTargets]);

  const changeInstallation = async (target: LineSpeedtestTarget, action: "install" | "remove", acceptLicense = false) => {
    setWorking({ key: target.key, action });
    setError("");
    try {
      await api.post(`/api/admin/line-speedtest/${action}`, lineSpeedtestTargetPayload(target, acceptLicense));
      setPendingInstall(null);
      setPendingRemove(null);
      notify(`${target.name} Ookla Speedtest ${action === "install" ? (target.installed ? "许可已确认" : "安装完成") : "已卸载"}`);
      await loadTargets(true);
    } catch (reason) {
      if (action === "install") setPendingInstall(null);
      if (action === "remove") setPendingRemove(null);
      setError(reasonMessage(reason, action === "install" ? "Ookla Speedtest 安装失败" : "Ookla Speedtest 卸载失败"));
    } finally {
      setWorking(null);
    }
  };

  const run = async (target: LineSpeedtestTarget) => {
    setWorking({ key: target.key, action: "run" });
    setError("");
    try {
      const response = await api.post<LineSpeedtestJobResponse>("/api/admin/line-speedtest/run", lineSpeedtestTargetPayload(target));
      const jobID = String(response.job_id ?? response.job?.job_id ?? response.id ?? response.job?.id ?? "").trim();
      if (!jobID) throw new Error("服务端未返回线路测速任务编号");
      const startedJob = response.job ?? response;
      setTargets((current) => current.map((item) => item.key === target.key ? {
        ...item,
        running: true,
        error: "",
        last_job: { ...startedJob, id: startedJob.id ?? jobID, status: startedJob.status || response.status || "running" },
      } : item));
      setActiveJobs((current) => ({ ...current, [target.key]: jobID }));
      notify(`${target.name}线路测速已开始`);
    } catch (reason) {
      setError(reasonMessage(reason, "线路测速启动失败"));
    } finally {
      setWorking(null);
    }
  };

  return <div className="nw-line-speedtest">
    {error ? <ErrorState message={error} onRetry={() => void loadTargets()} /> : null}
    <div className="nw-list-heading"><span><Server size={17} /><strong>线路测速目标</strong></span><IconButton label="刷新线路测速目标" onClick={() => void loadTargets()} disabled={loading || Boolean(working)}><RefreshCw size={17} /></IconButton></div>
    {loading ? <div className="center-state"><Spinner label="正在加载线路测速能力" /></div> : targets.length ? <div className="nw-dialog-table nw-line-speed-table"><table aria-label="线路测速目标"><colgroup><col className="nw-line-col-target" /><col className="nw-line-col-status" /><col className="nw-line-col-implementation" /><col className="nw-line-col-latency" /><col className="nw-line-col-throughput" /><col className="nw-line-col-endpoint" /><col className="nw-line-col-time" /><col className="nw-line-col-actions" /></colgroup><thead><tr><th>执行端</th><th>状态</th><th>实现</th><th>Ping / 抖动</th><th>下载 / 上传</th><th>测试点 / 出口</th><th>时间</th><th aria-label="操作" /></tr></thead><tbody>{targets.map((target) => {
      const result = target.last_result;
      const lastJobStatus = String(target.last_job?.status || "").toLowerCase();
      const latestFailed = ["failed", "error", "cancelled", "canceled"].includes(lastJobStatus);
      const targetWorking = working?.key === target.key;
      const testing = target.running || activeJobs[target.key] !== undefined || (targetWorking && working.action === "run");
      const needsAgentUpgrade = lineSpeedtestNeedsAgentUpgrade(target);
      const statusUnavailable = target.online && target.supported === undefined && Boolean(target.error);
      const needsLicense = target.license_accepted === false;
      return <tr key={target.key}>
        <td><div className="nw-node-primary"><Badge tone={target.kind === "master" ? "info" : "neutral"}>{target.kind === "master" ? "主控" : "服务器"}</Badge><span><strong>{target.name}</strong>{target.kind === "remote" && target.server_id ? <small>#{target.server_id}</small> : null}</span></div></td>
        <td><div className="nw-line-status"><Badge tone={target.online ? "good" : "neutral"}>{target.online ? "在线" : "离线"}</Badge><Badge tone={target.installed ? "info" : "neutral"}>{target.installed ? "CLI 就绪" : "未安装"}</Badge>{needsLicense ? <Badge tone="warn">需确认许可</Badge> : null}{needsAgentUpgrade ? <Badge tone="warn">需升级 Agent</Badge> : null}{statusUnavailable ? <Badge tone="warn">状态不可用</Badge> : null}{latestFailed ? <Badge tone="bad">最近测速失败</Badge> : null}{testing ? <Badge tone="warn">测试中</Badge> : null}</div>{target.error ? <small className="cell-note nw-error-note" title={target.error}>{target.error}</small> : null}</td>
        <td><div className="nw-line-implementation"><strong title={target.implementation || "Ookla Speedtest"}>{target.implementation || "Ookla Speedtest"}</strong><small className="cell-note">{target.version || "-"}</small></div></td>
        <td><div className="nw-line-metrics"><span><small>Ping</small><strong>{lineSpeedtestMetric(result?.ping_ms, "ms")}</strong></span><span><small>抖动</small><strong>{lineSpeedtestMetric(result?.jitter_ms, "ms")}</strong></span>{typeof result?.packet_loss_percent === "number" ? <span><small>丢包</small><strong>{lineSpeedtestMetric(result.packet_loss_percent, "%")}</strong></span> : null}</div></td>
        <td><div className="nw-line-metrics nw-line-throughput"><span><small>下载</small><strong>↓ {lineSpeedtestMetric(result?.download_mbps, "Mbps")}</strong></span><span><small>上传</small><strong>↑ {lineSpeedtestMetric(result?.upload_mbps, "Mbps")}</strong></span></div></td>
        <td><div className="nw-line-endpoint"><strong title={lineSpeedtestServer(result)}>{lineSpeedtestServer(result)}</strong><small className="cell-note" title={`${result?.isp || "-"}${result?.egress_ip ? ` · ${result.egress_ip}` : ""}`}>{result?.isp || "-"}{result?.egress_ip ? ` · ${result.egress_ip}` : ""}</small></div></td>
        <td className="nw-line-time">{formatDate(latestFailed ? target.last_job?.completed_at || target.last_job?.created_at : result?.created_at || result?.timestamp)}</td>
        <td className="nw-line-actions"><div className="nw-row-actions">{!target.installed || needsLicense ? needsAgentUpgrade || !target.online || statusUnavailable ? <Button aria-label={`${needsLicense ? "确认 Ookla Speedtest 许可" : "安装 Ookla Speedtest"} 到 ${target.name}`} variant="secondary" disabled><HardDriveDownload size={15} />{needsLicense ? "确认许可" : "安装"}</Button> : target.managed ? <Button aria-label={`${needsLicense ? "确认 Ookla Speedtest 许可" : "安装 Ookla Speedtest"} 到 ${target.name}`} variant="secondary" disabled={Boolean(working)} onClick={() => { setLicenseAccepted(false); setPendingInstall(target); }}>{targetWorking && working.action === "install" ? <Spinner label="安装中" /> : <><HardDriveDownload size={15} />{needsLicense ? "确认许可" : "安装"}</>}</Button> : <Badge tone="neutral">手动安装</Badge> : <><Button aria-label={`测速 ${target.name} 线路`} variant="secondary" disabled={needsAgentUpgrade || statusUnavailable || !target.online || testing || Boolean(working)} onClick={() => void run(target)}>{testing ? <Spinner label="测试中" /> : <><Play size={15} />测速</>}</Button>{(target.owned ?? target.managed) ? <IconButton label={`卸载 ${target.name} Ookla Speedtest`} disabled={needsAgentUpgrade || statusUnavailable || !target.online || testing || Boolean(working)} onClick={() => setPendingRemove(target)}><Trash2 size={16} /></IconButton> : null}</>}</div></td>
      </tr>;
    })}</tbody></table></div> : <EmptyState icon={<Gauge size={22} />} title="暂无线路测速目标" description="接入主控或在线受管服务器后可进行线路测速" />}
    {pendingInstall ? <Dialog title={pendingInstall.installed ? "确认 Ookla Speedtest 许可" : "安装 Ookla Speedtest"} description={pendingInstall.installed ? `将为 ${pendingInstall.name} 确认 Ookla Speedtest 许可。` : `将把官方测速程序安装到 ${pendingInstall.name} 的面板管理目录。`} onClose={() => !working && setPendingInstall(null)} dismissible={!working}>
      <div className="form-stack nw-speed-license-dialog">
        <label className="nw-speed-license-consent"><input type="checkbox" checked={licenseAccepted} onChange={(event) => setLicenseAccepted(event.target.checked)} /><span>我确认本次使用符合 Ookla 个人、非商业用途的许可范围；商业或多租户使用已另行获得授权，并已阅读和接受其 <a href="https://www.speedtest.net/about/eula" target="_blank" rel="noreferrer">最终用户许可协议</a> 与 <a href="https://www.speedtest.net/about/privacy" target="_blank" rel="noreferrer">隐私政策</a>。</span></label>
        <div className="dialog-actions"><Button type="button" variant="secondary" disabled={Boolean(working)} onClick={() => setPendingInstall(null)}>取消</Button><Button type="button" disabled={!licenseAccepted || Boolean(working)} onClick={() => void changeInstallation(pendingInstall, "install", true)}>{working?.key === pendingInstall.key && working.action === "install" ? <Spinner label="安装中" /> : <><HardDriveDownload size={16} />同意并安装</>}</Button></div>
      </div>
    </Dialog> : null}
    {pendingRemove ? <ConfirmDialog title="卸载 Ookla Speedtest" description={`将从 ${pendingRemove.name} 移除由面板管理的 Ookla Speedtest。`} confirmLabel="确认卸载" working={working?.key === pendingRemove.key && working.action === "remove"} onCancel={() => !working && setPendingRemove(null)} onConfirm={() => void changeInstallation(pendingRemove, "remove")} /> : null}
  </div>;
}

export function SpeedDialog({ nodes, initialNodeIDs, latest, notify, onClose, onRefresh, onOpenHistory, onManageTesters }: {
  nodes: WorkbenchNode[];
  initialNodeIDs: number[];
  latest: Record<number, SpeedResult>;
  notify: NodesWorkbenchNotify;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onOpenHistory: (nodeID: number) => void;
  onManageTesters: () => void;
}) {
  const [view, setView] = useState<"nodes" | "line">("nodes");
  const [selected, setSelected] = useState<Set<number>>(() => new Set(initialNodeIDs));
  const [search, setSearch] = useState("");
  const [source, setSource] = useState("master");
  const [threads, setThreads] = useState("1");
  const [bytes, setBytes] = useState("0");
  const [url, setURL] = useState("");
  const [latencyOnly, setLatencyOnly] = useState(false);
  const [testers, setTesters] = useState<SpeedTester[]>([]);
  const [mihomoReady, setMihomoReady] = useState<boolean | null>(null);
  const [loadingTools, setLoadingTools] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  const loadTools = useCallback(async () => {
    setLoadingTools(true);
    try {
      const [testerResponse, statusResponse] = await Promise.all([
        api.get<{ testers?: SpeedTester[] }>("/api/admin/speedtest/testers"),
        api.get<{ ready?: boolean }>("/api/admin/speedtest/mihomo-status").catch(() => ({ ready: false })),
      ]);
      setTesters(testerResponse.testers ?? []);
      setMihomoReady(Boolean(statusResponse.ready));
    } catch (reason) {
      setError(reasonMessage(reason, "测速能力加载失败"));
    } finally { setLoadingTools(false); }
  }, []);

  useEffect(() => { void loadTools(); }, [loadTools]);
  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return nodes.filter((node) => {
      if (!query) return true;
      const address = nodeAddress(node);
      return [node.node_name, node.protocol, address.host].some((value) => value.toLowerCase().includes(query));
    });
  }, [nodes, search]);
  const allVisibleSelected = rows.length > 0 && rows.every((node) => selected.has(node.id));
  const toggleVisible = () => setSelected((current) => {
    const next = new Set(current);
    if (allVisibleSelected) rows.forEach((node) => next.delete(node.id)); else rows.forEach((node) => next.add(node.id));
    return next;
  });
  const toggleOne = (id: number) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const run = async (nodeIDs = [...selected]) => {
    if (!nodeIDs.length) return setError("请至少选择一个节点");
    const testerID = source === "master" ? 0 : Number(source);
    if (testerID && !testers.some((tester) => tester.id === testerID && tester.online)) return setError("选择的测速端当前不在线");
    setWorking(true);
    setError("");
    try {
      const payload = {
        bytes: Number(bytes),
        threads: Number(threads),
        latency_only: latencyOnly,
        ...(url.trim() && !latencyOnly ? { url: url.trim() } : {}),
        ...(testerID ? { tester_id: testerID } : {}),
      };
      const results = await Promise.allSettled(nodeIDs.map((nodeID) => api.post("/api/admin/speedtest/run", { ...payload, node_id: nodeID })));
      const succeeded = results.filter((result) => result.status === "fulfilled").length;
      const failed = results.length - succeeded;
      if (failed) {
        setError(`节点测速提交完成：成功 ${succeeded}，失败 ${failed}`);
        notify(`节点测速提交完成：成功 ${succeeded}，失败 ${failed}`, "error");
      } else {
        notify(nodeIDs.length === 1 ? "节点测速已开始" : `已提交 ${succeeded} 个节点测速`);
      }
    } catch (reason) {
      setError(reasonMessage(reason, "测速任务提交失败"));
    } finally {
      try { await onRefresh(); }
      catch (reason) { setError(reasonMessage(reason, "节点状态刷新失败")); }
      setWorking(false);
    }
  };

  return <Dialog title="测速工作台" description="测试代理节点表现，或直接检查主控与受管服务器的公网线路" onClose={onClose} wide extraWide>
    <div className="form-stack nw-speed-dialog">
      <div className="nw-speed-tabs" role="tablist" aria-label="测速类型"><button type="button" role="tab" aria-selected={view === "nodes"} className={view === "nodes" ? "is-active" : ""} onClick={() => setView("nodes")}><Route size={16} />节点测速</button><button type="button" role="tab" aria-selected={view === "line"} className={view === "line" ? "is-active" : ""} onClick={() => setView("line")}><Gauge size={16} />线路 Ookla Speedtest</button></div>
      {view === "nodes" ? <>
      {error ? <ErrorState message={error} /> : null}
      <div className="nw-speed-controls">
        <Field label="测速来源"><select aria-label="测速来源" value={source} onChange={(event) => setSource(event.target.value)}><option value="master">主控本机{mihomoReady === false ? "（首次运行会安装内核）" : ""}</option>{testers.map((tester) => <option key={tester.id} value={String(tester.id)} disabled={!tester.online}>{tester.name || `测速端 #${tester.id}`}{tester.online ? "" : "（离线）"}</option>)}</select></Field>
        <Field label="并发线程"><select aria-label="并发线程" value={threads} onChange={(event) => setThreads(event.target.value)} disabled={latencyOnly}><option value="1">单线程</option><option value="4">4 线程</option><option value="8">8 线程</option></select></Field>
        <Field label="流量上限"><select aria-label="流量上限" value={bytes} onChange={(event) => setBytes(event.target.value)} disabled={latencyOnly}><option value="0">按 8 秒计时</option><option value={String(25 * 1024 ** 2)}>25 MB</option><option value={String(100 * 1024 ** 2)}>100 MB</option><option value={String(500 * 1024 ** 2)}>500 MB</option></select></Field>
        <div className="nw-speed-control-actions"><Button variant="secondary" onClick={onManageTesters}><Settings2 size={16} />管理测速端</Button><IconButton label="刷新测速能力" onClick={() => void loadTools()} disabled={loadingTools}><RefreshCw size={17} /></IconButton></div>
      </div>
      <div className="nw-speed-options"><Toggle checked={latencyOnly} onChange={setLatencyOnly} label="仅测试真实连接延迟" /><Field label="自定义下载地址（可选）"><input type="url" value={url} disabled={latencyOnly} onChange={(event) => setURL(event.target.value)} placeholder="留空使用内置测速地址" /></Field></div>
      <div className="nw-list-toolbar"><div className="search-box"><Search size={16} /><input aria-label="搜索测速节点" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜索节点或服务器" /></div><span>{selected.size} 个已选</span>{selected.size ? <Button onClick={() => void run()} disabled={working}>{working ? <Spinner label="正在提交" /> : <><Gauge size={16} />开始测速</>}</Button> : null}</div>
      <div className="nw-dialog-table"><table><thead><tr><th className="nw-check-col"><input aria-label="选择全部测速节点" type="checkbox" checked={allVisibleSelected} onChange={toggleVisible} /></th><th>协议 / 节点</th><th>服务器</th><th>最新速度</th><th>延迟</th><th aria-label="操作" /></tr></thead><tbody>{rows.map((node) => { const result = latest[node.id]; const address = nodeAddress(node); return <tr key={node.id}><td><input aria-label={`选择测速 ${node.node_name}`} type="checkbox" checked={selected.has(node.id)} onChange={() => toggleOne(node.id)} /></td><td><div className="nw-node-primary"><Badge tone="info" className="nw-protocol-badge" title={node.protocol.toUpperCase()}>{protocolBadgeText(node.protocol)}</Badge><strong>{node.node_name}</strong></div></td><td><code className="nw-address">{address.host}:{address.port}</code></td><td><Badge tone={speedTone(result)}>{resultLabel(result)}</Badge>{result?.error ? <small className="cell-note" title={result.error}>{result.error}</small> : null}</td><td>{result?.status === "ok" ? `${result.latency_ms} ms` : "-"}</td><td><div className="nw-row-actions"><IconButton label={`查看 ${node.node_name} 测速历史`} onClick={() => onOpenHistory(node.id)}><History size={16} /></IconButton><IconButton label={`测试 ${node.node_name}`} disabled={working || result?.status === "running"} onClick={() => void run([node.id])}>{result?.status === "running" ? <Activity size={16} /> : <Play size={16} />}</IconButton></div></td></tr>; })}</tbody></table></div>
      {!rows.length ? <EmptyState icon={<Gauge size={22} />} title="没有匹配节点" description="调整搜索条件后重试" /> : null}
      </> : <LineSpeedtestView notify={notify} />}
      <DialogStatusBar><span><ShieldCheck size={15} />{view === "nodes" ? "主控测速会串行运行，避免多个节点争抢带宽" : "线路测速直接使用目标服务器公网出口，不经过代理节点"}</span><Button variant="secondary" onClick={onClose}>关闭</Button></DialogStatusBar>
    </div>
  </Dialog>;
}

export function SpeedHistoryDialog({ initialNodeID, onClose }: { initialNodeID?: number; onClose: () => void }) {
  const [nodeID, setNodeID] = useState(initialNodeID ? String(initialNodeID) : "all");
  const [results, setResults] = useState<SpeedResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const loadRequestRef = useRef(0);
  const load = useCallback(async (quiet = false) => {
    const requestID = ++loadRequestRef.current;
    if (!quiet) setLoading(true);
    setError("");
    try {
      const query = nodeID === "all" ? "limit=200" : `node_id=${encodeURIComponent(nodeID)}&limit=100`;
      const response = await api.get<{ results?: SpeedResult[] | null }>(`/api/admin/speedtest/results?${query}`, { skipCache: true });
      if (requestID !== loadRequestRef.current) return;
      setResults(response.results ?? []);
    } catch (reason) { if (requestID === loadRequestRef.current) setError(reasonMessage(reason, "测速记录加载失败")); }
    finally { if (requestID === loadRequestRef.current) setLoading(false); }
  }, [nodeID]);
  useEffect(() => { void load(); }, [load]);
  const running = results.some((result) => result.status === "running");
  useEffect(() => {
    if (!running) return;
    let inFlight = false;
    const poll = async () => {
      if (inFlight) return;
      inFlight = true;
      try { await load(true); }
      finally { inFlight = false; }
    };
    const timer = window.setInterval(() => void poll(), 3000);
    return () => window.clearInterval(timer);
  }, [load, running]);
  const nodes = useMemo(() => Array.from(new Map(results.map((result) => [result.node_id, result.node_name])).entries()), [results]);
  return <Dialog title="测速结果" description="保留每个节点的测速来源、出口地址、流量与失败原因" onClose={onClose} wide><div className="form-stack">
    {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}
    <div className="nw-list-toolbar"><Field label="节点筛选"><select aria-label="测速历史节点" value={nodeID} onChange={(event) => setNodeID(event.target.value)}><option value="all">全部节点</option>{initialNodeID && !nodes.some(([id]) => id === initialNodeID) ? <option value={String(initialNodeID)}>节点 #{initialNodeID}</option> : null}{nodes.map(([id, name]) => <option key={id} value={String(id)}>{name}</option>)}</select></Field><span>{results.length} 条记录</span><IconButton label="刷新测速记录" onClick={() => void load()} disabled={loading}><RefreshCw size={17} /></IconButton></div>
    {loading ? <div className="center-state"><Spinner label="正在加载测速记录" /></div> : results.length ? <div className="nw-dialog-table"><table><thead><tr><th>节点</th><th>来源</th><th>下载速度</th><th>延迟</th><th>测试流量</th><th>出口 IP</th><th>状态</th><th>时间</th></tr></thead><tbody>{results.map((result) => <tr key={result.id}><td><strong>{result.node_name}</strong><small className="cell-note">#{result.node_id}</small></td><td>{result.source === "home_tester" ? "家用测速端" : "主控本机"}</td><td>{result.down_mbps > 0 ? `${result.down_mbps.toFixed(1)} Mbps` : "-"}</td><td>{result.latency_ms > 0 ? `${result.latency_ms} ms` : "-"}</td><td>{formatBytes(result.test_bytes)}</td><td><code className="nw-address">{result.egress_ip || "-"}</code></td><td><Badge tone={speedTone(result)}>{result.status === "ok" ? "完成" : result.status === "running" ? "进行中" : "失败"}</Badge>{result.error ? <small className="cell-note nw-error-note" title={result.error}>{result.error}</small> : null}</td><td>{formatDate(result.created_at)}</td></tr>)}</tbody></table></div> : <EmptyState icon={<History size={22} />} title="暂无测速记录" />}
    <div className="dialog-actions"><Button variant="secondary" onClick={onClose}>关闭</Button></div>
  </div></Dialog>;
}

interface TesterCredential {
  token: string;
  name: string;
}

export function TestersDialog({ notify, onClose }: { notify: NodesWorkbenchNotify; onClose: () => void }) {
  const [testers, setTesters] = useState<SpeedTester[]>([]);
  const [name, setName] = useState("");
  const [credential, setCredential] = useState<TesterCredential | null>(null);
  const [loading, setLoading] = useState(true);
  const [workingID, setWorkingID] = useState<number | "create" | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState<number | null>(null);
  const [error, setError] = useState("");
  const loadRequestRef = useRef(0);
  const load = useCallback(async (quiet = false) => {
    const requestID = ++loadRequestRef.current;
    if (!quiet) setLoading(true);
    try { const response = await api.get<{ testers?: SpeedTester[] }>("/api/admin/speedtest/testers", { skipCache: true }); if (requestID === loadRequestRef.current) setTesters(response.testers ?? []); }
    catch (reason) { if (requestID === loadRequestRef.current) setError(reasonMessage(reason, "测速端列表加载失败")); }
    finally { if (requestID === loadRequestRef.current) setLoading(false); }
  }, []);
  useEffect(() => {
    void load();
    let inFlight = false;
    const poll = async () => {
      if (inFlight) return;
      inFlight = true;
      try { await load(true); }
      finally { inFlight = false; }
    };
    const timer = window.setInterval(() => void poll(), 5000);
    return () => window.clearInterval(timer);
  }, [load]);
  const create = async (event: FormEvent) => {
    event.preventDefault();
    setWorkingID("create"); setError("");
    const testerName = name.trim() || "home-tester";
    try {
      const response = await api.post<{ id: number; token: string }>("/api/admin/speedtest/testers/create", { name: testerName });
      setCredential({ token: response.token, name: testerName }); setName(""); notify("测速端已创建，请立即保存配对命令"); await load(true);
    } catch (reason) { setError(reasonMessage(reason, "测速端创建失败")); }
    finally { setWorkingID(null); }
  };
  const rotate = async (tester: SpeedTester) => {
    setWorkingID(tester.id); setError("");
    try {
      const response = await api.post<{ token: string }>("/api/admin/speedtest/testers/rotate-token", { id: tester.id });
      setCredential({ token: response.token, name: tester.name || `tester-${tester.id}` }); notify("配对令牌已轮换，旧令牌已失效");
    } catch (reason) { setError(reasonMessage(reason, "令牌轮换失败")); }
    finally { setWorkingID(null); }
  };
  const revoke = async (tester: SpeedTester) => {
    setWorkingID(tester.id); setError("");
    try { await api.post("/api/admin/speedtest/testers/revoke", { id: tester.id }); setConfirmRevoke(null); notify("测速端已删除"); await load(true); }
    catch (reason) { setError(reasonMessage(reason, "测速端删除失败")); }
    finally { setWorkingID(null); }
  };
  const master = typeof window === "undefined" ? "https://your-panel.example" : window.location.origin;
  const speedtesterInstallerRevision = "5d28be86fd54a0958aee5a6ae97e348e0949312a";
  const linuxInstaller = `https://raw.githubusercontent.com/violetaini/relaydock/${speedtesterInstallerRevision}/scripts/install-relaydock-speedtester.sh`;
  const powershellInstaller = `https://raw.githubusercontent.com/violetaini/relaydock/${speedtesterInstallerRevision}/scripts/install-relaydock-speedtester.ps1`;
  const shellValue = (value: string) => `'${value.replaceAll("'", `'"'"'`)}'`;
  const powershellValue = (value: string) => `'${value.replaceAll("'", "''")}'`;
  const linuxCommand = credential
    ? `( installer=$(mktemp) && curl -fsSL ${linuxInstaller} -o "$installer" && sudo env RELAYDOCK_MASTER_URL=${shellValue(master)} RELAYDOCK_SPEEDTEST_TOKEN=${shellValue(credential.token)} RELAYDOCK_SPEEDTEST_NAME=${shellValue(credential.name)} sh "$installer"; status=$?; rm -f "$installer"; exit "$status" )`
    : "";
  const powershellCommand = credential
    ? `$ErrorActionPreference='Stop'; $installer=Join-Path ([IO.Path]::GetTempPath()) ('relaydock-speedtester-install-' + [guid]::NewGuid().ToString('N') + '.ps1'); try { Invoke-WebRequest -UseBasicParsing -Uri ${powershellValue(powershellInstaller)} -OutFile $installer; & $installer } finally { Remove-Item -Force -ErrorAction SilentlyContinue $installer }`
    : "";
  const commands = credential ? [
    { label: "Linux", value: linuxCommand },
    { label: "Windows PowerShell", value: `$env:RELAYDOCK_MASTER_URL=${powershellValue(master)}; $env:RELAYDOCK_SPEEDTEST_TOKEN=${powershellValue(credential.token)}; $env:RELAYDOCK_SPEEDTEST_NAME=${powershellValue(credential.name)}; ${powershellCommand}` },
  ] : [];
  const copy = async (value: string) => {
    try { await copyText(value); notify("已复制配对信息"); }
    catch { setError("无法访问剪贴板，请手动选择并保存"); }
  };
  return <Dialog title="测速端管理" description="配对家中或其他网络的测速端，以真实用户出口测试节点" onClose={onClose} wide><div className="form-stack">
    {error ? <ErrorState message={error} /> : null}
    <form className="nw-inline-create" onSubmit={create}><Field label="测速端名称"><input value={name} onChange={(event) => setName(event.target.value)} placeholder="home-tester" /></Field><Button type="submit" disabled={workingID !== null}>{workingID === "create" ? <Spinner label="正在创建" /> : <><Plus size={16} />创建测速端</>}</Button></form>
    {credential ? <section className="nw-secret-panel nw-tester-credential-panel"><div className="nw-secret-heading"><KeyRound size={18} /><span><strong>一次性配对信息</strong><small>令牌只会显示这一次；丢失后需要轮换</small></span><Button variant="ghost" onClick={() => setCredential(null)}>已保存</Button></div><Field label="配对令牌"><div className="nw-copy-field nw-pairing-token"><code dir="ltr">{credential.token}</code><IconButton label="复制配对令牌" onClick={() => void copy(credential.token)}><Copy size={16} /></IconButton></div></Field>{commands.map((command) => <Field key={command.label} label={command.label}><div className="nw-command-copy"><code dir="ltr">{command.value}</code><IconButton label={`复制 ${command.label} 安装命令`} onClick={() => void copy(command.value)}><Copy size={16} /></IconButton></div></Field>)}</section> : null}
    <div className="nw-list-heading"><span><Wifi size={17} /><strong>已配对测速端</strong></span><IconButton label="刷新测速端" onClick={() => void load()} disabled={loading}><RefreshCw size={17} /></IconButton></div>
    {loading ? <div className="center-state"><Spinner label="正在加载测速端" /></div> : testers.length ? <div className="nw-tester-list">{testers.map((tester) => <div key={tester.id}><span className={`nw-online-dot ${tester.online ? "is-online" : ""}`} /><span className="nw-tester-info"><strong>{tester.name || `测速端 #${tester.id}`}</strong><small>#{tester.id} · {tester.online ? "当前在线" : `最后在线 ${formatDate(tester.last_seen)}`}{tester.created_by ? ` · ${tester.created_by}` : ""}</small></span><Badge tone={tester.online ? "good" : "neutral"}>{tester.online ? "在线" : "离线"}</Badge><Button variant="secondary" disabled={workingID !== null || tester.online} title={tester.online ? "在线测速端无需重新配对" : "生成新令牌，旧令牌立即失效"} onClick={() => void rotate(tester)}><RotateCcw size={15} />重新配对</Button>{confirmRevoke === tester.id ? <><Button variant="danger" disabled={workingID !== null} onClick={() => void revoke(tester)}>确认删除</Button><Button variant="ghost" onClick={() => setConfirmRevoke(null)}>取消</Button></> : <IconButton label={`删除测速端 ${tester.name}`} onClick={() => setConfirmRevoke(tester.id)}><Trash2 size={16} /></IconButton>}</div>)}</div> : <EmptyState icon={<Wifi size={22} />} title="还没有测速端" description="创建后在目标设备运行配对命令" />}
    <div className="dialog-actions"><Button variant="secondary" onClick={onClose}>关闭</Button></div>
  </div></Dialog>;
}

export function URIManagerDialog({ notify, onClose }: { notify: NodesWorkbenchNotify; onClose: () => void }) {
  const [items, setItems] = useState<NodeURI[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [username, setUsername] = useState("all");
  const [protocol, setProtocol] = useState("all");
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { const response = await api.get<{ items?: NodeURI[] }>("/api/admin/node-uris"); setItems(response.items ?? []); }
    catch (reason) { setError(reasonMessage(reason, "URI 列表加载失败")); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const usernames = useMemo(() => Array.from(new Set(items.map((item) => item.username))).sort(), [items]);
  const protocols = useMemo(() => Array.from(new Set(items.map((item) => item.protocol))).sort(), [items]);
  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    return items.filter((item) => (username === "all" || item.username === username) && (protocol === "all" || item.protocol === protocol) && (!query || [item.username, item.node_name, item.protocol, item.uri].some((value) => value.toLowerCase().includes(query))));
  }, [items, protocol, search, username]);
  const copy = async (value: string, message: string) => {
    try { await copyText(value); notify(message); }
    catch { setError("无法访问剪贴板，请手动选择 URI"); }
  };
  return <Dialog title="URI 管理器" description="按用户生成已注入专属凭据的节点分享链接" onClose={onClose} wide><div className="form-stack">
    {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}
    <div className="nw-uri-filters"><div className="search-box"><Search size={16} /><input aria-label="搜索 URI" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="用户、节点、协议或链接" /></div><Field label="用户"><select aria-label="URI 用户" value={username} onChange={(event) => setUsername(event.target.value)}><option value="all">全部用户</option>{usernames.map((item) => <option key={item}>{item}</option>)}</select></Field><Field label="协议"><select aria-label="URI 协议" value={protocol} onChange={(event) => setProtocol(event.target.value)}><option value="all">全部协议</option>{protocols.map((item) => <option key={item}>{item.toUpperCase()}</option>)}</select></Field><Button variant="secondary" disabled={!visible.length} onClick={() => void copy(visible.map((item) => item.uri).join("\n"), `已复制 ${visible.length} 条 URI`)}><FileDown size={16} />复制当前结果</Button></div>
    {loading ? <div className="center-state"><Spinner label="正在生成 URI" /></div> : visible.length ? <div className="nw-dialog-table"><table><thead><tr><th>用户</th><th>协议 / 节点</th><th>类型</th><th>分享 URI</th><th aria-label="操作" /></tr></thead><tbody>{visible.map((item) => <tr key={`${item.username}-${item.node_id}`}><td><span className="nw-user-cell"><UserRound size={15} />{item.username}</span></td><td><div className="nw-node-primary"><Badge tone="info" className="nw-protocol-badge" title={item.protocol.toUpperCase()}>{protocolBadgeText(item.protocol)}</Badge><strong>{item.node_name}</strong></div></td><td><Badge>{item.node_type === "routed" ? "路由出站" : "物理节点"}</Badge></td><td><code className="nw-uri-value" title={item.uri}>{item.uri}</code></td><td><IconButton label={`复制 ${item.username} 的 ${item.node_name} URI`} onClick={() => void copy(item.uri, "URI 已复制")}><Copy size={16} /></IconButton></td></tr>)}</tbody></table></div> : <EmptyState icon={<Link2 size={22} />} title={items.length ? "没有匹配 URI" : "暂无可用 URI"} description={items.length ? "调整筛选条件后重试" : "用户需要拥有套餐节点或可见的专属节点"} />}
    <DialogStatusBar><span>{visible.length} / {items.length} 条 URI</span><Button variant="secondary" onClick={onClose}>关闭</Button></DialogStatusBar>
  </div></Dialog>;
}

interface ExternalSubscriptionForm {
  name: string;
  url: string;
  user_agent: string;
  traffic_mode: string;
}

const emptyExternalForm: ExternalSubscriptionForm = {
  name: "",
  url: "",
  user_agent: "clash-meta/2.4.0",
  traffic_mode: "both",
};

export function ExternalSubscriptionsDialog({ notify, onClose, onNodesChanged }: { notify: NodesWorkbenchNotify; onClose: () => void; onNodesChanged: () => Promise<void> }) {
  const [subscriptions, setSubscriptions] = useState<ExternalSubscription[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [editor, setEditor] = useState<ExternalSubscription | "create" | null>(null);
  const [form, setForm] = useState<ExternalSubscriptionForm>(emptyExternalForm);
  const [working, setWorking] = useState<string | number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError("");
    try {
      const response = await api.get<ExternalSubscription[]>("/api/user/external-subscriptions");
      setSubscriptions(Array.isArray(response) ? response : []);
    } catch (reason) { setError(reasonMessage(reason, "外部订阅加载失败")); }
    finally { if (!quiet) setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    return subscriptions.filter((item) => !query || [item.name, item.url, item.username || ""].some((value) => value.toLowerCase().includes(query)));
  }, [search, subscriptions]);
  const openEditor = (item?: ExternalSubscription) => {
    setEditor(item ?? "create");
    setForm(item ? { name: item.name, url: item.url, user_agent: item.user_agent || "clash-meta/2.4.0", traffic_mode: item.traffic_mode || "both" } : { ...emptyExternalForm });
    setError("");
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!form.name.trim() || !form.url.trim()) return setError("名称和订阅 URL 均为必填项");
    setWorking("save"); setError("");
    try {
      const payload = { ...form, name: form.name.trim(), url: form.url.trim(), user_agent: form.user_agent.trim() };
      if (editor && editor !== "create") await api.put(`/api/user/external-subscriptions?id=${editor.id}`, payload);
      else await api.post("/api/user/external-subscriptions", payload);
      notify(editor === "create" ? "外部订阅已添加" : "外部订阅已更新");
      setEditor(null); await load(true);
    } catch (reason) { setError(reasonMessage(reason, "外部订阅保存失败")); }
    finally { setWorking(null); }
  };
  const sync = async (item: ExternalSubscription) => {
    setWorking(item.id); setError("");
    try {
      const response = await api.post<{ message?: string; node_count?: number }>(`/api/user/sync-external-subscription?id=${item.id}`, {});
      notify(response.message || `“${item.name}”已同步 ${response.node_count ?? 0} 个节点`);
      await Promise.all([load(true), onNodesChanged()]);
    } catch (reason) { setError(reasonMessage(reason, `“${item.name}”同步失败`)); }
    finally { setWorking(null); }
  };
  const syncAll = async () => {
    if (!subscriptions.length) return;
    setWorking("all"); setError("");
    let success = 0;
    const failures: string[] = [];
    for (const item of subscriptions) {
      try { await api.post(`/api/user/sync-external-subscription?id=${item.id}`, {}); success += 1; }
      catch { failures.push(item.name); }
    }
    if (success) notify(`已同步 ${success}/${subscriptions.length} 个外部订阅`);
    if (failures.length) setError(`同步失败：${failures.join("、")}`);
    await Promise.all([load(true), onNodesChanged()]);
    setWorking(null);
  };
  const remove = async (item: ExternalSubscription) => {
    setWorking(item.id); setError("");
    try { await api.delete(`/api/user/external-subscriptions?id=${item.id}`); setConfirmDelete(null); notify("外部订阅已删除"); await Promise.all([load(true), onNodesChanged()]); }
    catch (reason) { setError(reasonMessage(reason, "外部订阅删除失败")); }
    finally { setWorking(null); }
  };
  const usedTraffic = (item: ExternalSubscription) => item.traffic_mode === "download" ? item.download : item.traffic_mode === "upload" ? item.upload : item.upload + item.download;
  return <Dialog title="外部订阅" description="管理外部来源、流量信息与节点同步" onClose={onClose} wide><div className="form-stack">
    {error ? <ErrorState message={error} /> : null}
    {editor ? <form className="nw-editor-panel" onSubmit={save}><div className="nw-editor-heading"><span><Globe2 size={17} /><strong>{editor === "create" ? "添加外部订阅" : `编辑 ${editor.name}`}</strong></span><IconButton label="关闭订阅编辑" type="button" onClick={() => setEditor(null)}><X size={16} /></IconButton></div><div className="form-grid"><Field label="订阅名称"><input autoFocus required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></Field><Field label="流量统计"><select value={form.traffic_mode} onChange={(event) => setForm({ ...form, traffic_mode: event.target.value })}><option value="both">上传 + 下载</option><option value="download">仅下载</option><option value="upload">仅上传</option></select></Field></div><Field label="订阅 URL"><input required type="url" value={form.url} onChange={(event) => setForm({ ...form, url: event.target.value })} placeholder="https://example.com/subscription" /></Field><Field label="User-Agent"><input value={form.user_agent} onChange={(event) => setForm({ ...form, user_agent: event.target.value })} /></Field><div className="dialog-actions"><Button type="button" variant="secondary" onClick={() => setEditor(null)}>取消</Button><Button type="submit" disabled={working !== null}>{working === "save" ? <Spinner label="正在保存" /> : <><Check size={16} />保存订阅</>}</Button></div></form> : null}
    <div className="nw-list-toolbar"><div className="search-box"><Search size={16} /><input aria-label="搜索外部订阅" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="名称、归属或 URL" /></div><span>{subscriptions.length} 个来源</span><Button variant="secondary" disabled={!subscriptions.length || working !== null} onClick={() => void syncAll()}>{working === "all" ? <Spinner label="正在同步" /> : <><RefreshCw size={16} />同步全部</>}</Button><Button onClick={() => openEditor()} disabled={working !== null}><Plus size={16} />添加订阅</Button></div>
    {loading ? <div className="center-state"><Spinner label="正在加载外部订阅" /></div> : visible.length ? <div className="nw-subscription-list">{visible.map((item) => { const used = usedTraffic(item); const percent = item.total > 0 ? Math.min(100, used / item.total * 100) : 0; return <article key={item.id}><header><span><strong>{item.name}</strong><small>{item.username ? `归属 ${item.username} · ` : ""}{item.node_count} 个节点</small></span><Badge tone={item.expire && new Date(item.expire).getTime() < Date.now() ? "bad" : "info"}>{item.expire ? `到期 ${formatDate(item.expire)}` : "长期有效"}</Badge></header><code className="nw-sub-url" title={item.url}>{item.url}</code><div className="nw-sub-facts"><span><small>已用流量</small><strong>{formatBytes(used)}</strong></span><span><small>总流量</small><strong>{item.total > 0 ? formatBytes(item.total) : "未提供"}</strong></span><span><small>最后同步</small><strong>{formatDate(item.last_sync_at)}</strong></span></div>{item.total > 0 ? <div className="nw-progress" aria-label={`已使用 ${percent.toFixed(1)}%`}><span style={{ width: `${percent}%` }} /></div> : null}<footer><Button variant="ghost" disabled={working !== null} onClick={() => openEditor(item)}><Edit3 size={15} />编辑</Button><Button variant="secondary" disabled={working !== null} onClick={() => void sync(item)}>{working === item.id ? <Spinner label="同步中" /> : <><Download size={15} />立即同步</>}</Button>{confirmDelete === item.id ? <><Button variant="danger" disabled={working !== null} onClick={() => void remove(item)}>确认删除</Button><Button variant="ghost" onClick={() => setConfirmDelete(null)}>取消</Button></> : <IconButton label={`删除外部订阅 ${item.name}`} disabled={working !== null} onClick={() => setConfirmDelete(item.id)}><Trash2 size={16} /></IconButton>}</footer></article>; })}</div> : <EmptyState icon={<Globe2 size={22} />} title={subscriptions.length ? "没有匹配订阅" : "还没有外部订阅"} description={subscriptions.length ? "调整搜索条件后重试" : "添加订阅来源后即可同步节点和流量信息"} action={!subscriptions.length ? <Button onClick={() => openEditor()}><Plus size={16} />添加订阅</Button> : undefined} />}
    <div className="dialog-actions"><Button variant="secondary" onClick={onClose}>关闭</Button></div>
  </div></Dialog>;
}

type JsonObject = Record<string, any>;
const routedProtocols = new Set(["vless", "vmess", "trojan", "ss", "shadowsocks", "socks5", "http"]);

function clashToXrayOutbound(config: JsonObject): JsonObject {
  const type = String(config.type || "").toLowerCase();
  if (!routedProtocols.has(type)) throw new Error(`暂不支持把 ${type || "未知"} 协议转换为 Xray 出站，请使用自定义 JSON`);
  const address = String(config.server || "");
  const port = Number(config.port);
  if (!address || !port) throw new Error("目标节点缺少 server 或 port");
  const protocol = type === "ss" ? "shadowsocks" : type;
  const outbound: JsonObject = { protocol, settings: {} };
  if (type === "vless" || type === "vmess") {
    const id = String(config.uuid || "");
    if (!id) throw new Error("目标节点缺少 UUID");
    const settings: JsonObject = { address, port, id };
    if (type === "vless") settings.encryption = String(config.encryption || "none");
    else settings.security = String(config.cipher || "auto");
    if (config.flow) settings.flow = config.flow;
    outbound.settings = settings;
  } else if (type === "trojan") {
    if (!config.password) throw new Error("目标 Trojan 节点缺少密码");
    outbound.settings = { address, port, password: config.password };
  } else if (type === "ss" || type === "shadowsocks") {
    outbound.settings = { address, port, method: config.cipher || config.method, password: config.password };
  } else {
    const settings: JsonObject = { address, port };
    if (config.username || config.password) {
      settings.user = String(config.username || "");
      settings.pass = String(config.password || "");
    }
    outbound.settings = settings;
  }
  const network = String(config.network || "tcp").toLowerCase();
  const reality = config.reality === true || Boolean(config["reality-opts"]);
  const tls = config.tls === true || config.tls === "true";
  const stream: JsonObject = { network };
  if (network === "ws") {
    const options = config["ws-opts"] || {};
    stream.wsSettings = { path: options.path || "/", ...(options.headers ? { headers: options.headers } : {}) };
  } else if (network === "grpc") {
    stream.grpcSettings = { serviceName: (config["grpc-opts"] || {})["grpc-service-name"] || "" };
  } else if (network === "h2" || network === "http") {
    stream.network = "http";
    const options = config["h2-opts"] || {};
    stream.httpSettings = { path: options.path || "/", ...(options.host ? { host: options.host } : {}) };
  } else if (network === "httpupgrade") {
    const options = config["http-upgrade-opts"] || {};
    stream.httpupgradeSettings = { path: options.path || config.path || "/", host: options.host || config.host || "" };
  } else if (network === "splithttp" || network === "xhttp") {
    stream.network = "xhttp";
    const options = config["xhttp-opts"] || {};
    stream.xhttpSettings = { path: options.path || config.path || "/", host: options.host || config.host || "", mode: options.mode || "auto" };
  }
  if (reality) {
    const options = config["reality-opts"] || {};
    stream.security = "reality";
    stream.realitySettings = {
      serverName: options["server-name"] || config.sni || address,
      publicKey: options["public-key"] || "",
      shortId: options["short-id"] || "",
      fingerprint: config.fingerprint || "chrome",
    };
  } else if (tls) {
    stream.security = "tls";
    stream.tlsSettings = {
      serverName: config.sni || config.servername || address,
      ...(Array.isArray(config.alpn) && config.alpn.length ? { alpn: config.alpn } : {}),
      ...(config.fingerprint ? { fingerprint: config.fingerprint } : {}),
    };
  } else {
    stream.security = "none";
  }
  outbound.streamSettings = stream;
  return outbound;
}

export function RoutedOutboundDialog({ node, nodes, isAdmin = true, userStatus = null, onClose, onComplete }: {
  node: WorkbenchNode;
  nodes: WorkbenchNode[];
  isAdmin?: boolean;
  userStatus?: UserRoutedOutboundStatus | null;
  onClose: () => void;
  onComplete: () => Promise<void>;
}) {
  const targets = useMemo(() => nodes.filter((item) => item.id !== node.id && item.node_type !== "routed" && routedProtocols.has(item.protocol.toLowerCase()) && Boolean(item.clash_config)), [node.id, nodes]);
  const [mode, setMode] = useState<"target" | "direct" | "custom">(targets.length || !isAdmin ? "target" : "direct");
  const [targetID, setTargetID] = useState(targets[0] ? String(targets[0].id) : "");
  const [label, setLabel] = useState("");
  const [nodeName, setNodeName] = useState("");
  const [custom, setCustom] = useState(JSON.stringify({ protocol: "freedom", settings: {} }, null, 2));
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const preview = useMemo(() => {
    try {
      if (mode === "direct") return { value: { protocol: "freedom", settings: {} } as JsonObject, error: "" };
      if (mode === "custom") {
        const parsed = JSON.parse(custom) as JsonObject;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !parsed.protocol) throw new Error("Outbound JSON 必须是含 protocol 的对象");
        delete parsed.tag;
        return { value: parsed, error: "" };
      }
      const target = targets.find((item) => item.id === Number(targetID));
      if (!target) throw new Error("请选择目标节点");
      const parsed = JSON.parse(target.clash_config) as JsonObject;
      return { value: clashToXrayOutbound(parsed), error: "" };
    } catch (reason) { return { value: null, error: reasonMessage(reason, "出站配置转换失败") }; }
  }, [custom, mode, targetID, targets]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const cleanLabel = label.trim();
    if (!/^[a-zA-Z0-9-]{2,32}$/.test(cleanLabel)) return setError("Label 只允许字母、数字和短横线，长度 2-32");
    if (!preview.value) return setError(preview.error || "出站配置无效");
    const selectedTargetID = Number(targetID);
    if (!isAdmin && !selectedTargetID) return setError("请选择目标节点");
    setWorking(true); setError("");
    try {
      await api.post(isAdmin ? "/api/admin/routed-outbound" : "/api/user/routed-outbound", {
        parent_node_id: node.id,
        ...(!isAdmin ? { target_node_id: selectedTargetID } : {}),
        label: cleanLabel,
        node_name: nodeName.trim() || `${node.node_name}-${cleanLabel}`,
        outbound: preview.value,
      });
      await onComplete();
    } catch (reason) { setError(reasonMessage(reason, "路由出站创建失败")); }
    finally { setWorking(false); }
  };
  return <Dialog title={`${isAdmin ? "创建路由出站" : "创建私有路由出站"} · ${node.node_name}`} description={isAdmin ? "复用当前入站，为套餐提供独立的落地出站" : "使用自己的子账号凭据创建私有落地出站"} onClose={onClose} wide><form className="form-stack" onSubmit={submit}>
    {error || preview.error ? <ErrorState message={error || preview.error} /> : null}
    <div className="nw-inline-note"><Route size={16} /><span>父节点 <strong>{node.node_name}</strong> · {node.original_server} · 入站 <code>{node.inbound_tag}</code></span></div>
    {!isAdmin && userStatus ? <div className="nw-inline-note"><ShieldCheck size={16} /><span>数量 {userStatus.quota.used}/{userStatus.quota.max} · 今日操作 {userStatus.daily.used}/{userStatus.daily.max}</span></div> : null}
    {isAdmin ? <div className="nw-tabs" role="tablist"><button type="button" role="tab" aria-selected={mode === "target"} className={mode === "target" ? "is-active" : ""} disabled={!targets.length} onClick={() => setMode("target")}><Network size={16} />选择节点</button><button type="button" role="tab" aria-selected={mode === "direct"} className={mode === "direct" ? "is-active" : ""} onClick={() => setMode("direct")}><Globe2 size={16} />服务器直连</button><button type="button" role="tab" aria-selected={mode === "custom"} className={mode === "custom" ? "is-active" : ""} onClick={() => setMode("custom")}><Terminal size={16} />自定义 JSON</button></div> : null}
    {mode === "target" ? <Field label="目标落地节点"><select aria-label="目标落地节点" required value={targetID} onChange={(event) => setTargetID(event.target.value)}>{targets.map((item) => { const address = nodeAddress(item); return <option value={item.id} key={item.id}>{item.node_name} · {item.protocol.toUpperCase()} · {address.host}:{address.port}</option>; })}</select></Field> : null}
    <div className="form-grid"><Field label="Label" hint="2-32 位字母、数字或短横线"><input autoFocus required value={label} onChange={(event) => setLabel(event.target.value)} placeholder="HK-T4" /></Field><Field label="订阅节点名称" hint="留空自动拼接父节点名称"><input value={nodeName} onChange={(event) => setNodeName(event.target.value)} placeholder={`${node.node_name}-HK-T4`} /></Field></div>
    {mode === "custom" ? <Field label="Xray Outbound JSON" hint="tag 由后端生成，提交时会忽略自定义 tag"><textarea className="nw-code-editor" rows={14} spellCheck={false} value={custom} onChange={(event) => setCustom(event.target.value)} /></Field> : <Field label="生成的 Xray Outbound"><textarea className="nw-code-editor" rows={14} readOnly spellCheck={false} value={preview.value ? JSON.stringify(preview.value, null, 2) : ""} /></Field>}
    <DialogStatusBar><span><ShieldCheck size={15} />{isAdmin ? "创建时会同时写入 outbound、routing rule 和占位客户端" : "仅使用你的子账号，操作受数量和每日次数限制"}</span><span className="nw-dialog-actions-inline"><Button type="button" variant="secondary" onClick={onClose}>取消</Button><Button type="submit" disabled={working || !preview.value}>{working ? <Spinner label="正在创建" /> : <><Route size={16} />{isAdmin ? "创建路由出站" : "创建私有路由出站"}</>}</Button></span></DialogStatusBar>
  </form></Dialog>;
}

export function replaceUriAddress(
  rawUri: string,
  newHost?: string,
  newPort?: number | string,
  newName?: string,
): string {
  if (!rawUri || (!newHost && !newPort && !newName)) return rawUri;
  const targetHost = newHost && newHost.includes(":") && !newHost.startsWith("[")
    ? `[${newHost}]`
    : newHost;

  // VMess URI: vmess://base64(json)
  if (rawUri.startsWith("vmess://")) {
    try {
      const b64 = rawUri.slice(8).trim();
      const jsonStr = decodeURIComponent(escape(atob(b64)));
      const obj = JSON.parse(jsonStr);
      if (newHost) obj.add = newHost;
      if (newPort !== undefined) obj.port = Number(newPort) || newPort;
      if (newName) obj.ps = newName;
      return `vmess://${btoa(unescape(encodeURIComponent(JSON.stringify(obj))))}`;
    } catch {
      return rawUri;
    }
  }

  // Shadowsocks SIP002 (ss://base64@host:port#name) or legacy (ss://base64#name)
  if (rawUri.startsWith("ss://")) {
    const hashIdx = rawUri.indexOf("#");
    const mainPart = hashIdx >= 0 ? rawUri.slice(0, hashIdx) : rawUri;
    const oldHash = hashIdx >= 0 ? rawUri.slice(hashIdx + 1) : "";
    const nameToUse = newName || (oldHash ? decodeURIComponent(oldHash) : "");
    const hashSuffix = nameToUse ? `#${encodeURIComponent(nameToUse)}` : "";

    if (mainPart.includes("@")) {
      const atIdx = mainPart.indexOf("@");
      const prefix = mainPart.slice(0, atIdx + 1);
      const rest = mainPart.slice(atIdx + 1);
      const queryIdx = rest.search(/[\/\?]/);
      const querySuffix = queryIdx >= 0 ? rest.slice(queryIdx) : "";
      const hostAndPort = queryIdx >= 0 ? rest.slice(0, queryIdx) : rest;
      let oldHost = hostAndPort;
      let oldPort = "";
      const lastColon = hostAndPort.lastIndexOf(":");
      if (lastColon >= 0) {
        oldHost = hostAndPort.slice(0, lastColon);
        oldPort = hostAndPort.slice(lastColon + 1);
      }
      const hostPart = targetHost || oldHost;
      const portPart = newPort !== undefined ? String(newPort) : oldPort;
      return `${prefix}${hostPart}${portPart ? `:${portPart}` : ""}${querySuffix}${hashSuffix}`;
    } else {
      try {
        const b64 = mainPart.slice(5);
        const decoded = decodeURIComponent(escape(atob(b64)));
        const atIdx = decoded.indexOf("@");
        if (atIdx >= 0) {
          const auth = decoded.slice(0, atIdx + 1);
          const rest = decoded.slice(atIdx + 1);
          let oldHost = rest;
          let oldPort = "";
          const lastColon = rest.lastIndexOf(":");
          if (lastColon >= 0) {
            oldHost = rest.slice(0, lastColon);
            oldPort = rest.slice(lastColon + 1);
          }
          const hostPart = targetHost || oldHost;
          const portPart = newPort !== undefined ? String(newPort) : oldPort;
          const replaced = `${auth}${hostPart}${portPart ? `:${portPart}` : ""}`;
          return `ss://${btoa(unescape(encodeURIComponent(replaced)))}${hashSuffix}`;
        }
      } catch {
        // Fall back to regex
      }
    }
  }

  // Standard URI schemes: vless://, trojan://, hysteria2://, hy2://, tuic://, etc.
  const regex = /^([a-zA-Z0-9_+.-]+:\/\/(?:[^@\/]+@)?)([^:\/?#]+|\[[^\]]+\])(?::([0-9]+))?([\/\\?][^#]*)?(?:#(.*))?$/;
  const match = rawUri.match(regex);
  if (match) {
    const prefix = match[1];
    const oldHost = match[2];
    const oldPort = match[3];
    const pathAndQuery = match[4] || "";
    const oldName = match[5] ? decodeURIComponent(match[5]) : "";
    const nameToUse = newName || oldName;
    const hostPart = targetHost || oldHost;
    const portPart = newPort !== undefined ? String(newPort) : oldPort;
    const hashSuffix = nameToUse ? `#${encodeURIComponent(nameToUse)}` : "";
    return `${prefix}${hostPart}${portPart ? `:${portPart}` : ""}${pathAndQuery}${hashSuffix}`;
  }

  return rawUri;
}

export function NodeShareQRCodeDialog({
  node,
  server,
  servers,
  overrideAddress,
  displayName,
  protocolLabel,
  notify,
  onClose,
}: {
  node: WorkbenchNode;
  server?: RemoteServer;
  servers?: RemoteServer[];
  overrideAddress?: { host?: string; port?: number };
  displayName?: string;
  protocolLabel?: string;
  notify: NodesWorkbenchNotify;
  onClose: () => void;
}) {
  const [rawUriItem, setRawUriItem] = useState<NodeURI | null>(null);
  const [dataURL, setDataURL] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const addresses = useMemo(() => resolveNodeIPAddresses(node, server, servers), [node, server, servers]);
  const initialIsV6 = useMemo(() => {
    const host = overrideAddress?.host || nodeAddress(node).host;
    return Boolean(addresses.ipv6 && (host === addresses.ipv6 || host.includes(":")));
  }, [overrideAddress?.host, node, addresses.ipv6]);
  const [ipVersion, setIpVersion] = useState<"v4" | "v6">(initialIsV6 ? "v6" : "v4");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setRawUriItem(null);
    setDataURL("");
    try {
      const response = await api.get<{ item?: NodeURI }>(`/api/admin/nodes/${node.id}/uri`, { skipCache: true });
      if (!response.item?.uri) throw new Error("服务端没有返回可用的节点分享链接");
      setRawUriItem(response.item);
    } catch (reason) {
      setError(reasonMessage(reason, "节点分享链接生成失败"));
    } finally {
      setLoading(false);
    }
  }, [node.id]);

  useEffect(() => { void load(); }, [load]);

  const item = useMemo<NodeURI | null>(() => {
    if (!rawUriItem?.uri) return null;
    let finalUri = rawUriItem.uri;
    const nameToUse = displayName || rawUriItem.node_name;
    const targetHost = overrideAddress?.host
      || (ipVersion === "v6" ? addresses.ipv6 : addresses.ipv4)
      || (isForwardingEntry(node) ? nodeAddress(node).host : undefined);
    const targetPort = overrideAddress?.port || (isForwardingEntry(node) ? nodeAddress(node).port : undefined);

    if (targetHost && targetPort) {
      finalUri = replaceUriAddress(finalUri, targetHost, targetPort, displayName);
    } else if (targetHost) {
      finalUri = replaceUriAddress(finalUri, targetHost, undefined, displayName);
    } else if (displayName) {
      finalUri = replaceUriAddress(finalUri, undefined, undefined, displayName);
    }

    return {
      ...rawUriItem,
      node_name: nameToUse,
      uri: finalUri,
      protocol: protocolLabel || rawUriItem.protocol,
    };
  }, [rawUriItem, displayName, overrideAddress?.host, overrideAddress?.port, ipVersion, addresses.ipv4, addresses.ipv6, node, protocolLabel]);

  useEffect(() => {
    if (!item?.uri) return;
    let active = true;
    void QRCode.toDataURL(item.uri, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: 320,
      color: { dark: "#111815", light: "#ffffff" },
    }).then((value) => {
      if (active) setDataURL(value);
    }).catch((reason: unknown) => {
      if (active) setError(reasonMessage(reason, "二维码生成失败"));
    });
    return () => { active = false; };
  }, [item?.uri]);

  const copy = async () => {
    if (!item?.uri) return;
    try {
      await copyText(item.uri);
      notify("节点分享链接已复制");
    } catch {
      setError("无法访问剪贴板，请手动选择分享链接");
    }
  };

  const titleText = overrideAddress ? "隧道二维码" : "节点二维码";
  const effectiveName = displayName || node.node_name;
  const effectiveProtocol = (protocolLabel || displayedNodeProtocol(node)).toUpperCase();

  return <Dialog title={titleText} description={`${effectiveName} · ${effectiveProtocol}`} onClose={onClose} medium>
    <div className="form-stack nw-node-qr">
      <IPVersionSlider
        value={ipVersion}
        onChange={setIpVersion}
        ipv4={addresses.ipv4}
        ipv6={addresses.ipv6}
      />
      <div className="nw-inline-note nw-qr-warning"><KeyRound size={17} /><span>二维码包含节点凭据，请勿转发或公开截图。</span></div>
      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}
      {!error ? <div className="nw-qr-canvas">
        {dataURL ? <img src={dataURL} alt={overrideAddress ? `${effectiveName} 隧道二维码` : `${effectiveName} 节点二维码`} width={320} height={320} /> : <Spinner label={loading ? "正在生成节点链接" : "正在本地生成二维码"} />}
      </div> : null}
      {item ? <div className="nw-qr-uri">
        <span><Badge tone="info" className="nw-protocol-badge" title={item.protocol.toUpperCase()}>{protocolBadgeText(item.protocol)}</Badge><strong>{item.node_name}</strong></span>
        <code aria-label="节点分享 URI" tabIndex={0}>{item.uri}</code>
        <IconButton label="复制节点分享链接" onClick={() => void copy()}><Copy size={17} /></IconButton>
      </div> : null}
      <div className="dialog-actions">
        <Button variant="secondary" onClick={onClose}>关闭</Button>
        {item ? <Button variant="secondary" onClick={() => void copy()}><Copy size={16} />复制链接</Button> : null}
        {dataURL ? <a className="button button-primary" href={dataURL} download={`${safeDownloadBasename(effectiveName)}.png`}><Download size={16} />下载 PNG</a> : null}
      </div>
    </div>
  </Dialog>;
}

export function TempSubscriptionDialog({ nodes, notify, onClose }: { nodes: WorkbenchNode[]; notify: NodesWorkbenchNotify; onClose: () => void }) {
  const [maxAccess, setMaxAccess] = useState("1");
  const [expireSeconds, setExpireSeconds] = useState("300");
  const [result, setResult] = useState<TempSubscriptionResponse | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const valid = useMemo(() => nodes.flatMap((node) => {
    try { const proxy = JSON.parse(node.clash_config || ""); return proxy && typeof proxy === "object" && !Array.isArray(proxy) ? [{ node, proxy }] : []; }
    catch { return []; }
  }), [nodes]);
  const generate = async () => {
    if (!valid.length) return setError("选中的节点没有可用 Clash 配置");
    setWorking(true); setError(""); setResult(null);
    try {
      const response = await api.post<TempSubscriptionResponse>("/api/admin/temp-subscription", { proxies: valid.map((item) => item.proxy), max_access: Number(maxAccess), expire_seconds: Number(expireSeconds) });
      setResult(response); notify("临时订阅已生成");
    } catch (reason) { setError(reasonMessage(reason, "临时订阅生成失败")); }
    finally { setWorking(false); }
  };
  const fullURL = result ? new URL(result.url, typeof window === "undefined" ? "https://your-panel.example" : window.location.origin).toString() : "";
  const copy = async () => {
    try { await copyText(fullURL); notify("临时订阅地址已复制"); }
    catch { setError("无法访问剪贴板，请手动选择订阅地址"); }
  };
  return <Dialog title="生成临时订阅" description={`已选择 ${nodes.length} 个节点，${valid.length} 个配置可用`} onClose={onClose}><div className="form-stack">
    {error ? <ErrorState message={error} /> : null}
    <div className="nw-temp-summary"><span><HardDriveDownload size={20} /><strong>{valid.length}</strong><small>可用节点</small></span><span><Clock3 size={20} /><strong>{Number(expireSeconds) / 60}</strong><small>有效分钟</small></span><span><Download size={20} /><strong>{maxAccess}</strong><small>最大访问</small></span></div>
    <div className="form-grid"><Field label="最大访问次数"><input type="number" min="1" max="100" value={maxAccess} onChange={(event) => { setMaxAccess(event.target.value); setResult(null); }} /></Field><Field label="有效时间"><select value={expireSeconds} onChange={(event) => { setExpireSeconds(event.target.value); setResult(null); }}><option value="60">1 分钟</option><option value="300">5 分钟</option><option value="600">10 分钟</option><option value="1800">30 分钟</option><option value="3600">1 小时</option></select></Field></div>
    <div className="nw-temp-node-list">{valid.map(({ node }) => <span key={node.id}><Badge tone="info" className="nw-protocol-badge" title={node.protocol.toUpperCase()}>{protocolBadgeText(node.protocol)}</Badge>{node.node_name}</span>)}</div>
    {nodes.length !== valid.length ? <div className="nw-inline-note"><ShieldCheck size={16} /><span>{nodes.length - valid.length} 个节点因配置无法解析而不会加入订阅</span></div> : null}
    {result ? <section className="nw-secret-panel"><div className="nw-secret-heading"><Link2 size={18} /><span><strong>临时订阅已生成</strong><small>到期 {formatDate(result.expire_at)} · 最多访问 {result.max_access} 次</small></span></div><Field label="订阅地址"><div className="nw-copy-field"><input readOnly value={fullURL} /><IconButton label="复制临时订阅地址" onClick={() => void copy()}><Copy size={16} /></IconButton></div></Field></section> : null}
    <div className="dialog-actions"><Button variant="secondary" onClick={onClose}>关闭</Button>{result ? <Button onClick={() => void generate()} disabled={working}><RefreshCw size={16} />重新生成</Button> : <Button onClick={() => void generate()} disabled={working || !valid.length}>{working ? <Spinner label="正在生成" /> : <><Link2 size={16} />生成订阅</>}</Button>}</div>
  </div></Dialog>;
}
