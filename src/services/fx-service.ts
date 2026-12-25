/**
 * Server-side live FX service. It fetches USD-based rates from public
 * providers at runtime (no hardcoded conversion rates), normalises them to an
 * RWF base, persists a snapshot for analytics/fallback, and keeps a short
 * in-memory cache so public page views do not hammer the upstream providers.
 * Provider calls never happen in the browser.
 */

import { getSql, isDatabaseConfigured } from "@/lib/db";
import {
  DISPLAY_CURRENCIES,
  buildFxQuote,
  buildUnavailableQuote,
  parseCurrencyApiPayload,
  parseErApiPayload,
  type FxQuote,
  type ParsedFxRates,
} from "@/lib/fx";

const CACHE_TTL_MS = 10 * 60 * 1000;
const UNAVAILABLE_TTL_MS = 2 * 60 * 1000;
const MIN_FORCE_REFRESH_MS = 60 * 1000;
const SNAPSHOT_STALE_MS = 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 6500;

const PROVIDERS: ReadonlyArray<{ url: string; parse: (payload: unknown) => ParsedFxRates }> = [
  { url: "https://open.er-api.com/v6/latest/USD", parse: parseErApiPayload },
  {
    url: "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json",
    parse: parseCurrencyApiPayload,
  },
];

type GlobalWithFx = typeof globalThis & {
  __ingaboFxCache?: { quote: FxQuote; cachedAt: number };
  __ingaboFxInflight?: Promise<FxQuote> | null;
};

const g = globalThis as GlobalWithFx;

type SnapshotRow = {
  provider: string;
  provider_url: string | null;
  provider_updated_at: Date | string | null;
  next_update_at: Date | string | null;
  fetched_at: Date | string;
  units_per_rwf: unknown;
  rwf_per_unit: unknown;
  change_pct: unknown;
  previous_fetched_at: Date | string | null;
};

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function parseJsonObject(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function normalizeRateMap(value: unknown): Record<string, string> | null {
  value = parseJsonObject(value);
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const out: Record<string, string> = {};
  for (const [code, raw] of Object.entries(value as Record<string, unknown>)) {
    const key = code.trim().toUpperCase();
    const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : Number.NaN;
    if (!key || !/^[A-Z]{3}$/.test(key) || !Number.isFinite(n) || n <= 0) continue;
    out[key] = typeof raw === "string" ? raw : String(raw);
  }
  return Object.keys(out).length > 0 ? out : null;
}

function normalizeChangeMap(value: unknown): Record<string, string> {
  value = parseJsonObject(value);
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [code, raw] of Object.entries(value as Record<string, unknown>)) {
    const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : Number.NaN;
    if (!Number.isFinite(n) || !/^[A-Z]{3}$/.test(code)) continue;
    out[code] = n.toFixed(2);
  }
  return out;
}

function rowToQuote(row: SnapshotRow): FxQuote | null {
  const rwfPerUnit = normalizeRateMap(row.rwf_per_unit);
  const unitsPerRwf = normalizeRateMap(row.units_per_rwf);
  const fetchedAt = toIso(row.fetched_at);
  if (!rwfPerUnit || !unitsPerRwf || !fetchedAt) return null;
  if (!rwfPerUnit.RWF) rwfPerUnit.RWF = "1";
  if (!unitsPerRwf.RWF) unitsPerRwf.RWF = "1";

  const currencies = DISPLAY_CURRENCIES.filter((currency) => currency.code in rwfPerUnit);
  const age = Date.now() - new Date(fetchedAt).getTime();
  return {
    base: "RWF",
    defaultCurrency: "RWF",
    unitsPerRwf,
    rwfPerUnit,
    currencies,
    provider: row.provider || "Live exchange rate snapshot",
    providerUrl: row.provider_url ?? null,
    fetchedAt,
    providerUpdatedAt: toIso(row.provider_updated_at),
    nextUpdateAt: toIso(row.next_update_at),
    stale: !Number.isFinite(age) || age > SNAPSHOT_STALE_MS,
    source: "snapshot",
    analytics: {
      previousFetchedAt: toIso(row.previous_fetched_at),
      changePct: normalizeChangeMap(row.change_pct),
    },
  };
}

