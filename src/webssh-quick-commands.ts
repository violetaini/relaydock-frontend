import { api, ApiError } from "./api";

export type WebSSHQuickCommand = {
  id: string;
  label: string;
  command: string;
};

export const WEBSSH_QUICK_COMMANDS_STORAGE_KEY = "relaydock-webssh-quick-commands";
const WEBSSH_QUICK_COMMANDS_EVENT = "relaydock:webssh-quick-commands-changed";
export const WEBSSH_QUICK_COMMANDS_API_PATH = "/api/admin/plugins/webssh/quick-commands";
export const MAX_WEBSSH_QUICK_COMMANDS = 24;

export const DEFAULT_WEBSSH_QUICK_COMMANDS: WebSSHQuickCommand[] = [
  { id: "sys-overview", label: "系统概览", command: "uptime && free -h && df -h /" },
  { id: "ls-la", label: "ls -la", command: "ls -la" },
  { id: "df-h", label: "df -h", command: "df -h" },
  { id: "ports", label: "监听端口", command: "ss -tulpn" },
  { id: "top-mem", label: "内存排行", command: "ps aux --sort=-%mem | head -n 11" },
  { id: "logs", label: "最近日志", command: "journalctl -n 50 --no-pager" },
  { id: "docker-ps", label: "docker ps", command: "docker ps" },
  { id: "bbr", label: "BBR", command: "sysctl net.ipv4.tcp_congestion_control net.core.default_qdisc" },
];

function cloneDefaults(): WebSSHQuickCommand[] {
  return DEFAULT_WEBSSH_QUICK_COMMANDS.map((item) => ({ ...item }));
}

function normalizeList(input: unknown): WebSSHQuickCommand[] | null {
  if (!Array.isArray(input)) return null;
  const out: WebSSHQuickCommand[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < input.length && out.length < MAX_WEBSSH_QUICK_COMMANDS; i++) {
    const raw = input[i] as Record<string, unknown> | null;
    if (!raw || typeof raw !== "object") continue;
    const command = typeof raw.command === "string" ? raw.command.replace(/\r?\n$/, "").trim() : "";
    const label = typeof raw.label === "string" ? raw.label.trim() : "";
    if (!command) continue;
    const rawId = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : `cmd-${i}-${label || command.slice(0, 12)}`;
    const id = seen.has(rawId) ? `${rawId}-${i}` : rawId;
    seen.add(id);
    out.push({
      id,
      label: (label || command).slice(0, 32),
      command: command.slice(0, 500),
    });
  }
  return out;
}

function writeLocalQuickCommands(normalized: WebSSHQuickCommand[]): void {
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(WEBSSH_QUICK_COMMANDS_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore quota / privacy mode storage errors gracefully.
    }
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(WEBSSH_QUICK_COMMANDS_EVENT));
  }
}

export function loadWebSSHQuickCommands(): WebSSHQuickCommand[] {
  if (typeof localStorage === "undefined") return cloneDefaults();
  try {
    const raw = localStorage.getItem(WEBSSH_QUICK_COMMANDS_STORAGE_KEY);
    if (raw === null) return cloneDefaults();
    const parsed = normalizeList(JSON.parse(raw));
    if (parsed === null) return cloneDefaults();
    return parsed;
  } catch {
    return cloneDefaults();
  }
}

export function saveWebSSHQuickCommands(commands: WebSSHQuickCommand[]): WebSSHQuickCommand[] {
  const normalized = normalizeList(commands) ?? [];
  writeLocalQuickCommands(normalized);
  return normalized;
}

export function resetWebSSHQuickCommands(): WebSSHQuickCommand[] {
  const defaults = cloneDefaults();
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.removeItem(WEBSSH_QUICK_COMMANDS_STORAGE_KEY);
    } catch {
      // Ignore storage errors gracefully.
    }
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(WEBSSH_QUICK_COMMANDS_EVENT));
  }
  return defaults;
}

/**
 * Fetches founder-persisted quick commands from the backend API and updates the
 * local cache. Gracefully falls back to localStorage on older backends (404) or
 * non-founder sessions (403).
 */
export async function fetchWebSSHQuickCommands(signal?: AbortSignal): Promise<{ commands: WebSSHQuickCommand[]; remoteSynced: boolean; forbidden?: boolean }> {
  try {
    const res = await api.get<{ commands?: WebSSHQuickCommand[] }>(WEBSSH_QUICK_COMMANDS_API_PATH, { skipCache: true, signal });
    const normalized = normalizeList(res?.commands);
    if (normalized !== null) {
      writeLocalQuickCommands(normalized);
      return { commands: normalized, remoteSynced: true };
    }
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) {
      return { commands: loadWebSSHQuickCommands(), remoteSynced: false, forbidden: true };
    }
  }
  return { commands: loadWebSSHQuickCommands(), remoteSynced: false };
}

export async function persistWebSSHQuickCommands(commands: WebSSHQuickCommand[]): Promise<{ commands: WebSSHQuickCommand[]; remoteSynced: boolean }> {
  const local = saveWebSSHQuickCommands(commands);
  try {
    const res = await api.put<{ commands?: WebSSHQuickCommand[] }>(WEBSSH_QUICK_COMMANDS_API_PATH, { commands: local });
    const normalized = normalizeList(res?.commands);
    if (normalized !== null) {
      writeLocalQuickCommands(normalized);
      return { commands: normalized, remoteSynced: true };
    }
  } catch {
    // Keep local save when backend does not yet support the endpoint.
  }
  return { commands: local, remoteSynced: false };
}

export async function persistResetWebSSHQuickCommands(): Promise<{ commands: WebSSHQuickCommand[]; remoteSynced: boolean }> {
  const local = resetWebSSHQuickCommands();
  try {
    const res = await api.put<{ commands?: WebSSHQuickCommand[] }>(WEBSSH_QUICK_COMMANDS_API_PATH, { reset: true });
    const normalized = normalizeList(res?.commands);
    if (normalized !== null) {
      writeLocalQuickCommands(normalized);
      return { commands: normalized, remoteSynced: true };
    }
  } catch {
    // Keep local reset fallback.
  }
  return { commands: local, remoteSynced: false };
}

export function subscribeWebSSHQuickCommands(onChange: (next: WebSSHQuickCommand[]) => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handleChange = () => onChange(loadWebSSHQuickCommands());
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === WEBSSH_QUICK_COMMANDS_STORAGE_KEY) {
      handleChange();
    }
  };
  window.addEventListener(WEBSSH_QUICK_COMMANDS_EVENT, handleChange);
  window.addEventListener("storage", handleStorage);
  return () => {
    window.removeEventListener(WEBSSH_QUICK_COMMANDS_EVENT, handleChange);
    window.removeEventListener("storage", handleStorage);
  };
}

export function formatQuickCommandForSend(command: string): string {
  const trimmed = command.replace(/\r?\n$/, "");
  return trimmed ? `${trimmed}\n` : "";
}
