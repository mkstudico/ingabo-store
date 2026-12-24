import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/EmptyState";
import { FreshnessBadge } from "@/components/FreshnessBadge";
import { PriceTable } from "@/components/PriceTable";
import { dbUnavailableBanner, loadPageData } from "@/lib/page-data";
import { formatDateOnly, formatDateTime } from "@/lib/format";
import { getFuelBoard, type FuelEntry } from "@/services/public-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Fuel tariffs",
  description:
    "Official Rwandan fuel tariffs from RURA — petrol, diesel, kerosene and LPG, with effective dates and units exactly as published, verified by a human before publication.",
};

export default async function FuelPage() {
  const res = await loadPageData<FuelEntry[]>(() => getFuelBoard());
  const entries = res.ok ? res.data : [];
  const approved = entries.filter((e) => e.latest);
  const renderedAt = formatDateTime(new Date());

  return (
    <div className="container">
      <div className="page-head">
        <span className="eyebrow">Regulated maximum prices · RURA</span>
        <h1 style={{ marginTop: 10 }}>Fuel prices in Rwanda</h1>
        <p className="lede">
          Official fuel tariffs published by the Rwanda Utilities Regulatory Authority (RURA) for petrol, diesel,
          kerosene and LPG. Figures are extracted from the original tariff notice as candidates and are published only
          after a reviewer verifies them against the source document.
        </p>
      </div>

      {!res.ok && res.unavailable ? dbUnavailableBanner() : null}
      {!res.ok && !res.unavailable ? (
        <div className="banner banner-warning" role="status">
          Fuel tariff data is temporarily unavailable. Please retry shortly.
        </div>
      ) : null}

      <div className="banner banner-info">
        <span>
          <strong>Units are preserved exactly as published.</strong> LPG may be quoted per kilogram or per cylinder
          size (for example a 6 kg, 12 kg or 38 kg cylinder) and petroleum products per litre. Ingabo Store never
          converts between cylinder sizes, kilograms or litres. A missing product means no approved tariff has been
          verified yet — not that the product has no price.
        </span>
      </div>

      <div className="fuel-grid" style={{ marginTop: 4 }}>
        {entries.map((entry) => {
          const p = entry.latest;
          if (!p) {
            return (
              <div className="fuel-card fuel-empty" key={entry.productSlug}>
                <h3>{entry.productName}</h3>
                <div className="fuel-amount">
                  <span className="fuel-value">—</span>
                </div>
                <div className="fuel-meta">
                  <span>No approved official tariff has been published for this product yet.</span>
                </div>
              </div>
            );
          }
          return (
            <div className="fuel-card" key={entry.productSlug}>
              <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
                <div>
                  <h3>{p.product?.name ?? entry.productName}</h3>
                  <div className="tiny muted" style={{ marginTop: 3 }}>
                    {p.channelLabel}
                  </div>
                </div>
                <FreshnessBadge freshness={p.freshness} showDot={false} />
              </div>
              <div className="fuel-amount">
                <span className="fuel-value">{p.price.amountFormatted}</span>
                <span className="fuel-currency">{p.price.currency}</span>
                <span className="fuel-unit">/ {p.price.unit}</span>
              </div>
              <div className="fuel-meta">
                <span>
                  Tariff effective from:{" "}
                  <strong className="num">{formatDateOnly(p.effectiveFrom ? p.effectiveFrom.slice(0, 10) : p.observationDate)}</strong>
                </span>
                {p.effectiveTo ? (
                  <span>
                    Effective until: <strong className="num">{formatDateOnly(p.effectiveTo.slice(0, 10))}</strong>
                  </span>
                ) : null}
                <span>
                  Observed: <strong className="num">{formatDateOnly(p.observationDate)}</strong>
                </span>
                {p.publishedAt ? (
                  <span>
                    Source published: <strong className="num">{formatDateOnly(p.publishedAt)}</strong>
                  </span>
                ) : null}
                <span>
                  Retrieved by Ingabo: <strong className="num">{formatDateOnly(p.retrievedAt)}</strong>
                </span>
                <span>
                  Source: <strong>{p.source.name}</strong>
                </span>
                <span>{p.freshness.reason}</span>
              </div>
              {p.sourceUrl ? (
                <a
                  href={p.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="small"
                  style={{ color: "var(--forest)", fontWeight: 550 }}
                >
                  Open original tariff document ↗
                </a>
              ) : null}
              {entry.history.length > 0 ? (
                <div className="fuel-history">
                  <div className="fuel-history-row" style={{ fontWeight: 650 }}>
                    <span>Previous approved tariffs</span>
                    <span>Original unit</span>
                  </div>
                  {entry.history.map((h) => (
                    <div className="fuel-history-row" key={h.id}>
                      <span>
                        {formatDateOnly(h.effectiveFrom ? h.effectiveFrom.slice(0, 10) : h.observationDate)} · {h.price.unit}
                      </span>
                      <span className="num">
                        {h.price.amountFormatted} {h.price.currency}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {entries.length === 0 && res.ok ? (
        <EmptyState title="No fuel tariff data yet">
          Once RURA tariff notices are collected and verified by an administrator, approved tariffs appear here.
        </EmptyState>
      ) : null}

      {approved.length > 0 ? (
        <section className="section" aria-labelledby="fuel-records-heading">
          <div className="section-head">
            <div>
              <span className="eyebrow">Audit trail</span>
              <h2 id="fuel-records-heading" style={{ marginTop: 6 }}>
                Latest approved tariff records
              </h2>
              <p>
                Each tariff keeps its original effective date, published unit, source link and retrieval time. Nothing
                is converted between cylinders, kilograms or litres.
              </p>
            </div>
          </div>
          <PriceTable prices={approved.map((e) => e.latest!)} showKind />
          <p className="tiny muted" style={{ marginTop: 10 }}>
            Page rendered {renderedAt} (Africa/Kigali). Rates are regulated maxima per the cited RURA publication; see
            the original document for conditions.{" "}
            <Link href="/about">How dates are defined →</Link>
          </p>
        </section>
      ) : null}
    </div>
  );
}
