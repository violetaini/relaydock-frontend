import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  Check,
  Download,
  File as FileIcon,
  Folder,
  FolderOpen,
  FolderPlus,
  Home,
  Link2,
  Maximize2,
  Pencil,
  PlugZap,
  RefreshCw,
  Search,
  Terminal,
  TerminalSquare,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { api, ApiError, getToken } from "./api";
import { Button } from "./ui";
import "./webssh-panel.css";

export type WebSSHStatus = {
  enabled: boolean;
  plugin_enabled: boolean;
  agent_state: string;
  agent_detail?: string;
  ready: boolean;
  files_supported?: boolean;
  totp_enabled?: boolean;
};

type FileEntry = {
  name: string;
  path: string;
  is_dir: boolean;
  is_link?: boolean;
  link_dest?: string;
  size: number;
  mode: string;
  mod_time: string;
};

type DirectoryListingResponse = {
  success: boolean;
  path: string;
  parent: string;
  truncated?: boolean;
  entries: FileEntry[];
};

type TerminalState = "idle" | "connecting" | "online";

const MAX_PENDING_OUTPUT_BYTES = 256 * 1024;
const MAX_TERMINAL_FRAME_BYTES = 8 * 1024;

const QUICK_COMMANDS: Array<{ label: string; command: string }> = [
  { label: "ls -la", command: "ls -la\n" },
  { label: "df -h", command: "df -h\n" },
  { label: "free -h", command: "free -h\n" },
  { label: "uname -a", command: "uname -a\n" },
  { label: "uptime", command: "uptime\n" },
];

