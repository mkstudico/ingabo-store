import { NextResponse, type NextRequest } from "next/server";
import {
  API_CSP,
  buildCorsHeaders,
  buildPageCsp,
  commonSecurityHeaders,
  createNonce,
  isApiReadMethod,
  isPageMutationMethod,
  isTrustedOrigin,
  parseTrustedOrigins,
} from "@/lib/security";

function jsonError(status: number, code: string, message: string, extraHeaders: Record<string, string> = {}) {
  return NextResponse.json(
    { success: false, error: { code, message } },
    {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        ...extraHeaders,
      },
    },
  );
}

function applyHeaders(response: NextResponse, headers: Record<string, string>): NextResponse {
  for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
  return response;
}

/**
 * Request firewall for both the public site and the read-only API:
 *  - per-request CSP nonces for pages
 *  - strict CORS / Origin validation on the API and on state-changing requests
 *  - method allowlisting on /api/v1 (read-only)
 *  - no-store + noindex headers on /admin and /api
 */
export function proxy(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;
  const method = request.method.toUpperCase();
  const isDev = process.env.NODE_ENV !== "production";
  const isProduction = process.env.NODE_ENV === "production";
  const isApi = pathname === "/api" || pathname.startsWith("/api/");
  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");
  const origin = request.headers.get("origin");
  const trustedOrigins = parseTrustedOrigins(process.env.ALLOWED_ORIGINS);
  const trusted = isTrustedOrigin(origin, request.url, trustedOrigins);

  if (isApi) {
    const baseHeaders = {
      ...commonSecurityHeaders({ isProduction, isAdmin: false }),
      "Content-Security-Policy": API_CSP,
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
    };

    if (method === "OPTIONS") {
      if (!trusted) return jsonError(403, "ORIGIN_NOT_ALLOWED", "Origin is not allowed.", baseHeaders);
      const response = new NextResponse(null, { status: 204 });
      return applyHeaders(response, {
        ...baseHeaders,
        ...buildCorsHeaders(origin, trusted),
      });
    }

    if (!trusted) {
      return jsonError(403, "ORIGIN_NOT_ALLOWED", "Cross-origin requests are not allowed.", baseHeaders);
    }

    if (!isApiReadMethod(method)) {
      return jsonError(405, "METHOD_NOT_ALLOWED", "This API is read-only.", {
        ...baseHeaders,
        Allow: "GET, HEAD, OPTIONS",
        ...buildCorsHeaders(origin, trusted),
      });
    }

    // Public GET endpoints never accept a request body.
    const hasBody =
      request.headers.get("transfer-encoding") !== null ||
      Number(request.headers.get("content-length") ?? "0") > 0;
    if (hasBody) {
      return jsonError(400, "INVALID_REQUEST", "Request bodies are not accepted.", {
        ...baseHeaders,
        ...buildCorsHeaders(origin, trusted),
      });
    }

    const response = NextResponse.next({ request: { headers: new Headers(request.headers) } });
    return applyHeaders(response, {
      ...baseHeaders,
      ...buildCorsHeaders(origin, trusted),
    });
  }

  // Page requests: block cross-site state-changing requests (defence in depth
  // alongside Next.js Server Action origin checks).
  if (isPageMutationMethod(method) && !trusted) {
    return jsonError(403, "ORIGIN_NOT_ALLOWED", "Cross-site request blocked.");
  }

  const nonce = createNonce();
  const csp = buildPageCsp(nonce, { isDev, ads: !isAdmin });
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  applyHeaders(response, {
    ...commonSecurityHeaders({ isProduction, isAdmin }),
    // Public pages load third-party ad frames/popunders, so they allow popups
    // to keep their opener; admin pages stay fully isolated.
    ...(isAdmin ? {} : { "Cross-Origin-Opener-Policy": "same-origin-allow-popups" }),
    "Content-Security-Policy": csp,
  });
  if (isAdmin) response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  return response;
}

export const config = {
  matcher: [
    // Run on everything except static assets and image optimisation files.
    {
      source: "/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|woff2?)$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
