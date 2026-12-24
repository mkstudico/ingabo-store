import * as XLSX from "xlsx";
import type { CollectContext, NormalizedPrice, ProviderAdapter } from "./types";
import { ProviderConfigError, ProviderPermanentError } from "@/lib/errors";
import { fetchBinary, withRetry } from "./http";
import { cleanDecimal, sha256Short } from "./util";

const DEFAULT_WORKBOOK_URL =
  "https://thedocs.worldbank.org/en/doc/74e8be41ceb20fa0da750cda2f6b9e4e-0050012026/related/CMO-Historical-Data-Monthly.xlsx";
const WB_PAGE = "https://www.worldbank.org/en/research/commodity-markets";

type SeriesDef = {
  slug: string;
  pattern: RegExp;
  preferredUnit: "kg" | "tonne";
};

const SERIES: SeriesDef[] = [
  { slug: "coffee", pattern: /\bcoffee\b.*\barabica\b/i, preferredUnit: "kg" },
  { slug: "tea", pattern: /\btea\b/i, preferredUnit: "kg" },
  { slug: "cocoa", pattern: /\bcocoa\b/i, preferredUnit: "kg" },
  { slug: "wheat", pattern: /\bwheat\b/i, preferredUnit: "tonne" },
  { slug: "maize", pattern: /\bmaize\b/i, preferredUnit: "tonne" },
];

type ParsedSeriesRow = {
  slug: string;
  commodityName: string;
  unit: string;
  currency: string;
  valuesByMonth: Map<string, string>;
};

function parseUnit(raw: string): { unit: string; currency: string } | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, " ");
  // Only USD-per-mass quotes are accepted. Cents/lb or other conventions are
  // skipped rather than silently converted, so no fabricated unit is attached.
  if (/cent/.test(s)) return null;
  const isUsd = s.includes("$") || s.includes("usd") || s.includes("dollar");
  if (!isUsd) return null;
  if (/\/(mt|tonne|ton|t)\b|per (mt|tonne|ton)\b/.test(s)) return { unit: "tonne", currency: "USD" };
  if (/\/(kg|kilogram)\b|per (kg|kilogram)\b/.test(s)) return { unit: "kg", currency: "USD" };
  if (/troy/.test(s) || /\/lb\b/.test(s) || /\/bbl\b/.test(s) || /\/mmbtu\b/.test(s)) return null;
  return null;
}

/**
 * Workbook cells are floating-point; keep up to 6 decimal places (the
 * NUMERIC(20,6) storage precision) and strip binary artefacts.
 */
