import type { Metadata } from "next";
import { PriceExplorer } from "@/components/PriceExplorer";
import { formatDateOnly, formatDateTime } from "@/lib/format";
import { loadPageData } from "@/lib/page-data";
import { boardGroup, type BoardItem } from "@/lib/price-board";
import { listHomeBoard, type HomeBoardProduct } from "@/services/public-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Rwanda market prices",
  description:
    "Approved, dated prices for food, agriculture and fuel in Rwanda, each shown with its market, unit, observation date and source.",
};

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
  return {
    slug: product.slug,
    name: product.name,
    group,
    price: {
      amount: price.price.amount,
      amountFormatted: price.price.amountFormatted,
      currency: price.price.currency,
      unit: price.price.unit,
      channelLabel: price.channelLabel,
      market: locationName(product),
      date,
      dateLabel: date ? formatDateOnly(date) : "Date not stated",
      source: price.source.name,
    },
  };
}

export default async function HomePage() {
  const loaded = await loadPageData(listHomeBoard);
  const items = loaded.ok
    ? loaded.data.map(toBoardItem).filter((item): item is BoardItem => item !== null)
    : [];

  const latestDate = loaded.ok
    ? loaded.data.reduce<string | null>((latest, product) => {
        const date = observationDate(product);
        if (!date) return latest;
        return !latest || date > latest ? date : latest;
      }, null)
    : null;

  const sources = loaded.ok
    ? Array.from(
        new Set(
          loaded.data
            .map((product) => product.price?.source.name)
            .filter((name): name is string => typeof name === "string" && name.length > 0),
        ),
      )
    : [];

  const renderedAt = formatDateTime(new Date());

  return (
    <div className="home">
      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-wrap">
          <p className="home-kicker">Rwanda market prices</p>
          <h1 id="home-title">Prices, clearly observed.</h1>
          <p className="home-lede">
            A clear, dated view of approved food, agriculture and fuel prices in Rwanda — with the market, unit and
            source behind every figure.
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
            <PriceExplorer items={items} />
          )}

          <p className="home-note" id="about">
            {loaded.ok && items.length > 0 ? (
              <>
                <span>
                  Updated <time dateTime={new Date().toISOString()}>{renderedAt}</time>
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
                  shown, in their original currency and unit.
                </span>
              </>
            ) : (
              <span>Only approved observations are shown, in their original currency and unit.</span>
            )}
          </p>
        </div>
      </section>
    </div>
  );
}
