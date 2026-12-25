import { getSql } from "@/lib/db";
import { ProviderPermanentError } from "@/lib/errors";
import { fetchBinary, fetchText, sha256Hex } from "./http";
import {
  extractPdfText,
  isSameSiteUrl,
  looksLikePdf,
  parseAnchors,
  parseLongDate,
  storeDocumentFile,
  stripHtmlTags,
  type AnchorLink,
} from "./documents";
import { isOcrEnabled, ocrPdfToText } from "./ocr";
import type { CollectContext, NormalizedPrice, ProviderAdapter } from "./types";

const DEFAULT_TARIFFS_URL = "https://www.rura.rw/publications/tariffs";
// Fuel notices change rarely; only the top matches from the tariffs page are
// fetched per run so arbitrary (electricity/transport/water) PDFs don't crowd
// out the pump-price communiqué.
const MAX_FUEL_DOCUMENTS_PER_RUN = 4;
const MAX_PDF_BYTES = 15 * 1024 * 1024;
const MIN_NATIVE_TEXT_FOR_CONFIDENCE = 200;

const FUELS: Array<{ slug: string; name: string; pattern: RegExp; defaultUnit: string }> = [
  {
    slug: "petrol",
    name: "Petrol",
    pattern: /\bpetrol\b|\bgasoline\b|\bessence\b|\blisansi\b/i,
    defaultUnit: "litre",
  },
  {
    slug: "diesel",
    name: "Diesel",
    pattern: /\bdiesel\b|\bgasoil\b|\bgazole\b|\bmazutu\b/i,
    defaultUnit: "litre",
  },
  {
    slug: "kerosene",
    name: "Kerosene",
    pattern: /\bkerosene\b|\bparaffin\b|\bparafini\b/i,
    defaultUnit: "litre",
  },
  {
    slug: "lpg",
    name: "LPG / cooking gas",
    pattern: /\blpg\b|liquefied petroleum|cooking gas|cooking gaz|gaz\s+cook/i,
    defaultUnit: "kg",
  },
];

// OCR text often runs the currency code straight into the number
// ("1,260Frw/Kg"), so boundaries must not rely on a word break before "Frw".
const AMOUNT_RE = /(?<![\d,])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{3,6}(?:\.\d+)?)(?!\d)/g;
const FUEL_LINK_RE =
  /pump[\s_-]*prices?|fuel[\s_-]*pump|fuel[\s_-]*prices?|petrol|diesel|kerosene|cooking[\s_-]*(?:gaz|gas)|\blpg\b/i;
const NON_FUEL_PDF_RE =
  /electric|water|taxi|motorcycle|moto|public[\s_-]*transport|intercity|waste|broadband|telecom|nuclear|fiscal|licen[cs]e/i;

const KINYARWANDA_MONTHS: Record<string, number> = {
  mutarama: 1,
  gashyantare: 2,
  werurwe: 3,
  mata: 4,
  gicurasi: 5,
  kamena: 6,
  nyakanga: 7,
  kanama: 8,
  nzeri: 9,
  ukwakira: 10,
  ugushyingo: 11,
  ukuboza: 12,
};

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export type TariffCandidate = {
  slug: string;
  fuelName: string;
  price: string;
  unit: string;
  line: string;
};

export function detectUnit(line: string, slug: string, defaultUnit: string): string {
  const s = line.toLowerCase();
  if (/\$|\/kg\b|per\s+kg\b|\bper kilogram|kuri\s+kg|\/kg\b/.test(s) && slug === "lpg") return "kg";
  if (/cylinder|cyl\b|tank|agakoresha|ibinini/.test(s) && slug === "lpg") {
    return /\/kg\b|per\s+kg|kuri\s+kg/.test(s) ? "kg" : "cylinder";
  }
  if (/\/l\b|l\/\b|litre|liter|litiro/.test(s)) return "litre";
  if (/\/kg\b|per\s+kg|kilogram|kg\b/.test(s)) return "kg";
  return defaultUnit;
}

