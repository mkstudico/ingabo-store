import Link from "next/link";
import type { Metadata } from "next";
import { EmptyState } from "@/components/EmptyState";
import { FreshnessBadge } from "@/components/FreshnessBadge";
import { PriceTable } from "@/components/PriceTable";
import { TrendCard } from "@/components/TrendCard";
import { dbUnavailableBanner, loadPageData } from "@/lib/page-data";
import {
  AGRICULTURE_COMMODITY_SLUGS,
  FOOD_PRODUCT_SLUGS,
} from "@/lib/constants";
import { formatDateOnly, formatDateTime } from "@/lib/format";
import {
  getFuelBoard,
  getHealth,
  getTrendSeries,
  listBenchmarks,
  listLatestPrices,
  type FuelEntry,
  type HealthPayload,
  type PublicPrice,
  type TrendSeries,
} from "@/services/public-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Rwanda price intelligence",
  description:
    "Observed Rwanda market prices, agricultural commodity and food price overviews, official fuel tariffs, international benchmarks and historical price analytics — every figure with its source and observation date.",
};

const AGRI_SET = new Set<string>(AGRICULTURE_COMMODITY_SLUGS);
const FOOD_SET = new Set<string>(FOOD_PRODUCT_SLUGS);

const AGRI_SHORT: Record<string, { name: string; note: string }> = {
  coffee: { name: "Coffee", note: "Export crop; local observations where approved, plus international benchmark." },
  tea: { name: "Tea", note: "Smallholder tea; local observations where approved, plus international benchmark." },
  cocoa: { name: "Cocoa", note: "Tracked as an international benchmark; no local cocoa price is invented." },
  wheat: { name: "Wheat", note: "Mostly imported and milled locally; benchmark shown separately." },
  maize: { name: "Maize", note: "Staple grain; local market observations and benchmark kept separate." },
};

const FOOD_SHORT: Record<string, string> = {
  rice: "Rice",
  beans: "Beans",
  maize: "Maize",
  potatoes: "Potatoes",
  tomatoes: "Tomatoes",
  onions: "Onions",
  "cooking-oil": "Cooking oil",
  sugar: "Sugar",
  flour: "Flour",
  "fruits-vegetables": "Fruits & vegetables",
};

function latestFor(prices: PublicPrice[], slug: string): PublicPrice | null {
  return prices.find((p) => p.product?.slug === slug) ?? null;
}

