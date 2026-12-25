import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, KeyRound, RefreshCw, ShieldAlert } from "lucide-react";
import { api } from "./api";
import { Badge, Button, ErrorState, Field, IconButton, Spinner } from "./ui";

type RawInbound = Record<string, unknown>;

type X25519Response = {
  success?: boolean;
  privateKey?: string;
  publicKey?: string;
  error?: string;
  message?: string;
};

type VlessEncryptionResponse = {
  success?: boolean;
  decryptionConfig?: string;
  encryption?: string;
  error?: string;
  message?: string;
};

type InboundListResponse = {
  success?: boolean;
  inbounds?: RawInbound[];
  error?: string;
  message?: string;
};

type InboundActionResponse = {
  success?: boolean;
  error?: string;
  message?: string;
};

const CHITANDA_TRANSPORTS = ["stream", "h1", "h2", "h3", "auto"];
const VLESS_FLOWS = ["", "xtls-rprx-vision", "xtls-rprx-vision-udp443"];
const OUTBOUND_NETWORKS = ["tcp", "ws", "grpc", "httpupgrade", "xhttp"];
const SS_CIPHERS = [
  "2022-blake3-aes-128-gcm",
  "2022-blake3-aes-256-gcm",
  "2022-blake3-chacha20-poly1305",
  "aes-128-gcm",
  "aes-256-gcm",
  "chacha20-ietf-poly1305",
];

function stripInternalKeys(inbound: RawInbound): RawInbound {
  return Object.fromEntries(Object.entries(inbound).filter(([key]) => !key.startsWith("_")));
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? { ...(value as Record<string, unknown>) }
    : {};
}

function asArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.map((item) => asObject(item))
    : [];
}

