import { getSql } from "@/lib/db";
import {
  CHANNEL_LABELS,
  KIND_LABELS,
  SITE_TIMEZONE,
} from "@/lib/constants";
import {
  computeFreshness,
  type FreshnessMode,
  type FreshnessPolicy,
  type FreshnessResult,
  type ObservationKind,
} from "@/lib/freshness";
import { formatAmount } from "@/lib/format";
import { computeChange, type PriceChange } from "@/lib/change";
import { computeCommodityAnalytics, type CommodityAnalytics } from "@/lib/commodity-analytics";
import type {
  ApiBenchmarksQuery,
  ApiLatestQuery,
  ApiMarketsQuery,
  ApiPriceQuery,
  ApiProductsQuery,
} from "@/schemas/price";

export type PublicPrice = {
  id: string;
  product: {
    id: string;
    slug: string;
    name: string;
    category: string;
    defaultUnit: string;
  } | null;
  market: {
    id: string;
    slug: string;
    name: string;
    district: string | null;
    province: string | null;
  } | null;
  price: {
    amount: string;
    amountFormatted: string;
    currency: string;
    unit: string;
  };
  kind: string;
  kindLabel: string;
  channel: string;
  channelLabel: string;
  observationDate: string | null;
  publishedAt: string | null;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  retrievedAt: string | null;
  freshness: FreshnessResult;
  source: {
    code: string;
    name: string;
    url: string | null;
    attribution: string | null;
  };
  variety: string | null;
  grade: string | null;
  sourceUrl: string | null;
};

export type Pagination = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

type ObservationRow = {
  id: string;
  external_id: string;
  kind: ObservationKind;
  channel: string;
  price: string;
  currency: string;
  unit: string;
  observation_date: string | null;
  published_at: Date | null;
  effective_from: Date | null;
  effective_to: Date | null;
  retrieved_at: Date | null;
  variety: string | null;
  grade: string | null;
  source_url: string | null;
  product_id: string | null;
  product_slug: string | null;
  product_name: string | null;
  product_category: string | null;
  product_default_unit: string | null;
  market_id: string | null;
  market_slug: string | null;
  market_name: string | null;
  market_district: string | null;
  market_province: string | null;
  source_code: string;
  source_name: string;
  source_base_url: string | null;
  source_attribution: string | null;
  freshness_mode: FreshnessMode | null;
  freshness_max_age_days: number | null;
};

const OBSERVATION_SELECT = `
  po.id, po.external_id, po.kind::text AS kind, po.channel::text AS channel,
  po.price::text AS price, po.currency, po.unit,
  po.observation_date::text AS observation_date,
  po.published_at, po.effective_from, po.effective_to, po.retrieved_at,
  po.variety, po.grade, po.source_url,
  p.id AS product_id, p.slug AS product_slug, p.name AS product_name,
  p.category AS product_category, p.default_unit AS product_default_unit,
  m.id AS market_id, m.slug AS market_slug, m.name AS market_name,
  m.district AS market_district, m.province AS market_province,
  ds.code AS source_code, ds.name AS source_name, ds.base_url AS source_base_url,
  ds.attribution_text AS source_attribution,
  fp.mode::text AS freshness_mode, fp.max_age_days AS freshness_max_age_days
`;

const OBSERVATION_FROM = `
  FROM price_observations po
  JOIN data_sources ds ON ds.id = po.source_id
  LEFT JOIN products p ON p.id = po.product_id
  LEFT JOIN markets m ON m.id = po.market_id
  LEFT JOIN freshness_policies fp ON fp.source_id = po.source_id AND fp.kind = po.kind
`;

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function freshnessPolicyFor(sourceCode: string, row: ObservationRow): FreshnessPolicy | null {
  if (!row.freshness_mode) return null;
  // Only HAPI is configured for daily market observations; everything else follows its policy row.
  void sourceCode;
  return {
    kind: row.kind,
    mode: row.freshness_mode,
    maxAgeDays: row.freshness_max_age_days,
  };
}

function mapObservation(row: ObservationRow): PublicPrice {
  const policy = freshnessPolicyFor(row.source_code, row);
  const freshness = computeFreshness(policy, {
    kind: row.kind,
    observationDate: row.observation_date,
    publishedAt: row.published_at,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    retrievedAt: row.retrieved_at,
  });
  return {
    id: row.id,
    product: row.product_id
      ? {
          id: row.product_id,
          slug: row.product_slug ?? "",
          name: row.product_name ?? "",
          category: row.product_category ?? "",
          defaultUnit: row.product_default_unit ?? "",
        }
      : null,
    market: row.market_id
      ? {
          id: row.market_id,
          slug: row.market_slug ?? "",
          name: row.market_name ?? "",
          district: row.market_district,
          province: row.market_province,
        }
      : null,
    price: {
      amount: row.price,
      amountFormatted: formatAmount(row.price),
      currency: row.currency.trim(),
      unit: row.unit,
    },
    kind: row.kind,
    kindLabel: KIND_LABELS[row.kind] ?? row.kind,
    channel: row.channel,
    channelLabel: CHANNEL_LABELS[row.channel] ?? row.channel,
    observationDate: row.observation_date,
    publishedAt: iso(row.published_at),
    effectiveFrom: iso(row.effective_from),
    effectiveTo: iso(row.effective_to),
    retrievedAt: iso(row.retrieved_at),
    freshness,
    source: {
      code: row.source_code,
      name: row.source_name,
      url: row.source_base_url,
      attribution: row.source_attribution,
    },
    variety: row.variety,
    grade: row.grade,
    sourceUrl: row.source_url,
  };
}

function pagination(page: number, limit: number, total: number): Pagination {
  return { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) };
}

