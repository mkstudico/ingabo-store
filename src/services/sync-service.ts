import { getAdapter, isProviderCode, PROVIDER_CODES } from "@/collectors/registry";
import type { CollectContext, CollectMode, NormalizedPrice } from "@/collectors/types";
import { getSql } from "@/lib/db";
import { ProviderConfigError } from "@/lib/errors";
import { computeFreshness, kigaliDateString, type FreshnessMode, type ObservationKind } from "@/lib/freshness";
import { sanitizeError, sendAdminAlert } from "./alerts";
import { ingestProviderRecords, type IngestSummary, type SourceRow } from "./ingestion";

export type RunStatus = "completed" | "failed" | "skipped" | "locked";

export type RunResult = {
  code: string;
  runId: string | null;
  status: RunStatus;
  outcome: string;
  summary?: IngestSummary;
  error?: string;
  metadata?: Record<string, unknown>;
};

const STALE_LOCK_INTERVAL = "2 hours";

async function loadSource(code: string): Promise<SourceRow | null> {
  const sql = getSql();
  const rows = await sql<SourceRow[]>`
    SELECT id, code, name, base_url, attribution_text, redistribution_approved, status
    FROM data_sources WHERE code = ${code} LIMIT 1
  `;
  return rows[0] ?? null;
}

async function previousSyncMetadata(sourceId: string): Promise<Record<string, unknown>> {
  const sql = getSql();
  const rows = await sql<{ metadata: Record<string, unknown> | null }[]>`
    SELECT metadata FROM sync_runs
    WHERE source_id = ${sourceId} AND status = 'completed'
    ORDER BY started_at DESC LIMIT 1
  `;
  return rows[0]?.metadata && typeof rows[0].metadata === "object" ? rows[0].metadata : {};
}

async function updateSourceState(
  sourceId: string,
  args: {
    status: "active" | "paused" | "not_configured" | "error";
    success: boolean;
    lastObservationDate?: string | null;
    error?: string | null;
  },
): Promise<void> {
  const sql = getSql();
  await sql`
    UPDATE data_sources SET
      status = ${args.status}::source_status,
      last_attempt_at = now(),
      last_success_at = CASE WHEN ${args.success} THEN now() ELSE last_success_at END,
      last_observation_date = GREATEST(last_observation_date, ${args.lastObservationDate ?? null}::date),
      last_error = ${args.error ?? null},
      updated_at = now()
    WHERE id = ${sourceId}::uuid
  `;
}

async function finishRun(
  runId: string,
  args: {
    status: "completed" | "failed";
    summary?: IngestSummary;
    error?: string | null;
    metadata: Record<string, unknown>;
  },
): Promise<void> {
  const sql = getSql();
  const s = args.summary;
  await sql`
    UPDATE sync_runs SET
      finished_at = now(),
      status = ${args.status},
      records_fetched = ${s?.recordsFetched ?? 0},
      records_inserted = ${s?.inserted ?? 0},
      records_updated = ${s?.updated ?? 0},
      records_rejected = ${s?.rejected ?? 0},
      error_message = ${args.error ?? null},
      metadata = ${sql.json(args.metadata as Parameters<typeof sql.json>[0])}
    WHERE id = ${runId}::uuid
  `;
}

function maxObservationDate(records: NormalizedPrice[]): string | null {
  let max: string | null = null;
  for (const r of records) {
    if (r.observationDate && (!max || r.observationDate > max)) max = r.observationDate;
  }
  return max;
}

async function staleSourceWarning(
  sourceId: string,
  code: string,
  records: NormalizedPrice[],
): Promise<void> {
  const sql = getSql();
  const policies = await sql<
    { kind: ObservationKind; mode: FreshnessMode; max_age_days: number | null }[]
  >`
    SELECT kind, mode, max_age_days FROM freshness_policies WHERE source_id = ${sourceId}::uuid
  `;
  const latestByKind = new Map<ObservationKind, string>();
  for (const record of records) {
    if (!record.observationDate) continue;
    const prev = latestByKind.get(record.kind);
    if (!prev || record.observationDate > prev) latestByKind.set(record.kind, record.observationDate);
  }
  for (const policy of policies) {
    // Only daily observation policies can become "unexpectedly stale".
    if (policy.mode !== "daily" || !policy.max_age_days) continue;
    const latest = latestByKind.get(policy.kind);
    if (!latest) continue;
    const freshness = computeFreshness(
      { kind: policy.kind, mode: policy.mode, maxAgeDays: policy.max_age_days },
      { kind: policy.kind, observationDate: latest },
    );
    if (freshness.status === "stale") {
      await sendAdminAlert({
        title: `${code} returned only stale observations`,
        message: `Latest observation for ${policy.kind} is ${latest} (${freshness.reason})`,
        severity: "warning",
        provider: code,
      });
    }
  }
}

/**
 * Runs one provider collector end-to-end:
 * create sync_run (acts as a DB-enforced provider lock) → collect → ingest →
 * update source status/last observation → close run → alert on failures/staleness.
 * A failure here never affects other providers because each runs independently.
 */
