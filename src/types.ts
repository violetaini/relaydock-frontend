export type Theme = "light" | "dark";

export type NginxMode = "managed" | "reuse_existing";

export function isPortableServer(server?: Pick<RemoteServer, "install_platform"> | null): boolean {
  return server?.install_platform === "windows" || server?.install_platform === "openwrt";
}

export interface Session {
  token: string;
  expires_at: string;
  username: string;
  email: string;
  nickname: string;
  avatar_url: string;
  role: string;
  is_admin: boolean;
}

export interface Profile {
  username: string;
  email: string;
  nickname: string;
  avatar_url: string;
  role: string;
  is_admin: boolean;
}

export interface RemoteServer {
  id: number;
  name: string;
  status: string;
  last_heartbeat?: string;
  ip_address?: string;
  ip_address_v6?: string;
  ipv6_enabled: boolean;
  domain?: string;
  connection_mode: string;
  listen_port?: number;
  install_platform?: "linux" | "windows" | "openwrt";
  current_upload_speed: number;
  current_download_speed: number;
  xray_running: boolean;
  xray_version?: string;
  xray_mode: string;
  nginx_mode?: NginxMode;
  steal_mode?: string;
  site_type?: string;
  site_value?: string;
  traffic_limit: number;
  traffic_used: number;
  traffic_stats_mode: string;
  traffic_source: string;
  country_code?: string;
  cpu_pct?: number;
  loadavg?: string;
  mem_used?: number;
  mem_total?: number;
  disk_used?: number;
  disk_total?: number;
  ws_connected: boolean;
  fallback_to_pull?: boolean;
  encrypted: boolean;
  agent_uninstall_v2?: boolean;
  warp_installed?: boolean;
  auto_update_agent?: boolean;
  is_federated?: boolean;
  federation_prefix?: string;
  price?: number;
  currency?: string;
  billing_cycle?: number;
  expired_at?: string;
  auto_renewal?: boolean;
  inbounds: Array<{
    tag: string;
    protocol: string;
    port: number;
    uplink: number;
    downlink: number;
  }>;
}

export interface NodeItem {
  id: number;
  node_name: string;
  protocol: string;
  raw_url: string;
  clash_config: string;
  parsed_config: string;
  managed_multi_user?: boolean;
  direct_grant_eligible?: boolean;
  package_eligible?: boolean;
  enabled: boolean;
  tag: string;
  tags?: string[];
  original_server: string;
  inbound_tag: string;
  node_type: string;
  routed_owner?: string;
  created_by?: string;
  relay_orig_server?: string;
  relay_orig_port?: number;
  updated_at: string;
}

export interface UserItem {
  username: string;
  email: string;
  nickname: string;
  role: string;
  is_active: boolean;
  remark: string;
  package_id?: number;
  package_name?: string;
  authorization_mode?: "package" | "custom";
  traffic_used: number;
  traffic_limit: number;
  traffic_limit_gb?: number;
  traffic_limit_override_gb?: number | null;
  is_over_limit: boolean;
  speed_limit_mbps: number;
  device_limit: number;
  package_end_date?: string;
  is_reset?: boolean;
  reset_day?: number;
  node_traffic_reset_period?: NodeTrafficResetPeriod;
}

import type { OutboundPolicy } from "./node-outbound-policy";

export interface PackageOutboundRule {
  id: string;
  name?: string;
  policy: OutboundPolicy;
  scope_mode: "all" | "selected";
  node_ids?: number[];
  server_ids?: number[];
}

export type NodeTrafficResetPeriod = "monthly" | "quarterly" | "yearly";

