import { describe, expect, it } from "vitest";
import {
  isSameSiteUrl,
  looksLikePdf,
  parseAnchors,
  parseLongDate,
  stripHtmlTags,
} from "@/collectors/documents";

describe("document helpers", () => {
  it("extracts resolved HTTPS anchors and ignores script links", () => {
    const html = `
      <a href="/publications/tariff-2026.pdf">Fuel <strong>tariff</strong> June 2026</a>
      <a href="javascript:alert(1)">bad</a>
      <a href="https://evil.example/x.pdf">external</a>
      <a href='mailto:test@example.com'>mail</a>`;
    const links = parseAnchors(html, "https://www.rura.rw/publications/tariffs");
    expect(links.map((l) => l.url)).toEqual([
      "https://www.rura.rw/publications/tariff-2026.pdf",
      "https://evil.example/x.pdf",
    ]);
    expect(links[0]?.title).toBe("Fuel tariff June 2026");
  });

  it("compares same-site hosts ignoring www and case", () => {
    expect(isSameSiteUrl(new URL("https://www.rura.rw/a.pdf"), new URL("https://rura.rw/publications"))).toBe(true);
    expect(isSameSiteUrl(new URL("https://evil.rura.rw/a.pdf"), new URL("https://rura.rw/publications"))).toBe(false);
  });

  it("checks PDF magic bytes", () => {
    expect(looksLikePdf(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]))).toBe(true);
    expect(looksLikePdf(new Uint8Array([0x3c, 0x68, 0x74, 0x6d, 0x6c]))).toBe(false);
    expect(looksLikePdf(new Uint8Array([]))).toBe(false);
  });

  it("parses explicit long dates and rejects impossible calendar dates", () => {
    expect(parseLongDate("Tariff effective from 1 July 2026")).toBe("2026-07-01");
    expect(parseLongDate("Effective 15 December 2025")).toBe("2025-12-15");
    expect(parseLongDate("No date here")).toBeNull();
    expect(parseLongDate("not a date 99 Foo 2026")).toBeNull();
  });

  it("strips tags and decodes entities", () => {
    expect(stripHtmlTags("<p>A &amp; B&nbsp;Ltd</p>")).toBe("A & B Ltd");
  });
});