/** Public price list. Always restricted to approved observations. */
export async function listPrices(
  query: ApiPriceQuery,
  opts: { kind?: ObservationKind } = {},
): Promise<{ data: PublicPrice[]; pagination: Pagination }> {
  const sql = getSql();
  const product = query.product?.toLowerCase() ?? null;
  const q = query.q ? `%${query.q.replace(/[\\%_]/g, "\\$&")}%` : null;
  const category = query.category ?? null;
  const market = query.market?.toLowerCase() ?? null;
  const district = query.district ?? null;
  const channel = query.channel ?? null;
  const kind = opts.kind ?? query.kind ?? null;
  const source = query.source?.toLowerCase() ?? null;
  const from = query.from ?? null;
  const to = query.to ?? null;
  const offset = (query.page - 1) * query.limit;

  const where = sql`
    po.review_status = 'approved'
    AND (${q}::text IS NULL OR p.name ILIKE ${q} ESCAPE '\\' OR COALESCE(p.slug, '') ILIKE ${q} ESCAPE '\\')
    AND (${product}::text IS NULL OR p.slug = ${product})
    AND (${category}::text IS NULL OR lower(p.category) = lower(${category}))
    AND (${market}::text IS NULL OR m.slug = ${market})
    AND (${district}::text IS NULL OR lower(m.district) = lower(${district}))
    AND (${channel}::text IS NULL OR po.channel::text = ${channel})
    AND (${kind}::text IS NULL OR po.kind::text = ${kind})
    AND (${source}::text IS NULL OR ds.code = ${source})
    AND (${from}::text IS NULL OR po.observation_date >= ${from}::date)
    AND (${to}::text IS NULL OR po.observation_date <= ${to}::date)
  `;

  const orderBy =
    query.sort === "oldest"
      ? sql`po.observation_date ASC NULLS LAST, po.retrieved_at ASC, po.id ASC`
      : query.sort === "updated"
        ? sql`po.updated_at DESC, po.retrieved_at DESC, po.id DESC`
        : sql`po.observation_date DESC NULLS LAST, po.retrieved_at DESC, po.id DESC`;

  const rows = await sql<ObservationRow[]>`
    SELECT ${sql.unsafe(OBSERVATION_SELECT)}
    ${sql.unsafe(OBSERVATION_FROM)}
    WHERE ${where}
    ORDER BY ${orderBy}
    LIMIT ${query.limit} OFFSET ${offset}
  `;
  const countRows = await sql<{ total: string }[]>`
    SELECT count(*)::text AS total
    ${sql.unsafe(OBSERVATION_FROM)}
    WHERE ${where}
  `;
  const total = Number(countRows[0]?.total ?? "0");
  return { data: rows.map(mapObservation), pagination: pagination(query.page, query.limit, total) };
}

/** Latest approved observation per product + market + channel + unit + kind (+ source). */
export async function listLatestPrices(
  query: ApiLatestQuery,
): Promise<{ data: PublicPrice[] }> {
  const sql = getSql();
  const product = query.product?.toLowerCase() ?? null;
  const category = query.category ?? null;
  const kind = query.kind ?? null;
  const source = query.source?.toLowerCase() ?? null;

  const rows = await sql<ObservationRow[]>`
    SELECT * FROM (
      SELECT DISTINCT ON (po.product_id, po.market_id, po.channel, po.unit, po.kind, po.source_id)
        ${sql.unsafe(OBSERVATION_SELECT)}
      ${sql.unsafe(OBSERVATION_FROM)}
      WHERE po.review_status = 'approved'
        AND (${product}::text IS NULL OR p.slug = ${product})
        AND (${category}::text IS NULL OR lower(p.category) = lower(${category}))
        AND (${kind}::text IS NULL OR po.kind::text = ${kind})
        AND (${source}::text IS NULL OR ds.code = ${source})
      ORDER BY po.product_id, po.market_id, po.channel, po.unit, po.kind, po.source_id,
               po.observation_date DESC NULLS LAST, po.retrieved_at DESC, po.id DESC
    ) latest
    ORDER BY latest.observation_date DESC NULLS LAST, latest.retrieved_at DESC
    LIMIT ${query.limit}
  `;
  return { data: rows.map(mapObservation) };
}

/** Single public observation by id. Pending/rejected records are never returned. */
export async function getPublicPriceById(id: string): Promise<PublicPrice | null> {
  const sql = getSql();
  const rows = await sql<ObservationRow[]>`
    SELECT ${sql.unsafe(OBSERVATION_SELECT)}
    ${sql.unsafe(OBSERVATION_FROM)}
    WHERE po.id = ${id}::uuid AND po.review_status = 'approved'
    LIMIT 1
  `;
  return rows[0] ? mapObservation(rows[0]) : null;
}

export type FreshnessBoardItem = {
  sourceCode: string;
  sourceName: string;
  kind: ObservationKind;
  kindLabel: string;
  mode: FreshnessMode;
  maxAgeDays: number | null;
  latestObservationDate: string | null;
  latestRetrievedAt: string | null;
  observationCount: number;
  status: string;
};

export type PublicProduct = {
  id: string;
  slug: string;
  name: string;
  category: string;
  defaultUnit: string;
  description: string | null;
  observationCount: number;
  latestObservationDate: string | null;
};

export async function listProducts(
  query: ApiProductsQuery,
): Promise<{ data: PublicProduct[]; pagination: Pagination }> {
  const sql = getSql();
  const category = query.category ?? null;
  const q = query.q ?? null;
  const offset = (query.page - 1) * query.limit;

  const rows = await sql<
    {
      id: string;
      slug: string;
      name: string;
      category: string;
      default_unit: string;
      description: string | null;
      observation_count: number;
      latest_observation_date: string | null;
      total: string;
    }[]
  >`
    SELECT p.id, p.slug, p.name, p.category, p.default_unit, p.description,
           count(po.id) FILTER (WHERE po.review_status = 'approved')::int AS observation_count,
           max(po.observation_date) FILTER (WHERE po.review_status = 'approved')::text AS latest_observation_date,
           count(*) OVER()::text AS total
    FROM products p
    LEFT JOIN price_observations po ON po.product_id = p.id
    WHERE p.active = TRUE
      AND (${category}::text IS NULL OR lower(p.category) = lower(${category}))
      AND (${q}::text IS NULL OR p.name ILIKE '%' || ${q} || '%' OR p.slug ILIKE '%' || ${q} || '%')
    GROUP BY p.id
    ORDER BY
      CASE p.category WHEN 'Agriculture' THEN 1 WHEN 'Food' THEN 2 WHEN 'Fuel' THEN 3
        WHEN 'Energy' THEN 4 ELSE 5 END,
      CASE WHEN count(po.id) FILTER (WHERE po.review_status = 'approved') > 0 THEN 0 ELSE 1 END,
      p.name ASC
    LIMIT ${query.limit} OFFSET ${offset}
  `;
  const total = rows[0] ? Number(rows[0].total) : 0;
  return {
    data: rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      name: r.name,
      category: r.category,
      defaultUnit: r.default_unit,
      description: r.description,
      observationCount: r.observation_count,
      latestObservationDate: r.latest_observation_date,
    })),
    pagination: pagination(query.page, query.limit, total),
  };
}

export type PublicCategory = {
  slug: string;
  name: string;
  productCount: number;
  observationCount: number;
};

export async function listCategories(): Promise<PublicCategory[]> {
  const sql = getSql();
  const rows = await sql<
    { category: string; product_count: number; observation_count: number }[]
  >`
    SELECT p.category,
           count(DISTINCT p.id)::int AS product_count,
           count(po.id) FILTER (WHERE po.review_status = 'approved')::int AS observation_count
    FROM products p
    LEFT JOIN price_observations po ON po.product_id = p.id
    WHERE p.active = TRUE
    GROUP BY p.category
    ORDER BY CASE p.category WHEN 'Agriculture' THEN 1 WHEN 'Food' THEN 2 WHEN 'Fuel' THEN 3
      WHEN 'Energy' THEN 4 ELSE 5 END, p.category
  `;
  return rows.map((r) => ({
    slug: r.category.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    name: r.category,
    productCount: r.product_count,
    observationCount: r.observation_count,
  }));
}

