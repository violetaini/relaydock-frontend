export type ParsedOutboundURI = {
  protocol: string;
  remark: string;
  suggestedTag: string;
  fields: {
    address?: string;
    port?: string;
    id?: string;
    email?: string;
    password?: string;
    method?: string;
    encryption?: string;
    flow?: string;
    network?: string;
    security?: string;
    serverName?: string;
    fingerprint?: string;
    publicKey?: string;
    shortId?: string;
    spiderX?: string;
    path?: string;
    host?: string;
    serviceName?: string;
    xhttpMode?: string;
    socksUser?: string;
    socksPassword?: string;
    chitandaTransport?: string;
    chitandaServerID?: string;
    chitandaPath?: string;
    tsubasaLook?: string;
    tsubasaLookName?: string;
    tsubasaFEC?: boolean;
    tsubasaHARQ?: boolean;
  };
};

export type ParseOutboundURIResult =
  | { ok: true; value: ParsedOutboundURI }
  | { ok: false; error: string };

const SUPPORTED_SCHEMES = "tsubasa://、chitanda://、vless://、vmess://、trojan://、ss://、socks5://、http://";

function safeDecode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function decodeBase64UTF8(raw: string): string {
  const normalized = raw.trim().replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), "=");
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

function parsePort(raw: string): string | null {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65535) return null;
  return String(value);
}

function buildSuggestedTag(protocol: string, remark: string, host: string, port: string): string {
  const cleanRemark = remark
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (cleanRemark) {
    const trimmed = cleanRemark
      .replace(new RegExp(`(^|-)${protocol}(?=-|$)`, "g"), "$1")
      .replace(/-+/g, "-")
      .replace(/^-+|-+$/g, "");
    const core = (trimmed || cleanRemark).slice(0, 48).replace(/-+$/g, "");
    if (core) return `${protocol}-${core}`;
  }
  const cleanHost = host.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32);
  return `${protocol}-${cleanHost || "node"}-${port}`;
}

function splitHostPort(rawHostPort: string): { host: string; port: string } | null {
  const value = rawHostPort.trim();
  if (!value) return null;
  if (value.startsWith("[")) {
    const close = value.indexOf("]");
    if (close < 0) return null;
    const host = value.slice(1, close);
    if (value[close + 1] !== ":") return null;
    const port = parsePort(value.slice(close + 2));
    if (!host || !port) return null;
    return { host, port };
  }
  const colon = value.lastIndexOf(":");
  if (colon <= 0) return null;
  const host = value.slice(0, colon);
  const port = parsePort(value.slice(colon + 1));
  if (!host || !port) return null;
  return { host, port };
}

