import { describe, expect, it } from "vitest";
import { apiPriceQuerySchema, apiLatestQuerySchema, decimalString, isoDateString } from "@/schemas/price";
import { isPrivateHostname, isPrivateIp, assertSameOrigin } from "@/collectors/http";

describe("public API query schemas", () => {
  it("caps page size at 100 and defaults pagination", () => {
    const parsed = apiPriceQuerySchema.parse({});
    expect(parsed.limit).toBe(20);
    expect(parsed.page).toBe(1);
    expect(apiPriceQuerySchema.safeParse({ limit: "101" }).success).toBe(false);
    expect(apiPriceQuerySchema.safeParse({ limit: "0" }).success).toBe(false);
    expect(apiLatestQuerySchema.parse({}).limit).toBe(50);
    expect(apiLatestQuerySchema.safeParse({ limit: "500" }).success).toBe(false);
  });

  it("rejects unknown sort keys and malformed filters", () => {
    expect(apiPriceQuerySchema.safeParse({ sort: "price; DROP TABLE" }).success).toBe(false);
    expect(apiPriceQuerySchema.safeParse({ from: "2025-13-40" }).success).toBe(false);
    expect(apiPriceQuerySchema.safeParse({ page: "-1" }).success).toBe(false);
    expect(apiPriceQuerySchema.safeParse({ channel: "not-a-channel" }).success).toBe(false);
  });

  it("accepts decimal price strings and ISO dates only", () => {
    expect(decimalString.safeParse("1234.50").success).toBe(true);
    expect(decimalString.safeParse("-1").success).toBe(false);
    expect(decimalString.safeParse("1e5").success).toBe(false);
    expect(isoDateString.safeParse("2026-02-28").success).toBe(true);
    expect(isoDateString.safeParse("2026-02-30").success).toBe(false);
  });
});

describe("SSRF guards", () => {
  it("blocks loopback, private, link-local and CGNAT addresses", () => {
    for (const ip of ["127.0.0.1", "10.0.0.5", "192.168.1.1", "172.16.4.2", "169.254.169.254", "100.64.0.1", "::1", "fc00::1", "fe80::1", "::ffff:127.0.0.1"]) {
      expect(isPrivateIp(ip), ip).toBe(true);
    }
    for (const ip of ["8.8.8.8", "1.1.1.1", "203.0.113.10", "2606:4700:4700::1111"]) {
      expect(isPrivateIp(ip), ip).toBe(false);
    }
  });

  it("blocks local hostnames and metadata endpoints", () => {
    for (const host of ["localhost", "foo.local", "service.internal", "metadata.google.internal", "127.0.0.1"]) {
      expect(isPrivateHostname(host), host).toBe(true);
    }
    expect(isPrivateHostname("thedocs.worldbank.org")).toBe(false);
  });

  it("refuses cross-origin redirect targets", () => {
    expect(() => assertSameOrigin(new URL("https://cdn.worldbank.org/a.xlsx"), "https://thedocs.worldbank.org", "test")).toThrow();
    expect(() => assertSameOrigin(new URL("http://thedocs.worldbank.org/a.xlsx"), "http://thedocs.worldbank.org", "test")).not.toThrow();
  });
});
