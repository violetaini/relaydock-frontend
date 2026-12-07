import { lazy } from "react";
import "./monitoring-panel.css";

function loadMonitoringDetail() {
  return import("./monitoring-panel");
}

export const MonitoringDetailPage = lazy(() => loadMonitoringDetail().then((module) => ({ default: module.MonitoringDetailPage })));

export function preloadMonitoringDetail() {
  void loadMonitoringDetail().catch(() => {});
}

export function MonitoringChartLoading({ latency = false, active = true }: { latency?: boolean; active?: boolean }) {
  return <div className="monitoring-chart-loading" data-latency={latency} data-active={active}
    role={active ? "status" : undefined} aria-label={active ? "正在加载图表数据" : undefined} aria-hidden={!active || undefined}>
    <div className="monitoring-loading-grid" aria-hidden="true">
      {Array.from({ length: latency ? 1 : 6 }, (_, index) => <div className="monitoring-loading-card" key={index}>
        <span />
        <i />
      </div>)}
    </div>
    <div className="monitoring-loading-label" aria-hidden="true">
      <span className="monitoring-loading-ring" />
      正在加载图表数据…
    </div>
  </div>;
}
