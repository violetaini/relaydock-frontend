import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Clipboard,
  Download,
  Eraser,
  File as FileIcon,
  FileArchive,
  FileCode2,
  FileImage,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Home,
  Keyboard,
  Link2,
  Lock,
  Maximize2,
  MoreHorizontal,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  PlugZap,
  Power,
  RefreshCw,
  Search,
  Server,
  Terminal,
  TerminalSquare,
  Trash2,
  Upload,
  X,
  Zap,
} from "lucide-react";
import { api, ApiError, getToken } from "./api";
import { useBranding } from "./brand";
import { Button } from "./ui";
import {
  fetchWebSSHQuickCommands,
  formatQuickCommandForSend,
  loadWebSSHQuickCommands,
  subscribeWebSSHQuickCommands,
  type WebSSHQuickCommand,
} from "./webssh-quick-commands";
import "./webssh-panel.css";

export type WebSSHStatus = {
  enabled: boolean;
  plugin_enabled: boolean;
  agent_state: string;
  agent_detail?: string;
  ready: boolean;
  files_supported?: boolean;
  totp_enabled?: boolean;
  capability?: string;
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
const TERMINAL_RTT_INTERVAL_MS = 3000;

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
  if (detail === "openwrt_cgroup_unavailable") return "当前 OpenWrt 的 procd 服务缺少支持终端会话清理的 cgroup v2";
  if (detail === "requires_openwrt_procd") return "需要通过 OpenWrt 的 procd 服务运行 Agent";
  if (detail === "openwrt_config_not_private") return "OpenWrt Agent 配置须由 root 持有，权限为 0600";
  if (detail === "windows_conpty_unavailable") return "需要 Windows 10 1809、Windows Server 2019 或更新版本";
  if (detail === "windows_powershell_unavailable") return "系统目录中找不到 Windows PowerShell";
  return detail.replace(/_/g, " ");
}

function blockedReason(status: WebSSHStatus, serverName: string): string {
  if (!status.plugin_enabled) return "WebSSH 插件已在全局关闭。";
  if (!status.enabled) return `已按你的设置在「${serverName}」停用 WebSSH。`;
  if (status.agent_state === "offline") return "Agent 当前离线。";
  if (status.agent_state === "disabled" && status.agent_detail === "openwrt_local_policy_required") {
    return "在 OpenWrt 的 /etc/relaydock-portable/webssh.yaml 中设置 webssh_enabled: true，文件须由 root 持有且权限为 0600。";
  }
  if (status.agent_state === "disabled" && status.agent_detail === "windows_local_policy_required") {
    return "在 Windows 的 RelayDock-Agent 安装目录中创建 webssh.yaml，写入 webssh_enabled: true。文件须由 Administrators 或 SYSTEM 持有，访问权限仅限这两者。";
  }
  if (status.agent_state === "disabled") return "该服务器已通过本机配置关闭 WebSSH。";
  if (status.agent_state === "unsupported") return "Agent 版本或运行环境暂不支持 WebSSH。";
  return "";
}

function canAttemptConnection(status: WebSSHStatus): boolean {
  return status.plugin_enabled && status.enabled && (status.ready || status.agent_state === "offline");
}

