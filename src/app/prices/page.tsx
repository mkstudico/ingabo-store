import Link from "next/link";
import type { Metadata } from "next";
import { Pagination } from "@/components/Pagination";
import { EmptyState } from "@/components/EmptyState";
import { PriceTable } from "@/components/PriceTable";
import { TrendCard } from "@/components/TrendCard";
import { dbUnavailableBanner, loadPageData } from "@/lib/page-data";
import { apiPriceQuerySchema, type ApiPriceQuery } from "@/schemas/price";
import { CHANNEL_LABELS, KIND_LABELS } from "@/lib/constants";
import { formatDateTime } from "@/lib/format";
import {
  getFilterOptions,
  getTrendSeries,
  listPrices,
  type FilterOptions,
  type Pagination as PageInfo,
  type PublicPrice,
  type TrendSeries,
} from "@/services/public-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Market prices",
  description:
    "Approved market prices for Rwanda — search and filter by product, category, district, market, channel and observation date.",
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const PAGE_SIZE = 25;

function buildQuery(raw: Record<string, string | string[] | undefined>): ApiPriceQuery {
  const flat: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "string" && v.trim() !== "") flat[k] = v.trim();
  }
  const parsed = apiPriceQuerySchema.safeParse({ ...flat, limit: String(PAGE_SIZE) });
  if (parsed.success) return parsed.data;
  // Invalid filters fall back to the unfiltered list instead of reflecting bad input.
  return apiPriceQuerySchema.parse({ limit: PAGE_SIZE });
}

