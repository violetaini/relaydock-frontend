import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CircleDollarSign, HelpCircle, RotateCw, X } from "lucide-react";
import {
  DEFAULT_EXCHANGE_RATES,
  SETTLEMENT_CURRENCY_OPTIONS,
  formatCurrencyAmount,
  isoToCurrencySymbol,
  summarizeFleetBilling,
  type BillingFields,
  type ExchangeRateSnapshot,
} from "./server-billing";

export interface ProbeBillingNode extends BillingFields {
  name?: string;
  country_code?: string;
  os_name?: string;
  os_version?: string;
  online?: boolean;
}

type FinanceSortMode =
  | "weight_asc"
  | "weight_desc"
  | "value_desc"
  | "value_asc"
  | "price_desc"
  | "expiry_asc"
  | "name_asc";

const CURRENCY_STORAGE_KEY = "arcway-probe-currency";
const SORT_STORAGE_KEY = "arcway-probe-finance-sort";

function readSavedCurrency(): string {
  if (typeof localStorage === "undefined") return "CNY";
  const saved = localStorage.getItem(CURRENCY_STORAGE_KEY);
  return saved && SETTLEMENT_CURRENCY_OPTIONS.some((item) => item.code === saved) ? saved : "CNY";
}

function readSavedSort(): FinanceSortMode {
  if (typeof localStorage === "undefined") return "weight_asc";
  const saved = localStorage.getItem(SORT_STORAGE_KEY) as FinanceSortMode | null;
  const valid: FinanceSortMode[] = [
    "weight_asc",
    "weight_desc",
    "value_desc",
    "value_asc",
    "price_desc",
    "expiry_asc",
    "name_asc",
  ];
  return saved && valid.includes(saved) ? saved : "weight_asc";
}

export function useProbeExchangeRates(enabled: boolean) {
  const [targetCurrency, setTargetCurrencyState] = useState<string>(readSavedCurrency);
  const [rateSnapshot, setRateSnapshot] = useState<ExchangeRateSnapshot>(() => ({
    base: "USD",
    source: "fallback",
    updated_at: new Date().toISOString(),
    rates: DEFAULT_EXCHANGE_RATES,
  }));
  const [refreshing, setRefreshing] = useState(false);
  const [rateError, setRateError] = useState("");
  const fetchedOnce = useRef(false);

  const loadRates = useCallback(async (forceRefresh = false) => {
    setRefreshing(true);
    setRateError("");
    try {
      const url = forceRefresh ? "/api/public/exchange-rates?refresh=1" : "/api/public/exchange-rates";
      const response = await fetch(url, { cache: forceRefresh ? "no-store" : "default" });
      if (!response.ok) throw new Error("rate fetch failed");
      const data = (await response.json()) as Partial<ExchangeRateSnapshot>;
      if (data && data.rates && typeof data.rates === "object") {
        setRateSnapshot({
          base: data.base || "USD",
          source: data.source === "live" ? "live" : "fallback",
          updated_at: data.updated_at || new Date().toISOString(),
          rates: { ...DEFAULT_EXCHANGE_RATES, ...data.rates },
        });
      }
    } catch {
      if (forceRefresh) setRateError("汇率刷新失败，继续使用内置参考汇率");
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled || fetchedOnce.current) return;
    fetchedOnce.current = true;
    void loadRates(false);
  }, [enabled, loadRates]);

  const setTargetCurrency = useCallback((code: string) => {
    setTargetCurrencyState(code);
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(CURRENCY_STORAGE_KEY, code);
    }
  }, []);

  return {
    targetCurrency,
    setTargetCurrency,
    rateSnapshot,
    refreshing,
    rateError,
    loadRates,
  };
}

