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
} from "./documents";
import type { CollectContext, NormalizedPrice, ProviderAdapter } from "./types";

const DEFAULT_TARIFFS_URL = "https://www.rura.rw/publications/tariffs";
const MAX_DOCUMENTS_PER_RUN = 8;
const MAX_PDF_BYTES = 15 * 1024 * 1024;

const FUELS: Array<{ slug: string; name: string; pattern: RegExp; defaultUnit: string }> = [
  { slug: "petrol", name: "Petrol", pattern: /\bpetrol\b|\bgasoline\b|\bessence\b/i, defaultUnit: "litre" },
  { slug: "diesel", name: "Diesel", pattern: /\bdiesel\b|\bgasoil\b|\bgazole\b/i, defaultUnit: "litre" },
  { slug: "kerosene", name: "Kerosene", pattern: /\bkerosene\b|\bparaffin\b/i, defaultUnit: "litre" },
  { slug: "lpg", name: "LPG / cooking gas", pattern: /\blpg\b|liquefied petroleum|cooking gas/i, defaultUnit: "kg" },
];

const AMOUNT_RE = /\b(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{3,6}(?:\.\d+)?)\b/g;
const TENURE_HINT = /(tariff|price|pump|petrol|diesel|kerosene|lpg|fuel|gas)/i;

export type TariffCandidate = {
  slug: string;
  fuelName: string;
  price: string;
  unit: string;
  line: string;
};

function detectUnit(line: string, slug: string, defaultUnit: string): string {
  const s = line.toLowerCase();
  if (/\$|\/kg\b|per\s+kg\b|\bper kilogram/.test(s) && slug === "lpg") return "kg";
  if (/cylinder|cyl\b|tank/.test(s) && slug === "lpg") return /\/kg\b|per\s+kg/.test(s) ? "kg" : "cylinder";
  if (/\/l\b|l\/\b|litre|liter/.test(s)) return "litre";
  if (/\/kg\b|per\s+kg|kilogram/.test(s)) return "kg";
  return defaultUnit;
}

/**
 * Extracts candidate fuel tariff values from PDF text.
 * Values are CANDIDATES ONLY — every candidate is stored with forceReview and
 * must be verified by an administrator against the original RURA document.
 */
export function extractRuraCandidates(text: string): TariffCandidate[] {
  const candidates: TariffCandidate[] = [];
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l.length > 0);

  for (const fuel of FUELS) {
    for (const line of lines) {
      if (!fuel.pattern.test(line)) continue;
      // Skip index/table-of-contents lines that don't carry a plausible amount.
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
      if (amounts.length === 0) continue;
      // Prefer the amount nearest an RWF marker, otherwise the last amount on the line.
      let chosen = amounts[amounts.length - 1];
      const rwfMatch = /(?:rwf|frw)\s*([0-9][0-9,]*(?:\.\d+)?)|([0-9][0-9,]*(?:\.\d+)?)\s*(?:rwf|frw)/i.exec(line);
      if (rwfMatch) {
        const rwfAmount = (rwfMatch[1] ?? rwfMatch[2] ?? "").replace(/,/g, "");
        if (rwfAmount && amounts.includes(rwfAmount)) chosen = rwfAmount;
      }
      candidates.push({
        slug: fuel.slug,
        fuelName: fuel.name,
        price: chosen,
        unit: detectUnit(line, fuel.slug, fuel.defaultUnit),
        line: line.slice(0, 240),
      });
      // One candidate per fuel per distinct line; continue scanning other lines for alternates.
    }
  }
  return candidates;
}