export type PublicMarket = {
  id: string;
  slug: string;
  name: string;
  district: string | null;
  province: string | null;
  observationCount: number;
  latestObservationDate: string | null;
};

export async function listMarkets(
  query: ApiMarketsQuery,
): Promise<{ data: PublicMarket[]; pagination: Pagination }> {
  const sql = getSql();
  const district = query.district ?? null;
  const province = query.province ?? null;
  const offset = (query.page - 1) * query.limit;
  const rows = await sql<
    {
      id: string;
      slug: string;
      name: string;
      district: string | null;
      province: string | null;
      observation_count: number;
      latest_observation_date: string | null;
      total: string;
    }[]
  >`
    SELECT m.id, m.slug, m.name, m.district, m.province,
           count(po.id) FILTER (WHERE po.review_status = 'approved')::int AS observation_count,
           max(po.observation_date) FILTER (WHERE po.review_status = 'approved')::text AS latest_observation_date,
           count(*) OVER()::text AS total
    FROM markets m
    LEFT JOIN price_observations po ON po.market_id = m.id
    WHERE m.active = TRUE
      AND (${district}::text IS NULL OR lower(m.district) = lower(${district}))
      AND (${province}::text IS NULL OR lower(m.province) = lower(${province}))
    GROUP BY m.id
    ORDER BY m.name ASC
    LIMIT ${query.limit} OFFSET ${offset}
  `;
  const total = rows[0] ? Number(rows[0].total) : 0;
  return {
    data: rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      name: r.name,
      district: r.district,
      province: r.province,
      observationCount: r.observation_count,
      latestObservationDate: r.latest_observation_date,
    })),
    pagination: pagination(query.page, query.limit, total),
  };
}

/** Latest approved international benchmark per product. */
export async function listBenchmarks(
  query: ApiBenchmarksQuery,
): Promise<{ data: PublicPrice[] }> {
  const sql = getSql();
  const product = query.product?.toLowerCase() ?? null;
  const rows = await sql<ObservationRow[]>`
    SELECT * FROM (
      SELECT DISTINCT ON (po.product_id, po.unit, po.channel)
        ${sql.unsafe(OBSERVATION_SELECT)}
      ${sql.unsafe(OBSERVATION_FROM)}
      WHERE po.review_status = 'approved'
        AND po.kind = 'international_benchmark'
        AND (${product}::text IS NULL OR p.slug = ${product})
      ORDER BY po.product_id, po.unit, po.channel,
               po.observation_date DESC NULLS LAST, po.published_at DESC NULLS LAST, po.id DESC
    ) latest
    ORDER BY latest.product_name ASC NULLS LAST, latest.observation_date DESC NULLS LAST
    LIMIT ${query.limit}
  `;
  return { data: rows.map(mapObservation) };
}

export type FuelEntry = {
  productSlug: string;
  productName: string;
  latest: PublicPrice | null;
  history: PublicPrice[];
};

/** Latest approved official tariff per fuel product plus recent tariff history. */
export async function getFuelBoard(): Promise<FuelEntry[]> {
  const sql = getSql();
  const rows = await sql<ObservationRow[]>`
    SELECT ${sql.unsafe(OBSERVATION_SELECT)}
    ${sql.unsafe(OBSERVATION_FROM)}
    WHERE po.review_status = 'approved'
      AND po.kind = 'official_tariff'
      AND p.slug IN ('petrol', 'diesel', 'kerosene', 'lpg')
    ORDER BY po.product_id, po.effective_from DESC NULLS LAST, po.observation_date DESC NULLS LAST, po.id DESC
    LIMIT 200
  `;
  const mapped = rows.map(mapObservation);
  const order = ["petrol", "diesel", "kerosene", "lpg"];
  const entries: FuelEntry[] = order.map((slug) => {
    const items = mapped.filter((p) => p.product?.slug === slug);
    // Prefer a tariff currently in effect; otherwise the most recent approved one.
    const active = items.find((p) => p.freshness.status === "current") ?? items[0] ?? null;
    return {
      productSlug: slug,
      productName: active?.product?.name ?? slug.charAt(0).toUpperCase() + slug.slice(1),
      latest: active,
      history: items.filter((p) => p.id !== active?.id).slice(0, 6),
    };
  });
  return entries;
}

export type PublicSource = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  baseUrl: string | null;
  status: string;
  licenseName: string | null;
  attributionText: string | null;
  redistributionApproved: boolean;
  updateFrequency: string | null;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastObservationDate: string | null;
  lastError: string | null;
  approvedObservations: number;
  pendingObservations: number;
  freshnessPolicies: Array<{
    kind: ObservationKind;
    kindLabel: string;
    mode: FreshnessMode;
    maxAgeDays: number | null;
    notes: string | null;
  }>;
};

export async function listSources(): Promise<PublicSource[]> {
  const sql = getSql();
  const rows = await sql<
    {
      id: string;
      code: string;
      name: string;
      description: string | null;
      base_url: string | null;
      status: string;
      license_name: string | null;
      attribution_text: string | null;
      redistribution_approved: boolean;
      update_frequency: string | null;
      last_attempt_at: Date | null;
      last_success_at: Date | null;
      last_observation_date: string | null;
      last_error: string | null;
    }[]
  >`
    SELECT id, code, name, description, base_url, status::text AS status, license_name,
           attribution_text, redistribution_approved, update_frequency,
           last_attempt_at, last_success_at, last_observation_date::text AS last_observation_date,
           last_error
    FROM data_sources
    ORDER BY CASE code WHEN 'tangabid' THEN 1 WHEN 'hapi' THEN 2 WHEN 'faostat' THEN 3
      WHEN 'worldbank' THEN 4 WHEN 'rura' THEN 5 WHEN 'nisr' THEN 6 WHEN 'esoko' THEN 7 ELSE 8 END
  `;
  const [counts, policies] = await Promise.all([
    sql<{ source_id: string; approved: number; pending: number }[]>`
      SELECT source_id,
             count(*) FILTER (WHERE review_status = 'approved')::int AS approved,
             count(*) FILTER (WHERE review_status IN ('pending', 'needs_review'))::int AS pending
      FROM price_observations GROUP BY source_id
    `,
    sql<
      {
        source_id: string;
        kind: ObservationKind;
        mode: FreshnessMode;
        max_age_days: number | null;
        notes: string | null;
      }[]
    >`SELECT source_id, kind::text AS kind, mode::text AS mode, max_age_days, notes FROM freshness_policies`
  ]);
  return rows.map((r) => {
    const c = counts.find((x) => x.source_id === r.id);
    return {
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      baseUrl: r.base_url,
      status: r.status,
      licenseName: r.license_name,
      attributionText: r.attribution_text,
      redistributionApproved: r.redistribution_approved,
      updateFrequency: r.update_frequency,
      lastAttemptAt: iso(r.last_attempt_at),
      lastSuccessAt: iso(r.last_success_at),
      lastObservationDate: r.last_observation_date,
      lastError: r.last_error,
      approvedObservations: c?.approved ?? 0,
      pendingObservations: c?.pending ?? 0,
      freshnessPolicies: policies
        .filter((p) => p.source_id === r.id)
        .map((p) => ({
          kind: p.kind,
          kindLabel: KIND_LABELS[p.kind] ?? p.kind,
          mode: p.mode,
          maxAgeDays: p.max_age_days,
          notes: p.notes,
        })),
    };
  });
}

