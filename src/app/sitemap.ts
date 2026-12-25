import type { MetadataRoute } from "next";
import { isDatabaseConfigured } from "@/lib/db";
import { siteUrl } from "@/lib/seo";
import { listHomeBoard } from "@/services/public-service";

export const dynamic = "force-dynamic";

/**
 * The public site is a single canonical page (`/`); filtered category and
 * search views canonicalise to it, so the sitemap lists only that page with a
 * real last-modified date derived from the latest approved observation date.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  let lastModified = new Date();

  if (isDatabaseConfigured()) {
    try {
      const board = await listHomeBoard();
      const latestObservation = board.reduce<string | null>((latest, product) => {
        const date = product.range?.latestDate ?? product.price?.observationDate ?? null;
        if (!date) return latest;
        return !latest || date > latest ? date : latest;
      }, null);
      if (latestObservation) {
        const parsed = new Date(`${latestObservation}T00:00:00.000Z`);
        if (!Number.isNaN(parsed.getTime())) lastModified = parsed;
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
  ];
}
