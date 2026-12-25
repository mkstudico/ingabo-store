/**
 * Pure filtering, sorting and decimal comparison helpers for the one-page
 * public price board. Kept framework-free so they can be unit-tested directly.
 */

export type BoardGroup = "food" | "agriculture" | "fuel";
export type BoardFilter = "all" | BoardGroup;
export type BoardSort = "recent" | "name" | "lowest" | "highest";

export type BoardPrice = {
  /** Representative amount in the observation's source currency (decimal string). */
  amount: string;
  /** Representative amount formatted in source currency. */
  amountFormatted: string;
  /** Currency of the underlying observations. */
  currency: string;
  unit: string;
  channelLabel: string;
  market: string;
  date: string | null;
  dateLabel: string;
  source: string;
  /** Lowest and highest latest observation across markets/series for this product. */
  lowAmount: string;
  highAmount: string;
  lowFormatted: string;
  highFormatted: string;
  pointCount: number;
  marketCount: number;
};

export type BoardItem = {
  slug: string;
  name: string;
  group: BoardGroup;
  price: BoardPrice | null;
};

export const BOARD_FILTERS: ReadonlyArray<{ id: BoardFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "food", label: "Food" },
  { id: "agriculture", label: "Agriculture" },
  { id: "fuel", label: "Fuel" },
];

export const BOARD_SORTS: ReadonlyArray<{ id: BoardSort; label: string }> = [
  { id: "recent", label: "Recently observed" },
  { id: "name", label: "Product name (A–Z)" },
  { id: "lowest", label: "Price: low to high" },
  { id: "highest", label: "Price: high to low" },
];

export const GROUP_LABELS: Record<BoardGroup, string> = {
  food: "Food",
  agriculture: "Agriculture",
  fuel: "Fuel",
};

export const MAX_SEARCH_QUERIES = 8;

/** Maps the catalogue category to one of the three public filter groups. */
export function boardGroup(category: string): BoardGroup | null {
  const value = category.trim().toLowerCase();
  if (value === "food") return "food";
  if (value === "agriculture") return "agriculture";
  if (value === "fuel" || value === "energy") return "fuel";
  return null;
}

/** Lowercase, accent-stripped, whitespace-collapsed text for search matching. */
export function normalizeSearchText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function searchHaystack(item: BoardItem): string {
  return normalizeSearchText(`${item.name} ${GROUP_LABELS[item.group]}`);
}

/** Splits a shareable `?q=beans,rice` value into clean, de-duplicated search terms. */
export function parseSearchQueries(raw: string | ReadonlyArray<string> | null | undefined): string[] {
  if (raw === null || raw === undefined) return [];
  const values = Array.isArray(raw) ? raw : [raw];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    if (typeof value !== "string") continue;
    for (const part of value.split(",")) {
      const clean = part.replace(/\s+/g, " ").trim().slice(0, 60).trim();
      if (!clean) continue;
      const key = normalizeSearchText(clean);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(clean);
      if (out.length >= MAX_SEARCH_QUERIES) return out;
    }
  }
  return out;
}

/**
 * Filters by a single search term (all whitespace-separated tokens must match)
 * and category group.
 */
export function filterBoardItems(
  items: ReadonlyArray<BoardItem>,
  query: string,
  filter: BoardFilter,
): BoardItem[] {
  return filterBoardItemsByQueries(items, [query], filter);
}

/**
 * Multiple search terms are combined with OR (show products matching any
 * active search); tokens within one term are combined with AND.
 */
export function filterBoardItemsByQueries(
  items: ReadonlyArray<BoardItem>,
  queries: ReadonlyArray<string>,
  filter: BoardFilter,
): BoardItem[] {
  const groups = queries
    .map((query) => normalizeSearchText(query).split(" ").filter(Boolean))
    .filter((tokens) => tokens.length > 0);
  return items.filter((item) => {
    if (filter !== "all" && item.group !== filter) return false;
    if (groups.length === 0) return true;
    const haystack = searchHaystack(item);
    return groups.some((tokens) => tokens.every((token) => haystack.includes(token)));
  });
}

export type BoardSuggestion = {
  slug: string;
  name: string;
  group: BoardGroup;
  groupLabel: string;
};

/** Dynamic autocomplete suggestions for the search combobox. */
export function suggestBoardItems(
  items: ReadonlyArray<BoardItem>,
  draft: string,
  exclude: ReadonlyArray<string> = [],
  limit = 6,
): BoardSuggestion[] {
  const raw = normalizeSearchText(draft);
  if (!raw) return [];
  const tokens = raw.split(" ").filter(Boolean);
  const excluded = new Set(exclude.map((value) => normalizeSearchText(value)));
  const scored: Array<{ item: BoardItem; rank: number; name: string }> = [];
  for (const item of items) {
    const name = normalizeSearchText(item.name);
    if (excluded.has(name)) continue;
    const haystack = searchHaystack(item);
    if (!tokens.every((token) => haystack.includes(token))) continue;
    let rank = 2;
    if (name.startsWith(raw)) rank = 0;
    else if (name.split(" ").some((word) => word.startsWith(tokens[0]))) rank = 1;
    scored.push({ item, rank, name });
  }
  return scored
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, "en", { sensitivity: "base" }))
    .slice(0, limit)
    .map(({ item }) => ({
      slug: item.slug,
      name: item.name,
      group: item.group,
      groupLabel: GROUP_LABELS[item.group],
    }));
}

