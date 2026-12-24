import type { PublicPrice } from "@/services/public-service";
import { formatDateOnly, formatDateTime } from "@/lib/format";
import { FreshnessBadge } from "./FreshnessBadge";

function scopeLabel(p: PublicPrice): string {
  if (p.market) {
    return [p.market.name, p.market.district, p.market.province].filter(Boolean).join(", ");
  }
  if (p.kind === "international_benchmark") return "International benchmark";
  if (p.kind === "official_tariff") return "Rwanda · regulated tariff";
  if (p.kind === "statistical_series") return "Rwanda · national statistics";
  return "Rwanda";
}

/**
 * Tabular view of approved prices. Shows observation date separately from
 * tariff effective dates and server retrieval time (hover for timestamps).
 */
export function PriceTable({ prices, showKind = false }: { prices: PublicPrice[]; showKind?: boolean }) {
  return (
    <div className="table-wrap">
      <table className="data">
        <caption className="sr-only">Approved price observations with source, unit and date</caption>
        <thead>
          <tr>
            <th scope="col">Product</th>
            <th scope="col">Market / scope</th>
            <th scope="col">Channel</th>
            <th scope="col" className="num">Price</th>
            <th scope="col">Unit</th>
            <th scope="col">Observed / effective</th>
            <th scope="col">Source</th>
            <th scope="col">Freshness</th>
          </tr>
        </thead>
        <tbody>
          {prices.map((p) => {
            const isTariff = p.kind === "official_tariff";
            const observedDate = isTariff ? p.effectiveFrom ?? p.observationDate : p.observationDate;
            return (
              <tr key={p.id}>
                <td>
                  <div className="cell-main">{p.product?.name ?? "—"}</div>
                  <div className="cell-sub">{showKind ? p.kindLabel : p.product?.category ?? p.kindLabel}</div>
                  {p.variety || p.grade ? (
                    <div className="cell-sub">{[p.variety, p.grade].filter(Boolean).join(" · ")}</div>
                  ) : null}
                </td>
                <td>
                  <div className="cell-main" style={{ fontWeight: 550 }}>
                    {scopeLabel(p)}
                  </div>
                  {p.market ? (
                    <div className="cell-sub">{p.market.province ?? ""}</div>
                  ) : p.kind === "international_benchmark" ? (
                    <div className="cell-sub">Not a domestic market price</div>
                  ) : null}
                </td>
                <td>
                  <span className="badge channel-badge">{p.channelLabel}</span>
                </td>
                <td className="num">
                  <span className="strong">{p.price.amountFormatted}</span>{" "}
                  <span className="small muted">{p.price.currency}</span>
                </td>
                <td>per {p.price.unit}</td>
                <td className="nowrap num">
                  <div>{isTariff ? `From ${formatDateOnly(observedDate)}` : formatDateOnly(observedDate)}</div>
                  {isTariff && p.observationDate ? (
                    <div className="cell-sub">Observed {formatDateOnly(p.observationDate)}</div>
                  ) : null}
                  {!isTariff && p.publishedAt ? (
                    <div className="cell-sub" title={formatDateTime(p.publishedAt)}>
                      Published {formatDateOnly(p.publishedAt)}
                    </div>
                  ) : null}
                  <div className="cell-sub" title={p.retrievedAt ? formatDateTime(p.retrievedAt) : undefined}>
                    Retrieved {formatDateOnly(p.retrievedAt)}
                  </div>
                </td>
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
