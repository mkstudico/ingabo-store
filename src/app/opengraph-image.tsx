import { ImageResponse } from "next/og";
import { OG_IMAGE_ALT, OG_IMAGE_HEIGHT, OG_IMAGE_WIDTH, siteUrl } from "@/lib/seo";

export const runtime = "nodejs";
export const alt = OG_IMAGE_ALT;
export const size = { width: OG_IMAGE_WIDTH, height: OG_IMAGE_HEIGHT };
export const contentType = "image/png";

export default async function OpenGraphImage() {
  let host = "ingabostore.vercel.app";
  try {
    host = new URL(siteUrl()).host;
  } catch {
    // keep the production host as the display fallback
  }

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "70px 78px 64px 96px",
          background: "linear-gradient(135deg, #0f352c 0%, #123c32 52%, #1c5345 100%)",
          color: "#f7f8f5",
          position: "relative",
        }}
      >
        <div
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            bottom: 0,
            width: 18,
            background: "#c6a15b",
            display: "flex",
          }}
        />
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <div
            style={{
              width: 62,
              height: 62,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              background: "#c6a15b",
              color: "#182321",
              fontSize: 40,
              fontWeight: 800,
              borderRadius: 6,
            }}
          >
            I
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: -0.3 }}>Ingabo Store</div>
            <div style={{ fontSize: 19, color: "#c9d8d2", letterSpacing: 2.4, textTransform: "uppercase" }}>
              Rwanda market prices
            </div>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          <div style={{ fontSize: 76, fontWeight: 800, lineHeight: 1.04, letterSpacing: -2.4, color: "#ffffff" }}>
            Prices, clearly observed.
          </div>
          <div style={{ fontSize: 28, lineHeight: 1.42, color: "#d6e2de", maxWidth: 940 }}>
            Approved food, agriculture &amp; fuel prices in Rwanda — shown in RWF, with live currency conversion and
            estimated ranges across markets.
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", gap: 14 }}>
            {["Food", "Agriculture", "Fuel"].map((label) => (
              <div
                key={label}
                style={{
                  display: "flex",
                  padding: "10px 20px",
                  border: "1.5px solid rgba(214, 226, 222, 0.45)",
                  borderRadius: 4,
                  fontSize: 23,
                  fontWeight: 600,
                  color: "#f1f5f3",
                }}
              >
                {label}
              </div>
            ))}
          </div>
          <div style={{ display: "flex", fontSize: 24, fontWeight: 600, color: "#e2c897", letterSpacing: 0.4 }}>
            {host}
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
