import Link from "next/link";
import type { Metadata } from "next";
import { EmptyState } from "@/components/EmptyState";
import { MarketComparisonTable, MonthlyComparisonTable } from "@/components/MarketComparisonTable";
import { TrendCard } from "@/components/TrendCard";
import { dbUnavailableBanner, loadPageData } from "@/lib/page-data";
import { formatDateOnly, formatDateTime } from "@/lib/format";
import {
  getAnalyticsOverview,
  getMarketComparison,
  getMonthlyComparisons,
  getTrendSeries,
  type AnalyticsOverview,
  type MarketComparisonRow,
  type MonthlyComparisonRow,
  type TrendSeries,
} from "@/services/public-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Analytics",
  description:
    "Price movements, market comparisons and monthly or yearly comparisons computed from approved observations, with transparent methodology and sample sizes.",
};

export default async function AnalyticsPage() {
  const [overviewRes, trendsRes, monthlyRes, marketRes] = await Promise.all([
    loadPageData<AnalyticsOverview>(() => getAnalyticsOverview()),
    loadPageData<TrendSeries[]>(() =>
      getTrendSeries({ kinds: ["market_observation", "international_benchmark", "official_tariff"], limitSeries: 4, pointsPerSeries: 72 }),
    ),
    loadPageData<MonthlyComparisonRow[]>(() => getMonthlyComparisons({ limit: 30 })),
    loadPageData<MarketComparisonRow[]>(() => getMarketComparison({ limit: 12 })),
  ]);
  const overview = overviewRes.ok ? overviewRes.data : null;
  const trends = trendsRes.ok ? trendsRes.data : [];
  const monthly = monthlyRes.ok ? monthlyRes.data : [];
  const market = marketRes.ok ? marketRes.data : [];
  const unavailable = !overviewRes.ok && overviewRes.unavailable;

  return (
    <div className="container">
      <div className="page-head">
        <span className="eyebrow">Analytics · computed only from approved observations</span>
        <h1 style={{ marginTop: 10 }}>Price analytics</h1>
        <p className="lede">
          Historical charts, price movements, market comparisons and month-on-month or year-on-year changes. Every
          calculation below uses the same homogeneous series and states its sample size; nothing is estimated,
          interpolated or seasonally adjusted.
        </p>
      </div>

      {unavailable ? dbUnavailableBanner() : null}
      {!unavailable && !overviewRes.ok ? (
        <div className="banner banner-warning" role="status">
          Analytics data is temporarily unavailable. Please retry shortly.
        </div>
      ) : null}

      {overview ? (
        <section className="section section-tight" aria-labelledby="sample-heading">
          <div className="section-head">
            <div>
              <span className="eyebrow">Sample & coverage</span>
              <h2 id="sample-heading" style={{ marginTop: 6 }}>
                What the figures are based on
              </h2>
              <p>
                Snapshot generated {formatDateTime(new Date())} (Africa/Kigali) from approved records only. Pending,
                rejected and quarantined records are excluded from every count and calculation.
              </p>
            </div>
          </div>
          <div className="kpi-grid">
            <div className="kpi">
              <div className="kpi-label">Approved observations</div>
              <div className="kpi-value num">{overview.approvedObservations.toLocaleString("en-GB")}</div>
              <div className="kpi-note">{overview.marketObservations.toLocaleString("en-GB")} market observations</div>
            </div>
            <div className="kpi">
              <div className="kpi-label">Products with data</div>
              <div className="kpi-value num">{overview.productsWithData}</div>
              <div className="kpi-note">of the tracked catalogue</div>
            </div>
            <div className="kpi">
              <div className="kpi-label">Markets with data</div>
              <div className="kpi-value num">{overview.marketsWithData}</div>
              <div className="kpi-note">{overview.sourcesWithApproved} source(s) contributing</div>
            </div>
            <div className="kpi">
              <div className="kpi-label">Observation window</div>
              <div className="kpi-value kpi-value-sm num">
                {overview.earliestObservationDate ? formatDateOnly(overview.earliestObservationDate) : "—"} →{" "}
                {overview.latestObservationDate ? formatDateOnly(overview.latestObservationDate) : "—"}
              </div>
              <div className="kpi-note">original source dates, not retrieval dates</div>
            </div>
          </div>

          <div className="two-col">
            <div className="card">
              <div className="card-head">
                <h3>Observations by category</h3>
              </div>
              <div className="table-wrap table-wrap-flat">
                <table className="data data-compact">
                  <thead>
                    <tr>
                      <th scope="col">Category</th>
                      <th scope="col" className="num">Products</th>
                      <th scope="col" className="num">Approved observations</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.byCategory.length > 0 ? (
                      overview.byCategory.map((row) => (
                        <tr key={row.category}>
                          <td>{row.category}</td>
                          <td className="num">{row.products}</td>
                          <td className="num">{row.observations.toLocaleString("en-GB")}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={3} className="muted">
                          No approved observations yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="card">
              <div className="card-head">
                <h3>Observations by channel</h3>
              </div>
              <div className="table-wrap table-wrap-flat">
                <table className="data data-compact">
                  <thead>
                    <tr>
                      <th scope="col">Channel</th>
                      <th scope="col" className="num">Approved observations</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.byChannel.length > 0 ? (
                      overview.byChannel.map((row) => (
                        <tr key={row.channel}>
                          <td>{row.label}</td>
                          <td className="num">{row.observations.toLocaleString("en-GB")}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={2} className="muted">
                          No approved observations yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      <section className="section" aria-labelledby="trends-heading">
        <div className="section-head">
          <div>
            <span className="eyebrow">Historical charts</span>
            <h2 id="trends-heading" style={{ marginTop: 6 }}>
              Price movements over time
            </h2>
            <p>
              The series with the most approved observations are charted below. Each chart states its number of
              observations, start and end dates, source, unit and the exact change between the two latest
              observations.
            </p>
          </div>
        </div>
        {trends.length > 0 ? (
          <div className="trend-grid trend-grid-wide">
            {trends.map((series) => (
              <TrendCard key={series.key} series={series} />
            ))}
          </div>
        ) : (
          <EmptyState title="Not enough history to chart yet">
            Charts require at least two approved observations in the same series (same product, market scope,
            channel, unit, currency and kind). Single observations are never expanded into a trend.
          </EmptyState>
        )}
      </section>

      <section className="section" aria-labelledby="monthly-heading">
        <div className="section-head">
          <div>
            <span className="eyebrow">Monthly &amp; yearly comparisons</span>
            <h2 id="monthly-heading" style={{ marginTop: 6 }}>
              Month-on-month and year-on-year changes
            </h2>
            <p>
              For each observed market series, the latest calendar month is compared with the immediately preceding
              calendar month and with the same month one year earlier. A comparison is shown only when that exact
              month was observed; missing months are never interpolated.
            </p>
          </div>
        </div>
        {monthly.length > 0 ? (
          <MonthlyComparisonTable rows={monthly} />
        ) : monthlyRes.ok ? (
          <EmptyState title="No monthly market series available yet">
            Monthly comparisons need approved market observations for the same product, market, channel and unit.
            International benchmark months are indexed separately and do not appear in this market table.
          </EmptyState>
        ) : null}
      </section>

      <section className="section" aria-labelledby="market-comparison-heading">
        <div className="section-head">
          <div>
            <span className="eyebrow">Market comparisons</span>
            <h2 id="market-comparison-heading" style={{ marginTop: 6 }}>
              Latest observation by market
            </h2>
            <p>
              Rows compare only within the same product, market, channel and unit. To compare two markets, read
              across rows with the same product and unit — no cross-market difference is computed automatically.
            </p>
          </div>
          <Link href="/prices" className="btn btn-ghost btn-sm">
            All prices →
          </Link>
        </div>
        {market.length > 0 ? (
          <MarketComparisonTable rows={market} />
        ) : marketRes.ok ? (
          <EmptyState title="No approved market observations yet">
            Market-level comparisons appear once approved market observations are available from authorised Rwandan
            sources.
          </EmptyState>
        ) : null}
      </section>

      <section className="section" aria-labelledby="methodology-heading">
        <div className="section-head">
          <div>
            <span className="eyebrow">Transparent methodology</span>
            <h2 id="methodology-heading" style={{ marginTop: 6 }}>
              How these analytics are calculated
            </h2>
          </div>
        </div>
        <div className="method-grid">
          <div className="method-card">
            <h3>Series definition</h3>
            <p className="small muted">
              A series is the exact combination of product, market (or national/international scope), channel, unit,
              currency, record type and source. Values from different series are never averaged or combined.
            </p>
          </div>
          <div className="method-card">
            <h3>Price movements</h3>
            <p className="small muted">
              A movement is the difference and percentage change between two observations in the same series,
              calculated with exact decimal arithmetic. If the earlier value is missing or zero, no percentage is
              shown.
            </p>
          </div>
          <div className="method-card">
            <h3>Monthly &amp; yearly comparisons</h3>
            <p className="small muted">
              “Month-on-month” compares the latest observed calendar month with the previous calendar month in the
              same series. “Year-on-year” compares it with the same month one year earlier. If either month is
              absent, the comparison is left blank.
            </p>
          </div>
          <div className="method-card">
            <h3>Sample sizes</h3>
            <p className="small muted">
              Sample counts come from approved records only. Charts state the number of observations plotted; the
              monthly table states how many months have been observed in each series. Small samples are shown as-is
              and are not smoothed.
            </p>
          </div>
          <div className="method-card">
            <h3>Freshness vs correctness</h3>
            <p className="small muted">
              Approval means a record passed validation and, where required, human review. Freshness is shown
              separately: an approved observation can be old. Old observations keep their original dates and are
              never relabelled as current prices.
            </p>
          </div>
          <div className="method-card">
            <h3>Known limitations</h3>
            <p className="small muted">
              Coverage depends on authorised sources and may vary by market, product and channel. Observations are
              not seasonally or inflation-adjusted. International benchmarks are in USD and are not converted to
              RWF. Nothing here is official statistical advice.
            </p>
          </div>
        </div>
        <p className="tiny muted" style={{ marginTop: 14 }}>
          Need the underlying rows? Use the <Link href="/sources#api">public API</Link> or download filtered
          observations from the <Link href="/prices">market prices</Link> page.
        </p>
      </section>
    </div>
  );
}