function statusError(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

function formatWebSSHDetail(detail?: string): string {
  if (!detail) return "";
  if (detail === "master_url_not_https") {
    return "Agent 连接的 Master 地址不是 HTTPS，请改为 HTTPS 后重启 Agent";
  }
  if (detail.startsWith("config_permissions:")) {
    return `Agent 配置文件权限过宽（${detail}），请升级 Agent 至 v0.4.21+（会自动收紧为 0600）或手动执行 chmod 600`;
  }
  return detail.replace(/_/g, " ");
}

function blockedReason(status: WebSSHStatus, serverName: string): string {
  if (!status.plugin_enabled) return "WebSSH 插件已在全局关闭。";
  if (!status.enabled) return `已按你的设置在「${serverName}」停用 WebSSH。`;
  if (status.agent_state === "offline") return "Agent 当前离线。";
  if (status.agent_state === "disabled") return "该服务器已通过本机配置关闭 WebSSH。";
  if (status.agent_state === "unsupported") return "Agent 版本或运行环境暂不支持 WebSSH。";
  return "";
}

function formatFileSize(bytes: number, isDir: boolean): string {
  if (isDir) return "目录";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function buildBreadcrumbs(dirPath: string): Array<{ label: string; path: string }> {
  if (!dirPath || dirPath === "/") {
    return [{ label: "/", path: "/" }];
  }
  const parts = dirPath.split("/").filter(Boolean);
  const crumbs: Array<{ label: string; path: string }> = [{ label: "/", path: "/" }];
  let current = "";
  for (const part of parts) {
    current += `/${part}`;
    crumbs.push({ label: part, path: current });
  }
  return crumbs;
}

function posixShellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

export default function WebSSHPanel({
  serverId,
  serverName,
  initialStatus,
  onUninstalled,
}: {
  serverId: number;
  serverName: string;
  initialStatus: WebSSHStatus;
  onUninstalled?: () => void;
}) {
  const [status, setStatus] = useState(initialStatus);
  const [state, setState] = useState<TerminalState>("idle");
  const [disconnected, setDisconnected] = useState(false);
  const [manualDisconnected, setManualDisconnected] = useState(false);
  const [reconnectIn, setReconnectIn] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [clipboardMessage, setClipboardMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [rendererReady, setRendererReady] = useState(false);
  const [rendererFailed, setRendererFailed] = useState(false);

  // Komari split file-explorer state
  const [filesOpen, setFilesOpen] = useState(Boolean(initialStatus.files_supported));
  const [mobilePane, setMobilePane] = useState<"terminal" | "files">("terminal");
  const [currentDir, setCurrentDir] = useState("~");
  const [pathInput, setPathInput] = useState("~");
  const [parentDir, setParentDir] = useState("");
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [fileFilter, setFileFilter] = useState("");
  const [filesLoading, setFilesLoading] = useState(false);
  const [filesLoadedOnce, setFilesLoadedOnce] = useState(false);
  const [fileError, setFileError] = useState("");
  const [transferStatus, setTransferStatus] = useState("");
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [confirmDeletePath, setConfirmDeletePath] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const viewport = useRef<HTMLDivElement | null>(null);
  const renderer = useRef<HTMLIFrameElement | null>(null);
  const terminalPort = useRef<MessagePort | null>(null);
  const rendererReadyRef = useRef(false);
  const terminalOnline = useRef(false);
  const pendingOutput = useRef<{ frames: ArrayBuffer[]; bytes: number }>({ frames: [], bytes: 0 });
  const socketRef = useRef<WebSocket | null>(null);
  const sessionAbort = useRef<AbortController | null>(null);
  const initialFilesRequested = useRef(false);
  const sizeRef = useRef<{ rows: number; cols: number } | null>(null);
  const mounted = useRef(true);
  const onUninstalledRef = useRef(onUninstalled);
  onUninstalledRef.current = onUninstalled;
  const statusRef = useRef(status);
  statusRef.current = status;
  const manualDisconnectRef = useRef(false);
  const reconnectAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const connectRef = useRef<() => Promise<void>>(async () => {});
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const path = `/api/admin/plugins/webssh/${serverId}`;

  const clearReconnectTimers = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setReconnectIn(null);
  }, []);

  useEffect(() => {
    setStatus(initialStatus);
    if (initialStatus.files_supported) {
      setFilesOpen(true);
    }
  }, [initialStatus]);

  useEffect(() => {
    mounted.current = true;
    manualDisconnectRef.current = false;
    initialFilesRequested.current = false;
    reconnectAttemptRef.current = 0;
    clearReconnectTimers();
    setDisconnected(false);
    setManualDisconnected(false);
    setFilesLoadedOnce(false);
    setEntries([]);
    setCurrentDir("~");
    setPathInput("~");
    setFileError("");
    const request = new AbortController();
    void api.get<WebSSHStatus>(path, { signal: request.signal }).then((updated) => {
      if (mounted.current && !request.signal.aborted) {
        setStatus(updated);
        if (updated.files_supported) {
          setFilesOpen(true);
        }
      }
    }).catch((error) => {
      if (mounted.current && error instanceof ApiError && error.status === 404) onUninstalledRef.current?.();
    });
    return () => {
      mounted.current = false;
      clearReconnectTimers();
      request.abort();
      sessionAbort.current?.abort();
      sessionAbort.current = null;
      socketRef.current?.close();
      socketRef.current = null;
      terminalOnline.current = false;
      pendingOutput.current = { frames: [], bytes: 0 };
      terminalPort.current?.close();
    };
  }, [clearReconnectTimers, path]);

  useEffect(() => {
    if (!status.ready || rendererReady) return;
    const timer = window.setTimeout(() => {
      if (mounted.current && !rendererReady) setRendererFailed(true);
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [rendererReady, status.ready]);

  const loadDirectory = useCallback(async (targetDir = "~") => {
    if (!status.files_supported || !status.enabled || !status.plugin_enabled || status.agent_state !== "ready") {
      return;
    }
    setFilesLoading(true);
    setFileError("");
    try {
      const resp = await api.get<DirectoryListingResponse>(
        `${path}/files?path=${encodeURIComponent(targetDir || "~")}`,
      );
      if (!mounted.current) return;
      const nextPath = typeof resp?.path === "string" && resp.path ? resp.path : targetDir || "~";
      setCurrentDir(nextPath);
      setPathInput(nextPath);
      setParentDir(typeof resp?.parent === "string" ? resp.parent : "");
      setEntries(Array.isArray(resp?.entries) ? resp.entries : []);
      setFilesLoadedOnce(true);
      setConfirmDeletePath(null);
      setRenamingPath(null);
    } catch (error) {
      if (mounted.current) {
        setFileError(statusError(error, "读取目录失败"));
      }
    } finally {
      if (mounted.current) {
        setFilesLoading(false);
      }
    }
  }, [path, status.agent_state, status.enabled, status.files_supported, status.plugin_enabled]);

  useEffect(() => {
    if (!status.ready || !status.files_supported) {
      initialFilesRequested.current = false;
    } else if (filesOpen && !initialFilesRequested.current) {
      initialFilesRequested.current = true;
      void loadDirectory();
    }
  }, [filesOpen, loadDirectory, status.files_supported, status.ready]);

  const scheduleAutoReconnect = useCallback((reason?: string) => {
    if (!mounted.current || manualDisconnectRef.current || !statusRef.current.ready) {
      return;
    }
    clearReconnectTimers();
    const delaysMs = [1500, 3000, 5000, 8000, 10000];
    const delayMs = delaysMs[Math.min(reconnectAttemptRef.current, delaysMs.length - 1)];
    reconnectAttemptRef.current += 1;
    let remainingSec = Math.max(1, Math.ceil(delayMs / 1000));
    setReconnectIn(remainingSec);
    if (reason) setMessage(reason);
    countdownTimerRef.current = window.setInterval(() => {
      remainingSec = Math.max(1, remainingSec - 1);
      if (mounted.current) setReconnectIn(remainingSec);
    }, 1000);
    reconnectTimerRef.current = window.setTimeout(() => {
      clearReconnectTimers();
      if (mounted.current && !manualDisconnectRef.current && statusRef.current.ready) {
        void connectRef.current();
      }
    }, delayMs);
  }, [clearReconnectTimers]);

  function closeSession(reason?: string, options?: { manual?: boolean; stopReconnect?: boolean }) {
    socketRef.current = null;
    terminalOnline.current = false;
    pendingOutput.current = { frames: [], bytes: 0 };
    if (!mounted.current) return;
    setState("idle");
    terminalPort.current?.postMessage({ type: "status", online: false });
    if (options?.manual || options?.stopReconnect) {
      manualDisconnectRef.current = true;
      clearReconnectTimers();
      setDisconnected(true);
      setManualDisconnected(true);
      setMessage(reason ?? "已断开连接");
      return;
    }
    setDisconnected(true);
    setManualDisconnected(false);
    if (statusRef.current.ready) {
      scheduleAutoReconnect(reason || "终端连接已断开");
    } else if (reason) {
      setMessage(reason);
    }
  }

  function postResize() {
    if (terminalOnline.current && socketRef.current?.readyState === WebSocket.OPEN && sizeRef.current) {
      socketRef.current.send(JSON.stringify(sizeRef.current));
    }
  }

  async function handleTerminalClipboard(port: MessagePort, selection?: string) {
    if (document.activeElement !== renderer.current || navigator.userActivation?.isActive === false) return;
    const socket = socketRef.current;
    if (selection === undefined && (!terminalOnline.current || socket?.readyState !== WebSocket.OPEN)) return;
    setClipboardMessage("");
    try {
      if (selection !== undefined) {
        await navigator.clipboard.writeText(selection);
      } else {
        const text = await navigator.clipboard.readText();
        if (text && port === terminalPort.current && terminalOnline.current &&
            socket === socketRef.current && socket?.readyState === WebSocket.OPEN) {
          port.postMessage({ type: "clipboard-text", data: text });
        }
      }
    } catch {
      if (port === terminalPort.current) {
        setClipboardMessage(selection === undefined
          ? "无法读取剪贴板，可用 Ctrl+V 或 ⌘V 粘贴。"
          : "无法写入剪贴板，可用 Ctrl+C 或 ⌘C 复制。");
      }
    }
  }

  function connectRenderer() {
    const win = renderer.current?.contentWindow;
    if (!win) return;
    terminalPort.current?.close();
    const channel = new MessageChannel();
    terminalPort.current = channel.port1;
    rendererReadyRef.current = false;
    setRendererReady(false);
    setRendererFailed(false);
    channel.port1.onmessage = (event) => {
      if (terminalPort.current !== channel.port1) return;
      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (data.type === "ready") {
        if (typeof data.rows === "number" && typeof data.cols === "number") {
          sizeRef.current = { rows: data.rows, cols: data.cols };
        }
        rendererReadyRef.current = true;
        setRendererReady(true);
        setRendererFailed(false);
        channel.port1.postMessage({ type: "status", online: terminalOnline.current });
        for (const buffer of pendingOutput.current.frames) {
          channel.port1.postMessage({ type: "output", data: buffer }, [buffer]);
        }
        pendingOutput.current = { frames: [], bytes: 0 };
        postResize();
        if (terminalOnline.current) renderer.current?.focus();
        return;
      }
      if (data.type === "size" && typeof data.rows === "number" && typeof data.cols === "number") {
        sizeRef.current = { rows: data.rows, cols: data.cols };
        postResize();
        return;
      }
      if (data.type === "clipboard-copy" && typeof data.data === "string" && data.data) {
        void handleTerminalClipboard(channel.port1, data.data);
        return;
      }
      if (data.type === "clipboard-paste") {
        void handleTerminalClipboard(channel.port1);
        return;
      }
      if (data.type === "input" && typeof data.data === "string" && terminalOnline.current && socketRef.current?.readyState === WebSocket.OPEN) {
        const bytes = new TextEncoder().encode(data.data);
        for (let offset = 0; offset < bytes.length; offset += MAX_TERMINAL_FRAME_BYTES) {
          socketRef.current.send(bytes.subarray(offset, offset + MAX_TERMINAL_FRAME_BYTES));
        }
      }
    };
    win.postMessage("relaydock-terminal-v1", "*", [channel.port2]);
  }

  async function changeNodeSetting() {
    setSaving(true);
    setMessage("");
    try {
      const saved = await api.put<WebSSHStatus>(path, { enabled: !status.enabled });
      setStatus(saved);
      if (!saved.enabled) {
        manualDisconnectRef.current = true;
        clearReconnectTimers();
        sessionAbort.current?.abort();
        socketRef.current?.close();
        closeSession("", { manual: true });
      } else {
        manualDisconnectRef.current = false;
        setDisconnected(false);
        setManualDisconnected(false);
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        onUninstalledRef.current?.();
        return;
      }
      setMessage(statusError(error, "更新节点终端设置失败"));
    } finally {
      setSaving(false);
    }
  }

  function disconnect() {
    manualDisconnectRef.current = true;
    clearReconnectTimers();
    sessionAbort.current?.abort();
    sessionAbort.current = null;
    setSaving(false);
    const sock = socketRef.current;
    socketRef.current = null;
    sock?.close();
    closeSession("已手动断开连接", { manual: true });
  }

  async function connect() {
    if (!statusRef.current.ready || socketRef.current || sessionAbort.current) return;
    manualDisconnectRef.current = false;
    clearReconnectTimers();
    setManualDisconnected(false);
    setSaving(true);
    setMessage("");
    setState("connecting");
    const sessionRequest = new AbortController();
    sessionAbort.current = sessionRequest;
    try {
      const session = await api.post<{ ticket: string }>(`${path}/sessions`, {}, { signal: sessionRequest.signal });
      if (!mounted.current || sessionRequest.signal.aborted) return;
      let openedReady = false;
      const socket = new WebSocket(`wss://${location.host}/api/plugins/webssh/browser`);
      socket.binaryType = "arraybuffer";
      socketRef.current = socket;
      socket.onopen = () => {
        if (socketRef.current === socket) socket.send(session.ticket);
      };
      socket.onmessage = (event) => {
        if (socketRef.current !== socket) return;
        if (typeof event.data === "string") {
          if (event.data === "ready") {
            openedReady = true;
            terminalOnline.current = true;
            reconnectAttemptRef.current = 0;
            clearReconnectTimers();
            setDisconnected(false);
            setManualDisconnected(false);
            setMessage("");
            setState("online");
            if (rendererReadyRef.current) {
              terminalPort.current?.postMessage({ type: "status", online: true });
              renderer.current?.focus();
            }
            postResize();
            return;
          }
          if (event.data) setMessage(event.data);
          return;
        }
        const buffer = event.data;
        if (buffer instanceof ArrayBuffer) {
          const pending = pendingOutput.current;
          if (rendererReadyRef.current) {
            terminalPort.current?.postMessage({ type: "output", data: buffer }, [buffer]);
          } else if (pending.bytes + buffer.byteLength <= MAX_PENDING_OUTPUT_BYTES) {
            pending.frames.push(buffer);
            pending.bytes += buffer.byteLength;
          }
        }
      };
      socket.onclose = (event) => {
        if (socketRef.current !== socket) return;
        if (event?.reason === "terminal session replaced") {
          closeSession("此节点的终端已在另一窗口打开。", { stopReconnect: true });
          return;
        }
        closeSession(event?.reason || (!openedReady ? "终端连接已关闭" : "终端连接已断开"));
      };
    } catch (error) {
      if (!mounted.current || sessionRequest.signal.aborted) return;
      if (error instanceof ApiError && error.status === 404) {
        onUninstalledRef.current?.();
        return;
      }
      if (error instanceof ApiError && error.status === 429) {
        closeSession("面板的终端连接已满，请关闭其他节点的终端后重试。", { stopReconnect: true });
        return;
      }
      if (error instanceof ApiError && (error.status === 401 || error.status === 403 || error.status === 409)) {
        closeSession(error.status === 409 ? "此节点已有终端连接。" : "当前登录没有终端权限。", { stopReconnect: true });
        return;
      }
      closeSession(statusError(error, "无法建立终端连接"));
    } finally {
      if (sessionAbort.current === sessionRequest) {
        sessionAbort.current = null;
        if (mounted.current) setSaving(false);
      }
    }
  }
  connectRef.current = connect;

  useEffect(() => {
    if (status.ready && state === "idle" && !manualDisconnectRef.current && reconnectTimerRef.current === null && !disconnected) {
      void connectRef.current();
    }
  }, [disconnected, state, status.ready]);

  async function fullscreen() {
    const element = viewport.current;
    if (!element?.requestFullscreen) return;
    if (document.fullscreenElement) await document.exitFullscreen();
    else await element.requestFullscreen();
  }

  function sendTerminalCommand(cmd: string) {
    if (state !== "online" || socketRef.current?.readyState !== WebSocket.OPEN) return;
    socketRef.current.send(new TextEncoder().encode(cmd));
    renderer.current?.focus();
  }

  async function createFolder() {
    const trimmed = newFolderName.trim().replace(/^\/+|\/+$/g, "");
    if (!trimmed) return;
    const base = currentDir === "/" ? "" : currentDir;
    const targetPath = `${base}/${trimmed}`;
    setFileError("");
    try {
      await api.post(`${path}/files`, { action: "mkdir", path: targetPath });
      setNewFolderName("");
      setCreatingFolder(false);
      await loadDirectory(currentDir);
    } catch (error) {
      setFileError(statusError(error, "新建文件夹失败"));
    }
  }

  async function commitRename(entry: FileEntry) {
    const trimmed = renameValue.trim();
    if (!trimmed || trimmed === entry.name || trimmed.includes("/")) {
      setRenamingPath(null);
      return;
    }
    const parent = entry.path.slice(0, entry.path.lastIndexOf("/")) || "/";
    const targetPath = parent === "/" ? `/${trimmed}` : `${parent}/${trimmed}`;
    setFileError("");
    try {
      await api.post(`${path}/files`, { action: "rename", path: entry.path, target: targetPath });
      setRenamingPath(null);
      await loadDirectory(currentDir);
    } catch (error) {
      setFileError(statusError(error, "重命名失败"));
    }
  }

  async function deleteEntry(entry: FileEntry) {
    setFileError("");
    try {
      await api.delete(`${path}/files?path=${encodeURIComponent(entry.path)}&recursive=1`);
      setConfirmDeletePath(null);
      await loadDirectory(currentDir);
    } catch (error) {
      setFileError(statusError(error, "删除失败"));
    }
  }

  async function downloadFile(entry: FileEntry) {
    if (entry.is_dir) return;
    setFileError("");
    setTransferStatus(`正在下载 ${entry.name}...`);
    try {
      const headers = new Headers();
      const token = getToken();
      if (token) headers.set("Authorization", `Bearer ${token}`);
      const response = await fetch(`${path}/files/download?path=${encodeURIComponent(entry.path)}`, { headers });
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        let detail = "下载文件失败";
        try {
          const parsed = JSON.parse(text) as { error?: string };
          if (parsed.error) detail = parsed.error;
        } catch {
          if (text.trim()) detail = text.trim();
        }
        throw new Error(detail);
      }
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = blobUrl;
      anchor.download = entry.name;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
    } catch (error) {
      setFileError(error instanceof Error ? error.message : "下载文件失败");
    } finally {
      setTransferStatus("");
    }
  }

  async function uploadFiles(fileList: FileList | File[]) {
    const items = Array.from(fileList);
    if (items.length === 0) return;
    const uploadDir = currentDir === "~" ? "" : currentDir;
    if (!uploadDir.startsWith("/")) {
      setFileError("请先加载或进入目标绝对路径后再上传文件。");
      return;
    }
    setFileError("");
    try {
      for (let idx = 0; idx < items.length; idx += 1) {
        const file = items[idx];
        setTransferStatus(`正在上传 ${file.name} (${idx + 1}/${items.length})...`);
        const form = new FormData();
        form.append("dir", uploadDir);
        form.append("file", file, file.name);
        await api.post(`${path}/files/upload?dir=${encodeURIComponent(uploadDir)}`, form, {
          timeoutMs: 120_000,
        });
      }
      await loadDirectory(uploadDir);
    } catch (error) {
      setFileError(statusError(error, "上传文件失败"));
    } finally {
      setTransferStatus("");
    }
  }

  const blocked = blockedReason(status, serverName);
  const breadcrumbs = useMemo(() => buildBreadcrumbs(currentDir === "~" ? "/" : currentDir), [currentDir]);
  const filteredEntries = useMemo(() => {
    const needle = fileFilter.trim().toLowerCase();
    if (!needle) return entries;
    return entries.filter((entry) => entry.name.toLowerCase().includes(needle));
  }, [entries, fileFilter]);

  const statusTone = blocked || (disconnected && state === "idle")
    ? "is-blocked"
    : state === "online"
      ? "is-online"
      : state === "connecting" || (status.ready && state === "idle")
        ? "is-connecting"
        : "";
  const statusLabel = blocked
    ? "未就绪"
    : state === "online"
      ? "已连接"
      : state === "connecting"
        ? "正在连接"
        : disconnected
          ? (manualDisconnected ? "已断开" : reconnectIn !== null ? `已断开 · ${reconnectIn}s 后自动重连` : "已断开")
          : status.ready
            ? "正在准备终端"
            : "未连接";

  return (
    <div className="webssh-panel" ref={viewport}>
      <div className="webssh-topbar">
        <div className="webssh-identity">
          <span className="webssh-icon-box" aria-hidden="true">
            <TerminalSquare size={18} />
          </span>
          <div className="webssh-identity-meta">
            <div className="webssh-identity-title">
              <strong>{serverName}</strong>
              <span className={`webssh-status-badge ${statusTone}`} role="status">
                {statusLabel}
              </span>
            </div>
          </div>
        </div>

        <div className="webssh-topbar-actions">
          {state === "online" || state === "connecting" ? (
            <Button type="button" variant="secondary" onClick={disconnect}>
              <X size={15} />
              断开连接
            </Button>
          ) : status.ready && state === "idle" && disconnected ? (
            <Button type="button" className="webssh-primary-action" disabled={saving} onClick={() => void connect()}>
              <PlugZap size={15} />
              重新连接
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            className={`webssh-files-toggle-desktop${filesOpen ? " is-active" : ""}`}
            onClick={() => {
              const next = !filesOpen;
              setFilesOpen(next);
              if (next) setMobilePane("files");
            }}
          >
            <FolderOpen size={15} />
            文件管理
          </Button>
          {state === "online" ? (
            <Button type="button" variant="ghost" onClick={() => void fullscreen()}>
              <Maximize2 size={15} />
              全屏
            </Button>
          ) : null}
          <Button type="button" variant="secondary" disabled={saving} onClick={() => void changeNodeSetting()}>
            {status.enabled ? "关闭此 Agent 的 WebSSH" : "启用此 Agent 的 WebSSH"}
          </Button>
        </div>
      </div>

      {status.ready ? (
        <div className="webssh-toolbar-strip">
          <div className="webssh-quick-cmds">
            <span className="webssh-quick-label">快捷指令</span>
            {QUICK_COMMANDS.map((item) => (
              <button
                key={item.label}
                type="button"
                className="webssh-cmd-chip"
                disabled={state !== "online"}
                onClick={() => sendTerminalCommand(item.command)}
              >
                {item.label}
              </button>
            ))}
          </div>
          {state === "online" ? (
            <div className="webssh-search-box">
              <input
                aria-label="搜索终端"
                placeholder="搜索终端输出..."
                maxLength={256}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && search) terminalPort.current?.postMessage({ type: "find", query: search });
                }}
              />
              <Button
                variant="ghost"
                aria-label="查找下一个"
                disabled={!search}
                onClick={() => terminalPort.current?.postMessage({ type: "find", query: search })}
              >
                <Search size={15} />
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {blocked ? (
        <div className="webssh-banner-notice" role="status">
          <span>
            {blocked}
            {status.agent_state === "unsupported" && status.agent_detail
              ? `（${formatWebSSHDetail(status.agent_detail)}）`
              : ""}
          </span>
        </div>
      ) : null}
      {message ? (
        <div className={`webssh-banner-notice${disconnected && state === "idle" ? "" : " is-info"}`} role="status">
          <span>
            {message}
            {disconnected && !manualDisconnected && reconnectIn !== null ? `（${reconnectIn} 秒后自动重连...）` : ""}
          </span>
        </div>
      ) : null}
      {status.ready && rendererFailed ? (
        <div className="webssh-banner-notice" role="alert">
          <span>终端组件未能启动，请重新打开终端。</span>
        </div>
      ) : null}

      {filesOpen ? (
        <div className="webssh-mobile-switch" role="tablist" aria-label="终端与文件视图切换">
          <button
            type="button"
            className={mobilePane === "terminal" ? "is-active" : ""}
            onClick={() => setMobilePane("terminal")}
          >
            终端控制台
          </button>
          <button
            type="button"
            className={mobilePane === "files" ? "is-active" : ""}
            onClick={() => setMobilePane("files")}
          >
            远程文件管理
          </button>
        </div>
      ) : null}

      <div
        className={`webssh-workbench${filesOpen ? " with-files" : ""}`}
        data-mobile-pane={filesOpen ? mobilePane : "terminal"}
      >
        {filesOpen ? (
          <section
            aria-label="远程文件管理"
            className={`webssh-files-pane${dragActive ? " is-drag-active" : ""}`}
            onDragOver={(event) => {
              if (!status.files_supported || !status.ready) return;
              event.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragActive(false);
              if (event.dataTransfer?.files?.length) {
                void uploadFiles(event.dataTransfer.files);
              }
            }}
          >
            <div className="webssh-files-header">
              <div className="webssh-files-title-row">
                <strong>
                  <FolderOpen size={15} />
                  文件浏览器
                </strong>
                <div className="webssh-files-quick-actions">
                  <button
                    type="button"
                    className="webssh-mini-btn"
                    title="主目录"
                    disabled={!status.files_supported || !status.ready || filesLoading}
                    onClick={() => void loadDirectory("~")}
                  >
                    <Home size={13} />
                  </button>
                  <button
                    type="button"
                    className="webssh-mini-btn"
                    title="上级目录"
                    disabled={!status.files_supported || !status.ready || !parentDir || filesLoading}
                    onClick={() => parentDir && void loadDirectory(parentDir)}
                  >
                    <ArrowUp size={13} />
                  </button>
                  <button
                    type="button"
                    className="webssh-mini-btn"
                    title="刷新目录"
                    disabled={!status.files_supported || !status.ready || filesLoading}
                    onClick={() => void loadDirectory(currentDir)}
                  >
                    <RefreshCw size={13} />
                  </button>
                  <button
                    type="button"
                    className="webssh-mini-btn"
                    disabled={!status.files_supported || !status.ready}
                    onClick={() => {
                      setCreatingFolder((prev) => !prev);
                      setNewFolderName("");
                    }}
                  >
                    <FolderPlus size={13} />
                    新建文件夹
                  </button>
                  <button
                    type="button"
                    className="webssh-mini-btn is-primary"
                    disabled={!status.files_supported || !status.ready}
                    onClick={() => uploadInputRef.current?.click()}
                  >
                    <Upload size={13} />
                    上传文件
                  </button>
                  <input
                    ref={uploadInputRef}
                    type="file"
                    multiple
                    aria-label="选择上传文件"
                    hidden
                    onChange={(event) => {
                      if (event.target.files?.length) {
                        void uploadFiles(event.target.files);
                      }
                      event.target.value = "";
                    }}
                  />
                </div>
              </div>

              <form
                className="webssh-path-bar"
                onSubmit={(event) => {
                  event.preventDefault();
                  void loadDirectory(pathInput);
                }}
              >
                <input
                  aria-label="远程目录路径"
                  value={pathInput}
                  onChange={(event) => setPathInput(event.target.value)}
                  placeholder="/root"
                />
                <button
                  type="submit"
                  className="webssh-mini-btn"
                  disabled={!status.files_supported || !status.ready || filesLoading}
                >
                  跳转
                </button>
                {state === "online" && currentDir.startsWith("/") ? (
                  <button
                    type="button"
                    className="webssh-mini-btn"
                    title="在终端进入此目录"
                    onClick={() => sendTerminalCommand(`cd ${posixShellQuote(currentDir)}\n`)}
                  >
                    <Terminal size={13} />
                  </button>
                ) : null}
              </form>

              <div className="webssh-breadcrumbs" aria-label="目录面包屑">
                {breadcrumbs.map((crumb, idx) => (
                  <span key={crumb.path}>
                    {idx > 1 ? "/" : ""}
                    <button type="button" onClick={() => void loadDirectory(crumb.path)}>
                      {crumb.label}
                    </button>
                  </span>
                ))}
              </div>

              <div className="webssh-files-filter-row">
                <input
                  aria-label="筛选文件或目录"
                  value={fileFilter}
                  onChange={(event) => setFileFilter(event.target.value)}
                  placeholder="筛选当前目录文件或文件夹..."
                />
              </div>
            </div>

            {creatingFolder ? (
              <div className="webssh-inline-form">
                <input
                  aria-label="新文件夹名称"
                  value={newFolderName}
                  onChange={(event) => setNewFolderName(event.target.value)}
                  placeholder="输入文件夹名称..."
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void createFolder();
                    } else if (event.key === "Escape") {
                      setCreatingFolder(false);
                    }
                  }}
                />
                <button type="button" className="webssh-mini-btn is-primary" onClick={() => void createFolder()}>
                  创建
                </button>
                <button type="button" className="webssh-mini-btn" onClick={() => setCreatingFolder(false)}>
                  取消
                </button>
              </div>
            ) : null}

            {transferStatus ? (
              <div className="webssh-file-transfer-bar" role="status">
                {transferStatus}
              </div>
            ) : null}

            {fileError ? (
              <div className="webssh-banner-notice" role="alert">
                <span>{fileError}</span>
                <button type="button" className="webssh-mini-btn" onClick={() => void loadDirectory(currentDir)}>
                  重试
                </button>
              </div>
            ) : null}

            <div className="webssh-file-list-scroll">
              {!status.files_supported ? (
                <div className="webssh-files-empty">
                  <FolderOpen size={24} />
                  <strong>当前 Agent 暂不支持远程文件管理</strong>
                  <span>请升级节点 Agent 到 v0.4.20 及以上版本后，即可直接在此浏览目录与上传/下载文件。</span>
                </div>
              ) : !status.ready ? (
                <div className="webssh-files-empty">
                  <Folder size={22} />
                  <strong>节点终端未就绪</strong>
                  <span>启用插件、节点开关并确保 Agent 在线后可浏览远程文件。</span>
                </div>
              ) : filesLoading && !filesLoadedOnce ? (
                <div className="webssh-files-empty">
                  <span>正在加载目录内容...</span>
                </div>
              ) : filteredEntries.length === 0 ? (
                <div className="webssh-files-empty">
                  <Folder size={22} />
                  <span>{fileFilter ? "没有匹配的条目" : "当前目录为空"}</span>
                  <span>可将本地文件直接拖拽到此处上传</span>
                </div>
              ) : (
                <div className="webssh-file-list">
                  {filteredEntries.map((entry) => {
                    const isRenaming = renamingPath === entry.path;
                    const isConfirmingDelete = confirmDeletePath === entry.path;
                    return (
                      <div key={entry.path} className="webssh-file-row">
                        <div className="webssh-file-main">
                          {isRenaming ? (
                            <div className="webssh-inline-form" style={{ flex: 1, padding: 0, border: 0, background: "transparent" }}>
                              <input
                                aria-label="重命名文件"
                                value={renameValue}
                                onChange={(event) => setRenameValue(event.target.value)}
                                onKeyDown={(event) => {
                                  if (event.key === "Enter") {
                                    event.preventDefault();
                                    void commitRename(entry);
                                  } else if (event.key === "Escape") {
                                    setRenamingPath(null);
                                  }
                                }}
                              />
                              <button type="button" className="webssh-row-icon-btn" aria-label="确认重命名" onClick={() => void commitRename(entry)}>
                                <Check size={14} />
                              </button>
                              <button type="button" className="webssh-row-icon-btn" aria-label="取消重命名" onClick={() => setRenamingPath(null)}>
                                <X size={14} />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="webssh-file-trigger"
                              onClick={() => {
                                if (entry.is_dir) void loadDirectory(entry.path);
                              }}
                            >
                              {entry.is_dir ? (
                                <Folder size={16} className="webssh-file-icon is-dir" />
                              ) : entry.is_link ? (
                                <Link2 size={16} className="webssh-file-icon" />
                              ) : (
                                <FileIcon size={16} className="webssh-file-icon" />
                              )}
                              <div className="webssh-file-name-wrap">
                                <span className="webssh-file-name" title={entry.path}>
                                  {entry.name}
                                  {entry.is_link && entry.link_dest ? ` -> ${entry.link_dest}` : ""}
                                </span>
                                <span className="webssh-file-meta">
                                  <span>{entry.mode}</span>
                                  <span>{formatFileSize(entry.size, entry.is_dir)}</span>
                                  <span>{entry.mod_time}</span>
                                </span>
                              </div>
                            </button>
                          )}
                        </div>

                        {!isRenaming ? (
                          <div className="webssh-file-actions">
                            {isConfirmingDelete ? (
                              <>
                                <button
                                  type="button"
                                  className="webssh-mini-btn is-danger"
                                  onClick={() => void deleteEntry(entry)}
                                >
                                  确认删除
                                </button>
                                <button
                                  type="button"
                                  className="webssh-mini-btn"
                                  onClick={() => setConfirmDeletePath(null)}
                                >
                                  取消
                                </button>
                              </>
                            ) : (
                              <>
                                {!entry.is_dir ? (
                                  <button
                                    type="button"
                                    className="webssh-row-icon-btn"
                                    aria-label={`下载 ${entry.name}`}
                                    title="下载"
                                    onClick={() => void downloadFile(entry)}
                                  >
                                    <Download size={14} />
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  className="webssh-row-icon-btn"
                                  aria-label={`重命名 ${entry.name}`}
                                  title="重命名"
                                  onClick={() => {
                                    setRenamingPath(entry.path);
                                    setRenameValue(entry.name);
                                    setConfirmDeletePath(null);
                                  }}
                                >
                                  <Pencil size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="webssh-row-icon-btn is-danger"
                                  aria-label={`删除 ${entry.name}`}
                                  title="删除"
                                  onClick={() => setConfirmDeletePath(entry.path)}
                                >
                                  <Trash2 size={14} />
                                </button>
                              </>
                            )}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        ) : null}

        <div className="webssh-terminal-shell">
          <div className="webssh-terminal-stage">
            <iframe
              ref={renderer}
              className="webssh-viewport"
              sandbox="allow-scripts"
              src="/api/plugins/webssh/renderer"
              title={`${serverName} 终端`}
              hidden={!status.ready && state === "idle"}
              onLoad={connectRenderer}
            />
          </div>
          <div className="webssh-terminal-footer">
            <span role="status">{clipboardMessage || "WebSSH · TLS"}</span>
            <span>{status.files_supported ? "远程文件管理已开启" : "仅终端模式（升级 Agent 启用文件管理）"}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
