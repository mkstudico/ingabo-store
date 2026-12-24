import Link from "next/link";
import type { Metadata } from "next";
import { EmptyState } from "@/components/EmptyState";
import { MarketComparisonTable } from "@/components/MarketComparisonTable";
import { PriceCard } from "@/components/PriceCard";
import { dbUnavailableBanner, loadPageData } from "@/lib/page-data";
import { FOOD_PRODUCT_SLUGS } from "@/lib/constants";
import {
  getMarketComparison,
  listLatestPrices,
  type MarketComparisonRow,
  type PublicPrice,
} from "@/services/public-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Food prices",
  description:
    "Rwanda food prices: rice, beans, maize, potatoes, tomatoes, onions, cooking oil, sugar, flour and fruits & vegetables — market-level comparisons with units and observation dates.",
};

const FOOD_OVERVIEW = [
  { slug: "rice", name: "Rice", note: "Staple grain, mostly imported and sold by the kilogram." },
  { slug: "beans", name: "Beans", note: "Core protein staple; prices vary by market and variety." },
  { slug: "maize", name: "Maize", note: "Staple grain and feed; also covered under agricultural commodities." },
  { slug: "potatoes", name: "Potatoes", note: "Irish potatoes are typically quoted per kilogram." },
  { slug: "tomatoes", name: "Tomatoes", note: "Perishable vegetable; prices can differ sharply between markets." },
  { slug: "onions", name: "Onions", note: "Often imported; quoted per kilogram where observed." },
  { slug: "cooking-oil", name: "Cooking oil", note: "Vegetable oil is typically sold per litre." },
  { slug: "sugar", name: "Sugar", note: "Locally refined sugar, usually per kilogram." },
  { slug: "flour", name: "Flour", note: "Wheat or maize flour, usually per kilogram." },
  { slug: "fruits-vegetables", name: "Fruits & vegetables", note: "Assorted produce; units vary by source and are preserved as published." },
] as const;

const SLUG_SET = new Set<string>(FOOD_PRODUCT_SLUGS);

export default async function FoodPage() {
  const [latestFoodRes, latestMaizeRes, comparisonFoodRes, comparisonMaizeRes] = await Promise.all([
    loadPageData<{ data: PublicPrice[] }>(() => listLatestPrices({ category: "Food", kind: "market_observation", limit: 10 })),
    loadPageData<{ data: PublicPrice[] }>(() => listLatestPrices({ product: "maize", kind: "market_observation", limit: 10 })),
    loadPageData<MarketComparisonRow[]>(() => getMarketComparison({ category: "Food", limit: 120 })),
    loadPageData<MarketComparisonRow[]>(() => getMarketComparison({ productSlug: "maize", limit: 40 })),
  ]);

  const latestFood = latestFoodRes.ok ? latestFoodRes.data.data : [];
  const latestMaize = latestMaizeRes.ok ? latestMaizeRes.data.data : [];
  const comparisonFood = comparisonFoodRes.ok ? comparisonFoodRes.data : [];
  const comparisonMaize = comparisonMaizeRes.ok ? comparisonMaizeRes.data : [];
  const comparisons = [...comparisonFood, ...comparisonMaize].filter((row) => SLUG_SET.has(row.productSlug));
  const unavailable =
    (!latestFoodRes.ok && latestFoodRes.unavailable) ||
    (!comparisonFoodRes.ok && comparisonFoodRes.unavailable);

  const cards = [...latestFood, ...latestMaize].slice(0, 8);
  const rowsByProduct = new Map<string, number>();
  for (const row of comparisons) rowsByProduct.set(row.productSlug, (rowsByProduct.get(row.productSlug) ?? 0) + 1);
  const marketCount = new Set(comparisons.map((r) => r.marketSlug).filter(Boolean)).size;

  return (
    <div className="container">
      <div className="page-head">
        <span className="eyebrow">Food prices · market-level observations</span>
        <h1 style={{ marginTop: 10 }}>Food prices in Rwanda</h1>
        <p className="lede">
          Rice, beans, maize, potatoes, tomatoes, onions, cooking oil, sugar, flour and fruits &amp; vegetables.
          Compare markets within the same product, channel and unit, with observation dates and sources attached to
          every figure.
        </p>
      </div>

      {!latestFoodRes.ok && latestFoodRes.unavailable ? dbUnavailableBanner() : null}
      {!unavailable && (!latestFoodRes.ok || !comparisonFoodRes.ok) ? (
        <div className="banner banner-warning" role="status">
          Some food price data could not be loaded just now. Please retry shortly.
        </div>
      ) : null}

      <section className="section section-tight" aria-labelledby="food-overview-heading">
        <div className="section-head">
          <div>
            <span className="eyebrow">Coverage</span>
            <h2 id="food-overview-heading" style={{ marginTop: 6 }}>
              Food basket covered
            </h2>
            <p>
              A product appears with prices only when an approved observation exists for it. Coverage counts below
              reflect approved market observations currently loaded on this page.
            </p>
          </div>
        </div>
        <div className="product-chip-grid">
          {FOOD_OVERVIEW.map((item) => (
            <Link key={item.slug} href={`/prices?product=${item.slug}`} className="product-chip">
              <span className="product-chip-name">{item.name}</span>
              <span className="product-chip-meta">
                {rowsByProduct.get(item.slug) ?? 0} market series
              </span>
            </Link>
          ))}
        </div>
        <p className="tiny muted" style={{ marginTop: 8 }}>
          {marketCount} distinct market{marketCount === 1 ? "" : "s"} currently have at least one comparable food
          series. {comparisons.length === 0 ? "No approved market observations are available yet." : ""}
        </p>
      </section>

      {cards.length > 0 ? (
        <section className="section" aria-labelledby="food-latest-heading">
          <div className="section-head">
            <div>
              <span className="eyebrow">Latest approved observations</span>
              <h2 id="food-latest-heading" style={{ marginTop: 6 }}>
                Recent food prices
              </h2>
            </div>
            <Link href="/prices?category=Food" className="btn btn-ghost btn-sm">
              All food observations →
            </Link>
          </div>
          <div className="price-grid">
            {cards.map((price) => (
              <PriceCard key={price.id} price={price} />
            ))}
          </div>
        </section>
      ) : null}

      <section className="section" aria-labelledby="market-comparison-heading">
        <div className="section-head">
          <div>
            <span className="eyebrow">Market comparisons</span>
            <h2 id="market-comparison-heading" style={{ marginTop: 6 }}>
              Latest price by market, compared within each series
            </h2>
            <p>
              Each row is the latest approved observation for a product in one market and channel. The change column
              compares it only with the immediately preceding observation in the same series; a row with one
              observation shows “First in series” instead of a fabricated change.
            </p>
          </div>
        </div>
        {comparisons.length > 0 ? (
          <MarketComparisonTable rows={comparisons} />
        ) : comparisonFoodRes.ok ? (
          <EmptyState title="No approved food market observations yet">
            When approved market-level observations are available (for example retail or wholesale food prices from
            an authorised provider), they will be listed here with clear units, market names, observation dates and
            freshness. International commodity benchmarks are not food retail prices and are not shown here.
          </EmptyState>
        ) : null}
        <div className="banner banner-info" style={{ marginTop: 20 }}>
          <span>
            Looking for commodity benchmarks or producer prices? See{" "}
            <Link href="/commodities">agricultural commodities</Link>. For all record types in one table, use{" "}
            <Link href="/prices">market prices</Link>.
          </span>
        </div>
      </section>
    </div>
  );
}
