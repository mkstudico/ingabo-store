import { z } from "zod";
import { CATEGORY_ORDER, ISO_CURRENCIES, UNIT_ALIASES, UNIT_DIMENSIONS } from "@/lib/constants";

/** Decimal money/price string — never a JS float. */
export const decimalString = z
  .string()
  .trim()
  .regex(/^\d+(\.\d+)?$/, "Must be a non-negative decimal string")
  .refine((v) => v.length <= 24, "Decimal string too long");

export const isoDateString = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Must be a YYYY-MM-DD date")
  .refine((v) => {
    const [y, m, d] = v.split("-").map(Number);
    if (!y || !m || !d) return false;
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  }, "Invalid calendar date");

export const isoDateTimeString = z
  .string()
  .trim()
  .refine((v) => !Number.isNaN(Date.parse(v)), "Must be an ISO date-time");

export const normalizedPriceSchema = z.object({
  externalId: z.string().trim().min(1),
  productSlug: z.string().trim().min(1).optional(),
  sourceProductId: z.string().trim().min(1).optional(),
  sourceProductName: z.string().trim().min(1).optional(),
  marketSlug: z.string().trim().min(1).optional(),
  sourceMarketId: z.string().trim().min(1).optional(),
  sourceMarketName: z.string().trim().min(1).optional(),
  kind: z.enum([
    "market_observation",
    "official_tariff",
    "international_benchmark",
    "statistical_series",
  ]),
  channel: z.enum([
    "farmgate",
    "wholesale",
    "retail",
    "regulated_maximum",
    "benchmark",
    "unknown",
  ]),
  price: decimalString,
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => ISO_CURRENCIES.has(v), "Unsupported ISO currency code"),
  unit: z
    .string()
    .trim()
    .transform((v) => {
      const lower = v.toLowerCase();
      return UNIT_ALIASES[lower] ?? lower;
    })
    .refine((v) => Boolean(UNIT_DIMENSIONS[v]), "Unrecognized unit"),
  observationDate: isoDateString.optional(),
  publishedAt: isoDateTimeString.optional(),
  effectiveFrom: isoDateTimeString.optional(),
  effectiveTo: isoDateTimeString.optional(),
  variety: z.string().trim().optional(),
  grade: z.string().trim().optional(),
  sourceUrl: z.string().trim().url().optional(),
  sourceDocumentId: z.string().uuid().optional(),
  forceReview: z.boolean().optional(),
  dataQuality: z.record(z.string(), z.unknown()).optional(),
  raw: z.unknown(),
});

export type NormalizedPriceInput = z.input<typeof normalizedPriceSchema>;

export const reviewActionSchema = z.object({
  observationId: z.string().uuid(),
  action: z.enum(["approve", "reject", "needs_review"]),
  reason: z.string().trim().max(500).optional(),
});

export const apiPriceQuerySchema = z.object({
  q: z.string().trim().max(80).optional(),
  product: z.string().trim().max(80).optional(),
  category: z.string().trim().max(80).optional(),
  market: z.string().trim().max(80).optional(),
  district: z.string().trim().max(80).optional(),
  channel: z
    .enum(["farmgate", "wholesale", "retail", "regulated_maximum", "benchmark", "unknown"])
    .optional(),
  kind: z
    .enum([
      "market_observation",
      "official_tariff",
      "international_benchmark",
      "statistical_series",
    ])
    .optional(),
  source: z.string().trim().max(80).optional(),
  from: isoDateString.optional(),
  to: isoDateString.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sort: z.enum(["newest", "oldest", "updated"]).default("newest"),
});

export type ApiPriceQuery = z.infer<typeof apiPriceQuerySchema>;

export const apiLatestQuerySchema = z.object({
  product: z.string().trim().max(80).optional(),
  category: z.string().trim().max(80).optional(),
  kind: z
    .enum([
      "market_observation",
      "official_tariff",
      "international_benchmark",
      "statistical_series",
    ])
    .optional(),
  source: z.string().trim().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const apiProductsQuerySchema = z.object({
  category: z.string().trim().max(80).optional(),
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const apiMarketsQuerySchema = z.object({
  district: z.string().trim().max(80).optional(),
  province: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const apiBenchmarksQuerySchema = z.object({
  product: z.string().trim().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export type ApiLatestQuery = z.infer<typeof apiLatestQuerySchema>;
export type ApiProductsQuery = z.infer<typeof apiProductsQuerySchema>;
export type ApiMarketsQuery = z.infer<typeof apiMarketsQuerySchema>;
export type ApiBenchmarksQuery = z.infer<typeof apiBenchmarksQuerySchema>;

export const CATALOGUE_CATEGORIES = CATEGORY_ORDER;
