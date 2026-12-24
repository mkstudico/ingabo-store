import { createHash } from "node:crypto";
import type { PriceChannel } from "./types";

export function sha256Short(value: unknown): string {
  const text = typeof value === "string" ? value : JSON.stringify(value ?? null);
  return createHash("sha256").update(text).digest("hex").slice(0, 24);
}

/** Accepts a decimal string or finite number and returns a plain decimal string. */
export function cleanDecimal(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Number.isInteger(value) ? String(value) : String(value);
  }
  if (typeof value !== "string") return "";
  return value.trim().replace(/,/g, "").replace(/\s+/g, "");
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function asString(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

export function asNumberString(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value.trim()))) {
    return value.trim();
  }
  return undefined;
}

export function dateOnly(value: unknown): string | undefined {
  const s = asString(value);
  if (!s) return undefined;
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  return match ? match[1] : undefined;
}

export function normalizeCurrency(value: unknown, fallback = "RWF"): string {
  const s = asString(value) ?? fallback;
  const upper = s.toUpperCase();
  return /^[A-Z]{3}$/.test(upper) ? upper : upper;
}

/** Extracts an array of records from common API envelope shapes. */
export function extractRecords(json: unknown): Record<string, unknown>[] {
  if (Array.isArray(json)) {
    return json.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object");
  }
  if (json && typeof json === "object") {
    const obj = json as Record<string, unknown>;
    for (const key of ["results", "data", "records", "items", "values", "rows", "value"]) {
      const v = obj[key];
      if (Array.isArray(v)) {
        return v.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object");
      }
    }
    for (const key of ["data", "result", "payload"]) {
      const v = obj[key];
      if (v && typeof v === "object") {
        const nested = extractRecords(v);
        if (nested.length) return nested;
      }
    }
  }
  return [];
}

/** Finds pagination next link in common API envelope shapes. */
export function extractNextLink(json: unknown): string | null {
  if (!json || typeof json !== "object" || Array.isArray(json)) return null;
  const obj = json as Record<string, unknown>;
  const candidates = [obj.next, obj.next_url, obj.nextUrl, obj.next_page_url, obj.nextPageUrl];
  const links = obj.links;
  if (links && typeof links === "object" && !Array.isArray(links)) {
    const l = links as Record<string, unknown>;
    candidates.push(l.next, l.Next);
  } else if (Array.isArray(links)) {
    for (const link of links) {
      if (link && typeof link === "object") {
        const l = link as Record<string, unknown>;
        if (String(l.rel ?? "").toLowerCase() === "next" && typeof l.href === "string") {
          candidates.push(l.href);
        }
      }
    }
  }
  for (const c of candidates) {
    if (typeof c === "string" && c.trim()) return c.trim();
  }
  return null;
}

/** Best-effort channel mapping from free-text provider channel labels. */
export function mapChannel(value: unknown, fallback: PriceChannel = "unknown"): PriceChannel {
  const s = (asString(value) ?? "").toLowerCase();
  if (!s) return fallback;
  if (/farm.?gate|producer|farm\b/.test(s)) return "farmgate";
  if (/whole.?sale/.test(s)) return "wholesale";
  if (/retail|market price|consumer/.test(s)) return "retail";
  if (/regulat|maximum|max\b|official|pump/.test(s)) return "regulated_maximum";
  if (/benchmark|international|reference/.test(s)) return "benchmark";
  return fallback;
}

/**
 * Maps provider commodity names to the seeded catalogue slug when the name is an
 * obvious match. Non-matches return undefined so the item is quarantined for
 * administrator mapping instead of being guessed.
 */
export function guessCatalogueSlug(name: string): string | undefined {
  const s = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!s) return undefined;
  if (/\b(maize|corn)\b/.test(s)) return "maize";
  if (/\brice\b/.test(s)) return "rice";
  if (/\bbeans?\b/.test(s)) return "beans";
  if (/\b(potato|potatoes|irish potato)\b/.test(s)) return "potatoes";
  if (/\btomato|tomatoes\b/.test(s)) return "tomatoes";
  if (/\bonions?\b/.test(s)) return "onions";
  if (/\b(cooking oil|vegetable oil|edible oil|palm oil|sunflower oil)\b/.test(s)) return "cooking-oil";
  if (/\bsugar\b/.test(s)) return "sugar";
  if (/\bflour\b/.test(s)) return "flour";
  if (/\bcoffee\b/.test(s)) return "coffee";
  if (/\btea\b/.test(s)) return "tea";
  if (/\bcocoa\b/.test(s)) return "cocoa";
  if (/\bwheat\b/.test(s)) return "wheat";
  if (/\bpetrol|gasoline\b/.test(s)) return "petrol";
  if (/\bdiesel\b/.test(s)) return "diesel";
  if (/\bkerosene\b/.test(s)) return "kerosene";
  if (/\b(lpg|liquid petroleum gas|cooking gas)\b/.test(s)) return "lpg";
  if (/\b(fruits?|vegetables?)\b/.test(s)) return "fruits-vegetables";
  return undefined;
}

export function mapSupplierUnit(unit: string | undefined): string {
  if (!unit) return "kg";
  const s = unit.trim().toLowerCase();
  if (s === "kg" || s === "kilogram" || s === "kilograms" || s === "kgs") return "kg";
  if (s === "g" || s === "gram" || s === "grams") return "g";
  if (s === "mt" || s === "ton" || s === "tons" || s === "tonne" || s === "tonnes" || s === "metric ton" || s === "metric tons") return "tonne";
  if (s === "l" || s === "lt" || s === "liter" || s === "liters" || s === "litre" || s === "litres") return "litre";
  if (s === "ml" || s === "milliliter" || s === "millilitre") return "ml";
  if (s === "bunch" || s === "bunches") return "bunch";
  if (s === "sack" || s === "sacks" || s === "bag" || s === "bags") return "sack";
  if (s === "piece" || s === "pieces" || s === "pcs" || s === "unit" || s === "units" || s === "each") return "piece";
  if (s === "cylinder" || s === "cylinders" || s === "tank" || s === "tanks") return "cylinder";
  return s;
}
