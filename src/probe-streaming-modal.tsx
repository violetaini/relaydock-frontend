import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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

export type ProbeStreamingStackMode = "dual" | "ipv4" | "ipv6";

export interface ProbeStreamingStack {
  // "unlocked" | "originals" | "blocked" | "error" | "unsupported".
  // "unsupported": the platform endpoint has no AAAA record (no IPv6), e.g.
  // TikTok / Prime Video / Bilibili on IPv6. Shown as 无 IPv6 in neutral
  // grey and excluded from the unlocked-count denominator.
  status: string;
  region?: string;
  detail?: string;
}

export interface ProbeStreamingEntry {
  service: string;
  status: string;
  region?: string;
  detail?: string;
  ipv4?: ProbeStreamingStack;
  ipv6?: ProbeStreamingStack;
}

export interface ProbeStreamingNode {
  name?: string;
  country_code?: string;
  online?: boolean;
  streaming?: ProbeStreamingEntry[];
}

type StackView = "both" | "ipv4" | "ipv6";

function normalizeStackMode(mode?: string): ProbeStreamingStackMode {
  if (mode === "ipv4" || mode === "ipv6") return mode;
  return "dual";
}

function isUnlockLike(status?: string): boolean {
  return status === "unlocked" || status === "originals";
}

function isUnsupported(state?: ProbeStreamingStack): boolean {
  return state?.status === "unsupported";
}

/** A real probe outcome (unlocked / originals / blocked), not error/unsupported/missing. */
function hasOutcome(state?: ProbeStreamingStack): boolean {
  return Boolean(state && state.status !== "error" && state.status !== "unsupported");
}

function pickEntryForView(item: ProbeStreamingEntry | undefined, view: StackView): ProbeStreamingStack | undefined {
  if (!item) return undefined;
  if (view === "ipv4") return item.ipv4 ?? (!item.ipv6 ? item : undefined);
  if (view === "ipv6") return item.ipv6 ?? (!item.ipv4 ? item : undefined);
  return item;
}

/**
 * Whether a service counts toward the unlocked denominator in this view.
 * Unsupported (no IPv6) never counts on its own stack; in the dual view it
 * only drops out when no stack produced a testable result — if the other
 * stack errored, that failure still counts. A missing entry still counts
 * (shown as —), matching the previous behaviour.
 */
function countsTowardTotal(item: ProbeStreamingEntry | undefined, view: StackView): boolean {
  if (!item) return true;
  if (view !== "both") return !isUnsupported(pickEntryForView(item, view));
  const present = [item.ipv4, item.ipv6].filter(
    (state): state is ProbeStreamingStack => Boolean(state),
  );
  if (present.length === 0) return !isUnsupported(item);
  return !present.every((state) => isUnsupported(state));
}

function isUnlockedForView(item: ProbeStreamingEntry | undefined, view: StackView): boolean {
  if (!item) return false;
  if (view !== "both") return isUnlockLike(pickEntryForView(item, view)?.status);
  if (item.ipv4 || item.ipv6) {
    return isUnlockLike(item.ipv4?.status) || isUnlockLike(item.ipv6?.status);
  }
  return isUnlockLike(item.status);
}

function hasDualStackData(items: Array<ProbeStreamingEntry | undefined>): boolean {
  return items.some((item) => Boolean(item && (item.ipv4 || item.ipv6)));
}

