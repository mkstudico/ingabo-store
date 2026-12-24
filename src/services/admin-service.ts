import { getSql } from "@/lib/db";
import { hashPassword, validatePasswordStrength } from "@/lib/password";
import { CHANNEL_LABELS, KIND_LABELS, REVIEW_LABELS } from "@/lib/constants";
import type { AdminContext, AdminRole, AdminUser } from "@/lib/auth";
import { writeAuditLog } from "@/lib/auth";
import { normalizeUnit } from "@/lib/validation";

export type AdminPagination = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

function paginate(page: number, limit: number, total: number): AdminPagination {
  return { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) };
}

export type AdminObservation = {
  id: string;
  external_id: string;
  kind: string;
  kind_label: string;
  channel: string;
  channel_label: string;
  price: string;
  currency: string;
  unit: string;
  observation_date: string | null;
  effective_from: string | null;
  effective_to: string | null;
  published_at: string | null;
  retrieved_at: string | null;
  source_name: string | null;
  source_url: string | null;
  source_code: string;
  source_label: string;
  product_name: string | null;
  product_slug: string | null;
  market_name: string | null;
  market_slug: string | null;
  variety: string | null;
  grade: string | null;
  data_quality: Record<string, unknown>;
  review_status: string;
  review_label: string;
  rejected_reason: string | null;
  source_document_id: string | null;
  approved_at: string | null;
  updated_at: string | null;
  created_at: string | null;
};

type ObsRow = {
  id: string;
  external_id: string;
  kind: string;
  channel: string;
  price: string;
  currency: string;
  unit: string;
  observation_date: string | null;
  effective_from: Date | null;
  effective_to: Date | null;
  published_at: Date | null;
  retrieved_at: Date | null;
  source_name: string | null;
  source_url: string | null;
  source_code: string;
  source_label: string;
  product_name: string | null;
  product_slug: string | null;
  market_name: string | null;
  market_slug: string | null;
  variety: string | null;
  grade: string | null;
  data_quality: Record<string, unknown> | null;
  review_status: string;
  rejected_reason: string | null;
  source_document_id: string | null;
  approved_at: Date | null;
  updated_at: Date | null;
  created_at: Date | null;
};

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function mapObservation(r: ObsRow): AdminObservation {
  return {
    ...r,
    data_quality: r.data_quality ?? {},
    kind_label: KIND_LABELS[r.kind] ?? r.kind,
    channel_label: CHANNEL_LABELS[r.channel] ?? r.channel,
    review_label: REVIEW_LABELS[r.review_status] ?? r.review_status,
    effective_from: toIso(r.effective_from),
    effective_to: toIso(r.effective_to),
    published_at: toIso(r.published_at),
    retrieved_at: toIso(r.retrieved_at),
    approved_at: toIso(r.approved_at),
    updated_at: toIso(r.updated_at),
    created_at: toIso(r.created_at),
  };
}

const ADMIN_OBS_SELECT = `
  po.id, po.external_id, po.kind::text AS kind, po.channel::text AS channel,
  po.price::text AS price, po.currency, po.unit,
  po.observation_date::text AS observation_date,
  po.effective_from, po.effective_to, po.published_at, po.retrieved_at,
  po.source_name, po.source_url, ds.code AS source_code, ds.name AS source_label,
  p.name AS product_name, p.slug AS product_slug,
  m.name AS market_name, m.slug AS market_slug,
  po.variety, po.grade, po.data_quality, po.review_status::text AS review_status,
  po.rejected_reason, po.source_document_id, po.approved_at, po.updated_at, po.created_at
`;

const ADMIN_OBS_FROM = `
  FROM price_observations po
  JOIN data_sources ds ON ds.id = po.source_id
  LEFT JOIN products p ON p.id = po.product_id
  LEFT JOIN markets m ON m.id = po.market_id
`;

