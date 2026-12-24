import Link from "next/link";
import type { Metadata } from "next";
import { EmptyState } from "@/components/EmptyState";
import { PriceTable } from "@/components/PriceTable";
import { TrendCard } from "@/components/TrendCard";
import { dbUnavailableBanner, loadPageData } from "@/lib/page-data";
import { AGRICULTURE_COMMODITY_SLUGS } from "@/lib/constants";
import {
  getTrendSeries,
  listBenchmarks,
  listLatestPrices,
  type PublicPrice,
  type TrendSeries,
} from "@/services/public-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Agricultural commodities",
  description:
    "Coffee, tea, cocoa, wheat and maize: observed Rwandan prices where available, with international benchmarks and historical trends shown separately.",
};

const COMMODITIES = [
  {
    slug: "coffee",
    name: "Coffee",
    note: "Rwanda's leading export crop. Local farmgate/cooperative prices appear only when an approved Rwandan observation exists; the World Bank Arabica quote is an international benchmark.",
  },
  {
    slug: "tea",
    name: "Tea",
    note: "Smallholder tea is a major export earner. Domestic green-leaf prices and the international auction benchmark are kept in separate series.",
  },
  {
    slug: "cocoa",
    name: "Cocoa",
    note: "Rwanda is not a significant cocoa producer, so cocoa appears as an international benchmark only unless a domestic observation is approved.",
  },
  {
    slug: "wheat",
    name: "Wheat",
    note: "Wheat is largely imported and milled locally. Domestic prices, where recorded, are shown alongside — never blended with — the US SRW benchmark.",
  },
  {
    slug: "maize",
    name: "Maize",
    note: "A key staple. Local market observations across channels are compared only within the same market, unit and channel.",
  },
] as const;