export type HealthPayload = {
  status: "ok" | "degraded";
  database: "connected" | "unavailable";
  time: string;
  timezone: string;
  counts: {
    products: number;
    markets: number;
    sources: number;
    approvedObservations: number;
    pendingObservations: number;
  };
  freshness: FreshnessBoardItem[];
  lastSyncBySource: Array<{
    source: string;
    status: string;
    startedAt: string | null;
    finishedAt: string | null;
    recordsFetched: number;
    recordsInserted: number;
  }>;
};

export async function getHealth(): Promise<HealthPayload> {
  const sql = getSql();
  const [countRows, policyRows, syncRows] = await Promise.all([
    sql<
      { products: number; markets: number; sources: number; approved: number; pending: number }[]
    >`
      SELECT
        (SELECT count(*)::int FROM products WHERE active = TRUE) AS products,
        (SELECT count(*)::int FROM markets WHERE active = TRUE) AS markets,
        (SELECT count(*)::int FROM data_sources) AS sources,
        (SELECT count(*)::int FROM price_observations WHERE review_status = 'approved') AS approved,
        (SELECT count(*)::int FROM price_observations WHERE review_status IN ('pending', 'needs_review')) AS pending
    `,
    sql<
      {
        source_code: string;
        source_name: string;
        kind: ObservationKind;
        mode: FreshnessMode;
        max_age_days: number | null;
        latest_observation_date: string | null;
        latest_retrieved_at: Date | null;
        observation_count: number;
      }[]
    >`
      SELECT ds.code AS source_code, ds.name AS source_name, fp.kind::text AS kind,
             fp.mode::text AS mode, fp.max_age_days,
             (SELECT max(po.observation_date)::text FROM price_observations po
               WHERE po.source_id = ds.id AND po.kind = fp.kind AND po.review_status = 'approved') AS latest_observation_date,
             (SELECT max(po.retrieved_at) FROM price_observations po
               WHERE po.source_id = ds.id AND po.kind = fp.kind AND po.review_status = 'approved') AS latest_retrieved_at,
             (SELECT count(*)::int FROM price_observations po
               WHERE po.source_id = ds.id AND po.kind = fp.kind AND po.review_status = 'approved') AS observation_count
      FROM data_sources ds
      LEFT JOIN freshness_policies fp ON fp.source_id = ds.id
      ORDER BY ds.code, fp.kind
    `,
    sql<
      {
        source: string;
        status: string;
        started_at: Date | null;
        finished_at: Date | null;
        records_fetched: number;
        records_inserted: number;
      }[]
    >`
      SELECT DISTINCT ON (ds.code) ds.code AS source, sr.status, sr.started_at, sr.finished_at,
             sr.records_fetched, sr.records_inserted
      FROM sync_runs sr JOIN data_sources ds ON ds.id = sr.source_id
      ORDER BY ds.code, sr.started_at DESC
    `,
  ]);
  const counts = countRows[0];
  const freshness: FreshnessBoardItem[] = policyRows
    .filter((r) => r.kind)
    .map((r) => {
      const policy: FreshnessPolicy = {
        kind: r.kind,
        mode: r.mode,
        maxAgeDays: r.max_age_days,
      };
      const result = computeFreshness(policy, {
        kind: r.kind,
        observationDate: r.latest_observation_date,
        publishedAt: r.latest_retrieved_at,
      });
      return {
        sourceCode: r.source_code,
        sourceName: r.source_name,
        kind: r.kind,
        kindLabel: KIND_LABELS[r.kind] ?? r.kind,
        mode: r.mode,
        maxAgeDays: r.max_age_days,
        latestObservationDate: r.latest_observation_date,
        latestRetrievedAt: iso(r.latest_retrieved_at),
        observationCount: r.observation_count,
        status: result.status,
      };
    });
  return {
    status: "ok",
    database: "connected",
    time: new Date().toISOString(),
    timezone: SITE_TIMEZONE,
    counts: {
      products: counts?.products ?? 0,
      markets: counts?.markets ?? 0,
      sources: counts?.sources ?? 0,
      approvedObservations: counts?.approved ?? 0,
      pendingObservations: counts?.pending ?? 0,
    },
    freshness,
    lastSyncBySource: syncRows.map((r) => ({
      source: r.source,
      status: r.status,
      startedAt: iso(r.started_at),
      finishedAt: iso(r.finished_at),
      recordsFetched: r.records_fetched,
      recordsInserted: r.records_inserted,
    })),
  };
}

/* ───────────────────────── Analytics & history ───────────────────────── */

export type PriceHistoryQuery = {
  productSlug: string;
  marketSlug?: string | null;
  channel?: string | null;
  kind?: ObservationKind | null;
  source?: string | null;
  from?: string | null;
  to?: string | null;
  limit?: number;
};

/** Approved observation history, newest first. Used for comparisons and charts. */
export async function listPriceHistory(query: PriceHistoryQuery): Promise<PublicPrice[]> {
  const sql = getSql();
  const product = query.productSlug.toLowerCase();
  const market = query.marketSlug?.toLowerCase() ?? null;
  const channel = query.channel ?? null;
  const kind = query.kind ?? null;
  const source = query.source?.toLowerCase() ?? null;
  const from = query.from ?? null;
  const to = query.to ?? null;
  const limit = Math.min(240, Math.max(1, query.limit ?? 90));
  const rows = await sql<ObservationRow[]>`
    SELECT ${sql.unsafe(OBSERVATION_SELECT)}
    ${sql.unsafe(OBSERVATION_FROM)}
    WHERE po.review_status = 'approved'
      AND p.slug = ${product}
      AND (${market}::text IS NULL OR m.slug = ${market})
      AND (${channel}::text IS NULL OR po.channel::text = ${channel})
      AND (${kind}::text IS NULL OR po.kind::text = ${kind})
      AND (${source}::text IS NULL OR ds.code = ${source})
      AND (${from}::text IS NULL OR po.observation_date >= ${from}::date)
      AND (${to}::text IS NULL OR po.observation_date <= ${to}::date)
    ORDER BY po.observation_date DESC NULLS LAST, po.retrieved_at DESC NULLS LAST, po.id DESC
    LIMIT ${limit}
  `;
  return rows.map(mapObservation);
}