export async function listAdminObservations(filters: {
  status?: string;
  source?: string;
  kind?: string;
  product?: string;
  q?: string;
  page?: number;
  limit?: number;
}): Promise<{ data: AdminObservation[]; pagination: AdminPagination }> {
  const sql = getSql();
  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(100, Math.max(5, filters.limit ?? 25));
  const offset = (page - 1) * limit;
  const status = filters.status ?? null;
  const source = filters.source ?? null;
  const kind = filters.kind ?? null;
  const product = filters.product ?? null;
  const q = filters.q?.trim() || null;

  const where = sql`
    (${status}::text IS NULL OR po.review_status::text = ${status})
    AND (${source}::text IS NULL OR ds.code = ${source})
    AND (${kind}::text IS NULL OR po.kind::text = ${kind})
    AND (${product}::text IS NULL OR p.slug = ${product})
    AND (${q}::text IS NULL OR po.external_id ILIKE '%' || ${q} || '%' OR p.name ILIKE '%' || ${q} || '%')
  `;
  const rows = await sql<ObsRow[]>`
    SELECT ${sql.unsafe(ADMIN_OBS_SELECT)}
    ${sql.unsafe(ADMIN_OBS_FROM)}
    WHERE ${where}
    ORDER BY
      CASE po.review_status WHEN 'pending' THEN 0 WHEN 'needs_review' THEN 1 ELSE 2 END,
      po.retrieved_at DESC, po.id DESC
    LIMIT ${limit} OFFSET ${offset}
  `;
  const countRows = await sql<{ total: string }[]>`
    SELECT count(*)::text AS total
    ${sql.unsafe(ADMIN_OBS_FROM)}
    WHERE ${where}
  `;
  return {
    data: rows.map(mapObservation),
    pagination: paginate(page, limit, Number(countRows[0]?.total ?? "0")),
  };
}

export async function getAdminObservation(id: string): Promise<{
  observation: AdminObservation;
  rawPayload: unknown;
  document: {
    id: string;
    document_url: string;
    document_title: string | null;
    document_date: string | null;
    storage_path: string | null;
    review_status: string;
  } | null;
  versions: Array<{ version: number; changed_at: string | null; changed_by: string | null }>;
} | null> {
  const sql = getSql();
  const rows = await sql<ObsRow[]>`
    SELECT ${sql.unsafe(ADMIN_OBS_SELECT)}, po.source_record_id
    ${sql.unsafe(ADMIN_OBS_FROM)}
    WHERE po.id = ${id}::uuid
    LIMIT 1
  `;
  const row = rows[0] as (ObsRow & { source_record_id: string | null }) | undefined;
  if (!row) return null;

  const rawRows = row.source_record_id
    ? await sql<{ payload: unknown }[]>`SELECT payload FROM source_records WHERE id = ${row.source_record_id}::uuid`
    : [];
  const docRows = row.source_document_id
    ? await sql<
        {
          id: string;
          document_url: string;
          document_title: string | null;
          document_date: string | null;
          storage_path: string | null;
          review_status: string;
        }[]
      >`
        SELECT id, document_url, document_title, document_date::text AS document_date, storage_path, review_status::text AS review_status
        FROM source_documents WHERE id = ${row.source_document_id}::uuid
      `
    : [];
  const versions = await sql<{ version: number; changed_at: Date | null; changed_by: string | null }[]>`
    SELECT version, changed_at, changed_by::text AS changed_by
    FROM price_observation_versions WHERE observation_id = ${id}::uuid ORDER BY version DESC
  `;
  return {
    observation: mapObservation(row),
    rawPayload: rawRows[0]?.payload ?? null,
    document: docRows[0] ?? null,
    versions: versions.map((v) => ({ version: v.version, changed_at: toIso(v.changed_at), changed_by: v.changed_by })),
  };
}

async function snapshotVersion(tx: import("postgres").TransactionSql, observationId: string, changedBy: string): Promise<void> {
  await tx`
    INSERT INTO price_observation_versions (observation_id, version, snapshot, changed_by)
    SELECT o.id,
           COALESCE((SELECT max(version) FROM price_observation_versions v WHERE v.observation_id = o.id), 0) + 1,
           to_jsonb(o),
           ${changedBy}::uuid
    FROM price_observations o WHERE o.id = ${observationId}::uuid
  `;
}

