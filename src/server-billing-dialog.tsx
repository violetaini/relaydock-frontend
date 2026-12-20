import { useMemo, useState, type FormEvent } from "react";
import { Calendar, Check, Infinity as InfinityIcon, Receipt, RefreshCw, Sparkles, X } from "lucide-react";
import { api } from "./api";
import {
  BILLING_CYCLE_PRESETS,
  DEFAULT_BILLING_CURRENCY,
  KOMARI_CURRENCY_OPTIONS,
  LONG_TERM_EXPIRY_DATE,
  evaluateServerBilling,
  formatCurrencyAmount,
  isLongTermExpiry,
  normalizeDateInput,
} from "./server-billing";
import type { RemoteServer } from "./types";
import { Button, Dialog, ErrorState, Field, Spinner } from "./ui";

interface BillingSaveResponse {
  success?: boolean;
  error?: string;
  price?: number;
  currency?: string;
  billing_cycle?: number;
  expired_at?: string;
  auto_renewal?: boolean;
}

export function ServerBillingDialog({
  server,
  onClose,
  onSaved,
}: {
  server: Pick<RemoteServer, "id" | "name" | "price" | "currency" | "billing_cycle" | "expired_at" | "auto_renewal">;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const [priceInput, setPriceInput] = useState(() =>
    server.price !== undefined && server.price !== null ? String(server.price) : "0",
  );
  const [currency, setCurrency] = useState(() => (server.currency ?? "").trim() || DEFAULT_BILLING_CURRENCY);
  const [cycleInput, setCycleInput] = useState(() =>
    server.billing_cycle !== undefined && server.billing_cycle !== null ? String(server.billing_cycle) : "365",
  );
  const [expiredAt, setExpiredAt] = useState(() => normalizeDateInput(server.expired_at));
  const [autoRenewal, setAutoRenewal] = useState(() => Boolean(server.auto_renewal));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const parsedPrice = useMemo(() => {
    const raw = priceInput.trim();
    if (!raw) return 0;
    const n = Number(raw);
    return Number.isFinite(n) ? n : NaN;
  }, [priceInput]);

  const parsedCycle = useMemo(() => {
    const raw = cycleInput.trim();
    if (!raw) return 0;
    const n = Number(raw);
    return Number.isFinite(n) ? Math.round(n) : NaN;
  }, [cycleInput]);

  const preview = useMemo(
    () =>
      evaluateServerBilling(
        {
          price: Number.isFinite(parsedPrice) ? parsedPrice : 0,
          currency: currency.trim() || DEFAULT_BILLING_CURRENCY,
          billing_cycle: Number.isFinite(parsedCycle) ? Math.max(0, parsedCycle) : 0,
          expired_at: expiredAt,
          auto_renewal: autoRenewal,
        },
        "CNY",
      ),
    [autoRenewal, currency, expiredAt, parsedCycle, parsedPrice],
  );

  const longTermActive = isLongTermExpiry(expiredAt);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (!Number.isFinite(parsedPrice) || (parsedPrice !== -1 && parsedPrice < 0)) {
      setError("价格只能为 0（不显示）、-1（免费）或大于 0 的数字");
      return;
    }
    if (!Number.isFinite(parsedCycle) || parsedCycle < 0 || parsedCycle > 36500) {
      setError("计费周期需在 0–36500 天之间");
      return;
    }
    const normalizedCurrency = currency.trim() || DEFAULT_BILLING_CURRENCY;
    const normalizedDate = expiredAt.trim() ? normalizeDateInput(expiredAt) : "";
    if (expiredAt.trim() && !normalizedDate) {
      setError("到期时间格式无效，请选择有效日期");
      return;
    }

    setSaving(true);
    try {
      const response = await api.post<BillingSaveResponse>("/api/admin/remote-servers/billing", {
        server_id: server.id,
        price: parsedPrice,
        currency: normalizedCurrency,
        billing_cycle: parsedCycle,
        expired_at: normalizedDate,
        auto_renewal: autoRenewal,
      });
      if (response && response.success === false) {
        throw new Error(response.error || "保存账单设置失败");
      }
      await onSaved();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "保存账单设置失败");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      title={`账单 · ${server.name}`}
      description="配置价格、计费周期与到期日，探针前台自动展示费用标签与剩余价值。"
      onClose={() => !saving && onClose()}
      dismissible={!saving}
      medium
    >
      <form className="billing-dialog-form" onSubmit={submit}>
        {error ? <ErrorState message={error} /> : null}

        <div className="billing-preview-banner" aria-label="探针标签实时预览">
          <div className="billing-preview-left">
            <span className="billing-preview-label">
              <Sparkles size={13} />
              前台预览
            </span>
            <div className="billing-preview-tags">
              {preview.priceTag ? (
                <span className={`billing-pill ${preview.isFree ? "is-free" : "is-price"}`}>
                  {preview.priceTag}
                </span>
              ) : (
                <span className="billing-pill is-muted">隐藏价格</span>
              )}
              {preview.expiryLabel ? (
                <span className={`billing-pill is-tone-${preview.expiryTone}`}>
                  {preview.expiryLabel}
                </span>
              ) : null}
              {autoRenewal ? (
                <span className="billing-pill is-renew">
                  <RefreshCw size={10} />
                  自动续费
                </span>
              ) : null}
            </div>
          </div>
          {preview.isPaid && (preview.monthlyExpense > 0 || preview.remainingValue > 0) ? (
            <div className="billing-preview-stats">
              {preview.remainingValue > 0 ? (
                <span>
                  <small>剩余价值</small>
                  <strong>{formatCurrencyAmount(preview.remainingValue, "CNY")}</strong>
                </span>
              ) : null}
              {preview.monthlyExpense > 0 ? (
                <span>
                  <small>约合月均</small>
                  <strong>{formatCurrencyAmount(preview.monthlyExpense, "CNY")}</strong>
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        <Field label="价格" hint="0 不显示，-1 表示免费，大于 0 表示付费金额">
          <div className="billing-price-row">
            <input
              type="number"
              step="any"
              aria-label="账单价格"
              value={priceInput}
              onChange={(event) => setPriceInput(event.target.value)}
              placeholder="例如 29"
            />
            <div className="billing-inline-chips">
              <button
                type="button"
                className={`billing-chip-btn${parsedPrice === 0 ? " is-active" : ""}`}
                onClick={() => setPriceInput("0")}
              >
                不显示 (0)
              </button>
              <button
                type="button"
                className={`billing-chip-btn${parsedPrice === -1 ? " is-active" : ""}`}
                onClick={() => setPriceInput("-1")}
              >
                免费 (-1)
              </button>
            </div>
          </div>
        </Field>

        <Field label="货币符号">
          <div className="billing-currency-inline-row">
            <div className="billing-currency-grid" role="group" aria-label="快捷选择货币">
              {KOMARI_CURRENCY_OPTIONS.map((option) => {
                const active = currency.trim() === option.symbol;
                return (
                  <button
                    key={option.code}
                    type="button"
                    className={`billing-currency-pill${active ? " is-active" : ""}`}
                    onClick={() => setCurrency(option.symbol)}
                    title={`${option.symbol} ${option.label}`}
                  >
                    <strong>{option.symbol}</strong>
                    <span>{option.label}</span>
                  </button>
                );
              })}
            </div>
            <input
              type="text"
              maxLength={8}
              aria-label="自定义货币符号"
              value={currency}
              onChange={(event) => setCurrency(event.target.value)}
              placeholder="自定义"
              className="billing-currency-input"
              title="自定义货币符号"
            />
          </div>
        </Field>

        <Field label="计费周期（天）" hint="0 表示一次性买断；常用自然周期会自动按月/年续期">
          <div className="billing-cycle-inline-row">
            <div className="billing-cycle-presets" role="group" aria-label="常用计费周期">
              {BILLING_CYCLE_PRESETS.map((preset) => {
                const active = parsedCycle === preset.days;
                return (
                  <button
                    key={preset.days}
                    type="button"
                    className={`billing-chip-btn${active ? " is-active" : ""}`}
                    onClick={() => setCycleInput(String(preset.days))}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
            <input
              type="number"
              min="0"
              max="36500"
              step="1"
              aria-label="计费周期天数"
              value={cycleInput}
              onChange={(event) => setCycleInput(event.target.value)}
              placeholder="365"
              className="billing-cycle-input"
              title="计费周期天数"
            />
          </div>
        </Field>

        <Field label="到期时间">
          <div className="billing-date-row">
            <div className="billing-date-input-wrap">
              <Calendar size={15} className="billing-date-icon" aria-hidden="true" />
              <input
                type="date"
                aria-label="到期时间"
                value={expiredAt}
                onChange={(event) => setExpiredAt(event.target.value)}
              />
            </div>
            <button
              type="button"
              className={`billing-chip-btn billing-longterm-btn${longTermActive ? " is-active" : ""}`}
              onClick={() => setExpiredAt(LONG_TERM_EXPIRY_DATE)}
            >
              <InfinityIcon size={14} />
              设置为长期
            </button>
            {expiredAt ? (
              <button
                type="button"
                className="billing-chip-btn"
                aria-label="清除到期时间"
                onClick={() => setExpiredAt("")}
              >
                <X size={13} />
                清除
              </button>
            ) : null}
          </div>
        </Field>

        <button
          type="button"
          role="switch"
          aria-checked={autoRenewal}
          className={`billing-renew-card${autoRenewal ? " is-active" : ""}`}
          onClick={() => setAutoRenewal((prev) => !prev)}
        >
          <span className="billing-renew-copy">
            <strong>
              <Receipt size={15} />
              自动续费
            </strong>
            <small>如果服务器已过期且当前在线，系统将自动把到期时间顺延至下个自然周期。</small>
          </span>
          <span className="billing-switch" aria-hidden="true">
            <i />
          </span>
        </button>

        <div className="dialog-actions">
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
            取消
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? <Spinner label="正在保存" /> : <><Check size={16} />保存账单</>}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