export type TrendPoint = {
  date: string;
  amount: string;
  retrievedAt: string | null;
};

export type TrendSeries = {
  key: string;
  productSlug: string;
  productName: string;
  productCategory: string;
  marketSlug: string | null;
  marketName: string | null;
  district: string | null;
  channel: string;
  channelLabel: string;
  unit: string;
  currency: string;
  kind: string;
  kindLabel: string;
  sourceName: string;
  points: TrendPoint[];
  latest: TrendPoint;
  previous: TrendPoint | null;
  change: PriceChange | null;
};

export type TrendSeriesOptions = {
  productSlugs?: string[] | null;
  category?: string | null;
  kinds?: ObservationKind[] | null;
  limitSeries?: number;
  pointsPerSeries?: number;
};

/**
 * Historical series built only from approved observations, with at least two
 * distinct observation dates. One point per observation date (latest retrieval
 * wins). Change is computed only within an identical product/market/channel/
 * unit/kind series.
 */
export async function getTrendSeries(opts: TrendSeriesOptions = {}): Promise<TrendSeries[]> {
  const sql = getSql();
  const slugs = opts.productSlugs && opts.productSlugs.length > 0 ? opts.productSlugs : null;
  const category = opts.category ?? null;
  const kinds = opts.kinds && opts.kinds.length > 0 ? opts.kinds : ["market_observation", "international_benchmark"];
  const limitSeries = Math.min(12, Math.max(1, opts.limitSeries ?? 6));
  const pointsPerSeries = Math.min(240, Math.max(2, opts.pointsPerSeries ?? 60));

  const rows = await sql<
    (ObservationRow & { series_key: string })[]
  >`
    WITH base AS (
      SELECT ${sql.unsafe(OBSERVATION_SELECT)},
             po.product_id::text || '|' || COALESCE(po.market_id::text, '') || '|' ||
               po.channel::text || '|' || po.unit || '|' || po.currency || '|' ||
               po.kind::text || '|' || ds.code AS series_key
      ${sql.unsafe(OBSERVATION_FROM)}
      WHERE po.review_status = 'approved'
        AND po.observation_date IS NOT NULL
        AND po.kind::text = ANY(${kinds}::text[])
        AND (${slugs}::text[] IS NULL OR p.slug = ANY(${slugs}::text[]))
        AND (${category}::text IS NULL OR lower(p.category) = lower(${category}))
    ),
    daily AS (
      SELECT DISTINCT ON (series_key, observation_date) *
      FROM base
      ORDER BY series_key, observation_date, retrieved_at DESC NULLS LAST, id DESC
    ),
    stats AS (
      SELECT series_key, count(*)::int AS n
      FROM daily
      GROUP BY series_key
      HAVING count(*) >= 2
      ORDER BY count(*) DESC, max(observation_date) DESC
      LIMIT ${limitSeries}
    ),
    picked AS (
      SELECT d.*, row_number() OVER (PARTITION BY d.series_key ORDER BY d.observation_date DESC) AS rn
      FROM daily d JOIN stats s ON s.series_key = d.series_key
    )
    SELECT * FROM picked WHERE rn <= ${pointsPerSeries} ORDER BY series_key, observation_date ASC
  `;

  const grouped = new Map<string, (ObservationRow & { series_key: string })[]>();
  for (const row of rows) {
    const list = grouped.get(row.series_key);
    if (list) list.push(row);
    else grouped.set(row.series_key, [row]);
  }

  const series: TrendSeries[] = [];
  for (const [key, list] of grouped) {
    const mapped = list.map(mapObservation);
    const points: TrendPoint[] = mapped
      .filter((p) => p.observationDate)
      .map((p) => ({ date: p.observationDate as string, amount: p.price.amount, retrievedAt: p.retrievedAt }));
    if (points.length < 2) continue;
    const latest = points[points.length - 1];
    const previous = points[points.length - 2];
    const first = mapped[0];
    const last = mapped[mapped.length - 1];
    series.push({
      key,
      productSlug: first.product?.slug ?? "",
      productName: first.product?.name ?? "Unknown product",
      productCategory: first.product?.category ?? "",
      marketSlug: first.market?.slug ?? null,
      marketName: first.market?.name ?? null,
      district: first.market?.district ?? null,
      channel: first.channel,
      channelLabel: first.channelLabel,
      unit: first.price.unit,
      currency: first.price.currency,
      kind: first.kind,
      kindLabel: first.kindLabel,
      sourceName: last.source.name,
      points,
      latest,
      previous,
      change: computeChange(previous.amount, latest.amount),
    });
  }
  return series.sort((a, b) => b.points.length - a.points.length || a.productName.localeCompare(b.productName));
}

export type MarketComparisonRow = {
  productSlug: string;
  productName: string;
  category: string;
  marketSlug: string;
  marketName: string;
  district: string | null;
  channel: string;
  channelLabel: string;
  unit: string;
  currency: string;
  latest: PublicPrice;
  previousAmount: string | null;
  previousDate: string | null;
  change: PriceChange | null;
  observationCount: number;
};

/**
 * Latest approved market observation per series (product × market × channel ×
 * unit) with the previous observation in that same series. Used for market
 * comparisons; no cross-market or cross-unit differences are implied.
 */
export async function getMarketComparison(opts: {
  productSlug?: string | null;
  category?: string | null;
  limit?: number;
} = {}): Promise<MarketComparisonRow[]> {
  const sql = getSql();
  const product = opts.productSlug?.toLowerCase() ?? null;
  const category = opts.category ?? null;
  const limit = Math.min(200, Math.max(1, opts.limit ?? 60));
  const rows = await sql<
    (ObservationRow & {
      prev_price: string | null;
      prev_date: string | null;
      obs_count: number;
    })[]
  >`
    WITH daily AS (
      SELECT DISTINCT ON (po.product_id, po.market_id, po.channel, po.unit, po.source_id, po.observation_date)
        ${sql.unsafe(OBSERVATION_SELECT)}
      ${sql.unsafe(OBSERVATION_FROM)}
      WHERE po.review_status = 'approved'
        AND po.kind = 'market_observation'
        AND po.market_id IS NOT NULL
        AND po.observation_date IS NOT NULL
        AND (${product}::text IS NULL OR p.slug = ${product})
        AND (${category}::text IS NULL OR lower(p.category) = lower(${category}))
      ORDER BY po.product_id, po.market_id, po.channel, po.unit, po.source_id, po.observation_date, po.retrieved_at DESC NULLS LAST, po.id DESC
    ),
    ranked AS (
      SELECT d.*,
             count(*) OVER (PARTITION BY product_id, market_id, channel, unit, source_code)::int AS obs_count,
             lag(price::numeric, 1) OVER (
               PARTITION BY product_id, market_id, channel, unit, source_code, currency
               ORDER BY observation_date DESC
             )::text AS prev_price,
             lag(observation_date::text, 1) OVER (
               PARTITION BY product_id, market_id, channel, unit, source_code, currency
               ORDER BY observation_date DESC
             ) AS prev_date,
             row_number() OVER (
               PARTITION BY product_id, market_id, channel, unit, source_code, currency
               ORDER BY observation_date DESC
             ) AS rn
      FROM daily d
    )
    SELECT * FROM ranked WHERE rn = 1
    ORDER BY product_name ASC NULLS LAST, market_name ASC NULLS LAST, channel ASC, unit ASC
    LIMIT ${limit}
  `;
  return rows.map((row) => {
    const latest = mapObservation(row);
    return {
      productSlug: latest.product?.slug ?? "",
      productName: latest.product?.name ?? "Unknown product",
      category: latest.product?.category ?? "",
      marketSlug: latest.market?.slug ?? "",
      marketName: latest.market?.name ?? "",
      district: latest.market?.district ?? null,
      channel: latest.channel,
      channelLabel: latest.channelLabel,
      unit: latest.price.unit,
      currency: latest.price.currency,
      latest,
      previousAmount: row.prev_price,
      previousDate: row.prev_date,
      change: row.prev_price ? computeChange(row.prev_price, latest.price.amount) : null,
      observationCount: row.obs_count,
    };
  });
}