/**
 * True for links whose URL or anchor text is about fuel / cooking gas tariffs.
 * The wording must be fuel-specific: a generic "tariff" anchor (electricity,
 * transport, water) is not enough.
 */
export function isFuelTariffLink(link: AnchorLink): boolean {
  let decoded = link.url;
  try {
    decoded = decodeURIComponent(link.url);
  } catch {
    // keep raw URL when it contains malformed escapes
  }
  const haystack = `${link.title} ${decoded}`;
  if (!FUEL_LINK_RE.test(haystack)) return false;
  const filename = decoded.split("/").pop() ?? "";
  // "Applicaple_pump_prices_and_Public_Transport_tariffs.pdf" is a fuel
  // document (its title starts with pump prices); pure transport/electricity
  // PDFs without fuel words already fail FUEL_LINK_RE above.
  if (NON_FUEL_PDF_RE.test(filename) && !/pump|fuel|petrol|diesel|kerosene|lpg|cooking/i.test(filename)) {
    return false;
  }
  return true;
}

function fuelLinkScore(link: AnchorLink): number {
  const hay = `${link.title} ${link.url}`.toLowerCase();
  let score = 0;
  if (/pump|petrol|diesel|fuel|petroleum/.test(hay)) score += 4;
  if (/cooking[\s_-]*(?:gaz|gas)|\blpg\b/.test(hay)) score += 3;
  if (/communique|communiqué|announcement|current|applicable|applicaple/.test(hay)) score += 2;
  if (/2019|2020|2021|2022|2023/.test(hay)) score -= 2;
  return score;
}

/**
 * Picks fuel-related tariff PDFs from a RURA listing page, de-duplicated and
 * ordered with the latest pump-price communiqués first.
 */