export default async function CommoditiesPage() {
  const localRes = await loadPageData<{ data: PublicPrice[] }>(() =>
    listLatestPrices({ category: "Agriculture", kind: "market_observation", limit: 100 }),
  );
  const benchmarkRes = await loadPageData<{ data: PublicPrice[] }>(() => listBenchmarks({ limit: 100 }));
  const trendsRes = await loadPageData<TrendSeries[]>(() =>
    getTrendSeries({
      productSlugs: [...AGRICULTURE_COMMODITY_SLUGS],
      kinds: ["market_observation", "international_benchmark"],
      limitSeries: 6,
      pointsPerSeries: 60,
    }),
  );

  const local = localRes.ok ? localRes.data.data : [];
  const benchmarks = benchmarkRes.ok
    ? benchmarkRes.data.data.filter((p) => (AGRICULTURE_COMMODITY_SLUGS as readonly string[]).includes(p.product?.slug ?? ""))
    : [];
  const trends = trendsRes.ok ? trendsRes.data : [];
  const unavailable =
    (!localRes.ok && localRes.unavailable) || (!benchmarkRes.ok && benchmarkRes.unavailable);

  const localByProduct = new Map<string, PublicPrice[]>();
  for (const p of local) {
    const slug = p.product?.slug ?? "";
    const list = localByProduct.get(slug) ?? [];
    list.push(p);
    localByProduct.set(slug, list);
  }
  const benchmarksByProduct = new Map<string, PublicPrice[]>();
  for (const p of benchmarks) {
    const slug = p.product?.slug ?? "";
    const list = benchmarksByProduct.get(slug) ?? [];
    list.push(p);
    benchmarksByProduct.set(slug, list);
  }

  return (
    <div className="container">
      <div className="page-head">
        <span className="eyebrow">Agriculture · domestic observations and global benchmarks</span>
        <h1 style={{ marginTop: 10 }}>Agricultural commodities</h1>
        <p className="lede">
          Coffee, tea, cocoa, wheat and maize. Rwandan market observations are shown in their own section with
          their market, channel, unit and observation date; international benchmarks are shown separately and are
          never mixed with domestic prices or converted into Rwandan francs.
        </p>
      </div>

      {!localRes.ok && localRes.unavailable ? dbUnavailableBanner() : null}
      {unavailable ? null : !localRes.ok || !benchmarkRes.ok ? (
        <div className="banner banner-warning" role="status">
          Some agricultural data could not be loaded just now. Please retry shortly.
        </div>
      ) : null}

      <nav className="jump-links" aria-label="Commodity sections">
        {COMMODITIES.map((c) => (
          <a key={c.slug} href={`#${c.slug}`} className="chip">
            {c.name}
          </a>
        ))}
        <Link href="/benchmarks" className="chip">
          All benchmarks
        </Link>
      </nav>

      <div className="commodity-grid">
        {COMMODITIES.map((c) => {
          const domestic = localByProduct.get(c.slug) ?? [];
          const globalRows = benchmarksByProduct.get(c.slug) ?? [];
          const series = trends.filter((t) => t.productSlug === c.slug);
          const latestDomestic = domestic[0];
          const latestBenchmark = globalRows[0];
          return (
            <section key={c.slug} id={c.slug} className="commodity-card" aria-labelledby={`${c.slug}-title`}>
              <div className="commodity-card-head">
                <h2 id={`${c.slug}-title`}>{c.name}</h2>
                <span className="badge kind-badge">Agriculture</span>
              </div>
              <p className="small muted">{c.note}</p>
              <dl className="commodity-stats">
                <div>
                  <dt>Rwanda observations</dt>
                  <dd className="num">
                    {latestDomestic ? (
                      <>
                        {latestDomestic.price.amountFormatted} {latestDomestic.price.currency}/{latestDomestic.price.unit}
                        <span className="commodity-sub">
                          Latest observed {latestDomestic.observationDate ?? "date not stated"}
                        </span>
                      </>
                    ) : (
                      <span className="muted">No approved domestic observation</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>International benchmark</dt>
                  <dd className="num">
                    {latestBenchmark ? (
                      <>
                        {latestBenchmark.price.amountFormatted} {latestBenchmark.price.currency}/{latestBenchmark.price.unit}
                        <span className="commodity-sub">
                          {latestBenchmark.source.name} · {latestBenchmark.observationDate ?? "date not stated"}
                        </span>
                      </>
                    ) : (
                      <span className="muted">No approved benchmark</span>
                    )}
                  </dd>
                </div>
              </dl>
              <div className="actions-row">
                <Link href={`/prices?product=${c.slug}`} className="btn btn-ghost btn-sm">
                  Open price records →
                </Link>
                <Link href={`/prices?product=${c.slug}&amp;kind=international_benchmark`} className="btn btn-ghost btn-sm">
                  Benchmark history
                </Link>
              </div>
            </section>
          );
        })}
      </div>

      <section className="section" aria-labelledby="domestic-heading">
        <div className="section-head">
          <div>
            <span className="eyebrow">Rwanda · market observations only</span>
            <h2 id="domestic-heading" style={{ marginTop: 6 }}>
              Local agricultural prices
            </h2>
            <p>
              Latest approved market observation per product, market, channel and unit. Rows appear only when an
              approved domestic observation exists.
            </p>
          </div>
          <Link href="/prices?category=Agriculture&amp;kind=market_observation" className="btn btn-ghost btn-sm">
            View all agricultural observations →
          </Link>
        </div>
        {local.length > 0 ? (
          <PriceTable prices={local} />
        ) : localRes.ok ? (
          <EmptyState title="No approved Rwandan agricultural observations yet">
            Domestic farmgate, wholesale or retail observations appear here after an authorised source is collected
            and reviewed. International benchmarks remain available in the separate section below.
          </EmptyState>
        ) : null}
      </section>

      <section className="section" aria-labelledby="benchmarks-heading">
        <div className="section-head">
          <div>
            <span className="eyebrow">International · World Bank Pink Sheet</span>
            <h2 id="benchmarks-heading" style={{ marginTop: 6 }}>
              International benchmarks (separate series)
            </h2>
            <p>
              These are world reference prices in US dollars per kilogram or tonne, published monthly. They are not
              Rwandan market prices and no exchange rate or unit conversion has been applied.
            </p>
          </div>
          <Link href="/benchmarks" className="btn btn-ghost btn-sm">
            Benchmark methodology →
          </Link>
        </div>
        {benchmarks.length > 0 ? (
          <PriceTable prices={benchmarks} />
        ) : benchmarkRes.ok ? (
          <EmptyState title="No approved benchmarks yet">
            Benchmarks appear after a World Bank collection run has been reviewed and approved.
          </EmptyState>
        ) : null}
      </section>

      {trends.length > 0 ? (
        <section className="section" aria-labelledby="agri-trends-heading">
          <div className="section-head">
            <div>
              <span className="eyebrow">Historical trends</span>
              <h2 id="agri-trends-heading" style={{ marginTop: 6 }}>
                Recorded series over time
              </h2>
              <p>
                Each chart is one homogeneous series with its sample count, observation window and source. No
                trendline or forecast is fitted.
              </p>
            </div>
            <Link href="/analytics" className="btn btn-ghost btn-sm">
              Open analytics →
            </Link>
          </div>
          <div className="trend-grid">
            {trends.map((series) => (
              <TrendCard key={series.key} series={series} />
            ))}
          </div>
        </section>
      ) : null}

      <section className="section" aria-labelledby="agri-sources-heading">
        <div className="section-head">
          <div>
            <span className="eyebrow">Data sources & limitations</span>
            <h2 id="agri-sources-heading" style={{ marginTop: 6 }}>
              How agricultural data is compiled
            </h2>
            <p>
              World Bank Pink Sheet benchmarks are collected monthly and require review before publication. Domestic
              prices require an authorised provider with coverage of the specific market and channel; where no such
              observation exists, the cell stays empty. See <Link href="/sources">sources and method</Link> for the
              full provider list, update frequency and attribution.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
