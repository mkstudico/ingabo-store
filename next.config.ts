import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ["postgres", "unpdf", "xlsx", "pdf-to-img", "tesseract.js", "@napi-rs/canvas"],
  async redirects() {
    // The public site is now a single page. Old public routes send visitors to
    // the relevant anchor; the admin panel and /api/v1/* are untouched.
    const anchors = ["/prices", "/commodities", "/food", "/fuel", "/benchmarks", "/analytics", "/about", "/sources"];
    return anchors.map((source) => ({
      source,
      destination: source === "/about" || source === "/sources" ? "/#about" : "/#prices",
      permanent: true,
    }));
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
      {
        // Admin and API responses must never be cached by shared caches.
        source: "/admin/:path*",
        headers: [{ key: "Cache-Control", value: "no-store, max-age=0" }],
      },
    ];
  },
};

export default nextConfig;
