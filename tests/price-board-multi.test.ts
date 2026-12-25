import { describe, expect, it } from "vitest";
import {
  MAX_SEARCH_QUERIES,
  filterBoardItemsByQueries,
  parseSearchQueries,
  sortBoardItems,
  suggestBoardItems,
  type BoardItem,
  type BoardPrice,
} from "@/lib/price-board";

function price(overrides: Partial<BoardPrice> = {}): BoardPrice {
  return {
    amount: "1000",
    amountFormatted: "1,000",
    currency: "RWF",
    unit: "kg",
    channelLabel: "Retail",
    market: "Kigali",
    date: "2026-08-15",
    dateLabel: "15 Aug 2026",
    source: "Test source",
    lowAmount: "1000",
    highAmount: "1000",
    lowFormatted: "1,000",
    highFormatted: "1,000",
    pointCount: 1,
    marketCount: 1,
    ...overrides,
  };
}

const ITEMS: BoardItem[] = [
  { slug: "beans", name: "Beans", group: "food", price: price({ lowAmount: "800", highAmount: "1200" }) },
  { slug: "rice", name: "Rice", group: "food", price: price({ lowAmount: "1300", highAmount: "1900" }) },
  { slug: "cooking-oil", name: "Cooking oil", group: "food", price: price({ amount: "3200", lowAmount: "3000", highAmount: "3200" }) },
  { slug: "maize", name: "Maize", group: "agriculture", price: price({ lowAmount: "400", highAmount: "800" }) },
  { slug: "cocoa", name: "Cocoa", group: "agriculture", price: price({ amount: "5.34", currency: "USD", lowAmount: "5.34", highAmount: "5.34", unit: "kg" }) },
  { slug: "petrol", name: "Petrol", group: "fuel", price: null },
];

describe("multi-search parsing and filtering", () => {
  it("splits, trims, de-duplicates and caps comma-separated terms", () => {
    expect(parseSearchQueries("beans, rice , , BEANS")).toEqual(["beans", "rice"]);
    expect(parseSearchQueries(["beans,rice", "maize"])).toEqual(["beans", "rice", "maize"]);
    const many = parseSearchQueries("a,b,c,d,e,f,g,h,i,j,k");
    expect(many).toHaveLength(MAX_SEARCH_QUERIES);
    expect(parseSearchQueries(null)).toEqual([]);
    expect(parseSearchQueries("   ")).toEqual([]);
  });

  it("shows products matching ANY of the active searches (OR)", () => {
    const result = filterBoardItemsByQueries(ITEMS, ["beans", "RICE"], "all");
    expect(result.map((i) => i.slug)).toEqual(["beans", "rice"]);
  });

  it("still requires all tokens within one search term (AND)", () => {
    expect(filterBoardItemsByQueries(ITEMS, ["cooking oil"], "all").map((i) => i.slug)).toEqual(["cooking-oil"]);
    expect(filterBoardItemsByQueries(ITEMS, ["cooking beans"], "all")).toEqual([]);
  });

  it("combines multiple searches with the category filter", () => {
    expect(filterBoardItemsByQueries(ITEMS, ["beans", "maize", "petrol"], "agriculture").map((i) => i.slug)).toEqual([
      "maize",
    ]);
    expect(filterBoardItemsByQueries(ITEMS, [], "fuel").map((i) => i.slug)).toEqual(["petrol"]);
  });

  it("matches category names as well as product names", () => {
    expect(filterBoardItemsByQueries(ITEMS, ["fuel"], "all").map((i) => i.slug)).toEqual(["petrol"]);
  });

  it("ignores empty searches", () => {
    expect(filterBoardItemsByQueries(ITEMS, ["", "  "], "all")).toHaveLength(ITEMS.length);
  });
});

describe("dynamic search suggestions", () => {
  it("suggests matching products, excluding already active searches", () => {
    expect(suggestBoardItems(ITEMS, "co", []).map((s) => s.slug)).toEqual(["cocoa", "cooking-oil"]);
    expect(suggestBoardItems(ITEMS, "co", ["cocoa"]).map((s) => s.slug)).toEqual(["cooking-oil"]);
  });

  it("prioritises name prefixes and caps results", () => {
    const suggestions = suggestBoardItems(ITEMS, "r", [], 1);
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0].slug).toBe("rice");
    expect(suggestBoardItems(ITEMS, "   ", [])).toEqual([]);
    expect(suggestBoardItems(ITEMS, "zzz", [])).toEqual([]);
  });
});

describe("currency-aware price sorting", () => {
  it("compares mixed currencies in RWF when live rates are provided", () => {
    const sorted = sortBoardItems(ITEMS, "lowest", { rwfPerUnit: { USD: "1482.23", RWF: "1" } });
    // Cocoa: 5.34 * 1482.23 ≈ 7,915 RWF → after maize (400), beans (800), rice (1300), cooking oil (3000)
    expect(sorted.filter((i) => i.price).map((i) => i.slug)).toEqual([
      "maize",
      "beans",
      "rice",
      "cooking-oil",
      "cocoa",
    ]);
    expect(sorted[sorted.length - 1].slug).toBe("petrol");
  });

  it("sorts by the range bound matching the chosen direction", () => {
    const lowest = sortBoardItems(ITEMS, "lowest", { rwfPerUnit: { USD: "1482.23", RWF: "1" } });
    const highest = sortBoardItems(ITEMS, "highest", { rwfPerUnit: { USD: "1482.23", RWF: "1" } });
    expect(lowest[0].slug).toBe("maize");
    expect(highest[0].slug).toBe("cocoa");
    expect(highest[highest.length - 1].slug).toBe("petrol");
  });
});
