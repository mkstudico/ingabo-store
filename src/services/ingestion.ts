import { createHash } from "node:crypto";
import type { TransactionSql } from "postgres";
import { getSql } from "@/lib/db";
import { slugify } from "@/lib/format";
import {
  normalizeUnit,
  validatePrice,
  type ComparableObservation,
  type MarketRef,
  type ProductRef,
  type ValidationIssue,
} from "@/lib/validation";
import { normalizedPriceSchema } from "@/schemas/price";
import type { NormalizedPrice } from "@/collectors/types";

export type SourceRow = {
  id: string;
  code: string;
  name: string;
  base_url: string | null;
  attribution_text: string | null;
  redistribution_approved: boolean;
  status: string;
};

export type IngestSummary = {
  recordsFetched: number;
  inserted: number;
  updated: number;
  unchanged: number;
  rejected: number;
  quarantined: number;
  pending: number;
  approved: number;
};

type Tx = TransactionSql;

function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value ?? null);
  } catch {
    return JSON.stringify({ unserializable: String(value) });
  }
}

function formatIssues(issues: Array<{ path?: PropertyKey[]; message: string }>): ValidationIssue[] {
  return issues.map((issue) => ({
    code: "schema_validation",
    message: `${issue.path && issue.path.length ? `${issue.path.join(".")}: ` : ""}${issue.message}`,
  }));
}

type ProductRow = {
  id: string;
  slug: string;
  name: string;
  category: string;
  default_unit: string;
  active: boolean;
};

function toProductRef(row: ProductRow | undefined): ProductRef | null {
  if (!row) return null;
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    category: row.category,
    defaultUnit: row.default_unit,
    active: row.active,
  };
}

async function resolveProduct(
  tx: Tx,
  sourceId: string,
  record: NormalizedPrice,
): Promise<ProductRef | null> {
  if (record.productSlug) {
    const rows = await tx<ProductRow[]>`
      SELECT id, slug, name, category, default_unit, active
      FROM products WHERE slug = ${record.productSlug.trim().toLowerCase()} LIMIT 1
    `;
    return toProductRef(rows[0]);
  }

  const sourceProductId = record.sourceProductId?.trim() || null;
  const sourceProductName = record.sourceProductName?.trim() || null;
  const variety = record.variety?.trim() || null;

  if (sourceProductId) {
    const rows = await tx<ProductRow[]>`
      SELECT p.id, p.slug, p.name, p.category, p.default_unit, p.active
      FROM product_aliases a JOIN products p ON p.id = a.product_id
      WHERE a.source_id = ${sourceId}::uuid AND a.source_product_id = ${sourceProductId}
      LIMIT 1
    `;
    if (rows[0]) return toProductRef(rows[0]);
  }
  if (sourceProductName) {
    const rows = await tx<ProductRow[]>`
      SELECT p.id, p.slug, p.name, p.category, p.default_unit, p.active
      FROM product_aliases a JOIN products p ON p.id = a.product_id
      WHERE a.source_id = ${sourceId}::uuid AND lower(a.source_product_name) = lower(${sourceProductName})
        AND (${variety}::text IS NULL OR a.variety IS NULL OR lower(a.variety) = lower(${variety}::text))
      ORDER BY (a.variety IS NOT NULL) DESC
      LIMIT 1
    `;
    if (rows[0]) return toProductRef(rows[0]);
  }

  if (sourceProductName) {
    const candidate = slugify(sourceProductName);
    const rows = await tx<ProductRow[]>`
      SELECT id, slug, name, category, default_unit, active
      FROM products
      WHERE active = TRUE AND (slug = ${candidate} OR lower(name) = lower(${sourceProductName}))
      ORDER BY (slug = ${candidate}) DESC
      LIMIT 1
    `;
    const product = toProductRef(rows[0]);
    if (product && sourceProductId) {
      await tx`
        INSERT INTO product_aliases (product_id, source_id, source_product_id, source_product_name, variety)
        VALUES (${product.id}::uuid, ${sourceId}::uuid, ${sourceProductId}, ${sourceProductName}, ${variety})
        ON CONFLICT (source_id, source_product_id) DO NOTHING
      `;
    }
    return product;
  }
  return null;
}

type MarketRow = {
  id: string;
  slug: string;
  name: string;
  district: string | null;
  province: string | null;
};

async function resolveMarket(tx: Tx, record: NormalizedPrice): Promise<MarketRef | null> {
  if (record.marketSlug) {
    const rows = await tx<MarketRow[]>`
      SELECT id, slug, name, district, province FROM markets
      WHERE slug = ${record.marketSlug.trim().toLowerCase()} AND active = TRUE LIMIT 1
    `;
    return (rows[0] as MarketRef | undefined) ?? null;
  }
  if (record.sourceMarketName) {
    const name = record.sourceMarketName.trim();
    const rows = await tx<MarketRow[]>`
      SELECT id, slug, name, district, province FROM markets
      WHERE active = TRUE AND (lower(name) = lower(${name}) OR slug = ${slugify(name)})
      LIMIT 1
    `;
    return (rows[0] as MarketRef | undefined) ?? null;
  }
  return null;
}

