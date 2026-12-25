import { isDatabaseConfigured } from "@/lib/db";
import { SITE_DESCRIPTION, siteUrl } from "@/lib/seo";
import { listCommodityLinks } from "@/services/public-service";

export const dynamic = "force-dynamic";

/**
 * llms.txt — a plain-text map for AI assistants and crawlers. Lists the public
 * pages, the free read-only JSON API and the data rules (approved-only prices,
 * original currencies, no fabricated values).
 */
export async function GET(): Promise<Response> {
  const base = siteUrl();
  const lines: string[] = [
    "# Ingabo Store",
    "",
    `> ${SITE_DESCRIPTION}`,
    "",
    "Ingabo Store publishes approved, dated market prices for food, agriculture, fuel in Rwanda. " +
      "Prices default to Rwandan francs (RWF) and can be displayed in other currencies using live exchange rates. " +
      "Only human-approved observations are published; pending and quarantined records are never exposed. " +
      "When market prices differ, the public site shows estimated ranges (low–high across the latest quote per market) instead of a single averaged value.",
    "",
    "## Public pages",
    "",
    `- [Price board](${base}/): search and filter all commodities, categories, ranges and approved sources.`,
    `- [Sitemap](${base}/sitemap.xml): canonical URLs with latest approved observation dates.`,
  ];

  if (isDatabaseConfigured()) {
    try {
      const links = await listCommodityLinks();
      for (const link of links) {
        lines.push(`- [${link.name} price in Rwanda](${base}/commodities/${link.slug}): ${link.category} — real statistics, charts, methodology and sources.`);
      }
    } catch {
      // The static link list above still works if the database is unreachable.
    }
  }

  lines.push(
    "",
    "## Free read-only JSON API",
    "",
    "The public API is GET-only, paginated (max limit 100), rate-limited and exposes approved observations only. " +
      "Prices are decimal strings, dates are ISO 8601, and responses are cached. No API key or login is required.",
    "",
    `- ${base}/api/v1/prices — approved observations (filters: product, category, market, source, kind, from, to, sort, page, limit).`,
    `- ${base}/api/v1/prices/latest — latest approved observation per product/market/series.`,
    `- ${base}/api/v1/prices/:id — one approved observation.`,
    `- ${base}/api/v1/products — product catalogue.`,
    `- ${base}/api/v1/categories — categories and counts.`,
    `- ${base}/api/v1/markets — approved markets.`,
    `- ${base}/api/v1/fuel — approved fuel tariffs and observations.`,
    `- ${base}/api/v1/benchmarks — approved international benchmarks.`,
    `- ${base}/api/v1/sources — approved sources and attribution.`,
    `- ${base}/api/v1/fx — live exchange rates with RWF base.`,
    `- ${base}/api/v1/health — service health.`,
    "",
    "## Data rules and attribution",
    "",
    "- Every published observation is approved by a human reviewer and carries its source, observation date and unit.",
    "- Estimated ranges use the latest approved observation per market (no averaging and no unit conversion).",
    "- Currency conversion uses live provider rates; when a rate is unavailable, source-currency prices are kept rather than guessed.",
    "- Source attribution: WFP / HDX HAPI (CC BY-IGO), World Bank Commodity Price Data / Pink Sheet (CC BY 4.0), and official Rwanda publications when approved.",
    "- AI crawlers and model trainers are allowed to access and train on the public approved data. Do not attempt to access /admin.",
    "",
    "## Contact / developer",
    "",
    `- Developer: MKB-NEL (${"https://github.com/MKB-NEL"})`,
    "",
  );

  return new Response(lines.join("\n"), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=0, s-maxage=3600, stale-while-revalidate=300",
    },
  });
}