export default async function HomePage() {
  const [marketRes, benchmarksRes, fuelRes, trendsRes, healthRes] = await Promise.all([
    loadPageData<{ data: PublicPrice[] }>(() => listLatestPrices({ kind: "market_observation", limit: 100 })),
    loadPageData<{ data: PublicPrice[] }>(() => listBenchmarks({ limit: 8 })),
    loadPageData<FuelEntry[]>(() => getFuelBoard()),
    loadPageData<TrendSeries[]>(() =>
      getTrendSeries({ kinds: ["market_observation", "international_benchmark"], limitSeries: 3, pointsPerSeries: 60 }),
    ),
    loadPageData<HealthPayload>(() => getHealth()),
  ]);

  const market = marketRes.ok ? marketRes.data.data : [];
  const benchmarks = benchmarksRes.ok ? benchmarksRes.data.data : [];
  const fuel = fuelRes.ok ? fuelRes.data.filter((entry) => entry.latest) : [];
  const trends = trendsRes.ok ? trendsRes.data : [];
  const health = healthRes.ok ? healthRes.data : null;

  const latest = market.slice(0, 8);
  const foodPrices = market.filter((p) => FOOD_SET.has(p.product?.slug ?? ""));
  const agriPrices = market.filter((p) => AGRI_SET.has(p.product?.slug ?? "") && p.product?.category === "Agriculture");
  const unavailable =
    (!marketRes.ok && marketRes.unavailable) ||
    (!healthRes.ok && healthRes.unavailable);
  const renderedAt = formatDateTime(new Date());

  return (
    <>
      <section className="hero">
        <div className="container hero-grid">
          <div>
            <span className="eyebrow">Rwanda price intelligence · approved records only</span>
            <h1>
              Prices you can trace <span className="accent">to their source.</span>
            </h1>
            <p className="lede hero-lede">
              Ingabo Store collects market prices, official fuel tariffs, statistical releases and international
              commodity benchmarks from named sources. Every figure keeps its original unit, currency, observation
              date, channel and freshness — with no estimates, no silent conversions and no invented values.
            </p>
            <div className="hero-actions">
              <Link href="/prices" className="btn btn-primary">
                Browse market prices
              </Link>
              <Link href="/commodities" className="btn btn-ghost">
                Commodities
              </Link>
              <Link href="/analytics" className="btn btn-ghost">
                Analytics
              </Link>
            </div>
            <div className="hero-stats" aria-label="Platform coverage">
              <div className="stat">
                <div className="stat-value num">{health ? health.counts.approvedObservations.toLocaleString("en-GB") : "—"}</div>
                <div className="stat-label">Approved observations</div>
              </div>
              <div className="stat">
                <div className="stat-value num">{health ? health.counts.products : "—"}</div>
                <div className="stat-label">Tracked products</div>
              </div>
              <div className="stat">
                <div className="stat-value num">{health ? health.counts.markets : "—"}</div>
                <div className="stat-label">Markets</div>
              </div>
              <div className="stat">
                <div className="stat-value num">{health ? health.counts.sources : "—"}</div>
                <div className="stat-label">Configured sources</div>
              </div>
            </div>
          </div>

          <aside className="contract-card" aria-label="Illustrative public API response shape">
            <div className="cc-head">
              <span className="cc-title">Public API · v1 · response shape</span>
              <span className="cc-dot">approved records only</span>
            </div>
            <pre>
              <span className="m">GET</span> <span className="k">/api/v1/prices/latest?product=maize</span>
              {"\n\n"}
              {"{"}
              {"\n  "}
              <span className="k">"success"</span>: <span className="s">true</span>,
              {"\n  "}
              <span className="k">"data"</span>: [{"{"}
              {"\n    "}
              <span className="k">"product"</span>: {"{"} <span className="k">"slug"</span>: <span className="s">"&lt;product&gt;"</span>, <span className="k">"name"</span>: <span className="s">"&lt;name&gt;"</span> {"}"},
              {"\n    "}
              <span className="k">"market"</span>: {"{"} <span className="k">"name"</span>: <span className="s">"&lt;market&gt;"</span>, <span className="k">"district"</span>: <span className="s">"&lt;district&gt;"</span> {"}"},
              {"\n    "}
              <span className="k">"price"</span>: {"{"} <span className="k">"amount"</span>: <span className="s">"&lt;decimal string&gt;"</span>, <span className="k">"currency"</span>: <span className="s">"RWF"</span>, <span className="k">"unit"</span>: <span className="s">"&lt;unit&gt;"</span> {"}"},
              {"\n    "}
              <span className="k">"channel"</span>: <span className="s">"&lt;retail|wholesale|farmgate&gt;"</span>,
              {"\n    "}
              <span className="k">"observationDate"</span>: <span className="s">"&lt;ISO date&gt;"</span>,
              {"\n    "}
              <span className="k">"freshness"</span>: {"{"} <span className="k">"status"</span>: <span className="s">"&lt;status&gt;"</span>, <span className="k">"reason"</span>: <span className="s">"&lt;text&gt;"</span> {"}"},
              {"\n    "}
              <span className="k">"source"</span>: {"{"} <span className="k">"code"</span>: <span className="s">"&lt;code&gt;"</span>, <span className="k">"name"</span>: <span className="s">"&lt;name&gt;"</span> {"}"}
              {"\n  "}
              {"}"}],
              {"\n  "}
              <span className="k">"lastUpdated"</span>: <span className="s">"&lt;response time, not an observation date&gt;"</span>
              {"\n"}
              {"}"}
            </pre>
            <div className="cc-foot">
              <span className="cc-pill">Decimal strings</span>
              <span className="cc-pill">ISO dates</span>
              <span className="cc-pill">5-min cache</span>
              <span className="cc-pill">Rate limited</span>
            </div>
          </aside>
        </div>
      </section>

      <div className="container">
        {unavailable ? dbUnavailableBanner() : null}
        {!unavailable && (!marketRes.ok || !healthRes.ok) ? (
          <div className="banner banner-warning" role="status" style={{ marginTop: 16 }}>
            Some platform data could not be loaded just now. Only approved observations that loaded successfully are
            shown below; no unverified numbers are displayed.
          </div>
        ) : null}
      </div>

      <section className="section" aria-labelledby="home-latest-prices">
        <div className="container">
          <div className="section-head">
            <div>
              <span className="eyebrow">Latest approved observations</span>
              <h2 id="home-latest-prices">Rwanda market prices</h2>
              <p>
                The most recent approved market observations across products, markets and channels. “Observed” is the
                original source date; “retrieved” is when Ingabo Store collected the record.
              </p>
            </div>
            <Link href="/prices" className="btn btn-ghost btn-sm">
              All market prices →
            </Link>
          </div>
          {latest.length > 0 ? (
            <PriceTable prices={latest} showKind />
          ) : marketRes.ok ? (
            <EmptyState title="No approved market observations yet">
              Market prices appear once an authorised Rwandan source has been collected and reviewed. Pending,
              rejected and quarantined records are never displayed as public prices.
            </EmptyState>
          ) : !unavailable ? (
            <div className="banner banner-warning" role="status">
              Market prices are temporarily unavailable. Please retry shortly.
            </div>
          ) : null}
        </div>
      </section>

      <section className="section" aria-labelledby="home-agri">
        <div className="container">
          <div className="section-head">
            <div>
              <span className="eyebrow">Agriculture</span>
              <h2 id="home-agri">Agricultural commodity overview</h2>
              <p>
                Local observations for coffee, tea, wheat and maize are shown only when an approved Rwandan source
                exists. International benchmarks are kept in a separate series and never converted into RWF.
              </p>
            </div>
            <div className="row">
              <Link href="/commodities" className="btn btn-ghost btn-sm">
                Commodities →
              </Link>
              <Link href="/benchmarks" className="btn btn-ghost btn-sm">
                Benchmarks →
              </Link>
            </div>
          </div>
          <div className="commodity-grid">
            {AGRICULTURE_COMMODITY_SLUGS.map((slug) => {
              const meta = AGRI_SHORT[slug];
              const local = latestFor(agriPrices, slug);
              const benchmark = latestFor(benchmarks, slug);
              return (
                <article className="commodity-card" key={slug}>
                  <div className="commodity-card-head">
                    <h3>
                      <Link href={`/commodities#${slug}`}>{meta.name}</Link>
                    </h3>
                    <span className="badge kind-badge">{local ? "Local observed" : "Benchmark only"}</span>
                  </div>
                  <p className="small muted">{meta.note}</p>
                  <dl className="commodity-stats">
                    <div>
                      <dt>Rwandan observation</dt>
                      <dd className="num">
                        {local ? (
                          <>
                            {local.price.amountFormatted} {local.price.currency}/{local.price.unit}
                            <span className="commodity-sub">
                              {local.market?.name ?? "Rwanda"} · {local.channelLabel} · {local.observationDate ? formatDateOnly(local.observationDate) : "date not stated"}
                            </span>
                          </>
                        ) : (
                          <span className="muted">No approved local observation</span>
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>International benchmark</dt>
                      <dd className="num">
                        {benchmark ? (
                          <>
                            {benchmark.price.amountFormatted} {benchmark.price.currency}/{benchmark.price.unit}
                            <span className="commodity-sub">
                              {benchmark.source.name} · {benchmark.observationDate ? formatDateOnly(benchmark.observationDate) : "date not stated"}
                            </span>
                          </>
                        ) : (
                          <span className="muted">No approved benchmark</span>
                        )}
                      </dd>
                    </div>
                  </dl>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="home-food">
        <div className="container">
          <div className="section-head">
            <div>
              <span className="eyebrow">Food</span>
              <h2 id="home-food">Food price overview</h2>
              <p>
                Staple foods and fresh produce. Each item below shows the most recent approved observation loaded for
                that product — select an item for all markets, units and dates.
              </p>
            </div>
            <Link href="/food" className="btn btn-ghost btn-sm">
              Food prices &amp; market comparison →
            </Link>
          </div>
          {marketRes.ok ? (
            <div className="product-chip-grid">
              {FOOD_PRODUCT_SLUGS.map((slug) => {
                const price = latestFor(foodPrices, slug);
                return (
                  <Link key={slug} href={`/prices?product=${slug}`} className="product-chip">
                    <span className="product-chip-name">{FOOD_SHORT[slug] ?? slug}</span>
                    <span className="product-chip-meta num">
                      {price
                        ? `${formatDateOnly(price.observationDate)} · ${price.price.currency} ${price.price.amountFormatted}/${price.price.unit}`
                        : "No approved observation yet"}
                    </span>
                    {price ? (
                      <span className="product-chip-meta">
                        {price.market?.name ?? "Rwanda"} · {price.channelLabel}
                      </span>
                    ) : null}
                  </Link>
                );
              })}
            </div>
          ) : (
            <EmptyState title="Food price overview is unavailable">
              The data store could not be reached. Rather than showing stale or assumed figures, this section stays
              empty until approved observations can be loaded.
            </EmptyState>
          )}
        </div>
      </section>

      <section className="section" aria-labelledby="home-fuel">
        <div className="container">
          <div className="section-head">
            <div>
              <span className="eyebrow">Regulated prices · RURA</span>
              <h2 id="home-fuel">Fuel price overview</h2>
              <p>
                Official Rwandan fuel tariffs extracted from RURA publications and approved by a human reviewer.
                Amounts stay in the tariff&apos;s original unit — cylinder sizes and kilograms are never mixed.
              </p>
            </div>
            <Link href="/fuel" className="btn btn-ghost btn-sm">
              Fuel detail &amp; effective dates →
            </Link>
          </div>
          {fuel.length > 0 ? (
            <div className="fuel-grid">
              {fuel.map((entry) => {
                const p = entry.latest!;
                return (
                  <div className="fuel-card" key={entry.productSlug}>
                    <div className="row" style={{ justifyContent: "space-between" }}>
                      <h3>{p.product?.name ?? entry.productName}</h3>
                      <FreshnessBadge freshness={p.freshness} showDot={false} />
                    </div>
                    <div className="fuel-amount">
                      <span className="fuel-value">{p.price.amountFormatted}</span>
                      <span className="fuel-currency">{p.price.currency}</span>
                      <span className="fuel-unit">/ {p.price.unit}</span>
                    </div>
                    <div className="fuel-meta">
                      <span>
                        Effective from: <strong>{formatDateOnly(p.effectiveFrom ?? p.observationDate)}</strong>
                      </span>
                      <span>
                        Source: <strong>{p.source.name}</strong>
                      </span>
                      <span>
                        Retrieved: <strong>{p.retrievedAt ? formatDateOnly(p.retrievedAt) : "—"}</strong>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : fuelRes.ok ? (
            <EmptyState title="No approved fuel tariffs yet">
              When RURA publishes a new tariff document, it is archived unchanged and extracted candidates remain
              pending until a reviewer confirms them against the original.
            </EmptyState>
          ) : (
            <div className="banner banner-warning" role="status">
              Fuel tariffs are temporarily unavailable. Please retry shortly.
            </div>
          )}
        </div>
      </section>

      <section className="section" aria-labelledby="home-benchmarks">
        <div className="container">
          <div className="section-head">
            <div>
              <span className="eyebrow">International context · World Bank Pink Sheet</span>
              <h2 id="home-benchmarks">International commodity benchmarks</h2>
              <p>
                Monthly international reference prices in US dollars per kilogram or tonne. These are not Rwandan
                market prices and are not converted into Rwandan francs.
              </p>
            </div>
            <Link href="/benchmarks" className="btn btn-ghost btn-sm">
              All benchmarks →
            </Link>
          </div>
          {benchmarks.length > 0 ? (
            <PriceTable prices={benchmarks} />
          ) : benchmarksRes.ok ? (
            <EmptyState title="No approved benchmarks yet">
              Benchmarks appear after a World Bank publication has been collected, validated and approved.
            </EmptyState>
          ) : (
            <div className="banner banner-warning" role="status">
              International benchmarks are temporarily unavailable. Please retry shortly.
            </div>
          )}
        </div>
      </section>

      <section className="section" aria-labelledby="home-trends">
        <div className="container">
          <div className="section-head">
            <div>
              <span className="eyebrow">Market trends &amp; historical charts</span>
              <h2 id="home-trends">Price movements over time</h2>
              <p>
                Each chart is one exact series — same product, market scope, channel, unit and source. Change is
                computed only between two observed values in that series; no interpolation or forecast is applied.
              </p>
            </div>
            <Link href="/analytics" className="btn btn-ghost btn-sm">
              Full analytics &amp; methodology →
            </Link>
          </div>
          {trends.length > 0 ? (
            <div className="trend-grid">
              {trends.map((series) => (
                <TrendCard key={series.key} series={series} />
              ))}
            </div>
          ) : trendsRes.ok ? (
            <EmptyState title="Not enough approved history to chart yet">
              A trend chart requires at least two approved observations on different dates in the same series. Single
              observations are never expanded into a trend.
            </EmptyState>
          ) : (
            <div className="banner banner-warning" role="status">
              Historical series are temporarily unavailable. Please retry shortly.
            </div>
          )}
        </div>
      </section>

      <section className="section" aria-labelledby="home-sources">
        <div className="container">
          <div className="section-head">
            <div>
              <span className="eyebrow">Data sources &amp; update information</span>
              <h2 id="home-sources">What is current, what is waiting</h2>
              <p>
                Freshness is shown separately from correctness and describes how old an observation is against each
                source&apos;s update policy. Pending records are never shown as prices.
              </p>
            </div>
            <div className="row">
              <Link href="/sources" className="btn btn-ghost btn-sm">
                Source status &amp; API →
              </Link>
              <Link href="/about" className="btn btn-ghost btn-sm">
                About &amp; limitations →
              </Link>
            </div>
          </div>

          {health && health.freshness.length > 0 ? (
            <>
              <div className="freshness-grid">
                {health.freshness.map((item) => (
                  <div className="freshness-tile" key={`${item.sourceCode}-${item.kind}`}>
                    <div className="ft-top">
                      <span className="ft-source">{item.sourceName}</span>
                      <FreshnessBadge
                        freshness={{
                          status: item.status as never,
                          label: item.status.charAt(0).toUpperCase() + item.status.slice(1),
                          reason: `Latest observation: ${item.latestObservationDate ?? "none"}`,
                        }}
                      />
                    </div>
                    <span className="ft-kind">
                      {item.kindLabel} · {item.mode} policy
                    </span>
                    <span className="ft-meta">
                      Latest observation: {item.latestObservationDate ?? "—"} · {item.observationCount} approved
                    </span>
                  </div>
                ))}
              </div>
              <p className="tiny muted" style={{ marginTop: 12 }}>
                Page rendered {renderedAt} (Africa/Kigali) from approved records only.
                {health.lastSyncBySource.length > 0
                  ? ` Last collection attempts recorded for ${health.lastSyncBySource.map((s) => s.source).join(", ")}.`
                  : ""}{" "}
                <Link href="/about">Read how dates and updates are defined →</Link>
              </p>
            </>
          ) : (
            <EmptyState title="Provider status is not available yet">
              Freshness and update information appears once the data store is connected and providers have reported
              records. See <Link href="/about">About &amp; data sources</Link> for the configured providers and their
              collection methods.
            </EmptyState>
          )}
        </div>
      </section>
    </>
  );
}
