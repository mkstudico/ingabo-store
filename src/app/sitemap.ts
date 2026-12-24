import type { MetadataRoute } from "next";

function siteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim() || "http://localhost:3000";
  try {
    return new URL(raw).origin;
  } catch {
    return "http://localhost:3000";
  }
}

export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  const now = new Date();
  const paths = ["", "/prices", "/commodities", "/food", "/fuel", "/benchmarks", "/analytics", "/about", "/sources"];
  return paths.map((path) => ({
    url: `${base}${path || "/"}`,
    lastModified: now,
    changeFrequency: path === "" || path === "/prices" ? "daily" : "weekly",
    priority: path === "" ? 1 : path === "/prices" ? 0.9 : 0.7,
  }));
}
