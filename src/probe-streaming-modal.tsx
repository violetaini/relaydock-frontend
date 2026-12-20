import { useEffect, useMemo, useState } from "react";
import { Check, Clapperboard, Search, X } from "lucide-react";
import { CountryFlag } from "./country-flag";
import {
  STREAMING_SERVICE_ORDER,
  StreamingServiceIcon,
  resolveStreamingRegion,
  sortStreamingServices,
  streamingServiceNames,
  streamingServiceShortNames,
} from "./streaming-icons";

export interface ProbeStreamingEntry {
  service: string;
  status: string;
  region?: string;
}

export interface ProbeStreamingNode {
  name?: string;
  country_code?: string;
  online?: boolean;
  streaming?: ProbeStreamingEntry[];
}

function PublicStatusPill({
  item,
  fallbackCountryCode,
}: {
  item?: ProbeStreamingEntry;
  fallbackCountryCode?: string;
}) {
  if (!item || item.status === "error") {
    return (
      <span className="probe-stream-pill is-unavailable" title="不可用或未检测">
        —
      </span>
    );
  }
  const resolved = resolveStreamingRegion(item.region, fallbackCountryCode);
  const serviceName = streamingServiceNames[item.service] ?? item.service;
  if (item.status === "unlocked") {
    return (
      <span
        className="probe-stream-pill is-unlocked"
        title={`${serviceName} · 已解锁 (${resolved.label})`}
      >
        {resolved.countryCode ? (
          <CountryFlag countryCode={resolved.countryCode} fallbackSize={13} />
        ) : (
          <Check size={12} aria-hidden="true" />
        )}
        <span>{resolved.label}</span>
      </span>
    );
  }
  const blockedRegion = item.region ? resolveStreamingRegion(item.region) : null;
  const blockedLabel = blockedRegion?.label || "封锁";
  return (
    <span
      className="probe-stream-pill is-blocked"
      title={`${serviceName} · 封锁 (${blockedLabel})`}
    >
      <X size={11} aria-hidden="true" />
      <span>{blockedLabel}</span>
    </span>
  );
}

/**
 * Compact or panel-sized streaming unlock matrix embedded inside the node detail view (`负载 | 延迟 | 解锁`).
 */
