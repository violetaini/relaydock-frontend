export interface BillingFields {
  price?: number;
  currency?: string;
  billing_cycle?: number;
  expired_at?: string;
  auto_renewal?: boolean;
}

export interface ExchangeRateSnapshot {
  base: string;
  source: "live" | "fallback";
  updated_at?: string;
  rates: Record<string, number>;
}

export interface CurrencyOption {
  code: string;
  symbol: string;
  label: string;
  shortLabel: string;
}

export const LONG_TERM_EXPIRY_DATE = "2099-12-31";
export const LONG_TERM_EXPIRY_YEAR_THRESHOLD = 2095;
export const DEFAULT_BILLING_CURRENCY = "$";

/** All 9 Komari billing currency symbols shown in the edit modal. */
export const KOMARI_CURRENCY_OPTIONS: CurrencyOption[] = [
  { code: "CNY", symbol: "¥", label: "人民币", shortLabel: "CNY" },
  { code: "USD", symbol: "$", label: "美元", shortLabel: "USD" },
  { code: "EUR", symbol: "€", label: "欧元", shortLabel: "EUR" },
  { code: "GBP", symbol: "£", label: "英镑", shortLabel: "GBP" },
  { code: "RUB", symbol: "₽", label: "卢布", shortLabel: "RUB" },
  { code: "CHF", symbol: "₣", label: "法郎", shortLabel: "CHF" },
  { code: "INR", symbol: "₹", label: "卢比", shortLabel: "INR" },
  { code: "VND", symbol: "₫", label: "越南盾", shortLabel: "VND" },
  { code: "THB", symbol: "฿", label: "泰铢", shortLabel: "THB" },
];

/** Settlement currencies selectable in the public probe Finance / Asset Statistics modal. */
export const SETTLEMENT_CURRENCY_OPTIONS: CurrencyOption[] = [
  { code: "CNY", symbol: "¥", label: "人民币 (CNY)", shortLabel: "¥ CNY" },
  { code: "USD", symbol: "$", label: "美元 (USD)", shortLabel: "$ USD" },
  { code: "EUR", symbol: "€", label: "欧元 (EUR)", shortLabel: "€ EUR" },
  { code: "GBP", symbol: "£", label: "英镑 (GBP)", shortLabel: "£ GBP" },
  { code: "HKD", symbol: "HK$", label: "港币 (HKD)", shortLabel: "HK$" },
  { code: "TWD", symbol: "NT$", label: "新台币 (TWD)", shortLabel: "NT$" },
  { code: "JPY", symbol: "JP¥", label: "日元 (JPY)", shortLabel: "JPY" },
  { code: "SGD", symbol: "S$", label: "新加坡元 (SGD)", shortLabel: "S$" },
];

export const BILLING_CYCLE_PRESETS: Array<{ days: number; label: string }> = [
  { days: 30, label: "月付" },
  { days: 90, label: "季付" },
  { days: 180, label: "半年" },
  { days: 365, label: "年付" },
  { days: 730, label: "两年" },
  { days: 1095, label: "三年" },
  { days: 1825, label: "五年" },
  { days: 0, label: "一次性" },
];

/** Built-in USD-relative fallback rates mirroring backend ExchangeRateHandler. */
export const DEFAULT_EXCHANGE_RATES: Record<string, number> = {
  USD: 1,
  CNY: 7.25,
  EUR: 0.92,
  GBP: 0.79,
  JPY: 152.0,
  HKD: 7.78,
  TWD: 32.3,
  SGD: 1.34,
  CAD: 1.40,
  AUD: 1.54,
  KRW: 1400.0,
  RUB: 98.0,
  CHF: 0.88,
  INR: 84.5,
  VND: 25400.0,
  THB: 34.5,
};