function normalizeCellPrice(cell: unknown): string | null {
  const cleaned = cleanDecimal(cell);
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const fixed = Number(cleaned).toFixed(6);
  return fixed.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

function normalizeMonthRaw(value: unknown): string | null {
  // Numeric cells in this workbook are prices/indices, never month labels.
  // Date-formatted cells are converted to Date objects by XLSX.read({ cellDates: true }).
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}`;
  }
  if (typeof value === "string") {
    const text = value.trim();
    // Strict label formats only — avoid coercing arbitrary title text that
    // merely mentions a year (e.g. "Updated on January 03, 2025").
    const ym = /^(\d{4})[M\-/](\d{1,2})$/.exec(text);
    if (ym) {
      const month = Number(ym[2]);
      if (month >= 1 && month <= 12) return `${ym[1]}-${String(month).padStart(2, "0")}`;
      return null;
    }
    const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (ymd) {
      const month = Number(ymd[2]);
      if (month >= 1 && month <= 12) return `${ymd[1]}-${ymd[2]}`;
      return null;
    }
    const monthNames: Record<string, number> = {
      jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
      jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
    };
    const named = /^([A-Za-z]{3,9})[\s,/-]+(\d{4})$/.exec(text);
    if (named) {
      const key = named[1].slice(0, 3).toLowerCase();
      const month = monthNames[key];
      if (month) return `${named[2]}-${String(month).padStart(2, "0")}`;
    }
  }
  return null;
}

export type ParsedWorkbook = {
  series: ParsedSeriesRow[];
  latestMonth: string | null;
  sheetName: string;
};

type Layout =
  | { kind: "months-in-columns"; headerIndex: number; monthByCol: Map<number, string> }
  | { kind: "months-in-rows"; monthCol: number; monthByRow: Map<number, string> };

function detectLayout(rows: unknown[][]): Layout | null {
  // Layout A: a header row whose cells are month labels (>= 12 columns).
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const row = rows[i] ?? [];
    const monthByCol = new Map<number, string>();
    for (let c = 0; c < row.length; c++) {
      const month = normalizeMonthRaw(row[c]);
      if (month) monthByCol.set(c, month);
    }
    if (monthByCol.size >= 12) {
      return { kind: "months-in-columns", headerIndex: i, monthByCol };
    }
  }
  // Layout B: month labels run down one column (>= 12 rows) and commodities
  // are laid out across columns.
  for (let c = 0; c < 4; c++) {
    const monthByRow = new Map<number, string>();
    for (let r = 0; r < rows.length; r++) {
      const value = (rows[r] ?? [])[c];
      const month = normalizeMonthRaw(value);
      if (month) monthByRow.set(r, month);
    }
    if (monthByRow.size >= 12) {
      return { kind: "months-in-rows", monthCol: c, monthByRow };
    }
  }
  return null;
}

function recentMonths<T extends { month: string }>(entries: T[], maxMonths: number): T[] {
  return [...entries].sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0)).slice(-maxMonths);
}

/**
 * Parses the World Bank Pink Sheet monthly workbook. Supports both layouts
 * published over time:
 *  - months in columns, commodities in rows (classic Pink Sheet layout)
 *  - months in rows, commodities in columns (current workbook layout)
 * Only USD-per-kg / USD-per-tonne series are returned; any series with another
 * unit convention is skipped so values are never mislabelled or converted.
 */
export function parseWorldBankWorkbook(bytes: Uint8Array, maxMonths = 24): ParsedWorkbook {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(bytes, { type: "array", cellDates: true });
  } catch {
    throw new ProviderPermanentError("World Bank workbook could not be parsed as XLS/XLSX");
  }

  const sheetNames = workbook.SheetNames ?? [];
  // Prefer an exact/near "Monthly Prices" sheet over "Monthly Indices".
  const priceSheets = sheetNames.filter((n) => /monthly\s*prices?/i.test(n));
  const monthlyName =
    priceSheets[0] ??
    sheetNames.find((n) => /monthly/i.test(n) && !/indices|index/i.test(n)) ??
    sheetNames.find((n) => /prices/i.test(n)) ??
    sheetNames.find((n) => /monthly/i.test(n)) ??
    sheetNames[0];
  if (!monthlyName) throw new ProviderPermanentError("World Bank workbook contains no sheets");
  const sheet = workbook.Sheets[monthlyName];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: null });
  const layout = detectLayout(rows);
  if (!layout) {
    throw new ProviderPermanentError("World Bank workbook monthly table layout was not recognised");
  }

  const series: ParsedSeriesRow[] = [];
  let latestMonth: string | null = null;

  if (layout.kind === "months-in-columns") {
    const recent = recentMonths(
      Array.from(layout.monthByCol.entries()).map(([col, month]) => ({ col, month })),
      maxMonths,
    );
    latestMonth = recent.length ? recent[recent.length - 1].month : null;
    const headerRow = rows[layout.headerIndex] ?? [];
    const unitRow = rows[layout.headerIndex + 1] ?? [];
    const unitByCol = new Map<number, string>();
    for (const { col } of recent) {
      const candidate = unitRow[col] ?? headerRow[col];
      if (typeof candidate === "string") unitByCol.set(col, candidate);
    }
    for (let r = layout.headerIndex + 1; r < rows.length; r++) {
      const row = rows[r] ?? [];
      const firstString = row.find(
        (cell) =>
          typeof cell === "string" &&
          cell.trim().length > 2 &&
          /[a-z]/i.test(cell) &&
          !/^unit/i.test(cell.trim()),
      );
      if (typeof firstString !== "string") continue;
      const name = firstString.trim();
      if (/^\$|^usd|cents?\b/i.test(name) || /^source/i.test(name)) continue;

      for (const def of SERIES) {
        if (series.some((s) => s.slug === def.slug)) continue;
        if (!def.pattern.test(name)) continue;
        const unitCandidates = Array.from(unitByCol.values());
        const parsedUnit = unitCandidates.map(parseUnit).find((u): u is { unit: string; currency: string } => u !== null);
        if (!parsedUnit) continue;
        const valuesByMonth = new Map<string, string>();
        for (const { col, month } of recent) {
          const cell = row[col];
          if (cell === null || cell === undefined || cell === "") continue;
          const value = normalizeCellPrice(cell);
          if (!value) continue;
          valuesByMonth.set(month, value);
        }
        if (valuesByMonth.size === 0) continue;
        series.push({ slug: def.slug, commodityName: name, ...parsedUnit, valuesByMonth });
      }
    }
  } else {
    const allMonths = Array.from(layout.monthByRow.entries()).map(([rowIndex, month]) => ({ rowIndex, month }));
    const recent = recentMonths(allMonths, maxMonths);
    latestMonth = recent.length ? recent[recent.length - 1].month : null;
    const firstMonthRow = Math.min(...allMonths.map((r) => r.rowIndex));
    // Commodity names are placed in the closest descriptive header row above
    // the first month row; units usually sit in the row immediately below it.
    let nameRowIndex = -1;
    let bestScore = 2;
    for (let r = Math.max(0, firstMonthRow - 6); r < firstMonthRow; r++) {
      const row = rows[r] ?? [];
      // A commodity header row is dominated by descriptive text, not unit
      // labels such as "($/kg)" or index bases such as "(2010=100)".
      const labelCells = row.filter((cell) => {
        if (typeof cell !== "string") return false;
        const text = cell.trim();
        if (text.length < 3) return false;
        if (/^\(?\$|^usd\b|^\(?\d{4}\s*=|^\(?index\b|^\(\w+\/\w+\)$/i.test(text)) return false;
        return /[a-z]{2}/i.test(text);
      }).length;
      if (labelCells > bestScore) {
        bestScore = labelCells;
        nameRowIndex = r;
      }
    }
    if (nameRowIndex === -1) {
      throw new ProviderPermanentError("World Bank workbook commodity header row was not found");
    }
    const nameRow = rows[nameRowIndex] ?? [];
    const unitRow = rows[nameRowIndex + 1] ?? [];
    const maxCols = Math.max(nameRow.length, ...recent.map((r) => (rows[r.rowIndex] ?? []).length));
    for (let c = 0; c < maxCols; c++) {
      const rawName = nameRow[c];
      if (typeof rawName !== "string") continue;
      const name = rawName.trim();
      if (name.length < 3 || !/[a-z]/i.test(name)) continue;
      for (const def of SERIES) {
        if (series.some((s) => s.slug === def.slug)) continue;
        if (!def.pattern.test(name)) continue;
        const rawUnit = typeof unitRow[c] === "string" ? (unitRow[c] as string) : "";
        const parsedUnit = parseUnit(rawUnit);
        if (!parsedUnit) continue;
        const valuesByMonth = new Map<string, string>();
        for (const { rowIndex, month } of recent) {
          const cell = (rows[rowIndex] ?? [])[c];
          if (cell === null || cell === undefined || cell === "") continue;
          const value = normalizeCellPrice(cell);
          if (!value) continue;
          valuesByMonth.set(month, value);
        }
        if (valuesByMonth.size === 0) continue;
        series.push({ slug: def.slug, commodityName: name, ...parsedUnit, valuesByMonth });
      }
    }
  }

  return { series, latestMonth, sheetName: monthlyName };
}

export const worldBankAdapter: ProviderAdapter = {
  code: "worldbank",
  async collect(ctx: CollectContext): Promise<NormalizedPrice[]> {
    const url = process.env.WORLD_BANK_DATA_URL?.trim() || DEFAULT_WORKBOOK_URL;
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      throw new ProviderConfigError("WORLD_BANK_DATA_URL is not a valid URL");
    }
    if (parsedUrl.protocol !== "https:") {
      throw new ProviderConfigError("WORLD_BANK_DATA_URL must use HTTPS");
    }

    const conditionalHeaders: Record<string, string> = {};
    const previousEtag = ctx.metadata.previousEtag;
    const previousLastModified = ctx.metadata.previousLastModified;
    if (typeof previousEtag === "string") {
      conditionalHeaders["If-None-Match"] = previousEtag;
    }
    if (typeof previousLastModified === "string") {
      conditionalHeaders["If-Modified-Since"] = previousLastModified;
    }

    const download = await withRetry(
      () =>
        fetchBinary(url, {
          timeoutMs: 60_000,
          maxBytes: 25 * 1024 * 1024,
          headers: conditionalHeaders,
        }),
      { retries: 3 },
    );

    const etag = download.headers.get("etag");
    const lastModified = download.headers.get("last-modified");
    ctx.metadata.etag = etag;
    ctx.metadata.lastModified = lastModified;

    if (download.status === 304) {
      ctx.metadata.unchanged = true;
      ctx.metadata.noData = "NO_DATA";
      ctx.metadata.reason = "World Bank workbook unchanged since last successful check (HTTP 304).";
      return [];
    }

    const hash = sha256Short(download.bytes);
    ctx.metadata.workbookHash = hash;
    ctx.metadata.workbookBytes = download.bytes.byteLength;

    const previousHash = ctx.metadata.previousHash;
    if (typeof previousHash === "string" && previousHash === hash) {
      ctx.metadata.unchanged = true;
      ctx.metadata.noData = "NO_DATA";
      ctx.metadata.reason = "World Bank workbook content identical to the last processed publication.";
      return [];
    }

    const parsed = parseWorldBankWorkbook(download.bytes, ctx.mode === "reconcile" ? 60 : 24);
    ctx.metadata.sheetName = parsed.sheetName;
    ctx.metadata.latestMonth = parsed.latestMonth;

    if (parsed.series.length === 0) {
      ctx.metadata.noData = "NO_DATA";
      ctx.metadata.reason = "Workbook parsed but none of the tracked commodity series were found.";
      return [];
    }

    const results: NormalizedPrice[] = [];
    for (const s of parsed.series) {
      for (const [month, value] of s.valuesByMonth) {
        results.push({
          externalId: `worldbank:${s.slug}:${month}`,
          productSlug: s.slug,
          sourceProductId: `worldbank:${s.commodityName}`,
          sourceProductName: s.commodityName,
          kind: "international_benchmark",
          channel: "benchmark",
          price: value,
          currency: s.currency,
          unit: s.unit,
          observationDate: `${month}-01`,
          sourceUrl: WB_PAGE,
          raw: {
            source: "World Bank Commodity Markets (Pink Sheet)",
            sheet: parsed.sheetName,
            commodity: s.commodityName,
            unit: s.unit,
            currency: s.currency,
            month,
            value,
            workbookSha256Prefix: hash,
          },
        });
      }
    }
    return results;
  },
};
