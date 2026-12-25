/**
 * SEO helpers: canonical site URL, rich metadata constants and safe JSON-LD
 * builders for the public price board. Kept framework-free for unit testing.
 */

import { SITE_NAME } from "./constants";
import { formatBoardPrice, type FxQuote } from "./fx";
import { GROUP_LABELS, type BoardItem } from "./price-board";

export const SITE_TITLE = "Ingabo Store — Rwanda Market Prices for Food, Agriculture & Fuel";

export const SITE_DESCRIPTION =
  "Track approved Rwanda market prices in RWF for food, agriculture and fuel. Live currency conversion, price ranges across markets, dates, units and sources — Ingabo Store.";

export const SITE_KEYWORDS: string[] = [
  "Rwanda market prices",
  "Ingabo Store",
  "Rwanda food prices",
  "Rwanda agriculture prices",
  "Rwanda fuel prices",
  "RWF",
  "Kigali market prices",
  "ibiciro by'ibiribwa mu Rwanda",
  "igiciro cy'ibicuruzwa",
  "price ranges",
  "currency converter",
  "WFP HAPI",
  "World Bank Pink Sheet",
];

export const OG_IMAGE_PATH = "/opengraph-image";
export const OG_IMAGE_ALT = "Ingabo Store — Rwanda market prices for food, agriculture and fuel";
export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;