const SYMBOL_TO_ISO: Record<string, string> = {
  "¥": "CNY",
  "￥": "CNY",
  "RMB": "CNY",
  "CNY": "CNY",
  "CN¥": "CNY",
  "$": "USD",
  "US$": "USD",
  "USD": "USD",
  "€": "EUR",
  "EUR": "EUR",
  "£": "GBP",
  "GBP": "GBP",
  "₽": "RUB",
  "RUB": "RUB",
  "₣": "CHF",
  "CHF": "CHF",
  "₹": "INR",
  "INR": "INR",
  "₫": "VND",
  "VND": "VND",
  "฿": "THB",
  "THB": "THB",
  "HK$": "HKD",
  "HKD": "HKD",
  "NT$": "TWD",
  "TWD": "TWD",
  "JP¥": "JPY",
  "JPY": "JPY",
  "S$": "SGD",
  "SGD": "SGD",
  "C$": "CAD",
  "CAD": "CAD",
  "A$": "AUD",
  "AUD": "AUD",
  "₩": "KRW",
  "KRW": "KRW",
};

const ISO_TO_SYMBOL: Record<string, string> = {
  CNY: "¥",
  USD: "$",
  EUR: "€",
  GBP: "£",
  RUB: "₽",
  CHF: "₣",
  INR: "₹",
  VND: "₫",
  THB: "฿",
  HKD: "HK$",
  TWD: "NT$",
  JPY: "¥",
  SGD: "S$",
  CAD: "C$",
  AUD: "A$",
  KRW: "₩",
};

export function currencyToISO(raw?: string): string {
  const cleaned = (raw ?? "").trim();
  if (!cleaned) return "USD";
  return SYMBOL_TO_ISO[cleaned] ?? SYMBOL_TO_ISO[cleaned.toUpperCase()] ?? "USD";
}

export function isoToCurrencySymbol(code: string): string {
  return ISO_TO_SYMBOL[code.toUpperCase()] ?? "$";
}

export function normalizeDateInput(raw?: string): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "";
  const candidate = trimmed.length >= 10 ? trimmed.slice(0, 10) : trimmed;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(candidate)) return "";
  const [y, m, d] = candidate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return "";
  return candidate;
}

export function isLongTermExpiry(expiredAt?: string): boolean {
  const date = normalizeDateInput(expiredAt);
  if (!date) return false;
  return Number(date.slice(0, 4)) >= LONG_TERM_EXPIRY_YEAR_THRESHOLD;
}

export function getDaysRemaining(expiredAt?: string, now: Date = new Date()): number | null {
  const date = normalizeDateInput(expiredAt);
  if (!date) return null;
  if (isLongTermExpiry(date)) return null;
  const [y, m, d] = date.split("-").map(Number);
  const targetUTC = Date.UTC(y, m - 1, d);
  const todayUTC = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((targetUTC - todayUTC) / 86_400_000);
}

export function formatBillingCycle(days?: number): string {
  const value = Number.isFinite(days) ? Math.max(0, Math.round(days!)) : 0;
  if (value === 0) return "一次性";
  if (value >= 28 && value <= 31) return "月";
  if (value >= 89 && value <= 92) return "季";
  if (value >= 180 && value <= 184) return "半年";
  if (value >= 364 && value <= 366) return "年";
  if (value >= 728 && value <= 732) return "两年";
  if (value >= 1092 && value <= 1097) return "三年";
  if (value >= 1820 && value <= 1830) return "五年";
  return `${value}天`;
}

export function getCycleMonths(days?: number): number {
  const value = Number.isFinite(days) ? Math.max(0, Math.round(days!)) : 0;
  if (value === 0) return 0;
  if (value >= 28 && value <= 31) return 1;
  if (value >= 89 && value <= 92) return 3;
  if (value >= 180 && value <= 184) return 6;
  if (value >= 364 && value <= 366) return 12;
  if (value >= 728 && value <= 732) return 24;
  if (value >= 1092 && value <= 1097) return 36;
  if (value >= 1820 && value <= 1830) return 60;
  return value / 30;
}

export function formatBillingAmount(amount: number): string {
  if (!Number.isFinite(amount)) return "0";
  const rounded = Math.round(amount * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0$/, "");
}

export function formatCurrencyAmount(amount: number, isoCode: string, spaced = false): string {
  const symbol = isoToCurrencySymbol(isoCode);
  const abs = Math.abs(Number.isFinite(amount) ? amount : 0);
  const upper = isoCode.toUpperCase();
  const formatted = upper === "JPY" || upper === "KRW" || upper === "VND"
    ? Math.round(abs).toFixed(0)
    : abs.toFixed(2);
  const joiner = spaced ? " " : "";
  return `${amount < 0 ? "-" : ""}${symbol}${joiner}${formatted}`;
}

