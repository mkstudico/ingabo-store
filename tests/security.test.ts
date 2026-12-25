import { describe, expect, it } from "vitest";
import {
  API_ALLOWED_METHODS,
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

describe("security helpers", () => {
  it("allows only read methods on the public API and blocks state changes from other origins", () => {
    expect([...API_ALLOWED_METHODS]).toEqual(["GET", "HEAD", "OPTIONS"]);
    expect(isApiReadMethod("GET")).toBe(true);
    expect(isApiReadMethod("POST")).toBe(false);
    expect(isApiReadMethod("DELETE")).toBe(false);
    expect(isPageMutationMethod("POST")).toBe(true);
  });

  it("parses trusted origins strictly", () => {
    expect(parseTrustedOrigins("https://app.example.com, http://localhost:3000, javascript:alert(1), not a url")).toEqual([
      "https://app.example.com",
      "http://localhost:3000",
    ]);
  });

  it("validates origins against same-origin and the allowlist", () => {
    const trusted = ["https://admin.example.com"];
    expect(isTrustedOrigin(null, "https://ingabo.example/", trusted)).toBe(true);
    expect(isTrustedOrigin("https://ingabo.example", "https://ingabo.example/api", trusted)).toBe(true);
    expect(isTrustedOrigin("https://admin.example.com", "https://ingabo.example/api", trusted)).toBe(true);
    expect(isTrustedOrigin("https://evil.example", "https://ingabo.example/api", trusted)).toBe(false);
    expect(isTrustedOrigin("javascript:alert(1)", "https://ingabo.example/api", trusted)).toBe(false);
  });

  it("builds CORS headers only for trusted origins", () => {
    const allowed = buildCorsHeaders("https://ingabo.example", true);
    expect(allowed["Access-Control-Allow-Origin"]).toBe("https://ingabo.example");
    const denied = buildCorsHeaders("https://evil.example", false);
    expect(denied["Access-Control-Allow-Origin"]).toBeUndefined();
  });

  it("creates a nonce and a strict nonce-based CSP without unsafe-inline scripts", () => {
    const nonce = createNonce();
    expect(nonce.length).toBeGreaterThanOrEqual(16);
    const csp = buildPageCsp(nonce, { isDev: false });
    expect(csp).toContain(`'nonce-${nonce}'`);
    expect(csp).toContain("'strict-dynamic'");
    // Inline style attributes are allowed; scripts never get unsafe-inline.
    const scriptSrc = csp.split(";").map((d) => d.trim()).find((d) => d.startsWith("script-src")) ?? "";
    expect(scriptSrc).toContain("'strict-dynamic'");
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(buildPageCsp(nonce, { isDev: true })).toContain("'unsafe-eval'");
    expect(API_CSP).toContain("default-src 'none'");
  });

  it("allows Adsterra hosts only on public ad-enabled pages, never admin", () => {
    const nonce = createNonce();
    const strict = buildPageCsp(nonce, { isDev: false });
    expect(strict).not.toContain("bauval.org");
    expect(strict).not.toContain("abscloud.org");
    expect(strict).toContain("frame-src 'self'");
    expect(strict).toContain("connect-src 'self'");
    expect(strict).toContain("object-src 'none'");

    const withAds = buildPageCsp(nonce, { isDev: false, ads: true });
    const scriptSrc = withAds.split(";").map((d) => d.trim()).find((d) => d.startsWith("script-src")) ?? "";
    expect(scriptSrc).toContain("'strict-dynamic'");
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(scriptSrc).toContain("https://bauval.org");
    expect(scriptSrc).toContain("https://abscloud.org");
    expect(withAds).toContain("frame-src 'self' https://bauval.org");
    expect(withAds).toContain("connect-src 'self' https://bauval.org");
    expect(withAds).toContain("frame-ancestors 'none'");
    expect(withAds).toContain("object-src 'none'");
  });

  it("sets HSTS only in production and no-store on admin routes", () => {
    const prod = commonSecurityHeaders({ isProduction: true, isAdmin: true });
    expect(prod["Strict-Transport-Security"]).toContain("max-age=");
    expect(prod["Cache-Control"]).toContain("no-store");
    expect(prod["X-Frame-Options"]).toBe("DENY");
    const dev = commonSecurityHeaders({ isProduction: false, isAdmin: false });
    expect(dev["Strict-Transport-Security"]).toBeUndefined();
    expect(dev["X-Content-Type-Options"]).toBe("nosniff");
  });
});