export async function reviewObservation(
  ctx: AdminContext,
  input: { observationId: string; action: "approve" | "reject" | "needs_review"; reason?: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const sql = getSql();
  const reason = input.reason?.trim() || null;
  if (input.action === "reject" && !reason) {
    return { ok: false, error: "A rejection reason is required." };
  }
  const nextStatus =
    input.action === "approve" ? "approved" : input.action === "reject" ? "rejected" : "needs_review";

  const existing = await sql<{ id: string; review_status: string; source_document_id: string | null }[]>`
    SELECT id, review_status::text AS review_status, source_document_id
    FROM price_observations WHERE id = ${input.observationId}::uuid
  `;
  const obs = existing[0];
  if (!obs) return { ok: false, error: "Observation not found." };

  await sql.begin(async (tx) => {
    await tx`
      UPDATE price_observations SET
        review_status = ${nextStatus}::review_status,
        approved_by = CASE WHEN ${nextStatus} = 'approved' THEN ${ctx.user.id}::uuid ELSE NULL END,
        approved_at = CASE WHEN ${nextStatus} = 'approved' THEN now() ELSE NULL END,
        rejected_reason = CASE WHEN ${nextStatus} = 'rejected' THEN ${reason} ELSE NULL END,
        updated_at = now()
      WHERE id = ${input.observationId}::uuid
    `;
    await snapshotVersion(tx, input.observationId, ctx.user.id);
    if (obs.source_document_id) {
      if (nextStatus === "approved") {
        await tx`
          UPDATE source_documents SET review_status = 'approved'
          WHERE id = ${obs.source_document_id}::uuid
            AND NOT EXISTS (
              SELECT 1 FROM price_observations
              WHERE source_document_id = ${obs.source_document_id}::uuid
                AND review_status IN ('pending', 'needs_review')
            )
        `;
      }
    }
  });

  await writeAuditLog(ctx, {
    action: `observation.${nextStatus}`,
    targetType: "price_observation",
    targetId: input.observationId,
    details: { previousStatus: obs.review_status, reason },
  });
  return { ok: true };
}

export type EditableObservation = {
  observationId: string;
  price: string;
  currency: string;
  unit: string;
  observationDate?: string | null;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  productSlug?: string | null;
  marketSlug?: string | null;
  variety?: string | null;
  grade?: string | null;
};

/** Corrects a pending observation's verified values before approval (document candidates etc.). */
export async function updateObservation(
  ctx: AdminContext,
  input: EditableObservation,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const sql = getSql();
  const price = input.price.trim();
  if (!/^\d+(\.\d+)?$/.test(price) || Number(price) > 1e14) {
    return { ok: false, error: "Price must be a non-negative decimal number." };
  }
  if (!/^[A-Za-z]{3}$/.test(input.currency.trim())) return { ok: false, error: "Currency must be a 3-letter ISO code." };
  const unit = normalizeUnit(input.unit);
  if (!unit) return { ok: false, error: "Unit is required." };

  const existing = await sql<{ id: string; review_status: string }[]>`
    SELECT id, review_status::text AS review_status FROM price_observations WHERE id = ${input.observationId}::uuid
  `;
  if (!existing[0]) return { ok: false, error: "Observation not found." };
  if (existing[0].review_status === "approved") {
    return { ok: false, error: "Approved observations cannot be edited here; reopen as needs-review first." };
  }

  let productId: string | null = null;
  if (input.productSlug) {
    const p = await sql<{ id: string }[]>`SELECT id FROM products WHERE slug = ${input.productSlug} LIMIT 1`;
    if (!p[0]) return { ok: false, error: `Unknown product slug "${input.productSlug}".` };
    productId = p[0].id;
  }
  let marketId: string | null = null;
  if (input.marketSlug) {
    const m = await sql<{ id: string }[]>`SELECT id FROM markets WHERE slug = ${input.marketSlug} LIMIT 1`;
    if (!m[0]) return { ok: false, error: `Unknown market slug "${input.marketSlug}".` };
    marketId = m[0].id;
  }

  const observationDate = input.observationDate?.trim() || null;
  const effectiveFrom = input.effectiveFrom?.trim() || null;
  const effectiveTo = input.effectiveTo?.trim() || null;

  await sql.begin(async (tx) => {
    await tx`
      UPDATE price_observations SET
        price = ${price}::numeric,
        currency = ${input.currency.trim().toUpperCase()},
        unit = ${unit},
        observation_date = ${observationDate}::date,
        effective_from = ${effectiveFrom}::timestamptz,
        effective_to = ${effectiveTo}::timestamptz,
        product_id = COALESCE(${productId}::uuid, product_id),
        market_id = CASE WHEN ${input.marketSlug === ""} THEN NULL ELSE COALESCE(${marketId}::uuid, market_id) END,
        variety = ${input.variety?.trim() || null},
        grade = ${input.grade?.trim() || null},
        updated_at = now()
      WHERE id = ${input.observationId}::uuid
    `;
    await snapshotVersion(tx, input.observationId, ctx.user.id);
  });

  await writeAuditLog(ctx, {
    action: "observation.edit",
    targetType: "price_observation",
    targetId: input.observationId,
    details: { price, currency: input.currency.toUpperCase(), unit, observationDate, effectiveFrom, effectiveTo, productSlug: input.productSlug, marketSlug: input.marketSlug },
  });
  return { ok: true };
}

export type AdminQuarantineItem = {
  id: string;
  source_code: string;
  source_name: string;
  external_id: string | null;
  raw_payload: unknown;
  validation_errors: unknown;
  status: string;
  created_at: string | null;
  resolved_at: string | null;
};

export async function listQuarantine(status = "open"): Promise<AdminQuarantineItem[]> {
  const sql = getSql();
  const rows = await sql<
    {
      id: string;
      source_code: string;
      source_name: string;
      external_id: string | null;
      raw_payload: unknown;
      validation_errors: unknown;
      status: string;
      created_at: Date | null;
      resolved_at: Date | null;
    }[]
  >`
    SELECT q.id, ds.code AS source_code, ds.name AS source_name, q.external_id, q.raw_payload,
           q.validation_errors, q.status, q.created_at, q.resolved_at
    FROM quarantined_records q JOIN data_sources ds ON ds.id = q.source_id
    WHERE (${status}::text = 'all' OR q.status = ${status})
    ORDER BY q.created_at DESC
    LIMIT 200
  `;
  return rows.map((r) => ({ ...r, created_at: toIso(r.created_at), resolved_at: toIso(r.resolved_at) }));
}

export async function resolveQuarantine(
  ctx: AdminContext,
  id: string,
  resolution: "resolved" | "dismissed",
): Promise<void> {
  const sql = getSql();
  await sql`
    UPDATE quarantined_records SET status = ${resolution}, resolved_by = ${ctx.user.id}::uuid, resolved_at = now()
    WHERE id = ${id}::uuid AND status = 'open'
  `;
  await writeAuditLog(ctx, { action: `quarantine.${resolution}`, targetType: "quarantined_record", targetId: id });
}

export type AdminSyncRun = {
  id: string;
  source_code: string;
  source_name: string;
  status: string;
  started_at: string | null;
  finished_at: string | null;
  records_fetched: number;
  records_inserted: number;
  records_updated: number;
  records_rejected: number;
  error_message: string | null;
  metadata: Record<string, unknown>;
};

export async function listSyncRuns(limit = 50): Promise<AdminSyncRun[]> {
  const sql = getSql();
  const rows = await sql<
    {
      id: string;
      source_code: string;
      source_name: string;
      status: string;
      started_at: Date | null;
      finished_at: Date | null;
      records_fetched: number;
      records_inserted: number;
      records_updated: number;
      records_rejected: number;
      error_message: string | null;
      metadata: Record<string, unknown> | null;
    }[]
  >`
    SELECT sr.id, ds.code AS source_code, ds.name AS source_name, sr.status, sr.started_at, sr.finished_at,
           sr.records_fetched, sr.records_inserted, sr.records_updated, sr.records_rejected,
           sr.error_message, sr.metadata
    FROM sync_runs sr JOIN data_sources ds ON ds.id = sr.source_id
    ORDER BY sr.started_at DESC LIMIT ${Math.min(200, Math.max(1, limit))}
  `;
  return rows.map((r) => ({
    ...r,
    metadata: r.metadata ?? {},
    started_at: toIso(r.started_at),
    finished_at: toIso(r.finished_at),
  }));
}

export type AdminSource = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  base_url: string | null;
  status: string;
  auth_secret_name: string | null;
  license_name: string | null;
  attribution_text: string | null;
  redistribution_approved: boolean;
  update_frequency: string | null;
  last_attempt_at: string | null;
  last_success_at: string | null;
  last_observation_date: string | null;
  last_error: string | null;
  document_count: number;
  pending_document_count: number;
  policies: Array<{
    id: string;
    kind: string;
    kind_label: string;
    mode: string;
    max_age_days: number | null;
    notes: string | null;
  }>;
};