function randomBase64(byteLen: number): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function randomHex(byteLen: number): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function randomUUID(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const h = randomHex(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function isIPv6Host(host: string): boolean {
  const clean = host.trim();
  return clean.includes(":") && !clean.startsWith("http");
}

function messageFrom(reason: unknown, fallback: string): string {
  if (reason instanceof Error && reason.message.trim()) return reason.message.trim();
  return fallback;
}

export function ManagedInboundEditor({
  serverId,
  serverName,
  inboundTag,
  ipVersionHint,
  relayServer,
  relayPort,
  onSaved,
  onCancel,
}: {
  serverId: number;
  serverName: string;
  inboundTag: string;
  ipVersionHint?: "v4" | "v6" | "both";
  relayServer?: string;
  relayPort?: number;
  onSaved: (message: string) => void | Promise<void>;
  onCancel: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [keyBusy, setKeyBusy] = useState<"" | "reality" | "vless-enc">("");
  const [error, setError] = useState("");
  const [baseInbound, setBaseInbound] = useState<RawInbound | null>(null);
  const [jsonDraft, setJsonDraft] = useState("");
  const [jsonDirty, setJsonDirty] = useState(false);
  const [selectedClientIdx, setSelectedClientIdx] = useState(0);

  // Common editable fields
  const [port, setPort] = useState("");
  // Chitanda
  const [chitandaTransport, setChitandaTransport] = useState("h2");
  const [chitandaServerID, setChitandaServerID] = useState("");
  const [chitandaPath, setChitandaPath] = useState("");
  const [chitandaStrictSNI, setChitandaStrictSNI] = useState("");
  const [chitandaFallback, setChitandaFallback] = useState("");
  const [chitandaCertFile, setChitandaCertFile] = useState("");
  const [chitandaKeyFile, setChitandaKeyFile] = useState("");
  const [chitandaPSK, setChitandaPSK] = useState("");
  const [chitandaUsers, setChitandaUsers] = useState<Record<string, unknown>[]>([]);
  const [chitandaQUICCC, setChitandaQUICCC] = useState("bbr");
  const [chitandaFECMode, setChitandaFECMode] = useState("");
  const [chitandaHARQ, setChitandaHARQ] = useState(false);
  const [chitandaCalibrate, setChitandaCalibrate] = useState(false);
  const [chitandaQUICLook, setChitandaQUICLook] = useState(false);
  const [chitandaLookTarget, setChitandaLookTarget] = useState("");
  const [chitandaCipher, setChitandaCipher] = useState("");
  const [selectedUserIdx, setSelectedUserIdx] = useState(0);
  // Tsubasa
  const [tsubasaLook, setTsubasaLook] = useState("quic");
  const [tsubasaLookTarget, setTsubasaLookTarget] = useState("");
  const [tsubasaFEC, setTsubasaFEC] = useState(true);
  const [tsubasaHARQ, setTsubasaHARQ] = useState(true);
  const [tsubasaPassword, setTsubasaPassword] = useState("");
  const [tsubasaUsers, setTsubasaUsers] = useState<Record<string, unknown>[]>([]);
  // VLESS / VMess / Trojan
  const [clients, setClients] = useState<Record<string, unknown>[]>([]);
  const [flow, setFlow] = useState("");
  const [network, setNetwork] = useState("tcp");
  const [security, setSecurity] = useState("none");
  const [wsPath, setWsPath] = useState("");
  const [wsHost, setWsHost] = useState("");
  const [grpcService, setGrpcService] = useState("");
  const [sni, setSni] = useState("");
  const [realityPrivateKey, setRealityPrivateKey] = useState("");
  const [realityPublicKey, setRealityPublicKey] = useState("");
  const [realityDest, setRealityDest] = useState("");
  const [realityServerNames, setRealityServerNames] = useState("");
  const [realityShortIds, setRealityShortIds] = useState("");
  const [vlessDecryption, setVlessDecryption] = useState("");
  const [vlessEncryption, setVlessEncryption] = useState("");
  // Shadowsocks
  const [ssMethod, setSSMethod] = useState("aes-256-gcm");
  const [ssPassword, setSSPassword] = useState("");

  const protocol = useMemo(
    () => (typeof baseInbound?.protocol === "string" ? baseInbound.protocol.trim().toLowerCase() : ""),
    [baseInbound],
  );

  const hydrateFromInbound = useCallback((raw: RawInbound) => {
    const clean = stripInternalKeys(raw);
    const settings = asObject(clean.settings);
    const stream = asObject(clean.streamSettings);
    const reality = asObject(stream.realitySettings);
    const tls = asObject(stream.tlsSettings);
    const ws = asObject(stream.wsSettings);
    const xhttp = asObject(stream.xhttpSettings);
    const httpupgrade = asObject(stream.httpupgradeSettings);
    const grpc = asObject(stream.grpcSettings);
    const proto = typeof clean.protocol === "string" ? clean.protocol.trim().toLowerCase() : "";

    setBaseInbound(clean);
    setJsonDraft(JSON.stringify(clean, null, 2));
    setJsonDirty(false);
    setPort(clean.port != null ? String(clean.port) : "");

    if (proto === "chitanda") {
      setChitandaTransport(typeof settings.transport === "string" && settings.transport.trim() ? settings.transport.trim() : "h2");
      setChitandaServerID(typeof settings.server_id === "string" ? settings.server_id : "");
      setChitandaPath(typeof settings.path === "string" ? settings.path : "");
      setChitandaStrictSNI(typeof settings.strict_sni === "string" ? settings.strict_sni : "");
      setChitandaFallback(typeof settings.fallback === "string" ? settings.fallback : "");
      setChitandaCertFile(typeof settings.cert_file === "string" ? settings.cert_file : "");
      setChitandaKeyFile(typeof settings.key_file === "string" ? settings.key_file : "");
      const users = asArray(settings.users);
      setChitandaUsers(users);
      setSelectedUserIdx(0);
      setChitandaPSK(typeof settings.psk === "string" ? settings.psk : "");
      setChitandaQUICCC(typeof settings.quic_cc === "string" && settings.quic_cc.trim() ? settings.quic_cc.trim() : "bbr");
      setChitandaFECMode(typeof settings.fec_mode === "string" ? settings.fec_mode.trim() : typeof settings.fec === "string" ? settings.fec.trim() : "");
      setChitandaHARQ(settings.harq === true);
      setChitandaCalibrate(settings.calibrate === true);
      setChitandaQUICLook(settings.quic_look === true);
      setChitandaLookTarget(typeof settings.look_target === "string" ? settings.look_target : "");
      setChitandaCipher(typeof settings.cipher === "string" ? settings.cipher : "");
    }
    if (proto === "tsubasa") {
      setTsubasaLook(typeof settings.look === "string" ? settings.look.trim().toLowerCase() : "");
      setTsubasaLookTarget(typeof settings.look_target === "string" ? settings.look_target : "");
      setTsubasaFEC(settings.fec !== false);
      setTsubasaHARQ(settings.harq !== false);
      const users = asArray(settings.users);
      setTsubasaUsers(users);
      setSelectedUserIdx(0);
      setTsubasaPassword(typeof settings.password === "string" ? settings.password : "");
    }

    const rawClients = asArray(settings.clients);
    setClients(rawClients);
    setSelectedClientIdx(0);
    if (rawClients.length > 0 && typeof rawClients[0].flow === "string") {
      setFlow(rawClients[0].flow);
    } else {
      setFlow("");
    }

    setNetwork(typeof stream.network === "string" && stream.network.trim() ? stream.network.trim().toLowerCase() : "tcp");
    setSecurity(typeof stream.security === "string" && stream.security.trim() ? stream.security.trim().toLowerCase() : "none");
    setWsPath(
      typeof ws.path === "string"
        ? ws.path
        : typeof xhttp.path === "string"
          ? xhttp.path
          : typeof httpupgrade.path === "string"
            ? httpupgrade.path
            : "",
    );
    const wsHeaders = asObject(ws.headers);
    setWsHost(
      typeof wsHeaders.Host === "string"
        ? wsHeaders.Host
        : typeof xhttp.host === "string"
          ? xhttp.host
          : typeof httpupgrade.host === "string"
            ? httpupgrade.host
            : "",
    );
    setGrpcService(typeof grpc.serviceName === "string" ? grpc.serviceName : "");
    setSni(typeof tls.serverName === "string" ? tls.serverName : "");

    setRealityPrivateKey(typeof reality.privateKey === "string" ? reality.privateKey : "");
    setRealityPublicKey(typeof reality.publicKey === "string" ? reality.publicKey : "");
    setRealityDest(typeof reality.dest === "string" ? reality.dest : typeof reality.target === "string" ? reality.target : "");
    setRealityServerNames(
      Array.isArray(reality.serverNames)
        ? reality.serverNames.map((v) => String(v)).join(", ")
        : typeof reality.serverName === "string"
          ? reality.serverName
          : "",
    );
    setRealityShortIds(
      Array.isArray(reality.shortIds)
        ? reality.shortIds.map((v) => String(v)).join(", ")
        : typeof reality.shortId === "string"
          ? reality.shortId
          : "",
    );

    setVlessDecryption(typeof settings.decryption === "string" && settings.decryption !== "none" ? settings.decryption : "");
    setVlessEncryption(typeof settings.encryption === "string" && settings.encryption !== "none" ? settings.encryption : "");

    if (proto === "shadowsocks") {
      if (typeof settings.method === "string" && settings.method.trim()) {
        setSSMethod(settings.method.trim());
      } else if (rawClients.length > 0 && typeof rawClients[0].method === "string") {
        setSSMethod(rawClients[0].method);
      }
      if (typeof settings.password === "string") {
        setSSPassword(settings.password);
      } else if (rawClients.length > 0 && typeof rawClients[0].password === "string") {
        setSSPassword(rawClients[0].password);
      }
    }
  }, []);

  const loadLiveInbound = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.get<InboundListResponse>(`/api/admin/remote/inbounds?server_id=${serverId}`, { skipCache: true });
      if (res.success === false) {
        throw new Error(res.error || res.message || "读取服务端入站列表失败");
      }
      const match = (res.inbounds ?? []).find((item) => typeof item.tag === "string" && item.tag === inboundTag);
      if (!match) {
        throw new Error(`服务器 ${serverName} 上未找到入站「${inboundTag}」`);
      }
      hydrateFromInbound(match);
    } catch (reason) {
      setError(messageFrom(reason, "读取服务端入站配置失败"));
    } finally {
      setLoading(false);
    }
  }, [hydrateFromInbound, inboundTag, serverId, serverName]);

  useEffect(() => {
    void loadLiveInbound();
  }, [loadLiveInbound]);

  const buildUpdatedInbound = (): RawInbound => {
    if (jsonDirty) {
      const parsed = JSON.parse(jsonDraft) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("高级 JSON 必须是单个对象");
      }
      const clean = stripInternalKeys(parsed as RawInbound);
      if (clean.tag !== inboundTag) {
        throw new Error(`不可修改入站 Tag（必须保持为 ${inboundTag}，以免断开节点绑定）`);
      }
      return clean;
    }
    if (!baseInbound) throw new Error("尚未加载入站配置");
    const next: RawInbound = JSON.parse(JSON.stringify(baseInbound)) as RawInbound;
    const portNum = Number(port);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      throw new Error("监听端口必须在 1–65535 之间");
    }
    next.tag = inboundTag;
    next.port = portNum;

    const settings = asObject(next.settings);
    const stream = asObject(next.streamSettings);

    if (protocol === "chitanda") {
      settings.transport = chitandaTransport;
      if (chitandaServerID.trim()) settings.server_id = chitandaServerID.trim();
      else delete settings.server_id;
      if (chitandaPath.trim()) settings.path = chitandaPath.trim();
      else delete settings.path;
      if (chitandaStrictSNI.trim()) settings.strict_sni = chitandaStrictSNI.trim();
      else delete settings.strict_sni;
      if (chitandaFallback.trim()) settings.fallback = chitandaFallback.trim();
      else delete settings.fallback;
      if (chitandaCertFile.trim()) settings.cert_file = chitandaCertFile.trim();
      else delete settings.cert_file;
      if (chitandaKeyFile.trim()) settings.key_file = chitandaKeyFile.trim();
      else delete settings.key_file;
      if (chitandaTransport === "h3" || chitandaTransport === "auto") {
        settings.quic_cc = chitandaQUICCC || "bbr";
      } else {
        delete settings.quic_cc;
      }
      if (chitandaFECMode.trim()) settings.fec_mode = chitandaFECMode.trim();
      else delete settings.fec_mode;
      if (chitandaHARQ) settings.harq = true;
      else delete settings.harq;
      if (chitandaCalibrate) settings.calibrate = true;
      else delete settings.calibrate;
      if (chitandaQUICLook) {
        settings.quic_look = true;
        if (chitandaLookTarget.trim()) settings.look_target = chitandaLookTarget.trim();
        else delete settings.look_target;
      } else {
        delete settings.quic_look;
        delete settings.look_target;
      }
      if (chitandaCipher.trim()) settings.cipher = chitandaCipher.trim();
      else delete settings.cipher;

      if (chitandaUsers.length > 0) {
        for (const u of chitandaUsers) {
          const p = typeof u.psk === "string" ? u.psk : "";
          if (new TextEncoder().encode(p).length < 32) {
            throw new Error(`Chitanda 用户「${String(u.email || "user")}」的 PSK 长度至少需要 32 字节`);
          }
        }
        settings.users = chitandaUsers;
        delete settings.psk;
      } else {
        if (new TextEncoder().encode(chitandaPSK).length < 32) {
          throw new Error("Chitanda PSK 长度至少需要 32 字节");
        }
        settings.psk = chitandaPSK;
        delete settings.users;
      }
      next.settings = settings;
      return next;
    }

    if (protocol === "tsubasa") {
      const look = tsubasaLook.trim().toLowerCase();
      if (look) {
        settings.look = look;
        if (tsubasaLookTarget.trim()) settings.look_target = tsubasaLookTarget.trim();
        else delete settings.look_target;
        delete settings.obfs;
        delete settings.obfs_prefix;
      } else {
        delete settings.look;
        delete settings.look_target;
      }
      settings.fec = tsubasaFEC;
      settings.harq = tsubasaFEC && tsubasaHARQ;
      settings.reorder = true;
      if (tsubasaUsers.length > 0) {
        for (const u of tsubasaUsers) {
          const pw = typeof u.password === "string" ? u.password.trim() : "";
          if (!pw) {
            throw new Error(`Tsubasa 用户「${String(u.email || "user")}」的密码不能为空`);
          }
        }
        settings.users = tsubasaUsers;
        delete settings.password;
      } else {
        if (!tsubasaPassword.trim()) {
          throw new Error("Tsubasa 密码不能为空");
        }
        settings.password = tsubasaPassword.trim();
        delete settings.users;
      }
      next.settings = settings;
      return next;
    }

    if (protocol === "vless" || protocol === "vmess" || protocol === "trojan") {
      if (clients.length > 0) {
        settings.clients = clients.map((client) => {
          const cloned = { ...client };
          if (protocol === "vless") {
            if (flow) cloned.flow = flow;
            else delete cloned.flow;
          }
          return cloned;
        });
      }
      if (protocol === "vless") {
        if (vlessDecryption.trim()) settings.decryption = vlessDecryption.trim();
        else if (typeof settings.decryption === "string") settings.decryption = "none";
        if (vlessEncryption.trim()) settings.encryption = vlessEncryption.trim();
        else delete settings.encryption;
      }
      next.settings = settings;

      stream.network = network;
      stream.security = security;
      if (network === "ws") {
        const ws = asObject(stream.wsSettings);
        if (wsPath.trim()) ws.path = wsPath.trim();
        if (wsHost.trim()) {
          ws.headers = { ...asObject(ws.headers), Host: wsHost.trim() };
        }
        stream.wsSettings = ws;
      } else if (network === "xhttp") {
        const xhttp = asObject(stream.xhttpSettings);
        if (wsPath.trim()) xhttp.path = wsPath.trim();
        if (wsHost.trim()) xhttp.host = wsHost.trim();
        stream.xhttpSettings = xhttp;
      } else if (network === "httpupgrade") {
        const hu = asObject(stream.httpupgradeSettings);
        if (wsPath.trim()) hu.path = wsPath.trim();
        if (wsHost.trim()) hu.host = wsHost.trim();
        stream.httpupgradeSettings = hu;
      } else if (network === "grpc") {
        const grpc = asObject(stream.grpcSettings);
        if (grpcService.trim()) grpc.serviceName = grpcService.trim();
        stream.grpcSettings = grpc;
      }

      if (security === "tls") {
        const tls = asObject(stream.tlsSettings);
        if (sni.trim()) tls.serverName = sni.trim();
        else delete tls.serverName;
        stream.tlsSettings = tls;
      } else if (security === "reality") {
        const reality = asObject(stream.realitySettings);
        if (!realityPrivateKey.trim()) throw new Error("Reality 模式下 privateKey 不能为空");
        const names = realityServerNames.split(",").map((s) => s.trim()).filter(Boolean);
        if (names.length === 0) throw new Error("Reality 模式下至少需要填写一个 SNI（serverNames）");
        const sids = realityShortIds.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
        for (const sid of sids) {
          if (!/^[0-9a-f]{2,16}$/.test(sid) || sid.length % 2 !== 0) {
            throw new Error(`Short ID「${sid}」必须为 2–16 位偶数长度十六进制`);
          }
        }
        reality.privateKey = realityPrivateKey.trim();
        if (realityPublicKey.trim()) reality.publicKey = realityPublicKey.trim();
        else delete reality.publicKey;
        if (realityDest.trim()) {
          reality.dest = realityDest.trim();
          delete reality.target;
        }
        reality.serverNames = names;
        reality.shortIds = sids.length > 0 ? sids : [""];
        stream.realitySettings = reality;
      }
      next.streamSettings = stream;
      return next;
    }

    if (protocol === "shadowsocks") {
      if (clients.length > 0) {
        const idx = Math.min(selectedClientIdx, clients.length - 1);
        const updatedClients = clients.map((c, i) => (
          i === idx ? { ...c, method: ssMethod, password: ssPassword } : c
        ));
        settings.clients = updatedClients;
      } else {
        settings.method = ssMethod;
        settings.password = ssPassword;
      }
      next.settings = settings;
      return next;
    }

    if (protocol === "tsubasa") {
      const look = tsubasaLook.trim().toLowerCase();
      if (look) {
        settings.look = look;
        if (tsubasaLookTarget.trim()) settings.look_target = tsubasaLookTarget.trim();
        else delete settings.look_target;
        delete settings.obfs;
        delete settings.obfs_prefix;
      } else {
        delete settings.look;
        delete settings.look_target;
      }
      settings.fec = tsubasaFEC;
      settings.harq = tsubasaFEC && tsubasaHARQ;
      settings.reorder = true;
      if (tsubasaUsers.length > 0) {
        for (const u of tsubasaUsers) {
          const pw = typeof u.password === "string" ? u.password.trim() : "";
          if (!pw) {
            throw new Error(`Tsubasa 用户「${String(u.email || "user")}」的密码不能为空`);
          }
        }
        settings.users = tsubasaUsers;
        delete settings.password;
      } else {
        if (!tsubasaPassword.trim()) {
          throw new Error("Tsubasa 密码不能为空");
        }
        settings.password = tsubasaPassword.trim();
        delete settings.users;
      }
      next.settings = settings;
      return next;
    }

    return next;
  };

  const rotateRealityKeys = async () => {
    setKeyBusy("reality");
    setError("");
    try {
      const res = await api.post<X25519Response>("/api/admin/xray/generate-x25519");
      if (res.success === false || !res.privateKey || !res.publicKey) {
        throw new Error(res.error || res.message || "服务端未返回完整的 X25519 密钥对");
      }
      setRealityPrivateKey(res.privateKey);
      setRealityPublicKey(res.publicKey);
      setJsonDirty(false);
    } catch (reason) {
      setError(messageFrom(reason, "生成 Reality 密钥对失败"));
    } finally {
      setKeyBusy("");
    }
  };

  const rotateVlessEncryption = async () => {
    setKeyBusy("vless-enc");
    setError("");
    try {
      const res = await api.post<VlessEncryptionResponse>("/api/admin/xray/generate-keys", {
        type: "mlkem768x25519plus",
        encryptionType: "x25519",
        appearance: "native",
        ticketLifetime: "600s",
        padding: "0rtt",
      });
      if (res.success === false || !res.decryptionConfig || !res.encryption) {
        throw new Error(res.error || res.message || "服务端未返回完整的 VLESS 增强加密密钥");
      }
      setVlessDecryption(res.decryptionConfig);
      setVlessEncryption(res.encryption);
      setJsonDirty(false);
    } catch (reason) {
      setError(messageFrom(reason, "轮换 VLESS 增强加密密钥失败"));
    } finally {
      setKeyBusy("");
    }
  };

  const saveInbound = async () => {
    setSaving(true);
    setError("");
    try {
      const updated = buildUpdatedInbound();
      if (relayServer && relayServer.trim()) {
        updated.relay_server = relayServer.trim();
        if (relayPort && relayPort > 0) updated.relay_port = relayPort;
      }
      const payload: Record<string, unknown> = {
        action: "add",
        inbound: updated,
      };
      if (ipVersionHint) payload.ip_version = ipVersionHint;
      const res = await api.post<InboundActionResponse>(`/api/admin/remote/inbounds?server_id=${serverId}`, payload, { timeoutMs: 60000 });
      if (res.success === false) {
        throw new Error(res.error || res.message || "保存服务端入站失败");
      }
      await onSaved(`服务端入站「${inboundTag}」已原子更新并同步节点配置`);
    } catch (reason) {
      setError(messageFrom(reason, "保存服务端入站失败"));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="nw-inbound-loading">
        <Spinner label={`正在读取 ${serverName} 上的 ${inboundTag} 实时配置...`} />
      </div>
    );
  }

  const activeChitandaUser = chitandaUsers[selectedUserIdx];
  const activeClient = clients[selectedClientIdx];

  return (
    <div className="nw-inbound-editor">
      <div className="nw-inline-note" role="status">
        <KeyRound size={15} />
        <span>
          实时编辑 <strong>{serverName}</strong> · 入站 <code>{inboundTag}</code>
          {protocol ? <> · 协议 <strong>{protocol.toUpperCase()}</strong></> : null}
          ；保存后原子替换运行时入站并原地同步当前节点（保留 ID、标签、流量与套餐绑定）。
        </span>
      </div>

      {error ? <ErrorState message={error} onRetry={baseInbound ? undefined : () => void loadLiveInbound()} /> : null}

      {baseInbound ? (
        <>
          <div className="form-grid">
            <Field label="监听端口">
              <input
                aria-label="入站监听端口"
                type="number"
                min="1"
                max="65535"
                value={port}
                disabled={saving}
                onChange={(event) => {
                  setPort(event.target.value);
                  setJsonDirty(false);
                }}
              />
            </Field>
            {protocol === "chitanda" ? (
              <Field label="传输模式（流控）">
                <select
                  aria-label="Chitanda 传输模式"
                  value={chitandaTransport}
                  disabled={saving}
                  onChange={(event) => {
                    setChitandaTransport(event.target.value);
                    setJsonDirty(false);
                  }}
                >
                  {!CHITANDA_TRANSPORTS.includes(chitandaTransport) ? (
                    <option value={chitandaTransport}>{chitandaTransport}</option>
                  ) : null}
                  {CHITANDA_TRANSPORTS.map((mode) => (
                    <option key={mode} value={mode}>{mode}</option>
                  ))}
                </select>
              </Field>
            ) : protocol === "tsubasa" ? (
              <Field label="外层伪装（Look）">
                <select
                  aria-label="Tsubasa 伪装模式"
                  value={tsubasaLook}
                  disabled={saving}
                  onChange={(event) => {
                    setTsubasaLook(event.target.value);
                    setJsonDirty(false);
                  }}
                >
                  <option value="quic">quic（Chrome QUIC 握手伪装）</option>
                  <option value="">关闭</option>
                </select>
              </Field>
            ) : protocol === "vless" ? (
              <Field label="流控（Flow）" hint="Reality Vision 常用 xtls-rprx-vision；会同步到该入站客户端">
                <select
                  aria-label="VLESS 流控"
                  value={flow}
                  disabled={saving}
                  onChange={(event) => {
                    setFlow(event.target.value);
                    setJsonDirty(false);
                  }}
                >
                  {flow && !VLESS_FLOWS.includes(flow) ? <option value={flow}>{flow}</option> : null}
                  <option value="">无</option>
                  <option value="xtls-rprx-vision">xtls-rprx-vision</option>
                  <option value="xtls-rprx-vision-udp443">xtls-rprx-vision-udp443</option>
                </select>
              </Field>
            ) : protocol === "shadowsocks" ? (
              <Field label="加密方法">
                <select
                  aria-label="Shadowsocks 加密方法"
                  value={ssMethod}
                  disabled={saving}
                  onChange={(event) => {
                    setSSMethod(event.target.value);
                    setJsonDirty(false);
                  }}
                >
                  {!SS_CIPHERS.includes(ssMethod) ? <option value={ssMethod}>{ssMethod}</option> : null}
                  {SS_CIPHERS.map((cipher) => <option key={cipher} value={cipher}>{cipher}</option>)}
                </select>
              </Field>
            ) : (
              <Field label="传输协议">
                <select
                  aria-label="传输协议"
                  value={network}
                  disabled={saving}
                  onChange={(event) => {
                    setNetwork(event.target.value);
                    setJsonDirty(false);
                  }}
                >
                  {!OUTBOUND_NETWORKS.includes(network) ? <option value={network}>{network}</option> : null}
                  {OUTBOUND_NETWORKS.map((net) => <option key={net} value={net}>{net.toUpperCase()}</option>)}
                </select>
              </Field>
            )}
          </div>

          {protocol === "chitanda" ? (
            <>
              <div className="form-grid">
                <Field label="Server ID" hint="stream 模式使用">
                  <input
                    aria-label="Chitanda Server ID"
                    value={chitandaServerID}
                    disabled={saving}
                    onChange={(event) => {
                      setChitandaServerID(event.target.value);
                      setJsonDirty(false);
                    }}
                    placeholder="hk"
                  />
                </Field>
                <Field label="Path" hint="h1 / h2 / h3 / auto 使用">
                  <input
                    aria-label="Chitanda Path"
                    value={chitandaPath}
                    disabled={saving}
                    onChange={(event) => {
                      setChitandaPath(event.target.value);
                      setJsonDirty(false);
                    }}
                    placeholder="/api/v1/sync"
                  />
                </Field>
              </div>
              {["h2", "h3", "auto"].includes(chitandaTransport) ? (
                <div className="form-grid">
                  <Field label="TLS 证书路径（cert_file）">
                    <input
                      aria-label="Chitanda cert_file"
                      value={chitandaCertFile}
                      disabled={saving}
                      onChange={(event) => {
                        setChitandaCertFile(event.target.value);
                        setJsonDirty(false);
                      }}
                      placeholder="/path/to/fullchain.pem"
                    />
                  </Field>
                  <Field label="TLS 私钥路径（key_file）">
                    <input
                      aria-label="Chitanda key_file"
                      value={chitandaKeyFile}
                      disabled={saving}
                      onChange={(event) => {
                        setChitandaKeyFile(event.target.value);
                        setJsonDirty(false);
                      }}
                      placeholder="/path/to/privkey.pem"
                    />
                  </Field>
                </div>
              ) : null}
              {["h3", "auto"].includes(chitandaTransport) ? (
                <Field label="H3 拥塞控制（quic_cc）" hint="默认 BBR，丢包场景吞吐更稳">
                  <select
                    aria-label="Chitanda quic_cc"
                    value={chitandaQUICCC}
                    disabled={saving}
                    onChange={(event) => {
                      setChitandaQUICCC(event.target.value);
                      setJsonDirty(false);
                    }}
                  >
                    <option value="bbr">bbr（推荐）</option>
                    <option value="cubic">cubic</option>
                  </select>
                </Field>
              ) : null}
              {["stream", "h1"].includes(chitandaTransport) ? (
                <>
                  <div className="form-grid">
                    <Field label="智能 FEC（fec_mode）" hint="auto 无丢包时 0 冗余">
                      <select
                        aria-label="Chitanda fec_mode"
                        value={chitandaFECMode}
                        disabled={saving}
                        onChange={(event) => {
                          setChitandaFECMode(event.target.value);
                          setJsonDirty(false);
                        }}
                      >
                        <option value="">关闭（兼容 v2）</option>
                        <option value="auto">auto（智能检测）</option>
                        <option value="on">on（常驻 GF(256)）</option>
                        <option value="off">off</option>
                      </select>
                    </Field>
                    <Field label="UDP 加密套件（cipher）">
                      <select
                        aria-label="Chitanda cipher"
                        value={chitandaCipher}
                        disabled={saving}
                        onChange={(event) => {
                          setChitandaCipher(event.target.value);
                          setJsonDirty(false);
                        }}
                      >
                        <option value="">XChaCha20（默认）</option>
                        <option value="aes-256-gcm">AES-256-GCM (VAES)</option>
                      </select>
                    </Field>
                  </div>
                  <div className="form-grid">
                    <label className="nw-checkbox-line">
                      <input type="checkbox" checked={chitandaHARQ} disabled={saving} onChange={(e) => { setChitandaHARQ(e.target.checked); setJsonDirty(false); }} />
                      <span>HARQ 按需补包</span>
                    </label>
                    <label className="nw-checkbox-line">
                      <input type="checkbox" checked={chitandaCalibrate} disabled={saving} onChange={(e) => { setChitandaCalibrate(e.target.checked); setJsonDirty(false); }} />
                      <span>Drop-Window / PMTU 校准</span>
                    </label>
                    <label className="nw-checkbox-line">
                      <input type="checkbox" checked={chitandaQUICLook} disabled={saving} onChange={(e) => { setChitandaQUICLook(e.target.checked); setJsonDirty(false); }} />
                      <span>QUIC Look 伪装</span>
                    </label>
                  </div>
                  {chitandaQUICLook ? (
                    <Field label="HTTP/3 回源目标（look_target）" hint="未认证 QUIC 探测 3× 防放大转发至真实站点">
                      <input
                        aria-label="Chitanda look_target"
                        value={chitandaLookTarget}
                        disabled={saving}
                        onChange={(event) => {
                          setChitandaLookTarget(event.target.value);
                          setJsonDirty(false);
                        }}
                        placeholder="cloudflare.com:443"
                      />
                    </Field>
                  ) : null}
                </>
              ) : null}
              <div className="form-grid">
                <Field label="Strict SNI（可选）">
                  <input
                    aria-label="Chitanda strict_sni"
                    value={chitandaStrictSNI}
                    disabled={saving}
                    onChange={(event) => {
                      setChitandaStrictSNI(event.target.value);
                      setJsonDirty(false);
                    }}
                  />
                </Field>
                <Field label="Fallback（可选）">
                  <input
                    aria-label="Chitanda fallback"
                    value={chitandaFallback}
                    disabled={saving}
                    onChange={(event) => {
                      setChitandaFallback(event.target.value);
                      setJsonDirty(false);
                    }}
                  />
                </Field>
              </div>

              {chitandaUsers.length > 0 ? (
                <Field
                  label={`用户 PSK（多用户模式 · 共 ${chitandaUsers.length} 个用户）`}
                  hint="仅更新所选用户的 PSK，完整保留其他用户；长度至少 32 字节"
                >
                  <div className="nw-inbound-secret-row">
                    {chitandaUsers.length > 1 ? (
                      <select
                        aria-label="选择 Chitanda 用户"
                        value={selectedUserIdx}
                        disabled={saving}
                        onChange={(event) => setSelectedUserIdx(Number(event.target.value))}
                      >
                        {chitandaUsers.map((u, idx) => (
                          <option key={`${String(u.email)}-${idx}`} value={idx}>
                            {String(u.email || `user-${idx + 1}`)}
                          </option>
                        ))}
                      </select>
                    ) : null}
                    <input
                      aria-label="Chitanda 用户 PSK"
                      value={typeof activeChitandaUser?.psk === "string" ? activeChitandaUser.psk : ""}
                      disabled={saving}
                      onChange={(event) => {
                        const value = event.target.value;
                        setChitandaUsers((current) =>
                          current.map((u, idx) => (idx === selectedUserIdx ? { ...u, psk: value } : u)),
                        );
                        setJsonDirty(false);
                      }}
                    />
                    <IconButton
                      type="button"
                      label="重新生成 Chitanda PSK"
                      disabled={saving}
                      onClick={() => {
                        const nextPSK = randomBase64(32);
                        setChitandaUsers((current) =>
                          current.map((u, idx) => (idx === selectedUserIdx ? { ...u, psk: nextPSK } : u)),
                        );
                        setJsonDirty(false);
                      }}
                    >
                      <RefreshCw size={15} />
                    </IconButton>
                  </div>
                </Field>
              ) : (
                <Field label="PSK 密钥" hint="长度至少 32 字节；换密钥后客户端需重新拉取订阅">
                  <div className="nw-inbound-secret-row">
                    <input
                      aria-label="Chitanda PSK"
                      value={chitandaPSK}
                      disabled={saving}
                      onChange={(event) => {
                        setChitandaPSK(event.target.value);
                        setJsonDirty(false);
                      }}
                    />
                    <IconButton
                      type="button"
                      label="重新生成 Chitanda PSK"
                      disabled={saving}
                      onClick={() => {
                        setChitandaPSK(randomBase64(32));
                        setJsonDirty(false);
                      }}
                    >
                      <RefreshCw size={15} />
                    </IconButton>
                  </div>
                </Field>
              )}
            </>
          ) : null}

          {protocol === "tsubasa" ? (
            <>
              {tsubasaLook === "quic" ? (
                <Field label="伪装回退目标（look_target）" hint="未认证 QUIC 探测透明转发至真实 HTTP/3 站点，如 cloudflare.com:443">
                  <input
                    aria-label="Tsubasa look_target"
                    value={tsubasaLookTarget}
                    disabled={saving}
                    onChange={(event) => {
                      setTsubasaLookTarget(event.target.value);
                      setJsonDirty(false);
                    }}
                    placeholder="cloudflare.com:443"
                  />
                </Field>
              ) : null}
              <div className="form-grid">
                <label className="nw-checkbox-line">
                  <input
                    type="checkbox"
                    checked={tsubasaFEC}
                    disabled={saving}
                    onChange={(event) => {
                      setTsubasaFEC(event.target.checked);
                      setJsonDirty(false);
                    }}
                  />
                  <span>启用自适应 GF(256) FEC</span>
                </label>
                <label className="nw-checkbox-line">
                  <input
                    type="checkbox"
                    checked={tsubasaHARQ}
                    disabled={saving || !tsubasaFEC}
                    onChange={(event) => {
                      setTsubasaHARQ(event.target.checked);
                      setJsonDirty(false);
                    }}
                  />
                  <span>启用 HARQ 选择性重传</span>
                </label>
              </div>
              {tsubasaUsers.length > 0 ? (
                <Field
                  label={`用户密码（多用户模式 · 共 ${tsubasaUsers.length} 个用户）`}
                  hint="仅更新所选用户的密码，完整保留其他用户"
                >
                  <div className="nw-inbound-secret-row">
                    {tsubasaUsers.length > 1 ? (
                      <select
                        aria-label="选择 Tsubasa 用户"
                        value={selectedUserIdx}
                        disabled={saving}
                        onChange={(event) => setSelectedUserIdx(Number(event.target.value))}
                      >
                        {tsubasaUsers.map((u, idx) => (
                          <option key={`${String(u.email)}-${idx}`} value={idx}>
                            {String(u.email || `user-${idx + 1}`)}
                          </option>
                        ))}
                      </select>
                    ) : null}
                    <input
                      aria-label="Tsubasa 用户密码"
                      value={String(tsubasaUsers[selectedUserIdx]?.password ?? "")}
                      disabled={saving}
                      onChange={(event) => {
                        const val = event.target.value;
                        setTsubasaUsers((current) =>
                          current.map((u, idx) => (idx === selectedUserIdx ? { ...u, password: val } : u)),
                        );
                        setJsonDirty(false);
                      }}
                    />
                    <IconButton
                      type="button"
                      label="重新生成 Tsubasa 密码"
                      disabled={saving}
                      onClick={() => {
                        const nextPw = randomBase64(24).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
                        setTsubasaUsers((current) =>
                          current.map((u, idx) => (idx === selectedUserIdx ? { ...u, password: nextPw } : u)),
                        );
                        setJsonDirty(false);
                      }}
                    >
                      <RefreshCw size={15} />
                    </IconButton>
                  </div>
                </Field>
              ) : (
                <Field label="共享密码" hint="换密码后客户端需重新拉取订阅">
                  <div className="nw-inbound-secret-row">
                    <input
                      aria-label="Tsubasa 密码"
                      value={tsubasaPassword}
                      disabled={saving}
                      onChange={(event) => {
                        setTsubasaPassword(event.target.value);
                        setJsonDirty(false);
                      }}
                    />
                    <IconButton
                      type="button"
                      label="重新生成 Tsubasa 密码"
                      disabled={saving}
                      onClick={() => {
                        setTsubasaPassword(randomBase64(24).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""));
                        setJsonDirty(false);
                      }}
                    >
                      <RefreshCw size={15} />
                    </IconButton>
                  </div>
                </Field>
              )}
            </>
          ) : null}

          {protocol === "vless" || protocol === "vmess" || protocol === "trojan" ? (
            <>
              <div className="form-grid">
                <Field label="传输协议">
                  <select
                    aria-label="入站传输协议"
                    value={network}
                    disabled={saving}
                    onChange={(event) => {
                      setNetwork(event.target.value);
                      setJsonDirty(false);
                    }}
                  >
                    {!OUTBOUND_NETWORKS.includes(network) ? <option value={network}>{network}</option> : null}
                    {OUTBOUND_NETWORKS.map((net) => <option key={net} value={net}>{net.toUpperCase()}</option>)}
                  </select>
                </Field>
                <Field label="安全模式">
                  <select
                    aria-label="入站安全模式"
                    value={security}
                    disabled={saving}
                    onChange={(event) => {
                      setSecurity(event.target.value);
                      setJsonDirty(false);
                    }}
                  >
                    <option value="none">None</option>
                    <option value="tls">TLS</option>
                    <option value="reality">Reality</option>
                  </select>
                </Field>
              </div>

              {["ws", "xhttp", "httpupgrade"].includes(network) ? (
                <div className="form-grid">
                  <Field label="路径（Path）">
                    <input
                      aria-label="传输路径"
                      value={wsPath}
                      disabled={saving}
                      onChange={(event) => {
                        setWsPath(event.target.value);
                        setJsonDirty(false);
                      }}
                    />
                  </Field>
                  <Field label="Host（可选）">
                    <input
                      aria-label="传输 Host"
                      value={wsHost}
                      disabled={saving}
                      onChange={(event) => {
                        setWsHost(event.target.value);
                        setJsonDirty(false);
                      }}
                    />
                  </Field>
                </div>
              ) : null}

              {network === "grpc" ? (
                <Field label="gRPC Service Name">
                  <input
                    aria-label="gRPC Service Name"
                    value={grpcService}
                    disabled={saving}
                    onChange={(event) => {
                      setGrpcService(event.target.value);
                      setJsonDirty(false);
                    }}
                  />
                </Field>
              ) : null}

              {security === "tls" ? (
                <Field label="TLS SNI（serverName）">
                  <input
                    aria-label="TLS SNI"
                    value={sni}
                    disabled={saving}
                    onChange={(event) => {
                      setSni(event.target.value);
                      setJsonDirty(false);
                    }}
                  />
                </Field>
              ) : null}

              {security === "reality" ? (
                <div className="nw-inbound-reality-box">
                  <div className="nw-inbound-reality-head">
                    <strong>Reality 密钥与伪装参数</strong>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={saving || keyBusy !== ""}
                      onClick={() => void rotateRealityKeys()}
                    >
                      {keyBusy === "reality" ? <Spinner label="生成中" /> : <><KeyRound size={14} />重新生成 X25519 密钥对</>}
                    </Button>
                  </div>
                  <div className="form-grid">
                    <Field label="Private Key（服务端私钥）">
                      <input
                        aria-label="Reality Private Key"
                        value={realityPrivateKey}
                        disabled={saving}
                        onChange={(event) => {
                          setRealityPrivateKey(event.target.value);
                          setJsonDirty(false);
                        }}
                      />
                    </Field>
                    <Field label="Public Key（客户端公钥）" hint="换私钥时请同步更新或使用上方一键生成">
                      <input
                        aria-label="Reality Public Key"
                        value={realityPublicKey}
                        disabled={saving}
                        onChange={(event) => {
                          setRealityPublicKey(event.target.value);
                          setJsonDirty(false);
                        }}
                      />
                    </Field>
                  </div>
                  <div className="form-grid">
                    <Field label="伪装目标（dest）">
                      <input
                        aria-label="Reality Dest"
                        value={realityDest}
                        disabled={saving}
                        onChange={(event) => {
                          setRealityDest(event.target.value);
                          setJsonDirty(false);
                        }}
                        placeholder="www.cloudflare.com:443"
                      />
                    </Field>
                    <Field label="SNI 列表（逗号分隔）">
                      <input
                        aria-label="Reality Server Names"
                        value={realityServerNames}
                        disabled={saving}
                        onChange={(event) => {
                          setRealityServerNames(event.target.value);
                          setJsonDirty(false);
                        }}
                        placeholder="www.cloudflare.com"
                      />
                    </Field>
                  </div>
                  <Field label="Short IDs（逗号分隔，2–16 位偶数十六进制）">
                    <div className="nw-inbound-secret-row">
                      <input
                        aria-label="Reality Short IDs"
                        value={realityShortIds}
                        disabled={saving}
                        onChange={(event) => {
                          setRealityShortIds(event.target.value);
                          setJsonDirty(false);
                        }}
                      />
                      <IconButton
                        type="button"
                        label="随机生成 Short ID"
                        disabled={saving}
                        onClick={() => {
                          setRealityShortIds(randomHex(4));
                          setJsonDirty(false);
                        }}
                      >
                        <RefreshCw size={15} />
                      </IconButton>
                    </div>
                  </Field>
                </div>
              ) : null}

              {protocol === "vless" && (vlessDecryption || vlessEncryption) ? (
                <div className="nw-inbound-reality-box">
                  <div className="nw-inbound-reality-head">
                    <strong>VLESS 后量子增强加密</strong>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={saving || keyBusy !== ""}
                      onClick={() => void rotateVlessEncryption()}
                    >
                      {keyBusy === "vless-enc" ? <Spinner label="生成中" /> : <><RefreshCw size={14} />轮换增强密钥</>}
                    </Button>
                  </div>
                  <Field label="Encryption（客户端）">
                    <input aria-label="VLESS Encryption" readOnly value={vlessEncryption} />
                  </Field>
                </div>
              ) : null}

              {clients.length > 0 ? (
                <Field
                  label={
                    protocol === "trojan"
                      ? `客户端密码${clients.length > 1 ? `（共 ${clients.length} 个用户）` : ""}`
                      : `客户端 UUID${clients.length > 1 ? `（共 ${clients.length} 个用户）` : ""}`
                  }
                  hint={clients.length > 1 ? "仅更换所选用户的凭据，完整保留其他用户" : "更换后订阅会自动同步新凭据"}
                >
                  <div className="nw-inbound-secret-row">
                    {clients.length > 1 ? (
                      <select
                        aria-label="选择客户端用户"
                        value={selectedClientIdx}
                        disabled={saving}
                        onChange={(event) => setSelectedClientIdx(Number(event.target.value))}
                      >
                        {clients.map((c, idx) => (
                          <option key={`${String(c.email)}-${idx}`} value={idx}>
                            {String(c.email || `client-${idx + 1}`)}
                          </option>
                        ))}
                      </select>
                    ) : null}
                    <input
                      aria-label={protocol === "trojan" ? "Trojan 客户端密码" : "客户端 UUID"}
                      value={
                        protocol === "trojan"
                          ? String(activeClient?.password ?? "")
                          : String(activeClient?.id ?? "")
                      }
                      disabled={saving}
                      onChange={(event) => {
                        const value = event.target.value.trim();
                        const fieldKey = protocol === "trojan" ? "password" : "id";
                        setClients((current) =>
                          current.map((c, idx) => (idx === selectedClientIdx ? { ...c, [fieldKey]: value } : c)),
                        );
                        setJsonDirty(false);
                      }}
                    />
                    <IconButton
                      type="button"
                      label={protocol === "trojan" ? "重新生成 Trojan 密码" : "重新生成 UUID"}
                      disabled={saving}
                      onClick={() => {
                        const fieldKey = protocol === "trojan" ? "password" : "id";
                        const nextVal = protocol === "trojan" ? randomHex(16) : randomUUID();
                        setClients((current) =>
                          current.map((c, idx) => (idx === selectedClientIdx ? { ...c, [fieldKey]: nextVal } : c)),
                        );
                        setJsonDirty(false);
                      }}
                    >
                      <RefreshCw size={15} />
                    </IconButton>
                  </div>
                </Field>
              ) : null}
            </>
          ) : null}

          {protocol === "shadowsocks" ? (
            <Field label="密码 / 密钥" hint="Shadowsocks 2022 需符合对应 Base64 密钥字节长度">
              <div className="nw-inbound-secret-row">
                <input
                  aria-label="Shadowsocks 密钥"
                  value={ssPassword}
                  disabled={saving}
                  onChange={(event) => {
                    setSSPassword(event.target.value);
                    setJsonDirty(false);
                  }}
                />
                <IconButton
                  type="button"
                  label="重新生成 Shadowsocks 密钥"
                  disabled={saving}
                  onClick={() => {
                    const bytes = ssMethod === "2022-blake3-aes-128-gcm" ? 16 : ssMethod.startsWith("2022-") ? 32 : 16;
                    setSSPassword(randomBase64(bytes));
                    setJsonDirty(false);
                  }}
                >
                  <RefreshCw size={15} />
                </IconButton>
              </div>
            </Field>
          ) : null}

          <details className="nw-forward-config">
            <summary>
              高级 JSON（可选）
              {jsonDirty ? <Badge tone="warn">以 JSON 为准</Badge> : null}
            </summary>
            <Field
              label="完整入站 JSON"
              hint="修改此处内容后保存将直接以 JSON 为准提交；必须保持原有 Tag 不变"
            >
              <textarea
                aria-label="入站高级 JSON"
                className="nw-code-editor"
                rows={10}
                spellCheck={false}
                value={jsonDraft}
                disabled={saving}
                onChange={(event) => {
                  setJsonDraft(event.target.value);
                  setJsonDirty(true);
                }}
              />
            </Field>
          </details>

          <div className="nw-inbound-warn">
            <ShieldAlert size={14} />
            <span>更换密钥、传输模式或端口后，既有客户端需更新订阅才能重连。</span>
          </div>
        </>
      ) : null}

      <div className="dialog-actions">
        <Button type="button" variant="secondary" onClick={onCancel} disabled={saving}>取消</Button>
        <Button type="button" variant="secondary" onClick={() => void loadLiveInbound()} disabled={saving || loading}>
          <RefreshCw size={15} />刷新
        </Button>
        <Button type="button" onClick={() => void saveInbound()} disabled={saving || !baseInbound}>
          {saving ? <Spinner label="正在下发" /> : <><Check size={16} />保存入站配置</>}
        </Button>
      </div>
    </div>
  );
}

export function inferInboundIPVersionHint(
  currentConfigHost: string,
  siblingHosts: string[],
): "v4" | "v6" | "both" {
  const hasV6 = [currentConfigHost, ...siblingHosts].some((h) => h && isIPv6Host(h));
  const hasV4 = [currentConfigHost, ...siblingHosts].some((h) => h && !isIPv6Host(h));
  if (hasV4 && hasV6) return "both";
  if (hasV6) return "v6";
  return "v4";
}
