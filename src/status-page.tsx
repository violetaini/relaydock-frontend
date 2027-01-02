import type { CSSProperties } from "react";
import { BrandMark, useBranding } from "./brand";
import "./status-page.css";

export type StatusPageCode = 403 | 404 | 429 | 500 | 502 | 503;

interface StatusPreset {
  eyebrow: string;
  title: string;
  desc: string;
  stateText: string;
  hintText: string;
  footerNote: string;
  tone: string;
  tone2: string;
  toneSoft: string;
  toneBorder: string;
  toneGlow: string;
}

const STATUS_PRESETS: Record<StatusPageCode, StatusPreset> = {
  403: {
    eyebrow: "ACCESS DENIED · 403",
    title: "无权访问此页面",
    desc: "当前请求被访问策略拒绝。可能是登录状态已失效、IP 不在白名单中，或该资源仅限管理员访问。",
    stateText: "策略拦截",
    hintText: "核验权限 / 重登",
    footerNote: "如需开通访问权限，请联系管理员",
    tone: "#ef8990",
    tone2: "#e2b45f",
    toneSoft: "rgba(239, 137, 144, 0.14)",
    toneBorder: "rgba(239, 137, 144, 0.34)",
    toneGlow: "rgba(239, 137, 144, 0.16)",
  },
  404: {
    eyebrow: "ROUTE LOST · 404",
    title: "页面或接口不存在",
    desc: "你访问的路径未匹配到任何有效节点或视图。请检查链接地址是否输入完整，或返回首页继续操作。",
    stateText: "路由未命中",
    hintText: "检查 URL 地址",
    footerNote: "若从旧书签进入，请更新地址",
    tone: "#818cf8",
    tone2: "#82b8d8",
    toneSoft: "rgba(129, 140, 248, 0.15)",
    toneBorder: "rgba(129, 140, 248, 0.34)",
    toneGlow: "rgba(129, 140, 248, 0.18)",
  },
  429: {
    eyebrow: "RATE LIMITED · 429",
    title: "请求过于频繁",
    desc: "短时间内触发了网关限流保护。请稍候几秒再刷新重试，避免连续高频发起请求。",
    stateText: "触发限流",
    hintText: "等待 10–30 秒",
    footerNote: "限流窗口结束后将自动恢复",
    tone: "#f59e0b",
    tone2: "#ef936f",
    toneSoft: "rgba(245, 158, 11, 0.14)",
    toneBorder: "rgba(245, 158, 11, 0.34)",
    toneGlow: "rgba(245, 158, 11, 0.16)",
  },
  500: {
    eyebrow: "INTERNAL FAULT · 500",
    title: "服务端处理异常",
    desc: "控制端在执行当前请求时遇到了未预期的内部错误。通常与临时状态冲突或后端异常有关，可稍后重试。",
    stateText: "内部错误",
    hintText: "刷新或查看日志",
    footerNote: "如持续出现，请检查面板服务日志",
    tone: "#f87171",
    tone2: "#ef936f",
    toneSoft: "rgba(248, 113, 113, 0.14)",
    toneBorder: "rgba(248, 113, 113, 0.34)",
    toneGlow: "rgba(248, 113, 113, 0.17)",
  },
  502: {
    eyebrow: "BAD GATEWAY · 502",
    title: "上游控制端暂不可达",
    desc: "反向代理未能从后端收到有效响应。面板可能正在自动重启或热升级，通常数秒内即可恢复。",
    stateText: "网关断连",
    hintText: "等待数秒刷新",
    footerNote: "面板升级期间出现此页属正常现象",
    tone: "#38bdf8",
    tone2: "#ef936f",
    toneSoft: "rgba(56, 189, 248, 0.14)",
    toneBorder: "rgba(56, 189, 248, 0.34)",
    toneGlow: "rgba(56, 189, 248, 0.18)",
  },
  503: {
    eyebrow: "MAINTENANCE · 503",
    title: "服务正在升级维护中",
    desc: "控制端当前暂时不可用，可能正在执行版本更新、数据迁移或资源保护。请稍等片刻后重新访问。",
    stateText: "维护 / 过载",
    hintText: "稍后自动恢复",
    footerNote: "感谢耐心等待，服务马上回来",
    tone: "#67c591",
    tone2: "#e2b45f",
    toneSoft: "rgba(103, 197, 145, 0.14)",
    toneBorder: "rgba(103, 197, 145, 0.34)",
    toneGlow: "rgba(103, 197, 145, 0.16)",
  },
};

export function resolveStatusPageCode(httpStatus?: number | null): StatusPageCode {
  if (httpStatus === 403 || httpStatus === 404 || httpStatus === 429 || httpStatus === 500 || httpStatus === 502 || httpStatus === 503) {
    return httpStatus;
  }
  if (httpStatus === 504) return 502;
  return 503;
}

export function StatusPage({
  code = 503,
  detail,
  primaryLabel = "重新连接",
  onPrimary,
  secondaryLabel = "返回首页",
  secondaryHref = "/",
}: {
  code?: StatusPageCode;
  detail?: string;
  primaryLabel?: string;
  onPrimary?: () => void;
  secondaryLabel?: string;
  secondaryHref?: string;
}) {
  const branding = useBranding();
  const preset = STATUS_PRESETS[code] ?? STATUS_PRESETS[503];
  const style = {
    "--rd-tone": preset.tone,
    "--rd-tone-2": preset.tone2,
    "--rd-tone-soft": preset.toneSoft,
    "--rd-tone-border": preset.toneBorder,
    "--rd-tone-glow": preset.toneGlow,
  } as CSSProperties;

  return (
    <main className="rd-status-shell" style={style}>
      <div className="rd-status-mesh" aria-hidden="true" />
      <svg className="rd-status-rings" viewBox="0 0 600 600" aria-hidden="true">
        <circle cx="300" cy="300" r="190" />
        <circle className="is-dashed" cx="300" cy="300" r="245" />
        <circle cx="300" cy="300" r="292" />
      </svg>

      <section className="rd-status-card" role="alert">
        <div className="rd-status-badge">
          <span className="rd-status-dot" />
          {preset.eyebrow}
        </div>
        <div className="rd-status-hero">
          <p className="rd-status-code">{code}</p>
        </div>
        <h1>{preset.title}</h1>
        <p className="rd-status-desc">{detail || preset.desc}</p>
        <div className="rd-status-meta" aria-label="状态信息">
          <div className="rd-status-meta-item">
            <small>状态代码</small>
            <strong>HTTP {code}</strong>
          </div>
          <div className="rd-status-meta-item">
            <small>通道状态</small>
            <strong>{preset.stateText}</strong>
          </div>
          <div className="rd-status-meta-item">
            <small>建议操作</small>
            <strong>{preset.hintText}</strong>
          </div>
        </div>
        <div className="rd-status-actions">
          {onPrimary ? (
            <button type="button" className="rd-status-btn is-primary" onClick={onPrimary}>
              {primaryLabel}
            </button>
          ) : (
            <a className="rd-status-btn is-primary" href="">{primaryLabel}</a>
          )}
          <a className="rd-status-btn is-secondary" href={secondaryHref}>{secondaryLabel}</a>
        </div>
        <footer className="rd-status-foot">
          <span className="rd-status-brand">
            <BrandMark size={22} />
            {branding.name || "RelayDock"}
          </span>
          <span>{preset.footerNote}</span>
        </footer>
      </section>
    </main>
  );
}
