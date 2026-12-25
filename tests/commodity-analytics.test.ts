import { describe, expect, it } from "vitest";
import {
  computeCommodityAnalytics,
  formatPct,
  formatSignedPct,
  medianOf,
  sampleStddev,
  type AnalyticsInputPoint,
} from "@/lib/commodity-analytics";

function marketPoint(date: string, marketId: string, marketName: string, price: string): AnalyticsInputPoint {
  return { date, marketId, marketName, price, sourceName: "WFP / HDX HAPI" };
}

function seriesPoint(date: string, price: string): AnalyticsInputPoint {
  return { date, marketId: null, marketName: null, price, sourceName: "World Bank Commodities" };
}

describe("commodity analytics", () => {
  it("summarises a cross-section using the latest quote per market", () => {
    const analytics = computeCommodityAnalytics([
      marketPoint("2026-07-15", "m1", "Kigali", "1000"),
      marketPoint("2026-07-15", "m2", "Huye", "800"),
      marketPoint("2026-07-15", "m3", "Musanze", "900"),
      marketPoint("2026-08-15", "m1", "Kigali", "1200"),
      marketPoint("2026-08-15", "m2", "Huye", "900"),
      marketPoint("2026-08-15", "m3", "Musanze", "900"),
      marketPoint("2026-08-15", "m4", "Rubavu", "700"),
    ]);

    expect(analytics.track).toBe("cross-section");
    expect(analytics.periods).toBe(2);
    expect(analytics.observationCount).toBe(7);
    expect(analytics.earliestDate).toBe("2026-07-15");
    expect(analytics.latestDate).toBe("2026-08-15");

    // Latest per market: 1200, 900, 900, 700 (sorted ascending in latestQuotes).
    expect(analytics.latestQuotes.map((q) => q.price)).toEqual(["700", "900", "900", "1200"]);
    expect(analytics.latest?.count).toBe(4);
    expect(analytics.latest?.low).toBe("700");
    expect(analytics.latest?.high).toBe("1200");
    expect(analytics.latest?.median).toBe("900");
    expect(analytics.latest?.mean).toBe("925");
    expect(analytics.latest?.spreadPct).toBeCloseTo((500 / 700) * 100, 6);

    // Matched markets m1 (1000→1200), m2 (800→900), m3 (900→900):
    // 2 rising, 0 falling, 1 flat; median absolute change is 100.
    expect(analytics.marketMovement).toMatchObject({ matchedMarkets: 3, rising: 2, falling: 0, flat: 1 });
    expect(analytics.marketMovement?.medianChangeAbs).toBe("100");
    expect(analytics.marketMovement?.medianChangePct).toBeCloseTo(12.5, 6);

    // Period medians: Jul = 900, Aug = 900 -> flat.
    expect(analytics.change?.direction).toBe("flat");
    expect(analytics.change?.basis).toBe("period-median");
    expect(analytics.volatilityPct).toBeNull();
  });

  it("computes change and volatility for a genuine time series", () => {
    const analytics = computeCommodityAnalytics([
      seriesPoint("2026-01-01", "100"),
      seriesPoint("2026-02-01", "110"),
      seriesPoint("2026-03-01", "120"),
      seriesPoint("2026-04-01", "130"),
    ]);
    expect(analytics.track).toBe("series");
    expect(analytics.periods).toBe(4);
    expect(analytics.change?.fromValue).toBe("100");
    expect(analytics.change?.toValue).toBe("130");
    expect(analytics.change?.absolute).toBe("30");
    expect(analytics.change?.percent).toBeCloseTo(30, 6);
    expect(analytics.change?.direction).toBe("up");
    expect(analytics.change?.basis).toBe("value");
    expect(analytics.volatilityPct).toBeCloseTo((sampleStddev([100, 110, 120, 130])! / 115) * 100, 6);
    expect(analytics.latest?.low).toBe("130");
    expect(analytics.latest?.high).toBe("130");
    expect(analytics.latest?.stddev).toBeNull();
    expect(analytics.latestQuotes).toHaveLength(1);
  });

  it("returns empty, honest results when no approved points exist", () => {
    const analytics = computeCommodityAnalytics([]);
    expect(analytics.periods).toBe(0);
    expect(analytics.observationCount).toBe(0);
    expect(analytics.latest).toBeNull();
    expect(analytics.change).toBeNull();
    expect(analytics.marketMovement).toBeNull();
    expect(analytics.latestQuotes).toEqual([]);
    expect(analytics.sourceNames).toEqual([]);
  });

  it("ignores malformed prices and dates instead of inventing values", () => {
    const analytics = computeCommodityAnalytics([
      { date: "2026-01-01", marketId: "m1", marketName: "A", price: "not-a-number", sourceName: "S" },
      { date: "01/02/2026", marketId: "m1", marketName: "A", price: "100", sourceName: "S" },
      { date: "2026-01-01", marketId: "m2", marketName: "B", price: "-5", sourceName: "S" },
    ]);
    expect(analytics.observationCount).toBe(0);
    expect(analytics.latest).toBeNull();
  });

  it("computes medians and percentages for even/odd samples", () => {
    expect(medianOf([3, 1, 2])).toBe(2);
    expect(medianOf([4, 1, 3, 2])).toBe(2.5);
    expect(medianOf([])).toBeNull();
    expect(formatSignedPct(12.34)).toBe("+12.3%");
    expect(formatSignedPct(-3.06)).toBe("−3.1%");
    expect(formatSignedPct(0)).toBe("0%");
    expect(formatPct(71.428)).toBe("71.4%");
    expect(formatPct(null)).toBeNull();
  });
});
