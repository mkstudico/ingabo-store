/**
 * Pure, framework-free statistics for approved commodity observations.
 * Everything here is derived from real approved points supplied by the
 * service layer — no sample values, no smoothing and no approximations are
 * invented. When the data cannot support a statistic (for example a change
 * with fewer than two periods), the result is `null` and the UI omits it.
 */

export type AnalyticsInputPoint = {
  /** Observation date as YYYY-MM-DD. */
  date: string;
  /** Market identifier, or null for a benchmark/regulated series. */
  marketId: string | null;
  marketName: string | null;
  /** Approved price in the product's representative source currency. */
  price: string;
  sourceName: string;
};

export type SeriesPoint = {
  date: string;
  count: number;
  marketCount: number;
  low: string;
  high: string;
  mean: string;
  median: string;
  /** Sample standard deviation; null when only one quote exists in the period. */
  stddev: string | null;
};

export type LatestQuote = {
  marketKey: string;
  marketName: string | null;
  price: string;
  date: string;
  sourceName: string;
};

export type DistributionStats = {
  count: number;
  low: string;
  high: string;
  mean: string;
  median: string;
  stddev: string | null;
  /** (high - low) / low × 100; null when low is zero. */
  spreadPct: number | null;
};

export type PeriodChange = {
  fromDate: string;
  toDate: string;
  fromValue: string;
  toValue: string;
  absolute: string;
  percent: number | null;
  direction: "up" | "down" | "flat";
  /** What changed: a benchmark value or the median of each period's markets. */
  basis: "value" | "period-median";
};

export type MarketMovement = {
  matchedMarkets: number;
  rising: number;
  falling: number;
  flat: number;
  medianChangePct: number | null;
  medianChangeAbs: string | null;
};

export type CommodityAnalytics = {
  track: "cross-section" | "series";
  series: SeriesPoint[];
  latestQuotes: LatestQuote[];
  latest: DistributionStats | null;
  periods: number;
  observationCount: number;
  earliestDate: string | null;
  latestDate: string | null;
  change: PeriodChange | null;
  marketMovement: MarketMovement | null;
  /** Coefficient of variation across period values for long series (%); null if <3 periods. */
  volatilityPct: number | null;
  sourceNames: string[];
};

function cleanDecimal(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const rounded = Math.abs(value) < 5e-7 ? 0 : value;
  const fixed = rounded.toFixed(6);
  const trimmed = fixed.replace(/\.?0+$/, "");
  return trimmed === "-0" ? "0" : trimmed || "0";
}

export function medianOf(values: number[]): number | null {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

export function meanOf(values: number[]): number | null {
  const valid = values.filter((v) => Number.isFinite(v));
  if (valid.length === 0) return null;
  return valid.reduce((sum, v) => sum + v, 0) / valid.length;
}

export function sampleStddev(values: number[]): number | null {
  const valid = values.filter((v) => Number.isFinite(v));
  if (valid.length < 2) return null;
  const mean = valid.reduce((sum, v) => sum + v, 0) / valid.length;
  const variance = valid.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (valid.length - 1);
  return Math.sqrt(variance);
}

function summarizeValues(values: number[]): DistributionStats | null {
  if (values.length === 0) return null;
  const low = Math.min(...values);
  const high = Math.max(...values);
  const mean = meanOf(values);
  const median = medianOf(values);
  const stddev = sampleStddev(values);
  if (mean === null || median === null) return null;
  return {
    count: values.length,
    low: cleanDecimal(low),
    high: cleanDecimal(high),
    mean: cleanDecimal(mean),
    median: cleanDecimal(median),
    stddev: stddev === null ? null : cleanDecimal(stddev),
    spreadPct: low > 0 ? ((high - low) / low) * 100 : null,
  };
}

function directionOf(delta: number): "up" | "down" | "flat" {
  if (Math.abs(delta) < 1e-9) return "flat";
  return delta > 0 ? "up" : "down";
}

function validPoints(points: AnalyticsInputPoint[]): Array<AnalyticsInputPoint & { numeric: number }> {
  const out: Array<AnalyticsInputPoint & { numeric: number }> = [];
  for (const point of points) {
    const numeric = Number(point.price);
    if (!Number.isFinite(numeric) || numeric < 0) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(point.date)) continue;
    out.push({ ...point, numeric });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.numeric - b.numeric);
}

/**
 * Computes period aggregates, the latest-per-market distribution, honest
 * period changes and (for genuine series such as international benchmarks)
 * volatility. Cross-section observations usually cover different markets on
 * each date, so a "change" here is a change in period median, not a matched
 * market index — the UI labels it as such.
 */
