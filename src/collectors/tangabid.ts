import { z } from "zod";
import { ProviderConfigError, ProviderPermanentError } from "@/lib/errors";
import { addDays, assertSameOrigin, fetchJson, withRetry } from "./http";
import { asString, cleanDecimal, dateOnly, extractNextLink, extractRecords, normalizeCurrency } from "./util";
import type { CollectContext, NormalizedPrice, ProviderAdapter } from "./types";

const BASE = "https://tangabid.com/api/v1/market-intelligence/";
const ORIGIN = new URL(BASE).origin;
const MAX_PAGES = 200;

/**
 * TangaBid price record. Kept permissive with passthrough so schema evolution
 * never silently drops fields from the archived raw payload.
 */
const TangaPriceSchema = z.looseObject({
  id: z.union([z.string(), z.number()]),
  observation_date: z.string().min(8),
  price: z.union([z.string(), z.number()]),
  currency: z.string().optional().nullable(),
  unit: z.string().min(1),
  channel: z.string().optional().nullable(),
  variety: z.string().optional().nullable(),
  grade: z.string().optional().nullable(),
  commodity: z
    .looseObject({
      id: z.union([z.string(), z.number()]),
      name: z.string().min(1),
    })
    .optional()
    .nullable(),
  market: z
    .looseObject({
      id: z.union([z.string(), z.number()]),
      name: z.string().min(1),
    })
    .optional()
    .nullable(),
  district: z.string().optional().nullable(),
  source: z.looseObject({ name: z.string() }).optional().nullable(),
});

function mapTangaChannel(value: string | null | undefined): NormalizedPrice["channel"] {
  const s = (value ?? "").toLowerCase();
  if (/farm.?gate|producer/.test(s)) return "farmgate";
  if (/whole.?sale/.test(s)) return "wholesale";
  if (/retail/.test(s)) return "retail";
  return "unknown";
}

function requireKey(): string {
  const key = process.env.TANGABID_API_KEY?.trim();
  if (!key) {
    throw new ProviderConfigError(
      "TangaBid API key is not configured (TANGABID_API_KEY). Production approval and commercial redistribution permission are required.",
    );
  }
  return key;
}

async function tangaFetch(path: string, key: string): Promise<unknown> {
  const url = new URL(path, BASE);
  assertSameOrigin(url, ORIGIN, "TangaBid");
  return withRetry(
    () =>
      fetchJson(url.toString(), {
        timeoutMs: 30_000,
        maxBytes: 8 * 1024 * 1024,
        headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
      }),
    { retries: 3 },
  );
}

async function fetchAllPages(path: string, key: string): Promise<{ records: Record<string, unknown>[]; pages: number }> {
  const records: Record<string, unknown>[] = [];
  let next: string | null = path;
  let pages = 0;
  let first = true;

  while (next && pages < MAX_PAGES) {
    const pathOrUrl = next;
    const body =
      first && !/^https?:\/\//i.test(pathOrUrl)
        ? await tangaFetch(pathOrUrl, key)
        : await withRetry(
            () => {
              const url = new URL(pathOrUrl, BASE);
              assertSameOrigin(url, ORIGIN, "TangaBid pagination");
              return fetchJson(url.toString(), {
                timeoutMs: 30_000,
                maxBytes: 8 * 1024 * 1024,
                headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
              });
            },
            { retries: 3 },
          );
    first = false;
    pages += 1;
    records.push(...extractRecords(body));
    next = extractNextLink(body);
  }

  if (next) {
    throw new ProviderPermanentError(`TangaBid pagination exceeded ${MAX_PAGES} pages`);
  }
  return { records, pages };
}

const SOURCE_LINKS = "https://tangabid.com/data-access/";

export const tangabidAdapter: ProviderAdapter = {
  code: "tangabid",
  async collect(ctx: CollectContext): Promise<NormalizedPrice[]> {
    const key = requireKey();
    const windowDays = ctx.mode === "reconcile" ? 90 : 7;
    const from = addDays(ctx.runDate, -windowDays);
    const to = ctx.runDate;

    // 1. Synchronise product and market directories first.
    const [products, markets] = await Promise.all([
      tangaFetch("products/", key),
      tangaFetch("markets/", key),
    ]);
    ctx.metadata.window = { from, to };
    ctx.metadata.productDirectoryCount = extractRecords(products).length;
    ctx.metadata.marketDirectoryCount = extractRecords(markets).length;

    // 2. Fetch observations with a small overlapping date window.
    const { records, pages } = await fetchAllPages(`prices/?from=${from}&to=${to}&page_size=100`, key);
    ctx.metadata.pricePages = pages;

    const result: NormalizedPrice[] = [];
    for (const raw of records) {
      const parsed = TangaPriceSchema.safeParse(raw);
      if (!parsed.success) {
        // Unparseable provider records are still archived/quarantined via schema failure.
        result.push({
          externalId: "",
          kind: "market_observation",
          channel: "unknown",
          price: "",
          currency: "RWF",
          unit: "kg",
          raw,
        });
        continue;
      }
      const p = parsed.data;
      const commodity = p.commodity ?? null;
      const market = p.market ?? null;
      result.push({
        externalId: `tangabid:${String(p.id)}`,
        sourceProductId: commodity ? String(commodity.id) : undefined,
        sourceProductName: commodity?.name,
        sourceMarketId: market ? String(market.id) : undefined,
        sourceMarketName: market?.name,
        kind: "market_observation",
        channel: mapTangaChannel(p.channel),
        price: cleanDecimal(p.price),
        currency: normalizeCurrency(p.currency, "RWF"),
        unit: p.unit,
        observationDate: dateOnly(p.observation_date),
        variety: p.variety ?? undefined,
        grade: p.grade ?? undefined,
        sourceUrl: SOURCE_LINKS,
        raw,
      });
    }

    if (result.length === 0) ctx.metadata.noData = true;
    ctx.metadata.providerSource = asString(records[0]?.source && (records[0].source as Record<string, unknown>).name);
    return result;
  },
};
