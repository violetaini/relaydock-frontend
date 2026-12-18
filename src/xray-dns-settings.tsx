import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Code2,
  Globe,
  ListPlus,
  Plus,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Badge, Button, ErrorState, IconButton, Toggle } from "./ui";

type JsonObject = Record<string, unknown>;

const queryStrategies = ["UseIP", "UseIPv4", "UseIPv6", "UseSystem"] as const;

const dnsPresets: Array<{ name: string; description: string; servers: string[] }> = [
  { name: "Cloudflare DoH", description: "加密解析，经 Xray 路由", servers: ["https://cloudflare-dns.com/dns-query", "1.1.1.1"] },
  { name: "Google DoH", description: "加密解析，经 Xray 路由", servers: ["https://dns.google/dns-query", "8.8.8.8"] },
  { name: "Quad9 DoH", description: "加密解析，含恶意域名过滤", servers: ["https://dns.quad9.net/dns-query", "9.9.9.9"] },
  { name: "AdGuard DoH + DoQ", description: "加密解析，含广告过滤", servers: ["https://dns.adguard-dns.com/dns-query", "quic+local://dns.adguard-dns.com"] },
  { name: "Cloudflare 明文", description: "UDP 53，速度优先", servers: ["1.1.1.1", "1.0.0.1"] },
  { name: "Google 明文", description: "UDP 53，速度优先", servers: ["8.8.8.8", "8.8.4.4"] },
];

