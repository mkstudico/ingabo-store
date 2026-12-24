import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { extractText, getDocumentProxy } from "unpdf";

export type AnchorLink = { url: string; title: string };

function decodeEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ");
}

export function stripHtmlTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

/** Extracts anchors from an HTML page with resolved absolute URLs. */
export function parseAnchors(html: string, pageUrl: string): AnchorLink[] {
  const links: AnchorLink[] = [];
  const anchorRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchorRe.exec(html)) !== null) {
    const attrs = match[1] ?? "";
    const hrefMatch = /href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
    const href = hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? "";
    if (!href || /^(javascript:|mailto:|tel:|#)/i.test(href.trim())) continue;
    let absolute: URL;
    try {
      absolute = new URL(decodeEntities(href.trim()), pageUrl);
    } catch {
      continue;
    }
    if (absolute.protocol !== "https:" && absolute.protocol !== "http:") continue;
    const title = stripHtmlTags(match[2] ?? "");
    links.push({ url: absolute.toString(), title });
  }
  return links;
}

export function isSameSiteUrl(a: URL, b: URL): boolean {
  const norm = (h: string) => h.replace(/^www\./i, "").toLowerCase();
  return norm(a.hostname) === norm(b.hostname);
}

export function looksLikePdf(bytes: Uint8Array): boolean {
  // "%PDF-" magic bytes
  return bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
}

export type PdfTextResult = { text: string; totalPages: number };

export async function extractPdfText(bytes: Uint8Array): Promise<PdfTextResult> {
  const document = await getDocumentProxy(new Uint8Array(bytes));
  const result = await extractText(document, { mergePages: true });
  const text = Array.isArray(result.text) ? result.text.join("\n") : String(result.text ?? "");
  return { text, totalPages: result.totalPages ?? 0 };
}

/** Best-effort local archive of a downloaded source document. Never throws. */
export async function storeDocumentFile(
  sourceCode: string,
  contentHash: string,
  bytes: Uint8Array,
  extension = "pdf",
): Promise<string | null> {
  try {
    // Never build filesystem paths from unvalidated input: only slug-safe
    // source codes, hex content hashes and short extensions are accepted.
    if (!/^[a-z0-9_-]{1,40}$/i.test(sourceCode)) return null;
    if (!/^[a-f0-9]{8,128}$/i.test(contentHash)) return null;
    if (!/^[a-z0-9]{1,8}$/i.test(extension)) return null;
    const base = path.resolve(
      /*turbopackIgnore: true*/
      process.env.DOCUMENT_STORAGE_DIR?.trim() || path.join(process.cwd(), ".data", "documents"),
    );
    const dir = path.resolve(/*turbopackIgnore: true*/ base, sourceCode);
    if (!dir.startsWith(base + path.sep)) return null;
    await mkdir(/*turbopackIgnore: true*/ dir, { recursive: true });
    const filePath = path.join(/*turbopackIgnore: true*/ dir, `${contentHash}.${extension}`);
    if (!filePath.startsWith(dir + path.sep)) return null;
    await writeFile(/*turbopackIgnore: true*/ filePath, bytes);
    return `${sourceCode}/${contentHash}.${extension}`;
  } catch {
    // On read-only/serverless filesystems the archive path is simply omitted.
    return null;
  }
}

const MONTHS: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4,
  may: 5, june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8,
  september: 9, sep: 9, sept: 9, october: 10, oct: 10, november: 11, nov: 11,
  december: 12, dec: 12,
};

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function parseLongDate(text: string): string | null {
  const longRe = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?,?\s+(\d{4})\b/i;
  const long = longRe.exec(text);
  if (long) {
    const day = Number(long[1]);
    const month = MONTHS[long[2].toLowerCase()];
    const year = Number(long[3]);
    if (month && day >= 1 && day <= 31 && year >= 2000 && year <= 2100) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }
  const dayFirst = /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/i.exec(text);
  if (dayFirst) {
    const month = MONTHS[dayFirst[1].toLowerCase()];
    const day = Number(dayFirst[2]);
    const year = Number(dayFirst[3]);
    if (month && day >= 1 && day <= 31 && year >= 2000 && year <= 2100) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }
  const numeric = /\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})\b/.exec(text);
  if (numeric) {
    const day = Number(numeric[1]);
    const month = Number(numeric[2]);
    const year = Number(numeric[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 2000 && year <= 2100) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }
  return null;
}

/** Parses a month + year mentioned in a title/text into the first day of that month. */
export function parseMonthYear(text: string): string | null {
  const re = /\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?,?\s+(\d{4})\b/i;
  const m = re.exec(text);
  if (!m) return null;
  const month = MONTHS[m[1].toLowerCase()];
  const year = Number(m[2]);
  if (!month || year < 2000 || year > 2100) return null;
  return `${year}-${pad2(month)}-01`;
}

/** Adds `days` to a YYYY-MM-DD date (UTC arithmetic). */
export function shiftDate(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
