import * as yaml from "js-yaml";

const PRIORITY_KEYS = [
  "name",
  "type",
  "server",
  "port",
  "uuid",
  "alterId",
  "cipher",
  "password",
  "psk",
  "udp",
  "tls",
  "flow",
  "servername",
  "sni",
  "skip-cert-verify",
  "alpn",
  "client-fingerprint",
  "fingerprint",
  "network",
  "reality-opts",
  "ws-opts",
  "grpc-opts",
  "h2-opts",
  "http-opts",
  "plugin",
  "plugin-opts",
] as const;

const STRING_FIELDS = new Set([
  "name",
  "type",
  "server",
  "uuid",
  "cipher",
  "password",
  "psk",
  "flow",
  "servername",
  "sni",
  "client-fingerprint",
  "fingerprint",
  "network",
  "plugin",
]);

const OMIT_TCP_NETWORK_TYPES = new Set([
  "",
  "vmess",
  "vless",
  "trojan",
  "ss",
  "ssr",
  "anytls",
  "snell",
]);

const INTERNAL_KEYS = new Set(["x-relaydock-managed-users", "x-arcway-managed-users"]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function normalizeClashProxyObject(raw: Record<string, unknown>): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  const proxyType = String(raw.type ?? "").trim().toLowerCase();

  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined || INTERNAL_KEYS.has(key)) {
      continue;
    }
    if (
      key === "network" &&
      typeof value === "string" &&
      value.trim().toLowerCase() === "tcp" &&
      OMIT_TCP_NETWORK_TYPES.has(proxyType)
    ) {
      continue;
    }

    if (STRING_FIELDS.has(key) && (typeof value === "number" || typeof value === "boolean")) {
      cleaned[key] = String(value);
      continue;
    }

    if ((key === "port" || key === "alterId") && typeof value === "string" && value.trim() !== "") {
      const num = Number(value);
      if (Number.isFinite(num)) {
        cleaned[key] = num;
        continue;
      }
    }

    if (key === "reality-opts" && isPlainRecord(value)) {
      const realityOpts: Record<string, unknown> = { ...value };
      if (realityOpts["public-key"] !== undefined && realityOpts["public-key"] !== null) {
        realityOpts["public-key"] = String(realityOpts["public-key"]);
      }
      if (realityOpts["short-id"] !== undefined && realityOpts["short-id"] !== null) {
        realityOpts["short-id"] = String(realityOpts["short-id"]);
      }
      cleaned[key] = realityOpts;
      continue;
    }

    cleaned[key] = value;
  }

  const ordered: Record<string, unknown> = {};
  for (const key of PRIORITY_KEYS) {
    if (Object.prototype.hasOwnProperty.call(cleaned, key)) {
      ordered[key] = cleaned[key];
    }
  }
  for (const key of Object.keys(cleaned).sort()) {
    if (!Object.prototype.hasOwnProperty.call(ordered, key)) {
      ordered[key] = cleaned[key];
    }
  }
  return ordered;
}

export function parseClashProxyInput(rawText: string): Record<string, unknown> {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error("Clash 配置不能为空");
  }

  let parsed: unknown;
  try {
    parsed = yaml.load(trimmed, { schema: yaml.CORE_SCHEMA });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`Clash 配置解析失败：${detail}`);
  }

  let candidate: unknown = parsed;
  if (isPlainRecord(parsed) && Array.isArray(parsed.proxies)) {
    if (parsed.proxies.length === 0) {
      throw new Error("proxies 列表不能为空");
    }
    candidate = parsed.proxies[0];
  } else if (Array.isArray(parsed)) {
    if (parsed.length === 0) {
      throw new Error("节点配置列表不能为空");
    }
    candidate = parsed[0];
  }

  if (!isPlainRecord(candidate)) {
    throw new Error("Clash 配置必须是有效的节点对象或 proxies 列表");
  }

  return normalizeClashProxyObject(candidate);
}

function coerceToProxyRecord(input: unknown): Record<string, unknown> {
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (!trimmed) {
      return {};
    }
    try {
      return parseClashProxyInput(trimmed);
    } catch {
      return {};
    }
  }
  if (isPlainRecord(input)) {
    return normalizeClashProxyObject(input);
  }
  return {};
}

const ALWAYS_QUOTED_FIELDS = new Set(["psk", "password"]);

function needsQuoting(value: string): boolean {
  if (value === "") return true;
  // 数字/布尔/null 外观、首尾空白、flow 特殊字符、冒号+空格、注释符等需引用
  if (/^\s|\s$/.test(value)) return true;
  if (/^(true|false|null|~|[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?|0x[0-9a-fA-F]+|0o[0-7]+)$/i.test(value)) return true;
  if (/[,{}[\]#&*!|>'"%@`]/.test(value)) return true;
  if (/^[-?:](\s|$)/.test(value)) return true;
  if (/:\s|\s#/.test(value)) return true;
  if (/[\u0000-\u001f\u007f]/.test(value)) return true;
  return false;
}

function formatFlowValue(key: string, value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "boolean" || typeof value === "number") return String(value);
  if (typeof value === "string") {
    return ALWAYS_QUOTED_FIELDS.has(key) || needsQuoting(value)
      ? JSON.stringify(value)
      : value;
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => formatFlowValue("", item)).join(", ")}]`;
  }
  if (isPlainRecord(value)) {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => `${k}: ${formatFlowValue(k, v)}`);
    return `{${entries.join(", ")}}`;
  }
  return JSON.stringify(String(value));
}

export type ClashYAMLStyle = "block" | "flow";

export const CLASH_YAML_STYLE_STORAGE_KEY = "relaydock-clash-yaml-style";

export function readClashYAMLStyle(): ClashYAMLStyle {
  try {
    return localStorage.getItem(CLASH_YAML_STYLE_STORAGE_KEY) === "flow" ? "flow" : "block";
  } catch {
    return "block";
  }
}

export function saveClashYAMLStyle(style: ClashYAMLStyle): void {
  try {
    localStorage.setItem(CLASH_YAML_STYLE_STORAGE_KEY, style);
  } catch {
    // 隐私模式等场景下忽略,仅本次会话生效
  }
}

export function formatProxyToClashYAML(input: unknown, style: ClashYAMLStyle = "block"): string {
  const proxy = coerceToProxyRecord(input);
  if (Object.keys(proxy).length === 0) {
    return "proxies: []\n";
  }
  if (style === "block") {
    return yaml.dump(
      { proxies: [proxy] },
      {
        schema: yaml.CORE_SCHEMA,
        indent: 2,
        lineWidth: -1,
        noRefs: true,
      },
    );
  }
  const entries = Object.entries(proxy)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}: ${formatFlowValue(k, v)}`);
  return `proxies:\n  - {${entries.join(", ")}}\n`;
}

export function formatProxyToClashJSON(input: unknown): string {
  const proxy = coerceToProxyRecord(input);
  return JSON.stringify(proxy, null, 2);
}