export function selectFuelTariffLinks(anchors: AnchorLink[], pageUrl: string, limit = MAX_FUEL_DOCUMENTS_PER_RUN): AnchorLink[] {
  let base: URL;
  try {
    base = new URL(pageUrl);
  } catch {
    return [];
  }
  const seen = new Set<string>();
  const selected: Array<{ link: AnchorLink; score: number }> = [];
  for (const anchor of anchors) {
    let url: URL;
    try {
      url = new URL(anchor.url);
    } catch {
      continue;
    }
    if (!isSameSiteUrl(url, base)) continue;
    if (!/\.pdf($|[?#])/i.test(url.pathname + url.search)) continue;
    if (!isFuelTariffLink(anchor)) continue;
    const key = url.pathname.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    selected.push({ link: anchor, score: fuelLinkScore(anchor) });
  }
  selected.sort((a, b) => b.score - a.score || a.link.url.localeCompare(b.link.url));
  return selected.slice(0, limit).map((entry) => entry.link);
}

/**
 * Extracts candidate fuel tariff values from PDF text (native or OCR).
 * Values are CANDIDATES ONLY — every candidate is stored with forceReview and
 * must be verified by an administrator against the original RURA document.
 * Only the first (headline) plausible amount per fuel is kept so duplicated
 * wholesale/filling-plant or Kinyarwanda lines don't overwrite the retail cap.
 */
function extractRwfAmount(line: string): string | null {
  // Reject passenger transport fares before reading amounts.
  if (/passenger|abagenzi|kilomet|per\s+km\b/i.test(line)) return null;
  AMOUNT_RE.lastIndex = 0;
  const amounts: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = AMOUNT_RE.exec(line)) !== null) {
    const raw = m[1].replace(/,/g, "");
    const n = Number(raw);
    if (!Number.isFinite(n)) continue;
    if (n < 20 || n > 100000) continue;
    // Exclude calendar years (e.g. 2026) unless the line explicitly quotes
    // the amount in francs; tariff wording alone must never turn a year
    // mentioned in prose into a price candidate.
    if (/^(19|20)\d{2}$/.test(raw) && n >= 1990 && n <= 2100 && !/\brwf\b|\bfrw\b/i.test(line)) continue;
    amounts.push(raw);
  }
  if (amounts.length === 0) return null;
  // Prefer the amount nearest an RWF marker, otherwise the last amount on the line.
  let chosen = amounts[amounts.length - 1];
  const rwfMatch =
    /(?:rwf|frw|amafaranga[^0-9]{0,30})\s*([0-9][0-9,]*(?:\.\d+)?)|([0-9][0-9,]*(?:\.\d+)?)\s*[0-9,.]*\s*(?:rwf|frw)/i.exec(
      line,
    );
  if (rwfMatch) {
    const rwfAmount = (rwfMatch[1] ?? rwfMatch[2] ?? "").replace(/,/g, "");
    if (rwfAmount && amounts.includes(rwfAmount)) chosen = rwfAmount;
  }
  return chosen;
}

/** LPG notices often name LPG on one line and list the retail cap a line or two below. */
function findLpgRetailLine(lines: string[], startIndex: number): { line: string; price: string } | null {
  const windowEnd = Math.min(lines.length, startIndex + 5);
  let fallback: { line: string; price: string } | null = null;
  for (let i = startIndex + 1; i < windowEnd; i += 1) {
    const line = lines[i];
    if (/wholesale|filling\s*plant/i.test(line)) continue;
    const price = extractRwfAmount(line);
    if (!price) continue;
    if (/retail/i.test(line)) return { line, price };
    if (!fallback) fallback = { line, price };
  }
  return fallback;
}

export function extractRuraCandidates(text: string): TariffCandidate[] {
  const candidates: TariffCandidate[] = [];
  const seen = new Set<string>();
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l.length > 0);

  for (const fuel of FUELS) {
    for (let index = 0; index < lines.length; index += 1) {
      if (seen.has(fuel.slug)) break;
      const line = lines[index];
      if (!fuel.pattern.test(line)) continue;
      let chosen = extractRwfAmount(line);
      let sourceLine = line;
      if (!chosen && fuel.slug === "lpg") {
        const followUp = findLpgRetailLine(lines, index);
        if (followUp) {
          chosen = followUp.price;
          sourceLine = followUp.line;
        }
      }
      if (!chosen) continue;
      seen.add(fuel.slug);
      candidates.push({
        slug: fuel.slug,
        fuelName: fuel.name,
        price: chosen,
        unit: detectUnit(sourceLine, fuel.slug, fuel.defaultUnit),
        line: sourceLine === line ? line.slice(0, 240) : `${line.slice(0, 110)} → ${sourceLine}`.slice(0, 240),
      });
    }
  }
  return candidates;
}