const DECIMAL_RE = /^\d+(?:\.\d+)?$/;

function decimalParts(value: string): { int: string; frac: string } | null {
  if (!DECIMAL_RE.test(value)) return null;
  const [intRaw, fracRaw = ""] = value.split(".");
  const int = intRaw.replace(/^0+(?=\d)/, "");
  const frac = fracRaw.replace(/0+$/, "");
  return { int, frac };
}

/**
 * Exact comparison of two non-negative decimal strings — no floating point.
 * Returns a negative number when a < b, zero when equal, positive when a > b.
 */
export function compareDecimalStrings(a: string, b: string): number {
  const pa = decimalParts(a);
  const pb = decimalParts(b);
  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;
  if (pa.int.length !== pb.int.length) return pa.int.length - pb.int.length;
  if (pa.int !== pb.int) return pa.int < pb.int ? -1 : 1;
  const length = Math.max(pa.frac.length, pb.frac.length);
  const fa = pa.frac.padEnd(length, "0");
  const fb = pb.frac.padEnd(length, "0");
  if (fa === fb) return 0;
  return fa < fb ? -1 : 1;
}

function nameCompare(a: BoardItem, b: BoardItem): number {
  return a.name.localeCompare(b.name, "en", { sensitivity: "base" }) || a.slug.localeCompare(b.slug);
}

function priceBounds(item: BoardItem): { low: string; high: string; currency: string } | null {
  const price = item.price;
  if (!price) return null;
  const representative = price.amount && DECIMAL_RE.test(price.amount) ? price.amount : null;
  const low = price.lowAmount && DECIMAL_RE.test(price.lowAmount) ? price.lowAmount : representative;
  const high = price.highAmount && DECIMAL_RE.test(price.highAmount) ? price.highAmount : representative;
  if (low === null || high === null) return null;
  return { low, high, currency: (price.currency || "RWF").trim().toUpperCase() };
}

export type BoardSortOptions = {
  /** RWF per unit of each currency (RWF = 1). When provided, mixed-currency prices are compared in RWF. */
  rwfPerUnit?: Record<string, string> | null;
};

/**
 * Returns a new array sorted by the requested key. Rows without a valid
 * approved price always sort after rows with a price so incompleteness is
 * visible but never displaces actual observations.
 */
export function sortBoardItems(
  items: ReadonlyArray<BoardItem>,
  sort: BoardSort,
  options: BoardSortOptions = {},
): BoardItem[] {
  const sorted = [...items];
  if (sort === "name") {
    sorted.sort(nameCompare);
    return sorted;
  }
  if (sort === "recent") {
    const rank = (item: BoardItem): number => {
      if (!item.price) return 2;
      return item.price.date ? 0 : 1;
    };
    sorted.sort((a, b) => {
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== rb) return ra - rb;
      if (ra === 0) {
        const da = a.price?.date ?? "";
        const db = b.price?.date ?? "";
        if (da !== db) return db.localeCompare(da);
      }
      return nameCompare(a, b);
    });
    return sorted;
  }

  const rates = options.rwfPerUnit ?? null;
  const compareBounds = (
    boundsA: { low: string; high: string; currency: string },
    boundsB: { low: string; high: string; currency: string },
  ): number => {
    const rawA = sort === "lowest" ? boundsA.low : boundsA.high;
    const rawB = sort === "lowest" ? boundsB.low : boundsB.high;

    if (rates) {
      const rateA = boundsA.currency === "RWF" ? 1 : Number(rates[boundsA.currency]);
      const rateB = boundsB.currency === "RWF" ? 1 : Number(rates[boundsB.currency]);
      const numA = Number(rawA) * rateA;
      const numB = Number(rawB) * rateB;
      if (Number.isFinite(numA) && Number.isFinite(numB) && rateA > 0 && rateB > 0) {
        return numA - numB;
      }
    }
    if (boundsA.currency === boundsB.currency) return compareDecimalStrings(rawA, rawB);
    // Without a live rate for one of the currencies we cannot honestly rank
    // them against each other: keep each currency grouped instead of comparing
    // raw magnitudes across currencies.
    const byCurrency = boundsA.currency.localeCompare(boundsB.currency);
    return byCurrency !== 0 ? byCurrency : compareDecimalStrings(rawA, rawB);
  };

  sorted.sort((a, b) => {
    const boundsA = priceBounds(a);
    const boundsB = priceBounds(b);
    if (boundsA === null && boundsB === null) return nameCompare(a, b);
    if (boundsA === null) return 1;
    if (boundsB === null) return -1;

    const cmp = compareBounds(boundsA, boundsB);
    if (cmp !== 0) return sort === "lowest" ? cmp : -cmp;
    return nameCompare(a, b);
  });
  return sorted;
}