function formatFileSize(bytes: number): string {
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

const MOBILE_VIRTUAL_KEYS: ReadonlyArray<{ label: string; sequence: string; title: string }> = [
  { label: "Esc", sequence: "\x1b", title: "Escape" },
  { label: "Tab", sequence: "\t", title: "Tab 补全" },
  { label: "^C", sequence: "\x03", title: "Ctrl+C 中断" },
  { label: "^D", sequence: "\x04", title: "Ctrl+D 退出" },
  { label: "^L", sequence: "\x0c", title: "Ctrl+L 清屏" },
  { label: "↑", sequence: "\x1b[A", title: "上一条历史" },
  { label: "↓", sequence: "\x1b[B", title: "下一条历史" },
  { label: "←", sequence: "\x1b[D", title: "左移" },
  { label: "→", sequence: "\x1b[C", title: "右移" },
  { label: "/", sequence: "/", title: "斜杠 /" },
  { label: "-", sequence: "-", title: "连字符 -" },
  { label: "|", sequence: "|", title: "管道 |" },
  { label: "~", sequence: "~", title: "主目录 ~" },
];

const terminalEncoder = new TextEncoder();
const PASTE_PACE_THRESHOLD_BYTES = 64;
const PASTE_PACE_MAX_BYTES = 2048;
const PASTE_CHUNK_BYTES = 32;
const PASTE_CHUNK_DELAY_MS = 12;
const socketSendQueues = new WeakMap<WebSocket, { queue: Uint8Array<ArrayBuffer>[]; timer: number | null }>();

function flushSocketQueue(socket: WebSocket) {
  const entry = socketSendQueues.get(socket);
  if (!entry) return;
  entry.timer = null;
  if (socket.readyState !== WebSocket.OPEN || entry.queue.length === 0) {
    entry.queue.length = 0;
    return;
  }
  const next = entry.queue.shift()!;
  socket.send(next);
  if (entry.queue.length > 0) {
    entry.timer = window.setTimeout(() => flushSocketQueue(socket), PASTE_CHUNK_DELAY_MS);
  }
}

function sendSocketText(socket: WebSocket | null, text: string) {
  if (!socket || socket.readyState !== WebSocket.OPEN || !text) return;
  const bytes = terminalEncoder.encode(text);
  const existing = socketSendQueues.get(socket);
  const hasPending = Boolean(existing && (existing.queue.length > 0 || existing.timer !== null));
  if ((bytes.length <= PASTE_PACE_THRESHOLD_BYTES || bytes.length > PASTE_PACE_MAX_BYTES) && !hasPending) {
    if (bytes.length <= MAX_TERMINAL_FRAME_BYTES) {
      socket.send(bytes);
      return;
    }
    for (let offset = 0; offset < bytes.length; offset += MAX_TERMINAL_FRAME_BYTES) {
      socket.send(bytes.subarray(offset, offset + MAX_TERMINAL_FRAME_BYTES));
    }
    return;
  }
  const state = existing ?? { queue: [], timer: null };
  if (!existing) socketSendQueues.set(socket, state);
  const step = bytes.length > PASTE_PACE_MAX_BYTES ? MAX_TERMINAL_FRAME_BYTES : PASTE_CHUNK_BYTES;
  for (let offset = 0; offset < bytes.length; offset += step) {
    state.queue.push(bytes.subarray(offset, offset + step));
  }
  if (state.timer === null && state.queue.length > 0) {
    const first = state.queue.shift()!;
    socket.send(first);
    if (state.queue.length > 0) {
      state.timer = window.setTimeout(() => flushSocketQueue(socket), PASTE_CHUNK_DELAY_MS);
    }
  }
}

function applyTerminalModifiers(input: string, ctrlActive: boolean, altActive: boolean): {
  text: string;
  usedCtrl: boolean;
  usedAlt: boolean;
} {
  if (input.length !== 1 || (!ctrlActive && !altActive)) {
    return { text: input, usedCtrl: false, usedAlt: false };
  }
  let text = input;
  let usedCtrl = false;
  if (ctrlActive) {
    const code = text.toUpperCase().charCodeAt(0);
    if (code >= 65 && code <= 90) {
      text = String.fromCharCode(code - 64);
      usedCtrl = true;
    } else if (text === "[") {
      text = "\x1b";
      usedCtrl = true;
    } else if (text === "\\") {
      text = "\x1c";
      usedCtrl = true;
    } else if (text === "]") {
      text = "\x1d";
      usedCtrl = true;
    }
  }
  const usedAlt = altActive;
  if (altActive) text = `\x1b${text}`;
  return { text, usedCtrl, usedAlt };
}

type FileKind = "dir" | "link" | "code" | "archive" | "image" | "doc" | "plain";

function classifyFileKind(entry: FileEntry): FileKind {
  if (entry.is_dir) return "dir";
  if (entry.is_link) return "link";
  const lower = entry.name.toLowerCase();
  if (/\.(zip|tar|gz|tgz|bz2|xz|7z|rar|zst)$/.test(lower)) return "archive";
  if (/\.(png|jpe?g|gif|svg|webp|ico|bmp)$/.test(lower)) return "image";
  if (/\.(ya?ml|json|toml|conf|ini|env|sh|bash|zsh|py|go|ts|tsx|js|jsx|service|nginx|caddyfile|dockerfile)$/.test(lower) || lower === "dockerfile" || lower === "makefile") {
    return "code";
  }
  if (/\.(md|txt|log|csv|out|err)$/.test(lower)) return "doc";
  return "plain";
}

function renderEntryIcon(entry: FileEntry) {
  const kind = classifyFileKind(entry);
  const cls = `webssh-file-icon is-${kind}`;
  if (kind === "dir") return <Folder size={16} className={cls} />;
  if (kind === "link") return <Link2 size={16} className={cls} />;
  if (kind === "archive") return <FileArchive size={16} className={cls} />;
  if (kind === "image") return <FileImage size={16} className={cls} />;
  if (kind === "code") return <FileCode2 size={16} className={cls} />;
  if (kind === "doc") return <FileText size={16} className={cls} />;
  return <FileIcon size={16} className={cls} />;
}

function posixShellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

const WebSSHPanel = memo(function WebSSHPanel({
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
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchCaseSensitive, setSearchCaseSensitive] = useState(false);
  const [quickCommands, setQuickCommands] = useState<WebSSHQuickCommand[]>(loadWebSSHQuickCommands);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const [quickOpen, setQuickOpen] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? !window.matchMedia("(max-width: 959px)").matches
      : true,
  );
  useEffect(() => {
    const controller = new AbortController();
    void fetchWebSSHQuickCommands(controller.signal).then((res) => {
      if (!controller.signal.aborted) setQuickCommands(res.commands);
    });
    const unsubscribe = subscribeWebSSHQuickCommands(setQuickCommands);
    return () => {
      controller.abort();
      unsubscribe();
    };
  }, []);
  useEffect(() => {
    if (!moreOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(event.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMoreOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [moreOpen]);
  const [virtualKeysOpen, setVirtualKeysOpen] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 959px), (pointer: coarse)").matches
      : false,
  );
  const [ctrlModifier, setCtrlModifier] = useState(false);
  const [altModifier, setAltModifier] = useState(false);
  const [fileFilterOpen, setFileFilterOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [clipboardMessage, setClipboardMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [rendererReady, setRendererReady] = useState(false);
  const [rendererFailed, setRendererFailed] = useState(false);
  const [pluginV2, setPluginV2] = useState(() => initialStatus.capability === "webssh.v2");
  const [rendererSupportsEnter, setRendererSupportsEnter] = useState(false);

  const filesPaneId = useId();
  const [filesOpen, setFilesOpen] = useState(false);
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

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const fileFilterInputRef = useRef<HTMLInputElement | null>(null);
  const ctrlModRef = useRef(false);
  ctrlModRef.current = ctrlModifier;
  const altModRef = useRef(false);
  altModRef.current = altModifier;
  const viewport = useRef<HTMLDivElement | null>(null);
  const renderer = useRef<HTMLIFrameElement | null>(null);
  const terminalPort = useRef<MessagePort | null>(null);
  const rendererReadyRef = useRef(false);
  const terminalOnline = useRef(false);
  const [rttSupported, setRTTSupported] = useState(false);
  const [rtt, setRTT] = useState<{ ms: number; agentMs: number | null } | null>(null);
  const rttMs = rtt?.ms ?? null;
  const agentMs = rtt?.agentMs ?? null;
  const rttDetail = rttMs !== null && agentMs !== null
    ? `浏览器 ↔ 主控 ≈ ${rttMs - agentMs} ms · 主控 ↔ Agent ${agentMs} ms`
    : "";
  const rttProbe = useRef<{ id: string; startedAt: number } | null>(null);
  const pendingOutput = useRef<{ frames: ArrayBuffer[]; bytes: number }>({ frames: [], bytes: 0 });
  const socketRef = useRef<WebSocket | null>(null);
  const sessionAbort = useRef<AbortController | null>(null);
  const initialFilesRequested = useRef(false);
  const sizeRef = useRef<{ rows: number; cols: number } | null>(null);
  const sentSizeRef = useRef<{ socket: WebSocket; cols: number; rows: number } | null>(null);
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
  const filesToggleRef = useRef<HTMLButtonElement | null>(null);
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
  }, [initialStatus]);

  useEffect(() => {
    mounted.current = true;
    manualDisconnectRef.current = false;
    initialFilesRequested.current = false;
    reconnectAttemptRef.current = 0;
    clearReconnectTimers();
    setDisconnected(false);
    setManualDisconnected(false);
    setRTTSupported(false);
    setRTT(null);
    setFilesOpen(false);
    setFilesLoadedOnce(false);
    setEntries([]);
    setCurrentDir("~");
    setPathInput("~");
    setFileError("");
    const request = new AbortController();
    void api.get<WebSSHStatus>(path, { signal: request.signal }).then((updated) => {
      if (mounted.current && !request.signal.aborted) {
        setStatus(updated);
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
      sentSizeRef.current = null;
      terminalOnline.current = false;
      pendingOutput.current = { frames: [], bytes: 0 };
    };
  }, [clearReconnectTimers, path]);

  useEffect(() => () => {
    terminalPort.current?.close();
    terminalPort.current = null;
  }, []);

  useEffect(() => {
    if (!status.ready || rendererReady) return;
    const timer = window.setTimeout(() => {
      if (mounted.current && !rendererReady) {
        setRendererFailed(true);
        setPluginV2(false);
      }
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
    if (!mounted.current || manualDisconnectRef.current || !canAttemptConnection(statusRef.current)) {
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
      if (mounted.current && !manualDisconnectRef.current && canAttemptConnection(statusRef.current)) {
        void connectRef.current();
      }
    }, delayMs);
  }, [clearReconnectTimers]);

  function closeSession(reason?: string, options?: { manual?: boolean; stopReconnect?: boolean }) {
    socketRef.current = null;
    sentSizeRef.current = null;
    terminalOnline.current = false;
    pendingOutput.current = { frames: [], bytes: 0 };
    if (!mounted.current) return;
    setRTTSupported(false);
    setRTT(null);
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
    if (canAttemptConnection(statusRef.current)) {
      scheduleAutoReconnect(reason || "终端连接已断开");
    } else if (reason) {
      setMessage(reason);
    }
  }

  function postResize() {
    const socket = socketRef.current;
    const size = sizeRef.current;
    if (!terminalOnline.current || socket?.readyState !== WebSocket.OPEN || !size ||
        !Number.isInteger(size.cols) || !Number.isInteger(size.rows) || size.cols < 1 || size.rows < 1) return;
    const cols = Math.min(size.cols, 512);
    const rows = Math.min(size.rows, 256);
    const previous = sentSizeRef.current;
    if (previous?.socket === socket && previous.cols === cols && previous.rows === rows) return;
    socket.send(JSON.stringify({ rows, cols }));
    sentSizeRef.current = { socket, cols, rows };
  }

  async function handleTerminalClipboard(port: MessagePort, selection?: string, copyId?: number) {
    const isCopy = selection !== undefined;
    if (!isCopy && (document.activeElement !== renderer.current || navigator.userActivation?.isActive === false)) return;
    if (isCopy && (!renderer.current || port !== terminalPort.current)) return;
    const socket = socketRef.current;
    if (!isCopy && (!terminalOnline.current || socket?.readyState !== WebSocket.OPEN)) return;
    setClipboardMessage("");
    try {
      if (isCopy) {
        await navigator.clipboard.writeText(selection);
        if (copyId !== undefined && port === terminalPort.current) {
          port.postMessage({ type: "clipboard-copied", id: copyId });
        }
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

  const blocked = blockedReason(status, serverName);
  const canReconnect = disconnected && state === "idle" && canAttemptConnection(status);
  const canReconnectOnEnter = canReconnect && !manualDisconnected && rendererSupportsEnter;
  const reconnectHint = canReconnectOnEnter ? "终端内按 Enter 立即重连。" : "";
  const messageText = [
    message === "terminal disconnected" ? "终端连接已断开。" : message,
    canReconnect && !manualDisconnected && reconnectIn !== null ? `${reconnectIn} 秒后自动重连。` : "",
    reconnectHint,
  ].filter(Boolean).join(" ");
  const statusTone = blocked || (disconnected && state === "idle")
    ? "is-blocked"
    : state === "online"
      ? "is-online"
      : state === "connecting" || (status.ready && state === "idle")
        ? "is-connecting"
        : "";
  const statusLabel = blocked && !(canReconnect && !manualDisconnected)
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

  const branding = useBranding();
  const fontPreset = branding.font_preset === "classic-serif" || (typeof document !== "undefined" && document.documentElement.dataset.fontPreset === "classic-serif")
    ? "classic-serif"
    : "default";

  const hostStatePayload = useMemo(() => ({
    type: "host-state",
    fontPreset,
    serverName,
    status,
    terminalState: state,
    disconnected,
    manualDisconnected,
    canReconnect,
    canReconnectOnEnter,
    statusTone,
    statusLabel,
    blockedText: blocked
      ? `${blocked}${status.agent_state === "unsupported" && status.agent_detail ? `（${formatWebSSHDetail(status.agent_detail)}）` : ""}`
      : "",
    messageText,
    clipboardMessage,
    saving,
    quickCommands,
  }), [blocked, canReconnect, canReconnectOnEnter, clipboardMessage, disconnected, fontPreset, manualDisconnected, messageText, quickCommands, saving, serverName, state, status, statusLabel, statusTone]);

  const hostStateRef = useRef(hostStatePayload);
  hostStateRef.current = hostStatePayload;

  useEffect(() => {
    if (pluginV2 && terminalPort.current) {
      terminalPort.current.postMessage(hostStatePayload);
    }
  }, [hostStatePayload, pluginV2]);

  useEffect(() => {
    if (pluginV2 && rendererReady) {
      terminalPort.current?.postMessage({ type: "rtt", ms: rttMs, agentMs, supported: rttSupported });
    }
  }, [pluginV2, rendererReady, rttMs, agentMs, rttSupported]);

  useEffect(() => {
    if (pluginV2 && terminalPort.current) {
      terminalPort.current.postMessage({ ...hostStateRef.current, resetFiles: true });
    }
  }, [path, pluginV2]);

  async function bridgeFilesList(port: MessagePort, requestId: number, targetDir?: unknown) {
    if (!statusRef.current.files_supported || !statusRef.current.ready) {
      port.postMessage({ type: "files-list-result", requestId, error: "当前节点未就绪或不支持文件管理。" });
      return;
    }
    try {
      const target = typeof targetDir === "string" && targetDir ? targetDir : "~";
      const listing = await api.get<DirectoryListingResponse>(`${pathRef.current}/files?path=${encodeURIComponent(target)}`);
      if (port === terminalPort.current) {
        port.postMessage({ type: "files-list-result", requestId, listing });
      }
    } catch (error) {
      if (port === terminalPort.current) {
        port.postMessage({ type: "files-list-result", requestId, error: statusError(error, "读取目录失败") });
      }
    }
  }

  async function bridgeFileMutation(port: MessagePort, requestId: number, action: string, run: () => Promise<unknown>, fallbackErr: string) {
    try {
      await run();
      if (port === terminalPort.current) {
        port.postMessage({ type: "files-action-result", requestId, action, ok: true });
      }
    } catch (error) {
      if (port === terminalPort.current) {
        port.postMessage({ type: "files-action-result", requestId, action, ok: false, error: statusError(error, fallbackErr) });
      }
    }
  }

  async function bridgeFilesUpload(port: MessagePort, requestId: number, dir: unknown, packed: unknown) {
    const uploadDir = typeof dir === "string" ? dir : "";
    const items = Array.isArray(packed) ? packed as Array<{ name?: string; type?: string; buffer?: ArrayBuffer }> : [];
    if (!uploadDir.startsWith("/") || items.length === 0) {
      port.postMessage({ type: "files-action-result", requestId, action: "upload", ok: false, error: "上传参数无效" });
      return;
    }
    const maxFileBytes = 100 * 1024 * 1024;
    if (items.some((item) => (item.buffer?.byteLength ?? 0) > maxFileBytes)) {
      port.postMessage({ type: "files-action-result", requestId, action: "upload", ok: false, error: "单个上传文件超过 100 MiB 限制" });
      return;
    }
    try {
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        const name = item.name || "file";
        if (port === terminalPort.current) {
          port.postMessage({ type: "files-transfer-status", status: `正在上传 ${name} (${i + 1}/${items.length})...` });
        }
        const form = new FormData();
        form.append("dir", uploadDir);
        const file = new File([item.buffer ?? new ArrayBuffer(0)], name, { type: item.type || "application/octet-stream" });
        form.append("file", file, name);
        await api.post(`${pathRef.current}/files/upload?dir=${encodeURIComponent(uploadDir)}`, form, { timeoutMs: 120_000 });
      }
      if (port === terminalPort.current) {
        port.postMessage({ type: "files-transfer-status", status: "" });
        port.postMessage({ type: "files-action-result", requestId, action: "upload", ok: true });
      }
    } catch (error) {
      if (port === terminalPort.current) {
        port.postMessage({ type: "files-transfer-status", status: "" });
        port.postMessage({ type: "files-action-result", requestId, action: "upload", ok: false, error: statusError(error, "上传文件失败") });
      }
    }
  }

  const pathRef = useRef(path);
  pathRef.current = path;
  const disconnectRef = useRef(disconnect);
  disconnectRef.current = disconnect;
  const changeNodeSettingRef = useRef(changeNodeSetting);
  changeNodeSettingRef.current = changeNodeSetting;
  const fullscreenRef = useRef(fullscreen);
  fullscreenRef.current = fullscreen;
  const downloadFileRef = useRef(downloadFile);
  downloadFileRef.current = downloadFile;

  function connectRenderer() {
    const win = renderer.current?.contentWindow;
    if (!win) return;
    terminalPort.current?.close();
    const channel = new MessageChannel();
    terminalPort.current = channel.port1;
    rendererReadyRef.current = false;
    setRendererReady(false);
    setRendererFailed(false);
    setPluginV2(statusRef.current.capability === "webssh.v2");
    setRendererSupportsEnter(false);
    channel.port1.onmessage = (event) => {
      if (terminalPort.current !== channel.port1) return;
      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (data.type === "ready") {
        if (typeof data.rows === "number" && typeof data.cols === "number") {
          sizeRef.current = { rows: data.rows, cols: data.cols };
        }
        const isV2 = data.capability === "webssh.v2";
        rendererReadyRef.current = true;
        setRendererReady(true);
        setRendererFailed(false);
        setPluginV2(isV2);
        setRendererSupportsEnter(isV2 && data.reconnectOnEnter === true);
        if (isV2) channel.port1.postMessage(hostStateRef.current);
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
      if (data.type === "connect") {
        if (data.via === "enter" && !hostStateRef.current.canReconnectOnEnter) return;
        void connectRef.current();
        return;
      }
      if (data.type === "disconnect") {
        disconnectRef.current();
        return;
      }
      if (data.type === "node-toggle") {
        void changeNodeSettingRef.current();
        return;
      }
      if (data.type === "fullscreen") {
        void fullscreenRef.current();
        return;
      }
      if (data.type === "files-list") {
        void bridgeFilesList(channel.port1, Number(data.requestId) || 0, data.path);
        return;
      }
      if (data.type === "files-mkdir" && typeof data.path === "string") {
        void bridgeFileMutation(channel.port1, Number(data.requestId) || 0, "mkdir", () =>
          api.post(`${pathRef.current}/files`, { action: "mkdir", path: data.path }), "新建文件夹失败");
        return;
      }
      if (data.type === "files-rename" && typeof data.path === "string" && typeof data.target === "string") {
        void bridgeFileMutation(channel.port1, Number(data.requestId) || 0, "rename", () =>
          api.post(`${pathRef.current}/files`, { action: "rename", path: data.path, target: data.target }), "重命名失败");
        return;
      }
      if (data.type === "files-delete" && typeof data.path === "string") {
        void bridgeFileMutation(channel.port1, Number(data.requestId) || 0, "delete", () =>
          api.delete(`${pathRef.current}/files?path=${encodeURIComponent(data.path)}&recursive=1`), "删除失败");
        return;
      }
      if (data.type === "files-download" && typeof data.path === "string" && typeof data.name === "string") {
        void downloadFileRef.current(
          { name: data.name, path: data.path, is_dir: false, size: 0, mode: "", mod_time: "" },
          channel.port1,
          Number(data.requestId) || 0,
        ).catch(() => {});
        return;
      }
      if (data.type === "files-upload") {
        void bridgeFilesUpload(channel.port1, Number(data.requestId) || 0, data.dir, data.files);
        return;
      }
      if (data.type === "clipboard-copy" && typeof data.data === "string" && data.data) {
        void handleTerminalClipboard(channel.port1, data.data, Number.isSafeInteger(data.id) ? data.id : undefined);
        return;
      }
      if (data.type === "clipboard-paste") {
        void handleTerminalClipboard(channel.port1);
        return;
      }
      if (data.type === "input" && typeof data.data === "string" && terminalOnline.current && socketRef.current?.readyState === WebSocket.OPEN) {
        const { text, usedCtrl, usedAlt } = applyTerminalModifiers(data.data, ctrlModRef.current, altModRef.current);
        if (usedCtrl) setCtrlModifier(false);
        if (usedAlt) setAltModifier(false);
        sendSocketText(socketRef.current, text);
      }
    };
    const targetOrigin = typeof window !== "undefined" && window.location.origin && window.location.origin !== "null"
      ? window.location.origin
      : "*";
    win.postMessage("relaydock-terminal-v1", targetOrigin, [channel.port2]);
  }

  async function changeNodeSetting() {
    setSaving(true);
    setMessage("");
    try {
      const saved = await api.put<WebSSHStatus>(pathRef.current, { enabled: !statusRef.current.enabled });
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
    if (!mounted.current || !canAttemptConnection(statusRef.current) || socketRef.current || sessionAbort.current) return;
    manualDisconnectRef.current = false;
    clearReconnectTimers();
    setManualDisconnected(false);
    setSaving(true);
    setMessage("");
    setState("connecting");
    const sessionRequest = new AbortController();
    sessionAbort.current = sessionRequest;
    try {
      if (!statusRef.current.ready) {
        const updated = await api.get<WebSSHStatus>(path, { signal: sessionRequest.signal, skipCache: true });
        if (!mounted.current || sessionRequest.signal.aborted) return;
        statusRef.current = updated;
        setStatus(updated);
        if (!updated.ready) {
          closeSession(blockedReason(updated, serverName) || "Agent 暂未就绪。");
          return;
        }
      }
      const session = await api.post<{ ticket: string }>(`${path}/sessions`, {}, { signal: sessionRequest.signal });
      if (!mounted.current || sessionRequest.signal.aborted) return;
      let openedReady = false;
      const socket = new WebSocket(`wss://${location.host}/api/plugins/webssh/browser?rtt=1&segments=1`);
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
          if (openedReady && event.data === "rtt:ready") {
            setRTTSupported(true);
            return;
          }
          if (openedReady && event.data.startsWith("rtt:")) {
            const probe = rttProbe.current;
            // Legacy controllers echo only the probe ID. New ones append Agent RTT in µs.
            const reply = /^(rtt:\d+)(?::(\d+))?$/.exec(event.data);
            if (probe && reply?.[1] === probe.id) {
              const ms = Math.round(performance.now() - probe.startedAt);
              const agent = Math.round(Number(reply[2]) / 1000);
              setRTT({ ms, agentMs: agent <= ms ? agent : null });
              rttProbe.current = null;
            }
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
        switch (event?.reason) {
          case "terminal session replaced":
            closeSession("此节点的终端已在另一窗口打开。", { stopReconnect: true });
            break;
          case "authorization revoked":
            closeSession("终端授权已失效。", { stopReconnect: true });
            break;
          case "terminal idle timeout":
            closeSession("终端连接闲置超时。");
            break;
          case "authorization revoked or idle timeout":
            // Older controllers use the same reason for both cases. Issuing a new ticket revalidates authorization.
            closeSession("终端连接已结束。");
            break;
          case "Agent is unavailable":
            closeSession("Agent 暂时不可用。");
            break;
          default:
            closeSession(event?.reason || (!openedReady ? "终端连接已关闭" : "终端连接已断开"));
        }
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
      if (error instanceof ApiError && error.status === 503 && statusRef.current.ready) {
        const offline = { ...statusRef.current, ready: false, agent_state: "offline" };
        statusRef.current = offline;
        setStatus(offline);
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
    if (!rttSupported || state !== "online") return;
    const socket = socketRef.current;
    let sequence = 0;
    const probe = () => {
      if (socket !== socketRef.current || socket?.readyState !== WebSocket.OPEN) return;
      if (rttProbe.current) setRTT(null);
      const id = `rtt:${++sequence}`;
      rttProbe.current = { id, startedAt: performance.now() };
      socket.send(id);
    };
    probe();
    const timer = window.setInterval(probe, TERMINAL_RTT_INTERVAL_MS);
    return () => {
      window.clearInterval(timer);
      rttProbe.current = null;
    };
  }, [rttSupported, state]);

  useEffect(() => {
    if (!status.ready || state !== "idle" || manualDisconnectRef.current || reconnectTimerRef.current !== null || disconnected) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void connectRef.current();
    });
    return () => { cancelled = true; };
  }, [disconnected, state, status.ready]);

  async function fullscreen() {
    const element = viewport.current;
    if (!element?.requestFullscreen) return;
    if (document.fullscreenElement) await document.exitFullscreen();
    else await element.requestFullscreen();
  }

  function sendTerminalCommand(cmd: string) {
    if (state !== "online" || socketRef.current?.readyState !== WebSocket.OPEN) return;
    sendSocketText(socketRef.current, cmd);
    terminalPort.current?.postMessage({ type: "focus" });
    renderer.current?.focus();
  }

  function handleVirtualKeyPress(sequence: string) {
    if (state !== "online" || socketRef.current?.readyState !== WebSocket.OPEN) return;
    const { text, usedCtrl, usedAlt } = applyTerminalModifiers(sequence, ctrlModifier, altModifier);
    if (usedCtrl) setCtrlModifier(false);
    if (usedAlt) setAltModifier(false);
    sendSocketText(socketRef.current, text);
    terminalPort.current?.postMessage({ type: "focus" });
    renderer.current?.focus();
  }

  async function pasteClipboardToTerminal() {
    if (state !== "online" || socketRef.current?.readyState !== WebSocket.OPEN) return;
    setClipboardMessage("");
    try {
      const text = await navigator.clipboard.readText();
      if (text && terminalPort.current) {
        terminalPort.current.postMessage({ type: "clipboard-text", data: text });
        terminalPort.current.postMessage({ type: "focus" });
        renderer.current?.focus();
      }
    } catch {
      setClipboardMessage("无法读取剪贴板，可用 Ctrl+V 或 ⌘V 粘贴。");
    }
  }

  function triggerSearch(direction: "next" | "prev") {
    if (!search) return;
    terminalPort.current?.postMessage({
      type: "find",
      query: search,
      direction,
      caseSensitive: searchCaseSensitive,
    });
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

  async function downloadFile(entry: FileEntry, bridgePort?: MessagePort, requestId = 0) {
    if (entry.is_dir) return;
    const statusText = `正在下载 ${entry.name}...`;
    if (bridgePort && bridgePort === terminalPort.current) {
      bridgePort.postMessage({ type: "files-transfer-status", status: statusText });
    } else {
      setFileError("");
      setTransferStatus(statusText);
    }
    try {
      const headers = new Headers();
      const token = getToken();
      if (token) headers.set("Authorization", `Bearer ${token}`);
      const response = await fetch(`${pathRef.current}/files/download?path=${encodeURIComponent(entry.path)}`, { headers });
      if (response.status === 401) {
        window.dispatchEvent(new CustomEvent("relaydock:unauthorized"));
      }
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
      if (bridgePort && bridgePort === terminalPort.current) {
        bridgePort.postMessage({ type: "files-action-result", requestId, action: "download", ok: true });
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : "下载文件失败";
      if (bridgePort && bridgePort === terminalPort.current) {
        bridgePort.postMessage({ type: "files-action-result", requestId, action: "download", ok: false, error: msg });
      } else if (mounted.current) {
        setFileError(msg);
      }
    } finally {
      if (bridgePort && bridgePort === terminalPort.current) {
        bridgePort.postMessage({ type: "files-transfer-status", status: "" });
      } else if (mounted.current) {
        setTransferStatus("");
      }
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

  const breadcrumbs = useMemo(() => buildBreadcrumbs(currentDir === "~" ? "/" : currentDir), [currentDir]);
  const filteredEntries = useMemo(() => {
    const needle = fileFilter.trim().toLowerCase();
    if (!needle) return entries;
    return entries.filter((entry) => entry.name.toLowerCase().includes(needle));
  }, [entries, fileFilter]);

  return (
    <div
      className={"webssh-panel" + (filesOpen ? " is-files-open" : "") + (virtualKeysOpen ? " has-virtual-keys" : "") + (pluginV2 ? " is-plugin-v2" : "")}
      ref={viewport}
      onKeyDown={(event) => {
        if (pluginV2) return;
        if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === "f" && state === "online") {
          event.preventDefault();
          setSearchOpen(true);
          window.setTimeout(() => searchInputRef.current?.focus(), 0);
        } else if (event.key === "Escape" && searchOpen) {
          setSearchOpen(false);
          renderer.current?.focus();
        }
      }}
    >
      {!pluginV2 ? <div className="webssh-topbar">
        <div className="webssh-identity">
          <span className={`webssh-status-dot ${statusTone}`} aria-hidden="true" />
          <div className="webssh-identity-meta">
            <div className="webssh-identity-title">
              <strong>{serverName}</strong>
              <span className={`webssh-status-badge ${statusTone}`} role="status">
                {statusLabel}
              </span>
              {state === "online" && rttSupported && (
                <span
                  className="webssh-rtt"
                  data-tone={rttMs === null ? "pending" : rttMs < 100 ? "fast" : rttMs < 300 ? "medium" : "slow"}
                  title={rttDetail || "浏览器经主控到 Agent 的往返延迟"}
                >
                  {rttMs ?? "--"} ms
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="webssh-topbar-actions">
          {status.ready ? (
            <>
              <button
                type="button"
                className={"button button-ghost webssh-desktop-only webssh-btn-quick" + (quickOpen ? " is-active" : "")}
                aria-expanded={quickOpen}
                aria-label="快捷指令"
                title="快捷指令（可在「系统设置 → 基础」编辑）"
                onClick={() => setQuickOpen((open) => !open)}
              >
                <Zap size={13} />
                <span className="webssh-btn-label-desktop">快捷指令</span>
              </button>
              {status.files_supported || filesOpen ? (
                <button
                  ref={filesToggleRef}
                  type="button"
                  className={"button button-ghost" + (filesOpen ? " is-active" : "")}
                  aria-expanded={filesOpen}
                  aria-controls={filesPaneId}
                  onClick={() => setFilesOpen((open) => !open)}
                >
                  <FolderOpen size={13} />
                  <span>文件管理</span>
                </button>
              ) : null}
              <button
                type="button"
                className={"button button-ghost" + (virtualKeysOpen ? " is-active" : "")}
                aria-expanded={virtualKeysOpen}
                aria-label="虚拟按键"
                title="移动端 SSH 虚拟按键栏"
                onClick={() => setVirtualKeysOpen((open) => !open)}
              >
                <Keyboard size={13} />
                <span className="webssh-btn-label-desktop">按键</span>
              </button>
            </>
          ) : (status.files_supported || filesOpen ? (
            <button
              ref={filesToggleRef}
              type="button"
              className={"button button-ghost" + (filesOpen ? " is-active" : "")}
              aria-expanded={filesOpen}
              aria-controls={filesPaneId}
              onClick={() => setFilesOpen((open) => !open)}
            >
              <FolderOpen size={13} />
              <span>文件管理</span>
            </button>
          ) : null)}

          {state === "online" ? (
            <>
              <span className="webssh-topbar-divider webssh-desktop-only" aria-hidden="true" />
              <button
                type="button"
                className={"button button-ghost webssh-btn-icon" + (searchOpen ? " is-active" : "")}
                aria-expanded={searchOpen}
                aria-label="搜索终端"
                title="搜索终端 (Ctrl+F)"
                onClick={() => {
                  setSearchOpen((open) => {
                    const next = !open;
                    if (next) window.setTimeout(() => searchInputRef.current?.focus(), 0);
                    else renderer.current?.focus();
                    return next;
                  });
                }}
              >
                <Search size={14} />
              </button>
              <button
                type="button"
                className="button button-ghost webssh-btn-icon"
                aria-label="清空屏幕"
                title="清空终端屏幕"
                onClick={() => {
                  terminalPort.current?.postMessage({ type: "clear" });
                  renderer.current?.focus();
                }}
              >
                <Eraser size={14} />
              </button>
              <button
                type="button"
                className="button button-ghost webssh-btn-icon webssh-desktop-only"
                aria-label="全屏"
                title="全屏显示"
                onClick={() => void fullscreen()}
              >
                <Maximize2 size={14} />
              </button>
            </>
          ) : null}

          <span className="webssh-topbar-divider webssh-desktop-only" aria-hidden="true" />

          {state === "online" || state === "connecting" ? (
            <button
              type="button"
              className="button button-ghost webssh-btn-disconnect"
              aria-label="断开连接"
              title="断开连接"
              onClick={disconnect}
            >
              <X size={13} />
              <span className="webssh-btn-label">断开</span>
            </button>
          ) : canReconnect ? (
            <Button type="button" className="webssh-primary-action" disabled={saving} onClick={() => void connect()}>
              <PlugZap size={14} />
              <span>重新连接</span>
            </Button>
          ) : null}

          {!status.enabled ? (
            <Button type="button" variant="secondary" disabled={saving} onClick={() => void changeNodeSetting()}>
              启用此 Agent 的 WebSSH
            </Button>
          ) : (
            <div className="webssh-more-wrap" ref={moreMenuRef}>
              <button
                type="button"
                className={"button button-ghost webssh-btn-icon" + (moreOpen ? " is-active" : "")}
                aria-label="更多操作"
                aria-expanded={moreOpen}
                aria-haspopup="menu"
                title="更多操作"
                onClick={() => setMoreOpen((open) => !open)}
              >
                <MoreHorizontal size={15} />
              </button>
              {moreOpen ? (
                <div className="webssh-more-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    className="webssh-more-item is-danger"
                    disabled={saving}
                    onClick={() => {
                      setMoreOpen(false);
                      void changeNodeSetting();
                    }}
                  >
                    <Power size={13} />
                    <span>关闭此 Agent 的 WebSSH</span>
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div> : null}

      {!pluginV2 && status.ready && quickOpen && quickCommands.length > 0 ? (
        <div className="webssh-toolbar-strip webssh-desktop-only">
          <div className="webssh-quick-cmds">
            {quickCommands.map((item) => (
              <button
                key={item.id}
                type="button"
                className="webssh-cmd-chip"
                title={item.command}
                disabled={state !== "online"}
                onClick={() => sendTerminalCommand(formatQuickCommandForSend(item.command))}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {!pluginV2 && blocked ? (
        <div className="webssh-banner-notice" role="status">
          <span>
            {blocked}
            {status.agent_state === "unsupported" && status.agent_detail
              ? `（${formatWebSSHDetail(status.agent_detail)}）`
              : ""}
          </span>
        </div>
      ) : null}
      {!pluginV2 && messageText ? (
        <div className={`webssh-banner-notice${disconnected && state === "idle" ? "" : " is-info"}`} role="status">
          <span>{messageText}</span>
        </div>
      ) : null}
      {!pluginV2 && status.ready && rendererFailed ? (
        <div className="webssh-banner-notice" role="alert">
          <span>终端组件未能启动，请重新打开终端。</span>
        </div>
      ) : null}

      <div className={`webssh-workbench${!pluginV2 && filesOpen ? " with-files" : ""}`}>
        <div className="webssh-terminal-shell">
          <div className="webssh-terminal-stage">
            {!pluginV2 && searchOpen && state === "online" ? (
              <div className="webssh-floating-search" role="search" aria-label="终端输出搜索">
                <input
                  ref={searchInputRef}
                  aria-label="搜索终端输出"
                  placeholder="搜索输出..."
                  maxLength={256}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      triggerSearch(event.shiftKey ? "prev" : "next");
                    } else if (event.key === "Escape") {
                      setSearchOpen(false);
                      renderer.current?.focus();
                    }
                  }}
                />
                <button
                  type="button"
                  className={"webssh-search-icon-btn" + (searchCaseSensitive ? " is-active" : "")}
                  aria-label="区分大小写"
                  aria-pressed={searchCaseSensitive}
                  title="区分大小写"
                  onClick={() => setSearchCaseSensitive((prev) => !prev)}
                >
                  Aa
                </button>
                <button
                  type="button"
                  className="webssh-search-icon-btn"
                  aria-label="查找上一个"
                  title="上一个 (Shift+Enter)"
                  disabled={!search}
                  onClick={() => triggerSearch("prev")}
                >
                  <ChevronUp size={14} />
                </button>
                <button
                  type="button"
                  className="webssh-search-icon-btn"
                  aria-label="查找下一个"
                  title="下一个 (Enter)"
                  disabled={!search}
                  onClick={() => triggerSearch("next")}
                >
                  <ChevronDown size={14} />
                </button>
                <button
                  type="button"
                  className="webssh-search-icon-btn"
                  aria-label="关闭搜索"
                  title="关闭 (Esc)"
                  onClick={() => {
                    setSearchOpen(false);
                    renderer.current?.focus();
                  }}
                >
                  <X size={14} />
                </button>
              </div>
            ) : null}

            <iframe
              ref={renderer}
              className="webssh-viewport"
              sandbox="allow-scripts allow-same-origin"
              src="/api/plugins/webssh/renderer"
              title={`${serverName} 终端`}
              hidden={!pluginV2 && !status.ready && state === "idle" && !canReconnect}
              onLoad={connectRenderer}
            />
            {!rendererReady && !rendererFailed && !blocked && (status.ready || state !== "idle") ? (
              <div className={`webssh-viewport-loading${pluginV2 ? " is-v2-shell" : ""}`} aria-hidden="true">
                {pluginV2 ? (
                  <div className="webssh-topbar webssh-topbar-loading">
                    <div className="webssh-identity">
                      <span className={`webssh-status-dot ${statusTone || "is-connecting"}`} />
                      <div className="webssh-identity-meta">
                        <div className="webssh-identity-title">
                          <strong>{serverName}</strong>
                          <span className={`webssh-status-badge ${statusTone || "is-connecting"}`}>
                            {statusLabel || "正在连接"}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : null}
                <div className="webssh-viewport-loading-body">
                  <span>正在加载终端界面...</span>
                </div>
              </div>
            ) : null}

            {!pluginV2 && status.files_supported ? (
              <button
                type="button"
                className="webssh-drawer-tab"
                aria-label={filesOpen ? "收起文件边栏" : "展开文件边栏"}
                title={filesOpen ? "收起文件浏览器" : "展开文件浏览器"}
                onClick={() => setFilesOpen((open) => !open)}
              >
                {filesOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
              </button>
            ) : null}
          </div>

          {!pluginV2 && virtualKeysOpen && status.ready ? (
            <div className="webssh-virtual-keys" role="toolbar" aria-label="SSH 虚拟快捷按键">
              <button
                type="button"
                className={"webssh-vkey" + (ctrlModifier ? " is-armed" : "")}
                aria-pressed={ctrlModifier}
                disabled={state !== "online"}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setCtrlModifier((prev) => !prev)}
              >
                Ctrl
              </button>
              <button
                type="button"
                className={"webssh-vkey" + (altModifier ? " is-armed" : "")}
                aria-pressed={altModifier}
                disabled={state !== "online"}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setAltModifier((prev) => !prev)}
              >
                Alt
              </button>
              {MOBILE_VIRTUAL_KEYS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  className="webssh-vkey"
                  title={item.title}
                  disabled={state !== "online"}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => handleVirtualKeyPress(item.sequence)}
                >
                  {item.label}
                </button>
              ))}
              <button
                type="button"
                className="webssh-vkey is-paste"
                title="粘贴剪贴板"
                disabled={state !== "online"}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => void pasteClipboardToTerminal()}
              >
                <Clipboard size={12} />
                粘贴
              </button>
            </div>
          ) : null}

          {!pluginV2 ? <div className="webssh-terminal-footer">
            <span className="webssh-footer-security" role="status">
              {clipboardMessage ? (
                clipboardMessage
              ) : ctrlModifier || altModifier ? (
                `已锁定修饰键：${[ctrlModifier ? "Ctrl" : "", altModifier ? "Alt" : ""].filter(Boolean).join(" + ")}`
              ) : (
                <>
                  <Lock size={12} aria-hidden="true" />
                  <span>WebSSH · TLS 加密</span>
                </>
              )}
            </span>
            <div className="webssh-footer-meta">
              {!status.files_supported ? <span className="webssh-footer-hint">升级 Agent 后可使用文件管理</span> : null}
              {state === "online" && rttMs !== null && agentMs !== null ? (
                <span className="webssh-footer-latency" title={rttDetail} aria-label={rttDetail}>
                  <span>浏览器↔主控 <b>{rttMs - agentMs} ms</b></span>
                  <span className="webssh-footer-sep" aria-hidden="true">|</span>
                  <span>主控↔Agent <b className="is-good">{agentMs} ms</b></span>
                </span>
              ) : null}
            </div>
          </div> : null}
        </div>

        {!pluginV2 && filesOpen ? (
          <section
            id={filesPaneId}
            aria-label="远程文件管理"
            className={`webssh-files-pane${dragActive ? " is-drag-active" : ""}`}
            onDragOver={(event) => {
              if (!status.files_supported || !status.ready || !filesLoadedOnce || filesLoading) return;
              event.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragActive(false);
              if (status.files_supported && status.ready && filesLoadedOnce && !filesLoading && event.dataTransfer?.files?.length) {
                void uploadFiles(event.dataTransfer.files);
              }
            }}
          >
            <div className="webssh-files-header">
              <div className="webssh-files-title-row">
                <strong>
                  <Server size={14} />
                  <span>文件管理</span>
                </strong>
                <button
                  type="button"
                  className="webssh-row-icon-btn"
                  aria-label="收起文件浏览器"
                  title="收起文件浏览器"
                  onClick={() => {
                    setFilesOpen(false);
                    filesToggleRef.current?.focus();
                  }}
                >
                  <PanelRightClose size={15} />
                </button>
              </div>

              <form
                className="webssh-path-bar"
                onSubmit={(event) => {
                  event.preventDefault();
                  void loadDirectory(pathInput);
                }}
              >
                <button
                  type="button"
                  className="webssh-row-icon-btn"
                  aria-label="上级目录"
                  title="返回上级目录"
                  disabled={!status.ready || !parentDir || filesLoading}
                  onClick={() => void loadDirectory(parentDir)}
                >
                  <ArrowUp size={15} />
                </button>
                <div className="webssh-path-field">
                  <input
                    aria-label="远程目录路径"
                    value={pathInput}
                    onChange={(event) => setPathInput(event.target.value)}
                    placeholder="/root"
                  />
                  <button
                    type="submit"
                    className="webssh-row-icon-btn"
                    aria-label="跳转目录"
                    title="跳转到此路径"
                    disabled={!status.ready || filesLoading || !pathInput.trim()}
                  >
                    <ArrowRight size={14} />
                  </button>
                </div>
                <button
                  type="button"
                  className="webssh-row-icon-btn"
                  aria-label="刷新目录"
                  title="刷新目录"
                  disabled={!status.ready || filesLoading}
                  onClick={() => void loadDirectory(currentDir)}
                >
                  <RefreshCw size={14} className={filesLoading ? "is-spinning" : ""} />
                </button>
              </form>

              {breadcrumbs.length > 2 ? (
                <div className="webssh-breadcrumbs" aria-label="目录面包屑">
                  {breadcrumbs.map((crumb, idx) => (
                    <span key={crumb.path}>
                      {idx > 1 ? "/" : ""}
                      <button type="button" disabled={filesLoading} onClick={() => void loadDirectory(crumb.path)}>
                        {crumb.label}
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}

              <div className="webssh-files-quick-actions" role="group" aria-label="文件工具">
                <button
                  type="button"
                  className="webssh-row-icon-btn"
                  aria-label="主目录"
                  title="返回主目录 (~)"
                  disabled={!status.ready || filesLoading}
                  onClick={() => void loadDirectory("~")}
                >
                  <Home size={15} />
                </button>
                <button
                  type="button"
                  className="webssh-row-icon-btn"
                  aria-label="新建文件夹"
                  title="新建文件夹"
                  aria-expanded={creatingFolder}
                  disabled={!status.ready || !filesLoadedOnce || filesLoading}
                  onClick={() => {
                    setCreatingFolder((prev) => !prev);
                    setNewFolderName("");
                  }}
                >
                  <FolderPlus size={15} />
                </button>
                <button
                  type="button"
                  className="webssh-row-icon-btn is-upload"
                  aria-label="上传文件"
                  title="上传文件"
                  disabled={!status.ready || !filesLoadedOnce || filesLoading}
                  onClick={() => uploadInputRef.current?.click()}
                >
                  <Upload size={15} />
                </button>
                <span className="webssh-toolbar-divider" aria-hidden="true" />
                <button
                  type="button"
                  className="webssh-row-icon-btn"
                  aria-label="在终端进入此目录"
                  title="在终端进入此目录 (cd)"
                  disabled={state !== "online" || !currentDir.startsWith("/") || filesLoading}
                  onClick={() => sendTerminalCommand(`cd ${posixShellQuote(currentDir)}\n`)}
                >
                  <Terminal size={15} />
                </button>
                <button
                  type="button"
                  className={"webssh-row-icon-btn" + (fileFilterOpen || fileFilter ? " is-active" : "")}
                  aria-label="筛选文件"
                  aria-expanded={fileFilterOpen}
                  title="筛选当前目录"
                  onClick={() => {
                    setFileFilterOpen((prev) => {
                      const next = !prev;
                      if (next) window.setTimeout(() => fileFilterInputRef.current?.focus(), 0);
                      else setFileFilter("");
                      return next;
                    });
                  }}
                >
                  <Search size={14} />
                </button>
                <span className="webssh-files-count">{entries.length} 项</span>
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

              {fileFilterOpen || fileFilter ? (
                <label className="webssh-files-filter-row">
                  <Search size={13} aria-hidden="true" />
                  <input
                    ref={fileFilterInputRef}
                    type="search"
                    aria-label="筛选文件或目录"
                    value={fileFilter}
                    onChange={(event) => setFileFilter(event.target.value)}
                    placeholder="过滤当前目录文件名..."
                  />
                </label>
              ) : null}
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

            <div className="webssh-file-list-scroll" aria-busy={filesLoading}>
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
                      <div key={entry.path} className={`webssh-file-row${isConfirmingDelete ? " is-confirming" : ""}`}>
                        <div className="webssh-file-main">
                          {isRenaming ? (
                            <div className="webssh-inline-form is-rename">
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
                              {renderEntryIcon(entry)}
                              <div className="webssh-file-name-wrap">
                                <span className="webssh-file-label">
                                  <span className="webssh-file-name" title={entry.path}>{entry.name}</span>
                                  {entry.is_link && entry.link_dest ? (
                                    <span className="webssh-file-link-target" title={entry.link_dest}>→ {entry.link_dest}</span>
                                  ) : null}
                                </span>
                                <span className="webssh-file-meta">
                                  <span>{entry.mode}</span>
                                  {!entry.is_dir ? <span>{formatFileSize(entry.size)}</span> : null}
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
      </div>
    </div>
  );
});

export default WebSSHPanel;