function parseKinyarwandaDate(text: string): string | null {
  const m =
    /\b(\d{1,2})\s+(Mutarama|Gashyantare|Werurwe|Mata|Gicurasi|Kamena|Nyakanga|Kanama|Nzeri|Ukwakira|Ugushyingo|Ukuboza)\s+(\d{4})\b/i.exec(
      text,
    );
  if (!m) return null;
  const day = Number(m[1]);
  const month = KINYARWANDA_MONTHS[m[2].toLowerCase()];
  const year = Number(m[3]);
  if (!month || day < 1 || day > 31 || year < 2000 || year > 2100) return null;
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/** Effective date from phrases like "effective 4 April 2026" or "guhera ku wa 4 Mata 2026". */
export function extractRuraEffectiveDate(text: string): string | null {
  const flat = text.replace(/\s+/g, " ");
  const focus = /(?:effective|effective\s+from|guhera(?:\s+ku)?(?:\s+wa)?)[^.]{0,140}/gi;
  let m: RegExpExecArray | null;
  while ((m = focus.exec(flat)) !== null) {
    const date = parseLongDate(m[0]) ?? parseKinyarwandaDate(m[0]);
    if (date) return date;
  }
  return null;
}

function safeTitle(title: string): string {
  return stripHtmlTags(title).replace(/\s+/g, " ").trim().slice(0, 240);
}

type DocumentRow = {
  id: string;
  document_url: string;
  document_title: string | null;
  content_hash: string;
  extraction: Record<string, unknown> | null;
};

type ExtractionPayload = {
  kind: "rura_tariff_document";
  extractorVersion: number;
  documentUrl: string;
  totalPages: number;
  nativeTextLength: number;
  ocrAttempted: boolean;
  ocrPagesProcessed: number;
  ocrEngine: string | null;
  extractionMethod: "native" | "ocr" | "native+ocr" | "none";
  extractionError: string | null;
  ocrError: string | null;
  effectiveDate: string | null;
  candidates: TariffCandidate[];
  textExcerpt: string;
};

// Bump when extraction rules change so previously stored PDFs are re-read once.
const RURA_EXTRACTOR_VERSION = 2;

function needsProcessing(doc: DocumentRow): boolean {
  const extraction = doc.extraction;
  if (!extraction || typeof extraction !== "object") return true;
  if (extraction.extractorVersion !== RURA_EXTRACTOR_VERSION) return true;
  const candidates = Array.isArray(extraction.candidates) ? extraction.candidates : [];
  if (candidates.length > 0) return false;
  // A previous run stored the scanned PDF but never attempted OCR (or OCR was
  // unavailable): retry now that OCR support exists.
  if (extraction.ocrAttempted !== true) return true;
  const method = typeof extraction.extractionMethod === "string" ? extraction.extractionMethod : "";
  return method === "none";
}

export const ruraAdapter: ProviderAdapter = {
  code: "rura",
  async collect(ctx: CollectContext): Promise<NormalizedPrice[]> {
    const url = process.env.RURA_TARIFFS_URL?.trim() || DEFAULT_TARIFFS_URL;
    let pageUrl: URL;
    try {
      pageUrl = new URL(url);
    } catch {
      throw new ProviderPermanentError("RURA_TARIFFS_URL is not a valid URL");
    }
    if (pageUrl.protocol !== "https:") throw new ProviderPermanentError("RURA_TARIFFS_URL must use HTTPS");

    const sql = getSql();
    const sourceRows = await sql<{ id: string }[]>`SELECT id FROM data_sources WHERE code = 'rura' LIMIT 1`;
    const sourceId = sourceRows[0]?.id;
    if (!sourceId) throw new ProviderPermanentError("RURA source row is missing; run migrations and seed first.");

    const html = await fetchText(pageUrl.toString(), {
      timeoutMs: 30_000,
      maxBytes: 5 * 1024 * 1024,
      headers: { Accept: "text/html,application/xhtml+xml" },
    });

    const fuelLinks = selectFuelTariffLinks(parseAnchors(html, pageUrl.toString()), pageUrl.toString());
    ctx.metadata.documentsOnPage = fuelLinks.length;
    ctx.metadata.ocrEnabled = isOcrEnabled();

    const existingRows = await sql<DocumentRow[]>`
      SELECT id, document_url, document_title, content_hash, extraction
      FROM source_documents
      WHERE source_id = ${sourceId}::uuid
      ORDER BY discovered_at DESC
    `;
    const byUrl = new Map<string, DocumentRow>();
    for (const row of existingRows) {
      const list = byUrl.get(row.document_url) ?? row;
      // Prefer the newest row per URL.
      if (!byUrl.has(row.document_url)) byUrl.set(row.document_url, list);
    }

    type Job = { link: AnchorLink; existing: DocumentRow | null; missing: boolean };
    const jobs: Job[] = [];
    for (const link of fuelLinks) {
      const existing = byUrl.get(link.url) ?? null;
      if (existing) {
        if (needsProcessing(existing)) jobs.push({ link, existing, missing: false });
      } else {
        jobs.push({ link, existing: null, missing: true });
      }
    }

    ctx.metadata.newLinks = jobs.length;
    if (jobs.length === 0) {
      ctx.metadata.noData = fuelLinks.length === 0 ? "NO_DATA" : "NO_NEW_DOCUMENTS";
      ctx.metadata.reason =
        fuelLinks.length === 0
          ? "No fuel tariff PDF links were found on the RURA tariffs page."
          : "All fuel tariff documents on the page have already been processed.";
      return [];
    }

    const records: NormalizedPrice[] = [];
    let processed = 0;
    let skipped = 0;
    let totalCandidates = 0;
    let extractionFailures = 0;
    let reprocessed = 0;
    let ocrRuns = 0;

    for (const job of jobs) {
      const { link } = job;
      let bytes: Uint8Array;
      let contentHash: string;
      let documentId: string | null = job.existing?.id ?? null;

      try {
        const response = await fetchBinary(link.url, {
          timeoutMs: 60_000,
          maxBytes: MAX_PDF_BYTES,
          headers: { Accept: "application/pdf" },
        });
        if (!looksLikePdf(response.bytes)) {
          skipped += 1;
          continue;
        }
        bytes = response.bytes;
        contentHash = sha256Hex(bytes);
      } catch {
        skipped += 1;
        continue;
      }

      const dup = await sql<{ id: string; document_url: string }[]>`
        SELECT id, document_url FROM source_documents
        WHERE source_id = ${sourceId}::uuid AND content_hash = ${contentHash}
        LIMIT 1
      `;
      if (dup[0] && dup[0].id !== job.existing?.id) {
        // Same bytes already registered under another URL/document: don't
        // create a duplicate row or loop on the same content.
        skipped += 1;
        continue;
      }

      let nativeText = "";
      let totalPages = 0;
      let extractionError: string | null = null;
      try {
        const extracted = await extractPdfText(bytes);
        nativeText = extracted.text;
        totalPages = extracted.totalPages;
      } catch (error) {
        extractionError = error instanceof Error ? error.message.slice(0, 300) : "PDF extraction failed";
        extractionFailures += 1;
      }

      let nativeCandidates = extractionError ? [] : extractRuraCandidates(nativeText);
      const shouldOcr =
        nativeCandidates.length === 0 &&
        (nativeText.replace(/\s+/g, "").length < MIN_NATIVE_TEXT_FOR_CONFIDENCE || extractionError !== null);
      let ocrText = "";
      let ocrAttempted = false;
      let ocrPagesProcessed = 0;
      let ocrEngine: string | null = null;
      let ocrError: string | null = null;

      if (shouldOcr && isOcrEnabled()) {
        ocrAttempted = true;
        try {
          const ocr = await ocrPdfToText(bytes);
          if (ocr) {
            ocrRuns += 1;
            ocrText = ocr.text;
            ocrPagesProcessed = ocr.pagesProcessed;
            ocrEngine = ocr.engine;
            totalPages = Math.max(totalPages, ocr.pageCount);
          }
        } catch (error) {
          ocrError = error instanceof Error ? error.message.slice(0, 300) : "OCR failed";
          extractionFailures += 1;
        }
      }

      // Prefer OCR text when native text exists too (layout-broken PDFs): the
      // candidate extractor only needs one clean headline line per fuel.
      const combinedText = [nativeText, ocrText].filter((t) => t.trim().length > 0).join("\n");
      const candidates = extractionError && !ocrText ? [] : extractRuraCandidates(combinedText || nativeText);
      if (candidates.length > 0) nativeCandidates = candidates;

      const effectiveDate =
        extractRuraEffectiveDate(combinedText) ??
        extractRuraEffectiveDate(safeTitle(link.title)) ??
        parseLongDate(safeTitle(link.title));
      const extractionMethod: ExtractionPayload["extractionMethod"] =
        candidates.length === 0 && !ocrText && !nativeText
          ? "none"
          : ocrText && nativeText
            ? "native+ocr"
            : ocrText
              ? "ocr"
              : "native";
      const excerpt = combinedText.replace(/\s+/g, " ").trim().slice(0, 6000);
      const payload: ExtractionPayload = {
        kind: "rura_tariff_document",
        extractorVersion: RURA_EXTRACTOR_VERSION,
        documentUrl: link.url,
        totalPages,
        nativeTextLength: nativeText.length,
        ocrAttempted,
        ocrPagesProcessed,
        ocrEngine,
        extractionMethod,
        extractionError,
        ocrError,
        effectiveDate,
        candidates,
        textExcerpt: excerpt,
      };
      const payloadJsonb = sql.json(payload as unknown as Parameters<typeof sql.json>[0]);
      const title = safeTitle(link.title) || job.existing?.document_title || `RURA fuel tariff ${contentHash.slice(0, 8)}`;

      if (!documentId) {
        const storagePath = await storeDocumentFile("rura", contentHash, bytes, "pdf");
        const inserted = await sql<{ id: string }[]>`
          INSERT INTO source_documents
            (source_id, document_url, document_title, document_date, content_hash, storage_path, extraction, review_status, discovered_at)
          VALUES (
            ${sourceId}::uuid, ${link.url}, ${title}, ${effectiveDate}::date, ${contentHash}, ${storagePath},
            ${payloadJsonb}, 'pending', now()
          )
          ON CONFLICT (source_id, content_hash) DO NOTHING
          RETURNING id
        `;
        documentId = inserted[0]?.id ?? null;
        if (!documentId) {
          skipped += 1;
          continue;
        }
      } else {
        if (job.existing) reprocessed += 1;
        await sql`
          UPDATE source_documents SET
            document_title = ${title},
            document_date = ${effectiveDate}::date,
            content_hash = ${contentHash},
            extraction = ${payloadJsonb}
          WHERE id = ${documentId}::uuid
        `;
      }

      processed += 1;
      totalCandidates += candidates.length;

      const publicationDate = parseLongDate(title) ?? effectiveDate ?? ctx.runDate;
      candidates.forEach((candidate, index) => {
        const effectiveFromIso = effectiveDate ? `${effectiveDate}T00:00:00+02:00` : undefined;
        records.push({
          externalId: `rura:${contentHash.slice(0, 16)}:${candidate.slug}:${index}`,
          productSlug: candidate.slug,
          kind: "official_tariff",
          channel: "regulated_maximum",
          price: candidate.price,
          currency: "RWF",
          unit: candidate.unit,
          observationDate: publicationDate,
          effectiveFrom: effectiveFromIso,
          sourceUrl: link.url,
          sourceDocumentId: documentId,
          forceReview: true,
          dataQuality: {
            documentTitle: title,
            effectiveDate,
            extractionMethod,
            ocrAttempted,
            candidateLine: candidate.line,
            note: "Candidate extracted from an official RURA PDF. Pending administrator verification against the original document.",
          },
          raw: {
            documentUrl: link.url,
            documentTitle: title,
            contentHash,
            effectiveDate,
            extractionMethod,
            candidateLine: candidate.line,
            price: candidate.price,
            unit: candidate.unit,
          },
        });
      });
    }

    ctx.metadata.documentsStored = processed;
    ctx.metadata.documentsReprocessed = reprocessed;
    ctx.metadata.documentsSkipped = skipped;
    ctx.metadata.extractionFailures = extractionFailures;
    ctx.metadata.ocrRuns = ocrRuns;
    ctx.metadata.candidatesExtracted = totalCandidates;
    if (records.length === 0) {
      ctx.metadata.noData = "NO_CANDIDATES";
      ctx.metadata.reason =
        "RURA fuel documents were checked but no tariff values could be extracted automatically; review the stored documents manually.";
    }
    return records;
  },
};