function formatUpdatedTime(iso?: string): string {
  if (!iso) return "--:--:--";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "--:--:--";
  try {
    return dt.toLocaleTimeString("zh-CN", {
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}:${String(dt.getSeconds()).padStart(2, "0")}`;
  }
}

export function ProbeBillingModal({
  servers,
  showName,
  targetCurrency,
  onCurrencyChange,
  rateSnapshot,
  refreshing,
  rateError,
  onRefreshRates,
  onClose,
}: {
  servers: ProbeBillingNode[];
  showName: boolean;
  targetCurrency: string;
  onCurrencyChange: (code: string) => void;
  rateSnapshot: ExchangeRateSnapshot;
  refreshing: boolean;
  rateError: string;
  onRefreshRates: () => Promise<void> | void;
  onClose: () => void;
}) {
  const [sortMode, setSortMode] = useState<FinanceSortMode>(readSavedSort);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (panelRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest("[data-finance-trigger='true']")) return;
      onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [onClose]);

  const selectSort = (mode: FinanceSortMode) => {
    setSortMode(mode);
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(SORT_STORAGE_KEY, mode);
    }
  };

  const summary = useMemo(
    () => summarizeFleetBilling(servers, targetCurrency, rateSnapshot.rates),
    [servers, targetCurrency, rateSnapshot.rates],
  );

  const sortedItems = useMemo(() => {
    const list = [...summary.items];
    const displayName = (item: (typeof list)[number]) =>
      showName && item.server.name ? item.server.name : `服务器 #${item.index + 1}`;
    switch (sortMode) {
      case "weight_desc":
        return list.sort((a, b) => b.index - a.index);
      case "value_desc":
        return list.sort((a, b) => b.calc.displayValue - a.calc.displayValue);
      case "value_asc":
        return list.sort((a, b) => a.calc.displayValue - b.calc.displayValue);
      case "price_desc":
        return list.sort((a, b) => b.calc.convertedPrice - a.calc.convertedPrice);
      case "expiry_asc":
        return list.sort((a, b) => {
          const da = a.calc.daysRemaining ?? Number.MAX_SAFE_INTEGER;
          const db = b.calc.daysRemaining ?? Number.MAX_SAFE_INTEGER;
          return da - db;
        });
      case "name_asc":
        return list.sort((a, b) => displayName(a).localeCompare(displayName(b), "zh-CN"));
      case "weight_asc":
      default:
        return list;
    }
  }, [showName, sortMode, summary.items]);

  const updatedText = formatUpdatedTime(rateSnapshot.updated_at);
  const remainingTooltip = "按统一汇率折算：周期付费按剩余天数比例折算，一次性/长期付费按原价计入，已到期与免费节点计为 0。";

  return (
    <div
      ref={panelRef}
      className="purcarte-finance-popover"
      role="dialog"
      aria-modal="false"
      aria-label="资产统计"
    >
      <header className="purcarte-finance-header">
        <div className="purcarte-finance-title">
          <CircleDollarSign size={18} aria-hidden="true" />
          <h2>资产统计</h2>
        </div>
        <button
          type="button"
          className="purcarte-finance-close"
          onClick={onClose}
          aria-label="关闭资产统计"
          title="关闭"
        >
          <X size={17} />
        </button>
      </header>

      <div className="purcarte-finance-summary">
        <div className="purcarte-finance-kv">
          <span>服务器数量</span>
          <strong>{summary.totalServerCount}</strong>
        </div>
        <div className="purcarte-finance-kv">
          <span>总价值</span>
          <strong>{formatCurrencyAmount(summary.totalValue, targetCurrency, true)}</strong>
        </div>
        <div className="purcarte-finance-kv">
          <span>月均支出</span>
          <strong>{formatCurrencyAmount(summary.monthlyExpense, targetCurrency, true)}</strong>
        </div>
        <div className="purcarte-finance-kv">
          <span>剩余总价值</span>
          <strong className="has-help">
            {formatCurrencyAmount(summary.totalRemainingValue, targetCurrency, true)}
            <button
              type="button"
              className="purcarte-help-icon"
              title={remainingTooltip}
              aria-label={remainingTooltip}
            >
              <HelpCircle size={14} />
            </button>
          </strong>
        </div>
      </div>

      <div className="purcarte-finance-divider" />

      <div className="purcarte-finance-list" role="list" aria-label="服务器剩余价值列表">
        {sortedItems.length ? (
          sortedItems.map(({ server, index, calc }) => {
            const name = showName && server.name ? server.name : `服务器 #${index + 1}`;
            const rowNote = calc.specialNote || (calc.priceTag && calc.expiryLabel ? `${calc.priceTag} · ${calc.expiryLabel}` : calc.priceTag || "");
            const showHelp = Boolean(calc.specialNote);
            return (
              <div className="purcarte-finance-row" role="listitem" key={`${name}-${index}`}>
                <span className="purcarte-finance-name" title={rowNote ? `${name}（${rowNote}）` : name}>
                  {name}
                </span>
                <span className="purcarte-finance-val">
                  <strong>{formatCurrencyAmount(calc.displayValue, targetCurrency, true)}</strong>
                  {showHelp ? (
                    <button
                      type="button"
                      className="purcarte-help-icon"
                      title={calc.specialNote}
                      aria-label={`${name}: ${calc.specialNote}`}
                    >
                      <HelpCircle size={13} />
                    </button>
                  ) : null}
                </span>
              </div>
            );
          })
        ) : (
          <div className="purcarte-finance-empty">暂无服务器</div>
        )}
      </div>

      <div className="purcarte-finance-meta">
        {rateError ? <span className="purcarte-finance-err">{rateError}</span> : null}
        <span
          className="purcarte-finance-updated"
          title={rateSnapshot.source === "live" ? "已使用实时汇率" : "当前使用内置参考汇率"}
        >
          汇率更新: {updatedText}
          {rateSnapshot.source === "fallback" ? "（参考）" : ""}
        </span>
      </div>

      <footer className="purcarte-finance-footer">
        <select
          className="purcarte-finance-select is-currency"
          aria-label="选择结算货币"
          value={targetCurrency}
          onChange={(event) => onCurrencyChange(event.target.value)}
        >
          {SETTLEMENT_CURRENCY_OPTIONS.map((opt) => (
            <option key={opt.code} value={opt.code}>
              {opt.code} ({isoToCurrencySymbol(opt.code)})
            </option>
          ))}
        </select>
        <select
          className="purcarte-finance-select is-sort"
          aria-label="选择排序方式"
          value={sortMode}
          onChange={(event) => selectSort(event.target.value as FinanceSortMode)}
        >
          <option value="weight_asc">权重 正序</option>
          <option value="weight_desc">权重 倒序</option>
          <option value="value_desc">剩余价值 倒序</option>
          <option value="value_asc">剩余价值 正序</option>
          <option value="price_desc">原价 倒序</option>
          <option value="expiry_asc">到期时间 正序</option>
          <option value="name_asc">名称 正序</option>
        </select>
        <button
          type="button"
          className="purcarte-finance-refresh"
          onClick={() => void onRefreshRates()}
          disabled={refreshing}
          aria-label="刷新汇率"
          title="刷新实时汇率"
        >
          <RotateCw size={15} className={refreshing ? "is-spinning" : ""} />
        </button>
      </footer>
    </div>
  );
}
