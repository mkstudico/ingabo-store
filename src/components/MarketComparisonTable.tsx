import Link from "next/link";
import type { MarketComparisonRow, MonthlyComparisonRow } from "@/services/public-service";
import { formatAmount, formatDateOnly } from "@/lib/format";
import { FreshnessBadge } from "./FreshnessBadge";
import { PriceChangeBadge } from "./PriceChangeBadge";

/**
 * Market-level comparison table. Each row is the latest observation for one
 * product × market × channel × unit; previous values come only from the same
 * series and never from a different unit, channel or market.
 */
export function MarketComparisonTable({
  rows,
  caption,
}: {
  rows: MarketComparisonRow[];
  caption?: string;
}) {
  return (
    <div className="table-wrap">
      <table className="data comparison-table">
        {caption ? <caption className="table-caption">{caption}</caption> : null}
        <thead>
          <tr>
            <th>Product</th>
            <th>Market / scope</th>
            <th>Channel</th>
            <th className="num">Latest price</th>
            <th className="num">Previous observation</th>
            <th className="num">Change</th>
            <th>Observed</th>
            <th>Source</th>
            <th>Freshness</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const p = row.latest;
            return (
              <tr key={p.id}>
                <td>
                  <div className="cell-main">
                    <Link href={`/prices?product=${encodeURIComponent(row.productSlug)}`}>{row.productName}</Link>
                  </div>
                  <div className="cell-sub">{row.category || p.kindLabel}</div>
                </td>
                <td>
                  <div className="cell-main">{row.marketName || "—"}</div>
                  <div className="cell-sub">{row.district ?? "Rwanda"}</div>
                </td>
                <td>
                  <span className="badge channel-badge">{row.channelLabel}</span>
                </td>
                <td className="num nowrap">
                  <span className="strong">{p.price.amountFormatted}</span>{" "}
                  <span className="small muted">{p.price.currency}</span>
                  <div className="cell-sub">per {p.price.unit}</div>
                </td>
                <td className="num nowrap">
                  {row.previousAmount ? (
                    <>
                      <span>{formatAmount(row.previousAmount)}</span>{" "}
                      <span className="small muted">{p.price.currency}</span>
                      <div className="cell-sub">{formatDateOnly(row.previousDate)}</div>
                    </>
                  ) : (
                    <span className="muted">No prior observation</span>
                  )}
                </td>
                <td className="num nowrap">
                  <PriceChangeBadge change={row.change} previousDate={row.previousDate ? formatDateOnly(row.previousDate) : null} />
                  <div className="cell-sub">{row.observationCount} approved obs.</div>
                </td>
                <td className="num nowrap">{formatDateOnly(p.observationDate)}</td>
                <td>
                  <div>{p.source.name}</div>
                  {p.sourceUrl ? (
                    <a href={p.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="tiny">
                      Open source ↗
                    </a>
                  ) : null}
                </td>
                <td>
                  <FreshnessBadge freshness={p.freshness} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Calendar month comparisons for observed market series. Month-on-month and
 * year-on-year changes are shown only when the matching calendar month exists
 * in the same series; gaps are never interpolated.
 */
export function MonthlyComparisonTable({ rows }: { rows: MonthlyComparisonRow[] }) {
  return (
    <div className="table-wrap">
      <table className="data comparison-table">
        <caption className="table-caption">
          Latest observed calendar month per series compared with the previous calendar month and the same month one
          year earlier
        </caption>
        <thead>
          <tr>
            <th>Product</th>
            <th>Market / scope</th>
            <th>Channel</th>
            <th>Latest month</th>
            <th className="num">Monthly price</th>
            <th className="num">Month-on-month</th>
            <th className="num">Year-on-year</th>
            <th className="num">Months observed</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.productSlug}-${row.marketSlug}-${row.channel}-${row.unit}`}>
              <td>
                <div className="cell-main">
                  <Link href={`/prices?product=${encodeURIComponent(row.productSlug)}`}>{row.productName}</Link>
                </div>
                <div className="cell-sub">{row.category}</div>
              </td>
              <td>
                <div className="cell-main">{row.marketName || "—"}</div>
                <div className="cell-sub">{row.district ?? "Rwanda"}</div>
              </td>
              <td>
                <span className="badge channel-badge">{row.channelLabel}</span>
              </td>
              <td className="nowrap num">{row.latestMonth}</td>
              <td className="num nowrap">
                <span className="strong">{formatAmount(row.latestAmount)}</span>{" "}
                <span className="small muted">{row.currency}</span>
                <div className="cell-sub">per {row.unit}</div>
              </td>
              <td className="num nowrap">
                {row.previousMonth && row.previousMonthAmount ? (
                  <>
                    <PriceChangeBadge change={row.monthChange} previousDate={row.previousMonth} />
                    <div className="cell-sub">
                      vs {row.previousMonth}: {formatAmount(row.previousMonthAmount)}
                    </div>
                  </>
                ) : (
                  <span className="muted">No prior month recorded</span>
                )}
              </td>
              <td className="num nowrap">
                {row.previousYearMonth && row.previousYearAmount ? (
                  <>
                    <PriceChangeBadge change={row.yearChange} previousDate={row.previousYearMonth} />
                    <div className="cell-sub">
                      vs {row.previousYearMonth}: {formatAmount(row.previousYearAmount)}
                    </div>
                  </>
                ) : (
                  <span className="muted">No prior year recorded</span>
                )}
              </td>
              <td className="num">{row.sampleMonths}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Calendar month-on-month and year-on-year comparisons. A value appears only
 * when the exact prior calendar month was observed in the same series; gaps
 * are never interpolated.
 */
