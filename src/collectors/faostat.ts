import { z } from "zod";
import { ProviderConfigError, ProviderPermanentError } from "@/lib/errors";
import { assertSameOrigin, fetchJson, withRetry } from "./http";
import {
  asNumberString,
  asRecord,
  asString,
  cleanDecimal,
  extractNextLink,
  extractRecords,
  guessCatalogueSlug,
  mapSupplierUnit,
} from "./util";
import type { CollectContext, NormalizedPrice, ProviderAdapter } from "./types";

const DEFAULT_BASE = "https://faostatservices.fao.org/api/v1";
const TARGET_SLUGS = ["coffee", "tea", "cocoa", "wheat", "maize"] as const;

type FaostatAuth = { token: string; base: string; origin: string };

type DimensionEntry = { code: string; name: string };

function requireBase(): string {
  return (process.env.FAOSTAT_BASE_URL?.trim() || DEFAULT_BASE).replace(/\/+$/, "");
}

async function authenticate(): Promise<FaostatAuth> {
  const base = requireBase();
  const origin = new URL(base).origin;
  const tokenEnv = process.env.FAOSTAT_TOKEN?.trim();
  if (tokenEnv) return { token: tokenEnv, base, origin };

  const username = process.env.FAOSTAT_USERNAME?.trim();
  const password = process.env.FAOSTAT_PASSWORD;
  if (!username || !password) {
    throw new ProviderConfigError(
      "FAOSTAT credentials are not configured (FAOSTAT_USERNAME / FAOSTAT_PASSWORD or FAOSTAT_TOKEN).",
    );
  }

  const loginUrl = new URL(`${base}/login`);
  assertSameOrigin(loginUrl, origin, "FAOSTAT login");

  const response = await fetch(loginUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ username, password }),
    signal: AbortSignal.timeout(20_000),
  }).catch((error) => {
    throw new Error(`FAOSTAT login request failed: ${error instanceof Error ? error.message : "network error"}`);
  });

  if (response.status === 429) {
    throw new ProviderPermanentError("FAOSTAT login rate limited (429).");
  }
  if (response.status === 401 || response.status === 403) {
    throw new ProviderPermanentError(`FAOSTAT login rejected (HTTP ${response.status}); verify FAOSTAT credentials.`);
  }
  if (!response.ok) {
    throw new Error(`FAOSTAT login HTTP ${response.status}`);
  }
  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  const token =
    asString(data?.access_token) ??
    asString(data?.token) ??
    asString(data?.jwt) ??
    asString(asRecord(data?.data)?.access_token);
  if (!token) {
    throw new ProviderPermanentError("FAOSTAT login response did not include an access token.");
  }
  return { token, base, origin };
}

async function apiGet(auth: FaostatAuth, path: string): Promise<unknown> {
  const url = new URL(path.startsWith("/") ? path : `${auth.base}/${path}`);
  assertSameOrigin(url, auth.origin, "FAOSTAT");
  return withRetry(
    () =>
      fetchJson(url.toString(), {
        timeoutMs: 45_000,
        maxBytes: 12 * 1024 * 1024,
        headers: { Authorization: `Bearer ${auth.token}`, Accept: "application/json" },
      }),
    { retries: 3 },
  );
}

function toDimensions(list: unknown): DimensionEntry[] {
  if (!Array.isArray(list)) return [];
  const out: DimensionEntry[] = [];
  for (const entry of list) {
    const obj = asRecord(entry);
    if (!obj) continue;
    const code = asString(obj.code) ?? asString(obj.Code) ?? asString(obj.id) ?? asString(obj.value);
    const name =
      asString(obj.name) ?? asString(obj.Name) ?? asString(obj.label) ?? asString(obj.description) ?? code;
    if (code && name) out.push({ code, name });
  }
  return out;
}

async function discoverDimension(
  auth: FaostatAuth,
  domainCode: string,
  kind: "elements" | "items" | "areas",
): Promise<DimensionEntry[]> {
  const candidates = [
    `definitions/domain/${encodeURIComponent(domainCode)}/${kind}`,
    `definitions/domain/${encodeURIComponent(domainCode)}/category/${kind}`,
    `definitions/${kind}`,
  ];
  for (const path of candidates) {
    try {
      const body = await apiGet(auth, path);
      const record = asRecord(body);
      const direct =
        toDimensions(record?.[kind]).length > 0
          ? toDimensions(record?.[kind])
          : toDimensions(record?.[kind.replace(/s$/, "")]);
      if (direct.length) return direct;
      const fromList = toDimensions(extractRecords(body));
      if (fromList.length) return fromList;
    } catch (error) {
      if (error instanceof ProviderPermanentError && /HTTP 401|HTTP 403/.test(error.message)) throw error;
    }
  }
  return [];
}