export async function listAdminSources(): Promise<AdminSource[]> {
  const sql = getSql();
  const rows = await sql<
    {
      id: string;
      code: string;
      name: string;
      description: string | null;
      base_url: string | null;
      status: string;
      auth_secret_name: string | null;
      license_name: string | null;
      attribution_text: string | null;
      redistribution_approved: boolean;
      update_frequency: string | null;
      last_attempt_at: Date | null;
      last_success_at: Date | null;
      last_observation_date: string | null;
      last_error: string | null;
      document_count: number;
      pending_document_count: number;
    }[]
  >`
    SELECT ds.id, ds.code, ds.name, ds.description, ds.base_url, ds.status::text AS status,
           ds.auth_secret_name, ds.license_name, ds.attribution_text, ds.redistribution_approved,
           ds.update_frequency, ds.last_attempt_at, ds.last_success_at,
           ds.last_observation_date::text AS last_observation_date, ds.last_error,
           (SELECT count(*)::int FROM source_documents sd WHERE sd.source_id = ds.id) AS document_count,
           (SELECT count(*)::int FROM source_documents sd WHERE sd.source_id = ds.id AND sd.review_status = 'pending') AS pending_document_count
    FROM data_sources ds
    ORDER BY CASE ds.code WHEN 'tangabid' THEN 1 WHEN 'hapi' THEN 2 WHEN 'faostat' THEN 3
      WHEN 'worldbank' THEN 4 WHEN 'rura' THEN 5 WHEN 'nisr' THEN 6 WHEN 'esoko' THEN 7 ELSE 8 END
  `;
  const policies = await sql<
    { id: string; source_id: string; kind: string; mode: string; max_age_days: number | null; notes: string | null }[]
  >`SELECT id, source_id, kind::text AS kind, mode::text AS mode, max_age_days, notes FROM freshness_policies`;
  return rows.map((r) => ({
    ...r,
    last_attempt_at: toIso(r.last_attempt_at),
    last_success_at: toIso(r.last_success_at),
    policies: policies
      .filter((p) => p.source_id === r.id)
      .map((p) => ({
        id: p.id,
        kind: p.kind,
        kind_label: KIND_LABELS[p.kind] ?? p.kind,
        mode: p.mode,
        max_age_days: p.max_age_days,
        notes: p.notes,
      })),
  }));
}

