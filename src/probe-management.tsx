import { useCallback, useEffect, useId, useMemo, useState, type FormEvent } from "react";
import {
  Activity,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Clock3,
  Database,
  Gauge,
  HardDrive,
  MemoryStick,
  Network,
  Pencil,
  Plus,
  Radar,
  RefreshCw,
  Save,
  Search,
  Server,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { api } from "./api";
import { CountryFlag } from "./country-flag";
import {
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  PageHeader,
  Spinner,
  Surface,
  formatBytes,
} from "./ui";
import "./probe-management.css";
import { StreamingPanel } from "./streaming-panel";
import { Clapperboard } from "lucide-react";

type PingTaskType = "icmp" | "tcp" | "http";

export interface MonitoringPingTask {
  id: number;
  name: string;
  type: PingTaskType;
  target: string;
  interval_sec: number;
  default_enabled: boolean;
  sort_order: number;
  server_ids: number[];
}

export interface MonitoringServerSummary {
  id: number;
  name: string;
  online: boolean;
  country_code?: string;
}

export interface MonitoringRetentionConfig {
  bucket_1m_minutes: number;
  bucket_5m_minutes: number;
  bucket_1h_hours: number;
  metrics: Record<string, number>;
}

export interface MonitoringMetricDescriptor {
  key: string;
  metric_key: string;
  name: string;
  description: string;
  type: string;
  unit: string;
}

export interface MonitoringDBStats {
  history_rows: number;
  ping_rows: number;
  task_count: number;
  db_size_bytes: number;
  freelist_bytes: number;
}

interface TasksResponse {
  tasks: MonitoringPingTask[];
  servers: MonitoringServerSummary[];
}

interface RetentionResponse {
  config: MonitoringRetentionConfig;
  metrics: MonitoringMetricDescriptor[];
  stats: MonitoringDBStats;
}

const retentionTiers = [
  { key: "bucket_1m_minutes", label: "1 分钟精度", unit: "分钟", minutesPerUnit: 1, min: 10, max: 43200 },
  { key: "bucket_5m_minutes", label: "5 分钟精度", unit: "分钟", minutesPerUnit: 1, min: 60, max: 129600 },
  { key: "bucket_1h_hours", label: "1 小时精度", unit: "小时", minutesPerUnit: 60, min: 24, max: 8760 },
] as const;

const metricIcons = new Map([
  ["cpu", Cpu], ["memory", MemoryStick], ["disk", HardDrive], ["network", Network],
  ["load", Gauge], ["processes", Activity], ["ping", Radar],
]);

function formatRetentionDuration(minutes: number) {
  if (!Number.isInteger(minutes) || minutes <= 0) return "请输入保留时长";
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const remainder = minutes % 60;
  return [days && `${days} 天`, hours && `${hours} 小时`, remainder && `${remainder} 分钟`].filter(Boolean).join(" ");
}

type MainTab = "ping" | "streaming" | "retention";
type PingViewMode = "task" | "server";

const probePageSizes = [10, 15, 25, 50, 100];

function ProbeListFooter({
  taskCount, coveredCount, total, page, pageCount, pageSize, onPageChange, onPageSizeChange,
}: {
  taskCount: number;
  coveredCount: number;
  total: number;
  page: number;
  pageCount: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}) {
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);
  const range = first === last ? first : `${first}–${last}`;
  const middle = Math.max(2, Math.min(page - 1, pageCount - 3));
  const numbers = pageCount <= 5
    ? Array.from({ length: pageCount }, (_, index) => index + 1)
    : [1, middle, middle + 1, middle + 2, pageCount];

  function jumpToPage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const destination = Number(new FormData(form).get("page"));
    if (Number.isInteger(destination) && destination >= 1 && destination <= pageCount) {
      onPageChange(destination);
      form.reset();
    }
  }

  return (
    <footer className="probe-mgmt-list-footer">
      <div className="probe-mgmt-list-overview">
        <p><strong>{taskCount}</strong> 个探测任务 <span aria-hidden="true">·</span> 覆盖 <strong>{coveredCount}</strong> 台服务器</p>
        <p role="status">{total ? `显示第 ${range} 条，共 ${total} 条` : "共 0 条"}</p>
      </div>
      <div className="probe-mgmt-list-controls">
        <label className="probe-mgmt-page-size">
          <span>每页</span>
          <select aria-label="每页条数" value={pageSize} onChange={(event) => onPageSizeChange(Number(event.target.value))}>
            {probePageSizes.map((size) => <option key={size} value={size}>{size} 条</option>)}
          </select>
        </label>
        <nav className="probe-mgmt-page-nav" aria-label="列表分页">
          <button type="button" aria-label="上一页" disabled={page === 1} onClick={() => onPageChange(page - 1)}>
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          {numbers.map((number, index) => (
            <div className="probe-mgmt-page-number" key={number}>
              {index > 0 && number - numbers[index - 1] > 1 ? <span aria-hidden="true">…</span> : null}
              <button type="button" aria-label={`第 ${number} 页`} aria-current={number === page ? "page" : undefined} onClick={() => onPageChange(number)}>
                {number}
              </button>
            </div>
          ))}
          <button type="button" aria-label="下一页" disabled={page === pageCount} onClick={() => onPageChange(page + 1)}>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </nav>
        {pageCount > 1 ? (
          <form className="probe-mgmt-page-jump" onSubmit={jumpToPage}>
            <label>
              <span>跳转到</span>
              <input type="number" name="page" aria-label="跳转页码" min={1} max={pageCount} required />
              <span>页</span>
            </label>
            <button type="submit">跳转</button>
          </form>
        ) : null}
      </div>
    </footer>
  );
}

interface TaskFormState {
  id: number | null;
  name: string;
  type: PingTaskType;
  target: string;
  interval_sec: number;
  default_enabled: boolean;
  server_ids: number[];
}

const emptyForm: TaskFormState = {
  id: null,
  name: "",
  type: "icmp",
  target: "",
  interval_sec: 60,
  default_enabled: false,
  server_ids: [],
};

function typeBadgeTone(type: PingTaskType): "info" | "good" | "warn" {
  if (type === "icmp") return "info";
  if (type === "http") return "good";
  return "warn";
}

function isLikelyIPv6Literal(value: string): boolean {
  return value.includes(":") && /^[0-9a-fA-F:]+$/.test(value);
}