async function findComparable(
  tx: Tx,
  args: {
    productId: string;
    unit: string;
    kind: string;
    channel: string;
    currency: string;
    marketId: string | null;
    sourceId: string;
    externalId: string;
  },
): Promise<ComparableObservation | null> {
  const rows = await tx<ComparableObservation[]>`
    SELECT price::text AS price, currency, unit
    FROM price_observations
    WHERE review_status = 'approved'
      AND product_id = ${args.productId}::uuid
      AND unit = ${args.unit}
      AND kind = ${args.kind}::observation_kind
      AND channel = ${args.channel}::price_channel
      AND currency = ${args.currency}
      AND market_id IS NOT DISTINCT FROM ${args.marketId}::uuid
      AND NOT (source_id = ${args.sourceId}::uuid AND external_id = ${args.externalId})
      AND retrieved_at > now() - interval '180 days'
    ORDER BY observation_date DESC NULLS LAST, retrieved_at DESC
    LIMIT 1
  `;
  return rows[0] ?? null;
}

async function storeQuarantine(
  tx: Tx,
  args: {
    sourceId: string;
    externalId: string | null;
    rawPayload: unknown;
    errors: ValidationIssue[];
    payloadHash: string;
  },
): Promise<boolean> {
  if (args.externalId) {
    const existing = await tx<{ id: string }[]>`
      SELECT id FROM quarantined_records
      WHERE source_id = ${args.sourceId}::uuid
        AND external_id = ${args.externalId}
        AND status = 'open'
        AND validation_errors->>'payloadHash' = ${args.payloadHash}
      LIMIT 1
    `;
    if (existing[0]) return false;
  }
  await tx`
    INSERT INTO quarantined_records (source_id, external_id, raw_payload, validation_errors, status)
    VALUES (
      ${args.sourceId}::uuid,
      ${args.externalId},
      ${tx.json(args.rawPayload as Parameters<typeof tx.json>[0])},
      ${tx.json({ payloadHash: args.payloadHash, errors: args.errors } as Parameters<typeof tx.json>[0])},
      'open'
    )
  `;
  return true;
}

/**
 * Shared ingestion service. Every adapter passes through here.
 * - Raw provider payloads are archived in source_records.
 * - Invalid records are quarantined with the raw payload and validation errors.
 * - Valid records are upserted idempotently by (source_id, external_id).
 * - Every change is versioned in price_observation_versions.
 */
