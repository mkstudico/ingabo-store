import type { MetadataRoute } from "next";
import { isDatabaseConfigured } from "@/lib/db";
import { siteUrl } from "@/lib/seo";
import { listCommodityLinks, listHomeBoard } from "@/services/public-service";

export const dynamic = "force-dynamic";

function toDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const parsed = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * The home page is the canonical price board; each active commodity also has
 * its own canonical analysis page. Category/search views on `/` canonicalise
 * to `/`, so they are not listed separately.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  let lastModified = new Date();
  const entries: MetadataRoute.Sitemap = [];

  if (isDatabaseConfigured()) {
    try {
      const [board, links] = await Promise.all([listHomeBoard(), listCommodityLinks()]);
      let latest: string | null = null;
      for (const product of board) {
        const date = product.range?.latestDate ?? product.price?.observationDate ?? null;
        if (date && (!latest || date > latest)) latest = date;
      }
      const parsed = toDate(latest);
      if (parsed) lastModified = parsed;

      for (const link of links) {
        const product = board.find((entry) => entry.slug === link.slug);
        const date = product?.range?.latestDate ?? product?.price?.observationDate ?? null;
        const modified = toDate(date);
        entries.push({
          url: `${base}/commodities/${link.slug}`,
          ...(modified ? { lastModified: modified } : {}),
          changeFrequency: "weekly",
          priority: product?.price ? 0.8 : 0.4,
        });
      }
    } catch (error) {
      console.warn("sitemap: using current date:", error instanceof Error ? error.message : "unknown error");
    }
  }

  return [
    {
      url: `${base}/`,
      lastModified,
      changeFrequency: "daily",
      priority: 1,
    },
    ...entries,
  ];
}
