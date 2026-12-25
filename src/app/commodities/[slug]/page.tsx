import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { CommodityInsights } from "@/components/CommodityInsights";
import { formatDateOnly } from "@/lib/format";
import { loadPageData } from "@/lib/page-data";
import { formatSignedPct } from "@/lib/commodity-analytics";
import { SITE_NAME } from "@/lib/constants";
import { buildCommodityStructuredData, serializeJsonLd, siteUrl } from "@/lib/seo";
import { getFxQuote } from "@/services/fx-service";
import { getCommodityDetail, listCommodityLinks, type CommodityDetail } from "@/services/public-service";

export const dynamic = "force-dynamic";

const loadCommodity = cache(async (slug: string): Promise<CommodityDetail | null> => {
  const loaded = await loadPageData(() => getCommodityDetail(slug));
  return loaded.ok ? loaded.data : null;
});

function rangeText(detail: CommodityDetail): string | null {
  const latest = detail.analytics.latest;
  if (!latest || !detail.basis) return null;
  const amounts =
    latest.low === latest.high ? latest.low : `${latest.low}–${latest.high}`;
  return `${amounts} ${detail.basis.currency}/${detail.basis.unit}`;
}

function metadataDescription(detail: CommodityDetail): string {
  const latest = detail.analytics.latest;
  const basis = detail.basis;
  if (!latest || !basis) {
    return `${detail.name} price data for Rwanda: approved sources, methodology and availability alerts. No approved ${detail.name.toLowerCase()} price is currently published on ${SITE_NAME}.`;
  }
  const amounts = latest.low === latest.high ? `${latest.low} ${basis.currency}` : `${latest.low} – ${latest.high} ${basis.currency}`;
  const scope =
    latest.count > 1
      ? `across ${latest.count} markets`
      : basis.kind === "international_benchmark"
        ? "on the international benchmark"
        : "from the latest approved observation";
  const date = detail.analytics.latestDate ? ` Latest observation ${formatDateOnly(detail.analytics.latestDate)}.` : "";
  return `${detail.name} prices in Rwanda: ${amounts} per ${basis.unit} ${scope}, median ${latest.median} ${basis.currency}.${date} View real charts, market spread, statistics, approved sources and a free open JSON API.`;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const detail = await loadCommodity(slug);
  if (!detail) {
    return {
      title: "Commodity not found",
      robots: { index: false, follow: false },
    };
  }
  const base = siteUrl();
  const path = `/commodities/${detail.slug}`;
  const description = metadataDescription(detail);
  const title = `${detail.name} Price in Rwanda — ${detail.defaultUnit} Market Analysis`;
  const keywords = [
    `${detail.name} price in Rwanda`,
    `${detail.name} price RWF`,
    `${detail.name} price per ${detail.defaultUnit}`,
    `${detail.name} market price`,
    `igiciro cya ${detail.name}`,
    "Rwanda market prices",
    "Ingabo Store",
    detail.category,
  ];
  const dateModified = detail.analytics.latestDate
    ? new Date(`${detail.analytics.latestDate}T00:00:00.000Z`).toISOString()
    : undefined;

  return {
    metadataBase: new URL(base),
    title,
    description,
    keywords,
    alternates: { canonical: path },
    openGraph: {
      type: "article",
      url: `${base}${path}`,
      siteName: SITE_NAME,
      title: `${detail.name} price in Rwanda — approved market data`,
      description,
      locale: "en_RW",
      images: [
        {
          url: `${base}${path}/opengraph-image`,
          width: 1200,
          height: 630,
          alt: `${detail.name} price analysis on Ingabo Store`,
        },
      ],
      ...(dateModified ? { modifiedTime: dateModified } : {}),
    },
    twitter: {
      card: "summary_large_image",
      title: `${detail.name} price in Rwanda`,
      description,
      images: [`${base}${path}/opengraph-image`],
    },
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        "max-image-preview": "large",
        "max-snippet": -1,
        "max-video-preview": -1,
      },
    },
  };
}