export interface PackageItem {
  id: number;
  name: string;
  description: string;
  traffic_limit_gb: number;
  node_module_traffic_limit_gb?: number;
  server_module_traffic_limit_gb?: number;
  forwarding_module_traffic_limit_gb?: number;
  subscribe_module_traffic_limit_gb?: number;
  cycle_days: number;
  is_reset: boolean;
  reset_day: number;
  node_traffic_reset_period?: NodeTrafficResetPeriod;
  nodes: number[];
  subscribe_file_ids?: number[];
  subscribe_multipliers?: Record<string, number>;
  subscribe_traffic_limits?: Record<string, number>;
  subscribe_speed_limits?: Record<string, number>;
  subscribe_device_limits?: Record<string, number>;
  server_grants?: PackageServerGrant[];
  forwarding_grants?: PackageForwardingGrant[];
  speed_limit_mbps: number;
  device_limit: number;
  short_code: string;
  traffic_mode: string;
  node_multipliers?: Record<string, number>;
  node_traffic_limits?: Record<string, number>;
  node_speed_limits?: Record<string, number>;
  node_device_limits?: Record<string, number>;
  auto_speed_rules?: AutoSpeedLimitRule[];
  template_filename?: string;
  block_cn_ip?: boolean;
  outbound_policy?: OutboundPolicy;
  outbound_scope_mode?: "all" | "selected";
  outbound_node_ids?: number[];
  outbound_server_ids?: number[];
  outbound_policies?: PackageOutboundRule[];
  created_at?: string;
  updated_at?: string;
}

export interface PackageServerGrant {
  server_id: number;
  max_active_nodes: number;
  speed_limit_mbps: number;
  connection_limit: number;
  traffic_limit_bytes: number;
  billing_mode: "download" | "both";
  reset_policy: "none" | "monthly";
  reset_day: number;
  allowed_protocols: string[];
  allowed_protocol_profiles: string[];
}

export type ForwardingBillingMode = "both" | "upload" | "download";

export interface PackageForwardingGrant {
  tunnel_id: number;
  max_active_forwards: number;
  per_forward_speed_mbps: number;
  per_forward_connection_limit: number;
  traffic_limit_bytes: number;
  billing_mode_override?: ForwardingBillingMode | null;
}

export interface AutoSpeedLimitRule {
  type: "sustained" | "burst" | string;
  threshold_mbps: number;
  sustained_seconds: number;
  window_seconds: number;
  burst_count: number;
  limit_mbps: number;
  limit_duration: number;
}

export interface TrafficSummary {
  metrics: {
    total_limit_gb: number;
    total_used_gb: number;
    total_remaining_gb: number;
    usage_percentage: number;
    unlimited_used_gb: number;
  };
  history: Array<{ date: string; used_gb: number }> | null;
}

export interface ServerListResponse {
  success: boolean;
  message?: string;
  servers?: RemoteServer[];
  recycle_bin_count?: number;
}

export interface RecycledRemoteServer extends RemoteServer {
  traffic_used: number;
  nodes_count: number;
  inbounds_count: number;
  has_xray_snapshot: boolean;
  deleted_at?: string;
  purge_after?: string;
  delete_reason?: string;
}

export interface RecycledServersResponse {
  success: boolean;
  message?: string;
  servers?: RecycledRemoteServer[];
  retention_days?: number;
}

export interface NodeListResponse {
  nodes: NodeItem[];
}

export interface RealtimeMessage {
  type: string;
  servers?: RemoteServer[];
  serverId?: number;
  services?: {
    success?: boolean;
    xray?: { installed: boolean; running: boolean; version?: string };
    nginx?: { installed: boolean; running: boolean; version?: string };
  };
  userConnections?: Record<string, number>;
  trafficSummary?: TrafficSummary;
}

export interface SharedServerToken {
  id: number;
  server_id: number;
  label: string;
  created_at: string;
  revoked_at?: string;
}

export interface SpeedTester {
  id: number;
  name: string;
  created_by: string;
  last_seen?: string;
  created_at: string;
  online: boolean;
}

export interface SpeedTestResult {
  id: number;
  node_id: number;
  node_name: string;
  source: "master_local" | "home_tester";
  down_mbps: number;
  latency_ms: number;
  test_bytes: number;
  status: "running" | "ok" | "failed";
  error?: string;
  egress_ip?: string;
  tested_by: string;
  created_at: string;
}