/** Canonical public site origin, resolved from environment with safe fallbacks. */
export function siteUrl(): string {
  const candidates = [
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : undefined,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
  ];
  for (const raw of candidates) {
    const trimmed = raw?.trim();
    if (!trimmed) continue;
    try {
      const url = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`);
      if (url.protocol === "https:" || url.protocol === "http:") return url.origin;
    } catch {
      // try the next candidate
    }
  }
  return "http://localhost:3000";
}

export function absoluteUrl(pathname = "/"): string {
  const base = siteUrl();
  if (!pathname || pathname === "/") return `${base}/`;
  if (/^https?:\/\//i.test(pathname)) return pathname;
  return `${base}${pathname.startsWith("/") ? pathname : `/${pathname}`}`;
}

export type StructuredDataInput = {
  items: ReadonlyArray<BoardItem>;
  descriptions?: Readonly<Record<string, string | null | undefined>>;
  fx?: FxQuote | null;
  sources?: string[];
  latestObservationDate?: string | null;
  updatedAt?: string;
};

function pricedItemDescription(item: BoardItem, fx: FxQuote | null | undefined): string | null {
  const price = item.price;
  if (!price) return null;
  const formatted = formatBoardPrice(
    price.lowAmount ?? price.amount,
    price.highAmount ?? price.amount,
    price.currency,
    "RWF",
    fx ?? null,
  );
  const amount = formatted.isRange
    ? `${formatted.low}–${formatted.high} ${formatted.currency}`
    : `${formatted.low} ${formatted.currency}`;
  const scope =
    price.marketCount > 1
      ? `across ${price.marketCount} markets`
      : price.market
        ? `at ${price.market}`
        : "latest approved observation";
  return `${amount} per ${price.unit} (${scope}), observed ${price.dateLabel}.`;
}

/**
 * Builds a schema.org JSON-LD graph describing the site, the live price
 * dataset, and each catalogue product (with its approved RWF price range).
 */
export function buildStructuredData(input: StructuredDataInput): Record<string, unknown> {
  const base = siteUrl();
  const websiteId = `${base}/#website`;
  const organizationId = `${base}/#organization`;
  const webpageId = `${base}/#webpage`;
  const datasetId = `${base}/#dataset`;
  const itemListId = `${base}/#products`;
  const updatedAt = input.updatedAt ?? new Date().toISOString();
  const sources = (input.sources ?? []).filter(Boolean);

  const listItems = input.items.map((item, index) => {
    const range = pricedItemDescription(item, input.fx);
    const description = input.descriptions?.[item.slug]?.trim();
    return {
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      url: `${base}/commodities/${item.slug}`,
      description: [
        range ?? "No approved price is currently available.",
        description ?? null,
        `Category: ${GROUP_LABELS[item.group]}.`,
      ]
        .filter(Boolean)
        .join(" "),
    };
  });

  const datasetDescription = [
    `Approved, dated market prices for food, agriculture and fuel in Rwanda, published by ${SITE_NAME}.`,
    "Prices default to Rwandan francs (RWF), with estimated RWF ranges when latest observations differ across markets, and live currency conversion for other display currencies.",
    input.latestObservationDate ? `Latest observation date: ${input.latestObservationDate}.` : null,
    sources.length ? `Approved sources: ${sources.join(", ")}.` : null,
  ]
    .filter(Boolean)
    .join(" ");

  const graph: Array<Record<string, unknown>> = [
    {
      "@type": "WebSite",
      "@id": websiteId,
      url: `${base}/`,
      name: SITE_NAME,
      alternateName: "Ingabo Store Rwanda Market Prices",
      description: SITE_DESCRIPTION,
      inLanguage: "en",
      publisher: { "@id": organizationId },
      potentialAction: {
        "@type": "SearchAction",
        target: {
          "@type": "EntryPoint",
          urlTemplate: `${base}/?q={search_term_string}`,
        },
        "query-input": "required name=search_term_string",
      },
    },
    {
      "@type": "Organization",
      "@id": organizationId,
      name: SITE_NAME,
      url: `${base}/`,
      logo: {
        "@type": "ImageObject",
        url: absoluteUrl("/icon.svg"),
      },
      description: `${SITE_NAME} is a public Rwanda market-price reference for food, agriculture and fuel.`,
      areaServed: { "@type": "Country", name: "Rwanda" },
    },
    {
      "@type": "WebPage",
      "@id": webpageId,
      url: `${base}/`,
      name: SITE_TITLE,
      description: SITE_DESCRIPTION,
      isPartOf: { "@id": websiteId },
      about: { "@id": datasetId },
      mainEntity: { "@id": itemListId },
      primaryImageOfPage: {
        "@type": "ImageObject",
        url: absoluteUrl(OG_IMAGE_PATH),
        width: OG_IMAGE_WIDTH,
        height: OG_IMAGE_HEIGHT,
        caption: OG_IMAGE_ALT,
      },
      inLanguage: "en",
      dateModified: updatedAt,
    },
    {
      "@type": "Dataset",
      "@id": datasetId,
      name: "Rwanda Approved Market Prices",
      description: datasetDescription,
      url: `${base}/`,
      isAccessibleForFree: true,
      license: "Source-level licences apply: WFP / HDX HAPI CC BY-IGO; World Bank Open Data CC BY 4.0.",
      creator: { "@id": organizationId },
      publisher: { "@id": organizationId },
      spatialCoverage: { "@type": "Country", name: "Rwanda" },
      ...(input.latestObservationDate ? { temporalCoverage: input.latestObservationDate } : {}),
      inLanguage: "en",
      keywords: SITE_KEYWORDS,
      variableMeasured: [
        "Market price",
        "Price range across markets",
        "Live currency conversion rate",
        "Observation date",
        "Unit of measure",
      ],
      distribution: [
        {
          "@type": "DataDownload",
          name: "Approved price observations API",
          encodingFormat: "application/json",
          contentUrl: absoluteUrl("/api/v1/prices"),
        },
        {
          "@type": "DataDownload",
          name: "Latest approved prices API",
          encodingFormat: "application/json",
          contentUrl: absoluteUrl("/api/v1/prices/latest"),
        },
        {
          "@type": "DataDownload",
          name: "Product catalogue API",
          encodingFormat: "application/json",
          contentUrl: absoluteUrl("/api/v1/products"),
        },
        {
          "@type": "DataDownload",
          name: "Live exchange rates API (RWF base)",
          encodingFormat: "application/json",
          contentUrl: absoluteUrl("/api/v1/fx"),
        },
      ],
    },
    {
      "@type": "ItemList",
      "@id": itemListId,
      name: "Rwanda product price ranges",
      numberOfItems: listItems.length,
      itemListOrder: "https://schema.org/ItemListUnordered",
      itemListElement: listItems,
    },
  ];

  return {
    "@context": "https://schema.org",
    "@graph": graph,
  };
}

export type CommodityStructuredDataInput = {
  slug: string;
  name: string;
  category: string;
  description: string | null;
  unit: string;
  currency: string;
  basisLabel: string | null;
  marketsCount: number;
  observationsCount: number;
  periods: number;
  earliestDate: string | null;
  latestDate: string | null;
  latest: {
    low: string;
    high: string;
    median: string;
    mean: string;
    count: number;
  } | null;
  changePercent: number | null;
  changeDirection: "up" | "down" | "flat" | null;
  sourceNames: string[];
  updatedAt?: string;
};

/**
 * JSON-LD graph for a single-commodity page: Product/AggregateOffer (approved
 * latest range in its source currency), Dataset with the per-product API
 * distributions, WebPage and BreadcrumbList. Only real approved values are
 * emitted; unpriced commodities omit the offer.
 */
export function buildCommodityStructuredData(input: CommodityStructuredDataInput): Record<string, unknown> {
  const base = siteUrl();
  const pageUrl = `${base}/commodities/${input.slug}`;
  const productId = `${pageUrl}#product`;
  const datasetId = `${pageUrl}#dataset`;
  const webpageId = `${pageUrl}#webpage`;
  const organizationId = `${base}/#organization`;
  const websiteId = `${base}/#website`;
  const updatedAt = input.updatedAt ?? new Date().toISOString();
  const rangeText = input.latest
    ? input.latest.low === input.latest.high
      ? `${input.latest.low} ${input.currency}`
      : `${input.latest.low}–${input.latest.high} ${input.currency}`
    : null;

  const description = [
    input.latest
      ? `Latest approved ${input.name} price range: ${rangeText} per ${input.unit}${input.latest.count > 1 ? ` across ${input.latest.count} markets` : ""}.`
      : `No approved ${input.name} price is currently published.`,
    input.description,
    input.latestDate ? `Latest observation: ${input.latestDate}.` : null,
    "Only human-approved observations are included.",
  ]
    .filter(Boolean)
    .join(" ");

  const additionalProperty: Array<Record<string, unknown>> = [
    { "@type": "PropertyValue", name: "Unit of measure", value: input.unit },
    { "@type": "PropertyValue", name: "Observation basis", value: input.basisLabel ?? "Approved market observations" },
    { "@type": "PropertyValue", name: "Approved observations", value: input.observationsCount },
    { "@type": "PropertyValue", name: "Periods covered", value: input.periods },
  ];
  if (input.latest) {
    additionalProperty.push(
      { "@type": "PropertyValue", name: "Median", value: input.latest.median, unitCode: input.currency },
      { "@type": "PropertyValue", name: "Mean", value: input.latest.mean, unitCode: input.currency },
      { "@type": "PropertyValue", name: "Markets in latest snapshot", value: input.latest.count },
    );
  }
  if (input.changePercent !== null && Number.isFinite(input.changePercent)) {
    additionalProperty.push({
      "@type": "PropertyValue",
      name: "Change over observed period",
      value: Number(input.changePercent.toFixed(2)),
      unitText: "%",
    });
  }

  const graph: Array<Record<string, unknown>> = [
    {
      "@type": "WebPage",
      "@id": webpageId,
      url: pageUrl,
      name: `${input.name} Price in Rwanda — ${input.unit} Market Analysis`,
      description,
      isPartOf: { "@id": websiteId },
      about: { "@id": productId },
      mentions: { "@id": datasetId },
      inLanguage: "en",
      dateModified: updatedAt,
      breadcrumb: { "@id": `${pageUrl}#breadcrumb` },
      publisher: { "@id": organizationId },
    },
    {
      "@type": "BreadcrumbList",
      "@id": `${pageUrl}#breadcrumb`,
      itemListElement: [
        { "@type": "ListItem", position: 1, name: SITE_NAME, item: `${base}/` },
        { "@type": "ListItem", position: 2, name: "Commodity prices", item: `${base}/#prices` },
        { "@type": "ListItem", position: 3, name: input.name, item: pageUrl },
      ],
    },
    {
      "@type": "Product",
      "@id": productId,
      name: input.name,
      description,
      url: pageUrl,
      category: input.category,
      brand: { "@id": organizationId },
      additionalProperty,
      ...(input.latest
        ? {
            offers: {
              "@type": "AggregateOffer",
              priceCurrency: input.currency,
              lowPrice: input.latest.low,
              highPrice: input.latest.high,
              offerCount: input.latest.count,
              availability: "https://schema.org/InStock",
              url: pageUrl,
              seller: { "@id": organizationId },
            },
          }
        : {}),
    },
    {
      "@type": "Dataset",
      "@id": datasetId,
      name: `${input.name} approved market price observations (Rwanda)`,
      description,
      url: pageUrl,
      isAccessibleForFree: true,
      creator: { "@id": organizationId },
      publisher: { "@id": organizationId },
      spatialCoverage: { "@type": "Country", name: "Rwanda" },
      ...(input.earliestDate && input.latestDate
        ? { temporalCoverage: `${input.earliestDate}/${input.latestDate}` }
        : input.latestDate
          ? { temporalCoverage: input.latestDate }
          : {}),
      variableMeasured: [`${input.name} price per ${input.unit}`, "Observation date", "Market", "Source"],
      keywords: [input.name, "Rwanda price", "market prices", input.unit, input.category],
      ...(input.sourceNames.length > 0 ? { citation: input.sourceNames } : {}),
      distribution: [
        {
          "@type": "DataDownload",
          name: `${input.name} approved observations API`,
          encodingFormat: "application/json",
          contentUrl: `${base}/api/v1/prices?product=${encodeURIComponent(input.slug)}&limit=100`,
        },
        {
          "@type": "DataDownload",
          name: `${input.name} latest approved prices API`,
          encodingFormat: "application/json",
          contentUrl: `${base}/api/v1/prices/latest?product=${encodeURIComponent(input.slug)}`,
        },
        {
          "@type": "DataDownload",
          name: "Live exchange rates API (RWF base)",
          encodingFormat: "application/json",
          contentUrl: `${base}/api/v1/fx`,
        },
      ],
    },
  ];

  return {
    "@context": "https://schema.org",
    "@graph": graph,
  };
}

/** Serialises JSON-LD safely for embedding inside an HTML <script> element. */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
