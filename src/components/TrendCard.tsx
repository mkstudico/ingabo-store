import Link from "next/link";
import type { TrendSeries } from "@/services/public-service";
import { computeChange, changeSymbol } from "@/lib/change";
import { formatAmount, formatDateOnly, formatDateTime } from "@/lib/format";
import { Sparkline } from "./Sparkline";

/**
 * A single homogeneous historical series: one product, market scope, channel,
 * unit, currency and kind. Displays the exact latest value, the observed change
 * from the prior observation, the observation window and source provenance.
 */
export function TrendCard({ series }: { series: TrendSeries }) {
  const first = series.points[0];
  const latest = series.latest;
  const change = series.change ?? computeChange(series.previous?.amount, latest.amount);
  const tone = change?.direction === "up" ? "up" : change?.direction === "down" ? "down" : "neutral";
  const scope =
    series.kind === "international_benchmark"
      ? "International benchmark"
      : series.kind === "statistical_series"
        ? "Rwanda - national statistics"
        : series.kind === "official_tariff"
          ? "Rwanda - regulated tariff"
          : series.marketName
            ? `${series.marketName}${series.district ? ` - ${series.district}` : ""}`
            : "Rwanda";
  const href = `/prices?product=${encodeURIComponent(series.productSlug)}${
    series.marketSlug ? `&market=${encodeURIComponent(series.marketSlug)}` : ""
  }${series.kind === "international_benchmark" ? "&kind=international_benchmark" : ""}`;

  return (
    <article className="trend-card">
      <div className="trend-card-head">
        <div>
          <h3>
            <Link href={href}>{series.productName}</Link>
          </h3>
          <div className="trend-sub">
            {scope} · {series.channelLabel} · {series.kindLabel}
          </div>
        </div>
        {change ? (
          <span className={`change change-${tone}`} title="Change between the two most recent observations in this series">
            {changeSymbol(change.direction)} {change.percentRounded !== null ? `${Math.abs(Number(change.percentRounded)).toFixed(1)}%` : change.absolute}
          </span>
        ) : (
          <span className="change change-na">—</span>
        )}
      </div>

      <div className="trend-value-row">
        <div className="trend-value">
          <span>{formatAmount(latest.amount)}</span>
          <span className="trend-unit">
            {" "}
            {series.currency} / {series.unit}
          </span>
        </div>
        <div className="tiny muted">Latest observation {formatDateOnly(latest.date)}</div>
      </div>

      <Sparkline points={series.points} label={`${series.productName} - ${scope} - ${series.channelLabel}`} />

      <dl className="trend-facts">
        <div>
          <dt>Observations charted</dt>
          <dd className="num">{series.points.length}</dd>
        </div>
        <div>
          <dt>Observation window</dt>
          <dd className="num">
            {formatDateOnly(first.date)} to {formatDateOnly(latest.date)}
          </dd>
        </div>
        <div>
          <dt>Source</dt>
          <dd>{series.sourceName}</dd>
        </div>
        <div>
          <dt>Last retrieved</dt>
          <dd className="num">{formatDateTime(latest.retrievedAt)}</dd>
        </div>
      </dl>
      {series.previous ? (
        <p className="tiny muted" style={{ marginTop: 8 }}>
          Compared with {formatDateOnly(series.previous.date)} ({formatAmount(series.previous.amount)} {series.currency}/
          {series.unit}). Absolute change {change ? `${change.direction === "down" ? "-" : change.direction === "up" ? "+" : ""}${change.absolute}` : "not computable"}.
          Historical observations are not presented as current prices.
        </p>
      ) : null}
    </article>
  );
}