function splitManualURI(raw: string): {
  scheme: string;
  userinfo: string;
  host: string;
  port: string;
  query: URLSearchParams;
  remark: string;
} | null {
  const match = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/([^?#]*)(?:\?([^#]*))?(?:#(.*))?$/.exec(raw);
  if (!match) return null;
  const scheme = match[1].toLowerCase();
  const authorityAndPath = match[2];
  const query = new URLSearchParams(match[3] ?? "");
  const remark = safeDecode(match[4] ?? "").trim();

  const slashIdx = authorityAndPath.indexOf("/");
  const authority = slashIdx >= 0 ? authorityAndPath.slice(0, slashIdx) : authorityAndPath;
  const atIdx = authority.lastIndexOf("@");
  const userinfo = atIdx >= 0 ? authority.slice(0, atIdx) : "";
  const hostPort = splitHostPort(atIdx >= 0 ? authority.slice(atIdx + 1) : authority);
  if (!hostPort) return null;
  return { scheme, userinfo, host: hostPort.host, port: hostPort.port, query, remark };
}

function normalizeNetwork(raw: string): string {
  const value = raw.trim().toLowerCase();
  if (!value || value === "raw") return "tcp";
  if (value === "splithttp") return "xhttp";
  if (["tcp", "ws", "grpc", "httpupgrade", "xhttp", "kcp"].includes(value)) return value;
  return "tcp";
}

function normalizeSecurity(raw: string): string {
  const value = raw.trim().toLowerCase();
  if (value === "tls" || value === "xtls") return "tls";
  if (value === "reality") return "reality";
  return "none";
}

export function parseOutboundShareURI(input: string): ParseOutboundURIResult {
  const raw = input.trim();
  if (!raw) {
    return { ok: false, error: "请先粘贴节点分享链接" };
  }
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//.exec(raw);
  if (!schemeMatch) {
    return { ok: false, error: `无效链接格式，支持 ${SUPPORTED_SCHEMES}` };
  }
  const scheme = schemeMatch[1].toLowerCase();

  if (scheme === "vmess") {
    const rest = raw.slice("vmess://".length);
    const hashIdx = rest.indexOf("#");
    const encoded = hashIdx >= 0 ? rest.slice(0, hashIdx) : rest;
    const hashRemark = hashIdx >= 0 ? safeDecode(rest.slice(hashIdx + 1)).trim() : "";
    try {
      const json = JSON.parse(decodeBase64UTF8(encoded)) as Record<string, unknown>;
      const address = String(json.add ?? "").trim();
      const port = parsePort(String(json.port ?? ""));
      const id = String(json.id ?? "").trim();
      if (!address || !port || !id) {
        return { ok: false, error: "VMess 链接缺少有效的地址、端口或 UUID" };
      }
      const remark = String(json.ps ?? hashRemark ?? "").trim();
      const network = normalizeNetwork(String(json.net ?? "tcp"));
      const security = normalizeSecurity(String(json.tls ?? "none"));
      return {
        ok: true,
        value: {
          protocol: "vmess",
          remark,
          suggestedTag: buildSuggestedTag("vmess", remark, address, port),
          fields: {
            address,
            port,
            id,
            encryption: String(json.scy ?? "auto").trim() || "auto",
            network,
            security,
            serverName: String(json.sni ?? "").trim(),
            fingerprint: String(json.fp ?? "chrome").trim() || "chrome",
            host: String(json.host ?? "").trim(),
            path: String(json.path ?? "/").trim() || "/",
            serviceName: network === "grpc" ? String(json.path ?? "grpc").trim() : "grpc",
          },
        },
      };
    } catch {
      return { ok: false, error: "无法解析 VMess Base64 JSON 链接" };
    }
  }

  if (scheme === "ss") {
    const rest = raw.slice("ss://".length);
    const hashIdx = rest.indexOf("#");
    const withoutHash = hashIdx >= 0 ? rest.slice(0, hashIdx) : rest;
    const remark = hashIdx >= 0 ? safeDecode(rest.slice(hashIdx + 1)).trim() : "";
    const queryIdx = withoutHash.indexOf("?");
    const main = queryIdx >= 0 ? withoutHash.slice(0, queryIdx) : withoutHash;

    let method = "";
    let password = "";
    let hostPort: { host: string; port: string } | null = null;
    const atIdx = main.lastIndexOf("@");
    if (atIdx >= 0) {
      const credRaw = safeDecode(main.slice(0, atIdx));
      hostPort = splitHostPort(main.slice(atIdx + 1));
      const colonIdx = credRaw.indexOf(":");
      if (colonIdx > 0) {
        method = credRaw.slice(0, colonIdx);
        password = credRaw.slice(colonIdx + 1);
      } else {
        try {
          const decoded = decodeBase64UTF8(credRaw);
          const sep = decoded.indexOf(":");
          if (sep > 0) {
            method = decoded.slice(0, sep);
            password = decoded.slice(sep + 1);
          }
        } catch {
          return { ok: false, error: "Shadowsocks 链接凭据解析失败" };
        }
      }
    } else {
      try {
        const decoded = decodeBase64UTF8(main);
        const dAt = decoded.lastIndexOf("@");
        if (dAt < 0) return { ok: false, error: "Shadowsocks 链接缺少服务器地址" };
        const cred = decoded.slice(0, dAt);
        const sep = cred.indexOf(":");
        if (sep > 0) {
          method = cred.slice(0, sep);
          password = cred.slice(sep + 1);
        }
        hostPort = splitHostPort(decoded.slice(dAt + 1));
      } catch {
        return { ok: false, error: "无法解析 Shadowsocks 链接" };
      }
    }

    if (!hostPort || !method || !password) {
      return { ok: false, error: "Shadowsocks 链接缺少有效的加密方法、密码或地址端口" };
    }
    return {
      ok: true,
      value: {
        protocol: "shadowsocks",
        remark,
        suggestedTag: buildSuggestedTag("shadowsocks", remark, hostPort.host, hostPort.port),
        fields: {
          address: hostPort.host,
          port: hostPort.port,
          method: method.trim(),
          password,
          network: "tcp",
          security: "none",
        },
      },
    };
  }

  const parsed = splitManualURI(raw);
  if (!parsed) {
    return { ok: false, error: "链接格式错误，请确认包含有效的地址与端口" };
  }
  const { host: address, port, query, remark } = parsed;

  if (scheme === "tsubasa") {
    const password = safeDecode(parsed.userinfo);
    if (!password) {
      return { ok: false, error: "Tsubasa 链接缺少密码" };
    }
    const look = (query.get("look") ?? "").trim().toLowerCase();
    const sni = (query.get("sni") ?? "").trim();
    return {
      ok: true,
      value: {
        protocol: "tsubasa",
        remark,
        suggestedTag: buildSuggestedTag("tsubasa", remark, address, port),
        fields: {
          address,
          port,
          password,
          tsubasaLook: look,
          tsubasaLookName: sni,
          tsubasaFEC: true,
          tsubasaHARQ: true,
        },
      },
    };
  }

  if (scheme === "chitanda") {
    const psk = safeDecode(parsed.userinfo);
    if (!psk) {
      return { ok: false, error: "Chitanda 链接缺少 PSK" };
    }
    const transport = (query.get("transport") ?? "").trim().toLowerCase();
    const serverID = (query.get("server-id") ?? query.get("server_id") ?? "").trim();
    const path = (query.get("path") ?? "").trim();
    return {
      ok: true,
      value: {
        protocol: "chitanda",
        remark,
        suggestedTag: buildSuggestedTag("chitanda", remark, address, port),
        fields: {
          address,
          port,
          password: psk,
          chitandaTransport: transport,
          chitandaServerID: serverID,
          chitandaPath: path,
        },
      },
    };
  }

  if (scheme === "vless") {
    const id = safeDecode(parsed.userinfo).trim();
    if (!id) {
      return { ok: false, error: "VLESS 链接缺少 UUID" };
    }
    const network = normalizeNetwork(query.get("type") ?? "tcp");
    const security = normalizeSecurity(query.get("security") ?? "none");
    return {
      ok: true,
      value: {
        protocol: "vless",
        remark,
        suggestedTag: buildSuggestedTag("vless", remark, address, port),
        fields: {
          address,
          port,
          id,
          encryption: (query.get("encryption") ?? "none").trim() || "none",
          flow: (query.get("flow") ?? "").trim(),
          network,
          security,
          serverName: (query.get("sni") ?? "").trim(),
          fingerprint: (query.get("fp") ?? "chrome").trim() || "chrome",
          publicKey: (query.get("pbk") ?? "").trim(),
          shortId: (query.get("sid") ?? "").trim(),
          spiderX: (query.get("spx") ?? "/").trim() || "/",
          path: (query.get("path") ?? "/").trim() || "/",
          host: (query.get("host") ?? "").trim(),
          serviceName: (query.get("serviceName") ?? "grpc").trim() || "grpc",
          xhttpMode: (query.get("mode") ?? "auto").trim() || "auto",
        },
      },
    };
  }

  if (scheme === "trojan") {
    const password = safeDecode(parsed.userinfo);
    if (!password) {
      return { ok: false, error: "Trojan 链接缺少密码" };
    }
    const network = normalizeNetwork(query.get("type") ?? "tcp");
    const security = normalizeSecurity(query.get("security") ?? "tls");
    return {
      ok: true,
      value: {
        protocol: "trojan",
        remark,
        suggestedTag: buildSuggestedTag("trojan", remark, address, port),
        fields: {
          address,
          port,
          password,
          network,
          security,
          serverName: (query.get("sni") ?? "").trim(),
          fingerprint: (query.get("fp") ?? "chrome").trim() || "chrome",
          publicKey: (query.get("pbk") ?? "").trim(),
          shortId: (query.get("sid") ?? "").trim(),
          spiderX: (query.get("spx") ?? "/").trim() || "/",
          path: (query.get("path") ?? "/").trim() || "/",
          host: (query.get("host") ?? "").trim(),
          serviceName: (query.get("serviceName") ?? "grpc").trim() || "grpc",
        },
      },
    };
  }

  if (scheme === "socks" || scheme === "socks5" || scheme === "http" || scheme === "https") {
    const protocol = scheme === "http" || scheme === "https" ? "http" : "socks";
    let socksUser = "";
    let socksPassword = "";
    if (parsed.userinfo) {
      const sep = parsed.userinfo.indexOf(":");
      if (sep >= 0) {
        socksUser = safeDecode(parsed.userinfo.slice(0, sep));
        socksPassword = safeDecode(parsed.userinfo.slice(sep + 1));
      } else {
        socksUser = safeDecode(parsed.userinfo);
      }
    }
    return {
      ok: true,
      value: {
        protocol,
        remark,
        suggestedTag: buildSuggestedTag(protocol, remark, address, port),
        fields: {
          address,
          port,
          socksUser,
          socksPassword,
          network: "tcp",
          security: scheme === "https" ? "tls" : "none",
        },
      },
    };
  }

  return { ok: false, error: `暂不支持 ${scheme}:// 链接，当前支持 ${SUPPORTED_SCHEMES}` };
}
