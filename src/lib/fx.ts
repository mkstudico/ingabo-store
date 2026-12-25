/**
 * Pure FX helpers shared by the server-side live-rate service and the public
 * price board. Nothing in this module hardcodes a conversion rate: every
 * number comes from a live provider payload parsed at runtime (or a persisted
 * snapshot of one). The only fixed data here is currency metadata (names,
 * symbols and display decimals).
 */

import { ISO_CURRENCIES } from "./constants";

export const BASE_CURRENCY = "RWF" as const;
export const DEFAULT_CURRENCY = "RWF" as const;

export type CurrencyMeta = {
  code: string;
  name: string;
  symbol: string;
  decimals: number;
};

/** Currencies offered in the public currency switcher, in display order. */
export const DISPLAY_CURRENCIES: ReadonlyArray<CurrencyMeta> = [
  { code: "RWF", name: "Rwandan franc", symbol: "FRw", decimals: 0 },
  { code: "USD", name: "US dollar", symbol: "$", decimals: 2 },
  { code: "EUR", name: "Euro", symbol: "€", decimals: 2 },
  { code: "GBP", name: "British pound", symbol: "£", decimals: 2 },
  { code: "KES", name: "Kenyan shilling", symbol: "KSh", decimals: 2 },
  { code: "UGX", name: "Ugandan shilling", symbol: "USh", decimals: 0 },
  { code: "TZS", name: "Tanzanian shilling", symbol: "TSh", decimals: 0 },
  { code: "ZAR", name: "South African rand", symbol: "R", decimals: 2 },
  { code: "CNY", name: "Chinese yuan", symbol: "¥", decimals: 2 },
  { code: "JPY", name: "Japanese yen", symbol: "¥", decimals: 0 },
  { code: "INR", name: "Indian rupee", symbol: "₹", decimals: 2 },
  { code: "AED", name: "UAE dirham", symbol: "د.إ", decimals: 2 },
  { code: "CAD", name: "Canadian dollar", symbol: "CA$", decimals: 2 },
  { code: "AUD", name: "Australian dollar", symbol: "A$", decimals: 2 },
  { code: "CHF", name: "Swiss franc", symbol: "CHF", decimals: 2 },
];

const CURRENCY_META = new Map(DISPLAY_CURRENCIES.map((currency) => [currency.code, currency]));

function supportedCodes(): string[] {
  return Array.from(new Set([...DISPLAY_CURRENCIES.map((c) => c.code), ...ISO_CURRENCIES]));
}

export function currencyDecimals(code: string): number {
  return CURRENCY_META.get(code.trim().toUpperCase())?.decimals ?? 2;
}

export function currencyName(code: string): string {
  return CURRENCY_META.get(code.trim().toUpperCase())?.name ?? code.trim().toUpperCase();
}

export type FxAnalytics = {
  previousFetchedAt: string | null;
  /** Percentage change in RWF per unit versus the previous stored snapshot, keyed by currency. */
  changePct: Record<string, string>;
};

export type FxQuote = {
  base: typeof BASE_CURRENCY;
  defaultCurrency: typeof DEFAULT_CURRENCY;
  /** Units of each currency per 1 RWF (RWF = "1"). */
  unitsPerRwf: Record<string, string>;
  /** RWF per 1 unit of each currency (RWF = "1"). */
  rwfPerUnit: Record<string, string>;
  currencies: CurrencyMeta[];
  provider: string;
  providerUrl: string | null;
  fetchedAt: string;
  providerUpdatedAt: string | null;
  nextUpdateAt: string | null;
  stale: boolean;
  source: "live" | "snapshot" | "unavailable";
  analytics: FxAnalytics;
};

