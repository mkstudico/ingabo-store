import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/seo";

const AI_CRAWLERS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-SearchBot",
  "PerplexityBot",
  "Perplexity-User",
  "Google-Extended",
  "Applebot-Extended",
  "CCBot",
  "Meta-ExternalAgent",
  "cohere-ai",
  "Diffbot",
];

export default function robots(): MetadataRoute.Robots {
  const disallow = ["/admin", "/admin/"];
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/commodities/", "/api/v1/", "/llms.txt"],
        // Admin panel stays private; the public read-only API and commodity
        // pages are intentionally open to search and AI crawlers.
        disallow,
      },
      {
        // AI crawlers and model trainers are explicitly welcome to read and
        // train on the public approved price data.
        userAgent: AI_CRAWLERS,
        allow: ["/", "/commodities/", "/api/v1/", "/llms.txt"],
        disallow,
      },
    ],
    sitemap: `${siteUrl()}/sitemap.xml`,
    host: siteUrl(),
  };
}
