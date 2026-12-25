import { getSql } from "@/lib/db";
import { ProviderPermanentError } from "@/lib/errors";
import { fetchBinary, fetchText, sha256Hex } from "./http";
import {
  extractPdfText,
  isSameSiteUrl,
  looksLikePdf,
  parseAnchors,
  parseMonthYear,
  storeDocumentFile,
} from "./documents";
import type { CollectContext, NormalizedPrice, ProviderAdapter } from "./types";

const DEFAULT_PUBLICATIONS_URL = "https://www.statistics.gov.rw/publications";
const MAX_DOCUMENTS_PER_RUN = 8;
const MAX_DOC_BYTES = 15 * 1024 * 1024;

const CPI_HINT = /(consumer price index|\bcpi\b|inflation|consumer prices)/i;

export type NisrCandidate = {
  metric: "cpi_index" | "inflation_rate";
  price: string;
  unit: "index" | "percent";
  evidence: string;
};

function clampNumber(raw: string): number | null {
  const n = Number(raw.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

/**
 * Extracts candidate CPI index / inflation values from NISR publication text.
 * Candidates are NEVER auto-published: they require human approval.
 */
export function extractNisrCandidates(text: string): NisrCandidate[] {
  const clean = text.replace(/\s+/g, " ");
  const candidates: NisrCandidate[] = [];

  // CPI index level, e.g. "Consumer Price Index (CPI) was 147.3 in ..."
  const indexRegexes = [
    /(?:consumer price index(?:\s*\(cpi\))?|\bcpi\b)[^.]{0,80}?\b(?:was|stood at|reached|is|at|of|to)\s*(?:rwf\s*)?(\d{2,3}(?:\.\d{1,2})?)\b/i,
    /\b(?:consumer price index(?:\s*\(cpi\))?|\bcpi\b)\s*[:\-–]\s*(\d{2,3}(?:\.\d{1,2})?)\b/i,
  ];
  for (const re of indexRegexes) {
    const m = re.exec(clean);
    if (!m) continue;
    const n = clampNumber(m[1]);
    // Index values are dimensionless and realistically between 20 and 500.
    if (n === null || n < 20 || n > 500) continue;
    const start = Math.max(0, m.index - 80);
    candidates.push({
      metric: "cpi_index",
      price: m[1],
      unit: "index",
      evidence: clean.slice(start, Math.min(clean.length, m.index + m[0].length + 80)),
    });
    break;
  }

  // Annual inflation rate, e.g. "inflation rate was 5.2 percent"
  const inflationRegexes = [
    /(?:inflation(?:\s+rate)?|consumer prices?)[^.]{0,100}?\b(?:increased|rose|decreased|fell|declined|stood at|was|reached|at)\s*(?:by\s*)?(\d{1,2}(?:\.\d{1,2})?)\s*(?:percent|per\s*cent|%)/i,
    /(?:inflation(?:\s+rate)?)[^.]{0,60}?\b(\d{1,2}(?:\.\d{1,2})?)\s*(?:percent|per\s*cent|%)/i,
  ];
  for (const re of inflationRegexes) {
    const m = re.exec(clean);
    if (!m) continue;
    const n = clampNumber(m[1]);
    if (n === null || n < 0 || n > 100) continue;
    const start = Math.max(0, m.index - 80);
    candidates.push({
      metric: "inflation_rate",
      price: m[1],
      unit: "percent",
      evidence: clean.slice(start, Math.min(clean.length, m.index + m[0].length + 80)),
    });
    break;
  }

  return candidates;
}

function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

export const nisrAdapter: ProviderAdapter = {
  code: "nisr",
  async collect(ctx: CollectContext): Promise<NormalizedPrice[]> {
    const url = process.env.NISR_PUBLICATIONS_URL?.trim() || DEFAULT_PUBLICATIONS_URL;
    let pageUrl: URL;
    try {
      pageUrl = new URL(url);
    } catch {
      throw new ProviderPermanentError("NISR_PUBLICATIONS_URL is not a valid URL");
    }
    if (pageUrl.protocol !== "https:") throw new ProviderPermanentError("NISR_PUBLICATIONS_URL must use HTTPS");

    const sql = getSql();
    const sourceRows = await sql<{ id: string }[]>`SELECT id FROM data_sources WHERE code = 'nisr' LIMIT 1`;
    const sourceId = sourceRows[0]?.id;
    if (!sourceId) throw new ProviderPermanentError("NISR source row is missing; run migrations and seed first.");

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
          return /\.pdf($|[?#])/i.test(u.pathname);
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
    const newLinks = links
      .filter((l) => !seenUrls.has(l.url))
      .filter((l) => {
        // Prefer publications whose title/path clearly concerns CPI or inflation;
        // when no annotated links exist, fall back to the listing's PDF links.
        const hinted = links.filter((x) => CPI_HINT.test(x.title) || /cpi|consumer-price|inflation/i.test(x.url));
        return hinted.length === 0 ? true : hinted.includes(l);
      })
      .slice(0, MAX_DOCUMENTS_PER_RUN);
    ctx.metadata.newLinks = newLinks.length;

    if (newLinks.length === 0) {
      ctx.metadata.noData = links.length === 0 ? "NO_DATA" : "NO_NEW_DOCUMENTS";
      ctx.metadata.reason =
        links.length === 0
          ? "No CPI or inflation PDF releases were found on the NISR publications page."
          : "All CPI publications on the page have already been monitored.";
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
          maxBytes: MAX_DOC_BYTES,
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

      const storagePath = await storeDocumentFile("nisr", contentHash, response.bytes, "pdf");
      const title = link.title || decodeURIComponent(new URL(link.url).pathname.split("/").pop() || "") || `NISR publication ${contentHash.slice(0, 8)}`;
      // Observation period: month/year in the title first, then document text.
      const observationDate =
        parseMonthYear(title) ?? parseMonthYear(text.slice(0, 1500)) ?? ctx.runDate;
      const candidates = extractionError ? [] : extractNisrCandidates(text);
      const excerpt = text.replace(/\s+/g, " ").trim().slice(0, 4000);

      const inserted = await sql<{ id: string }[]>`
        INSERT INTO source_documents
          (source_id, document_url, document_title, document_date, content_hash, storage_path, extraction, review_status, discovered_at)
        VALUES (
          ${sourceId}::uuid, ${link.url}, ${title}, ${observationDate}::date, ${contentHash}, ${storagePath},
          ${sql.json({
            kind: "nisr_cpi_publication",
            totalPages,
            extractionError,
            observationDate,
            candidates,
            textExcerpt: excerpt,
          } as Parameters<typeof sql.json>[0])},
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

      candidates.forEach((c, index) => {
        records.push({
          externalId: `nisr:${contentHash.slice(0, 16)}:${c.metric}:${index}`,
          productSlug: "cpi",
          kind: "statistical_series",
          channel: "unknown",
          price: c.price,
          currency: "RWF",
          unit: c.unit,
          observationDate,
          sourceUrl: link.url,
          sourceDocumentId: documentId,
          forceReview: true,
          dataQuality: {
            documentTitle: title,
            metric: c.metric,
            evidence: c.evidence,
            note: "Candidate extracted from an official NISR PDF. Statistical context, not a retail market price; pending administrator verification.",
          },
          raw: {
            documentUrl: link.url,
            documentTitle: title,
            contentHash,
            metric: c.metric,
            evidence: c.evidence,
            price: c.price,
            unit: c.unit,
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
        "New NISR releases were stored but no CPI/inflation figures could be extracted automatically; review the stored documents manually.";
    }
    return records;
  },
};