function pickByPattern(entries: DimensionEntry[], pattern: RegExp): DimensionEntry[] {
  return entries.filter((e) => pattern.test(e.name));
}

async function discoverDomain(auth: FaostatAuth): Promise<{ code: string; name: string }> {
  const body = await apiGet(auth, "definitions/domain");
  const entries = toDimensions(extractRecords(body));
  if (entries.length === 0) {
    throw new ProviderPermanentError(
      "FAOSTAT definitions/domain returned no domains; cannot verify the producer-price domain code.",
    );
  }
  // Verify the domain against current metadata rather than trusting a hardcoded code.
  const byCode = entries.find((e) => e.code.toUpperCase() === "PP");
  const byName = entries.find((e) => /producer\s*prices?/i.test(e.name) && !/index|indexes|indices/i.test(e.name));
  const chosen = byCode ?? byName;
  if (!chosen) {
    throw new ProviderPermanentError(
      "FAOSTAT metadata does not list a Producer Prices domain (code PP); verify domain codes in current FAOSTAT metadata.",
    );
  }
  if (!/producer|price/i.test(chosen.name)) {
    throw new ProviderPermanentError(
      `FAOSTAT domain ${chosen.code} is named "${chosen.name}", which does not match Producer Prices; refusing to import.`,
    );
  }
  return { code: chosen.code, name: chosen.name };
}

function parseFaostatUnit(elementName: string, rawUnit: string | undefined): string {
  const source = `${elementName} ${rawUnit ?? ""}`;
  if (/\btonne|\bton\b|\bmt\b/i.test(source)) return "tonne";
  if (/\bkg\b|kilogram/i.test(source)) return "kg";
  if (rawUnit) return mapSupplierUnit(rawUnit);
  return "tonne";
}

function parseFaostatCurrency(elementName: string): string {
  if (/\bUSD\b|US\$|dollar/i.test(elementName)) return "USD";
  // FAOSTAT "SLC" = standard local currency; the area filter is Rwanda (RWF).
  if (/\bSLC\b|local currency/i.test(elementName)) return "RWF";
  return "USD";
}

const FaostatRowSchema = z.looseObject({
  Year: z.union([z.string(), z.number()]).optional(),
  Value: z.union([z.string(), z.number()]).optional(),
  Item: z.string().optional(),
  Element: z.string().optional(),
  Area: z.string().optional(),
  Unit: z.string().optional(),
  "Item Code": z.union([z.string(), z.number()]).optional(),
  "Element Code": z.union([z.string(), z.number()]).optional(),
  "Area Code": z.union([z.string(), z.number()]).optional(),
});