export async function setSourceStatus(
  ctx: AdminContext,
  code: string,
  status: "active" | "paused",
): Promise<void> {
  const sql = getSql();
  await sql`
    UPDATE data_sources SET
      status = ${status}::source_status,
      last_error = CASE WHEN ${status} = 'active' THEN NULL ELSE last_error END,
      updated_at = now()
    WHERE code = ${code}
  `;
  await writeAuditLog(ctx, { action: `source.${status}`, targetType: "data_source", details: { code } });
}

export async function setSourceRedistribution(
  ctx: AdminContext,
  code: string,
  approved: boolean,
): Promise<void> {
  const sql = getSql();
  await sql`UPDATE data_sources SET redistribution_approved = ${approved}, updated_at = now() WHERE code = ${code}`;
  await writeAuditLog(ctx, {
    action: "source.redistribution",
    targetType: "data_source",
    details: { code, approved },
  });
}

export async function updateFreshnessPolicy(
  ctx: AdminContext,
  input: { id: string; mode: string; maxAgeDays: number | null; notes?: string | null },
): Promise<void> {
  const sql = getSql();
  const allowedModes = ["daily", "monthly", "tariff", "historical", "contextual"];
  if (!allowedModes.includes(input.mode)) throw new Error("Invalid freshness mode");
  const maxAge = input.maxAgeDays && input.maxAgeDays > 0 ? Math.floor(input.maxAgeDays) : null;
  await sql`
    UPDATE freshness_policies SET mode = ${input.mode}::freshness_mode, max_age_days = ${maxAge},
      notes = ${input.notes?.trim() || null}, updated_at = now()
    WHERE id = ${input.id}::uuid
  `;
  await writeAuditLog(ctx, { action: "freshness.update", targetType: "freshness_policy", targetId: input.id, details: input });
}

export type AdminDocument = {
  id: string;
  source_code: string;
  document_url: string;
  document_title: string | null;
  document_date: string | null;
  content_hash: string;
  storage_path: string | null;
  review_status: string;
  discovered_at: string | null;
  candidate_count: number | null;
  extraction_error: string | null;
};

