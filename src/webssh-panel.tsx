import { useEffect, useRef, useState, type FormEvent } from "react";
import { Maximize2, Search, TerminalSquare } from "lucide-react";
import { api, ApiError } from "./api";
import { Button, Field } from "./ui";
import "./webssh-panel.css";

const agentNotReady = {
  offline: "Agent 当前离线。",
  unsupported: "Agent 版本或运行环境暂不支持 WebSSH。",
  checking: "正在核对 Agent 的 WebSSH 配置。",
  disabled: "该服务器已通过本机配置关闭 WebSSH。",
};
export type WebSSHStatus = {
  enabled: boolean;
  plugin_enabled: boolean;
  agent_state: keyof typeof agentNotReady | "ready";
  agent_detail?: string;
  ready: boolean;
  totp_enabled: boolean;
};

const agentDetailLabels: Record<string, string> = {
  channel_not_encrypted: "当前连接未完成加密密钥交换（请检查 Agent 配置的 master_public_key）。",
  agent_upgrade_required: "Agent 版本未上报 WebSSH 能力，请将 Agent 升级至 v0.4.19+。",
  master_url_not_https: "Agent 配置的 master_url 未使用 HTTPS，WebSSH 需要 HTTPS 域名连接。",
  master_public_key_missing: "Agent 缺少 master_public_key 公钥，无法建立签名加密通道。",
  not_root: "Agent 未以 root 权限运行，无法创建隔离终端。",
  empty_config_path: "Agent 启动参数缺少配置文件路径（-c）。",
  config_not_root_owned: "Agent 配置文件归属非 root，已按安全策略拒绝启动终端。",
  systemd_not_running: "目标服务器未使用 systemd 运行，当前无法拉起隔离终端服务。",
  missing_systemd_run: "服务器缺少 systemd-run，无法创建临时隔离终端。",
  missing_systemctl: "服务器缺少 systemctl，无法检查隔离终端进程状态。",
  missing_shell_tools: "服务器缺少 /usr/bin/env 或 /bin/sh。",
};

function formatWebSSHDetail(detail?: string): string {
  if (!detail) return "";
  if (agentDetailLabels[detail]) return agentDetailLabels[detail];
  if (detail.startsWith("config_permissions:")) {
    return `Agent 配置文件权限过宽（${detail.slice("config_permissions:".length)}），请收紧为 0600 并升级 Agent。`;
  }
  return `诊断详情：${detail}`;
}

type Connection = "idle" | "connecting" | "online";

