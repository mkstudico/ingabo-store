import type { Metadata } from "next";
import { headers } from "next/headers";
import { PriceExplorer } from "@/components/PriceExplorer";
import { SITE_NAME } from "@/lib/constants";
import { formatAmount, formatDateOnly, formatDateTime } from "@/lib/format";
import { loadPageData } from "@/lib/page-data";
import { boardGroup, parseSearchQueries, type BoardItem } from "@/lib/price-board";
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
import { listHomeBoard, type HomeBoardProduct } from "@/services/public-service";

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

function observationDate(product: HomeBoardProduct): string | null {
  if (!product.price) return null;
  if (product.price.observationDate) return product.price.observationDate;
  if (product.price.effectiveFrom) return product.price.effectiveFrom.slice(0, 10);
  return null;
}

function locationName(product: HomeBoardProduct): string {
  const price = product.price;
  if (!price) return "";
  if (price.market) {
    const parts = [price.market.name, price.market.district].filter(
      (part): part is string => typeof part === "string" && part.trim().length > 0,
    );
    return Array.from(new Set(parts)).join(", ");
  }
  switch (price.kind) {
    case "official_tariff":
      return "Rwanda · regulated tariff";
    case "international_benchmark":
      return "International benchmark";
    case "statistical_series":
      return "Rwanda · national statistics";
    default:
      return "Rwanda";
  }
}

function toBoardItem(product: HomeBoardProduct): BoardItem | null {
  const group = boardGroup(product.category);
  if (!group) return null;
  const price = product.price;
  if (!price) {
    return { slug: product.slug, name: product.name, group, price: null };
  }
  const date = observationDate(product);
  const representative = price.price.amount;
  const lowAmount = product.range?.minAmount ?? representative;
  const highAmount = product.range?.maxAmount ?? representative;
  return {
    slug: product.slug,
    name: product.name,
    group,
    price: {
      amount: representative,
      amountFormatted: price.price.amountFormatted,
      currency: price.price.currency,
      unit: price.price.unit,
      channelLabel: price.channelLabel,
      market: locationName(product),
      date,
      dateLabel: date ? formatDateOnly(date) : "Date not stated",
      source: price.source.name,
      lowAmount,
      highAmount,
      lowFormatted: formatAmount(lowAmount),
      highFormatted: formatAmount(highAmount),
      pointCount: product.range?.pointCount ?? 1,
      marketCount: product.range?.marketCount ?? (price.market ? 1 : 0),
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