export default async function CommodityPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const detail = await loadCommodity(slug);
  if (!detail) notFound();

  const [fx, requestHeaders, relatedLoaded] = await Promise.all([
    getFxQuote(),
    headers(),
    loadPageData(() => listCommodityLinks(detail.slug)),
  ]);
  const nonce = requestHeaders.get("x-nonce") ?? undefined;
  const analytics = detail.analytics;
  const latest = analytics.latest;
  const basis = detail.basis;
  const related = relatedLoaded.ok
    ? [...relatedLoaded.data]
        .sort((a, b) => {
          const aSame = a.category === detail.category ? 0 : 1;
          const bSame = b.category === detail.category ? 0 : 1;
          return aSame - bSame || a.name.localeCompare(b.name);
        })
        .slice(0, 6)
    : [];

  const structuredData = buildCommodityStructuredData({
    slug: detail.slug,
    name: detail.name,
    category: detail.category,
    description: detail.description,
    unit: basis?.unit ?? detail.defaultUnit,
    currency: basis?.currency ?? "RWF",
    basisLabel: basis ? `${basis.kindLabel} · ${basis.channelLabel}` : null,
    marketsCount: detail.marketsTotal,
    observationsCount: analytics.observationCount,
    periods: analytics.periods,
    earliestDate: analytics.earliestDate,
    latestDate: analytics.latestDate,
    latest: latest
      ? {
          low: latest.low,
          high: latest.high,
          median: latest.median,
          mean: latest.mean,
          count: latest.count,
        }
      : null,
    changePercent: analytics.change?.percent ?? null,
    changeDirection: analytics.change?.direction ?? null,
    sourceNames: analytics.sourceNames,
    updatedAt: analytics.latestDate ? new Date(`${analytics.latestDate}T00:00:00.000Z`).toISOString() : undefined,
  });

  const changePct = formatSignedPct(analytics.change?.percent);
  const range = rangeText(detail);

  return (
    <article className="home commodity-page">
      <div className="home-wrap">
        <nav className="crumbs" aria-label="Breadcrumb">
          <a href="/">Home</a>
          <span aria-hidden="true">/</span>
          <a href="/#prices">Prices</a>
          <span aria-hidden="true">/</span>
          <span aria-current="page">{detail.name}</span>
        </nav>

        <header className="commodity-head">
          <div className="commodity-head-main">
            <p className="commodity-eyebrow">
              <span className="commodity-chip">{detail.category}</span>
              <span>Approved market data</span>
              {analytics.latestDate ? (
                <span>
                  Updated {formatDateOnly(analytics.latestDate)}
                </span>
              ) : null}
            </p>
            <h1>{detail.name} price in Rwanda</h1>
            <p className="commodity-lede">
              {detail.description ? `${detail.description} ` : ""}
              {range && basis
                ? `Latest approved range: ${range}${latest && latest.count > 1 ? ` across ${latest.count} markets` : ""}.`
                : `No approved ${detail.name.toLowerCase()} price is currently published; this page shows the tracked basis, methodology and sources without inventing values.`}
              {changePct && analytics.change
                ? ` ${analytics.track === "series" ? "Change over the observed period" : "Period median change"}: ${changePct}.`
                : ""}
            </p>
            <div className="commodity-actions">
              <a className="btn btn-primary btn-sm" href={`/?q=${encodeURIComponent(detail.name)}`}>
                Compare on price board
              </a>
              <a className="btn btn-ghost btn-sm" href={`/api/v1/prices?product=${encodeURIComponent(detail.slug)}&limit=100`}>
                Open JSON data
              </a>
            </div>
          </div>
          <dl className="commodity-facts">
            {basis ? (
              <>
                <div>
                  <dt>Basis</dt>
                  <dd>{basis.channelLabel}</dd>
                </div>
                <div>
                  <dt>Unit</dt>
                  <dd>{basis.unit}</dd>
                </div>
                <div>
                  <dt>Source currency</dt>
                  <dd>{basis.currency}</dd>
                </div>
              </>
            ) : null}
            <div>
              <dt>Approved observations</dt>
              <dd>{analytics.observationCount}</dd>
            </div>
            <div>
              <dt>Markets tracked</dt>
              <dd>{detail.marketsTotal || "—"}</dd>
            </div>
            <div>
              <dt>Periods covered</dt>
              <dd>{analytics.periods}</dd>
            </div>
          </dl>
        </header>

        <CommodityInsights
          slug={detail.slug}
          name={detail.name}
          unit={basis?.unit ?? detail.defaultUnit}
          sourceCurrency={basis?.currency ?? "RWF"}
          fx={fx}
          analytics={analytics}
          latest={latest}
        />

        <section className="ci-card method-card" aria-label="Methodology and sources">
          <header className="ci-card-head">
            <div>
              <h2>Methodology &amp; sources</h2>
              <p className="ci-card-sub">How this page turns approved observations into statistics.</p>
            </div>
          </header>
          <div className="method-grid">
            <div>
              <h3>Approved data only</h3>
              <p>
                Every number on this page comes from observations that passed ingestion validation and human review.
                Pending, quarantined and rejected records are never published or used in charts.
              </p>
            </div>
            <div>
              <h3>Like-for-like analytics</h3>
              <p>
                Statistics use only observations matching the representative basis
                {basis ? ` (${basis.kindLabel.toLowerCase()} · ${basis.channelLabel.toLowerCase()}, ${basis.currency} per ${basis.unit})` : ""}
                . No unit conversion, interpolation or cross-currency averaging is applied. When a market reported more
                than one approved item on the same date, the lowest exact price is used once for that market and date.
              </p>
            </div>
            <div>
              <h3>Ranges and changes</h3>
              <p>
                {analytics.track === "series"
                  ? "Benchmark values form a dated series; change and volatility are computed across recorded periods."
                  : "The latest snapshot uses each market's latest approved quote. Because markets are surveyed on different dates, period comparisons are directional rather than a matched market index."}
              </p>
            </div>
            <div>
              <h3>Currency &amp; attribution</h3>
              <p>
                Source prices remain in {basis?.currency ?? "their original currency"}. Display-currency values use live
                rates from the same-origin <a href="/api/v1/fx">FX endpoint</a> and are approximate. Approved sources for
                this commodity: {analytics.sourceNames.length > 0 ? analytics.sourceNames.join(", ") : "none yet"}.
              </p>
            </div>
          </div>
          {detail.districts.length > 0 ? (
            <p className="method-districts">
              <strong>Districts covered:</strong> {detail.districts.join(", ")}
            </p>
          ) : null}
        </section>

        {related.length > 0 ? (
          <section className="related-section" aria-label="Related commodities">
            <div className="related-head">
              <h2>Explore other commodities</h2>
              <a href="/#prices">View all prices →</a>
            </div>
            <ul className="related-grid">
              {related.map((item) => (
                <li key={item.slug}>
                  <a className="related-card" href={`/commodities/${item.slug}`}>
                    <span className="related-cat">{item.category}</span>
                    <strong>{item.name}</strong>
                    <span className="related-arrow" aria-hidden="true">
                      View analysis →
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <script
          type="application/ld+json"
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData) }}
        />
      </div>
    </article>
  );
}
