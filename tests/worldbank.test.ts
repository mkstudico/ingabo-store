import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { parseWorldBankWorkbook } from "@/collectors/worldbank";

function buildWorkbook(rows: unknown[][]): Uint8Array {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, "Monthly Prices");
  const out = XLSX.write(wb, { type: "array", bookType: "xlsx" });
  return new Uint8Array(out as ArrayBuffer);
}

const MONTHS = [
  "Jan 2024", "Feb 2024", "Mar 2024", "Apr 2024", "May 2024", "Jun 2024",
  "Jul 2024", "Aug 2024", "Sep 2024", "Oct 2024", "Nov 2024", "Dec 2024",
];

function currentLayoutRows(): unknown[][] {
  const rows: unknown[][] = [
    ["World Bank Commodity Price Data (Pink Sheet)"],
    [],
    ["Commodity", "Coffee, Arabica", "Wheat, US SRW", "Maize", "Cocoa"],
    ["Unit", "($/kg)", "($/mt)", "($/mt)", "(cents/lb)"],
  ];
  MONTHS.forEach((month, i) => {
    rows.push([month, String(2 + i * 0.1), String(240 + i), String(180 + i), String(3000 + i)]);
  });
  return rows;
}

describe("World Bank workbook parsing", () => {
  it("parses the current months-in-rows layout, keeps units exact and skips cents/lb series", () => {
    const parsed = parseWorldBankWorkbook(buildWorkbook(currentLayoutRows()), 24);
    expect(parsed.latestMonth).toBe("2024-12");
    expect(parsed.sheetName).toBe("Monthly Prices");

    const coffee = parsed.series.find((s) => s.slug === "coffee");
    expect(coffee).toBeDefined();
    expect(coffee?.unit).toBe("kg");
    expect(coffee?.currency).toBe("USD");
    expect(coffee?.valuesByMonth.get("2024-12")).toBe("3.1");
    expect(coffee?.valuesByMonth.get("2024-01")).toBe("2");

    const wheat = parsed.series.find((s) => s.slug === "wheat");
    expect(wheat?.unit).toBe("tonne");
    expect(wheat?.valuesByMonth.get("2024-12")).toBe("251");

    const maize = parsed.series.find((s) => s.slug === "maize");
    expect(maize?.unit).toBe("tonne");

    // Cocoa is only quoted in cents/lb in this fixture, so it must not be invented as USD/kg.
    expect(parsed.series.find((s) => s.slug === "cocoa")).toBeUndefined();
  });

  it("respects maxMonths and rejects non-workbook input", () => {
    const parsed = parseWorldBankWorkbook(buildWorkbook(currentLayoutRows()), 3);
    const coffee = parsed.series.find((s) => s.slug === "coffee");
    expect(coffee?.valuesByMonth.size).toBe(3);
    expect(coffee?.valuesByMonth.has("2024-01")).toBe(false);
    expect(() => parseWorldBankWorkbook(new Uint8Array([1, 2, 3, 4]), 24)).toThrow();
  });

  it("ignores arbitrary numeric or title cells when detecting months", () => {
    const rows = currentLayoutRows();
    rows[0] = ["Updated on January 03, 2025"];
    const parsed = parseWorldBankWorkbook(buildWorkbook(rows), 24);
    expect(parsed.latestMonth).toBe("2024-12");
  });
});
