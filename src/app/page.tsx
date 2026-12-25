import type { Metadata } from "next";
import { headers } from "next/headers";
import { PriceExplorer } from "@/components/PriceExplorer";
import { SITE_NAME } from "@/lib/constants";
import { formatDateOnly, formatDateTime } from "@/lib/format";
import { loadPageData } from "@/lib/page-data";
import { observationDate, toBoardItem } from "@/lib/board-mapper";
import { parseSearchQueries, type BoardItem } from "@/lib/price-board";
import {
  OG_IMAGE_ALT,
  OG_IMAGE_HEIGHT,
  OG_IMAGE_PATH,
  OG_IMAGE_WIDTH,
  SITE_DESCRIPTION,
  SITE_KEYWORDS,
  SITE_TITLE,
  buildStructuredData,
  serializeJsonLd,
  siteUrl,
} from "@/lib/seo";
import { getFxQuote } from "@/services/fx-service";
import { listHomeBoard } from "@/services/public-service";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const base = siteUrl();
  const pageUrl = `${base}/`;
  const ogImage = `${base}${OG_IMAGE_PATH}`;
  return {
    metadataBase: new URL(base),
    title: { absolute: SITE_TITLE },
    description: SITE_DESCRIPTION,
    keywords: SITE_KEYWORDS,
    applicationName: SITE_NAME,
    authors: [{ name: SITE_NAME, url: pageUrl }],
    creator: SITE_NAME,
    publisher: SITE_NAME,
    category: "Finance",
    alternates: { canonical: "/" },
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
    openGraph: {
      type: "website",
      locale: "en_US",
      url: pageUrl,
      siteName: SITE_NAME,
      title: SITE_TITLE,
      description: SITE_DESCRIPTION,
      images: [
        {
          url: ogImage,
          width: OG_IMAGE_WIDTH,
          height: OG_IMAGE_HEIGHT,
          alt: OG_IMAGE_ALT,
          type: "image/png",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: SITE_TITLE,
      description: SITE_DESCRIPTION,
      images: [{ url: ogImage, alt: OG_IMAGE_ALT }],
    },
    other: {
      "geo.region": "RW",
      "geo.placename": "Rwanda",
    },
  };
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [params, loaded, fx, requestHeaders] = await Promise.all([
    searchParams,
    loadPageData(listHomeBoard),
    getFxQuote(),
    headers(),
  ]);

  const initialQueries = parseSearchQueries(params.q);
  const nonce = requestHeaders.get("x-nonce") ?? undefined;

  const items = loaded.ok
    ? loaded.data.map(toBoardItem).filter((item): item is BoardItem => item !== null)
    : [];

  const latestDate = loaded.ok
    ? loaded.data.reduce<string | null>((latest, product) => {
        const date = observationDate(product) ?? product.range?.latestDate ?? null;
        if (!date) return latest;
        return !latest || date > latest ? date : latest;
      }, null)
    : null;

  const sources = loaded.ok
    ? Array.from(
        new Set(
          loaded.data.flatMap((product) => [
            ...(product.price?.source.name ? [product.price.source.name] : []),
            ...(product.range?.sourceNames ?? []),
          ]),
        ),
      )
    : [];

  const pricedItems = items.filter((item) => item.price !== null);
  const categories = [...new Set(pricedItems.map((item) => item.group))].length;
  const SPOTLIGHT_ORDER = ["beans", "maize", "coffee", "petrol", "cocoa", "rice", "flour"];
  const spotlights = [...pricedItems]
    .sort((a, b) => {
      const ai = SPOTLIGHT_ORDER.indexOf(a.slug);
      const bi = SPOTLIGHT_ORDER.indexOf(b.slug);
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi) || a.name.localeCompare(b.name);
    })
    .slice(0, 5);

  const renderedAt = new Date();
  const structuredData = buildStructuredData({
    items,
    descriptions: loaded.ok
      ? Object.fromEntries(loaded.data.map((product) => [product.slug, product.description]))
      : undefined,
    fx,
    sources,
    latestObservationDate: latestDate,
    updatedAt: renderedAt.toISOString(),
  });

  return (
    <div className="home">
      <script
        type="application/ld+json"
        nonce={nonce}
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData) }}
      />
      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-wrap">
          <p className="home-kicker">Rwanda market prices</p>
          <h1 id="home-title">Prices, clearly observed.</h1>
          <p className="home-lede">
            A clear, dated view of approved food, agriculture and fuel prices in Rwanda — with the market, unit and
            source behind every figure. Prices default to RWF, convert with live exchange rates, and show an estimated
            range wherever markets differ.
          </p>
          {loaded.ok && items.length > 0 ? (
            <dl className="hero-stats" aria-label="Coverage at a glance">
              <div>
                <dt>Priced commodities</dt>
                <dd>{pricedItems.length}</dd>
              </div>
              <div>
                <dt>Categories</dt>
                <dd>{categories}</dd>
              </div>
              <div>
                <dt>Latest observation</dt>
                <dd>{latestDate ? formatDateOnly(latestDate) : "—"}</dd>
              </div>
              <div>
                <dt>Approved sources</dt>
                <dd>{sources.length}</dd>
              </div>
            </dl>
          ) : null}
          {spotlights.length > 0 ? (
            <nav className="hero-links" aria-label="Commodity analysis">
              <span className="hero-links-label">Explore analysis</span>
              <div className="hero-links-row">
                {spotlights.map((item) => (
                  <a key={item.slug} className="hero-link" href={`/commodities/${item.slug}`}>
                    {item.name}
                    <span aria-hidden="true">→</span>
                  </a>
                ))}
              </div>
            </nav>
          ) : null}
        </div>
      </section>

      <section className="home-board" id="prices" aria-label="Market prices">
        <div className="home-wrap">
          {!loaded.ok ? (
            <div className="explorer-empty home-db-empty" role="status">
              <p className="explorer-empty-title">Prices are temporarily unavailable.</p>
              <p className="explorer-empty-text">
                {loaded.unavailable
                  ? "The data service is being configured. Approved prices will appear here once it is connected."
                  : "We couldn’t load approved prices right now. Please try again shortly."}
              </p>
            </div>
          ) : items.length === 0 ? (
            <div className="explorer-empty" role="status">
              <p className="explorer-empty-title">No products are listed yet.</p>
              <p className="explorer-empty-text">Approved prices will appear here once the catalogue is available.</p>
            </div>
          ) : (
            <PriceExplorer items={items} fx={fx} initialQueries={initialQueries} />
          )}

          <p className="home-note" id="about">
            {loaded.ok && items.length > 0 ? (
              <>
                <span>
                  Updated <time dateTime={renderedAt.toISOString()}>{formatDateTime(renderedAt)}</time>
                </span>
                <span className="home-note-sep" aria-hidden="true">
                  ·
                </span>
                <span>
                  {latestDate ? `Latest observation ${formatDateOnly(latestDate)}` : "No approved observations yet"}
                </span>
                <span className="home-note-sep" aria-hidden="true">
                  ·
                </span>
                <span>
                  Sources: {sources.length > 0 ? sources.join(", ") : "none yet"}. Only approved observations are
                  shown. Currency conversion uses live exchange rates; prices stay in their original currency when a
                  live rate is unavailable.
                </span>
              </>
            ) : (
              <span>Only approved observations are shown, converted with live exchange rates where available.</span>
            )}
          </p>
        </div>
      </section>
    </div>
  );
}