export default function WebSSHPanel({ serverId, serverName, initialStatus, onUninstalled }: {
  serverId: number;
  serverName: string;
  initialStatus: WebSSHStatus;
  onUninstalled?: () => void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const renderer = useRef<HTMLIFrameElement>(null);
  const terminalPort = useRef<MessagePort | null>(null);
  const unavailable = useRef(onUninstalled);
  unavailable.current = onUninstalled;
  const socketRef = useRef<WebSocket | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const ready = useRef(false);
  const [state, setState] = useState<Connection>("idle");
  const [code, setCode] = useState("");
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState(initialStatus);
  const [saving, setSaving] = useState(false);
  const [rendererReady, setRendererReady] = useState(false);
  const [rendererFailed, setRendererFailed] = useState(false);
  const path = `/api/admin/plugins/webssh/${serverId}`;

  useEffect(() => {
    if (saving) return;
    const request = new AbortController();
    const timer = window.setInterval(() => {
      void api.get<WebSSHStatus>(path, { signal: request.signal }).then((updated) => {
        if (!request.signal.aborted) setStatus(updated);
      }).catch((error) => {
        if (!request.signal.aborted && error instanceof ApiError && error.status === 404) unavailable.current?.();
      });
    }, 5000);
    return () => { request.abort(); window.clearInterval(timer); };
  }, [path, saving]);

  async function changeNodeSetting() {
    setSaving(true);
    setMessage("");
    try {
      const saved = await api.put<WebSSHStatus>(path, { enabled: !status.enabled });
      setStatus(saved);
    } catch {
      setMessage("暂时无法保存该服务器的 WebSSH 设置，请重试。");
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    if (rendererReady) return;
    const timeout = window.setTimeout(() => setRendererFailed(true), 8000);
    return () => window.clearTimeout(timeout);
  }, [rendererReady]);

  useEffect(() => {
    return () => {
      requestRef.current?.abort();
      const socket = socketRef.current;
      socketRef.current = null;
      socket?.close();
      ready.current = false;
      terminalPort.current?.close();
      terminalPort.current = null;
    };
  }, []);

  function connectRenderer() {
    const child = renderer.current?.contentWindow;
    if (!child) return;
    if (terminalPort.current) {
      requestRef.current?.abort();
      socketRef.current?.close();
      terminalPort.current.close();
      setState("idle");
    }
    ready.current = false;
    setRendererReady(false);
    const { port1, port2 } = new MessageChannel();
    terminalPort.current = port1;
    port1.onmessage = ({ data: message }) => {
      if (terminalPort.current !== port1) return;
      if (message?.type === "ready") {
        setRendererReady(true);
        setRendererFailed(false);
        return;
      }
      const socket = socketRef.current;
      if (!ready.current || socket?.readyState !== WebSocket.OPEN) return;
      if (message?.type === "size" && Number.isInteger(message.cols) && Number.isInteger(message.rows) && message.cols >= 2 && message.rows >= 2) {
        socket.send(JSON.stringify({ cols: Math.min(message.cols, 512), rows: Math.min(message.rows, 256) }));
      }
      if (message?.type !== "input" || typeof message.data !== "string") return;
      const bytes = message.data.length <= 32768 ? new TextEncoder().encode(message.data) : null;
      if (!bytes || bytes.length > 32768) {
        setMessage("单次粘贴最多 32 KB，请分段粘贴。");
        return;
      }
      if (socket.bufferedAmount + bytes.length > 131072) {
        socket.close();
        return;
      }
      for (let offset = 0; offset < bytes.length; offset += 8192) socket.send(bytes.subarray(offset, offset + 8192));
    };
    // The sandbox has an opaque origin. The port goes only to this window and
    // carries terminal frames, never login credentials or session tickets.
    child.postMessage("relaydock-terminal-v1", "*", [port2]);
  }

  async function connect(event: FormEvent) {
    event.preventDefault();
    if (requestRef.current || socketRef.current || !rendererReady || !status.ready || !/^\d{6}$/.test(code)) return;
    if (location.protocol !== "https:") {
      setMessage("请通过 HTTPS 打开管理面板。");
      return;
    }
    const request = new AbortController();
    requestRef.current = request;
    setState("connecting");
    setMessage("");
    setCode("");
    try {
      const result = await api.post<{ ticket: string }>(`${path}/sessions`, { code }, { signal: request.signal });
      if (request.signal.aborted) return;
      const socket = new WebSocket(`wss://${location.host}/api/plugins/webssh/browser`);
      socket.binaryType = "arraybuffer";
      socketRef.current = socket;
      socket.onopen = () => {
        if (socketRef.current === socket) socket.send(result.ticket);
      };
      socket.onmessage = (notice) => {
        if (socketRef.current !== socket) return;
        if (notice.data === "ready") {
          ready.current = true;
          setState("online");
          terminalPort.current?.postMessage({ type: "status", online: true });
        } else if (notice.data instanceof ArrayBuffer && notice.data.byteLength <= 8192) {
          terminalPort.current?.postMessage({ type: "output", data: notice.data }, [notice.data]);
        }
      };
      socket.onerror = () => {
        if (socketRef.current === socket) setMessage("终端连接失败。");
      };
      socket.onclose = () => {
        if (socketRef.current !== socket) return;
        socketRef.current = null;
        ready.current = false;
        terminalPort.current?.postMessage({ type: "status", online: false });
        setState("idle");
        setMessage("会话已结束。重新连接需要新的动态码。");
      };
    } catch (error) {
      if (!request.signal.aborted) {
        setState("idle");
        setMessage(error instanceof ApiError && error.status === 429 ? "请求过多，请稍后再试。" : "验证失败，或该服务器已有终端会话。");
      }
    } finally {
      if (requestRef.current === request) requestRef.current = null;
    }
  }

  async function fullscreen() {
    try {
      if (document.fullscreenElement === viewport.current) await document.exitFullscreen();
      else await viewport.current?.requestFullscreen();
    } catch {
      setMessage("当前浏览器无法进入全屏。");
    }
  }

  const blocked = !status.enabled ? "面板已关闭该服务器的 WebSSH。"
    : !status.plugin_enabled ? "WebSSH 已在插件市场全局关闭。"
    : status.agent_state !== "ready" ? agentNotReady[status.agent_state]
    : !status.totp_enabled ? "请在账号安全设置中启用两步验证。" : "";

  return <div className="surface webssh-panel" ref={viewport}>
    <div className="webssh-header">
      <div><TerminalSquare size={18} /><strong>{serverName}</strong>
        <span role="status">{state === "online" ? "已连接" : state === "connecting" ? "正在连接" : "未连接"}</span>
      </div>
      <Button type="button" variant="secondary" disabled={saving} onClick={() => void changeNodeSetting()}>
        {status.enabled ? "关闭此 Agent 的 WebSSH" : "启用此 Agent 的 WebSSH"}
      </Button>
    </div>
    {blocked ? <p role="status">{blocked}{status.agent_state === "unsupported" && status.agent_detail ? `（${formatWebSSHDetail(status.agent_detail)}）` : ""}</p> : null}
    {status.ready && state === "idle" ? <form className="webssh-controls" onSubmit={connect}>
      <Field label="两步验证码"><input aria-label="两步验证码" type="password" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} /></Field>
      <Button type="submit" disabled={saving || !rendererReady || !/^\d{6}$/.test(code)}>连接终端</Button>
    </form> : null}
    {state === "online" ? <div className="webssh-controls">
      <input aria-label="搜索终端" placeholder="搜索终端" maxLength={256} value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => {
        if (event.key === "Enter" && search) terminalPort.current?.postMessage({ type: "find", query: search });
      }} />
      <Button variant="ghost" aria-label="查找下一个" disabled={!search} onClick={() => terminalPort.current?.postMessage({ type: "find", query: search })}><Search size={16} /></Button>
      <Button variant="ghost" onClick={() => void fullscreen()}><Maximize2 size={16} />全屏</Button>
      <Button variant="secondary" onClick={() => socketRef.current?.close()}>断开</Button>
    </div> : null}
    {message ? <p role="status">{message}</p> : null}
    {status.ready && rendererFailed ? <p role="alert">终端组件未能启动，请重新打开终端。</p> : null}
    <iframe ref={renderer} className="webssh-viewport" sandbox="allow-scripts"
      src="/api/plugins/webssh/renderer" title={`${serverName} 终端`} hidden={!status.ready && state === "idle"} onLoad={connectRenderer} />
  </div>;
}
