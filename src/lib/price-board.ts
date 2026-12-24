/**
 * Pure filtering, sorting and decimal comparison helpers for the one-page
 * public price board. Kept framework-free so they can be unit-tested directly.
 */

export type BoardGroup = "food" | "agriculture" | "fuel";
export type BoardFilter = "all" | BoardGroup;
export type BoardSort = "recent" | "name" | "lowest" | "highest";

export type BoardPrice = {
  amount: string;
  amountFormatted: string;
  currency: string;
  unit: string;
  channelLabel: string;
  market: string;
  date: string | null;
  dateLabel: string;
  source: string;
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

export function filterBoardItems(
  items: ReadonlyArray<BoardItem>,
  query: string,
  filter: BoardFilter,
): BoardItem[] {
  const tokens = normalizeSearchText(query).split(" ").filter(Boolean);
  return items.filter((item) => {
    if (filter !== "all" && item.group !== filter) return false;
    if (tokens.length === 0) return true;
    const haystack = normalizeSearchText(item.name);
    return tokens.every((token) => haystack.includes(token));
  });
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

function pricedAmount(item: BoardItem): string | null {
  const amount = item.price?.amount;
  return amount && DECIMAL_RE.test(amount) ? amount : null;
}

/**
 * Returns a new array sorted by the requested key. Rows without a valid
 * approved price always sort after rows with a price so incompleteness is
 * visible but never displaces actual observations.
 */
export function sortBoardItems(items: ReadonlyArray<BoardItem>, sort: BoardSort): BoardItem[] {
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
  sorted.sort((a, b) => {
    const amtA = pricedAmount(a);
    const amtB = pricedAmount(b);
    if (amtA === null && amtB === null) return nameCompare(a, b);
    if (amtA === null) return 1;
    if (amtB === null) return -1;
    const cmp = compareDecimalStrings(amtA, amtB);
    if (cmp !== 0) return sort === "lowest" ? cmp : -cmp;
    return nameCompare(a, b);
  });
  return sorted;
}