export type MonthlyComparisonRow = {
  productSlug: string;
  productName: string;
  category: string;
  marketSlug: string;
  marketName: string;
  district: string | null;
  channel: string;
  channelLabel: string;
  unit: string;
  currency: string;
  latestMonth: string;
  latestAmount: string;
  previousMonth: string | null;
  previousMonthAmount: string | null;
  monthChange: PriceChange | null;
  previousYearMonth: string | null;
  previousYearAmount: string | null;
  yearChange: PriceChange | null;
  sampleMonths: number;
};

/**
 * Latest monthly observation per series with calendar month-over-month and
 * year-over-year comparisons. A comparison is only shown when the exact prior
 * calendar month (or same month a year earlier) exists in the series; gaps are
 * never interpolated.
 */
export async function getMonthlyComparisons(opts: { limit?: number; category?: string | null } = {}): Promise<MonthlyComparisonRow[]> {
  const sql = getSql();
  const category = opts.category ?? null;
  const limit = Math.min(120, Math.max(1, opts.limit ?? 40));
  const rows = await sql<(ObservationRow & { month: string })[]>`
    SELECT DISTINCT ON (po.product_id, po.market_id, po.channel, po.unit, po.source_id, po.currency, to_char(po.observation_date, 'YYYY-MM'))
      ${sql.unsafe(OBSERVATION_SELECT)},
      to_char(po.observation_date, 'YYYY-MM') AS month
    ${sql.unsafe(OBSERVATION_FROM)}
    WHERE po.review_status = 'approved'
      AND po.kind = 'market_observation'
      AND po.market_id IS NOT NULL
      AND po.observation_date IS NOT NULL
      AND (${category}::text IS NULL OR lower(p.category) = lower(${category}))
    ORDER BY po.product_id, po.market_id, po.channel, po.unit, po.source_id, po.currency, to_char(po.observation_date, 'YYYY-MM'),
             po.observation_date DESC, po.retrieved_at DESC NULLS LAST, po.id DESC
  `;

  type Group = { latest: (ObservationRow & { month: string }); byMonth: Map<string, string>; months: number };
  const groups = new Map<string, Group>();
  for (const row of rows) {
    const key = `${row.product_id}|${row.market_id}|${row.channel}|${row.unit}|${row.source_code}|${row.currency}`;
    let group = groups.get(key);
    if (!group) {
      group = { latest: row, byMonth: new Map(), months: 0 };
      groups.set(key, group);
    }
    group.byMonth.set(row.month, row.price);
    group.months += 1;
    if (row.month > group.latest.month) group.latest = row;
  }

  const shiftMonth = (month: string, deltaMonths: number): string | null => {
    const [y, m] = month.split("-").map(Number);
    if (!y || !m) return null;
    const total = y * 12 + (m - 1) + deltaMonths;
    const ny = Math.floor(total / 12);
    const nm = (total % 12) + 1;
    if (ny < 2000 || ny > 2100) return null;
    return `${ny}-${String(nm).padStart(2, "0")}`;
  };

  const result: MonthlyComparisonRow[] = [];
  for (const group of groups.values()) {
    const latestRow = group.latest;
    const latest = mapObservation(latestRow);
    const prevMonthKey = shiftMonth(latestRow.month, -1);
    const prevYearKey = shiftMonth(latestRow.month, -12);
    const prevMonthAmount = prevMonthKey ? group.byMonth.get(prevMonthKey) ?? null : null;
    const prevYearAmount = prevYearKey ? group.byMonth.get(prevYearKey) ?? null : null;
    result.push({
      productSlug: latest.product?.slug ?? "",
      productName: latest.product?.name ?? "Unknown product",
      category: latest.product?.category ?? "",
      marketSlug: latest.market?.slug ?? "",
      marketName: latest.market?.name ?? "",
      district: latest.market?.district ?? null,
      channel: latest.channel,
      channelLabel: latest.channelLabel,
      unit: latest.price.unit,
      currency: latest.price.currency,
      latestMonth: latestRow.month,
      latestAmount: latest.price.amount,
      previousMonth: prevMonthAmount ? prevMonthKey : null,
      previousMonthAmount: prevMonthAmount,
      monthChange: prevMonthAmount ? computeChange(prevMonthAmount, latest.price.amount) : null,
      previousYearMonth: prevYearAmount ? prevYearKey : null,
      previousYearAmount: prevYearAmount,
      yearChange: prevYearAmount ? computeChange(prevYearAmount, latest.price.amount) : null,
      sampleMonths: group.months,
    });
  }
  result.sort((a, b) => b.latestMonth.localeCompare(a.latestMonth) || a.productName.localeCompare(b.productName));
  return result.slice(0, limit);
}

export type AnalyticsOverview = {
  approvedObservations: number;
  marketObservations: number;
  productsWithData: number;
  marketsWithData: number;
  sourcesWithApproved: number;
  earliestObservationDate: string | null;
  latestObservationDate: string | null;
  byCategory: Array<{ category: string; observations: number; products: number }>;
  byChannel: Array<{ channel: string; label: string; observations: number }>;
};

