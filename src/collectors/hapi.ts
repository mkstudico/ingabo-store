import { z } from "zod";
import { ProviderConfigError, ProviderPermanentError } from "@/lib/errors";
import { addDays, assertSameOrigin, fetchJson, withRetry } from "./http";
import {
  asString,
  cleanDecimal,
  dateOnly,
  extractNextLink,
  extractRecords,
  guessCatalogueSlug,
  mapChannel,
  mapSupplierUnit,
  normalizeCurrency,
  sha256Short,
} from "./util";
import type { CollectContext, NormalizedPrice, ProviderAdapter } from "./types";

const HAPI_DOCS = "https://hdx-hapi.readthedocs.io/en/latest/";
const DEFAULT_BASE = "https://hapi.humdata.org/api/v2";
const FOOD_PRICES_PATH = "/food-security-nutrition-poverty/food-prices";
const MAX_PAGES = 100;

/** Flexible record schema — HAPI field sets evolve; keep raw payload via passthrough. */
const HapiPriceSchema = z.looseObject({
  resource_hdx_id: z.string().optional().nullable(),
  market_monitor_date: z.string().optional().nullable(),
  observation_date: z.string().optional().nullable(),
  date: z.string().optional().nullable(),
  reference_date: z.string().optional().nullable(),
  market_monitor_id: z.union([z.string(), z.number()]).optional().nullable(),
  market_id: z.union([z.string(), z.number()]).optional().nullable(),
  market_name: z.string().optional().nullable(),
  market: z.union([z.string(), z.record(z.string(), z.unknown())]).optional().nullable(),
  location_code: z.string().optional().nullable(),
  location_name: z.string().optional().nullable(),
  commodity_id: z.union([z.string(), z.number()]).optional().nullable(),
  commodity_name: z.string().optional().nullable(),
  commodity: z.union([z.string(), z.record(z.string(), z.unknown())]).optional().nullable(),
  commodity_category: z.string().optional().nullable(),
  unit: z.string().optional().nullable(),
  price: z.union([z.string(), z.number()]).optional().nullable(),
  price_value: z.union([z.string(), z.number()]).optional().nullable(),
  currency: z.string().optional().nullable(),
  price_type: z.string().optional().nullable(),
  channel: z.string().optional().nullable(),
  updated_date: z.string().optional().nullable(),
});

function pickName(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    return asString(obj.name) ?? asString(obj.commodity_name) ?? asString(obj.market_name);
  }
  return undefined;
}

function getAppIdentifier(): string {
  const value = process.env.HAPI_APP_IDENTIFIER?.trim();
  if (!value) {
    throw new ProviderConfigError(
      "HAPI app_identifier is not configured (HAPI_APP_IDENTIFIER). Generate one via the HAPI sandbox encode_identifier process.",
    );
  }
  return value;
}

export const hapiAdapter: ProviderAdapter = {
  code: "hapi",
  async collect(ctx: CollectContext): Promise<NormalizedPrice[]> {
    const identifier = getAppIdentifier();
    const base = (process.env.HAPI_BASE_URL?.trim() || DEFAULT_BASE).replace(/\/+$/, "");
    const origin = new URL(base).origin;
    const windowDays = ctx.mode === "reconcile" ? 120 : 30;
    const startDate = addDays(ctx.runDate, -windowDays);
    const endDate = ctx.runDate;

    const initial = new URL(`${base}${FOOD_PRICES_PATH}`);
    initial.searchParams.set("app_identifier", identifier);
    initial.searchParams.set("location_code", "RWA");
    initial.searchParams.set("start_date", startDate);
    initial.searchParams.set("end_date", endDate);
    initial.searchParams.set("limit", "10000");
    assertSameOrigin(initial, origin, "HAPI");

    ctx.metadata.endpoint = `${base}${FOOD_PRICES_PATH}`;
    ctx.metadata.window = { startDate, endDate };
    ctx.metadata.appIdentifierConfigured = true;

    const rawRecords: Record<string, unknown>[] = [];
    let nextUrl: string | null = initial.toString();
    let pages = 0;

    while (nextUrl && pages < MAX_PAGES) {
      const target: URL = new URL(nextUrl);
      assertSameOrigin(target, origin, "HAPI pagination");
      const body = await withRetry(
        () =>
          fetchJson<unknown>(target.toString(), {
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
        const resolved: URL = new URL(next, target);
        assertSameOrigin(resolved, origin, "HAPI pagination");
        nextUrl = resolved.toString();
      } else {
        nextUrl = null;
      }
    }

    ctx.metadata.pages = pages;
    ctx.metadata.rawRecordCount = rawRecords.length;

    if (rawRecords.length === 0) {
      ctx.metadata.noData = "NO_DATA";
      ctx.metadata.reason = "HAPI returned no Rwanda (RWA) food-price records for the query window.";
    }

    const result: NormalizedPrice[] = [];
    for (const raw of rawRecords) {
      const parsed = HapiPriceSchema.safeParse(raw);
      if (!parsed.success) {
        result.push({
          externalId: "",
          kind: "market_observation",
          channel: "unknown",
          price: "",
          currency: "",
          unit: "",
          raw,
        });
        continue;
      }
      const p = parsed.data as Record<string, unknown>;
      const commodityName = asString(p.commodity_name) ?? pickName(p.commodity);
      const commodityId =
        p.commodity_id !== undefined && p.commodity_id !== null ? String(p.commodity_id) : undefined;
      const marketName = asString(p.market_name) ?? pickName(p.market);
      const marketId =
        p.market_id !== undefined && p.market_id !== null ? String(p.market_id) : undefined;
      const obs = dateOnly(
        p.market_monitor_date ?? p.observation_date ?? p.date ?? p.reference_date,
      );
      const price = cleanDecimal(p.price ?? p.price_value);
      const unit = mapSupplierUnit(asString(p.unit));
      const currency = normalizeCurrency(p.currency, "");
      const channel = mapChannel(asString(p.price_type ?? p.channel));

      const idSource =
        commodityId && obs && (marketId || marketName)
          ? `hapi:${asString(p.resource_hdx_id) ?? "rwa"}:${commodityId}:${marketId ?? marketName}:${obs}`
          : `hapi:${sha256Short(raw)}`;

      result.push({
        externalId: idSource,
        sourceProductId: commodityId ? `hapi:${commodityId}` : undefined,
        sourceProductName: commodityName,
        productSlug: commodityName ? guessCatalogueSlug(commodityName) : undefined,
        sourceMarketId: marketId ? `hapi:${marketId}` : undefined,
        sourceMarketName: marketName,
        kind: "market_observation",
        channel,
        price,
        currency,
        unit,
        observationDate: obs,
        sourceUrl: HAPI_DOCS,
        dataQuality: {
          providerLocationCode: asString(p.location_code) ?? "RWA",
          providerResource: asString(p.resource_hdx_id) ?? null,
        },
        raw,
      });
    }

    void ProviderPermanentError;
    return result;
  },
};