export async function listDocuments(sourceCode?: string): Promise<AdminDocument[]> {
  const sql = getSql();
  const code = sourceCode ?? null;
  const rows = await sql<
    {
      id: string;
      source_code: string;
      document_url: string;
      document_title: string | null;
      document_date: string | null;
      content_hash: string;
      storage_path: string | null;
      review_status: string;
      discovered_at: Date | null;
      extraction: Record<string, unknown> | null;
    }[]
  >`
    SELECT sd.id, ds.code AS source_code, sd.document_url, sd.document_title,
           sd.document_date::text AS document_date, sd.content_hash, sd.storage_path,
           sd.review_status::text AS review_status, sd.discovered_at, sd.extraction
    FROM source_documents sd JOIN data_sources ds ON ds.id = sd.source_id
    WHERE (${code}::text IS NULL OR ds.code = ${code})
    ORDER BY sd.discovered_at DESC LIMIT 100
  `;
  return rows.map((r) => ({
    id: r.id,
    source_code: r.source_code,
    document_url: r.document_url,
    document_title: r.document_title,
    document_date: r.document_date,
    content_hash: r.content_hash,
    storage_path: r.storage_path,
    review_status: r.review_status,
    discovered_at: toIso(r.discovered_at),
    candidate_count: Array.isArray(r.extraction?.candidates) ? r.extraction.candidates.length : null,
    extraction_error: typeof r.extraction?.extractionError === "string" ? r.extraction.extractionError : null,
  }));
}

export type AdminProduct = {
  id: string;
  slug: string;
  name: string;
  category: string;
  default_unit: string;
  description: string | null;
  active: boolean;
  aliases: Array<{ id: string; source_code: string; source_product_id: string | null; source_product_name: string; variety: string | null }>;
};

export async function listAdminProducts(): Promise<AdminProduct[]> {
  const sql = getSql();
  const rows = await sql<
    { id: string; slug: string; name: string; category: string; default_unit: string; description: string | null; active: boolean }[]
  >`
    SELECT id, slug, name, category, default_unit, description, active FROM products
    ORDER BY CASE category WHEN 'Agriculture' THEN 1 WHEN 'Food' THEN 2 WHEN 'Fuel' THEN 3 WHEN 'Energy' THEN 4 ELSE 5 END, name
  `;
  const aliases = await sql<
    { id: string; product_id: string; source_code: string; source_product_id: string | null; source_product_name: string; variety: string | null }[]
  >`
    SELECT a.id, a.product_id, ds.code AS source_code, a.source_product_id, a.source_product_name, a.variety
    FROM product_aliases a JOIN data_sources ds ON ds.id = a.source_id
    ORDER BY ds.code, a.source_product_name
  `;
  return rows.map((p) => ({ ...p, aliases: aliases.filter((a) => a.product_id === p.id) }));
}

export async function addProductAlias(
  ctx: AdminContext,
  input: { productSlug: string; sourceCode: string; sourceProductId?: string | null; sourceProductName: string; variety?: string | null },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const sql = getSql();
  const name = input.sourceProductName.trim();
  if (!name) return { ok: false, error: "Source product name is required." };
  const productRows = await sql<{ id: string }[]>`SELECT id FROM products WHERE slug = ${input.productSlug} LIMIT 1`;
  const sourceRows = await sql<{ id: string }[]>`SELECT id FROM data_sources WHERE code = ${input.sourceCode} LIMIT 1`;
  if (!productRows[0]) return { ok: false, error: "Unknown product." };
  if (!sourceRows[0]) return { ok: false, error: "Unknown source." };
  try {
    await sql`
      INSERT INTO product_aliases (product_id, source_id, source_product_id, source_product_name, variety)
      VALUES (${productRows[0].id}::uuid, ${sourceRows[0].id}::uuid, ${input.sourceProductId?.trim() || null},
              ${name}, ${input.variety?.trim() || null})
      ON CONFLICT (source_id, source_product_id) DO UPDATE SET
        product_id = EXCLUDED.product_id, source_product_name = EXCLUDED.source_product_name,
        variety = EXCLUDED.variety
    `;
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not add alias." };
  }
  await writeAuditLog(ctx, { action: "alias.create", targetType: "product_alias", details: { ...input, productSlug: input.productSlug } });
  return { ok: true };
}

export async function deleteProductAlias(ctx: AdminContext, id: string): Promise<void> {
  const sql = getSql();
  await sql`DELETE FROM product_aliases WHERE id = ${id}::uuid`;
  await writeAuditLog(ctx, { action: "alias.delete", targetType: "product_alias", targetId: id });
}

export async function setProductActive(ctx: AdminContext, slug: string, active: boolean): Promise<void> {
  const sql = getSql();
  await sql`UPDATE products SET active = ${active} WHERE slug = ${slug}`;
  await writeAuditLog(ctx, { action: active ? "product.activate" : "product.deactivate", targetType: "product", details: { slug } });
}

export type AdminMarket = {
  id: string;
  slug: string;
  name: string;
  district: string | null;
  province: string | null;
  active: boolean;
  observation_count: number;
};

