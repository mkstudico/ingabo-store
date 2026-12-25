"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  formatSignedPct,
  formatPct,
  type CommodityAnalytics,
  type DistributionStats,
  type SeriesPoint,
} from "@/lib/commodity-analytics";
import {
  DEFAULT_CURRENCY,
  DISPLAY_CURRENCIES,
  convertAmount,
  currencyDecimals,
  formatBoardPrice,
  formatFxRate,
  formatNumberGrouped,
  fxReferenceCurrency,
  type CurrencyMeta,
  type FxQuote,
} from "@/lib/fx";

const CURRENCY_STORAGE_KEY = "ingabo:currency";
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function shortDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${MONTHS_SHORT[m - 1]} ${y}`;
}

function compactNumber(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 100_000) return `${Math.round(value / 1000)}k`;
  if (abs >= 1000) return formatNumberGrouped(value, 0);
  if (abs >= 100) return formatNumberGrouped(value, 0);
  return formatNumberGrouped(value, 2);
}

type Props = {
  slug: string;
  name: string;
  unit: string;
  sourceCurrency: string;
  fx: FxQuote;
  analytics: CommodityAnalytics;
  latest: DistributionStats | null;
};

export function CommodityInsights({ slug, name, unit, sourceCurrency, fx, analytics, latest }: Props) {
  const [currency, setCurrency] = useState<string>(DEFAULT_CURRENCY);
  const [fxState, setFxState] = useState<FxQuote>(fx);
  const [activeIndex, setActiveIndex] = useState<number>(() => Math.max(0, analytics.series.length - 1));
  const refreshingRef = useRef(false);
  const selectId = `${useId().replace(/:/g, "")}-currency`;

  useEffect(() => {
    setFxState(fx);
  }, [fx]);

  const refreshRates = useCallback(async () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    try {
      const response = await fetch("/api/v1/fx", { cache: "no-store", headers: { Accept: "application/json" } });
      if (!response.ok) return;
      const payload = (await response.json()) as { success?: boolean; data?: FxQuote };
      if (payload.success && payload.data?.rwfPerUnit) setFxState(payload.data);
    } catch {
      // Keep the server-provided quote; never invent a rate.
    } finally {
      refreshingRef.current = false;
    }
  }, []);

  useEffect(() => {
    void refreshRates();
  }, [refreshRates]);

  /* Restore the currency chosen on the price board (or on another commodity page). */
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(CURRENCY_STORAGE_KEY);
      if (saved && saved !== currency && fxState.currencies.some((option) => option.code === saved)) {
        setCurrency(saved);
      }
    } catch {
      // Storage may be unavailable in private mode; RWF remains the default.
    }
  }, [fxState.currencies, currency]);

  // Keep the header currency badge in sync if another component changes currency.
  useEffect(() => {
    const onCurrency = (event: Event) => {
      const code = (event as CustomEvent<string>).detail;
      if (code && code !== currency && fxState.currencies.some((option) => option.code === code)) {
        setCurrency(code);
      }
    };
    window.addEventListener("ingabo:currency", onCurrency);
    return () => window.removeEventListener("ingabo:currency", onCurrency);
  }, [currency, fxState.currencies]);

  const currencies = fxState.currencies.length > 0 ? fxState.currencies : DISPLAY_CURRENCIES;
  const activeCurrency = currencies.some((option) => option.code === currency) ? currency : DEFAULT_CURRENCY;

  const canConvert =
    activeCurrency === sourceCurrency || convertAmount("1", sourceCurrency, activeCurrency, fxState) !== null;
  const displayCurrency = canConvert ? activeCurrency : sourceCurrency;
  const decimals = currencyDecimals(displayCurrency);

  const toDisplay = useCallback(
    (amount: string): number => {
      const converted = convertAmount(amount, sourceCurrency, displayCurrency, fxState);
      return converted === null ? Number(amount) : converted;
    },
    [displayCurrency, fxState, sourceCurrency],
  );

  const fmtSingle = useCallback(
    (amount: string): string => {
      if (canConvert) {
        const formatted = formatBoardPrice(amount, amount, sourceCurrency, activeCurrency, fxState);
        return `${formatted.low} ${formatted.currency}`;
      }
      return `${formatNumberGrouped(Number(amount), decimals)} ${displayCurrency}`;
    },
    [activeCurrency, canConvert, decimals, displayCurrency, fxState, sourceCurrency],
  );

  const fmtRange = useCallback(
    (low: string, high: string): string => {
      if (canConvert) {
        const formatted = formatBoardPrice(low, high, sourceCurrency, activeCurrency, fxState);
        return formatted.isRange
          ? `${formatted.low} – ${formatted.high} ${formatted.currency}`
          : `${formatted.low} ${formatted.currency}`;
      }
      return `${formatNumberGrouped(Number(low), decimals)} – ${formatNumberGrouped(Number(high), decimals)} ${displayCurrency}`;
    },
    [activeCurrency, canConvert, decimals, displayCurrency, fxState, sourceCurrency],
  );

  const displayReference = fxReferenceCurrency(activeCurrency, currencies);
  const rateLine =
    canConvert && activeCurrency !== sourceCurrency
      ? sourceCurrency === "RWF"
        ? formatFxRate(activeCurrency, fxState)
        : activeCurrency === "RWF"
          ? formatFxRate(sourceCurrency, fxState)
          : (formatFxRate(displayReference, fxState) ?? formatFxRate(sourceCurrency, fxState))
      : null;

  const hasSeries = analytics.series.length > 0;
  const activePoint: SeriesPoint | null = hasSeries
    ? analytics.series[Math.min(Math.max(activeIndex, 0), analytics.series.length - 1)]
    : null;

  const insight = useMemo(() => {
    if (!latest) return null;
    const latestDate = analytics.latestDate ? shortDate(analytics.latestDate) : "";
    if (analytics.track === "series") {
      const changePct = formatSignedPct(analytics.change?.percent);
      const fromDate = analytics.change ? shortDate(analytics.change.fromDate) : "";
      const toDate = analytics.change ? shortDate(analytics.change.toDate) : "";
      const parts = [
        `The latest approved ${name.toLowerCase()} benchmark is ${fmtSingle(latest.median)} per ${unit}`,
        latestDate ? ` (${latestDate})` : "",
        analytics.change && changePct
          ? `, ${analytics.change.direction === "flat" ? "unchanged" : `${analytics.change.direction === "up" ? "up" : "down"} ${changePct.replace(/^[+−]/, "")}`} versus ${fromDate}`
          : "",
        `. Across ${analytics.periods} recorded ${analytics.periods === 1 ? "period" : "periods"} from ${analytics.earliestDate ? shortDate(analytics.earliestDate) : ""} to ${analytics.latestDate ? shortDate(analytics.latestDate) : ""},`,
        analytics.volatilityPct !== null
          ? ` month-to-month variation (coefficient of variation) was ${formatPct(analytics.volatilityPct)}.`
          : " there is not yet enough history to measure volatility.",
      ];
      return parts.join("");
    }
    const spread = formatPct(latest.spreadPct);
    const parts = [
      `Across ${latest.count} ${latest.count === 1 ? "market" : "markets"}, the latest approved ${name.toLowerCase()} quotes range from ${fmtRange(latest.low, latest.high)} per ${unit}`,
      spread ? ` — a ${spread} spread between the lowest and highest market` : "",
      `. The median market price is ${fmtSingle(latest.median)} per ${unit}.`,
    ];
    if (analytics.marketMovement) {
      const m = analytics.marketMovement;
      const medianPct = formatSignedPct(m.medianChangePct);
      parts.push(
        ` Between ${shortDate(analytics.change?.fromDate ?? analytics.series[0].date)} and ${shortDate(analytics.change?.toDate ?? analytics.latestDate ?? "")}, ${m.matchedMarkets} ${m.matchedMarkets === 1 ? "market" : "markets"} reported both periods: ${m.rising} rose, ${m.falling} fell, ${m.flat} were unchanged${medianPct ? ` (median market change ${medianPct})` : ""}.`,
      );
    }
    if (analytics.periods >= 2) {
      parts.push(
        ` Markets are observed on different dates (${shortDate(analytics.series[0].date)} – ${shortDate(analytics.latestDate ?? "")}); treat period comparisons as directional rather than a matched index.`,
      );
    }
    return parts.join("");
  }, [analytics, fmtRange, fmtSingle, latest, name, unit]);

  /* Chart geometry (computed in display currency so the y-axis matches the labels). */
  const chart = useMemo(() => {
    const W = 760;
    const H = 288;
    const left = 62;
    const right = 18;
    const top = 22;
    const bottom = 36;
    const plotW = W - left - right;
    const plotH = H - top - bottom;
    const points = analytics.series.map((point) => ({
      ...point,
      lowV: toDisplay(point.low),
      highV: toDisplay(point.high),
      medianV: toDisplay(point.median),
      x: 0,
      yLow: 0,
      yHigh: 0,
      yMedian: 0,
    }));
    const n = points.length;
    if (n === 0) return null;
    points.forEach((point, index) => {
      point.x = n === 1 ? left + plotW / 2 : left + (index / (n - 1)) * plotW;
    });

    const values: number[] = [];
    for (const point of points) {
      if (analytics.track === "series") values.push(point.medianV);
      else values.push(point.lowV, point.highV);
    }
    let minV = Math.min(...values);
    let maxV = Math.max(...values);
    if (!Number.isFinite(minV) || !Number.isFinite(maxV)) {
      minV = 0;
      maxV = 1;
    }
    if (minV === maxV) {
      const pad = minV === 0 ? 1 : Math.abs(minV) * 0.08;
      minV -= pad;
      maxV += pad;
    } else {
      const pad = (maxV - minV) * 0.12;
      minV = Math.max(0, minV - pad);
      maxV += pad;
    }
    const y = (value: number) => top + (1 - (value - minV) / (maxV - minV)) * plotH;
    points.forEach((point) => {
      point.yLow = y(point.lowV);
      point.yHigh = y(point.highV);
      point.yMedian = y(point.medianV);
    });

    const ticks = [0, 0.25, 0.5, 0.75, 1].map((fraction) => {
      const value = maxV - (maxV - minV) * fraction;
      return { value, y: top + plotH * fraction };
    });

    const labelIndexes = new Set<number>();
    if (n <= 6) {
      for (let i = 0; i < n; i += 1) labelIndexes.add(i);
    } else {
      labelIndexes.add(0);
      labelIndexes.add(Math.round((n - 1) / 2));
      labelIndexes.add(n - 1);
      labelIndexes.add(Math.round((n - 1) / 3));
      labelIndexes.add(Math.round(((n - 1) * 2) / 3));
    }

    const linePath =
      analytics.track === "series"
        ? points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.yMedian.toFixed(2)}`).join(" ")
        : null;
    const areaPath =
      analytics.track === "series"
        ? `${linePath} L ${points[n - 1].x.toFixed(2)} ${(top + plotH).toFixed(2)} L ${points[0].x.toFixed(2)} ${(top + plotH).toFixed(2)} Z`
        : null;
    const medianLinePath =
      analytics.track === "cross-section" && n > 1
        ? points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.yMedian.toFixed(2)}`).join(" ")
        : null;

    return { W, H, left, right, top, bottom, plotW, plotH, points, ticks, labelIndexes, linePath, areaPath, medianLinePath };
  }, [analytics.series, analytics.track, toDisplay]);

  function changeCurrency(code: string) {
    setCurrency(code);
    try {
      window.localStorage.setItem(CURRENCY_STORAGE_KEY, code);
      window.dispatchEvent(new CustomEvent("ingabo:currency", { detail: code }));
    } catch {
      // Storage/events may fail in private mode; the visit still uses the choice.
    }
  }

  function onChartPointer(event: React.PointerEvent<SVGSVGElement>) {
    if (!chart) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || chart.points.length === 0) return;
    const svgX = ((event.clientX - rect.left) / rect.width) * chart.W;
    let nearest = 0;
    let best = Number.POSITIVE_INFINITY;
    chart.points.forEach((point, index) => {
      const distance = Math.abs(point.x - svgX);
      if (distance < best) {
        best = distance;
        nearest = index;
      }
    });
    setActiveIndex(nearest);
  }

  const chartLabel = analytics.track === "series"
    ? `${name} price history: ${analytics.periods} periods from ${analytics.earliestDate ? shortDate(analytics.earliestDate) : "—"} to ${analytics.latestDate ? shortDate(analytics.latestDate) : "—"}, latest ${fmtSingle(latest?.median ?? "0")} per ${unit}.`
    : `${name} market price range by period: ${analytics.periods} ${analytics.periods === 1 ? "period" : "periods"} from ${analytics.earliestDate ? shortDate(analytics.earliestDate) : "—"} to ${analytics.latestDate ? shortDate(analytics.latestDate) : "—"}; latest range ${latest ? fmtRange(latest.low, latest.high) : "—"} per ${unit}.`;

  return (
    <div className="commodity-insights">
      {analytics.observationCount === 0 || !latest ? (
        <div className="banner banner-warning" role="status">
          <span>
            <strong>No approved observations yet.</strong> This commodity is tracked, but no approved price history is
            available to analyse. Nothing is estimated or filled in.
          </span>
        </div>
      ) : (
        <>
          <section className="ci-card ci-snapshot" aria-label="Price snapshot">
            <div className="ci-snapshot-main">
              <p className="ci-eyebrow">Latest approved snapshot</p>
              <p className="ci-big-price">{fmtRange(latest.low, latest.high)}</p>
              <p className="ci-unit">
                per {unit}
                {analytics.latestDate ? ` · observed ${shortDate(analytics.latestDate)}` : ""}
              </p>
              {canConvert && activeCurrency !== sourceCurrency ? (
                <p className="ci-converted-note">
                  Converted with live rates{rateLine ? ` (${rateLine})` : ""}. Source prices are published in{" "}
                  {sourceCurrency}.
                </p>
              ) : null}
              {!canConvert ? (
                <p className="ci-converted-note">
                  A live {activeCurrency} rate is unavailable, so prices are shown honestly in {sourceCurrency}.
                </p>
              ) : null}
            </div>
            <div className="ci-currency">
              <label className="currency-field" htmlFor={selectId}>
                <span className="currency-label">Display currency</span>
                <select
                  id={selectId}
                  className="sort-select currency-select"
                  value={activeCurrency}
                  onChange={(event) => changeCurrency(event.target.value)}
                >
                  {currencies.map((option: CurrencyMeta) => (
                    <option key={option.code} value={option.code}>
                      {option.code} · {option.name}
                    </option>
                  ))}
                </select>
              </label>
              {rateLine ? <p className="ci-rate">{rateLine}</p> : null}
            </div>
          </section>

          {insight ? (
            <section className="ci-insight" aria-label="Market insight">
              <span className="ci-eyebrow">What the data says</span>
              <p>{insight}</p>
            </section>
          ) : null}

          <section className="ci-stats" aria-label="Price statistics">
            <div className="ci-stat">
              <span className="ci-stat-label">Lowest market</span>
              <strong>{fmtSingle(latest.low)}</strong>
            </div>
            <div className="ci-stat">
              <span className="ci-stat-label">Median</span>
              <strong>{fmtSingle(latest.median)}</strong>
            </div>
            <div className="ci-stat">
              <span className="ci-stat-label">Mean</span>
              <strong>{fmtSingle(latest.mean)}</strong>
            </div>
            <div className="ci-stat">
              <span className="ci-stat-label">Highest market</span>
              <strong>{fmtSingle(latest.high)}</strong>
            </div>
            <div className="ci-stat">
              <span className="ci-stat-label">Price spread</span>
              <strong>{formatPct(latest.spreadPct) ?? "—"}</strong>
              <span className="ci-stat-sub">high vs low</span>
            </div>
            <div className="ci-stat">
              <span className="ci-stat-label">Std. deviation</span>
              <strong>{latest.stddev ? fmtSingle(latest.stddev) : "—"}</strong>
              <span className="ci-stat-sub">sample, n={latest.count}</span>
            </div>
            {analytics.change ? (
              <div className="ci-stat">
                <span className="ci-stat-label">
                  {analytics.track === "series" ? "Change over period" : "Median change"}
                </span>
                <strong className={`ci-change is-${analytics.change.direction}`}>
                  {analytics.change.direction === "up" ? "▲ " : analytics.change.direction === "down" ? "▼ " : "• "}
                  {formatSignedPct(analytics.change.percent) ?? "—"}
                </strong>
                <span className="ci-stat-sub">
                  {shortDate(analytics.change.fromDate)} → {shortDate(analytics.change.toDate)}
                </span>
              </div>
            ) : null}
            {analytics.volatilityPct !== null ? (
              <div className="ci-stat">
                <span className="ci-stat-label">Volatility (CV)</span>
                <strong>{formatPct(analytics.volatilityPct)}</strong>
                <span className="ci-stat-sub">{analytics.periods} periods</span>
              </div>
            ) : null}
          </section>

          <section className="ci-card ci-chart-card" aria-label="Price chart">
            <header className="ci-card-head">
              <div>
                <h2>{analytics.track === "series" ? "Price history" : "Market range by period"}</h2>
                <p className="ci-card-sub">
                  {analytics.track === "series"
                    ? `Monthly approved benchmark values in ${displayCurrency} per ${unit}.`
                    : `Low–high range of approved market quotes in ${displayCurrency} per ${unit}; the dot marks the median.`}
                </p>
              </div>
              <span className="ci-badge">
                {analytics.observationCount} approved {analytics.observationCount === 1 ? "observation" : "observations"}
              </span>
            </header>

            {chart ? (
              <div className="ci-chart-wrap">
                <svg
                  className="ci-chart"
                  viewBox={`0 0 ${chart.W} ${chart.H}`}
                  role="img"
                  aria-label={chartLabel}
                  onPointerMove={onChartPointer}
                  onPointerDown={onChartPointer}
                >
                  <defs>
                    <linearGradient id={`area-${slug}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--forest)" stopOpacity="0.18" />
                      <stop offset="100%" stopColor="var(--forest)" stopOpacity="0.01" />
                    </linearGradient>
                  </defs>
                  {chart.ticks.map((tick, index) => (
                    <g key={index}>
                      <line
                        x1={chart.left}
                        x2={chart.left + chart.plotW}
                        y1={tick.y}
                        y2={tick.y}
                        stroke="var(--line)"
                        strokeWidth="1"
                      />
                      <text
                        x={chart.left - 8}
                        y={tick.y + 4}
                        textAnchor="end"
                        fontSize="11"
                        fill="var(--faint)"
                      >
                        {compactNumber(tick.value)}
                      </text>
                    </g>
                  ))}

                  {analytics.track === "series" && chart.areaPath ? (
                    <path d={chart.areaPath} fill={`url(#area-${slug})`} />
                  ) : null}
                  {chart.medianLinePath ? (
                    <path
                      d={chart.medianLinePath}
                      fill="none"
                      stroke="var(--forest)"
                      strokeWidth="2"
                      strokeDasharray="4 4"
                      opacity="0.55"
                    />
                  ) : null}
                  {chart.linePath ? (
                    <path
                      d={chart.linePath}
                      fill="none"
                      stroke="var(--forest)"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ) : null}

                  {analytics.track === "cross-section"
                    ? chart.points.map((point, index) => (
                        <g key={point.date}>
                          <line
                            x1={point.x}
                            x2={point.x}
                            y1={point.yHigh}
                            y2={point.yLow}
                            stroke={index === activeIndex ? "var(--forest)" : "var(--forest-line)"}
                            strokeWidth={index === activeIndex ? 14 : 10}
                            strokeLinecap="round"
                          />
                          <circle
                            cx={point.x}
                            cy={point.yMedian}
                            r={index === activeIndex ? 6 : 4.5}
                            fill={index === activeIndex ? "var(--gold)" : "var(--forest)"}
                            stroke="#fff"
                            strokeWidth="1.5"
                          />
                        </g>
                      ))
                    : chart.points.map((point, index) => (
                        <g key={point.date}>
                          {index === activeIndex ? (
                            <line
                              x1={point.x}
                              x2={point.x}
                              y1={chart.top}
                              y2={chart.top + chart.plotH}
                              stroke="var(--forest-line)"
                              strokeWidth="1"
                              strokeDasharray="3 3"
                            />
                          ) : null}
                          <circle
                            cx={point.x}
                            cy={point.yMedian}
                            r={index === activeIndex || index === chart.points.length - 1 ? 5 : 3.2}
                            fill={index === activeIndex ? "var(--gold)" : "var(--forest)"}
                            stroke="#fff"
                            strokeWidth="1.4"
                          />
                        </g>
                      ))}

                  {[...chart.labelIndexes].sort((a, b) => a - b).map((index) => {
                    const point = chart.points[index];
                    if (!point) return null;
                    return (
                      <text
                        key={point.date}
                        x={point.x}
                        y={chart.H - 10}
                        textAnchor={index === 0 && chart.points.length > 1 ? "start" : index === chart.points.length - 1 && chart.points.length > 1 ? "end" : "middle"}
                        fontSize="11"
                        fill="var(--faint)"
                      >
                        {shortDate(point.date)}
                      </text>
                    );
                  })}
                </svg>

                {activePoint ? (
                  <>
                    <div className="ci-chart-readout" aria-live="polite">
                      <span className="ci-readout-date">{shortDate(activePoint.date)}</span>
                      <span>
                        <strong>{fmtRange(activePoint.low, activePoint.high)}</strong> range
                      </span>
                      <span>
                        median <strong>{fmtSingle(activePoint.median)}</strong>
                      </span>
                      <span>
                        mean <strong>{fmtSingle(activePoint.mean)}</strong>
                      </span>
                      <span>
                        {activePoint.count} {activePoint.count === 1 ? "quote" : "quotes"}
                        {activePoint.marketCount > 0 ? ` · ${activePoint.marketCount} markets` : ""}
                      </span>
                    </div>
                    <div className="ci-period-pills" role="group" aria-label="Select period">
                      {analytics.series.map((point, index) => (
                        <button
                          key={point.date}
                          type="button"
                          className={`ci-period-pill${index === activeIndex ? " is-active" : ""}`}
                          aria-pressed={index === activeIndex}
                          onClick={() => setActiveIndex(index)}
                        >
                          {shortDate(point.date)}
                        </button>
                      ))}
                    </div>
                  </>
                ) : null}
              </div>
            ) : null}

            <details className="ci-data-details">
              <summary>View chart data table</summary>
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">Period</th>
                      <th scope="col">Low</th>
                      <th scope="col">Median</th>
                      <th scope="col">Mean</th>
                      <th scope="col">High</th>
                      <th scope="col">Quotes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.series.map((point) => (
                      <tr key={point.date}>
                        <th scope="row">{shortDate(point.date)}</th>
                        <td>{fmtSingle(point.low)}</td>
                        <td>{fmtSingle(point.median)}</td>
                        <td>{fmtSingle(point.mean)}</td>
                        <td>{fmtSingle(point.high)}</td>
                        <td>{point.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </section>

          <section className="ci-card" aria-label="Latest quotes by market">
            <header className="ci-card-head">
              <div>
                <h2>{analytics.track === "series" ? "Latest benchmark series" : "Latest quote by market"}</h2>
                <p className="ci-card-sub">
                  {analytics.track === "series"
                    ? "The most recent approved value for this benchmark series."
                    : "Each market's latest approved observation (one quote per market)."}
                </p>
              </div>
              <span className="ci-badge">{analytics.latestQuotes.length} rows</span>
            </header>
            <div className="table-scroll ci-quotes-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    {analytics.track === "series" ? null : <th scope="col">#</th>}
                    <th scope="col">{analytics.track === "series" ? "Series" : "Market"}</th>
                    <th scope="col">Price / {unit}</th>
                    <th scope="col">Observed</th>
                    <th scope="col">Source</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.latestQuotes.map((quote, index) => (
                    <tr key={`${quote.marketKey}-${quote.date}`}>
                      {analytics.track === "series" ? null : <td>{index + 1}</td>}
                      <th scope="row">{quote.marketName ?? "Benchmark series"}</th>
                      <td>{fmtSingle(quote.price)}</td>
                      <td>{shortDate(quote.date)}</td>
                      <td>{quote.sourceName}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
