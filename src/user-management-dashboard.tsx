import { useState } from "react";
import { CalendarClock, ChartNoAxesCombined, ChevronRight, CircleAlert, Gauge, UserPlus, Users } from "lucide-react";
import { Surface, formatBytes } from "./ui";

export type UserSegment = "all" | "due" | "quota" | "new" | "expired" | "exhausted" | "unassigned";

export const userSegmentLabels: Record<UserSegment, string> = {
  all: "全部用户", due: "7 天内到期", quota: "额度告警", new: "近 7 天新增",
  expired: "授权已到期", exhausted: "额度已用尽", unassigned: "尚未授权",
};

export type UserDashboardData = {
  due: number;
  expired: number;
  quota: number;
  exhausted: number;
  unassigned: number;
  new: number;
  today: string;
  traffic: { date: string; bytes: number }[];
};

const cards = [
  { key: "all", icon: Users },
  { key: "due", icon: CalendarClock, note: "套餐和独立授权" },
  { key: "quota", icon: Gauge, note: "接近上限或已用尽" },
  { key: "new", icon: UserPlus, note: "按注册日期统计" },
] as const;
const attention = [
  { key: "expired", note: "查看到期授权" },
  { key: "exhausted", note: "查看受限用户" },
  { key: "unassigned", note: "查看待分配用户" },
] as const;
const countLabel = (n?: number) => typeof n === "number" ? n.toLocaleString("zh-CN") : "—";

export function UserManagementDashboard({ data, counts, segment, onSegment, loading }: {
  data?: UserDashboardData;
  counts?: { total: number; active: number };
  segment: UserSegment;
  onSegment: (segment: UserSegment) => void;
  loading: boolean;
}) {
  return <section className="um-dashboard" aria-label="运营总览">
    <div className="um-dashboard-kpis">
      {cards.map(card => {
        const Icon = card.icon;
        const value = card.key === "all" ? counts?.total : data?.[card.key];
        const label = card.key === "all" ? "普通用户" : userSegmentLabels[card.key];
        const note = card.key === "all" ? counts ? `${countLabel(counts.active)} 位启用` : "账号启用情况" : card.note;
        return <button type="button" className={`um-kpi um-kpi-${card.key}`} key={card.key}
          aria-label={`${label}，${value === undefined ? "暂无数据" : `${countLabel(value)} 位`}，${note}`}
          aria-pressed={segment === card.key} onClick={() => onSegment(card.key)}>
          <span className="um-kpi-heading">{label}<span className="um-kpi-icon"><Icon size={19} aria-hidden="true"/></span></span>
          <strong>{countLabel(value)}</strong>
          <small>{note}</small>
        </button>;
      })}
    </div>
    <div className="um-dashboard-body">
      <TrafficTrend data={data} loading={loading}/>
      <Surface className="um-dashboard-panel um-attention">
        <h2><CircleAlert size={18} aria-hidden="true"/>需要处理</h2>
        {attention.map(item => <button type="button" className="um-attention-item" key={item.key}
          aria-pressed={segment === item.key} onClick={() => onSegment(item.key)}>
          <span><strong>{userSegmentLabels[item.key]}</strong><small>{item.note}</small></span>
          <span className="um-attention-count">{countLabel(data?.[item.key])}<small> 位</small><ChevronRight size={16} aria-hidden="true"/></span>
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
      <div><h2><ChartNoAxesCombined size={18} aria-hidden="true"/>计费流量趋势</h2>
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