export async function listAdminMarkets(): Promise<AdminMarket[]> {
  const sql = getSql();
  return sql<AdminMarket[]>`
    SELECT m.id, m.slug, m.name, m.district, m.province, m.active,
           count(po.id)::int AS observation_count
    FROM markets m LEFT JOIN price_observations po ON po.market_id = m.id
    GROUP BY m.id ORDER BY m.active DESC, m.name
  `;
}

export async function addMarket(
  ctx: AdminContext,
  input: { name: string; slug: string; district?: string | null; province?: string | null },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const sql = getSql();
  const name = input.name.trim();
  const slug = input.slug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-");
  if (!name || !slug) return { ok: false, error: "Name and a valid slug are required." };
  try {
    await sql`
      INSERT INTO markets (slug, name, district, province) VALUES (${slug}, ${name}, ${input.district?.trim() || null}, ${input.province?.trim() || null})
      ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, district = EXCLUDED.district, province = EXCLUDED.province, active = TRUE
    `;
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not add market." };
  }
  await writeAuditLog(ctx, { action: "market.upsert", targetType: "market", details: { slug, name } });
  return { ok: true };
}

export async function setMarketActive(ctx: AdminContext, slug: string, active: boolean): Promise<void> {
  const sql = getSql();
  await sql`UPDATE markets SET active = ${active} WHERE slug = ${slug}`;
  await writeAuditLog(ctx, { action: active ? "market.activate" : "market.deactivate", targetType: "market", details: { slug } });
}

export type AdminUserRow = AdminUser & { created_at: string | null; locked_until: string | null };

export async function listAdminUsers(): Promise<AdminUserRow[]> {
  const sql = getSql();
  const rows = await sql<
    {
      id: string;
      email: string;
      full_name: string | null;
      role: AdminRole;
      active: boolean;
      password_hash: string | null;
      mfa_enabled: boolean;
      mfa_secret: string | null;
      mfa_last_used_step: string | number | null;
      failed_login_attempts: number;
      locked_until: Date | null;
      created_at: Date | null;
    }[]
  >`
    SELECT id, email, full_name, role::text AS role, active, password_hash,
           mfa_enabled, mfa_secret, mfa_last_used_step, failed_login_attempts, locked_until, created_at
    FROM admin_users ORDER BY created_at ASC
  `;
  return rows.map((r) => ({
    ...r,
    locked_until: toIso(r.locked_until),
    created_at: toIso(r.created_at),
  }));
}

export async function upsertAdminUser(
  ctx: AdminContext,
  input: { id?: string | null; email: string; fullName?: string | null; role: string; active: boolean; password?: string | null },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const sql = getSql();
  const email = input.email.trim().toLowerCase();
  if (!email.includes("@")) return { ok: false, error: "A valid email is required." };
  if (!["super_admin", "data_admin", "viewer"].includes(input.role)) return { ok: false, error: "Invalid role." };
  let passwordHash: string | null = null;
  if (input.password) {
    const policy = validatePasswordStrength(input.password);
    if (!policy.ok) return { ok: false, error: policy.errors.join(" ") };
    passwordHash = hashPassword(input.password);
  }
  if (!input.id && !passwordHash) {
    const supabaseConfigured = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY);
    if (!supabaseConfigured) {
      return {
        ok: false,
        error: "A strong password is required for new local admin accounts (min 12 chars, upper, lower, number, symbol).",
      };
    }
  }


  if (input.id) {
    // Prevent a super admin from locking themselves out.
    if (input.id === ctx.user.id && (!input.active || input.role !== "super_admin")) {
      return { ok: false, error: "You cannot deactivate or downgrade your own super admin account." };
    }
    await sql`
      UPDATE admin_users SET email = ${email}, full_name = ${input.fullName?.trim() || null},
        role = ${input.role}::admin_role, active = ${input.active},
        password_hash = COALESCE(${passwordHash}, password_hash),
        mfa_enabled = CASE WHEN ${passwordHash !== null} THEN FALSE ELSE mfa_enabled END,
        mfa_secret = CASE WHEN ${passwordHash !== null} THEN NULL ELSE mfa_secret END,
        mfa_last_used_step = CASE WHEN ${passwordHash !== null} THEN NULL ELSE mfa_last_used_step END,
        failed_login_attempts = CASE WHEN ${passwordHash !== null} THEN 0 ELSE failed_login_attempts END,
        locked_until = CASE WHEN ${passwordHash !== null} THEN NULL ELSE locked_until END,
        updated_at = now()
      WHERE id = ${input.id}::uuid
    `;
    await writeAuditLog(ctx, { action: "admin.update", targetType: "admin_user", targetId: input.id, details: { email, role: input.role, active: input.active, passwordChanged: Boolean(passwordHash) } });
  } else {
    const existing = await sql<{ id: string }[]>`SELECT id FROM admin_users WHERE lower(email) = ${email}`;
    if (existing[0]) return { ok: false, error: "An admin with this email already exists. Edit that user instead." };
    const inserted = await sql<{ id: string }[]>`
      INSERT INTO admin_users (email, full_name, role, active, password_hash)
      VALUES (${email}, ${input.fullName?.trim() || null}, ${input.role}::admin_role, ${input.active}, ${passwordHash})
      RETURNING id
    `;
    await writeAuditLog(ctx, { action: "admin.create", targetType: "admin_user", targetId: inserted[0].id, details: { email, role: input.role, active: input.active } });
  }
  return { ok: true };
}

