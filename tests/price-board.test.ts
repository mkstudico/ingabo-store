import { describe, expect, it } from "vitest";
import {
  boardGroup,
  compareDecimalStrings,
  filterBoardItems,
  normalizeSearchText,
  sortBoardItems,
  type BoardItem,
} from "@/lib/price-board";

function item(overrides: Partial<BoardItem> & { slug: string; name: string }): BoardItem {
  return {
    group: "food",
    price: null,
    ...overrides,
  };
}

function priced(
  slug: string,
  name: string,
  amount: string,
  date: string | null,
  group: BoardItem["group"] = "food",
): BoardItem {
  return {
    slug,
    name,
    group,
    price: {
      amount,
      amountFormatted: amount,
      currency: "RWF",
      unit: "kg",
      channelLabel: "Retail",
      market: "Kigali",
      date,
      dateLabel: date ?? "Date not stated",
      source: "Test source",
      lowAmount: amount,
      highAmount: amount,
      lowFormatted: amount,
      highFormatted: amount,
      pointCount: 1,
      marketCount: 1,
    },
  };
}

const ITEMS: BoardItem[] = [
  priced("beans", "Beans", "1200", "2026-08-15"),
  priced("cooking-oil", "Cooking oil", "3200.50", "2026-07-15"),
  priced("rice", "Rice", "900", "2026-08-15"),
  priced("sugar", "Sugar", "1500", "2026-06-15"),
  priced("maize", "Maize", "700", "2026-08-15", "agriculture"),
  priced("cocoa", "Cocoa", "10.320510", "2024-12-01", "agriculture"),
  priced("petrol", "Petrol", "1700", null, "fuel"),
  item({ slug: "tea", name: "Tea", group: "agriculture" }),
  item({ slug: "lpg", name: "LPG / cooking gas", group: "fuel" }),
];

describe("price board groups", () => {
  it("maps catalogue categories into All/Food/Agriculture/Fuel", () => {
    expect(boardGroup("Food")).toBe("food");
    expect(boardGroup("Agriculture")).toBe("agriculture");
    expect(boardGroup("Fuel")).toBe("fuel");
    expect(boardGroup("Energy")).toBe("fuel");
    expect(boardGroup("Statistics")).toBeNull();
    expect(boardGroup(" food ")).toBe("food");
  });
});

describe("price board search and category filters", () => {
  it("normalizes case, accents and whitespace", () => {
    expect(normalizeSearchText("  Café   Beans ")).toBe("cafe beans");
  });

  it("searches product names immediately and case-insensitively", () => {
    const result = filterBoardItems(ITEMS, "BEAN", "all");
    expect(result.map((i) => i.slug)).toEqual(["beans"]);
  });

  it("matches multiple search words in any order", () => {
    const result = filterBoardItems(ITEMS, "oil cooking", "all");
    expect(result.map((i) => i.slug)).toEqual(["cooking-oil"]);
  });

  it("combines category filter with search", () => {
    expect(filterBoardItems(ITEMS, "", "fuel").map((i) => i.slug)).toEqual(["petrol", "lpg"]);
    expect(filterBoardItems(ITEMS, "oil", "food").map((i) => i.slug)).toEqual(["cooking-oil"]);
    expect(filterBoardItems(ITEMS, "oil", "agriculture")).toEqual([]);
    expect(filterBoardItems(ITEMS, "oil", "fuel")).toEqual([]);
  });

  it("returns an empty list when nothing matches", () => {
    expect(filterBoardItems(ITEMS, "banana", "all")).toEqual([]);
    expect(filterBoardItems(ITEMS, "", "all")).toHaveLength(ITEMS.length);
  });
});

describe("decimal string comparison", () => {
  it("compares exact decimals without floating-point loss", () => {
    expect(compareDecimalStrings("900", "1200")).toBeLessThan(0);
    expect(compareDecimalStrings("1200", "900")).toBeGreaterThan(0);
    expect(compareDecimalStrings("3200.5", "3200.50")).toBe(0);
    expect(compareDecimalStrings("10.320510", "10.320511")).toBeLessThan(0);
    expect(compareDecimalStrings("99999999999999999999.9", "99999999999999999999.89")).toBeGreaterThan(0);
    expect(compareDecimalStrings("0.09", "0.1")).toBeLessThan(0);
  });
});

describe("price board sorting", () => {
  it("sorts by product name A–Z", () => {
    const sorted = sortBoardItems(ITEMS, "name");
    const names = sorted.map((i) => i.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })));
    expect(names[0]).toBe("Beans");
  });

  it("sorts priced rows by lowest and highest amount with unavailable rows last", () => {
    const lowest = sortBoardItems(ITEMS, "lowest");
    expect(lowest.slice(0, 3).map((i) => i.slug)).toEqual(["cocoa", "maize", "rice"]);
    expect(lowest.slice(-2).map((i) => i.slug)).toEqual(["lpg", "tea"]);

    const highest = sortBoardItems(ITEMS, "highest");
    expect(highest.slice(0, 3).map((i) => i.slug)).toEqual(["cooking-oil", "petrol", "sugar"]);
    expect(highest.slice(-2).map((i) => i.slug)).toEqual(["lpg", "tea"]);
  });

  it("sorts by most recently observed, with undated and unavailable rows last", () => {
    const recent = sortBoardItems(ITEMS, "recent");
    expect(recent.slice(0, 4).map((i) => i.slug)).toEqual(["beans", "maize", "rice", "cooking-oil"]);
    expect(recent[4].slug).toBe("sugar");
    expect(recent[5].slug).toBe("cocoa");
    expect(recent[6].slug).toBe("petrol");
    expect(recent.slice(7).map((i) => i.slug).sort()).toEqual(["lpg", "tea"]);
  });

  it("does not mutate the input array and preserves all rows", () => {
    const snapshot = ITEMS.map((i) => i.slug);
    const sorted = sortBoardItems(ITEMS, "lowest");
    expect(ITEMS.map((i) => i.slug)).toEqual(snapshot);
    expect(sorted).toHaveLength(ITEMS.length);
  });

  it("falls back to name order when amounts tie", () => {
    const tied = [priced("z", "Zucchini", "500", "2026-01-01"), priced("a", "Apple", "500", "2026-01-01")];
    expect(sortBoardItems(tied, "lowest").map((i) => i.slug)).toEqual(["a", "z"]);
  });
});
