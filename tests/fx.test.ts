import { describe, expect, it } from "vitest";
import {
  DEFAULT_CURRENCY,
  buildFxQuote,
  buildUnavailableQuote,
  convertAmount,
  formatBoardPrice,
  formatFxRate,
  fxReferenceCurrency,
  parseCurrencyApiPayload,
  parseErApiPayload,
  rateToDecimalString,
  type FxQuote,
} from "@/lib/fx";

const ER_PAYLOAD = {
  result: "success",
  provider: "https://www.exchangerate-api.com",
  time_last_update_unix: 1798157000,
  time_next_update_unix: 1798243400,
  time_last_update_utc: "Fri, 25 Dec 2026 00:03:20 +0000",
  base_code: "USD",
  rates: {
    USD: 1,
    RWF: 1482.234868,
    EUR: 0.85,
    KES: 129.5,
    UGX: 3650,
    JPY: 150.25,
    GBP: 0.74,
  },
};

const CURRENCY_API_PAYLOAD = {
  date: "2026-12-25",
  usd: {
    rwf: 1479.15849239,
    eur: 0.848,
    kes: 129.1,
    ugx: 3640,
    gbp: 0.738,
  },
};

function quoteFrom(payload: typeof ER_PAYLOAD): FxQuote {
  return buildFxQuote({
    parsed: parseErApiPayload(payload),
    fetchedAt: "2026-12-25T00:05:00.000Z",
    source: "live",
  });
}

describe("FX payload parsing", () => {
  it("normalises a live ExchangeRate-API payload to an RWF base", () => {
    const parsed = parseErApiPayload(ER_PAYLOAD);
    expect(parsed.rwfPerUnit.RWF).toBe("1");
    expect(parsed.unitsPerRwf.RWF).toBe("1");
    expect(Number(parsed.rwfPerUnit.USD)).toBeCloseTo(1482.234868, 5);
    expect(Number(parsed.rwfPerUnit.USD) * Number(parsed.unitsPerRwf.USD)).toBeCloseTo(1, 8);
    // RWF per EUR = RWF per USD / EUR per USD
    expect(Number(parsed.rwfPerUnit.EUR)).toBeCloseTo(1482.234868 / 0.85, 4);
    expect(parsed.currencies.map((c) => c.code)).toContain("RWF");
    expect(parsed.currencies.map((c) => c.code)).toContain("USD");
    expect(parsed.providerUpdatedAt).toBe("2026-12-25T00:03:20.000Z");
    expect(parsed.provider).toContain("ExchangeRate-API");
  });

  it("parses the fallback currency-api payload", () => {
    const parsed = parseCurrencyApiPayload(CURRENCY_API_PAYLOAD);
    expect(Number(parsed.rwfPerUnit.USD)).toBeCloseTo(1479.15849239, 5);
    expect(Number(parsed.rwfPerUnit.EUR)).toBeCloseTo(1479.15849239 / 0.848, 3);
    expect(parsed.providerUpdatedAt).toBe("2026-12-25T00:00:00.000Z");
    expect(parsed.providerUrl).toContain("github.com/fawazahmed0");
  });

  it("rejects malformed or unsuccessful payloads instead of inventing rates", () => {
    expect(() => parseErApiPayload(null)).toThrow();
    expect(() => parseErApiPayload({ result: "error", rates: { RWF: 1400 } })).toThrow();
    expect(() => parseErApiPayload({ result: "success", rates: { USD: 1, EUR: 0.9 } })).toThrow(/RWF/);
    expect(() => parseCurrencyApiPayload({ date: "2026-12-25" })).toThrow();
    expect(() => parseErApiPayload({ result: "success", rates: { RWF: 0 } })).toThrow();
  });

  it("never emits exponent notation for tiny rates", () => {
    expect(rateToDecimalString(0.000000123456789, 12)).toBe("0.000000123457");
    expect(rateToDecimalString(12.5, 8)).toBe("12.5");
  });
});