async function fetchJson(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      cache: "no-store",
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": "IngaboStore/1.0 (Rwanda market price reference)",
      },
    });
    if (!response.ok) throw new Error(`FX provider responded with HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLiveRates(): Promise<ParsedFxRates | null> {
  for (const provider of PROVIDERS) {
    try {
      const payload = await fetchJson(provider.url);
      return provider.parse(payload);
    } catch (error) {
      console.warn(
        `FX provider ${provider.url} failed:`,
        error instanceof Error ? error.message : "unknown error",
      );
    }
  }
  return null;
}

async function loadLatestSnapshotRow(): Promise<SnapshotRow | null> {
  if (!isDatabaseConfigured()) return null;
  try {
    const sql = getSql();
    const rows = await sql<SnapshotRow[]>`
      SELECT provider, provider_url, provider_updated_at, next_update_at, fetched_at,
             units_per_rwf, rwf_per_unit, change_pct, previous_fetched_at
      FROM fx_rate_snapshots
      ORDER BY fetched_at DESC
      LIMIT 1
    `;
    return rows[0] ?? null;
  } catch (error) {
    console.warn("FX snapshot read failed:", error instanceof Error ? error.message : "unknown error");
    return null;
  }
}

async function recordLiveQuote(parsed: ParsedFxRates, now: Date): Promise<FxQuote> {
  const fetchedAt = now.toISOString();
  const previousRow = await loadLatestSnapshotRow();
  const previousQuote = previousRow ? rowToQuote(previousRow) : null;

  const quote = buildFxQuote({
    parsed,
    fetchedAt,
    source: "live",
    previousFetchedAt: previousQuote?.fetchedAt ?? null,
    previousRwfPerUnit: previousQuote?.rwfPerUnit ?? null,
  });

  if (isDatabaseConfigured()) {
    const previousAge = previousQuote ? now.getTime() - new Date(previousQuote.fetchedAt).getTime() : Number.POSITIVE_INFINITY;
    const sameProviderUpdate =
      previousQuote !== null &&
      previousQuote.provider === quote.provider &&
      previousQuote.providerUpdatedAt === quote.providerUpdatedAt;
    const ratesChanged =
      previousQuote === null ||
      Object.keys(quote.rwfPerUnit).some((code) => quote.rwfPerUnit[code] !== previousQuote.rwfPerUnit[code]);
    // Store a snapshot when rates actually changed (or a day has passed) so
    // the analytics delta compares against the previous distinct live quote
    // rather than a duplicate of itself captured minutes later.
    const shouldWrite = previousQuote === null || ratesChanged || previousAge >= SNAPSHOT_STALE_MS || !sameProviderUpdate;
    if (shouldWrite) {
      try {
        const sql = getSql();
        await sql`
          INSERT INTO fx_rate_snapshots (
            provider, provider_url, provider_updated_at, next_update_at, fetched_at,
            units_per_rwf, rwf_per_unit, change_pct, previous_fetched_at
          ) VALUES (
            ${quote.provider}, ${quote.providerUrl}, ${quote.providerUpdatedAt}, ${quote.nextUpdateAt}, ${quote.fetchedAt},
            ${sql.json(quote.unitsPerRwf)}, ${sql.json(quote.rwfPerUnit)},
            ${sql.json(quote.analytics.changePct)}, ${quote.analytics.previousFetchedAt}
          )
        `;
      } catch (error) {
        console.warn("FX snapshot write skipped:", error instanceof Error ? error.message : "unknown error");
      }
    }
  }

  return quote;
}

async function loadOwnQuote(now: number): Promise<FxQuote> {
  const parsed = await fetchLiveRates();
  if (parsed) {
    try {
      return await recordLiveQuote(parsed, new Date(now));
    } catch (error) {
      console.warn("FX snapshot analytics failed:", error instanceof Error ? error.message : "unknown error");
      return buildFxQuote({ parsed, fetchedAt: new Date(now).toISOString(), source: "live" });
    }
  }

  const snapshotRow = await loadLatestSnapshotRow();
  const snapshotQuote = snapshotRow ? rowToQuote(snapshotRow) : null;
  if (snapshotQuote) return snapshotQuote;

  return buildUnavailableQuote(new Date(now));
}

/**
 * Returns the current live-rate quote, refreshing from the upstream provider
 * at most every 10 minutes (or sooner when `forceRefresh` is requested, with
 * a 60-second floor). Falls back to the latest stored live snapshot, then to
 * an honest RWF-only unavailable state.
 */
export async function getFxQuote(options: { forceRefresh?: boolean } = {}): Promise<FxQuote> {
  const now = Date.now();
  const cached = g.__ingaboFxCache;
  if (cached) {
    const age = now - cached.cachedAt;
    const ttl = cached.quote.source === "unavailable" ? UNAVAILABLE_TTL_MS : CACHE_TTL_MS;
    const forceAllowed = options.forceRefresh === true && age >= MIN_FORCE_REFRESH_MS;
    if (!forceAllowed && age < ttl) return cached.quote;
  }

  if (g.__ingaboFxInflight) return g.__ingaboFxInflight;

  const pending = loadOwnQuote(now)
    .then((quote) => {
      g.__ingaboFxCache = { quote, cachedAt: Date.now() };
      return quote;
    })
    .catch((error) => {
      console.warn("FX quote load failed:", error instanceof Error ? error.message : "unknown error");
      return buildUnavailableQuote(new Date());
    })
    .finally(() => {
      g.__ingaboFxInflight = null;
    });

  g.__ingaboFxInflight = pending;
  return pending;
}