export function computeCommodityAnalytics(input: AnalyticsInputPoint[]): CommodityAnalytics {
  const points = validPoints(input);
  const hasMarkets = points.some((point) => point.marketId !== null);
  const track: CommodityAnalytics["track"] = hasMarkets ? "cross-section" : "series";

  const grouped = new Map<string, Array<AnalyticsInputPoint & { numeric: number }>>();
  for (const point of points) {
    const list = grouped.get(point.date) ?? [];
    list.push(point);
    grouped.set(point.date, list);
  }

  const series: SeriesPoint[] = [...grouped.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, list]) => {
      const values = list.map((p) => p.numeric);
      const stats = summarizeValues(values);
      const distinctMarkets = new Set(list.filter((p) => p.marketId !== null).map((p) => p.marketId as string));
      return {
        date,
        count: list.length,
        marketCount: distinctMarkets.size,
        low: stats?.low ?? "0",
        high: stats?.high ?? "0",
        mean: stats?.mean ?? "0",
        median: stats?.median ?? "0",
        stddev: stats?.stddev ?? null,
      };
    });

  // Latest observation per market (or the single benchmark series). This is
  // the same basis as the public range: never average across units or dates.
  const latestByMarket = new Map<string, AnalyticsInputPoint & { numeric: number }>();
  for (const point of points) {
    if (point.marketId !== null) {
      const key = point.marketId;
      const current = latestByMarket.get(key);
      if (!current || point.date > current.date || (point.date === current.date && point.numeric > current.numeric)) {
        latestByMarket.set(key, point);
      }
    }
  }
  if (latestByMarket.size === 0) {
    // Pure series: use the single latest period value(s).
    const latestDate = series.length > 0 ? series[series.length - 1].date : null;
    if (latestDate) {
      const latestPoints = points.filter((point) => point.date === latestDate);
      const chosen = latestPoints.sort((a, b) => b.numeric - a.numeric)[0];
      if (chosen) {
        latestByMarket.set("benchmark", chosen);
      }
    }
  }

  const latestQuotes: LatestQuote[] = [...latestByMarket.values()]
    .map((point) => ({
      marketKey: point.marketId ?? "benchmark",
      marketName: point.marketId === null ? null : point.marketName,
      price: cleanDecimal(point.numeric),
      date: point.date,
      sourceName: point.sourceName,
    }))
    .sort((a, b) => Number(a.price) - Number(b.price) || (a.marketName ?? "").localeCompare(b.marketName ?? ""));

  const latest = summarizeValues(latestQuotes.map((quote) => Number(quote.price)));

  let change: PeriodChange | null = null;
  if (series.length >= 2) {
    const first = series[0];
    const last = series[series.length - 1];
    const from = Number(first.median);
    const to = Number(last.median);
    const delta = to - from;
    change = {
      fromDate: first.date,
      toDate: last.date,
      fromValue: first.median,
      toValue: last.median,
      absolute: cleanDecimal(delta),
      percent: from > 0 ? (delta / from) * 100 : null,
      direction: directionOf(delta),
      basis: track === "series" ? "value" : "period-median",
    };
  }

  let marketMovement: MarketMovement | null = null;
  if (track === "cross-section" && series.length >= 2) {
    const firstDate = series[0].date;
    const lastDate = series[series.length - 1].date;
    const firstByMarket = new Map<string, number>();
    const lastByMarket = new Map<string, number>();
    for (const point of points) {
      if (point.marketId === null) continue;
      if (point.date === firstDate) firstByMarket.set(point.marketId, point.numeric);
      if (point.date === lastDate) lastByMarket.set(point.marketId, point.numeric);
    }
    let rising = 0;
    let falling = 0;
    let flat = 0;
    const pctChanges: number[] = [];
    const absChanges: number[] = [];
    for (const [marketId, firstValue] of firstByMarket) {
      const lastValue = lastByMarket.get(marketId);
      if (lastValue === undefined) continue;
      const delta = lastValue - firstValue;
      const direction = directionOf(delta);
      if (direction === "up") rising += 1;
      else if (direction === "down") falling += 1;
      else flat += 1;
      absChanges.push(delta);
      if (firstValue > 0) pctChanges.push((delta / firstValue) * 100);
    }
    const matchedMarkets = rising + falling + flat;
    if (matchedMarkets > 0) {
      marketMovement = {
        matchedMarkets,
        rising,
        falling,
        flat,
        medianChangePct: medianOf(pctChanges),
        medianChangeAbs: medianOf(absChanges) === null ? null : cleanDecimal(medianOf(absChanges) as number),
      };
    }
  }

  let volatilityPct: number | null = null;
  if (track === "series" && series.length >= 3) {
    const values = series.map((point) => Number(point.median));
    const mean = meanOf(values);
    const sd = sampleStddev(values);
    if (mean !== null && mean > 0 && sd !== null) volatilityPct = (sd / mean) * 100;
  }

  const sourceNames = [...new Set(points.map((point) => point.sourceName).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b),
  );

  return {
    track,
    series,
    latestQuotes,
    latest,
    periods: series.length,
    observationCount: points.length,
    earliestDate: series.length > 0 ? series[0].date : null,
    latestDate: series.length > 0 ? series[series.length - 1].date : null,
    change,
    marketMovement,
    volatilityPct,
    sourceNames,
  };
}

/** Formats a percentage with an explicit sign, e.g. "+12.4%" or "−3.1%". */
export function formatSignedPct(value: number | null | undefined, decimals = 1): string | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const rounded = Number(value.toFixed(decimals));
  if (rounded === 0) return "0%";
  return `${rounded > 0 ? "+" : "−"}${Math.abs(rounded).toFixed(decimals)}%`;
}

/** Formats a plain percentage, e.g. "71.4%". */
export function formatPct(value: number | null | undefined, decimals = 1): string | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  return `${value.toFixed(decimals)}%`;
}
