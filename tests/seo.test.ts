import { describe, expect, it } from "vitest";
import { buildFxQuote, parseErApiPayload } from "@/lib/fx";
import type { BoardItem } from "@/lib/price-board";
import {
  SITE_DESCRIPTION,
  SITE_TITLE,
  buildStructuredData,
  serializeJsonLd,
  siteUrl,
} from "@/lib/seo";

const FX = buildFxQuote({
  parsed: parseErApiPayload({
    result: "success",
    time_last_update_unix: 1798157000,
    rates: { USD: 1, RWF: 1482.234868, EUR: 0.85 },
  }),
  fetchedAt: "2026-12-25T00:05:00.000Z",
  source: "live",
});

const ITEMS: BoardItem[] = [
  {
    slug: "beans",
    name: "Beans",
    group: "food",
    price: {
      amount: "700",
      amountFormatted: "700",
      currency: "RWF",
      unit: "kg",
      channelLabel: "Retail",
      market: "26 markets",
      date: "2026-08-15",
      dateLabel: "15 Aug 2026",
      source: "WFP / HDX HAPI",
      lowAmount: "700",
      highAmount: "1200",
      lowFormatted: "700",
      highFormatted: "1,200",
      pointCount: 26,
      marketCount: 26,
    },
  },
  { slug: "petrol", name: "Petrol", group: "fuel", price: null },
];

describe("SEO metadata constants", () => {
  it("keeps Ingabo Store as the site name in title and description", () => {
    expect(SITE_TITLE).toContain("Ingabo Store");
    expect(SITE_DESCRIPTION).toContain("Ingabo Store");
    expect(SITE_DESCRIPTION).toContain("RWF");
  });

  it("resolves a canonical absolute site URL", () => {
    const origin = siteUrl();
    expect(origin).toMatch(/^https?:\/\/[^/]+$/);
  });
});

describe("structured data", () => {
  const data = buildStructuredData({
    items: ITEMS,
    fx: FX,
    sources: ["WFP / HDX HAPI", "World Bank Commodities"],
    latestObservationDate: "2026-11-01",
    updatedAt: "2026-12-25T00:00:00.000Z",
  });
  const graph = data["@graph"] as Array<Record<string, unknown>>;

  it("describes the website, organization, dataset and product list", () => {
    expect(data["@context"]).toBe("https://schema.org");
    const types = graph.map((node) => node["@type"]);
    expect(types).toEqual(["WebSite", "Organization", "WebPage", "Dataset", "ItemList"]);
    const website = graph[0];
    expect(website.name).toBe("Ingabo Store");
    expect(website.alternateName).toContain("Rwanda");
    expect((website.potentialAction as Record<string, unknown>)["@type"]).toBe("SearchAction");
  });

  it("lists product price ranges and unavailable states", () => {
    const list = graph[4];
    const entries = list.itemListElement as Array<Record<string, unknown>>;
    expect(entries).toHaveLength(2);
    expect(entries[0].name).toBe("Beans");
    expect(String(entries[0].description)).toContain("700–1,200 RWF");
    expect(String(entries[0].description)).toContain("26 markets");
    expect(String(entries[1].description)).toContain("No approved price");
  });

  it("lists the live FX API and approved sources in the dataset node", () => {
    const dataset = graph[3];
    const json = JSON.stringify(dataset);
    expect(json).toContain("/api/v1/fx");
    expect(json).toContain("/api/v1/prices");
    expect(json).toContain("WFP / HDX HAPI");
    expect(json).toContain("2026-11-01");
  });

  it("serialises safely for embedding in a script tag", () => {
    const serialized = serializeJsonLd({ text: "</script><script>alert(1)</script>", amp: "a&b" });
    expect(serialized).not.toContain("</script>");
    expect(serialized).not.toContain("<");
    expect(serialized).not.toContain(">");
    expect(serialized).toContain("\\u003c/script\\u003e");
    expect(JSON.parse(serialized)).toEqual({ text: "</script><script>alert(1)</script>", amp: "a&b" });
  });
});