export async function runCollector(
  code: string,
  options: { mode?: CollectMode; runDate?: string } = {},
): Promise<RunResult> {
  if (!isProviderCode(code)) {
    return { code, runId: null, status: "failed", outcome: "UNKNOWN_PROVIDER", error: `Unknown provider "${code}"` };
  }

  const sql = getSql();
  const source = await loadSource(code);
  if (!source) {
    return {
      code,
      runId: null,
      status: "failed",
      outcome: "SOURCE_MISSING",
      error: `Source "${code}" is not registered; run migrations and seed first.`,
    };
  }

  if (source.status === "paused") {
    return { code, runId: null, status: "skipped", outcome: "PAUSED" };
  }

  // Clear abandoned locks then acquire the provider lock through the unique partial index.
  await sql`
    UPDATE sync_runs SET status = 'abandoned', finished_at = now(),
      error_message = 'Stale running lock cleared after ' || ${STALE_LOCK_INTERVAL}
    WHERE source_id = ${source.id}::uuid AND status = 'running'
      AND started_at < now() - ${STALE_LOCK_INTERVAL}::interval
  `;

  const runDate = options.runDate ?? kigaliDateString();
  const mode: CollectMode = options.mode ?? "daily";
  let runRow: { id: string } | undefined;
  try {
    const inserted = await sql<{ id: string }[]>`
      INSERT INTO sync_runs (source_id, status, metadata)
      VALUES (${source.id}::uuid, 'running', ${sql.json({ mode, runDate, trigger: process.env.GITHUB_ACTIONS ? "github-actions" : "manual" } as Parameters<typeof sql.json>[0])})
      RETURNING id
    `;
    runRow = inserted[0];
  } catch (error) {
    const pgCode = (error as { code?: string }).code;
    if (pgCode === "23505") {
      return { code, runId: null, status: "locked", outcome: "ALREADY_RUNNING" };
    }
    throw error;
  }
  const runId = runRow.id;

  const previous = await previousSyncMetadata(source.id);
  const ctx: CollectContext = {
    runDate,
    mode,
    metadata: {
      mode,
      runDate,
      trigger: process.env.GITHUB_ACTIONS ? "github-actions" : "manual",
      previousEtag: previous.etag,
      previousLastModified: previous.lastModified,
      previousHash: previous.workbookHash,
    },
  };

  try {
    const adapter = getAdapter(code);
    const records = await adapter.collect(ctx);

    let summary: IngestSummary | undefined;
    if (records.length > 0) {
      summary = await ingestProviderRecords(source, records);
    }

    const outcome =
      typeof ctx.metadata.noData === "string"
        ? ctx.metadata.noData
        : records.length > 0
          ? "OK"
          : "NO_DATA";

    await finishRun(runId, {
      status: "completed",
      summary,
      metadata: { ...ctx.metadata, outcome, ingest: summary ?? null },
    });

    // For document monitoring, an adapter can return records only when candidates were extracted.
    const success =
      outcome === "OK" ||
      outcome === "NO_DATA" ||
      outcome === "NO_NEW_DOCUMENTS" ||
      outcome === "NO_CANDIDATES" ||
      outcome === "NOT_MODIFIED";
    if (success) {
      await updateSourceState(source.id, {
        status: "active",
        success: true,
        lastObservationDate: maxObservationDate(records),
        error: null,
      });
    } else {
      await updateSourceState(source.id, {
        status: "active",
        success: true,
        lastObservationDate: null,
        error: typeof ctx.metadata.reason === "string" ? ctx.metadata.reason : null,
      });
    }

    if (outcome === "NO_DATA") {
      await sendAdminAlert({
        title: `${source.name} returned NO_DATA`,
        message:
          (typeof ctx.metadata.reason === "string" && ctx.metadata.reason) ||
          "The provider returned no usable records.",
        severity: "warning",
        provider: code,
        runId,
      });
    } else if (outcome === "NO_CANDIDATES") {
      await sendAdminAlert({
        title: `${source.name}: documents stored, no candidates extracted`,
        message:
          (typeof ctx.metadata.reason === "string" && ctx.metadata.reason) ||
          "New official documents require manual review.",
        severity: "info",
        provider: code,
        runId,
      });
    }

    if (records.length > 0) {
      await staleSourceWarning(source.id, code, records);
    }

    return { code, runId, status: "completed", outcome, summary, metadata: ctx.metadata };
  } catch (error) {
    const message = sanitizeError(error);
    const configMissing = error instanceof ProviderConfigError;

    // Always close the run, even if it failed.
    try {
      await finishRun(runId, {
        status: configMissing ? "completed" : "failed",
        error: message,
        metadata: {
          ...ctx.metadata,
          outcome: configMissing ? "NOT_CONFIGURED" : "FAILED",
          error: message,
        },
      });
    } catch (finishError) {
      console.error("Failed to close sync run:", sanitizeError(finishError));
    }

    try {
      await updateSourceState(source.id, {
        status: configMissing ? "not_configured" : "error",
        success: false,
        error: message,
      });
    } catch (updateError) {
      console.error("Failed to update source state:", sanitizeError(updateError));
    }

    if (!configMissing) {
      await sendAdminAlert({
        title: `${source.name} collection failed`,
        message,
        severity: "error",
        provider: code,
        runId,
      });
    }

    return {
      code,
      runId,
      status: configMissing ? "skipped" : "failed",
      outcome: configMissing ? "NOT_CONFIGURED" : "FAILED",
      error: message,
      metadata: ctx.metadata,
    };
  }
}

/** Runs every registered provider independently; one failure never blocks the rest. */
export async function runAllProviders(options: {
  mode?: CollectMode;
  runDate?: string;
  codes?: string[];
} = {}): Promise<RunResult[]> {
  const codes = options.codes?.length ? options.codes : [...PROVIDER_CODES];
  const results: RunResult[] = [];
  for (const code of codes) {
    try {
      results.push(await runCollector(code, { mode: options.mode, runDate: options.runDate }));
    } catch (error) {
      results.push({
        code,
        runId: null,
        status: "failed",
        outcome: "FAILED",
        error: sanitizeError(error),
      });
    }
  }
  return results;
}