export default async function PricesPage({ searchParams }: { searchParams: SearchParams }) {
  const raw = await searchParams;
  const query = buildQuery(raw);
  const [pricesRes, optionsRes] = await Promise.all([
    loadPageData<{ data: PublicPrice[]; pagination: PageInfo }>(() => listPrices(query)),
    loadPageData<FilterOptions>(() => getFilterOptions()),
  ]);
  const options = optionsRes.ok ? optionsRes.data : null;
  const prices = pricesRes.ok ? pricesRes.data.data : [];
  const pagination = pricesRes.ok ? pricesRes.data.pagination : null;

  const historyRes = await loadPageData<TrendSeries[]>(() =>
    getTrendSeries({
      productSlugs: query.product ? [query.product] : null,
      kinds: query.kind ? [query.kind] : ["market_observation", "international_benchmark", "official_tariff"],
      limitSeries: 3,
      pointsPerSeries: 60,
    }),
  );
  const history = historyRes.ok ? historyRes.data : [];

  const params: Record<string, string | undefined> = {
    q: query.q,
    product: query.product,
    category: query.category,
    district: query.district,
    market: query.market,
    channel: query.channel,
    kind: query.kind,
    source: query.source,
    from: query.from,
    to: query.to,
    sort: query.sort !== "newest" ? query.sort : undefined,
  };
  const hasFilters = Object.values(params).some(Boolean);
  const renderedAt = formatDateTime(new Date());

  return (
    <div className="container">
      <div className="page-head">
        <span className="eyebrow">Approved observations · updated continuously</span>
        <h1 style={{ marginTop: 10 }}>Market prices</h1>
        <p className="lede">
          Search and filter approved price observations by product, category, district, market, channel and
          observation date. Every row preserves its original amount, currency, unit, source and observation date;
          nothing is converted or averaged.
        </p>
      </div>

      {!pricesRes.ok && pricesRes.unavailable ? dbUnavailableBanner() : null}
      {!pricesRes.ok && !pricesRes.unavailable ? (
        <div className="banner banner-warning" role="status">
          Price data is temporarily unavailable. Please retry shortly.
        </div>
      ) : null}

      <form className="filters filter-grid" method="get" action="/prices" aria-label="Filter market prices">
        <div className="field field-wide">
          <label htmlFor="f-q">Search product</label>
          <input
            id="f-q"
            name="q"
            type="search"
            className="input"
            defaultValue={query.q ?? ""}
            placeholder="e.g. maize, beans, tomato"
            maxLength={80}
          />
        </div>
        <div className="field">
          <label htmlFor="f-product">Product</label>
          <select id="f-product" name="product" className="select" defaultValue={query.product ?? ""}>
            <option value="">All products</option>
            {options?.products.map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="f-category">Category</label>
          <select id="f-category" name="category" className="select" defaultValue={query.category ?? ""}>
            <option value="">All categories</option>
            {(options?.categories ?? []).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="f-district">District</label>
          <select id="f-district" name="district" className="select" defaultValue={query.district ?? ""}>
            <option value="">All districts</option>
            {(options?.districts ?? []).map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="f-market">Market</label>
          <select id="f-market" name="market" className="select" defaultValue={query.market ?? ""}>
            <option value="">All markets</option>
            {options?.markets.map((m) => (
              <option key={m.slug} value={m.slug}>
                {m.name}
                {m.district ? ` · ${m.district}` : ""}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="f-channel">Channel</label>
          <select id="f-channel" name="channel" className="select" defaultValue={query.channel ?? ""}>
            <option value="">All channels</option>
            {Object.entries(CHANNEL_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="f-kind">Record type</label>
          <select id="f-kind" name="kind" className="select" defaultValue={query.kind ?? ""}>
            <option value="">All types</option>
            {Object.entries(KIND_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="f-source">Source</label>
          <select id="f-source" name="source" className="select" defaultValue={query.source ?? ""}>
            <option value="">All sources</option>
            {options?.sources.map((s) => (
              <option key={s.code} value={s.code}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="f-from">Observed from</label>
          <input id="f-from" name="from" type="date" className="input" defaultValue={query.from ?? ""} />
        </div>
        <div className="field">
          <label htmlFor="f-to">Observed to</label>
          <input id="f-to" name="to" type="date" className="input" defaultValue={query.to ?? ""} />
        </div>
        <div className="field field-narrow">
          <label htmlFor="f-sort">Sort</label>
          <select id="f-sort" name="sort" className="select" defaultValue={query.sort}>
            <option value="newest">Newest observed</option>
            <option value="oldest">Oldest observed</option>
            <option value="updated">Recently updated</option>
          </select>
        </div>
        <div className="filters-actions">
          <button type="submit" className="btn btn-primary btn-sm">
            Apply filters
          </button>
          {hasFilters ? (
            <Link href="/prices" className="btn btn-ghost btn-sm">
              Reset
            </Link>
          ) : null}
        </div>
      </form>

      <p className="tiny muted filter-note">
        Page rendered {renderedAt} (Africa/Kigali). “Observed” is the original observation or tariff effective date
        from the source; “retrieved” is when Ingabo Store collected the record. A recent retrieval never changes an
        older observation date.
      </p>

      {prices.length > 0 ? (
        <>
          <PriceTable prices={prices} showKind />
          {pagination ? (
            <Pagination
              page={pagination.page}
              totalPages={pagination.totalPages}
              total={pagination.total}
              basePath="/prices"
              params={params}
            />
          ) : null}
        </>
      ) : pricesRes.ok ? (
        <EmptyState title="No approved observations match these filters">
          Try widening the search or resetting the filters. Observations that are pending review, rejected or
          quarantined are never shown publicly.
        </EmptyState>
      ) : null}

      {history.length > 0 ? (
        <section className="section" aria-labelledby="history-heading">
          <div className="section-head">
            <div>
              <span className="eyebrow">Historical comparison</span>
              <h2 id="history-heading" style={{ marginTop: 6 }}>
                Recorded price history{query.product ? ` for ${options?.products.find((p) => p.slug === query.product)?.name ?? query.product}` : ""}
              </h2>
              <p>
                Each chart contains one exact series: same product, market scope, channel, unit and currency.
                Change is shown only between the two most recent observations in that series.
              </p>
            </div>
            <Link href="/analytics" className="btn btn-ghost btn-sm">
              Full analytics →
            </Link>
          </div>
          <div className="trend-grid">
            {history.map((series) => (
              <TrendCard key={series.key} series={series} />
            ))}
          </div>
          {options ? (
            <p className="tiny muted" style={{ marginTop: 10 }}>
              Compare another product by filtering above, or open the dedicated{" "}
              <Link href="/commodities">agricultural commodities</Link> and <Link href="/food">food price</Link>{" "}
              overviews.
            </p>
          ) : null}
        </section>
      ) : null}

      <div className="banner banner-info" style={{ marginTop: 26 }}>
        <span>
          Need this programmatically? Use{" "}
          <code>GET /api/v1/prices?product=maize&amp;market=kimironko&amp;limit=50</code> or{" "}
          <Link href="/sources#api">read the API reference</Link>.
        </span>
      </div>
    </div>
  );
}