export function formatBillingPriceTag(price?: number, currency?: string, billingCycle?: number): string {
  if (price === undefined || !Number.isFinite(price) || price === 0) return "";
  if (price === -1) return "免费";
  const symbol = (currency ?? "").trim() || DEFAULT_BILLING_CURRENCY;
  const amount = formatBillingAmount(price);
  const cycle = Number.isFinite(billingCycle) ? Math.max(0, Math.round(billingCycle!)) : 0;
  if (cycle === 0) return `${symbol}${amount}`;
  return `${symbol}${amount}/${formatBillingCycle(cycle)}`;
}

export function convertCurrency(
  amount: number,
  fromCurrency: string | undefined,
  toISO: string,
  rates: Record<string, number> = DEFAULT_EXCHANGE_RATES,
): number {
  if (!Number.isFinite(amount) || amount === 0) return 0;
  const fromISO = currencyToISO(fromCurrency);
  const targetISO = toISO.toUpperCase();
  if (fromISO === targetISO) return amount;
  const fromRate = rates[fromISO] && rates[fromISO] > 0 ? rates[fromISO] : DEFAULT_EXCHANGE_RATES[fromISO] ?? 1;
  const toRate = rates[targetISO] && rates[targetISO] > 0 ? rates[targetISO] : DEFAULT_EXCHANGE_RATES[targetISO] ?? 1;
  return (amount / fromRate) * toRate;
}

export interface ServerBillingCalculation {
  isVisible: boolean;
  isFree: boolean;
  isPaid: boolean;
  isLongTerm: boolean;
  isOneTime: boolean;
  isExpired: boolean;
  isExpiringSoon: boolean;
  daysRemaining: number | null;
  progressRatio: number; // 0..1 remaining portion of cycle
  priceTag: string;
  expiryLabel: string;
  expiryTone: "good" | "warn" | "danger" | "info" | "neutral";
  remainingValue: number;
  convertedPrice: number;
  displayValue: number;
  monthlyExpense: number;
  specialNote?: string;
}

export function evaluateServerBilling(
  billing: BillingFields,
  targetISO = "CNY",
  rates: Record<string, number> = DEFAULT_EXCHANGE_RATES,
  now: Date = new Date(),
): ServerBillingCalculation {
  const price = typeof billing.price === "number" && Number.isFinite(billing.price) ? billing.price : 0;
  const cycle = typeof billing.billing_cycle === "number" && Number.isFinite(billing.billing_cycle)
    ? Math.max(0, Math.round(billing.billing_cycle))
    : 0;
  const isFree = price === -1;
  const isPaid = price > 0;
  const isOneTime = isPaid && cycle === 0;
  const normalizedDate = normalizeDateInput(billing.expired_at);
  const isLongTerm = isLongTermExpiry(normalizedDate);
  const daysRemaining = normalizedDate && !isLongTerm ? getDaysRemaining(normalizedDate, now) : null;
  const isExpired = daysRemaining !== null && daysRemaining <= 0;
  const isExpiringSoon = daysRemaining !== null && daysRemaining > 0 && daysRemaining <= 30;
  const isVisible = isFree || isPaid || Boolean(normalizedDate);

  let expiryLabel = "";
  let expiryTone: ServerBillingCalculation["expiryTone"] = "neutral";
  if (isLongTerm) {
    expiryLabel = "长期";
    expiryTone = "info";
  } else if (daysRemaining !== null) {
    if (daysRemaining <= 0) {
      expiryLabel = daysRemaining === 0 ? "今日到期" : "已到期";
      expiryTone = "danger";
    } else {
      expiryLabel = `余 ${daysRemaining} 天`;
      expiryTone = daysRemaining <= 30 ? "warn" : "good";
    }
  }

  let progressRatio = 0;
  let remainingValue = 0;
  let convertedPrice = 0;
  let displayValue = 0;
  let monthlyExpense = 0;
  let specialNote: string | undefined;

  if (isFree) {
    specialNote = isLongTerm ? "免费长期节点" : "免费节点";
  } else if (isPaid) {
    convertedPrice = convertCurrency(price, billing.currency, targetISO, rates);
    if (cycle === 0) {
      // One-time purchase: PurCarte-Plus counts full price in 总价值 / 剩余总价值 with a "?" hint.
      remainingValue = convertedPrice;
      displayValue = convertedPrice;
      specialNote = "一次性买断，按原价计入剩余价值";
    } else if (isLongTerm) {
      const months = getCycleMonths(cycle);
      if (months > 0) monthlyExpense = convertedPrice / months;
      remainingValue = convertedPrice;
      displayValue = convertedPrice;
      progressRatio = 1;
      specialNote = "长期节点，按完整周期价值计入";
    } else {
      const months = getCycleMonths(cycle);
      if (months > 0 && !isExpired) {
        monthlyExpense = convertedPrice / months;
      }
      if (daysRemaining !== null && daysRemaining > 0) {
        progressRatio = Math.min(1, Math.max(0, daysRemaining / cycle));
        remainingValue = convertedPrice * (daysRemaining / cycle);
        displayValue = remainingValue;
      } else if (daysRemaining === null) {
        specialNote = "未设置到期时间，无法折算剩余价值";
      } else {
        specialNote = "已到期，剩余价值为 0";
      }
    }
  } else if (isLongTerm) {
    specialNote = "长期节点（未配置价格）";
  }

  return {
    isVisible,
    isFree,
    isPaid,
    isLongTerm,
    isOneTime,
    isExpired,
    isExpiringSoon,
    daysRemaining,
    progressRatio,
    priceTag: formatBillingPriceTag(price, billing.currency, cycle),
    expiryLabel,
    expiryTone,
    remainingValue,
    convertedPrice,
    displayValue,
    monthlyExpense,
    specialNote,
  };
}