describe("FX analytics and status", () => {
  it("computes percentage change versus the previous snapshot", () => {
    const parsed = parseErApiPayload(ER_PAYLOAD);
    const quote = buildFxQuote({
      parsed,
      fetchedAt: "2026-12-25T00:05:00.000Z",
      source: "live",
      previousFetchedAt: "2026-12-24T00:00:00.000Z",
      previousRwfPerUnit: { USD: "1450", EUR: "1700", RWF: "1" },
    });
    expect(quote.analytics.previousFetchedAt).toBe("2026-12-24T00:00:00.000Z");
    expect(Number(quote.analytics.changePct.USD)).toBeCloseTo(((1482.234868 - 1450) / 1450) * 100, 1);
    expect(quote.analytics.changePct).not.toHaveProperty("RWF");
  });

  it("produces an honest RWF-only quote when live rates are unavailable", () => {
    const quote = buildUnavailableQuote(new Date("2026-12-25T00:00:00.000Z"));
    expect(quote.source).toBe("unavailable");
    expect(quote.defaultCurrency).toBe("RWF");
    expect(quote.currencies.map((c) => c.code)).toEqual(["RWF"]);
    expect(quote.rwfPerUnit).toEqual({ RWF: "1" });
    expect(formatFxRate("USD", quote)).toBeNull();
  });

  it("defaults to RWF", () => {
    expect(DEFAULT_CURRENCY).toBe("RWF");
  });
});

describe("currency conversion and board price formatting", () => {
  const quote = quoteFrom(ER_PAYLOAD);

  it("keeps RWF prices exact when RWF is selected (default)", () => {
    const formatted = formatBoardPrice("700", "1200", "RWF", "RWF", quote);
    expect(formatted).toMatchObject({
      low: "700",
      high: "1,200",
      currency: "RWF",
      isRange: true,
      converted: false,
      conversionUnavailable: false,
      original: null,
    });
  });

  it("converts a RWF range to USD and keeps the RWF original", () => {
    const formatted = formatBoardPrice("700", "1200", "RWF", "USD", quote);
    expect(formatted.currency).toBe("USD");
    expect(formatted.isRange).toBe(true);
    expect(formatted.converted).toBe(true);
    expect(formatted.low).toBe(((700 / 1482.234868)).toFixed(2));
    expect(Number(formatted.high)).toBeGreaterThan(Number(formatted.low));
    expect(formatted.original).toBe("700–1,200 RWF");
  });

  it("shows a single value when low and high are equal", () => {
    const formatted = formatBoardPrice("900", "900", "RWF", "RWF", quote);
    expect(formatted.isRange).toBe(false);
    expect(formatted.low).toBe("900");
    expect(formatted.high).toBe("900");
  });

  it("converts USD benchmarks to RWF with source preserved", () => {
    const formatted = formatBoardPrice("5.34", "5.34", "USD", "RWF", quote);
    expect(formatted.currency).toBe("RWF");
    expect(formatted.isRange).toBe(false);
    expect(formatted.low).toBe((5.34 * 1482.234868).toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, ","));
    expect(formatted.original).toBe("5.34 USD");
  });

  it("falls back to the original currency when no live rate exists", () => {
    const formatted = formatBoardPrice("5.34", "5.34", "USD", "RWF", null);
    expect(formatted.currency).toBe("USD");
    expect(formatted.low).toBe("5.34");
    expect(formatted.converted).toBe(false);
    expect(formatted.conversionUnavailable).toBe(true);
  });

  it("handles same-currency conversion without any FX quote", () => {
    expect(convertAmount("1200", "RWF", "RWF", null)).toBe(1200);
    expect(convertAmount("10", "USD", "RWF", null)).toBeNull();
  });

  it("formats the reference rate line and picks USD as the default reference", () => {
    expect(formatFxRate("USD", quote)).toBe("1 USD = 1,482.23 RWF");
    expect(formatFxRate("RWF", quote)).toBeNull();
    expect(fxReferenceCurrency("RWF", quote.currencies)).toBe("USD");
    expect(fxReferenceCurrency("KES", quote.currencies)).toBe("KES");
  });
});