export function ProbeStreamingGrid({
  streaming,
  fallbackCountryCode,
  variant = "compact",
}: {
  streaming?: ProbeStreamingEntry[];
  fallbackCountryCode?: string;
  variant?: "compact" | "panel";
}) {
  const ordered = useMemo(
    () => (streaming && streaming.length > 0 ? sortStreamingServices(streaming) : []),
    [streaming],
  );

  if (ordered.length === 0) return null;

  const unlockedCount = ordered.filter((item) => item.status === "unlocked").length;
  const blockedCount = ordered.filter((item) => item.status === "blocked").length;

  return (
    <section
      className={`probe-detail-streaming${variant === "panel" ? " is-panel monitoring-surface" : ""}`}
      aria-label="流媒体解锁"
    >
      <div className="probe-detail-streaming-head">
        <div className="probe-detail-streaming-title">
          <Clapperboard size={15} aria-hidden="true" />
          <h3>流媒体解锁</h3>
        </div>
        <div className="probe-detail-streaming-badges">
          <span
            className={`probe-detail-streaming-summary${
              unlockedCount === ordered.length
                ? " is-full"
                : unlockedCount > 0
                  ? " is-partial"
                  : " is-none"
            }`}
          >
            已解锁 {unlockedCount} / {ordered.length}
          </span>
          {blockedCount > 0 ? (
            <span className="probe-detail-streaming-summary is-blocked-count">
              封锁 {blockedCount}
            </span>
          ) : null}
        </div>
      </div>
      <div className={`probe-detail-streaming-grid${variant === "panel" ? " is-matrix" : ""}`}>
        {ordered.map((item) => {
          const serviceName = streamingServiceNames[item.service] ?? item.service;
          const shortName = streamingServiceShortNames[item.service] ?? serviceName;
          const resolved = resolveStreamingRegion(item.region, fallbackCountryCode);
          const isUnlocked = item.status === "unlocked";
          const isBlocked = item.status === "blocked";
          const blockedRegion = isBlocked && item.region ? resolveStreamingRegion(item.region) : null;
          const statusTitle = isUnlocked
            ? `${serviceName} · 已解锁 (${resolved.label})`
            : isBlocked
              ? `${serviceName} · 封锁 (${blockedRegion?.label || "不可用"})`
              : `${serviceName} · 不可用`;
          if (variant === "panel") {
            return (
              <div
                key={item.service}
                className={`probe-stream-tile is-${isUnlocked ? "unlocked" : isBlocked ? "blocked" : "unavailable"}`}
                title={statusTitle}
              >
                <div className="probe-stream-tile-brand">
                  <span className="probe-stream-tile-icon" aria-hidden="true">
                    <StreamingServiceIcon service={item.service} size={18} />
                  </span>
                  <span className="probe-stream-tile-name is-full">{serviceName}</span>
                  <span className="probe-stream-tile-name is-short">{shortName}</span>
                </div>
                <span className="probe-stream-tile-pill">
                  {isUnlocked ? (
                    <>
                      {resolved.countryCode ? (
                        <CountryFlag countryCode={resolved.countryCode} fallbackSize={14} />
                      ) : (
                        <Check size={12} aria-hidden="true" />
                      )}
                      <span>{resolved.label}</span>
                    </>
                  ) : isBlocked ? (
                    <>
                      <X size={11} aria-hidden="true" />
                      <span>{blockedRegion?.label || "封锁"}</span>
                    </>
                  ) : (
                    <span>—</span>
                  )}
                </span>
              </div>
            );
          }
          return (
            <div
              key={item.service}
              className={`probe-detail-streaming-item is-${isUnlocked ? "unlocked" : isBlocked ? "blocked" : "unavailable"}`}
              title={statusTitle}
            >
              <span className="probe-detail-streaming-brand">
                <StreamingServiceIcon service={item.service} size={15} />
                <span className="probe-detail-streaming-name">{shortName}</span>
              </span>
              <span className="probe-detail-streaming-state">
                {isUnlocked ? (
                  <>
                    {resolved.countryCode ? (
                      <CountryFlag countryCode={resolved.countryCode} fallbackSize={13} />
                    ) : (
                      <Check size={12} aria-hidden="true" />
                    )}
                    <span>{resolved.label}</span>
                  </>
                ) : isBlocked ? (
                  <>
                    <X size={11} aria-hidden="true" />
                    <span>{blockedRegion?.label || "封锁"}</span>
                  </>
                ) : (
                  <span>—</span>
                )}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/**
 * Full-fleet PurCarte-Plus frosted-glass Streaming Unlock Matrix modal
 * launched from the top-bar Clapperboard button on the public probe page.
 */
export function ProbeStreamingModal({
  servers,
  showName,
  onClose,
}: {
  servers: ProbeStreamingNode[];
  showName: boolean;
  onClose: () => void;
}) {
  const [filterMode, setFilterMode] = useState<"all" | "unlocked">("all");
  const [query, setQuery] = useState("");

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  const { services, rows, totalUnlockedNodes } = useMemo(() => {
    const serviceSet = new Set<string>();
    const rawRows = servers
      .map((server, idx) => {
        const list = server.streaming ?? [];
        const byService = new Map<string, ProbeStreamingEntry>();
        for (const item of list) {
          serviceSet.add(item.service);
          byService.set(item.service, item);
        }
        const displayName = showName && server.name?.trim() ? server.name.trim() : `节点 #${idx + 1}`;
        const unlockedCount = list.filter((item) => item.status === "unlocked").length;
        return {
          key: `${displayName}-${idx}`,
          server,
          displayName,
          byService,
          unlockedCount,
          hasData: list.length > 0,
        };
      })
      .filter((row) => row.hasData);

    const rank = new Map<string, number>(STREAMING_SERVICE_ORDER.map((s, i) => [s, i]));
    const orderedServices = Array.from(serviceSet).sort(
      (a, b) => (rank.get(a) ?? 99) - (rank.get(b) ?? 99),
    );
    const unlockedNodes = rawRows.filter((row) => row.unlockedCount > 0).length;

    return {
      services: orderedServices,
      rows: rawRows,
      totalUnlockedNodes: unlockedNodes,
    };
  }, [servers, showName]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (filterMode === "unlocked" && row.unlockedCount === 0) return false;
      if (
        q &&
        !row.displayName.toLowerCase().includes(q) &&
        !(row.server.country_code || "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [rows, filterMode, query]);

  return (
    <div
      className="probe-streaming-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="probe-streaming-modal"
        role="dialog"
        aria-modal="true"
        aria-label="流媒体解锁"
      >
        <header className="probe-streaming-header">
          <div className="probe-streaming-title-wrap">
            <span className="probe-streaming-icon-badge" aria-hidden="true">
              <Clapperboard size={17} />
            </span>
            <div className="probe-streaming-title-text">
              <h2>流媒体解锁</h2>
              <span>
                已监测 {rows.length} 台节点 · {services.length} 项平台 · {totalUnlockedNodes} 台可用
              </span>
            </div>
          </div>

          <div className="probe-streaming-header-tools">
            <div className="probe-streaming-segment" role="group" aria-label="筛选节点">
              <button
                type="button"
                className={filterMode === "all" ? "is-active" : ""}
                onClick={() => setFilterMode("all")}
              >
                全部
              </button>
              <button
                type="button"
                className={filterMode === "unlocked" ? "is-active" : ""}
                onClick={() => setFilterMode("unlocked")}
              >
                仅看解锁
              </button>
            </div>
            <label className="probe-streaming-search">
              <Search size={13} aria-hidden="true" />
              <input
                type="search"
                placeholder="搜索节点..."
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label="搜索节点"
              />
            </label>
            <button
              type="button"
              className="probe-quick-detail-close"
              aria-label="关闭流媒体解锁"
              title="关闭"
              onClick={onClose}
            >
              <X size={18} />
            </button>
          </div>
        </header>

        <div className="probe-streaming-body">
          {filteredRows.length === 0 ? (
            <div className="probe-streaming-empty">
              <Clapperboard size={28} aria-hidden="true" />
              <strong>{query || filterMode === "unlocked" ? "未找到匹配的节点" : "暂无流媒体解锁数据"}</strong>
            </div>
          ) : (
            <>
              <div className="probe-streaming-table-wrap">
                <table className="probe-streaming-table">
                  <thead>
                    <tr>
                      <th className="probe-streaming-col-server">节点</th>
                      {services.map((service) => {
                        const fullName = streamingServiceNames[service] ?? service;
                        const shortName = streamingServiceShortNames[service] ?? fullName;
                        return (
                          <th key={service} title={fullName}>
                            <span className="probe-streaming-th">
                              <StreamingServiceIcon service={service} size={17} />
                              <span>{shortName}</span>
                            </span>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRows.map((row) => {
                      const ratio = services.length > 0 ? row.unlockedCount / services.length : 0;
                      const scoreTone =
                        row.unlockedCount === 0
                          ? "is-none"
                          : ratio >= 0.7
                            ? "is-high"
                            : "is-mid";
                      return (
                        <tr key={row.key}>
                          <td className="probe-streaming-col-server">
                            <div className="probe-streaming-server-cell">
                              <CountryFlag
                                countryCode={row.server.country_code}
                                fallbackSize={15}
                              />
                              <span className="probe-streaming-server-name" title={row.displayName}>
                                {row.displayName}
                              </span>
                              <span
                                className={`probe-streaming-score ${scoreTone}`}
                                title={`已解锁 ${row.unlockedCount} / ${services.length} 项`}
                              >
                                {row.unlockedCount}/{services.length}
                              </span>
                            </div>
                          </td>
                          {services.map((service) => (
                            <td key={service} className="probe-streaming-cell">
                              <PublicStatusPill
                                item={row.byService.get(service)}
                                fallbackCountryCode={row.server.country_code}
                              />
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="probe-streaming-mobile-list">
                {filteredRows.map((row) => {
                  const ratio = services.length > 0 ? row.unlockedCount / services.length : 0;
                  const scoreTone =
                    row.unlockedCount === 0 ? "is-none" : ratio >= 0.7 ? "is-high" : "is-mid";
                  return (
                    <article key={row.key} className="probe-streaming-mobile-card">
                      <div className="probe-streaming-mobile-head">
                        <div className="probe-streaming-mobile-title">
                          <CountryFlag
                            countryCode={row.server.country_code}
                            fallbackSize={15}
                          />
                          <strong>{row.displayName}</strong>
                        </div>
                        <span className={`probe-streaming-score ${scoreTone}`}>
                          {row.unlockedCount}/{services.length}
                        </span>
                      </div>
                      <div className="probe-streaming-mobile-grid">
                        {services.map((service) => {
                          const item = row.byService.get(service);
                          const shortName = streamingServiceShortNames[service] ?? service;
                          const resolved = resolveStreamingRegion(
                            item?.region,
                            row.server.country_code,
                          );
                          const isUnlocked = item?.status === "unlocked";
                          const isBlocked = item?.status === "blocked";
                          const blockedRegion =
                            isBlocked && item?.region
                              ? resolveStreamingRegion(item.region)
                              : null;
                          return (
                            <div
                              key={service}
                              className={`probe-detail-streaming-item is-${
                                isUnlocked ? "unlocked" : isBlocked ? "blocked" : "unavailable"
                              }`}
                            >
                              <span className="probe-detail-streaming-brand">
                                <StreamingServiceIcon service={service} size={14} />
                                <span className="probe-detail-streaming-name">{shortName}</span>
                              </span>
                              <span className="probe-detail-streaming-state">
                                {isUnlocked ? (
                                  <>
                                    {resolved.countryCode ? (
                                      <CountryFlag
                                        countryCode={resolved.countryCode}
                                        fallbackSize={12}
                                      />
                                    ) : (
                                      <Check size={11} aria-hidden="true" />
                                    )}
                                    <span>{resolved.label}</span>
                                  </>
                                ) : isBlocked ? (
                                  <>
                                    <X size={10} aria-hidden="true" />
                                    <span>{blockedRegion?.label || "封锁"}</span>
                                  </>
                                ) : (
                                  <span>—</span>
                                )}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <footer className="probe-streaming-footer">
          <span className="probe-streaming-legend">
            <i className="probe-streaming-dot is-unlocked" /> 国旗表示解锁地区
          </span>
          <span className="probe-streaming-legend">
            <i className="probe-streaming-dot is-blocked" /> ✕ 表示地区封锁
          </span>
          <span className="probe-streaming-legend">
            <i className="probe-streaming-dot is-unavailable" /> — 表示不可用 / 未检测
          </span>
        </footer>
      </div>
    </div>
  );
}
