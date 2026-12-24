import { randomBytes } from "node:crypto";

/**
 * Shared HTTP hardening helpers used by the Next.js proxy layer. Kept purely
 * functional and framework-light so they can be unit-tested.
 */

export function parseTrustedOrigins(env: string | undefined): string[] {
  if (!env) return [];
  const origins: string[] = [];
  for (const raw of env.split(",")) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    try {
      const url = new URL(trimmed);
      if (url.protocol !== "https:" && url.protocol !== "http:") continue;
      origins.push(url.origin);
    } catch {
      // Ignore malformed entries rather than widening access.
    }
  }
  return [...new Set(origins)];
}

/** True when `origin` equals the request's own origin or is explicitly allowlisted. */
export function isTrustedOrigin(origin: string | null, requestUrl: string, trustedOrigins: string[]): boolean {
  if (!origin) return true; // Non-browser clients (curl, server-side) send no Origin.
  try {
    const originUrl = new URL(origin);
    if (originUrl.protocol !== "https:" && originUrl.protocol !== "http:") return false;
    const requestOrigin = new URL(requestUrl).origin;
    if (originUrl.origin === requestOrigin) return true;
    if (trustedOrigins.includes(originUrl.origin)) return true;
    // Local development convenience: treat localhost and 127.0.0.1 as the same site.
    const local = (h: string) => h === "localhost" || h === "127.0.0.1" || h === "[::1]";
    if (local(originUrl.hostname) && local(new URL(requestUrl).hostname)) return true;
    return false;
  } catch {
    return false;
  }
}

export const API_ALLOWED_METHODS = ["GET", "HEAD", "OPTIONS"] as const;
const PAGE_UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function isApiReadMethod(method: string): boolean {
  return (API_ALLOWED_METHODS as readonly string[]).includes(method.toUpperCase());
}

export function isPageMutationMethod(method: string): boolean {
  return PAGE_UNSAFE_METHODS.has(method.toUpperCase());
}

export function buildCorsHeaders(origin: string | null, trusted: boolean): Record<string, string> {
  if (!origin || !trusted) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Accept, Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

export function createNonce(): string {
  return randomBytes(16).toString("base64");
}

/**
 * Strict CSP for HTML pages: scripts require a per-request nonce and
 * 'strict-dynamic'; inline style attributes are allowed because components use
 * React style props for layout, while network/frame/object sources are locked
 * to self. No external scripts, fonts or analytics are permitted.
 */
export function buildPageCsp(nonce: string, opts: { isDev: boolean }): string {
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${opts.isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];
  if (!opts.isDev) directives.push("upgrade-insecure-requests");
  return directives.join("; ");
}

/** API responses are JSON only — forbid loading anything as a document. */
export const API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

export function commonSecurityHeaders(opts: { isProduction: boolean; isAdmin: boolean }): Record<string, string> {
  const headers: Record<string, string> = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "X-Permitted-Cross-Domain-Policies": "none",
  };
  if (opts.isProduction) {
    headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains; preload";
  }
  if (opts.isAdmin) {
    headers["Cache-Control"] = "no-store, max-age=0";
    headers["X-Robots-Tag"] = "noindex, nofollow, noarchive";
  }
  return headers;
}