export async function deleteAdminUser(ctx: AdminContext, id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const sql = getSql();
  if (id === ctx.user.id) return { ok: false, error: "You cannot delete your own account." };
  await sql`DELETE FROM admin_users WHERE id = ${id}::uuid`;
  await writeAuditLog(ctx, { action: "admin.delete", targetType: "admin_user", targetId: id });
  return { ok: true };
}

export type AdminAuditEntry = {
  id: string;
  admin_email: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  details: Record<string, unknown>;
  created_at: string | null;
};

export async function listAuditLog(limit = 100): Promise<AdminAuditEntry[]> {
  const sql = getSql();
  const rows = await sql<
    { id: string; admin_email: string | null; action: string; target_type: string; target_id: string | null; details: Record<string, unknown> | null; created_at: Date | null }[]
  >`
    SELECT id, admin_email, action, target_type, target_id::text AS target_id, details, created_at
    FROM admin_audit_log ORDER BY created_at DESC LIMIT ${Math.min(300, Math.max(1, limit))}
  `;
  return rows.map((r) => ({ ...r, details: r.details ?? {}, created_at: toIso(r.created_at) }));
}

export type AdminDashboard = {
  counts: {
    pending: number;
    needs_review: number;
    approved: number;
    rejected: number;
    quarantineOpen: number;
    openQuarantineBySource: Array<{ source: string; count: number }>;
  };
  pending: AdminObservation[];
  recentRuns: AdminSyncRun[];
  sources: Array<{ code: string; name: string; status: string; last_success_at: string | null; last_observation_date: string | null; last_error: string | null; pending: number }>;
  documentsPending: number;
};

export async function getAdminDashboard(): Promise<AdminDashboard> {
  const sql = getSql();
  const [countRows, pending, recentRuns, sources, quarantine, docs] = await Promise.all([
    sql<
      { review_status: string; count: number }[]
    >`SELECT review_status::text AS review_status, count(*)::int AS count FROM price_observations GROUP BY review_status`,
    listAdminObservations({ status: "pending", limit: 15 }),
    listSyncRuns(12),
    listAdminSources(),
    sql<{ source: string; count: number }[]>`
      SELECT ds.code AS source, count(*)::int AS count
      FROM quarantined_records q JOIN data_sources ds ON ds.id = q.source_id
      WHERE q.status = 'open' GROUP BY ds.code
    `,
    sql<{ count: number }[]>`SELECT count(*)::int AS count FROM source_documents WHERE review_status = 'pending'`,
  ]);
  const byStatus = new Map(countRows.map((r) => [r.review_status, r.count]));
  return {
    counts: {
      pending: byStatus.get("pending") ?? 0,
      needs_review: byStatus.get("needs_review") ?? 0,
      approved: byStatus.get("approved") ?? 0,
      rejected: byStatus.get("rejected") ?? 0,
      quarantineOpen: quarantine.reduce((sum, q) => sum + q.count, 0),
      openQuarantineBySource: quarantine,
    },
    pending: pending.data,
    recentRuns,
    sources: sources.map((s) => ({
      code: s.code,
      name: s.name,
      status: s.status,
      last_success_at: s.last_success_at,
      last_observation_date: s.last_observation_date,
      last_error: s.last_error,
      pending: s.policies.length,
    })),
    documentsPending: docs[0]?.count ?? 0,
  };
}