export const faostatAdapter: ProviderAdapter = {
  code: "faostat",
  async collect(ctx: CollectContext): Promise<NormalizedPrice[]> {
    const auth = await authenticate();

    const domain = await discoverDomain(auth);
    ctx.metadata.domain = domain;

    // Discover dimensions from metadata before requesting any data.
    const [elements, items, areas] = await Promise.all([
      discoverDimension(auth, domain.code, "elements"),
      discoverDimension(auth, domain.code, "items"),
      discoverDimension(auth, domain.code, "areas"),
    ]);

    const producerElements = pickByPattern(elements, /producer\s*price/i);
    if (producerElements.length === 0) {
      throw new ProviderPermanentError(
        `FAOSTAT metadata for domain ${domain.code} did not expose a Producer Price element; verify dimensions before importing.`,
      );
    }
    // Prefer standard-local-currency series (no FX conversion); otherwise first discovered.
    const chosenElement =
      producerElements.find((e) => /\bSLC\b|local currency/i.test(e.name)) ?? producerElements[0];

    const targetItems: Array<{ item: DimensionEntry; slug: string }> = [];
    for (const item of items) {
      if (targetItems.some((t) => t.item.code === item.code)) continue;
      const slug = guessCatalogueSlug(item.name);
      if (slug && (TARGET_SLUGS as readonly string[]).includes(slug)) {
        // Keep the primary commodity entry (skip processed/secondary variants).
        const existing = targetItems.find((t) => t.slug === slug);
        if (!existing) targetItems.push({ item, slug });
      }
    }
    if (targetItems.length === 0) {
      throw new ProviderPermanentError(
        "FAOSTAT metadata did not expose item codes for coffee, tea, cocoa, wheat or maize; verify item dimensions.",
      );
    }

    const rwanda = areas.find((a) => /^rwanda$/i.test(a.name.trim()));
    if (!rwanda) {
      throw new ProviderPermanentError("FAOSTAT metadata did not include an area entry named Rwanda; verify area codes.");
    }

    ctx.metadata.dimensions = {
      element: chosenElement,
      items: targetItems.map((t) => ({ code: t.item.code, name: t.item.name, slug: t.slug })),
      area: rwanda,
    };

    const endYear = Number(ctx.runDate.slice(0, 4));
    const startYear = endYear - 2;
    const params = new URLSearchParams({
      area_code: rwanda.code,
      element_code: chosenElement.code,
      item_code: targetItems.map((t) => t.item.code).join(","),
      year: `${startYear},${endYear}`,
    });

    let next: string | null = `data?${params.toString()}`;
    const rows: unknown[] = [];
    let pages = 0;
    while (next && pages < 20) {
      const body = await apiGet(auth, next);
      pages += 1;
      rows.push(...extractRecords(body));
      const nextLink = extractNextLink(body);
      if (!nextLink) break;
      const nextUrl = new URL(nextLink, auth.base);
      assertSameOrigin(nextUrl, auth.origin, "FAOSTAT pagination");
      next = nextUrl.toString().startsWith(auth.base) ? nextUrl.toString().slice(auth.base.length + 1) : nextUrl.toString();
    }
    ctx.metadata.pages = pages;
    ctx.metadata.windowYears = { startYear, endYear };

    const itemByCode = new Map(targetItems.map((t) => [t.item.code, t]));
    const itemByName = new Map(targetItems.map((t) => [t.item.name.toLowerCase(), t]));

    const result: NormalizedPrice[] = [];
    for (const raw of rows) {
      const parsed = FaostatRowSchema.safeParse(raw);
      const r: Record<string, unknown> = parsed.success
        ? (parsed.data as Record<string, unknown>)
        : ((raw ?? {}) as Record<string, unknown>);
      const year = asString(r.Year) ?? asString(r.year);
      const value = asNumberString(r.Value) ?? asNumberString(r.value);
      const itemName = asString(r.Item) ?? asString(r.item);
      const itemCode = asString(r["Item Code"]) ?? asString(r.item_code) ?? asString(r.itemCode);
      const elementName = asString(r.Element) ?? asString(r.element) ?? chosenElement.name;
      const rawUnit = asString(r.Unit) ?? asString(r.unit);
      if (!year || value === null || value === undefined || !/^\d{4}$/.test(year)) continue;
      if (Number(year) < startYear || Number(year) > endYear) continue;

      const mapping =
        (itemCode ? itemByCode.get(itemCode) : undefined) ??
        (itemName ? itemByName.get(itemName.toLowerCase()) : undefined);
      const slug = mapping?.slug ?? (itemName ? guessCatalogueSlug(itemName) : undefined);
      if (!slug || !(TARGET_SLUGS as readonly string[]).includes(slug)) continue;

      const currency = parseFaostatCurrency(elementName);
      const unit = parseFaostatUnit(elementName, rawUnit);

      result.push({
        externalId: `faostat:${domain.code}:${chosenElement.code}:${mapping?.item.code ?? itemCode ?? slug}:${year}`,
        productSlug: slug,
        sourceProductId: mapping?.item.code ?? itemCode,
        sourceProductName: itemName ?? mapping?.item.name,
        kind: "statistical_series",
        channel: "farmgate",
        price: cleanDecimal(value),
        currency,
        unit,
        // Annual reference period: observation date marks the start of the year.
        observationDate: `${year}-01-01`,
        sourceUrl: "https://www.fao.org/faostat/en/#data/PP",
        dataQuality: {
          periodYear: Number(year),
          periodType: "annual",
          note: "Annual FAOSTAT producer-price statistic; observation date marks the start of the reference year. Historical statistic, not a daily retail price.",
          providerElement: elementName,
          providerItem: itemName ?? mapping?.item.name ?? null,
        },
        raw,
      });
    }

    if (result.length === 0) {
      ctx.metadata.noData = true;
    }
    return result;
  },
};
