import { z } from "zod";
import { ProviderConfigError } from "@/lib/errors";
import { addDays, assertSameOrigin, fetchJson, withRetry } from "./http";
import {
  asString,
  cleanDecimal,
  dateOnly,
  extractNextLink,
  extractRecords,
  mapChannel,
  mapSupplierUnit,
  normalizeCurrency,
} from "./util";
import type { CollectContext, NormalizedPrice, ProviderAdapter } from "./types";

const HAPI_DOCS = "https://hdx-hapi.readthedocs.io/en/latest/";
const DEFAULT_BASE = "https://hapi.humdata.org/api/v2";
const FOOD_PRICES_PATH = "/food-security-nutrition-poverty/food-prices-market-monitor";
const PAGE_LIMIT = 10_000;
const MAX_PAGES = 10;
/** Keep series whose latest survey round is within this many days of the newest round. */
const LATEST_ROUND_TOLERANCE_DAYS = 45;

/**
 * WFP commodity names observed in the Rwanda (RWA) market-monitor feed mapped
 * to the seeded catalogue. Names not listed are skipped instead of guessed.
 */
const COMMODITY_SLUGS: Record<string, string> = {
  "beans (dry)": "beans",
  maize: "maize",
  "maize flour": "flour",
  "maize flour (imported)": "flour",
  "rice (imported)": "rice",
  "rice (imported, tanzanian)": "rice",
  "rice (local)": "rice",
  "rice (long grain, high quality, local)": "rice",
  potatoes: "potatoes",
  "potatoes (irish)": "potatoes",
  oil: "cooking-oil",
  "oil (palm)": "cooking-oil",
  sugar: "sugar",
};

function catalogueSlugFor(name: string | undefined): string | undefined {
  if (!name) return undefined;
  return COMMODITY_SLUGS[name.trim().toLowerCase()];
}

/** Loose schema — HAPI field sets evolve; the raw record stays archived. */
const HapiPriceSchema = z.looseObject({
  resource_hdx_id: z.string().optional().nullable(),
  reference_period_start: z.string().optional().nullable(),
  reference_period_end: z.string().optional().nullable(),
  market_monitor_date: z.string().optional().nullable(),
  market_code: z.union([z.string(), z.number()]).optional().nullable(),
  market_id: z.union([z.string(), z.number()]).optional().nullable(),
  market_name: z.string().optional().nullable(),
  location_code: z.string().optional().nullable(),
  location_name: z.string().optional().nullable(),
  admin1_name: z.string().optional().nullable(),
  admin2_name: z.string().optional().nullable(),
  commodity_code: z.union([z.string(), z.number()]).optional().nullable(),
  commodity_name: z.string().optional().nullable(),
  commodity_id: z.union([z.string(), z.number()]).optional().nullable(),
  unit: z.string().optional().nullable(),
  price: z.union([z.string(), z.number()]).optional().nullable(),
  price_value: z.union([z.string(), z.number()]).optional().nullable(),
  currency_code: z.string().optional().nullable(),
  currency: z.string().optional().nullable(),
  price_type: z.string().optional().nullable(),
  price_flag: z.string().optional().nullable(),
  channel: z.string().optional().nullable(),
});

function getAppIdentifier(): string {
  const value = process.env.HAPI_APP_IDENTIFIER?.trim();
  if (!value) {
    throw new ProviderConfigError(
      "HAPI app_identifier is not configured. Generate one from the HDX HAPI sandbox and set HAPI_APP_IDENTIFIER.",
    );
  }
  return value;
}

function baseUrl(): string {
  return (process.env.HAPI_BASE_URL?.trim() || DEFAULT_BASE).replace(/\/+$/, "");
}

function isoDate(value: unknown): string | null {
  const text = asString(value);
  if (!text) return null;
  const d = dateOnly(text);
  return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
}