export interface FleetBillingItem<T extends BillingFields> {
  server: T;
  index: number;
  calc: ServerBillingCalculation;
}

export interface FleetBillingSummary<T extends BillingFields> {
  hasAnyBilling: boolean;
  totalServerCount: number;
  totalValue: number;
  totalRemainingValue: number;
  monthlyExpense: number;
  yearlyExpense: number;
  paidCount: number;
  freeCount: number;
  expiringSoonCount: number;
  expiredCount: number;
  longTermCount: number;
  items: Array<FleetBillingItem<T>>;
}

export function summarizeFleetBilling<T extends BillingFields>(
  servers: T[],
  targetISO = "CNY",
  rates: Record<string, number> = DEFAULT_EXCHANGE_RATES,
  now: Date = new Date(),
): FleetBillingSummary<T> {
  const summary: FleetBillingSummary<T> = {
    hasAnyBilling: false,
    totalServerCount: servers.length,
    totalValue: 0,
    totalRemainingValue: 0,
    monthlyExpense: 0,
    yearlyExpense: 0,
    paidCount: 0,
    freeCount: 0,
    expiringSoonCount: 0,
    expiredCount: 0,
    longTermCount: 0,
    items: [],
  };

  servers.forEach((server, index) => {
    const calc = evaluateServerBilling(server, targetISO, rates, now);
    if (calc.isVisible) {
      summary.hasAnyBilling = true;
    }
    if (calc.isPaid) {
      summary.paidCount++;
      summary.totalValue += calc.convertedPrice;
      summary.totalRemainingValue += calc.remainingValue;
      summary.monthlyExpense += calc.monthlyExpense;
    } else if (calc.isFree) {
      summary.freeCount++;
    }
    if (calc.isLongTerm) summary.longTermCount++;
    if (calc.isExpiringSoon) summary.expiringSoonCount++;
    if (calc.isExpired) summary.expiredCount++;
    summary.items.push({ server, index, calc });
  });

  summary.yearlyExpense = summary.monthlyExpense * 12;
  return summary;
}

export function hasServerBillingInfo(server: BillingFields): boolean {
  const price = typeof server.price === "number" && Number.isFinite(server.price) ? server.price : 0;
  return price !== 0 || Boolean(normalizeDateInput(server.expired_at));
}