function renderSinglePill(
  service: string,
  state: ProbeStreamingStack | undefined,
  stackTag?: "v4" | "v6" | "4·6",
  compactClass = "probe-stream-pill",
) {
  const serviceName = streamingServiceNames[service] ?? service;
  const stackLabel = stackTag === "4·6" ? "IPv4 & IPv6" : stackTag?.toUpperCase();
  if (!state || state.status === "error") {
    const title = [stackLabel, serviceName, state?.detail || "不可用或未检测"]
      .filter(Boolean)
      .join(" · ");
    return (
      <span className={`${compactClass} is-unavailable`} title={title}>
        {stackTag && stackTag !== "4·6" ? <em className="probe-stream-stack-tag">{stackTag}</em> : null}
        <span>—</span>
      </span>
    );
  }
  if (state.status === "unsupported") {
    const title = [
      "IPv6",
      serviceName,
      "无 IPv6（该平台端点无 AAAA 记录，不计入解锁分母）",
      state.detail,
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <span className={`${compactClass} is-unsupported`} title={title}>
        <span>无 IPv6</span>
      </span>
    );
  }
  const resolved = resolveStreamingRegion(state.region);
  if (state.status === "unlocked" || state.status === "originals") {
    const isOrig = state.status === "originals";
    const statusText = isOrig
      ? `仅自制剧 (${resolved.label})`
      : `完全解锁 (${resolved.label})`;
    const title = [stackLabel, serviceName, statusText, state.detail]
      .filter(Boolean)
      .join(" · ");
    return (
      <span className={`${compactClass} ${isOrig ? "is-originals" : "is-unlocked"}`} title={title}>
        {resolved.countryCode ? (
          <CountryFlag countryCode={resolved.countryCode} fallbackSize={13} />
        ) : (
          <Check size={12} aria-hidden="true" />
        )}
        <span>{isOrig ? (resolved.countryCode ?? "自制") : resolved.label}</span>
        {stackTag ? <em className="probe-stream-stack-tag">{stackTag}</em> : null}
      </span>
    );
  }
  const blockedRegion = state.region ? resolveStreamingRegion(state.region) : null;
  const blockedLabel = blockedRegion?.label || "封锁";
  const title = [stackLabel, serviceName, `封锁 (${blockedLabel})`, state.detail]
    .filter(Boolean)
    .join(" · ");
  return (
    <span className={`${compactClass} is-blocked`} title={title}>
      {blockedRegion?.countryCode ? (
        <CountryFlag countryCode={blockedRegion.countryCode} fallbackSize={13} />
      ) : (
        <X size={11} aria-hidden="true" />
      )}
      <span>{blockedLabel}</span>
      {stackTag ? <em className="probe-stream-stack-tag">{stackTag}</em> : null}
    </span>
  );
}

function PublicDualStatusPill({
  item,
  stackView,
  compactClass = "probe-stream-pill",
}: {
  item?: ProbeStreamingEntry;
  stackView: StackView;
  compactClass?: string;
}) {
  if (!item) return renderSinglePill("", undefined, undefined, compactClass);
  if (stackView === "ipv4") {
    return renderSinglePill(item.service, item.ipv4 ?? (!item.ipv6 ? item : undefined), undefined, compactClass);
  }
  if (stackView === "ipv6") {
    return renderSinglePill(item.service, item.ipv6 ?? (!item.ipv4 ? item : undefined), undefined, compactClass);
  }

  const v4 = item.ipv4;
  const v6 = item.ipv6;
  if (!v4 && !v6) {
    return renderSinglePill(item.service, item, undefined, compactClass);
  }
  const hasV4 = hasOutcome(v4);
  const hasV6 = hasOutcome(v6);
  if (!hasV4 && !hasV6) {
    // Prefer the explicit 无 IPv6 over a bare — when one stack is unsupported.
    const unsupported = isUnsupported(v6) ? v6 : isUnsupported(v4) ? v4 : undefined;
    return renderSinglePill(item.service, unsupported ?? v4 ?? v6, undefined, compactClass);
  }
  if (hasV4 && !hasV6) {
    if (isUnsupported(v6)) {
      return (
        <span className="probe-stream-stack-pair">
          {renderSinglePill(item.service, v4, "v4", compactClass)}
          {renderSinglePill(item.service, v6, undefined, compactClass)}
        </span>
      );
    }
    return renderSinglePill(item.service, v4, "v4", compactClass);
  }
  if (!hasV4 && hasV6) {
    if (isUnsupported(v4)) {
      return (
        <span className="probe-stream-stack-pair">
          {renderSinglePill(item.service, v4, undefined, compactClass)}
          {renderSinglePill(item.service, v6, "v6", compactClass)}
        </span>
      );
    }
    return renderSinglePill(item.service, v6, "v6", compactClass);
  }

  const r4 = resolveStreamingRegion(v4!.region);
  const r6 = resolveStreamingRegion(v6!.region);
  if (v4!.status === v6!.status && r4.label === r6.label && r4.countryCode === r6.countryCode) {
    return renderSinglePill(item.service, v4, "4·6", compactClass);
  }
  return (
    <span className="probe-stream-stack-pair">
      {renderSinglePill(item.service, v4, "v4", compactClass)}
      {renderSinglePill(item.service, v6, "v6", compactClass)}
    </span>
  );
}