/** Sample-size and coverage figures for the analytics methodology section. */
export async function getAnalyticsOverview(): Promise<AnalyticsOverview> {
  const sql = getSql();
  const [summaryRows, categoryRows, channelRows] = await Promise.all([
    sql<
      {
        approved: number;
        market: number;
        products: number;
        markets: number;
        sources: number;
        earliest: string | null;
        latest: string | null;
      }[]
    >`
      SELECT
        (SELECT count(*)::int FROM price_observations WHERE review_status = 'approved') AS approved,
        (SELECT count(*)::int FROM price_observations WHERE review_status = 'approved' AND kind = 'market_observation') AS market,
        (SELECT count(DISTINCT product_id)::int FROM price_observations WHERE review_status = 'approved' AND product_id IS NOT NULL) AS products,
        (SELECT count(DISTINCT market_id)::int FROM price_observations WHERE review_status = 'approved' AND market_id IS NOT NULL) AS markets,
        (SELECT count(DISTINCT source_id)::int FROM price_observations WHERE review_status = 'approved') AS sources,
        (SELECT min(observation_date)::text FROM price_observations WHERE review_status = 'approved') AS earliest,
        (SELECT max(observation_date)::text FROM price_observations WHERE review_status = 'approved') AS latest
    `,
    sql<{ category: string; observations: number; products: number }[]>`
      SELECT COALESCE(p.category, 'Uncategorised') AS category,
             count(*)::int AS observations, count(DISTINCT po.product_id)::int AS products
      FROM price_observations po JOIN products p ON p.id = po.product_id
      WHERE po.review_status = 'approved'
      GROUP BY 1 ORDER BY 2 DESC
    `,
    sql<{ channel: string; observations: number }[]>`
      SELECT channel::text AS channel, count(*)::int AS observations
      FROM price_observations WHERE review_status = 'approved'
      GROUP BY 1 ORDER BY 2 DESC
    `,
  ]);
  const s = summaryRows[0];
  return {
    approvedObservations: s?.approved ?? 0,
    marketObservations: s?.market ?? 0,
    productsWithData: s?.products ?? 0,
    marketsWithData: s?.markets ?? 0,
    sourcesWithApproved: s?.sources ?? 0,
    earliestObservationDate: s?.earliest ?? null,
    latestObservationDate: s?.latest ?? null,
    byCategory: categoryRows,
    byChannel: channelRows.map((c) => ({
      channel: c.channel,
      label: CHANNEL_LABELS[c.channel] ?? c.channel,
      observations: c.observations,
    })),
  };
}

export type FilterOptions = {
  products: Array<{ slug: string; name: string; category: string; defaultUnit: string }>;
  markets: Array<{ slug: string; name: string; district: string | null }>;
  districts: string[];
  sources: Array<{ code: string; name: string }>;
  categories: string[];
};

export async function getFilterOptions(): Promise<FilterOptions> {
  const sql = getSql();
  const [products, markets, sources] = await Promise.all([
    sql<{ slug: string; name: string; category: string; default_unit: string }[]>`
      SELECT slug, name, category, default_unit FROM products WHERE active = TRUE
      ORDER BY CASE category WHEN 'Agriculture' THEN 1 WHEN 'Food' THEN 2 WHEN 'Fuel' THEN 3
        WHEN 'Energy' THEN 4 ELSE 5 END, name
    `,
    sql<{ slug: string; name: string; district: string | null }[]>`
      SELECT slug, name, district FROM markets WHERE active = TRUE ORDER BY district NULLS LAST, name
    `,
    sql<{ code: string; name: string }[]>`
      SELECT code, name FROM data_sources
      ORDER BY CASE code WHEN 'tangabid' THEN 1 WHEN 'hapi' THEN 2 WHEN 'faostat' THEN 3
        WHEN 'worldbank' THEN 4 WHEN 'rura' THEN 5 WHEN 'nisr' THEN 6 WHEN 'esoko' THEN 7 ELSE 8 END
    `,
  ]);
  const districts = [
    ...new Set(
      markets
        .map((m) => m.district)
        .filter((d): d is string => typeof d === "string" && d.trim().length > 0),
    ),
  ].sort((a, b) => a.localeCompare(b));
  return {
    products: products.map((p) => ({ slug: p.slug, name: p.name, category: p.category, defaultUnit: p.default_unit })),
    markets,
    districts,
    sources,
    categories: ["Agriculture", "Food", "Fuel", "Energy"],
  };
}

export type HomeBoardRange = {
  minAmount: string;
  maxAmount: string;
  pointCount: number;
  marketCount: number;
  latestDate: string | null;
  sourceNames: string[];
};

export type HomeBoardProduct = {
  slug: string;
  name: string;
  category: string;
  description: string | null;
  defaultUnit: string;
  price: PublicPrice | null;
  /** Low/high bounds of the latest observation per market (or per benchmark series). */
  range: HomeBoardRange | null;
};

/**
 * One representative approved price per active catalogue product for the
 * single-page public board, plus the low/high bounds across all markets (or
 * benchmark series) that share its representative kind, channel, unit and
 * currency. Priority: official tariff, then market observation, then
 * international benchmark, then statistical series; ties are broken by the most
 * recent observation date and lowest price. No averaging or unit conversion
 * is performed; each market contributes only its latest observation.
 */
export async function listHomeBoard(): Promise<HomeBoardProduct[]> {
  const sql = getSql();
  const [products, observations, rangeRows] = await Promise.all([
    sql<
      { id: string; slug: string; name: string; category: string; description: string | null; default_unit: string }[]
    >`
      SELECT id, slug, name, category, description, default_unit
      FROM products
      WHERE active = TRUE AND category IN ('Agriculture', 'Food', 'Fuel', 'Energy')
      ORDER BY CASE category WHEN 'Food' THEN 1 WHEN 'Fuel' THEN 2 WHEN 'Agriculture' THEN 3
        WHEN 'Energy' THEN 4 ELSE 5 END, name
    `,
    sql<(ObservationRow & { board_product_id: string })[]>`
      SELECT DISTINCT ON (po.product_id)
        po.product_id AS board_product_id,
        ${sql.unsafe(OBSERVATION_SELECT)}
      ${sql.unsafe(OBSERVATION_FROM)}
      WHERE po.review_status = 'approved' AND po.product_id IS NOT NULL
      ORDER BY po.product_id,
        CASE po.kind
          WHEN 'official_tariff' THEN 1
          WHEN 'market_observation' THEN 2
          WHEN 'international_benchmark' THEN 3
          ELSE 4
        END,
        po.observation_date DESC NULLS LAST,
        po.price::numeric ASC,
        po.retrieved_at DESC NULLS LAST
    `,
    sql<
      {
        product_id: string;
        min_price: string;
        max_price: string;
        point_count: number;
        market_count: number;
        latest_date: string | null;
        source_names: string[] | null;
      }[]
    >`
      WITH representative AS (
        SELECT DISTINCT ON (po.product_id)
          po.product_id, po.kind, po.channel, po.unit, po.currency
        FROM price_observations po
        WHERE po.review_status = 'approved' AND po.product_id IS NOT NULL
        ORDER BY po.product_id,
          CASE po.kind
            WHEN 'official_tariff' THEN 1
            WHEN 'market_observation' THEN 2
            WHEN 'international_benchmark' THEN 3
            ELSE 4
          END,
          po.observation_date DESC NULLS LAST,
          po.price::numeric ASC,
          po.retrieved_at DESC NULLS LAST
      ),
      points AS (
        SELECT DISTINCT ON (po.product_id, po.market_id, po.channel)
          po.product_id, po.market_id, po.channel, po.price, po.observation_date,
          ds.name AS source_name
        FROM price_observations po
        JOIN representative r
          ON r.product_id = po.product_id
         AND r.kind = po.kind
         AND r.channel = po.channel
         AND r.unit = po.unit
         AND r.currency = po.currency
        JOIN data_sources ds ON ds.id = po.source_id
        WHERE po.review_status = 'approved'
        ORDER BY po.product_id, po.market_id, po.channel,
          po.observation_date DESC NULLS LAST,
          po.retrieved_at DESC NULLS LAST,
          po.id DESC
      )
      SELECT product_id,
             min(price)::text AS min_price,
             max(price)::text AS max_price,
             count(*)::int AS point_count,
             count(DISTINCT market_id)::int AS market_count,
             max(observation_date)::text AS latest_date,
             array_agg(DISTINCT source_name ORDER BY source_name) AS source_names
      FROM points
      GROUP BY product_id
    `,
  ]);

  const byProduct = new Map<string, PublicPrice>();
  for (const row of observations) byProduct.set(row.board_product_id, mapObservation(row));

  const ranges = new Map<string, HomeBoardRange>();
  for (const row of rangeRows) {
    if (!row.product_id || !row.min_price || !row.max_price) continue;
    ranges.set(row.product_id, {
      minAmount: row.min_price,
      maxAmount: row.max_price,
      pointCount: Number(row.point_count) || 0,
      marketCount: Number(row.market_count) || 0,
      latestDate: row.latest_date,
      sourceNames: Array.isArray(row.source_names) ? row.source_names.filter(Boolean) : [],
    });
  }

  return products.map((p) => ({
    slug: p.slug,
    name: p.name,
    category: p.category,
    description: p.description,
    defaultUnit: p.default_unit,
    price: byProduct.get(p.id) ?? null,
    range: ranges.get(p.id) ?? null,
  }));
}