export type ParsedFxRates = {
  unitsPerRwf: Record<string, string>;
  rwfPerUnit: Record<string, string>;
  currencies: CurrencyMeta[];
  provider: string;
  providerUrl: string | null;
  providerUpdatedAt: string | null;
  nextUpdateAt: string | null;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asPositiveNumber(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

function toIsoFromUnix(value: unknown): string | null {
  const n = asPositiveNumber(value);
  if (n === null) return null;
  const date = new Date(n * 1000);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toIsoFromDate(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return null;
  const date = new Date(`${value.trim()}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toIsoFromAnyDate(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Formats a positive rate as a plain decimal string without exponent notation. */
export function rateToDecimalString(value: number, digits = 12): string {
  if (!Number.isFinite(value) || value <= 0) return "";
  const fixed = value.toFixed(digits);
  return fixed.includes(".") ? fixed.replace(/0+$/, "").replace(/\.$/, "") : fixed;
}

function buildRateMaps(
  numericRatesPerUsd: Record<string, number>,
  meta: { provider: string; providerUrl: string | null; providerUpdatedAt: string | null; nextUpdateAt: string | null },
): ParsedFxRates {
  const usd = numericRatesPerUsd.USD ?? 1;
  const rwf = numericRatesPerUsd.RWF;
  if (!Number.isFinite(usd) || usd <= 0) throw new Error("FX payload is missing a valid USD rate.");
  if (typeof rwf !== "number" || !Number.isFinite(rwf) || rwf <= 0) {
    throw new Error("FX payload is missing a valid RWF rate.");
  }

  const unitsPerRwf: Record<string, string> = { RWF: "1" };
  const rwfPerUnit: Record<string, string> = { RWF: "1" };

  for (const code of supportedCodes()) {
    if (code === "RWF") continue;
    const perUsd = code === "USD" ? usd : numericRatesPerUsd[code];
    if (typeof perUsd !== "number" || !Number.isFinite(perUsd) || perUsd <= 0) continue;
    const rwfPerOne = rwf / perUsd;
    const unitsPerOneRwf = perUsd / rwf;
    if (!Number.isFinite(rwfPerOne) || rwfPerOne <= 0) continue;
    if (!Number.isFinite(unitsPerOneRwf) || unitsPerOneRwf <= 0) continue;
    rwfPerUnit[code] = rateToDecimalString(rwfPerOne, 8);
    unitsPerRwf[code] = rateToDecimalString(unitsPerOneRwf, 12);
  }

  const currencies = DISPLAY_CURRENCIES.filter((currency) => currency.code in rwfPerUnit);
  if (!currencies.some((currency) => currency.code === "RWF")) {
    currencies.unshift(CURRENCY_META.get("RWF") ?? DISPLAY_CURRENCIES[0]);
  }

  return {
    unitsPerRwf,
    rwfPerUnit,
    currencies,
    provider: meta.provider,
    providerUrl: meta.providerUrl,
    providerUpdatedAt: meta.providerUpdatedAt,
    nextUpdateAt: meta.nextUpdateAt,
  };
}

/**
 * Parses the open ExchangeRate-API payload (`https://open.er-api.com/v6/latest/USD`).
 * Rates are quoted in units per USD; they are normalised to RWF.
 */
export function parseErApiPayload(payload: unknown): ParsedFxRates {
  const root = asRecord(payload);
  if (!root) throw new Error("FX provider returned an invalid payload.");
  if (typeof root.result === "string" && root.result !== "success") {
    throw new Error("FX provider reported an unsuccessful response.");
  }
  const rates = asRecord(root.rates);
  if (!rates) throw new Error("FX provider payload is missing rates.");

  const numeric: Record<string, number> = {};
  for (const code of supportedCodes()) {
    const n = asPositiveNumber(rates[code]);
    if (n !== null) numeric[code] = n;
  }
  numeric.USD = 1;

  return buildRateMaps(numeric, {
    provider: "ExchangeRate-API (open.er-api.com)",
    providerUrl: "https://www.exchangerate-api.com",
    providerUpdatedAt: toIsoFromUnix(root.time_last_update_unix) ?? toIsoFromAnyDate(root.time_last_update_utc),
    nextUpdateAt: toIsoFromUnix(root.time_next_update_unix),
  });
}

/**
 * Parses the free currency-api payload
 * (`https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json`).
 */
export function parseCurrencyApiPayload(payload: unknown): ParsedFxRates {
  const root = asRecord(payload);
  if (!root) throw new Error("FX fallback provider returned an invalid payload.");
  const usdTable = asRecord(root.usd);
  if (!usdTable) throw new Error("FX fallback provider payload is missing USD rates.");

  const numeric: Record<string, number> = { USD: 1 };
  for (const code of supportedCodes()) {
    if (code === "USD") continue;
    const raw = usdTable[code.toLowerCase()];
    const n = asPositiveNumber(raw);
    if (n !== null) numeric[code] = n;
  }

  return buildRateMaps(numeric, {
    provider: "Currency API (fawazahmed0 via jsDelivr)",
    providerUrl: "https://github.com/fawazahmed0/exchange-api",
    providerUpdatedAt: toIsoFromDate(root.date),
    nextUpdateAt: null,
  });
}

export function computeRateChanges(
  currentRwfPerUnit: Record<string, string>,
  previousRwfPerUnit: Record<string, string> | null | undefined,
): Record<string, string> {
  const changes: Record<string, string> = {};
  if (!previousRwfPerUnit) return changes;
  for (const [code, currentRaw] of Object.entries(currentRwfPerUnit)) {
    if (code === "RWF") continue;
    const current = Number(currentRaw);
    const previous = Number(previousRwfPerUnit[code]);
    if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) continue;
    const pct = ((current - previous) / previous) * 100;
    if (!Number.isFinite(pct)) continue;
    changes[code] = pct.toFixed(2);
  }
  return changes;
}

export function buildUnavailableQuote(now: Date = new Date()): FxQuote {
  const rwf = CURRENCY_META.get("RWF") ?? DISPLAY_CURRENCIES[0];
  return {
    base: BASE_CURRENCY,
    defaultCurrency: DEFAULT_CURRENCY,
    unitsPerRwf: { RWF: "1" },
    rwfPerUnit: { RWF: "1" },
    currencies: [rwf],
    provider: "Live exchange rates unavailable",
    providerUrl: null,
    fetchedAt: now.toISOString(),
    providerUpdatedAt: null,
    nextUpdateAt: null,
    stale: true,
    source: "unavailable",
    analytics: { previousFetchedAt: null, changePct: {} },
  };
}

export function buildFxQuote(input: {
  parsed: ParsedFxRates;
  fetchedAt: string;
  source: "live" | "snapshot";
  previousFetchedAt?: string | null;
  previousRwfPerUnit?: Record<string, string> | null;
  stale?: boolean;
}): FxQuote {
  return {
    base: BASE_CURRENCY,
    defaultCurrency: DEFAULT_CURRENCY,
    unitsPerRwf: input.parsed.unitsPerRwf,
    rwfPerUnit: input.parsed.rwfPerUnit,
    currencies: input.parsed.currencies,
    provider: input.parsed.provider,
    providerUrl: input.parsed.providerUrl,
    fetchedAt: input.fetchedAt,
    providerUpdatedAt: input.parsed.providerUpdatedAt,
    nextUpdateAt: input.parsed.nextUpdateAt,
    stale: input.stale ?? false,
    source: input.source,
    analytics: {
      previousFetchedAt: input.previousFetchedAt ?? null,
      changePct: computeRateChanges(input.parsed.rwfPerUnit, input.previousRwfPerUnit),
    },
  };
}

/* ───────────────────────── Formatting & conversion ───────────────────────── */

export function roundToDecimals(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return value;
  const factor = 10 ** Math.max(0, Math.min(8, decimals));
  return Math.round((value + Math.sign(value) * Number.EPSILON) * factor) / factor;
}

export function formatNumberGrouped(value: number, decimals = 0): string {
  if (!Number.isFinite(value)) return "—";
  const negative = value < 0;
  const fixed = Math.abs(roundToDecimals(value, decimals)).toFixed(decimals);
  const [intPart, frac = ""] = fixed.split(".");
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}${grouped}${frac ? `.${frac}` : ""}`;
}

/**
 * Converts a decimal price string into `toCurrency` using live rates.
 * RWF -> RWF (or any same-currency pair) works even when rates are unavailable.
 */
export function convertAmount(
  amount: string,
  fromCurrency: string,
  toCurrency: string,
  fx: Pick<FxQuote, "rwfPerUnit" | "unitsPerRwf"> | null | undefined,
): number | null {
  const n = Number(amount);
  if (!Number.isFinite(n)) return null;
  const from = fromCurrency.trim().toUpperCase();
  const to = toCurrency.trim().toUpperCase();
  if (from === to) return n;
  if (!fx) return null;
  const rwfPerFrom = from === "RWF" ? 1 : Number(fx.rwfPerUnit[from]);
  const toPerRwf = to === "RWF" ? 1 : Number(fx.unitsPerRwf[to]);
  if (!Number.isFinite(rwfPerFrom) || rwfPerFrom <= 0) return null;
  if (!Number.isFinite(toPerRwf) || toPerRwf <= 0) return null;
  return n * rwfPerFrom * toPerRwf;
}

export type FormattedBoardPrice = {
  /** Formatted low amount without currency code (e.g. "700"). */
  low: string;
  /** Formatted high amount without currency code (e.g. "1,200"). */
  high: string;
  /** Currency actually displayed. */
  currency: string;
  isRange: boolean;
  converted: boolean;
  conversionUnavailable: boolean;
  /** Original amount in the source currency, populated when displayed in another currency. */
  original: string | null;
};

function amountsDiffer(a: string, b: string): boolean {
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na !== nb;
  return a.trim() !== b.trim();
}

/**
 * Formats a source price (single or low–high range) into the requested display
 * currency. If live rates cannot convert a foreign price honestly, the original
 * amount is kept and `conversionUnavailable` is set rather than inventing a rate.
 */
export function formatBoardPrice(
  lowAmount: string,
  highAmount: string,
  sourceCurrency: string,
  targetCurrency: string,
  fx: Pick<FxQuote, "rwfPerUnit" | "unitsPerRwf"> | null | undefined,
): FormattedBoardPrice {
  const from = sourceCurrency.trim().toUpperCase();
  const target = targetCurrency.trim().toUpperCase();
  const sourceDecimals = currencyDecimals(from);
  const targetDecimals = currencyDecimals(target);
  const lowNumber = Number(lowAmount);
  const highNumber = Number(highAmount);
  const sourceIsRange = amountsDiffer(lowAmount, highAmount);

  const originalLow = formatNumberGrouped(lowNumber, sourceDecimals);
  const originalHigh = formatNumberGrouped(highNumber, sourceDecimals);
  const original = sourceIsRange ? `${originalLow}–${originalHigh} ${from}` : `${originalLow} ${from}`;

  const convert = (amount: string, decimals: number): string | null => {
    const value = convertAmount(amount, from, target, fx);
    if (value === null) return null;
    return formatNumberGrouped(value, decimals);
  };

  const low = convert(lowAmount, targetDecimals);
  const high = convert(highAmount, targetDecimals);

  if (low === null || high === null) {
    return {
      low: originalLow,
      high: originalHigh,
      currency: from,
      isRange: sourceIsRange,
      converted: false,
      conversionUnavailable: from !== target,
      original,
    };
  }

  const isRange = sourceIsRange && low !== high;
  return {
    low,
    high,
    currency: target,
    isRange,
    converted: from !== target,
    conversionUnavailable: false,
    original: from !== target ? original : null,
  };
}

/** Returns the reference currency shown in the live-rate line for a selected currency. */
export function fxReferenceCurrency(selectedCurrency: string, currencies: ReadonlyArray<CurrencyMeta>): string {
  const selected = selectedCurrency.trim().toUpperCase();
  if (selected !== "RWF") return selected;
  if (currencies.some((currency) => currency.code === "USD")) return "USD";
  return currencies.find((currency) => currency.code !== "RWF")?.code ?? "RWF";
}

/** e.g. "1 USD = 1,482.23 RWF" (or "1 KES = 11.53 RWF"). */
export function formatFxRate(currency: string, fx: FxQuote | null | undefined): string | null {
  if (!fx || fx.source === "unavailable") return null;
  const code = currency.trim().toUpperCase();
  if (code === "RWF") return null;
  const rwf = Number(fx.rwfPerUnit[code]);
  if (!Number.isFinite(rwf) || rwf <= 0) return null;
  const decimals = rwf >= 1 ? 2 : 4;
  return `1 ${code} = ${formatNumberGrouped(rwf, decimals)} RWF`;
}