function roundPrice(value: unknown): string {
  const cleaned = cleanDecimal(value);
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return cleaned;
  // Provider floats occasionally carry binary artefacts (e.g. 1234.5600000001).
  const fixed = Number(cleaned).toFixed(2);
  return fixed.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

type Prepared = {
  record: NormalizedPrice;
  observationDate: string;
  seriesKey: string;
  priceFlag: string;
};

export const hapiAdapter: ProviderAdapter = {
  code: "hapi",
  async collect(ctx: CollectContext): Promise<NormalizedPrice[]> {
    const appIdentifier = getAppIdentifier();
    const origin = new URL(baseUrl()).origin;
    const target = new URL(`${baseUrl()}${FOOD_PRICES_PATH}`);
    target.searchParams.set("location_code", "RWA");
    target.searchParams.set("limit", String(PAGE_LIMIT));
    target.searchParams.set("app_identifier", appIdentifier);
    // WFP survey rounds are published with a lag; read a year so the latest
    // available round is always inside the window. We keep only the latest
    // round (plus the previous round) per market/commodity series.
    const windowDays = ctx.mode === "reconcile" ? 730 : 365;
    target.searchParams.set("start_date", addDays(ctx.runDate, -windowDays));
    target.searchParams.set("end_date", ctx.runDate);

    const rawRecords: unknown[] = [];
    let pages = 0;
    let nextUrl: string | null = target.toString();

    while (nextUrl && pages < MAX_PAGES) {
      const current: string = nextUrl;
      const body = await withRetry(
        () =>
          fetchJson<unknown>(current, {
            timeoutMs: 30_000,
            maxBytes: 10 * 1024 * 1024,
            headers: { Accept: "application/json" },
          }),
        { retries: 3 },
      );
      pages += 1;
      rawRecords.push(...extractRecords(body));
      const next = extractNextLink(body);
      if (next) {
        const resolved: URL = new URL(next, current);
        assertSameOrigin(resolved, origin, "HAPI pagination");
        nextUrl = resolved.toString();
      } else {
        nextUrl = null;
      }
    }

    ctx.metadata.pages = pages;
    ctx.metadata.rawRecordCount = rawRecords.length;

    // Keep the newest round for each market/commodity/unit/channel series.
    const latestSeries = new Map<string, Prepared>();
    let skippedNonRwanda = 0;
    let skippedUnmapped = 0;
    let invalid = 0;

    for (const raw of rawRecords) {
      const parsed = HapiPriceSchema.safeParse(raw);
      if (!parsed.success) {
        invalid += 1;
        continue;
      }
      const p = parsed.data;
      const locationCode = asString(p.location_code);
      if (locationCode && locationCode !== "RWA") {
        skippedNonRwanda += 1;
        continue;
      }
      const commodityName = asString(p.commodity_name);
      const productSlug = catalogueSlugFor(commodityName);
      if (!productSlug) {
        skippedUnmapped += 1;
        continue;
      }
      const marketName = asString(p.market_name);
      if (!marketName) {
        invalid += 1;
        continue;
      }
      const obs = isoDate(p.reference_period_start) ?? isoDate(p.market_monitor_date);
      if (!obs) {
        invalid += 1;
        continue;
      }
      const price = roundPrice(p.price ?? p.price_value);
      if (!/^\d+(\.\d+)?$/.test(price)) {
        invalid += 1;
        continue;
      }
      const marketCode = asString(p.market_code ?? p.market_id) ?? marketName;
      const commodityCode = asString(p.commodity_code ?? p.commodity_id) ?? commodityName;
      const priceType = asString(p.price_type) ?? "retail";
      const priceFlag = asString(p.price_flag) ?? "";
      const unit = mapSupplierUnit(asString(p.unit));
      const currency = normalizeCurrency(p.currency_code ?? p.currency, "RWF");
      const channel = mapChannel(priceType);
      const seriesKey = [marketCode, commodityCode, unit, priceType].join("|");
      const externalId = `hapi:${asString(p.resource_hdx_id) ?? "rwa"}:${commodityCode}:${marketCode}:${priceType}:${obs}`;

      const record: NormalizedPrice = {
        externalId,
        productSlug,
        sourceProductId: `hapi:${commodityCode}`,
        sourceProductName: commodityName,
        sourceMarketId: `hapi:${marketCode}`,
        sourceMarketName: marketName,
        kind: "market_observation",
        channel,
        price,
        currency,
        unit,
        observationDate: obs,
        sourceUrl: HAPI_DOCS,
        dataQuality: {
          providerLocationCode: locationCode ?? "RWA",
          providerResource: asString(p.resource_hdx_id) ?? null,
          providerMarketCode: marketCode,
          district: asString(p.admin2_name) ?? null,
          province: asString(p.admin1_name) ?? null,
          priceType,
          priceFlag,
          referencePeriodStart: asString(p.reference_period_start) ?? null,
          referencePeriodEnd: asString(p.reference_period_end) ?? null,
        },
        raw,
      };

      const previous = latestSeries.get(seriesKey);
      if (
        !previous ||
        obs > previous.observationDate ||
        (obs === previous.observationDate && priceFlag === "actual" && previous.priceFlag !== "actual")
      ) {
        latestSeries.set(seriesKey, { record, observationDate: obs, seriesKey, priceFlag });
      }
    }

    const allLatest = Array.from(latestSeries.values());
    let latestOverall: string | null = null;
    for (const item of allLatest) {
      if (!latestOverall || item.observationDate > latestOverall) latestOverall = item.observationDate;
    }

    const cutoff = latestOverall ? addDays(latestOverall, -LATEST_ROUND_TOLERANCE_DAYS) : null;
    const selected = cutoff ? allLatest.filter((item) => item.observationDate >= cutoff) : allLatest;

    ctx.metadata.latestObservationDate = latestOverall;
    ctx.metadata.retainedSeries = selected.length;
    ctx.metadata.totalSeries = allLatest.length;
    ctx.metadata.skippedNonRwanda = skippedNonRwanda;
    ctx.metadata.skippedUnmapped = skippedUnmapped;
    ctx.metadata.invalidRecords = invalid;

    if (selected.length === 0) {
      ctx.metadata.noData = "NO_DATA";
      ctx.metadata.reason = "HAPI returned no recent Rwanda (RWA) food-price records for the mapped commodities.";
    }

    // Stable order: newest first, then commodity and market for deterministic IDs.
    selected.sort((a, b) => {
      if (a.observationDate !== b.observationDate) return a.observationDate < b.observationDate ? 1 : -1;
      return a.record.externalId.localeCompare(b.record.externalId);
    });

    return selected.map((item) => item.record);
  },
};