function isObject(value: unknown): value is JsonObject {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function listText(value: unknown): string {
  return Array.isArray(value) ? value.map((item) => String(item)).join(", ") : "";
}

function parseList(value: string): string[] {
  return value.split(/[,\n]/).map((item) => item.trim()).filter(Boolean);
}

function serverAddress(entry: unknown): string {
  if (typeof entry === "string") return entry;
  if (isObject(entry)) return text(entry.address);
  return "";
}

function serverKind(address: string): { label: string; tone: "good" | "warn" | "info" | "neutral" } {
  const value = address.trim().toLowerCase();
  if (!value) return { label: "未填写", tone: "warn" };
  if (value === "localhost") return { label: "系统解析", tone: "warn" };
  if (value.includes("+local://")) return { label: "本地直连", tone: "warn" };
  if (value.startsWith("https://") || value.startsWith("h2c://")) return { label: "DoH", tone: "good" };
  if (value.startsWith("quic://")) return { label: "DoQ", tone: "good" };
  if (value.startsWith("tcp://")) return { label: "TCP", tone: "info" };
  return { label: "UDP", tone: "info" };
}

function normalizeServer(entry: JsonObject): unknown {
  const keys = Object.keys(entry).filter((key) => entry[key] !== undefined);
  if (keys.length === 1 && keys[0] === "address") return text(entry.address);
  return entry;
}

interface HostRow {
  domain: string;
  values: string;
}

export function XrayDNSSettings({
  config,
  updateConfigObject,
  dnsDraft,
  dnsDraftError,
  onDNSDraftChange,
  onEnterJSONMode,
}: {
  config: JsonObject | null;
  updateConfigObject: (update: (draft: JsonObject) => void) => void;
  dnsDraft: string;
  dnsDraftError: string;
  onDNSDraftChange: (value: string) => void;
  onEnterJSONMode: () => void;
}) {
  const [mode, setMode] = useState<"form" | "json">("form");
  const [expandedServer, setExpandedServer] = useState<number | null>(null);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const dns = isObject(config?.dns) ? config.dns : null;
  const enabled = Boolean(dns);
  const servers = Array.isArray(dns?.servers) ? dns.servers : [];
  const fakedns = Array.isArray(config?.fakedns) ? config.fakedns.filter(isObject) : [];

  const hostsSource = isObject(dns?.hosts) ? dns.hosts : {};
  const hostsSignature = JSON.stringify(hostsSource);
  const [hostRows, setHostRows] = useState<HostRow[]>([]);
  const lastHostsWritten = useRef("");
  useEffect(() => {
    if (hostsSignature === lastHostsWritten.current) return;
    lastHostsWritten.current = hostsSignature;
    const parsed = JSON.parse(hostsSignature) as JsonObject;
    setHostRows(Object.entries(parsed).map(([domain, value]) => ({
      domain,
      values: Array.isArray(value) ? value.map((item) => String(item)).join(", ") : String(value ?? ""),
    })));
  }, [hostsSignature]);

  const mutateDNS = (update: (draft: JsonObject) => void) => {
    updateConfigObject((draft) => {
      if (!isObject(draft.dns)) draft.dns = {};
      update(draft.dns as JsonObject);
    });
  };

  const setField = (key: string, value: unknown) => {
    mutateDNS((draft) => {
      if (value === undefined || value === "") delete draft[key];
      else draft[key] = value;
    });
  };

  const toggleEnabled = (next: boolean) => {
    updateConfigObject((draft) => {
      if (next) {
        if (!isObject(draft.dns)) {
          draft.dns = { tag: "dns_inbound", queryStrategy: "UseIP", servers: [], hosts: {} };
        }
      } else {
        delete draft.dns;
        delete draft.fakedns;
      }
    });
    setExpandedServer(null);
    setPresetsOpen(false);
  };

  const setServers = (next: unknown[]) => setField("servers", next);

  const patchServer = (index: number, patch: JsonObject) => {
    const next = servers.map((entry, position) => {
      if (position !== index) return entry;
      const base: JsonObject = isObject(entry) ? { ...entry } : { address: serverAddress(entry) };
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) delete base[key];
        else base[key] = value;
      }
      return normalizeServer(base);
    });
    setServers(next);
  };

  const moveServer = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= servers.length) return;
    const next = [...servers];
    [next[index], next[target]] = [next[target], next[index]];
    setServers(next);
    setExpandedServer((current) => current === index ? target : current === target ? index : current);
  };

  const writeHosts = (rows: HostRow[]) => {
    setHostRows(rows);
    const hosts: JsonObject = {};
    for (const row of rows) {
      const domain = row.domain.trim();
      if (!domain) continue;
      const values = parseList(row.values);
      hosts[domain] = values.length <= 1 ? (values[0] ?? "") : values;
    }
    lastHostsWritten.current = JSON.stringify(hosts);
    mutateDNS((draft) => {
      if (Object.keys(hosts).length) draft.hosts = hosts;
      else delete draft.hosts;
    });
  };

  const setFakedns = (next: JsonObject[]) => {
    updateConfigObject((draft) => {
      if (next.length) draft.fakedns = next;
      else delete draft.fakedns;
    });
  };

  const warnings: string[] = [];
  if (enabled) {
    const addresses = servers.map(serverAddress);
    if (addresses.some((address) => address.trim().toLowerCase() === "localhost")) {
      warnings.push("localhost 使用宿主机系统解析，不受 Xray 路由控制，可能泄漏查询。");
    }
    if (addresses.some((address) => address.includes("+local://"))) {
      warnings.push("+local 地址绕过 Xray 路由直连，解析流量会从本机 IP 发出。");
    }
    if (text(dns?.clientIp)) {
      warnings.push("Client IP 会通过 EDNS Client Subnet 把子网信息发给上游 DNS。");
    }
    if (servers.length > 1 && dns?.disableFallback !== true && dns?.enableParallelQuery === true) {
      warnings.push("并行查询已开启，同一域名会同时问多个 DNS 服务商。");
    }
    if (addresses.some((address) => serverKind(address).label === "UDP")) {
      warnings.push("明文 UDP DNS 未加密，链路上的观察者能看到查询域名。");
    }
  }

  const switchMode = (next: "form" | "json") => {
    if (next === "json") onEnterJSONMode();
    setMode(next);
  };

  return <div className="xray-dns-settings">
    <div className="xray-dns-head">
      <span className="xray-dns-head-icon"><Globe size={19} /></span>
      <span className="xray-dns-head-copy">
        <strong>Xray 内置 DNS</strong>
        <small>{enabled
          ? `已启用 · ${servers.length} 台服务器 · 策略 ${text(dns?.queryStrategy) || "UseIP"}`
          : "未启用，域名解析走宿主机系统 DNS"}</small>
      </span>
      <div className="xray-dns-mode" role="tablist" aria-label="DNS 编辑方式">
        <button type="button" role="tab" aria-selected={mode === "form"} className={mode === "form" ? "is-active" : ""} onClick={() => switchMode("form")}><SlidersHorizontal size={14} />表单</button>
        <button type="button" role="tab" aria-selected={mode === "json"} className={mode === "json" ? "is-active" : ""} onClick={() => switchMode("json")}><Code2 size={14} />JSON</button>
      </div>
      <Toggle checked={enabled} onChange={toggleEnabled} label="启用内置 DNS" />
    </div>

    {mode === "json" ? <>
      {dnsDraftError ? <ErrorState message={dnsDraftError} /> : null}
      <textarea className="service-code-editor xray-dns-editor" aria-label="Xray DNS JSON" spellCheck={false} value={dnsDraft} onChange={(event) => onDNSDraftChange(event.target.value)} />
      <p className="xray-dns-note">这里只编辑配置的 <code>dns</code> 段；FakeDNS 在表单页维护。改完切回表单会自动重新识别。</p>
    </> : !enabled ? <div className="xray-dns-empty">
      <Globe size={26} />
      <strong>当前使用系统 DNS</strong>
      <p>Xray 没有内置 DNS 配置，域名由宿主机解析。启用后可以指定 DoH/DoQ 等加密解析、按域名分流到不同服务器，并控制缓存与回退行为。</p>
      <Button onClick={() => toggleEnabled(true)}><Plus size={15} />启用内置 DNS</Button>
    </div> : <div className="xray-dns-body">
      {warnings.length ? <div className="xray-dns-warnings" role="note">
        <ShieldAlert size={17} />
        <ul>{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
      </div> : null}

      <details className="xray-settings-group" open>
        <summary><span><strong>常规</strong><small>标识、查询策略与 EDNS</small></span><ChevronDown size={17} /></summary>
        <div className="xray-setting-list">
          <div className="xray-setting-row">
            <span className="xray-setting-copy"><strong>Tag</strong><small>路由规则引用 DNS 出站时使用的标识</small></span>
            <div className="xray-setting-control"><input aria-label="DNS Tag" value={text(dns?.tag)} placeholder="dns_inbound" onChange={(event) => setField("tag", event.target.value)} /></div>
          </div>
          <div className="xray-setting-row">
            <span className="xray-setting-copy"><strong>查询策略</strong><small>决定返回 A / AAAA 记录的取舍</small></span>
            <div className="xray-setting-control">
              <select aria-label="DNS 查询策略" value={text(dns?.queryStrategy) || "UseIP"} onChange={(event) => setField("queryStrategy", event.target.value)}>
                {queryStrategies.map((strategy) => <option value={strategy} key={strategy}>{strategy}</option>)}
              </select>
            </div>
          </div>
          <div className="xray-setting-row">
            <span className="xray-setting-copy"><strong>Client IP</strong><small>EDNS Client Subnet，留空不发送</small></span>
            <div className="xray-setting-control"><input aria-label="DNS Client IP" value={text(dns?.clientIp)} placeholder="例如 203.0.113.0/24" onChange={(event) => setField("clientIp", event.target.value)} /></div>
          </div>
          <div className="xray-setting-row">
            <span className="xray-setting-copy"><strong>Lua 脚本</strong><small>自定义解析脚本路径，留空不启用</small></span>
            <div className="xray-setting-control"><input aria-label="DNS Lua 脚本" value={text(dns?.script)} placeholder="dns.lua" onChange={(event) => setField("script", event.target.value)} /></div>
          </div>
        </div>
      </details>

      <details className="xray-settings-group" open>
        <summary><span><strong>缓存与回退</strong><small>查询行为开关</small></span><ChevronDown size={17} /></summary>
        <div className="xray-dns-toggle-grid">
          {([
            ["disableCache", "禁用缓存", "每次查询都问上游"],
            ["disableFallback", "禁用回退", "只用匹配的服务器，不兜底"],
            ["disableFallbackIfMatch", "匹配后不回退", "域名命中规则时不再问其他服务器"],
            ["enableParallelQuery", "并行查询", "同时问多台服务器，取最快结果"],
            ["useSystemHosts", "使用系统 Hosts", "读取宿主机 hosts 文件"],
          ] as const).map(([key, label, description]) => <div className="xray-dns-toggle-card" key={key}>
            <span><strong>{label}</strong><small>{description}</small></span>
            <Toggle checked={dns?.[key] === true} onChange={(next) => setField(key, next || undefined)} label={label} />
          </div>)}
          <div className="xray-dns-toggle-card">
            <span><strong>过期缓存应答</strong><small>无响应时用过期结果，右侧为 TTL 秒</small></span>
            <span className="xray-dns-serve-stale">
              <input aria-label="DNS 过期应答 TTL" type="number" min={0} disabled={dns?.serveStale !== true} value={typeof dns?.serveExpiredTTL === "number" ? dns.serveExpiredTTL : ""} placeholder="TTL 秒" title="过期应答 TTL（秒）" onChange={(event) => setField("serveExpiredTTL", event.target.value === "" ? undefined : Math.max(0, Number(event.target.value) || 0))} />
              <Toggle checked={dns?.serveStale === true} onChange={(next) => setField("serveStale", next || undefined)} label="过期缓存应答" />
            </span>
          </div>
        </div>
      </details>

      <section className="xray-dns-section">
        <div className="xray-dns-section-head">
          <span><strong>DNS 服务器</strong><small>按顺序查询，靠前的优先；支持 IP、DoH、DoQ、tcp:// 等地址</small></span>
          <div>
            <Button variant="secondary" onClick={() => setPresetsOpen((value) => !value)} aria-expanded={presetsOpen}><Sparkles size={15} />预设</Button>
            <Button variant="secondary" onClick={() => { setServers([...servers, ""]); setExpandedServer(servers.length); }}><Plus size={15} />添加服务器</Button>
            {servers.length ? <Button variant="ghost" onClick={() => { setServers([]); setExpandedServer(null); }}>清空</Button> : null}
          </div>
        </div>
        {presetsOpen ? <div className="xray-dns-presets">
          {dnsPresets.map((preset) => <button type="button" key={preset.name} onClick={() => { setServers([...preset.servers]); setPresetsOpen(false); setExpandedServer(null); }}>
            <strong>{preset.name}</strong>
            <small>{preset.description}</small>
            <code>{preset.servers.join(" · ")}</code>
          </button>)}
          <p>选择预设会替换当前服务器列表，保存前可通过丢弃修改恢复。</p>
        </div> : null}
        {servers.length === 0 ? <div className="xray-dns-list-empty">还没有服务器。添加一台，或从预设里选一套现成的。</div> : <div className="xray-dns-servers">
          {servers.map((entry, index) => {
            const address = serverAddress(entry);
            const kind = serverKind(address);
            const object = isObject(entry) ? entry : {};
            const expanded = expandedServer === index;
            return <div className={`xray-dns-server ${expanded ? "is-expanded" : ""}`} key={index}>
              <div className="xray-dns-server-main">
                <span className="xray-dns-server-index">{index + 1}</span>
                <input aria-label={`DNS 服务器 ${index + 1} 地址`} value={address} placeholder="1.1.1.1 或 https://cloudflare-dns.com/dns-query" onChange={(event) => patchServer(index, { address: event.target.value })} />
                <Badge tone={kind.tone}>{kind.label}</Badge>
                <select aria-label={`DNS 服务器 ${index + 1} 策略`} value={text(object.queryStrategy)} onChange={(event) => patchServer(index, { queryStrategy: event.target.value || undefined })}>
                  <option value="">跟随全局</option>
                  {queryStrategies.map((strategy) => <option value={strategy} key={strategy}>{strategy}</option>)}
                </select>
                <IconButton label={`上移 DNS 服务器 ${index + 1}`} disabled={index === 0} onClick={() => moveServer(index, -1)}><ArrowUp size={15} /></IconButton>
                <IconButton label={`下移 DNS 服务器 ${index + 1}`} disabled={index === servers.length - 1} onClick={() => moveServer(index, 1)}><ArrowDown size={15} /></IconButton>
                <IconButton label={`${expanded ? "收起" : "展开"} DNS 服务器 ${index + 1} 高级项`} aria-expanded={expanded} onClick={() => setExpandedServer(expanded ? null : index)}><ChevronDown size={16} /></IconButton>
                <IconButton label={`删除 DNS 服务器 ${index + 1}`} onClick={() => { setServers(servers.filter((_, position) => position !== index)); setExpandedServer(null); }}><Trash2 size={15} /></IconButton>
              </div>
              {expanded ? <div className="xray-dns-server-advanced">
                <label><span>端口</span><input aria-label={`DNS 服务器 ${index + 1} 端口`} type="number" min={1} max={65535} value={typeof object.port === "number" ? object.port : ""} placeholder="53" onChange={(event) => patchServer(index, { port: event.target.value === "" ? undefined : Number(event.target.value) })} /></label>
                <label><span>Tag</span><input aria-label={`DNS 服务器 ${index + 1} Tag`} value={text(object.tag)} placeholder="可选" onChange={(event) => patchServer(index, { tag: event.target.value || undefined })} /></label>
                <label className="is-wide"><span>匹配域名（逗号分隔）</span><input aria-label={`DNS 服务器 ${index + 1} 匹配域名`} value={listText(object.domains)} placeholder="geosite:cn, domain:example.com" onChange={(event) => patchServer(index, { domains: parseList(event.target.value) })} /></label>
                <label className="is-wide"><span>预期 IP（逗号分隔）</span><input aria-label={`DNS 服务器 ${index + 1} 预期 IP`} value={listText(object.expectedIPs)} placeholder="geoip:cn" onChange={(event) => patchServer(index, { expectedIPs: parseList(event.target.value) })} /></label>
                <label className="is-wide"><span>排除 IP（逗号分隔）</span><input aria-label={`DNS 服务器 ${index + 1} 排除 IP`} value={listText(object.unexpectedIPs)} placeholder="geoip:private" onChange={(event) => patchServer(index, { unexpectedIPs: parseList(event.target.value) })} /></label>
                <label><span>Client IP</span><input aria-label={`DNS 服务器 ${index + 1} Client IP`} value={text(object.clientIP)} placeholder="可选" onChange={(event) => patchServer(index, { clientIP: event.target.value || undefined })} /></label>
                <label><span>超时（毫秒）</span><input aria-label={`DNS 服务器 ${index + 1} 超时`} type="number" min={0} value={typeof object.timeoutMs === "number" ? object.timeoutMs : ""} placeholder="4000" onChange={(event) => patchServer(index, { timeoutMs: event.target.value === "" ? undefined : Math.max(0, Number(event.target.value) || 0) })} /></label>
                <div className="xray-dns-server-toggles">
                  <Toggle checked={object.skipFallback === true} onChange={(next) => patchServer(index, { skipFallback: next || undefined })} label="跳过回退" />
                  <Toggle checked={object.finalQuery === true} onChange={(next) => patchServer(index, { finalQuery: next || undefined })} label="最终查询" />
                  <Toggle checked={object.disableCache === true} onChange={(next) => patchServer(index, { disableCache: next || undefined })} label="禁用缓存" />
                  <Toggle checked={object.serveStale === true} onChange={(next) => patchServer(index, { serveStale: next || undefined })} label="过期应答" />
                </div>
              </div> : null}
            </div>;
          })}
        </div>}
      </section>

      <section className="xray-dns-section">
        <div className="xray-dns-section-head">
          <span><strong>Hosts 映射</strong><small>静态解析，优先于上游查询</small></span>
          <div><Button variant="secondary" onClick={() => writeHosts([...hostRows, { domain: "", values: "" }])}><ListPlus size={15} />添加映射</Button></div>
        </div>
        {hostRows.length === 0 ? <div className="xray-dns-list-empty">暂无静态映射。</div> : <div className="xray-dns-rows">
          {hostRows.map((row, index) => <div className="xray-dns-row" key={index}>
            <input aria-label={`Hosts 域名 ${index + 1}`} value={row.domain} placeholder="example.com" onChange={(event) => writeHosts(hostRows.map((item, position) => position === index ? { ...item, domain: event.target.value } : item))} />
            <span className="xray-dns-row-arrow">→</span>
            <input aria-label={`Hosts 解析值 ${index + 1}`} value={row.values} placeholder="203.0.113.10, 2001:db8::1" onChange={(event) => writeHosts(hostRows.map((item, position) => position === index ? { ...item, values: event.target.value } : item))} />
            <IconButton label={`删除 Hosts 映射 ${index + 1}`} onClick={() => writeHosts(hostRows.filter((_, position) => position !== index))}><Trash2 size={15} /></IconButton>
          </div>)}
        </div>}
      </section>

      <section className="xray-dns-section">
        <div className="xray-dns-section-head">
          <span><strong>FakeDNS</strong><small>为域名分配假 IP，配合 sniffing 还原真实域名</small></span>
          <div><Button variant="secondary" onClick={() => setFakedns([...fakedns, { ipPool: "198.18.0.0/15", poolSize: 65535 }])}><Plus size={15} />添加地址池</Button></div>
        </div>
        {fakedns.length === 0 ? <div className="xray-dns-list-empty">未启用 FakeDNS。</div> : <div className="xray-dns-rows">
          {fakedns.map((pool, index) => <div className="xray-dns-row" key={index}>
            <input aria-label={`FakeDNS 地址池 ${index + 1}`} value={text(pool.ipPool)} placeholder="198.18.0.0/15" onChange={(event) => setFakedns(fakedns.map((item, position) => position === index ? { ...item, ipPool: event.target.value } : item))} />
            <input aria-label={`FakeDNS 池大小 ${index + 1}`} type="number" min={1} value={typeof pool.poolSize === "number" ? pool.poolSize : ""} placeholder="65535" onChange={(event) => setFakedns(fakedns.map((item, position) => position === index ? { ...item, poolSize: event.target.value === "" ? undefined : Number(event.target.value) } : item))} />
            <IconButton label={`删除 FakeDNS 地址池 ${index + 1}`} onClick={() => setFakedns(fakedns.filter((_, position) => position !== index))}><Trash2 size={15} /></IconButton>
          </div>)}
        </div>}
      </section>
    </div>}
  </div>;
}
