import { useState } from "react";
import { CalendarClock, ChartNoAxesCombined, ChevronRight, CircleAlert, Gauge, UserPlus, Users } from "lucide-react";
import { Surface, formatBytes } from "./ui";

export type UserSegment = "all" | "due" | "quota" | "new" | "expired" | "exhausted" | "unassigned" | "renewal" | "restricted" | "sync_issues";

export const userSegmentLabels: Record<UserSegment, string> = {
  all: "全部用户", due: "7 天内到期", quota: "额度告警", new: "近 7 天新增",
  renewal: "待续期", restricted: "服务受限", sync_issues: "下发异常",
  expired: "授权已到期", exhausted: "额度已用尽", unassigned: "尚未授权",
};

export type UserDashboardData = {
  renewal: number;
  restricted: number;
  sync_issues: number;
  due: number;
  expired: number;
  quota: number;
  exhausted: number;
  unassigned: number;
  new: number;
  today: string;
  traffic: { date: string; bytes: number }[];
};

const filters = [
  { key: "all", icon: Users },
  { key: "renewal", icon: CalendarClock, note: "即将到期或已到期" },
  { key: "restricted", icon: Gauge, note: "额度用尽或下发异常" },
  { key: "unassigned", icon: UserPlus, note: "尚未分配服务" },
] as const;
const countLabel = (n?: number) => typeof n === "number" ? n.toLocaleString("zh-CN") : "—";

export function UserManagementFilters({ data, counts, segment, onSegment }: {
  data?: UserDashboardData;
  counts?: { total: number; active: number };
  segment?: UserSegment;
  onSegment: (segment: UserSegment) => void;
}) {
  return <div className="um-directory-views" role="group" aria-label="用户列表视图">
    {filters.map(filter => {
      const Icon = filter.icon;
      const value = filter.key === "all" ? counts?.total : data?.[filter.key];
      const active = filter.key === segment
        || (filter.key === "renewal" && (segment === "due" || segment === "expired"))
        || (filter.key === "restricted" && (segment === "exhausted" || segment === "sync_issues"));
      const label = userSegmentLabels[filter.key];
      const note = filter.key === "all" ? counts ? `${countLabel(counts.active)} 位启用` : "账号启用情况" : filter.note;
      return <button type="button" className={`um-directory-view um-directory-view-${filter.key}`} key={filter.key}
        aria-label={`${label}，${value === undefined ? "暂无数据" : `${countLabel(value)} 位`}，${note}`}
        aria-pressed={active} onClick={() => onSegment(filter.key)}>
        <Icon size={17} aria-hidden="true"/>
        <span>{label}</span>
        <strong>{countLabel(value)}</strong>
      </button>;
    })}
  </div>;
}

const dashboardMetrics = [
  { key: "all", label: "普通用户", icon: Users },
  { key: "due", icon: CalendarClock, note: "套餐和独立授权" },
  { key: "quota", icon: Gauge, note: "接近上限或已用尽" },
  { key: "new", icon: UserPlus, note: "按注册日期统计" },
] as const;
const attentionMetrics = ["expired", "exhausted", "unassigned"] as const;

