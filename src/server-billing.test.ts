import { describe, expect, it } from "vitest";
import {
  DEFAULT_EXCHANGE_RATES,
  LONG_TERM_EXPIRY_DATE,
  convertCurrency,
  evaluateServerBilling,
  formatBillingCycle,
  formatBillingPriceTag,
  getDaysRemaining,
  summarizeFleetBilling,
} from "./server-billing";

describe("server billing calculations", () => {
  const fixedNow = new Date("2026-12-20T15:30:00Z");

  it("formats billing cycles and price tags matching Komari semantics", () => {
    expect(formatBillingCycle(30)).toBe("月");
    expect(formatBillingCycle(90)).toBe("季");
    expect(formatBillingCycle(180)).toBe("半年");
    expect(formatBillingCycle(365)).toBe("年");
    expect(formatBillingCycle(730)).toBe("两年");
    expect(formatBillingCycle(1095)).toBe("三年");
    expect(formatBillingCycle(0)).toBe("一次性");
    expect(formatBillingCycle(45)).toBe("45天");

    expect(formatBillingPriceTag(0, "$", 365)).toBe("");
    expect(formatBillingPriceTag(-1, "¥", 365)).toBe("免费");
    expect(formatBillingPriceTag(29, "$", 365)).toBe("$29/年");
    expect(formatBillingPriceTag(19.5, "€", 30)).toBe("€19.5/月");
    expect(formatBillingPriceTag(100, "¥", 0)).toBe("¥100");
  });

  it("computes remaining calendar days strictly in UTC without off-by-one drift", () => {
    expect(getDaysRemaining("2026-12-20", fixedNow)).toBe(0);
    expect(getDaysRemaining("2026-12-25", fixedNow)).toBe(5);
    expect(getDaysRemaining("2027-11-29T00:00:00Z", fixedNow)).toBe(344);
    expect(getDaysRemaining(LONG_TERM_EXPIRY_DATE, fixedNow)).toBeNull();
  });

  it("converts currencies through USD base rates", () => {
    const usdToCny = convertCurrency(10, "$", "CNY", DEFAULT_EXCHANGE_RATES);
    expect(usdToCny).toBeCloseTo(72.5, 2);
    const eurToUsd = convertCurrency(92, "€", "USD", DEFAULT_EXCHANGE_RATES);
    expect(eurToUsd).toBeCloseTo(100, 2);
    const same = convertCurrency(29, "$", "USD", DEFAULT_EXCHANGE_RATES);
    expect(same).toBe(29);
  });

  it("evaluates paid, expiring-soon, expired, free, and long-term servers", () => {
    const paid = evaluateServerBilling(
      { price: 29, currency: "$", billing_cycle: 365, expired_at: "2027-11-29" },
      "USD",
      DEFAULT_EXCHANGE_RATES,
      fixedNow,
    );
    expect(paid.isVisible).toBe(true);
    expect(paid.isPaid).toBe(true);
    expect(paid.priceTag).toBe("$29/年");
    expect(paid.expiryLabel).toBe("余 344 天");
    expect(paid.expiryTone).toBe("good");
    expect(paid.remainingValue).toBeCloseTo(29 * (344 / 365), 3);
    expect(paid.monthlyExpense).toBeCloseTo(29 / 12, 3);

    const soon = evaluateServerBilling(
      { price: 100, currency: "¥", billing_cycle: 30, expired_at: "2026-12-30" },
      "CNY",
      DEFAULT_EXCHANGE_RATES,
      fixedNow,
    );
    expect(soon.isExpiringSoon).toBe(true);
    expect(soon.expiryTone).toBe("warn");

    const expired = evaluateServerBilling(
      { price: 50, currency: "¥", billing_cycle: 30, expired_at: "2026-12-01" },
      "CNY",
      DEFAULT_EXCHANGE_RATES,
      fixedNow,
    );
    expect(expired.isExpired).toBe(true);
    expect(expired.expiryTone).toBe("danger");
    expect(expired.remainingValue).toBe(0);
    expect(expired.monthlyExpense).toBe(0);

    const free = evaluateServerBilling(
      { price: -1, expired_at: LONG_TERM_EXPIRY_DATE },
      "CNY",
      DEFAULT_EXCHANGE_RATES,
      fixedNow,
    );
    expect(free.isFree).toBe(true);
    expect(free.isLongTerm).toBe(true);
    expect(free.priceTag).toBe("免费");
    expect(free.expiryLabel).toBe("长期");

    const hidden = evaluateServerBilling({ price: 0 }, "CNY", DEFAULT_EXCHANGE_RATES, fixedNow);
    expect(hidden.isVisible).toBe(false);
  });

  it("summarizes fleet billing totals in a unified currency", () => {
    const summary = summarizeFleetBilling(
      [
        { price: 365, currency: "¥", billing_cycle: 365, expired_at: "2027-03-30" }, // 100 days remaining => ¥100
        { price: 10, currency: "$", billing_cycle: 365, expired_at: "2027-12-20" }, // 365 days remaining => $10 = ¥72.5
        { price: -1, expired_at: LONG_TERM_EXPIRY_DATE },
        { price: 0 },
      ],
      "CNY",
      DEFAULT_EXCHANGE_RATES,
      fixedNow,
    );
    expect(summary.hasAnyBilling).toBe(true);
    expect(summary.totalServerCount).toBe(4);
    expect(summary.paidCount).toBe(2);
    expect(summary.freeCount).toBe(1);
    expect(summary.longTermCount).toBe(1);
    expect(summary.totalValue).toBeCloseTo(365 + 72.5, 1);
    expect(summary.totalRemainingValue).toBeCloseTo(172.5, 1);
    expect(summary.items).toHaveLength(4);
  });
});
