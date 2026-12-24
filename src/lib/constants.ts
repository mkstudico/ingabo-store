export const SITE_NAME = "Ingabo Store";
export const SITE_TAGLINE = "Rwanda prices, observed and dated.";
export const SITE_TIMEZONE = "Africa/Kigali";

export const CATEGORY_ORDER = ["Agriculture", "Food", "Fuel", "Energy"] as const;

export const ISO_CURRENCIES = new Set([
  "RWF", "USD", "EUR", "GBP", "CHF", "CAD", "AUD", "JPY", "CNY",
  "KES", "UGX", "TZS", "ZAR", "NGN", "GHS", "INR", "AED", "SAR",
  "SEK", "NOK", "DKK", "BRL", "MXN", "NZD", "SGD", "HKD", "KRW",
]);

/** Dimension of each recognized unit. Conversions are never applied implicitly. */
export const UNIT_DIMENSIONS: Record<string, "mass" | "volume" | "count"> = {
  kg: "mass",
  g: "mass",
  tonne: "mass",
  mt: "mass",
  litre: "volume",
  l: "volume",
  ml: "volume",
  piece: "count",
  bunch: "count",
  sack: "count",
  cylinder: "count",
  unit: "count",
  index: "count",
  percent: "count",
  "1000 t": "mass",
};

export const UNIT_ALIASES: Record<string, string> = {
  kilogram: "kg",
  kilograms: "kg",
  kilo: "kg",
  kgs: "kg",
  gram: "g",
  grams: "g",
  ton: "tonne",
  tons: "tonne",
  metric_ton: "tonne",
  "metric tonne": "tonne",
  "metric ton": "tonne",
  "metric tons": "tonne",
  tonnes: "tonne",
  t: "tonne",
  pct: "percent",
  "%": "percent",
  index_number: "index",
  indexnumber: "index",
  liter: "litre",
  liters: "litre",
  litres: "litre",
  l: "litre",
  lt: "litre",
  pcs: "piece",
  pieces: "piece",
  ea: "piece",
  each: "piece",
  bag: "sack",
  bags: "sack",
};

export const VALID_KINDS = [
  "market_observation",
  "official_tariff",
  "international_benchmark",
  "statistical_series",
] as const;

export const VALID_CHANNELS = [
  "farmgate",
  "wholesale",
  "retail",
  "regulated_maximum",
  "benchmark",
  "unknown",
] as const;

export const KIND_LABELS: Record<string, string> = {
  market_observation: "Market observation",
  official_tariff: "Official tariff",
  international_benchmark: "International benchmark",
  statistical_series: "Statistical series",
};

export const CHANNEL_LABELS: Record<string, string> = {
  farmgate: "Farmgate",
  wholesale: "Wholesale",
  retail: "Retail",
  regulated_maximum: "Regulated maximum",
  benchmark: "Benchmark",
  unknown: "Unknown",
};

export const STATUS_LABELS: Record<string, string> = {
  active: "Active",
  paused: "Paused",
  not_configured: "Not configured",
  error: "Error",
};

export const REVIEW_LABELS: Record<string, string> = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
  needs_review: "Needs review",
};

/** Fuel products shown on the /fuel page, in display order. */
export const FUEL_PRODUCT_SLUGS = ["petrol", "diesel", "kerosene", "lpg"] as const;

/** Benchmarks shown on /benchmarks and /commodities, in display order. */
export const BENCHMARK_PRODUCT_SLUGS = ["coffee", "tea", "cocoa", "wheat", "maize"] as const;

/** Agricultural commodities covered on /commodities. */
export const AGRICULTURE_COMMODITY_SLUGS = ["coffee", "tea", "cocoa", "wheat", "maize"] as const;

/** Food products covered on /food (maize is also a food staple). */
export const FOOD_PRODUCT_SLUGS = [
  "rice",
  "beans",
  "maize",
  "potatoes",
  "tomatoes",
  "onions",
  "cooking-oil",
  "sugar",
  "flour",
  "fruits-vegetables",
] as const;

export const ADMIN_ROLE_LABELS: Record<string, string> = {
  super_admin: "Super admin",
  data_admin: "Data admin",
  viewer: "Viewer",
};
