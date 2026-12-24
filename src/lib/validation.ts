import { ISO_CURRENCIES, UNIT_ALIASES, UNIT_DIMENSIONS, VALID_CHANNELS, VALID_KINDS } from "./constants";
import { kigaliDateString, type ObservationKind } from "./freshness";
import type { NormalizedPrice } from "@/collectors/types";

export type ProductRef = {
  id: string;
  slug: string;
  name: string;
  category: string;
  defaultUnit: string;
  active: boolean;
};

export type MarketRef = {
  id: string;
  slug: string;
  name: string;
  district: string | null;
  province: string | null;
};

export type ComparableObservation = {
  price: string;
  currency: string;
  unit: string;
};

export type ValidationIssue = {
  code: string;
  message: string;
};

export type ValidatedPrice = {
  externalId: string;
  productId: string | null;
  marketId: string | null;
  kind: ObservationKind;
  channel: NormalizedPrice["channel"];
  price: string;
  currency: string;
  unit: string;
  observationDate: string | null;
  publishedAt: string | null;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  variety: string | null;
  grade: string | null;
  sourceUrl: string | null;
  sourceDocumentId: string | null;
};

export type PriceValidationContext = {
  sourceCode: string;
  product: ProductRef | null;
  market: MarketRef | null;
  marketWasProvided: boolean;
  redistributionApproved: boolean;
  comparableLatest: ComparableObservation | null;
  now?: Date;
};

export type PriceValidationResult = {
  valid: boolean;
  errors: ValidationIssue[];
  flags: ValidationIssue[];
  requiresReview: boolean;
  reviewStatus: "pending" | "approved";
  normalized: ValidatedPrice | null;
};

const DECIMAL_RE = /^\d+(\.\d+)?$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ABS_PRICE = 1e14;
const MIN_OBSERVATION_DATE = "1960-01-01";

const KIND_CHANNEL_COMPAT: Record<ObservationKind, ReadonlyArray<NormalizedPrice["channel"]>> = {
  market_observation: ["farmgate", "wholesale", "retail", "unknown"],
  official_tariff: ["regulated_maximum"],
  international_benchmark: ["benchmark"],
  statistical_series: ["unknown", "farmgate", "wholesale", "retail", "benchmark"],
};

export function normalizeUnit(unit: string): string {
  const lower = unit.trim().toLowerCase();
  return UNIT_ALIASES[lower] ?? lower;
}

export function unitDimension(unit: string): "mass" | "volume" | "count" | null {
  return UNIT_DIMENSIONS[normalizeUnit(unit)] ?? null;
}

function isValidCalendarDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function isValidIsoDateTime(value: string): boolean {
  return !Number.isNaN(Date.parse(value));
}

function decimalPlaces(value: string): number {
  const idx = value.indexOf(".");
  return idx === -1 ? 0 : value.length - idx - 1;
}

function normalizeDecimal(value: string): string {
  const trimmed = value.trim();
  if (!trimmed.includes(".")) return trimmed.replace(/^0+(?=\d)/, "");
  let [intPart, fracPart] = trimmed.split(".");
  intPart = intPart.replace(/^0+(?=\d)/, "");
  fracPart = fracPart.replace(/0+$/, "");
  return fracPart ? `${intPart}.${fracPart}` : intPart;
}

/**
 * Business rules from section 5 (Validation and data-quality engine).
 * A successful HTTP response is never treated as proof that data is correct.
 */