function extractEffectiveDate(text: string): string | null {
  const focus = /effective[^\n]{0,120}/gi;
  let m: RegExpExecArray | null;
  while ((m = focus.exec(text)) !== null) {
    const date = parseLongDate(m[0]);
    if (date) return date;
  }
  return null;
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

    const links = parseAnchors(html, pageUrl.toString())
      .filter((a) => {
        try {
          const u = new URL(a.url);
          if (!isSameSiteUrl(u, pageUrl)) return false;
          return /\.pdf($|[?#])/i.test(u.pathname + u.search) && (TENURE_HINT.test(a.title) || /tariff|fuel|petrol|diesel|kerosene|lpg|energy/i.test(u.pathname));
        } catch {
          return false;
        }
      })
      .filter((a, index, arr) => arr.findIndex((b) => b.url === a.url) === index);

    ctx.metadata.documentsOnPage = links.length;
    const existing = await sql<{ document_url: string }[]>`
      SELECT document_url FROM source_documents WHERE source_id = ${sourceId}::uuid
    `;
    const seenUrls = new Set(existing.map((r) => r.document_url));

    const newLinks = links.filter((l) => !seenUrls.has(l.url)).slice(0, MAX_DOCUMENTS_PER_RUN);
    ctx.metadata.newLinks = newLinks.length;
    if (newLinks.length === 0) {
      ctx.metadata.noData = links.length === 0 ? "NO_DATA" : "NO_NEW_DOCUMENTS";
      ctx.metadata.reason =
        links.length === 0
          ? "No tariff PDF links were found on the RURA page."
          : "All tariff documents on the page have already been monitored.";
      return [];
    }

    const records: NormalizedPrice[] = [];
    let processed = 0;
    let skipped = 0;
    let totalCandidates = 0;
    let extractionFailures = 0;

    for (const link of newLinks) {
      let response;
      try {
        response = await fetchBinary(link.url, {
          timeoutMs: 60_000,
          maxBytes: MAX_PDF_BYTES,
          headers: { Accept: "application/pdf" },
        });
      } catch {
        skipped += 1;
        continue;
      }
      if (!looksLikePdf(response.bytes)) {
        skipped += 1;
        continue;
      }

      const contentHash = sha256Hex(response.bytes);
      const dup = await sql<{ id: string }[]>`
        SELECT id FROM source_documents WHERE source_id = ${sourceId}::uuid AND content_hash = ${contentHash} LIMIT 1
      `;
      if (dup[0]) {
        // Same content under a new URL: register nothing new, but avoid re-download loops.
        skipped += 1;
        continue;
      }

      let text = "";
      let totalPages = 0;
      let extractionError: string | null = null;
      try {
        const extracted = await extractPdfText(response.bytes);
        text = extracted.text;
        totalPages = extracted.totalPages;
      } catch (error) {
        extractionError = error instanceof Error ? error.message.slice(0, 300) : "PDF extraction failed";
        extractionFailures += 1;
      }

      const storagePath = await storeDocumentFile("rura", contentHash, response.bytes, "pdf");
      const title = link.title || `RURA tariff publication ${contentHash.slice(0, 8)}`;
      const effectiveDate = extractEffectiveDate(text) ?? (parseLongDate(title) || null);
      const candidates = extractionError ? [] : extractRuraCandidates(text);
      const excerpt = text.replace(/\s+/g, " ").trim().slice(0, 4000);

      const inserted = await sql<{ id: string }[]>`
        INSERT INTO source_documents
          (source_id, document_url, document_title, document_date, content_hash, storage_path, extraction, review_status, discovered_at)
        VALUES (
          ${sourceId}::uuid, ${link.url}, ${title}, ${effectiveDate}::date, ${contentHash}, ${storagePath},
          ${JSON.stringify({
            kind: "rura_tariff_document",
            totalPages,
            extractionError,
            effectiveDate,
            candidates,
            textExcerpt: excerpt,
          })}::jsonb,
          'pending', now()
        )
        ON CONFLICT (source_id, content_hash) DO NOTHING
        RETURNING id
      `;
      const documentId = inserted[0]?.id;
      if (!documentId) {
        skipped += 1;
        continue;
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
            candidateLine: candidate.line,
            note: "Candidate extracted from an official RURA PDF. Pending administrator verification against the original document.",
          },
          raw: {
            documentUrl: link.url,
            documentTitle: title,
            contentHash,
            effectiveDate,
            candidateLine: candidate.line,
            price: candidate.price,
            unit: candidate.unit,
          },
        });
      });
    }

    ctx.metadata.documentsStored = processed;
    ctx.metadata.documentsSkipped = skipped;
    ctx.metadata.extractionFailures = extractionFailures;
    ctx.metadata.candidatesExtracted = totalCandidates;
    if (records.length === 0) {
      ctx.metadata.noData = "NO_CANDIDATES";
      ctx.metadata.reason =
        "New RURA documents were stored but no tariff values could be extracted automatically; review the stored documents manually.";
    }
    return records;
  },
};