export async function ingestProviderRecords(
  source: SourceRow,
  records: NormalizedPrice[],
): Promise<IngestSummary> {
  const sql = getSql();
  const summary: IngestSummary = {
    recordsFetched: records.length,
    inserted: 0,
    updated: 0,
    unchanged: 0,
    rejected: 0,
    quarantined: 0,
    pending: 0,
    approved: 0,
  };

  for (const incoming of records) {
    const rawPayload = incoming.raw ?? {};
    const rawJson = safeJson(rawPayload);
    const payloadHash = sha256(rawJson);
    const shape = normalizedPriceSchema.safeParse(incoming);

    await sql.begin(async (tx) => {
      if (!shape.success) {
        const errors = formatIssues(shape.error.issues);
        const ext =
          typeof incoming.externalId === "string" && incoming.externalId.trim()
            ? incoming.externalId.trim()
            : `invalid:${payloadHash.slice(0, 24)}`;
        const insertedQ = await storeQuarantine(tx, {
          sourceId: source.id,
          externalId: ext,
          rawPayload,
          errors,
          payloadHash,
        });
        summary.rejected += 1;
        if (insertedQ) summary.quarantined += 1;
        return;
      }

      const record = shape.data as unknown as NormalizedPrice;
      const externalId = record.externalId;

      // 1. Archive raw provider payload.
      const rawRows = await tx<{ id: string }[]>`
        INSERT INTO source_records (source_id, external_id, record_type, payload, payload_hash, fetched_at)
        VALUES (${source.id}::uuid, ${externalId}, ${record.kind}, ${tx.json(rawPayload as Parameters<typeof tx.json>[0])}, ${payloadHash}, now())
        ON CONFLICT (source_id, external_id, record_type)
        DO UPDATE SET payload = EXCLUDED.payload, payload_hash = EXCLUDED.payload_hash, fetched_at = now()
        RETURNING id
      `;
      const sourceRecordId = rawRows[0].id;

      // 2. Resolve product and market against catalogue / approved markets.
      const product = await resolveProduct(tx, source.id, record);
      const market = await resolveMarket(tx, record);
      const marketWasProvided = Boolean(record.marketSlug || record.sourceMarketName);

      // 3. Comparable recent approved observation for movement flagging.
      const unit = normalizeUnit(record.unit);
      const comparable =
        product && /^\d+(\.\d+)?$/.test(record.price)
          ? await findComparable(tx, {
              productId: product.id,
              unit,
              kind: record.kind,
              channel: record.channel,
              currency: record.currency.toUpperCase(),
              marketId: market?.id ?? null,
              sourceId: source.id,
              externalId,
            })
          : null;

      const validation = validatePrice(record, {
        sourceCode: source.code,
        product,
        market,
        marketWasProvided,
        redistributionApproved: source.redistribution_approved,
        comparableLatest: comparable,
      });

      if (!validation.valid || !validation.normalized) {
        const insertedQ = await storeQuarantine(tx, {
          sourceId: source.id,
          externalId,
          rawPayload,
          errors: [...validation.errors, ...validation.flags],
          payloadHash,
        });
        summary.rejected += 1;
        if (insertedQ) summary.quarantined += 1;
        return;
      }

      const n = validation.normalized;
      const dataQuality = {
        ...(record.dataQuality ?? {}),
        flags: validation.flags.map((f) => f.code),
        flagMessages: validation.flags.map((f) => f.message),
        payloadHash,
      };
      const qualityJsonb = tx.json(dataQuality as Parameters<typeof tx.json>[0]);

      // 4. Existing observation / idempotency / versioning.
      const existingRows = await tx<{ id: string; review_status: string; data_quality: { payloadHash?: string } | null }[]>`
        SELECT id, review_status, data_quality FROM price_observations
        WHERE source_id = ${source.id}::uuid AND external_id = ${externalId}
        FOR UPDATE
      `;
      const existing = existingRows[0];

      if (existing) {
        if (existing.data_quality && existing.data_quality.payloadHash === payloadHash) {
          summary.unchanged += 1;
          return;
        }
        // An approved record that still passes validation stays approved; a previously
        // rejected/needs_review record goes back to pending for human review.
        const effectiveStatus: "pending" | "approved" =
          validation.reviewStatus === "approved" && existing.review_status === "approved"
            ? "approved"
            : "pending";

        await tx`
          UPDATE price_observations SET
            source_record_id = ${sourceRecordId}::uuid,
            source_document_id = COALESCE(${n.sourceDocumentId}::uuid, source_document_id),
            product_id = ${n.productId}::uuid,
            market_id = ${n.marketId}::uuid,
            kind = ${n.kind}::observation_kind,
            channel = ${n.channel}::price_channel,
            price = ${n.price}::numeric,
            currency = ${n.currency},
            unit = ${n.unit},
            original_price = ${n.price}::numeric,
            original_currency = ${n.currency},
            variety = ${n.variety},
            grade = ${n.grade},
            observation_date = ${n.observationDate}::date,
            published_at = ${n.publishedAt}::timestamptz,
            effective_from = ${n.effectiveFrom}::timestamptz,
            effective_to = ${n.effectiveTo}::timestamptz,
            retrieved_at = now(),
            source_name = ${source.name},
            source_url = ${n.sourceUrl ?? source.base_url},
            data_quality = ${qualityJsonb},
            review_status = ${effectiveStatus}::review_status,
            approved_by = CASE WHEN ${effectiveStatus} = 'approved' THEN approved_by ELSE NULL END,
            approved_at = CASE WHEN ${effectiveStatus} = 'approved' THEN approved_at ELSE NULL END,
            rejected_reason = NULL,
            updated_at = now()
          WHERE id = ${existing.id}::uuid
        `;
        await tx`
          INSERT INTO price_observation_versions (observation_id, version, snapshot)
          SELECT o.id,
                 COALESCE((SELECT max(version) FROM price_observation_versions v WHERE v.observation_id = o.id), 0) + 1,
                 to_jsonb(o)
          FROM price_observations o WHERE o.id = ${existing.id}::uuid
        `;
        summary.updated += 1;
        if (effectiveStatus === "approved") summary.approved += 1;
        else summary.pending += 1;
        return;
      }

      const insertedRows = await tx<{ id: string }[]>`
        INSERT INTO price_observations (
          source_id, source_record_id, source_document_id, external_id, product_id, market_id,
          kind, channel, price, currency, unit, original_price, original_currency,
          variety, grade, observation_date, published_at, effective_from, effective_to,
          source_name, source_url, data_quality, review_status
        ) VALUES (
          ${source.id}::uuid, ${sourceRecordId}::uuid, ${n.sourceDocumentId}::uuid, ${externalId},
          ${n.productId}::uuid, ${n.marketId}::uuid,
          ${n.kind}::observation_kind, ${n.channel}::price_channel,
          ${n.price}::numeric, ${n.currency}, ${n.unit},
          ${n.price}::numeric, ${n.currency},
          ${n.variety}, ${n.grade},
          ${n.observationDate}::date, ${n.publishedAt}::timestamptz,
          ${n.effectiveFrom}::timestamptz, ${n.effectiveTo}::timestamptz,
          ${source.name}, ${n.sourceUrl ?? source.base_url},
          ${qualityJsonb}, ${validation.reviewStatus}::review_status
        )
        RETURNING id
      `;
      const observationId = insertedRows[0].id;
      await tx`
        INSERT INTO price_observation_versions (observation_id, version, snapshot)
        SELECT o.id, 1, to_jsonb(o) FROM price_observations o WHERE o.id = ${observationId}::uuid
      `;
      summary.inserted += 1;
      if (validation.reviewStatus === "approved") summary.approved += 1;
      else summary.pending += 1;
    });
  }

  return summary;
}