/**
 * Compact or panel-sized streaming unlock matrix embedded inside the node detail view (`负载 | 延迟 | 解锁`).
 */
export function ProbeStreamingGrid({
  streaming,
  variant = "compact",
  stackMode = "dual",
}: {
  streaming?: ProbeStreamingEntry[];
  variant?: "compact" | "panel";
  stackMode?: ProbeStreamingStackMode;
}) {
  const mode = normalizeStackMode(stackMode);

  const ordered = useMemo(
    () => (streaming && streaming.length > 0 ? sortStreamingServices(streaming) : []),
    [streaming],
  );

  const hasV4Data = useMemo(
    () => ordered.some((item) => hasOutcome(item.ipv4)),
    [ordered],
  );
  const hasV6Data = useMemo(
    () => ordered.some((item) => hasOutcome(item.ipv6)),
    [ordered],
  );
  const defaultSingleStack: "ipv4" | "ipv6" =
    mode === "ipv6" ? "ipv6" : mode === "ipv4" ? "ipv4" : hasV4Data || !hasV6Data ? "ipv4" : "ipv6";

  const [singleStack, setSingleStack] = useState<"ipv4" | "ipv6">(defaultSingleStack);

  useEffect(() => {
    setSingleStack(defaultSingleStack);
  }, [defaultSingleStack]);

  if (ordered.length === 0) return null;

  const canSwitchStack = mode === "dual" && hasDualStackData(ordered);
  const effectiveView: StackView = canSwitchStack ? singleStack : mode === "ipv6" ? "ipv6" : "ipv4";
  const activeStates = ordered.map((item) => pickEntryForView(item, effectiveView));
  const fullCount = activeStates.filter((s) => s?.status === "unlocked").length;
  const origCount = activeStates.filter((s) => s?.status === "originals").length;
  const blockedCount = activeStates.filter((s) => s?.status === "blocked").length;
  // 无 IPv6 (unsupported) platforms are not the node's fault: drop them from
  // the denominator so e.g. 7 unlocked of 7 supported reads 7/7, not 7/10.
  const totalCount = activeStates.filter((s) => !isUnsupported(s)).length;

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
          {canSwitchStack ? (
            <div
              className="probe-stack-slider"
              data-stack={singleStack}
              role="group"
              aria-label="协议栈切换"
            >
              <span className="probe-stack-slider-thumb" aria-hidden="true" />
              <button
                type="button"
                className={singleStack === "ipv4" ? "is-active" : ""}
                aria-pressed={singleStack === "ipv4"}
                onClick={() => setSingleStack("ipv4")}
              >
                IPv4
              </button>
              <button
                type="button"
                className={singleStack === "ipv6" ? "is-active" : ""}
                aria-pressed={singleStack === "ipv6"}
                onClick={() => setSingleStack("ipv6")}
              >
                IPv6
              </button>
            </div>
          ) : null}
          <span
            className={`probe-detail-streaming-summary${
              totalCount > 0 && fullCount + origCount === totalCount
                ? " is-full"
                : fullCount + origCount > 0
                  ? " is-partial"
                  : " is-none"
            }`}
            title={
              ordered.length > totalCount
                ? `${ordered.length - totalCount} 项无 IPv6 不计入分母`
                : undefined
            }
          >
            已解锁 {fullCount + origCount} / {totalCount}
          </span>
          {origCount > 0 ? (
            <span className="probe-detail-streaming-summary is-originals-count">
              自制 {origCount}
            </span>
          ) : null}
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
          const active = pickEntryForView(item, effectiveView);
          const isUnlocked = active?.status === "unlocked";
          const isOrig = active?.status === "originals";
          const isBlocked = active?.status === "blocked";
          const tileTone = isUnlocked
            ? "unlocked"
            : isOrig
              ? "originals"
              : isBlocked
                ? "blocked"
                : isUnsupported(active)
                  ? "unsupported"
                  : "unavailable";
          if (variant === "panel") {
            return (
              <div key={item.service} className={`probe-stream-tile is-${tileTone}`}>
                <div className="probe-stream-tile-brand">
                  <span className="probe-stream-tile-icon" aria-hidden="true">
                    <StreamingServiceIcon service={item.service} size={18} />
                  </span>
                  <span className="probe-stream-tile-name is-full">{serviceName}</span>
                  <span className="probe-stream-tile-name is-short">{shortName}</span>
                </div>
                <PublicDualStatusPill item={item} stackView={effectiveView} compactClass="probe-stream-tile-pill" />
              </div>
            );
          }
          return (
            <div key={item.service} className={`probe-detail-streaming-item is-${tileTone}`}>
              <span className="probe-detail-streaming-brand">
                <StreamingServiceIcon service={item.service} size={15} />
                <span className="probe-detail-streaming-name">{shortName}</span>
              </span>
              <PublicDualStatusPill item={item} stackView={effectiveView} compactClass="probe-detail-streaming-state" />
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
  stackMode = "dual",
  onClose,
}: {
  servers: ProbeStreamingNode[];
  showName: boolean;
  stackMode?: ProbeStreamingStackMode;
  onClose: () => void;
}) {
  const mode = normalizeStackMode(stackMode);
  const [filterMode, setFilterMode] = useState<"all" | "unlocked">("all");
  const [stackView, setStackView] = useState<StackView>(mode === "dual" ? "both" : mode);
  const [query, setQuery] = useState("");
  const tableWrapRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ active: boolean; startX: number; scrollLeft: number; moved: boolean }>({
    active: false,
    startX: 0,
    scrollLeft: 0,
    moved: false,
  });
  const [isDragging, setIsDragging] = useState(false);

  const handlePointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    const el = tableWrapRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    dragRef.current = { active: true, startX: event.clientX, scrollLeft: el.scrollLeft, moved: false };
    setIsDragging(true);
    try { el.setPointerCapture(event.pointerId); } catch { /* ignore */ }
  }, []);

  const handlePointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active) return;
    const el = tableWrapRef.current;
    if (!el) return;
    const dx = event.clientX - drag.startX;
    if (Math.abs(dx) > 4) drag.moved = true;
    el.scrollLeft = drag.scrollLeft - dx;
  }, []);

  const handlePointerEnd = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active) return;
    drag.active = false;
    setIsDragging(false);
    const el = tableWrapRef.current;
    if (el) {
      try {
        if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId);
      } catch { /* ignore */ }
    }
  }, []);

  const handleClickCapture = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (dragRef.current.moved) {
      event.preventDefault();
      event.stopPropagation();
      dragRef.current.moved = false;
    }
  }, []);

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

  const { services, rows, totalUnlockedNodes, anyDual } = useMemo(() => {
    const serviceSet = new Set<string>();
    const allItems: ProbeStreamingEntry[] = [];
    const rawRows = servers
      .map((server, idx) => {
        const list = server.streaming ?? [];
        const byService = new Map<string, ProbeStreamingEntry>();
        for (const item of list) {
          serviceSet.add(item.service);
          byService.set(item.service, item);
          allItems.push(item);
        }
        const displayName = showName && server.name?.trim() ? server.name.trim() : `节点 #${idx + 1}`;
        const unlockedCount = list.filter((item) => isUnlockedForView(item, stackView)).length;
        // Services this node reports as 无 IPv6 (unsupported) in this view
        // drop out of its denominator; services it does not report at all
        // still count (shown as —).
        const unsupportedCount = list.filter(
          (item) => !countsTowardTotal(item, stackView),
        ).length;
        return {
          key: `${displayName}-${idx}`,
          server,
          displayName,
          byService,
          unlockedCount,
          unsupportedCount,
          hasData: list.length > 0,
        };
      })
      .filter((row) => row.hasData);

    const rank = new Map<string, number>(STREAMING_SERVICE_ORDER.map((s, i) => [s, i]));
    const orderedServices = Array.from(serviceSet).sort(
      (a, b) => (rank.get(a) ?? 99) - (rank.get(b) ?? 99),
    );
    const rowsWithTotals = rawRows.map((row) => ({
      ...row,
      totalCount: Math.max(0, orderedServices.length - row.unsupportedCount),
    }));
    const unlockedNodes = rowsWithTotals.filter((row) => row.unlockedCount > 0).length;

    return {
      services: orderedServices,
      rows: rowsWithTotals,
      totalUnlockedNodes: unlockedNodes,
      anyDual: hasDualStackData(allItems),
    };
  }, [servers, showName, stackView]);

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
            {mode === "dual" && anyDual ? (
              <div className="probe-streaming-segment" role="group" aria-label="协议栈视图">
                {(
                  [
                    ["both", "双栈"],
                    ["ipv4", "IPv4"],
                    ["ipv6", "IPv6"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={stackView === value ? "is-active" : ""}
                    onClick={() => setStackView(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : null}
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
              <div
                ref={tableWrapRef}
                className={`probe-streaming-table-wrap${isDragging ? " is-dragging" : ""}`}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerEnd}
                onPointerCancel={handlePointerEnd}
                onClickCapture={handleClickCapture}
              >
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
                      const ratio = row.totalCount > 0 ? row.unlockedCount / row.totalCount : 0;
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
                                title={`已解锁 ${row.unlockedCount} / ${row.totalCount} 项${row.unsupportedCount > 0 ? `（${row.unsupportedCount} 项无 IPv6 不计入）` : ""}`}
                              >
                                {row.unlockedCount}/{row.totalCount}
                              </span>
                            </div>
                          </td>
                          {services.map((service) => (
                            <td key={service} className="probe-streaming-cell">
                              <PublicDualStatusPill item={row.byService.get(service)} stackView={stackView} />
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
                  const ratio = row.totalCount > 0 ? row.unlockedCount / row.totalCount : 0;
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
                        <span
                          className={`probe-streaming-score ${scoreTone}`}
                          title={`已解锁 ${row.unlockedCount} / ${row.totalCount} 项${row.unsupportedCount > 0 ? `（${row.unsupportedCount} 项无 IPv6 不计入）` : ""}`}
                        >
                          {row.unlockedCount}/{row.totalCount}
                        </span>
                      </div>
                      <div className="probe-streaming-mobile-grid">
                        {services.map((service) => {
                          const item = row.byService.get(service);
                          const shortName = streamingServiceShortNames[service] ?? service;
                          const active = pickEntryForView(item, stackView);
                          const tileTone =
                            active?.status === "unlocked"
                              ? "unlocked"
                              : active?.status === "originals"
                                ? "originals"
                                : active?.status === "blocked"
                                  ? "blocked"
                                  : isUnsupported(active) ||
                                      (stackView === "both" &&
                                        item &&
                                        !hasOutcome(item.ipv4) &&
                                        !hasOutcome(item.ipv6) &&
                                        (isUnsupported(item.ipv4) || isUnsupported(item.ipv6)))
                                    ? "unsupported"
                                    : "unavailable";
                          return (
                            <div
                              key={service}
                              className={`probe-detail-streaming-item is-${tileTone}`}
                            >
                              <span className="probe-detail-streaming-brand">
                                <StreamingServiceIcon service={service} size={14} />
                                <span className="probe-detail-streaming-name">{shortName}</span>
                              </span>
                              <PublicDualStatusPill
                                item={item}
                                stackView={stackView}
                                compactClass="probe-detail-streaming-state"
                              />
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
            <i className="probe-streaming-dot is-unlocked" /> 完全解锁
          </span>
          <span className="probe-streaming-legend">
            <i className="probe-streaming-dot is-originals" /> 仅自制剧
          </span>
          <span className="probe-streaming-legend">
            <i className="probe-streaming-dot is-blocked" /> ✕ 地区封锁
          </span>
          <span className="probe-streaming-legend">
            <i className="probe-streaming-dot is-unsupported" /> 无 IPv6（平台无 AAAA，不计入分母）
          </span>
          <span className="probe-streaming-legend">
            <i className="probe-streaming-dot is-unavailable" /> — 不可用 / 未检测
          </span>
        </footer>
      </div>
    </div>
  );
}
