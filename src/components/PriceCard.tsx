import Link from "next/link";
import type { PublicPrice } from "@/services/public-service";
import { formatDateOnly, formatDateTime } from "@/lib/format";
import { FreshnessBadge } from "./FreshnessBadge";

/**
 * Price card: product, price, currency, unit, market/geographic scope,
 * channel, observation date, source and freshness. Retrieval time (when our
 * server last collected the record) is shown separately from the original
 * observation/publication/effective date so an old value is never implied to
 * be today's price.
 */
export function PriceCard({ price }: { price: PublicPrice }) {
  const where = price.market
    ? `${price.market.name}${price.market.district ? ` · ${price.market.district}` : ""}`
    : price.kind === "international_benchmark"
      ? "International benchmark"
      : price.kind === "official_tariff"
        ? "Rwanda · regulated"
        : price.kind === "statistical_series"
          ? "Rwanda · national"
          : "Rwanda";
  const productHref = price.product ? `/prices?product=${encodeURIComponent(price.product.slug)}` : "/prices";
  const isTariff = price.kind === "official_tariff";

  return (
    <article className="price-card">
      <div className="price-card-top">
        <div className="price-card-title">
          <h3>
            <Link href={productHref} style={{ color: "inherit", textDecoration: "none" }}>
              {price.product?.name ?? "Unmapped product"}
            </Link>
          </h3>
          <div className="price-card-where">{where}</div>
        </div>
        <FreshnessBadge freshness={price.freshness} />
      </div>

      <div className="price-card-amount">
        <span className="price-currency">{price.price.currency}</span>
        <span className="price-value">{price.price.amountFormatted}</span>
        <span className="price-unit">/ {price.price.unit}</span>
      </div>

      <div className="row" style={{ gap: 6 }}>
        <span className="badge channel-badge">{price.channelLabel}</span>
        {price.kind !== "market_observation" ? <span className="badge kind-badge">{price.kindLabel}</span> : null}
        {price.variety ? <span className="badge">{price.variety}</span> : null}
        {price.grade ? <span className="badge">{price.grade}</span> : null}
      </div>

      <div className="price-card-meta">
        <div className="meta-item">
          <span className="meta-label">{isTariff ? "Tariff effective from" : "Observation date"}</span>
          <span className="meta-value num">
            {isTariff ? formatDateOnly(price.effectiveFrom ?? price.observationDate) : formatDateOnly(price.observationDate)}
          </span>
        </div>
        {isTariff && price.effectiveTo ? (
          <div className="meta-item">
            <span className="meta-label">Effective until</span>
            <span className="meta-value num">{formatDateOnly(price.effectiveTo)}</span>
          </div>
        ) : null}
        {isTariff && price.observationDate ? (
          <div className="meta-item">
            <span className="meta-label">Tariff observed</span>
            <span className="meta-value num">{formatDateOnly(price.observationDate)}</span>
          </div>
        ) : null}
        {!isTariff && price.publishedAt ? (
          <div className="meta-item">
            <span className="meta-label">Source published</span>
            <span className="meta-value num">{formatDateOnly(price.publishedAt)}</span>
          </div>
        ) : null}
        <div className="meta-item">
          <span className="meta-label">Retrieved by Ingabo</span>
          <span className="meta-value num">{formatDateTime(price.retrievedAt)}</span>
        </div>
        <div className="meta-item">
          <span className="meta-label">Source</span>
          <span className="meta-value">{price.source.name}</span>
        </div>
      </div>

      <div className="price-card-foot">
        <span title={price.freshness.reason}>{price.freshness.reason}</span>
        {price.sourceUrl ? (
          <a href={price.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="nowrap">
            Source ↗
          </a>
        ) : null}
      </div>
    </article>
  );
}