export function validatePrice(
  record: NormalizedPrice,
  ctx: PriceValidationContext,
): PriceValidationResult {
  const errors: ValidationIssue[] = [];
  const flags: ValidationIssue[] = [];
  const now = ctx.now ?? new Date();
  const todayKigali = kigaliDateString(now);

  const externalId = typeof record.externalId === "string" ? record.externalId.trim() : "";
  if (!externalId) {
    errors.push({ code: "missing_external_id", message: "Provider record ID is missing." });
  }

  const priceRaw = typeof record.price === "string" ? record.price.trim() : "";
  let price: string | null = null;
  if (!DECIMAL_RE.test(priceRaw)) {
    errors.push({ code: "invalid_price", message: "Price must be a finite, non-negative decimal string." });
  } else {
    const normalized = normalizeDecimal(priceRaw);
    const integerDigits = normalized.split(".")[0].length;
    if (integerDigits > 14 || decimalPlaces(normalized) > 6) {
      errors.push({ code: "price_precision", message: "Price exceeds NUMERIC(20,6) precision." });
    } else if (Number(normalized) > MAX_ABS_PRICE) {
      errors.push({ code: "price_range", message: "Price is implausibly large." });
    } else {
      price = normalized;
    }
  }

  const currency = typeof record.currency === "string" ? record.currency.trim().toUpperCase() : "";
  if (!/^[A-Z]{3}$/.test(currency) || !ISO_CURRENCIES.has(currency)) {
    errors.push({ code: "invalid_currency", message: `Unsupported ISO currency "${record.currency ?? ""}".` });
  }

  const unit = typeof record.unit === "string" ? normalizeUnit(record.unit) : "";
  const dim = unitDimension(unit);
  if (!unit || !dim) {
    errors.push({ code: "invalid_unit", message: `Unrecognized unit "${record.unit ?? ""}".` });
  } else if (ctx.product) {
    const productDim = unitDimension(ctx.product.defaultUnit);
    if (productDim && dim !== productDim) {
      errors.push({
        code: "unit_incompatible",
        message: `Unit "${unit}" (${dim}) is not compatible with the product's default unit "${ctx.product.defaultUnit}" (${productDim}). Conversions are never applied implicitly.`,
      });
    }
  }

  const kind = record.kind;
  const channel = record.channel;
  if (!VALID_KINDS.includes(kind as (typeof VALID_KINDS)[number])) {
    errors.push({ code: "invalid_kind", message: `Unknown observation kind "${String(kind)}".` });
  }
  if (!VALID_CHANNELS.includes(channel as (typeof VALID_CHANNELS)[number])) {
    errors.push({ code: "invalid_channel", message: `Unknown price channel "${String(channel)}".` });
  } else if (VALID_KINDS.includes(kind as (typeof VALID_KINDS)[number])) {
    const allowed = KIND_CHANNEL_COMPAT[kind as ObservationKind];
    if (!allowed.includes(channel)) {
      errors.push({
        code: "channel_kind_mismatch",
        message: `Channel "${channel}" is not valid for kind "${kind}".`,
      });
    }
  }

  if (!ctx.product) {
    errors.push({
      code: "unmapped_product",
      message: record.productSlug
        ? `Product slug "${record.productSlug}" does not match an active catalogue item.`
        : `No approved catalogue item matches provider product "${record.sourceProductName ?? record.sourceProductId ?? "unknown"}".`,
    });
  } else if (!ctx.product.active) {
    errors.push({ code: "inactive_product", message: `Product "${ctx.product.slug}" is inactive.` });
  }

  if (ctx.marketWasProvided && !ctx.market) {
    errors.push({
      code: "unmapped_market",
      message: `Market "${record.marketSlug ?? record.sourceMarketName ?? record.sourceMarketId}" does not match an approved market.`,
    });
  } else if (!ctx.market && kind === "market_observation") {
    flags.push({
      code: "missing_market",
      message: "Market-specific observation has no mapped Rwanda market; requires review.",
    });
  }

  let observationDate: string | null = null;
  if (record.observationDate) {
    const raw = String(record.observationDate).slice(0, 10);
    if (!isValidCalendarDate(raw)) {
      errors.push({ code: "invalid_observation_date", message: `Invalid observation date "${record.observationDate}".` });
    } else if (raw > addDays(todayKigali, 1)) {
      errors.push({ code: "future_observation_date", message: "Observation date is implausibly in the future." });
    } else if (raw < MIN_OBSERVATION_DATE) {
      errors.push({ code: "ancient_observation_date", message: "Observation date predates 1960 and is implausible." });
    } else {
      observationDate = raw;
    }
  } else if (kind !== "official_tariff") {
    errors.push({ code: "missing_observation_date", message: "Observation date is required." });
  }

  let effectiveFrom: string | null = null;
  let effectiveTo: string | null = null;
  let publishedAt: string | null = null;

  if (record.publishedAt) {
    if (!isValidIsoDateTime(record.publishedAt)) {
      errors.push({ code: "invalid_published_at", message: "publishedAt is not a valid date-time." });
    } else {
      publishedAt = new Date(record.publishedAt).toISOString();
    }
  }
  if (record.effectiveFrom) {
    if (!isValidIsoDateTime(record.effectiveFrom)) {
      errors.push({ code: "invalid_effective_from", message: "effectiveFrom is not a valid date-time." });
    } else {
      effectiveFrom = new Date(record.effectiveFrom).toISOString();
    }
  }
  if (record.effectiveTo) {
    if (!isValidIsoDateTime(record.effectiveTo)) {
      errors.push({ code: "invalid_effective_to", message: "effectiveTo is not a valid date-time." });
    } else {
      effectiveTo = new Date(record.effectiveTo).toISOString();
    }
  }
  if (effectiveFrom && effectiveTo && Date.parse(effectiveTo) <= Date.parse(effectiveFrom)) {
    errors.push({ code: "effective_range", message: "effectiveTo must be after effectiveFrom." });
  }
  if (kind === "official_tariff" && !effectiveFrom && !observationDate) {
    errors.push({
      code: "missing_effective_date",
      message: "Official tariffs require an effective date or observation date.",
    });
  }

  if (price && ctx.comparableLatest && ctx.comparableLatest.currency === currency) {
    const previous = ctx.comparableLatest.price;
    if (DECIMAL_RE.test(previous)) {
      const prevNum = Number(previous);
      const nextNum = Number(price);
      if (prevNum > 0) {
        const ratio = nextNum / prevNum;
        if (nextNum === 0 || ratio >= 3 || ratio <= 1 / 3) {
          flags.push({
            code: "price_movement",
            message: `Price moved from ${previous} to ${price} (${ratio.toFixed(2)}×) compared with the last comparable approved observation.`,
          });
        }
      }
    }
  }

  if (!ctx.redistributionApproved) {
    flags.push({
      code: "redistribution_not_approved",
      message: "Commercial redistribution permission for this source has not been confirmed; record requires review.",
    });
  }

  if (record.forceReview) {
    flags.push({
      code: "manual_verification_required",
      message: "Document-extracted value requires an administrator to verify it against the original publication.",
    });
  }

  const valid = errors.length === 0;
  const requiresReview = flags.length > 0;
  const reviewStatus: "pending" | "approved" = valid && !requiresReview ? "approved" : "pending";

  const normalized: ValidatedPrice | null = valid
    ? {
        externalId,
        productId: ctx.product?.id ?? null,
        marketId: ctx.market?.id ?? null,
        kind,
        channel,
        price: price as string,
        currency,
        unit,
        observationDate,
        publishedAt,
        effectiveFrom,
        effectiveTo,
        variety: record.variety?.trim() || null,
        grade: record.grade?.trim() || null,
        sourceUrl: record.sourceUrl?.trim() || null,
        sourceDocumentId: record.sourceDocumentId ?? null,
      }
    : null;

  return { valid, errors, flags, requiresReview, reviewStatus, normalized };
}

/** Utility for tests: age in days of an observation date relative to now (Kigali date). */
export function observationAgeDays(observationDate: string, now: Date = new Date()): number {
  const today = kigaliDateString(now);
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${observationDate}T00:00:00Z`)) / 86_400_000);
}