export type CommodityLink = { slug: string; name: string; category: string };

/** Lightweight catalogue links for related-commodity navigation. */
export async function listCommodityLinks(excludeSlug?: string): Promise<CommodityLink[]> {
  const sql = getSql();
  const rows = await sql<CommodityLink[]>`
    SELECT slug, name, category
    FROM products
    WHERE active = TRUE AND category IN ('Agriculture', 'Food', 'Fuel', 'Energy')
    ORDER BY CASE category WHEN 'Food' THEN 1 WHEN 'Fuel' THEN 2 WHEN 'Agriculture' THEN 3
      WHEN 'Energy' THEN 4 ELSE 5 END, name
  `;
  return rows.filter((row) => row.slug !== excludeSlug);
}

export type CommodityDetail = {
  slug: string;
  name: string;
  category: string;
  description: string | null;
  defaultUnit: string;
  home: HomeBoardProduct | null;
  /** Currency/unit/channel of the representative observations; analytics use only these. */
  basis: {
    currency: string;
    unit: string;
    kind: string;
    kindLabel: string;
    channel: string;
    channelLabel: string;
  } | null;
  analytics: CommodityAnalytics;
  /** Distinct districts covered by the latest per-market quotes, when known. */
  districts: string[];
  marketsTotal: number;
};

type CommodityHistoryRow = {
  observation_date: string;
  market_id: string | null;
  market_name: string | null;
  price: string;
  source_name: string;
  market_district: string | null;
};

/**
 * Loads everything a single commodity page needs from approved observations
 * only: the representative board entry/range, and the observation history
 * restricted to the representative kind/channel/unit/currency so analytics
 * never mix units or currencies. One observation per market and date is used
 * (lowest exact price when a market reported several items on the same day).
 */
export async function getCommodityDetail(slug: string): Promise<CommodityDetail | null> {
  const cleanSlug = slug.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(cleanSlug)) return null;
  const sql = getSql();

  const products = await sql<
    { id: string; slug: string; name: string; category: string; description: string | null; default_unit: string }[]
  >`
    SELECT id, slug, name, category, description, default_unit
    FROM products
    WHERE active = TRUE AND slug = ${cleanSlug}
      AND category IN ('Agriculture', 'Food', 'Fuel', 'Energy')
    LIMIT 1
  `;
  const product = products[0];
  if (!product) return null;

  const board = await listHomeBoard();
  const home = board.find((entry) => entry.slug === cleanSlug) ?? null;
  const rep = home?.price ?? null;

  if (!rep) {
    return {
      slug: product.slug,
      name: product.name,
      category: product.category,
      description: product.description,
      defaultUnit: product.default_unit,
      home,
      basis: null,
      analytics: computeCommodityAnalytics([]),
      districts: [],
      marketsTotal: 0,
    };
  }

  const rows = await sql<CommodityHistoryRow[]>`
    WITH ranked AS (
      SELECT
        po.observation_date::text AS observation_date,
        po.market_id,
        m.name AS market_name,
        m.district AS market_district,
        po.price::text AS price,
        ds.name AS source_name,
        row_number() OVER (
          PARTITION BY po.observation_date, COALESCE(po.market_id::text, 'benchmark')
          ORDER BY po.price ASC, po.retrieved_at DESC NULLS LAST
        ) AS rn
      FROM price_observations po
      JOIN data_sources ds ON ds.id = po.source_id
      LEFT JOIN markets m ON m.id = po.market_id
      WHERE po.review_status = 'approved'
        AND po.product_id = ${product.id}::uuid
        AND po.kind = ${rep.kind}::observation_kind
        AND po.channel = ${rep.channel}::price_channel
        AND po.unit = ${rep.price.unit}
        AND po.currency = ${rep.price.currency}
        AND po.observation_date IS NOT NULL
    )
    SELECT observation_date, market_id, market_name, market_district, price, source_name
    FROM ranked
    WHERE rn = 1
    ORDER BY observation_date ASC, price ASC
  `;

  const analytics = computeCommodityAnalytics(
    rows.map((row) => ({
      date: row.observation_date,
      marketId: row.market_id,
      marketName: row.market_name,
      price: row.price,
      sourceName: row.source_name,
    })),
  );
  const districts = [
    ...new Set(
      rows
        .filter((row) => row.market_id !== null && row.market_district)
        .map((row) => row.market_district as string),
    ),
  ].sort((a, b) => a.localeCompare(b));
  const marketsTotal = new Set(rows.filter((row) => row.market_id !== null).map((row) => row.market_id as string)).size;

  return {
    slug: product.slug,
    name: product.name,
    category: product.category,
    description: product.description,
    defaultUnit: product.default_unit,
    home,
    basis: {
      currency: rep.price.currency,
      unit: rep.price.unit,
      kind: rep.kind,
      kindLabel: rep.kindLabel,
      channel: rep.channel,
      channelLabel: rep.channelLabel,
    },
    analytics,
    districts,
    marketsTotal,
  };
}