function extractHostPort(raw: string): { host: string; port: number } | null {
  const bracketed = raw.match(/^\[([^\]]+)\]:(\d{1,5})$/);
  if (bracketed) {
    const port = Number(bracketed[2]);
    if (Number.isInteger(port) && port >= 1 && port <= 65535) {
      return { host: bracketed[1], port };
    }
    return null;
  }
  const simple = raw.match(/^([^:]+):(\d{1,5})$/);
  if (simple) {
    const port = Number(simple[2]);
    if (Number.isInteger(port) && port >= 1 && port <= 65535) {
      return { host: simple[1], port };
    }
  }
  return null;
}

function isCorruptedPingTarget(task: MonitoringPingTask): boolean {
  const target = task.target.trim();
  if (!target) return true;
  if (task.type === "icmp" || task.type === "tcp") {
    return /^[a-z]+:\/\//i.test(target) || /^https?$/i.test(target);
  }
  return /^https?:\/\/https?$/i.test(target);
}

function validateAndNormalizePingTarget(type: PingTaskType, raw: string): { target?: string; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { error: "请输入探测目标地址" };
  if (trimmed.length > 255 || /[\r\n\t\s]/.test(trimmed)) {
    return { error: "探测目标不能包含空格或换行，且长度不能超过 255 字符" };
  }
  if (type === "http") {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    try {
      const parsed = new URL(withScheme);
      if (!parsed.hostname || /^https?$/i.test(parsed.hostname) || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) {
        return { error: "请输入合法的 HTTP / HTTPS 地址，例如 https://1.1.1.1" };
      }
      if (parsed.port) {
        const port = Number(parsed.port);
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
          return { error: "HTTP 目标端口号必须在 1–65535 之间" };
        }
      }
      return { target: withScheme };
    } catch {
      return { error: "HTTP 目标格式无效，例如 http://www.gstatic.com/generate_204" };
    }
  }
  if (/^[a-z]+:\/\//i.test(trimmed)) {
    return { error: `${type.toUpperCase()} 类型不支持协议前缀，请切换为 HTTP 或填写纯 IP/域名` };
  }
  if (type === "tcp") {
    const hp = extractHostPort(trimmed);
    const bare = trimmed.replace(/^\[|\]$/g, "");
    const host = hp ? hp.host.trim() : bare;
    if (!host || /[/?#]/.test(host) || (!hp && host.includes(":") && !isLikelyIPv6Literal(host)) || /^https?$/i.test(host)) {
      return { error: "TCP 目标格式无效，请填写 IP[:端口] 或域名[:端口]，如 1.1.1.1:443" };
    }
    return { target: trimmed };
  }
  const hp = extractHostPort(trimmed);
  const host = (hp ? hp.host : trimmed).replace(/^\[|\]$/g, "").trim();
  if (!host || /[/?#]/.test(host) || (host.includes(":") && !isLikelyIPv6Literal(host)) || /^https?$/i.test(host)) {
    return { error: "ICMP 目标请填写纯 IP 或域名（如 8.8.8.8），不支持 http / https" };
  }
  return { target: host };
}

export function ProbeManagementPage({
  notify,
  onOpenPlugins,
  monitoringEnabled = true,
  streamingEnabled = true,
  initialTab,
}: {
  notify: (message: string, tone?: "success" | "error") => void;
  onOpenPlugins?: () => void;
  monitoringEnabled?: boolean;
  streamingEnabled?: boolean;
  initialTab?: MainTab;
}) {
  const defaultToggleLabelId = useId();
  const defaultToggleHintId = useId();
  const resolveTab = useCallback(
    (preferred?: MainTab): MainTab => {
      if (preferred === "streaming" && streamingEnabled) return "streaming";
      if (preferred === "retention" && monitoringEnabled) return "retention";
      if (preferred === "ping" && monitoringEnabled) return "ping";
      if (monitoringEnabled) return "ping";
      if (streamingEnabled) return "streaming";
      return "ping";
    },
    [monitoringEnabled, streamingEnabled],
  );
  const [tab, setTab] = useState<MainTab>(() => resolveTab(initialTab));
  useEffect(() => {
    if (initialTab) setTab(resolveTab(initialTab));
  }, [initialTab, resolveTab]);
  useEffect(() => {
    setTab((current) => resolveTab(current));
  }, [resolveTab]);
  const [viewMode, setViewMode] = useState<PingViewMode>("task");

  // Ping tasks state
  const [tasks, setTasks] = useState<MonitoringPingTask[]>([]);
  const [servers, setServers] = useState<MonitoringServerSummary[]>([]);
  const [listSearch, setListSearch] = useState("");
  const [listPage, setListPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [tasksLoading, setTasksLoading] = useState(true);
  const [tasksError, setTasksError] = useState("");
  const [pluginDisabled, setPluginDisabled] = useState(false);

  // Task modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<TaskFormState>(emptyForm);
  const [serverPickerOpen, setServerPickerOpen] = useState(false);
  const [formServerSearch, setFormServerSearch] = useState("");
  const [savingTask, setSavingTask] = useState(false);
  const [taskFormError, setTaskFormError] = useState("");
  const [targetAutoHint, setTargetAutoHint] = useState("");

  // Delete confirmation state
  const [deletingTask, setDeletingTask] = useState<MonitoringPingTask | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  // Server view inline editing state
  const [editingServer, setEditingServer] = useState<MonitoringServerSummary | null>(null);
  const [editingServerTaskIds, setEditingServerTaskIds] = useState<number[]>([]);
  const [serverTaskSearch, setServerTaskSearch] = useState("");
  const [savingServerTasks, setSavingServerTasks] = useState(false);

  // Retention state
  const [retention, setRetention] = useState<MonitoringRetentionConfig | null>(null);
  const [metricsMeta, setMetricsMeta] = useState<MonitoringMetricDescriptor[]>([]);
  const [dbStats, setDbStats] = useState<MonitoringDBStats | null>(null);
  const [retentionLoading, setRetentionLoading] = useState(true);
  const [retentionError, setRetentionError] = useState("");
  const [savingRetention, setSavingRetention] = useState(false);
  const [compacting, setCompacting] = useState(false);

  const serverById = useMemo(() => {
    const map = new Map<number, MonitoringServerSummary>();
    for (const s of servers) map.set(s.id, s);
    return map;
  }, [servers]);

  const coveredCount = useMemo(() => {
    const assignedIds = new Set(tasks.flatMap((task) => task.server_ids ?? []));
    return servers.filter((server) => assignedIds.has(server.id)).length;
  }, [tasks, servers]);

  function changeView(mode: PingViewMode) {
    if (mode === viewMode) return;
    setViewMode(mode);
    setListPage(1);
  }

  function changeSearch(value: string) {
    setListSearch(value);
    setListPage(1);
  }

  const loadTasks = useCallback(async () => {
    setTasksLoading(true);
    setTasksError("");
    try {
      const res = await api.get<TasksResponse>("/api/admin/monitoring/tasks", { skipCache: true });
      setTasks(res.tasks ?? []);
      setServers(res.servers ?? []);
      setPluginDisabled(false);
    } catch (err: unknown) {
      const status = typeof err === "object" && err && "status" in err ? Number((err as { status?: number }).status) : 0;
      if (status === 404) {
        setPluginDisabled(true);
      } else {
        setTasksError(err instanceof Error ? err.message : "读取延迟监测任务失败");
      }
    } finally {
      setTasksLoading(false);
    }
  }, []);

  const loadRetention = useCallback(async () => {
    setRetentionLoading(true);
    setRetentionError("");
    try {
      const res = await api.get<RetentionResponse>("/api/admin/monitoring/retention", { skipCache: true });
      setRetention(res.config);
      setMetricsMeta(res.metrics ?? []);
      setDbStats(res.stats);
      setPluginDisabled(false);
    } catch (err: unknown) {
      const status = typeof err === "object" && err && "status" in err ? Number((err as { status?: number }).status) : 0;
      if (status === 404) {
        setPluginDisabled(true);
      } else {
        setRetentionError(err instanceof Error ? err.message : "读取指标保留配置失败");
      }
    } finally {
      setRetentionLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!monitoringEnabled) {
      setTasksLoading(false);
      setRetentionLoading(false);
      setPluginDisabled(false);
      return;
    }
    void loadTasks();
    void loadRetention();
  }, [monitoringEnabled, loadTasks, loadRetention]);

  function openCreateModal() {
    setForm({ ...emptyForm, server_ids: servers.map((s) => s.id) });
    setServerPickerOpen(false);
    setFormServerSearch("");
    setTaskFormError("");
    setTargetAutoHint("");
    setModalOpen(true);
  }

  function openEditModal(task: MonitoringPingTask) {
    setForm({
      id: task.id,
      name: task.name,
      type: task.type,
      target: task.target,
      interval_sec: task.interval_sec,
      default_enabled: task.default_enabled,
      server_ids: [...(task.server_ids ?? [])],
    });
    setServerPickerOpen(false);
    setFormServerSearch("");
    setTaskFormError("");
    setTargetAutoHint("");
    setModalOpen(true);
  }

  function handleFormTypeChange(nextType: PingTaskType) {
    setTaskFormError("");
    const trimmed = form.target.trim();
    if (/^https?:\/\//i.test(trimmed) && nextType !== "http") {
      try {
        const parsed = new URL(trimmed);
        if (parsed.hostname) {
          if (nextType === "icmp") {
            setForm({ ...form, type: nextType, target: parsed.hostname.replace(/^\[|\]$/g, "") });
            setTargetAutoHint("已自动从 URL 提取主机地址供 ICMP 探测使用");
            return;
          }
          const port = parsed.port || (parsed.protocol === "https:" ? "443" : "80");
          const host = parsed.hostname.includes(":") ? `[${parsed.hostname.replace(/^\[|\]$/g, "")}]` : parsed.hostname;
          setForm({ ...form, type: nextType, target: `${host}:${port}` });
          setTargetAutoHint("已自动从 URL 提取主机与端口供 TCP 探测使用");
          return;
        }
      } catch {
        // Keep raw value so submit validation reports the error clearly.
      }
    }
    if (nextType === "icmp" && trimmed) {
      const hp = extractHostPort(trimmed);
      if (hp) {
        setForm({ ...form, type: nextType, target: hp.host });
        setTargetAutoHint("已自动移除 ICMP 目标中的端口号");
        return;
      }
    }
    setTargetAutoHint("");
    setForm({ ...form, type: nextType });
  }

  function handleFormTargetChange(rawValue: string) {
    setTaskFormError("");
    const trimmed = rawValue.trim();
    if (/^https?:\/\//i.test(trimmed) && form.type !== "http") {
      setForm({ ...form, type: "http", target: rawValue });
      setTargetAutoHint("检测到 http(s):// 协议前缀，已自动切换为 HTTP 探测");
      return;
    }
    setTargetAutoHint("");
    setForm({ ...form, target: rawValue });
  }

  function handleFormTargetBlur() {
    const trimmed = form.target.trim();
    if (!trimmed) return;
    if (/^https?:\/\//i.test(trimmed) && form.type !== "http") {
      setForm({ ...form, type: "http", target: trimmed });
      setTargetAutoHint("检测到 http(s):// 协议前缀，已自动切换为 HTTP 探测");
      return;
    }
    if (form.type === "icmp") {
      const hp = extractHostPort(trimmed);
      if (hp) {
        setForm({ ...form, target: hp.host });
        setTargetAutoHint("已自动移除 ICMP 目标中的端口号");
        return;
      }
    }
    if (trimmed !== form.target) {
      setForm({ ...form, target: trimmed });
    }
  }

  function toggleServerInForm(serverId: number) {
    setForm((prev) => ({
      ...prev,
      server_ids: prev.server_ids.includes(serverId)
        ? prev.server_ids.filter((id) => id !== serverId)
        : [...prev.server_ids, serverId],
    }));
  }

  async function submitTask(event: FormEvent) {
    event.preventDefault();
    const trimmedName = form.name.trim();
    const rawTarget = form.target.trim();
    if (!trimmedName) {
      setTaskFormError("请输入监测任务名称");
      return;
    }
    let effectiveType: PingTaskType = form.type;
    if (/^https?:\/\//i.test(rawTarget) && effectiveType !== "http") {
      effectiveType = "http";
    }
    const checked = validateAndNormalizePingTarget(effectiveType, rawTarget);
    if (checked.error || !checked.target) {
      setTaskFormError(checked.error ?? "探测目标格式无效");
      return;
    }
    const trimmedTarget = checked.target;
    if (effectiveType !== form.type || trimmedTarget !== form.target) {
      setForm((prev) => ({ ...prev, type: effectiveType, target: trimmedTarget }));
    }
    setSavingTask(true);
    setTaskFormError("");
    const payload = {
      name: trimmedName,
      type: effectiveType,
      target: trimmedTarget,
      interval_sec: Math.max(3, Math.min(3600, Number(form.interval_sec) || 60)),
      default_enabled: form.default_enabled,
      server_ids: form.server_ids,
    };
    try {
      if (form.id === null) {
        await api.post<MonitoringPingTask>("/api/admin/monitoring/tasks", payload);
        notify("延迟监测任务已添加并下发到对应 Agent");
      } else {
        await api.put<MonitoringPingTask>(`/api/admin/monitoring/tasks/${form.id}`, payload);
        notify("延迟监测任务已更新并同步至 Agent");
      }
      setModalOpen(false);
      await loadTasks();
    } catch (err: unknown) {
      setTaskFormError(err instanceof Error ? err.message : "保存失败，请检查目标格式是否正确");
    } finally {
      setSavingTask(false);
    }
  }

  async function confirmDeleteTask() {
    if (!deletingTask) return;
    setDeletingBusy(true);
    try {
      await api.delete(`/api/admin/monitoring/tasks/${deletingTask.id}`);
      notify(`已删除监测任务「${deletingTask.name}」`);
      setDeletingTask(null);
      await loadTasks();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : "删除失败", "error");
    } finally {
      setDeletingBusy(false);
    }
  }

  function openServerTasksDialog(server: MonitoringServerSummary) {
    const bound = tasks.filter((t) => (t.server_ids ?? []).includes(server.id)).map((t) => t.id);
    setEditingServer(server);
    setEditingServerTaskIds(bound);
    setServerTaskSearch("");
  }

  async function saveServerTasks() {
    if (!editingServer) return;
    setSavingServerTasks(true);
    try {
      await api.put(`/api/admin/monitoring/servers/${editingServer.id}/tasks`, {
        task_ids: editingServerTaskIds,
      });
      notify(`已更新「${editingServer.name}」的监测任务`);
      setEditingServer(null);
      await loadTasks();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : "保存服务器监测任务失败", "error");
    } finally {
      setSavingServerTasks(false);
    }
  }

  async function saveRetention(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!retention || savingRetention || retentionLoading || compacting) return;
    setSavingRetention(true);
    try {
      const res = await api.put<RetentionResponse>("/api/admin/monitoring/retention", retention);
      setRetention(res.config);
      setDbStats(res.stats);
      notify("保留设置已保存");
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : "保存数据保留配置失败", "error");
    } finally {
      setSavingRetention(false);
    }
  }

  async function compactDatabase() {
    setCompacting(true);
    try {
      const res = await api.post<{ stats: MonitoringDBStats }>("/api/admin/monitoring/retention/compact");
      setDbStats(res.stats);
      notify("已完成过期采样清理与数据库空间压缩");
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : "压缩数据库失败", "error");
    } finally {
      setCompacting(false);
    }
  }

  if ((!monitoringEnabled && !streamingEnabled) || (monitoringEnabled && pluginDisabled && !streamingEnabled)) {
    return (
      <div className="probe-mgmt">
        <PageHeader
          eyebrow="Probe Management"
          title="探针管理"
          description="配置延迟监测、流媒体检测与数据保留。"
        />
        <Surface>
          <EmptyState
            icon={<Radar size={24} />}
            title="相关插件未启用"
            description="请先在「插件市场」安装并启用「延迟与性能监控」或「流媒体解锁检测」插件后再使用探针管理。"
            action={onOpenPlugins ? <Button onClick={onOpenPlugins}>前往插件市场</Button> : undefined}
          />
        </Surface>
      </div>
    );
  }

  return (
    <div className="probe-mgmt">
      <PageHeader
        eyebrow="Probe Management"
        title="探针管理"
        description="管理节点延迟监测、流媒体检测与历史数据。"
        actions={
          <div className="probe-mgmt-header-actions">
            {tab !== "streaming" ? (
              <IconButton
                label="刷新数据"
                disabled={tab === "retention" && (retentionLoading || savingRetention || compacting)}
                onClick={() => {
                  if (tab === "ping") void loadTasks();
                  else void loadRetention();
                }}
              >
                <RefreshCw size={16} className={(tab === "ping" ? tasksLoading : retentionLoading) ? "probe-mgmt-spin" : undefined} />
              </IconButton>
            ) : null}
            {tab === "ping" && monitoringEnabled ? (
              <Button onClick={openCreateModal}>
                <Plus size={16} />
                <span>添加</span>
              </Button>
            ) : null}
          </div>
        }
      />

      <div className="probe-mgmt-tabs" role="tablist" aria-label="探针管理分区">
        {monitoringEnabled ? (
          <button
            type="button"
            role="tab"
            aria-selected={tab === "ping"}
            className={`probe-mgmt-tab${tab === "ping" ? " is-active" : ""}`}
            onClick={() => setTab("ping")}
          >
            <Activity size={15} />
            <span>延迟监测</span>
            <span className="probe-mgmt-tab-count">{tasks.length}</span>
          </button>
        ) : null}
        {streamingEnabled ? (
          <button
            type="button"
            role="tab"
            aria-selected={tab === "streaming"}
            className={`probe-mgmt-tab${tab === "streaming" ? " is-active" : ""}`}
            onClick={() => setTab("streaming")}
          >
            <Clapperboard size={15} />
            <span>流媒体</span>
          </button>
        ) : null}
        {monitoringEnabled ? (
          <button
            type="button"
            role="tab"
            aria-selected={tab === "retention"}
            className={`probe-mgmt-tab${tab === "retention" ? " is-active" : ""}`}
            onClick={() => setTab("retention")}
          >
            <SlidersHorizontal size={15} />
            <span>数据保留</span>
          </button>
        ) : null}
      </div>

      {tab === "streaming" && streamingEnabled ? (
        <StreamingPanel />
      ) : tab === "ping" && monitoringEnabled ? (() => {
        const q = listSearch.trim().toLowerCase();
        const visibleTasks = q
          ? tasks.filter((task) => {
              if (
                task.name.toLowerCase().includes(q) ||
                task.target.toLowerCase().includes(q) ||
                task.type.toLowerCase().includes(q)
              ) {
                return true;
              }
              return (task.server_ids ?? []).some((id) =>
                (serverById.get(id)?.name ?? "").toLowerCase().includes(q)
              );
            })
          : tasks;
        const visibleServers = q
          ? servers.filter((server) => {
              if (
                server.name.toLowerCase().includes(q) ||
                (server.country_code ?? "").toLowerCase().includes(q)
              ) {
                return true;
              }
              return tasks.some(
                (t) =>
                  (t.server_ids ?? []).includes(server.id) &&
                  (t.name.toLowerCase().includes(q) || t.target.toLowerCase().includes(q))
              );
            })
          : servers;
        const total = viewMode === "task" ? visibleTasks.length : visibleServers.length;
        const pageCount = Math.max(1, Math.ceil(total / pageSize));
        const page = Math.min(listPage, pageCount);
        const offset = (page - 1) * pageSize;

        return (
          <section className="probe-mgmt-section" aria-label="延迟监测管理">
            <div className="probe-mgmt-subbar">
              <div className="probe-mgmt-subtabs" role="tablist" aria-label="视图切换">
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === "task"}
                  className={`probe-mgmt-subtab${viewMode === "task" ? " is-active" : ""}`}
                  onClick={() => changeView("task")}
                >
                  任务视图
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === "server"}
                  className={`probe-mgmt-subtab${viewMode === "server" ? " is-active" : ""}`}
                  onClick={() => changeView("server")}
                >
                  服务器视图
                </button>
              </div>
              <div className="probe-mgmt-search-input-wrap probe-mgmt-subbar-search">
                <Search size={15} className="probe-mgmt-search-icon" aria-hidden="true" />
                <input
                  type="text"
                  className="probe-mgmt-search-input"
                  placeholder={viewMode === "server" ? "搜索服务器名称或已启用任务…" : "搜索任务名称、目标或服务器…"}
                  value={listSearch}
                  onChange={(e) => changeSearch(e.target.value)}
                  aria-label={viewMode === "server" ? "搜索服务器" : "搜索任务"}
                />
                {listSearch ? (
                  <button
                    type="button"
                    className="probe-mgmt-search-clear"
                    aria-label="清空列表搜索"
                    onClick={() => changeSearch("")}
                  >
                    <X size={14} />
                  </button>
                ) : null}
              </div>
            </div>

            {tasksError ? <ErrorState message={tasksError} onRetry={() => void loadTasks()} /> : null}
            {tasksLoading && tasks.length === 0 ? (
              <Surface><div className="probe-mgmt-loading"><Spinner label="正在加载延迟监测任务…" /></div></Surface>
            ) : (
              <Surface className="probe-mgmt-table-card">
                {viewMode === "task" && tasks.length === 0 ? (
                  <EmptyState
                    icon={<Activity size={24} />}
                    title="暂无延迟监测任务"
                    description="点击右上角「添加」创建 ICMP、TCP 或 HTTP 延迟监测目标。"
                    action={<Button onClick={openCreateModal}><Plus size={15} /><span>添加监测任务</span></Button>}
                  />
                ) : viewMode === "server" && servers.length === 0 ? (
                  <EmptyState icon={<Server size={24} />} title="暂无已接入的服务器" description="在「服务管理」添加服务器后即可在此分配延迟探测任务。" />
                ) : total === 0 ? (
                  <EmptyState
                    icon={<Search size={22} />}
                    title={viewMode === "task" ? "未找到匹配的监测任务" : "未找到匹配的服务器"}
                    description={viewMode === "task"
                      ? `没有与「${listSearch}」匹配的任务、目标地址或服务器。`
                      : `没有与「${listSearch}」匹配的服务器或任务。`}
                    action={<Button variant="secondary" onClick={() => changeSearch("")}>清空搜索</Button>}
                  />
                ) : viewMode === "task" ? (
                  <div className="probe-mgmt-table-scroll">
                    <table className="probe-mgmt-table is-tasks">
                      <thead>
                        <tr>
                          <th>名称</th>
                          <th>服务器</th>
                          <th>目标</th>
                          <th>类型</th>
                          <th>间隔</th>
                          <th className="probe-mgmt-col-actions">操作</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleTasks.slice(offset, offset + pageSize).map((task) => {
                          const assigned = (task.server_ids ?? [])
                            .map((id) => serverById.get(id)?.name)
                            .filter((name): name is string => Boolean(name));
                          const previewNames = assigned.slice(0, 4).join(", ");
                          const moreCount = assigned.length - 4;
                          return (
                            <tr key={task.id}>
                              <td>
                                <div className="probe-mgmt-name-cell">
                                  <strong>{task.name}</strong>
                                  {task.default_enabled ? <Badge tone="info">默认开启</Badge> : null}
                                </div>
                              </td>
                              <td className="probe-mgmt-servers-cell" title={assigned.join(", ") || "未绑定服务器"}>
                                {assigned.length === 0 ? (
                                  <span className="probe-mgmt-muted">未分配</span>
                                ) : (
                                  <>
                                    <span>{previewNames}</span>
                                    {moreCount > 0 ? <span className="probe-mgmt-more"> +{moreCount}</span> : null}
                                  </>
                                )}
                              </td>
                              <td className="probe-mgmt-mono">
                                <span className="probe-mgmt-target-cell">
                                  <span>{task.target}</span>
                                  {isCorruptedPingTarget(task) ? <Badge tone="warn">目标异常</Badge> : null}
                                </span>
                              </td>
                              <td>
                                <Badge tone={typeBadgeTone(task.type)} className="probe-mgmt-type-badge">{task.type}</Badge>
                              </td>
                              <td className="probe-mgmt-num">{task.interval_sec}s</td>
                              <td className="probe-mgmt-col-actions">
                                <div className="probe-mgmt-row-actions">
                                  <IconButton label={`编辑 ${task.name}`} onClick={() => openEditModal(task)}>
                                    <Pencil size={15} />
                                  </IconButton>
                                  <IconButton
                                    label={`删除 ${task.name}`}
                                    className="probe-mgmt-del-btn"
                                    onClick={() => setDeletingTask(task)}
                                  >
                                    <Trash2 size={15} />
                                  </IconButton>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="probe-mgmt-table-scroll">
                    <table className="probe-mgmt-table is-servers">
                      <thead>
                        <tr>
                          <th>服务器</th>
                          <th>状态</th>
                          <th>已启用监测任务</th>
                          <th className="probe-mgmt-col-actions">操作</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleServers.slice(offset, offset + pageSize).map((server) => {
                          const serverTasks = tasks.filter((t) => (t.server_ids ?? []).includes(server.id));
                          return (
                            <tr key={server.id}>
                              <td>
                                <div className="probe-mgmt-server-name">
                                  {server.country_code ? <CountryFlag countryCode={server.country_code} fallbackSize={16} /> : <Server size={15} />}
                                  <strong>{server.name}</strong>
                                </div>
                              </td>
                              <td>
                                <Badge tone={server.online ? "good" : "neutral"}>{server.online ? "在线" : "离线"}</Badge>
                              </td>
                              <td>
                                {serverTasks.length === 0 ? (
                                  <span className="probe-mgmt-muted">未配置监测</span>
                                ) : (
                                  <div className="probe-mgmt-chip-list">
                                    {serverTasks.map((t) => (
                                      <span key={t.id} className="probe-mgmt-task-chip">
                                        <span>{t.name}</span>
                                        <small>{t.type}</small>
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </td>
                              <td className="probe-mgmt-col-actions">
                                <Button variant="secondary" onClick={() => openServerTasksDialog(server)}>
                                  <Pencil size={14} />
                                  <span>配置</span>
                                </Button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
                <ProbeListFooter
                  key={viewMode}
                  taskCount={tasks.length}
                  coveredCount={coveredCount}
                  total={total}
                  page={page}
                  pageCount={pageCount}
                  pageSize={pageSize}
                  onPageChange={setListPage}
                  onPageSizeChange={(size) => {
                    setPageSize(size);
                    setListPage(1);
                  }}
                />
              </Surface>
            )}
          </section>
        );
      })() : (
        <section className="probe-mgmt-section probe-mgmt-retention" aria-label="数据保留">
          {retentionError ? <ErrorState message={retentionError} onRetry={() => void loadRetention()} /> : null}

          {dbStats ? (
            <Surface className="probe-mgmt-card">
              <div className="probe-mgmt-card-head probe-mgmt-card-head-row">
                <h2 className="probe-mgmt-card-title"><Database size={18} />存储概况</h2>
                <Button variant="secondary" disabled={compacting || savingRetention || retentionLoading} onClick={() => void compactDatabase()}>
                  {compacting ? <Spinner size={14} label="正在压缩…" /> : <><Sparkles size={15} />清理并压缩</>}
                </Button>
              </div>
              <dl className="probe-mgmt-stats-grid">
                <div className="probe-mgmt-stat">
                  <dt><Database size={15} />数据库大小</dt>
                  <dd>{formatBytes(dbStats.db_size_bytes)}</dd>
                </div>
                <div className="probe-mgmt-stat">
                  <dt><HardDrive size={15} />可回收空间</dt>
                  <dd>{formatBytes(dbStats.freelist_bytes)}</dd>
                  {dbStats.db_size_bytes > 0 ? <dd className="probe-mgmt-stat-note">
                    占数据库 {(dbStats.freelist_bytes / dbStats.db_size_bytes).toLocaleString("zh-CN", { style: "percent", maximumFractionDigits: 2 })}
                  </dd> : null}
                </div>
                <div className="probe-mgmt-stat">
                  <dt><Activity size={15} />性能记录</dt>
                  <dd>{dbStats.history_rows.toLocaleString("zh-CN")} <small>条</small></dd>
                </div>
                <div className="probe-mgmt-stat">
                  <dt><Radar size={15} />延迟记录</dt>
                  <dd>{dbStats.ping_rows.toLocaleString("zh-CN")} <small>条</small></dd>
                </div>
              </dl>
            </Surface>
          ) : null}

          {retentionLoading && !retention ? (
            <Surface><div className="probe-mgmt-loading"><Spinner label="正在加载保留设置…" /></div></Surface>
          ) : retention ? (
            <form className="probe-mgmt-section" onSubmit={(event) => void saveRetention(event)}>
              <Surface className="probe-mgmt-card">
                <div className="probe-mgmt-card-head">
                  <h2 className="probe-mgmt-card-title"><Clock3 size={18} />采样精度</h2>
                </div>
                <div className="probe-mgmt-retention-flow">
                  <div className="probe-mgmt-flow-track" aria-hidden="true">
                    {retentionTiers.map(({ key }, idx) => (
                      <span key={key} className={`probe-mgmt-flow-seg is-tier-${idx}`} />
                    ))}
                  </div>
                  <div className="probe-mgmt-flow-labels">
                    {retentionTiers.map(({ key, label, minutesPerUnit }, idx) => (
                      <span key={key} className={`probe-mgmt-flow-item is-tier-${idx}`}>
                        <span className="probe-mgmt-flow-title">
                          <i className={`probe-mgmt-flow-dot is-tier-${idx}`} aria-hidden="true" />
                          <span>{label.replace("精度", "").trim()}</span>
                        </span>
                        <strong>{formatRetentionDuration(retention[key] * minutesPerUnit)}</strong>
                      </span>
                    ))}
                  </div>
                </div>
                <div className="probe-mgmt-buckets-grid">
                  {retentionTiers.map(({ key, label, unit, min, max }, idx) => {
                    const value = retention[key];
                    return (
                      <label key={key} className={`probe-mgmt-bucket-field is-tier-${idx}`}>
                        <span className="probe-mgmt-bucket-label">
                          <i className={`probe-mgmt-flow-dot is-tier-${idx}`} aria-hidden="true" />
                          <span>{label}</span>
                        </span>
                        <span className="probe-mgmt-unit-input">
                          <input
                            type="number"
                            min={key === "bucket_5m_minutes" ? Math.max(min, retention.bucket_1m_minutes || 0) : min}
                            max={max}
                            step={1}
                            required
                            disabled={savingRetention || retentionLoading || compacting}
                            aria-label={label + "保留时长（" + unit + "）"}
                            value={Number.isFinite(value) ? value : ""}
                            onChange={(e) => setRetention({ ...retention, [key]: e.currentTarget.valueAsNumber })}
                          />
                          <span aria-hidden="true">{unit}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </Surface>

              <Surface className="probe-mgmt-card">
                <div className="probe-mgmt-card-head">
                  <h2 className="probe-mgmt-card-title"><Gauge size={18} />各指标保留天数</h2>
                  <p>设为 0 天，保存后停止记录该指标并清理其历史。</p>
                </div>
                {metricsMeta.length > 0 ? (
                  <div className="probe-mgmt-metric-list">
                    {metricsMeta.map((metric) => {
                      const days = retention.metrics[metric.key] ?? 30;
                      const Icon = metricIcons.get(metric.key) ?? Activity;
                      return (
                        <label className="probe-mgmt-metric-row" key={metric.key}>
                          <span className="probe-mgmt-metric-icon"><Icon size={18} aria-hidden="true" /></span>
                          <span className="probe-mgmt-metric-copy">
                            <strong>{metric.name}{days === 0 ? <Badge tone="neutral">停存</Badge> : null}</strong>
                            <span>{metric.description}</span>
                          </span>
                          <span className="probe-mgmt-unit-input">
                            <input
                              type="number"
                              min={0}
                              max={365}
                              step={1}
                              required
                              disabled={savingRetention || retentionLoading || compacting}
                              aria-label={metric.name + " 保留天数"}
                              value={Number.isFinite(days) ? days : ""}
                              onChange={(e) => setRetention({
                                ...retention, metrics: { ...retention.metrics, [metric.key]: e.currentTarget.valueAsNumber },
                              })}
                            />
                            <span aria-hidden="true">天</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                ) : null}
                <div className="probe-mgmt-card-foot">
                  <Button type="submit" disabled={savingRetention || retentionLoading || compacting}>
                    {savingRetention ? <Spinner size={14} label="正在保存…" /> : <><Save size={15} />保存保留设置</>}
                  </Button>
                </div>
              </Surface>
            </form>
          ) : null}
        </section>
      )}

      {modalOpen ? (
        <Dialog
          title={form.id === null ? "添加" : "编辑延迟监测任务"}
          onClose={() => !savingTask && setModalOpen(false)}
          medium
        >
          <form className="probe-mgmt-form" onSubmit={(e) => void submitTask(e)}>
            <Field label="名称">
              <input
                type="text"
                placeholder="例如：Google、Cloudflare、Beijing Unicom"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                maxLength={80}
                required
              />
            </Field>
            <Field label="类型">
              <select
                value={form.type}
                onChange={(e) => handleFormTypeChange(e.target.value as PingTaskType)}
              >
                <option value="icmp">ICMP</option>
                <option value="tcp">TCP</option>
                <option value="http">HTTP</option>
              </select>
            </Field>
            <Field label="目标" hint={targetAutoHint || undefined}>
              <input
                type="text"
                placeholder="1.1.1.1 | 1.1.1.1:80 | https://1.1.1.1"
                value={form.target}
                onChange={(e) => handleFormTargetChange(e.target.value)}
                onBlur={handleFormTargetBlur}
                maxLength={255}
                required
              />
            </Field>
            {(() => {
              const selectedSet = new Set(form.server_ids);
              const selectedFormServers = servers.filter((s) => selectedSet.has(s.id));
              const allSelected = servers.length > 0 && form.server_ids.length === servers.length;
              const sq = formServerSearch.trim().toLowerCase();
              const filteredFormServers = sq
                ? servers.filter((s) => s.name.toLowerCase().includes(sq))
                : servers;
              return (
                <div className="field probe-mgmt-field-block">
                  <span className="field-label">服务器</span>
                  <div className="probe-mgmt-server-card">
                    <div className="probe-mgmt-server-card-head">
                      <div className="probe-mgmt-server-summary">
                        <span className="probe-mgmt-server-icon" aria-hidden="true">
                          <Server size={15} />
                        </span>
                        <div className="probe-mgmt-server-summary-text">
                          <div className="probe-mgmt-server-summary-title">
                            <span>
                              {servers.length === 0
                                ? "暂无可选服务器"
                                : form.server_ids.length === 0
                                  ? "暂未选择监测服务器"
                                  : `已选择 ${form.server_ids.length} / ${servers.length} 台服务器`}
                            </span>
                            {servers.length > 0 ? (
                              <Badge tone={form.server_ids.length > 0 ? "good" : "neutral"}>
                                {form.server_ids.length} / {servers.length}
                              </Badge>
                            ) : null}
                          </div>
                          {!serverPickerOpen ? (
                            selectedFormServers.length > 0 ? (
                              <div className="probe-mgmt-server-chips">
                                {selectedFormServers.slice(0, 6).map((s) => (
                                  <span key={s.id} className="probe-mgmt-server-chip">
                                    <span className={`probe-mgmt-server-dot${s.online ? " is-online" : ""}`} aria-hidden="true" />
                                    <span>{s.name}</span>
                                  </span>
                                ))}
                                {selectedFormServers.length > 6 ? (
                                  <span className="probe-mgmt-server-chip is-more">+{selectedFormServers.length - 6}</span>
                                ) : null}
                              </div>
                            ) : servers.length > 0 ? (
                              <span className="probe-mgmt-server-empty-hint">
                                点击右侧「选择服务器」勾选需要执行此监测的节点
                              </span>
                            ) : null
                          ) : null}
                        </div>
                      </div>
                      {servers.length > 0 ? (
                        <div className="probe-mgmt-server-card-actions">
                          <Button
                            variant="ghost"
                            className="probe-mgmt-compact-btn"
                            onClick={() => setForm({
                              ...form,
                              server_ids: allSelected ? [] : servers.map((s) => s.id),
                            })}
                          >
                            {allSelected ? "清空" : "全选"}
                          </Button>
                          <Button
                            variant="secondary"
                            className={`probe-mgmt-compact-btn${serverPickerOpen ? " is-open" : ""}`}
                            aria-expanded={serverPickerOpen}
                            onClick={() => setServerPickerOpen((v) => !v)}
                          >
                            <span>{serverPickerOpen ? "收起列表" : "选择服务器"}</span>
                            <ChevronDown size={14} className="probe-mgmt-chevron" aria-hidden="true" />
                          </Button>
                        </div>
                      ) : null}
                    </div>
                    {serverPickerOpen ? (
                      <div className="probe-mgmt-picker-box probe-mgmt-picker-drawer">
                        {servers.length > 0 ? (
                          <div className="probe-mgmt-search-input-wrap probe-mgmt-picker-search">
                            <Search size={14} className="probe-mgmt-search-icon" aria-hidden="true" />
                            <input
                              type="text"
                              className="probe-mgmt-search-input"
                              placeholder="检索服务器名称…"
                              value={formServerSearch}
                              onChange={(e) => setFormServerSearch(e.target.value)}
                              aria-label="检索服务器名称"
                            />
                            {formServerSearch ? (
                              <button
                                type="button"
                                className="probe-mgmt-search-clear"
                                aria-label="清空服务器搜索"
                                onClick={() => setFormServerSearch("")}
                              >
                                <X size={13} />
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                        <div className="probe-mgmt-server-picker" role="group" aria-label="选择监测服务器">
                          {servers.length === 0 ? (
                            <span className="probe-mgmt-muted probe-mgmt-picker-empty">暂无可选服务器</span>
                          ) : filteredFormServers.length === 0 ? (
                            <span className="probe-mgmt-muted probe-mgmt-search-empty probe-mgmt-picker-empty">未找到匹配「{formServerSearch}」的服务器</span>
                          ) : filteredFormServers.map((s) => {
                            const checked = selectedSet.has(s.id);
                            return (
                              <button
                                key={s.id}
                                type="button"
                                className={`probe-mgmt-server-option${checked ? " is-selected" : ""}`}
                                onClick={() => toggleServerInForm(s.id)}
                              >
                                <span className="probe-mgmt-check">{checked ? <Check size={13} /> : null}</span>
                                <span className="probe-mgmt-server-opt-name">{s.name}</span>
                                <Badge tone={s.online ? "good" : "neutral"}>{s.online ? "在线" : "离线"}</Badge>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}
                    <label className="probe-mgmt-default-row">
                      <span className="probe-mgmt-default-copy">
                        <span id={defaultToggleLabelId} className="probe-mgmt-default-title">默认开启</span>
                        <span id={defaultToggleHintId} className="probe-mgmt-default-hint">
                          开启后，新加入的服务器会自动启用此监测；已存在的服务器不受影响。
                        </span>
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={form.default_enabled}
                        aria-labelledby={defaultToggleLabelId}
                        aria-describedby={defaultToggleHintId}
                        className={`toggle ${form.default_enabled ? "is-on" : ""}`}
                        onClick={() => setForm({ ...form, default_enabled: !form.default_enabled })}
                      >
                        <span />
                      </button>
                    </label>
                  </div>
                </div>
              );
            })()}
            <Field label="间隔 (秒)">
              <input
                type="number"
                min={3}
                max={3600}
                value={form.interval_sec}
                onChange={(e) => setForm({ ...form, interval_sec: Number(e.target.value) })}
              />
            </Field>
            {taskFormError ? <ErrorState message={taskFormError} /> : null}
            <div className="dialog-actions">
              <Button variant="secondary" disabled={savingTask} onClick={() => setModalOpen(false)}>关闭</Button>
              <Button type="submit" disabled={savingTask}>
                {savingTask ? <Spinner size={14} label="正在保存…" /> : form.id === null ? "添加" : "保存"}
              </Button>
            </div>
          </form>
        </Dialog>
      ) : null}

      {editingServer ? (() => {
        const keyword = serverTaskSearch.trim().toLowerCase();
        const filteredTasks = keyword
          ? tasks.filter((t) =>
              t.name.toLowerCase().includes(keyword) ||
              t.target.toLowerCase().includes(keyword) ||
              t.type.toLowerCase().includes(keyword)
            )
          : tasks;
        return (
          <Dialog
            title={`配置「${editingServer.name}」延迟监测`}
            description="勾选需要在此服务器上运行的延迟监测任务，保存后将自动下发到 Agent。"
            onClose={() => !savingServerTasks && setEditingServer(null)}
            medium
          >
            {tasks.length > 0 ? (
              <div className="probe-mgmt-dialog-search-bar">
                <div className="probe-mgmt-search-input-wrap">
                  <Search size={15} className="probe-mgmt-search-icon" aria-hidden="true" />
                  <input
                    type="text"
                    className="probe-mgmt-search-input"
                    placeholder="搜索任务名称、目标地址或协议（如 icmp / tcp / 8.8.8.8）…"
                    value={serverTaskSearch}
                    onChange={(e) => setServerTaskSearch(e.target.value)}
                    aria-label="搜索延迟监测任务"
                  />
                  {serverTaskSearch ? (
                    <button
                      type="button"
                      className="probe-mgmt-search-clear"
                      aria-label="清空搜索"
                      onClick={() => setServerTaskSearch("")}
                    >
                      <X size={14} />
                    </button>
                  ) : null}
                </div>
                <span className="probe-mgmt-search-meta">
                  已选 <strong>{editingServerTaskIds.length}</strong> / {tasks.length}
                </span>
              </div>
            ) : null}
            <div className="probe-mgmt-server-picker is-inline">
              {tasks.length === 0 ? (
                <span className="probe-mgmt-muted">请先在「任务视图」中创建延迟监测任务</span>
              ) : filteredTasks.length === 0 ? (
                <span className="probe-mgmt-muted probe-mgmt-search-empty">未找到匹配「{serverTaskSearch}」的监测任务</span>
              ) : filteredTasks.map((t) => {
                const checked = editingServerTaskIds.includes(t.id);
                return (
                  <button
                    key={t.id}
                    type="button"
                    className={`probe-mgmt-server-option${checked ? " is-selected" : ""}`}
                    onClick={() => setEditingServerTaskIds((prev) =>
                      prev.includes(t.id) ? prev.filter((id) => id !== t.id) : [...prev, t.id]
                    )}
                  >
                    <span className="probe-mgmt-check">{checked ? <Check size={13} /> : null}</span>
                    <span className="probe-mgmt-task-opt-title">{t.name}</span>
                    <span className="probe-mgmt-mono probe-mgmt-muted">{t.target}</span>
                    <Badge tone={typeBadgeTone(t.type)}>{t.type}</Badge>
                  </button>
                );
              })}
            </div>
            <div className="dialog-actions">
              <Button variant="secondary" disabled={savingServerTasks} onClick={() => setEditingServer(null)}>取消</Button>
              <Button disabled={savingServerTasks} onClick={() => void saveServerTasks()}>
                {savingServerTasks ? <Spinner size={14} label="正在保存…" /> : "保存"}
              </Button>
            </div>
          </Dialog>
        );
      })() : null}

      {deletingTask ? (
        <ConfirmDialog
          title="删除延迟监测任务"
          description={`确定删除「${deletingTask.name}」（${deletingTask.target}）吗？关联的历史延迟采样也会一并清理。`}
          confirmLabel="确认删除"
          working={deletingBusy}
          onCancel={() => setDeletingTask(null)}
          onConfirm={() => void confirmDeleteTask()}
        />
      ) : null}
    </div>
  );
}