export function UserManagementDashboard({ data, counts, loading, onSegment }: {
  data?: UserDashboardData;
  counts?: { total: number; active: number };
  loading: boolean;
  onSegment: (segment: UserSegment) => void;
}) {
  return <section className="um-dashboard" aria-label="运营总览">
    <div className="um-dashboard-metrics">
      {dashboardMetrics.map(metric => {
        const Icon = metric.icon;
        const value = metric.key === "all" ? counts?.total : data?.[metric.key];
        const label = metric.key === "all" ? metric.label : userSegmentLabels[metric.key];
        const note = metric.key === "all" ? counts ? `${countLabel(counts.active)} 位启用` : "账号启用情况" : metric.note;
        return <button key={metric.key} type="button" className={`um-dashboard-metric um-dashboard-metric-${metric.key}`}
          onClick={() => onSegment(metric.key)}>
          <span className="um-dashboard-metric-label">{label}</span>
          <Icon size={19} aria-hidden="true"/>
          <strong>{countLabel(value)}</strong>
          <small>{note}</small>
        </button>;
      })}
    </div>
    <div className="um-dashboard-body">
      <TrafficTrend data={data} loading={loading}/>
      <Surface className="um-dashboard-panel um-attention">
        <h2><CircleAlert size={18} aria-hidden="true"/>需要处理</h2>
        {attentionMetrics.map(key => <button type="button" key={key} onClick={() => onSegment(key)}>
          <span>{userSegmentLabels[key]}</span><strong>{countLabel(data?.[key])}</strong><ChevronRight size={16} aria-hidden="true"/>
        </button>)}
      </Surface>
    </div>
  </section>;
}

function TrafficTrend({ data, loading }: { data?: UserDashboardData; loading: boolean }) {
  const [range, setRange] = useState(7);
  const traffic = new Map((data?.traffic ?? []).map(point => [point.date, point.bytes]));
  const end = data?.today;
  // The server supplies calendar dates. Use UTC for date arithmetic only so
  // browser timezone differences do not change the displayed time window.
  const lastDay = end ? Date.parse(end + "T00:00:00Z") : NaN;
  const days = Number.isFinite(lastDay) ? Array.from({ length: range }, (_, index) => {
    const date = new Date(lastDay - (range - 1 - index) * 86_400_000).toISOString().slice(0, 10);
    return { date, bytes: traffic.get(date) };
  }) : [];
  const recorded = days.filter(day => day.bytes !== undefined);
  const total = recorded.reduce((sum, day) => sum + (day.bytes ?? 0), 0);
  const peak = Math.max(1, ...recorded.map(day => day.bytes ?? 0));
  return <Surface className="um-dashboard-panel um-trend">
    <div className="um-trend-heading">
      <div>
        <h2><ChartNoAxesCombined size={18} aria-hidden="true"/>计费流量趋势</h2>
        {recorded.length > 0 ? <p><strong>{formatBytes(total)}</strong> <small>近 {range} 天已记录</small></p> : null}
      </div>
      <div className="um-trend-range" role="group" aria-label="计费流量统计范围">
        {[7, 30].map(value => <button type="button" key={value} aria-pressed={range === value} onClick={() => setRange(value)}>{value} 天</button>)}
      </div>
    </div>
    {recorded.length ? <>
      <div className="um-trend-chart" role="img" aria-label={`近 ${range} 天节点计费流量。${recorded.map(day => `${day.date} ${formatBytes(day.bytes)}`).join("，")}`}>
        <div className="um-trend-scale" aria-hidden="true"><span>{formatBytes(peak)}</span><span>{formatBytes(peak / 2)}</span><span>0 B</span></div>
        <div className="um-trend-plot" aria-hidden="true">
          <div className="um-trend-grid"><i/><i/><i/></div>
          <div className="um-trend-bars">{days.map(day =>
            <span key={day.date} title={`${day.date} · ${day.bytes === undefined ? "无记录" : formatBytes(day.bytes)}`}>
              {day.bytes !== undefined ? <i style={{ height: `${Math.max(2, day.bytes / peak * 100)}%` }}/> : null}
            </span>)}</div>
          <div className="um-trend-dates"><span>{days[0]?.date.slice(5)}</span><span>{end?.slice(5)}</span></div>
        </div>
      </div>
      <small className="um-trend-note">普通用户节点计费流量 · 已记录 {recorded.length}/{range} 天</small>
    </> : <div className="um-trend-empty">
      {loading ? "正在载入流量记录…" : "这段时间暂无计费记录"}
      {!loading && <small>收到用户节点计费流量后，趋势会按日更新</small>}
    </div>}
  </Surface>;
}
