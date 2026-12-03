import { useEffect, useRef, useState, type FormEvent } from "react";
import { Maximize2, Search, TerminalSquare } from "lucide-react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { api, ApiError } from "./api";
import { Button, Field } from "./ui";
import "@xterm/xterm/css/xterm.css";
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
  ready: boolean;
  totp_enabled: boolean;
};

type Connection = "idle" | "connecting" | "online";

export default function WebSSHPanel({ serverId, serverName, initialStatus }: {
  serverId: number;
  serverName: string;
  initialStatus: WebSSHStatus;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const terminalHost = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const searchRef = useRef<SearchAddon | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const ready = useRef(false);
  const [state, setState] = useState<Connection>("idle");
  const [code, setCode] = useState("");
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState(initialStatus);
  const [saving, setSaving] = useState(false);
  const path = `/api/admin/plugins/webssh/${serverId}`;

  useEffect(() => {
    if (saving) return;
    const request = new AbortController();
    const timer = window.setInterval(() => {
      void api.get<WebSSHStatus>(path, { signal: request.signal }).then((updated) => {
        if (!request.signal.aborted) setStatus(updated);
      }).catch(() => {});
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

  function sendSize() {
    const socket = socketRef.current;
    const terminal = terminalRef.current;
    if (!ready.current || !terminal || socket?.readyState !== WebSocket.OPEN) return;
    socket.send(JSON.stringify({ cols: Math.min(terminal.cols, 512), rows: Math.min(terminal.rows, 256) }));
  }

  useEffect(() => {
    if (!terminalHost.current) return;
    const terminal = new Terminal({
      allowProposedApi: false,
      disableStdin: true,
      cursorBlink: true,
      scrollback: 2000,
      fontSize: 14,
      fontFamily: "ui-monospace, Consolas, monospace",
      theme: { background: "#111318", foreground: "#dde2ed", cursor: "#dde2ed" },
    });
    const fit = new FitAddon();
    const searchAddon = new SearchAddon();
    terminal.loadAddon(fit);
    terminal.loadAddon(searchAddon);
    terminal.open(terminalHost.current);
    terminalRef.current = terminal;
    searchRef.current = searchAddon;
    // Terminal escape sequences cannot open links or access the browser clipboard.
    const noLinks = terminal.parser.registerOscHandler(8, () => true);
    const noClipboard = terminal.parser.registerOscHandler(52, () => true);
    const resize = new ResizeObserver(() => fit.fit());
    resize.observe(terminalHost.current);
    const size = terminal.onResize(sendSize);
    const input = terminal.onData((data) => {
      const socket = socketRef.current;
      if (!ready.current || socket?.readyState !== WebSocket.OPEN) return;
      const bytes = new TextEncoder().encode(data);
      if (bytes.length > 32768) {
        setMessage("单次粘贴最多 32 KB，请分段粘贴。");
        return;
      }
      if (socket.bufferedAmount + bytes.length > 131072) {
        socket.close();
        return;
      }
      for (let offset = 0; offset < bytes.length; offset += 8192) socket.send(bytes.subarray(offset, offset + 8192));
    });
    fit.fit();
    return () => {
      requestRef.current?.abort();
      const socket = socketRef.current;
      socketRef.current = null;
      socket?.close();
      ready.current = false;
      resize.disconnect();
      input.dispose();
      size.dispose();
      noLinks.dispose();
      noClipboard.dispose();
      terminal.dispose();
      terminalRef.current = null;
      searchRef.current = null;
    };
  }, []);

  async function connect(event: FormEvent) {
    event.preventDefault();
    if (requestRef.current || socketRef.current || !status.ready || !/^\d{6}$/.test(code)) return;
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
          if (terminalRef.current) {
            terminalRef.current.options.disableStdin = false;
            terminalRef.current.reset();
            terminalRef.current.focus();
          }
          sendSize();
        } else if (notice.data instanceof ArrayBuffer) {
          terminalRef.current?.write(new Uint8Array(notice.data));
        }
      };
      socket.onerror = () => {
        if (socketRef.current === socket) setMessage("终端连接失败。");
      };
      socket.onclose = () => {
        if (socketRef.current !== socket) return;
        socketRef.current = null;
        ready.current = false;
        if (terminalRef.current) terminalRef.current.options.disableStdin = true;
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
    {blocked ? <p role="status">{blocked}</p> : null}
    {status.ready && state === "idle" ? <form className="webssh-controls" onSubmit={connect}>
      <Field label="两步验证码"><input aria-label="两步验证码" type="password" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} /></Field>
      <Button type="submit" disabled={saving || !/^\d{6}$/.test(code)}>连接终端</Button>
    </form> : null}
    {state === "online" ? <div className="webssh-controls">
      <input aria-label="搜索终端" placeholder="搜索终端" value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && search) searchRef.current?.findNext(search); }} />
      <Button variant="ghost" aria-label="查找下一个" disabled={!search} onClick={() => searchRef.current?.findNext(search)}><Search size={16} /></Button>
      <Button variant="ghost" onClick={() => void fullscreen()}><Maximize2 size={16} />全屏</Button>
      <Button variant="secondary" onClick={() => socketRef.current?.close()}>断开</Button>
    </div> : null}
    {message ? <p role="status">{message}</p> : null}
    <div ref={terminalHost} className="webssh-viewport" hidden={!status.ready && state === "idle"} aria-label={`${serverName} 终端`} />
  </div>;
}
