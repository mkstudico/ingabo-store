import { ImageResponse } from "next/og";
import { formatDateOnly } from "@/lib/format";
import { siteUrl } from "@/lib/seo";
import { loadPageData } from "@/lib/page-data";
import { getCommodityDetail } from "@/services/public-service";

export const alt = "Commodity price analysis on Ingabo Store";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const dynamic = "force-dynamic";

function shortAmount(value: string): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return value;
  if (n >= 1000) return n.toLocaleString("en-US", { maximumFractionDigits: n >= 10000 ? 0 : 1 });
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export default async function CommodityOpenGraphImage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const loaded = await loadPageData(() => getCommodityDetail(slug));
  const detail = loaded.ok ? loaded.data : null;

  const name = detail?.name ?? "Commodity prices";
  const category = detail?.category ?? "Rwanda market data";
  const latest = detail?.analytics.latest ?? null;
  const basis = detail?.basis ?? null;
  const range =
    latest && basis
      ? latest.low === latest.high
        ? `${shortAmount(latest.low)} ${basis.currency}/${basis.unit}`
        : `${shortAmount(latest.low)} – ${shortAmount(latest.high)} ${basis.currency}/${basis.unit}`
      : "Data tracked from approved sources";
  const meta =
    detail && basis && latest
      ? [
          latest.count > 1 ? `${latest.count} markets` : basis.channelLabel,
          `median ${shortAmount(latest.median)} ${basis.currency}/${basis.unit}`,
          detail.analytics.latestDate ? formatDateOnly(detail.analytics.latestDate) : null,
        ]
          .filter(Boolean)
          .join(" · ")
      : "No approved price published yet";

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          background: "linear-gradient(135deg, #123c32 0%, #0d2c25 100%)",
          color: "#f7f8f5",
          fontFamily: "Arial, Helvetica, sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <div
            style={{
              width: 58,
              height: 58,
              borderRadius: 16,
              background: "#c6a15b",
              color: "#123c32",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 34,
              fontWeight: 800,
            }}
          >
            I
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: 30, fontWeight: 700 }}>Ingabo Store</span>
            <span style={{ fontSize: 20, color: "#b9cbc4" }}>Rwanda market intelligence</span>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column" }}>
          <span
            style={{
              fontSize: 22,
              letterSpacing: 2,
              textTransform: "uppercase",
              color: "#c6a15b",
              marginBottom: 14,
            }}
          >
            {category} · Approved price analysis
          </span>
          <span style={{ fontSize: 86, fontWeight: 800, lineHeight: 1.02 }}>{name} price in Rwanda</span>
          <span style={{ fontSize: 46, fontWeight: 700, color: "#e8f0ed", marginTop: 22 }}>{range}</span>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontSize: 24, color: "#b9cbc4" }}>{meta}</span>
          <span style={{ fontSize: 24, color: "#f7f8f5" }}>{siteUrl().replace(/^https?:\/\//, "")}</span>
        </div>
      </div>
    ),
    size,
  );
}
