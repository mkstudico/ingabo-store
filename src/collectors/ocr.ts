/**
 * OCR fallback for scanned official documents (e.g. RURA tariff communiqués
 * published as image-only PDFs). Used only by CLI/scheduled collectors — never
 * imported by public page or API routes, so the heavy engines stay out of the
 * public bundle.
 */

import os from "node:os";
import path from "node:path";

export type OcrResult = {
  text: string;
  pagesProcessed: number;
  pageCount: number;
  engine: string;
};

export type OcrOptions = {
  maxPages?: number;
  scale?: number;
  cachePath?: string;
};

const DEFAULT_MAX_PAGES = 2;
const DEFAULT_SCALE = 2.1;

/** OCR can be disabled for constrained environments with RURA_OCR_ENABLED=false. */
export function isOcrEnabled(): boolean {
  const raw = process.env.RURA_OCR_ENABLED?.trim().toLowerCase();
  return raw !== "false" && raw !== "0" && raw !== "off";
}

/**
 * Renders each page of an image-only PDF to a bitmap and runs Tesseract OCR.
 * Returns null when OCR is disabled. Throws on engine failures so callers can
 * record an honest extraction failure instead of inventing values.
 */
export async function ocrPdfToText(bytes: Uint8Array, options: OcrOptions = {}): Promise<OcrResult | null> {
  if (!isOcrEnabled()) return null;

  const maxPages = Math.max(1, Math.min(options.maxPages ?? DEFAULT_MAX_PAGES, 6));
  const scale = Math.max(1, Math.min(options.scale ?? DEFAULT_SCALE, 3));
  // Serverless filesystems are read-only outside the temp directory, so the
  // Tesseract language cache defaults to the OS temp dir (overridable).
  const cachePath =
    options.cachePath?.trim() ||
    process.env.RURA_OCR_CACHE_DIR?.trim() ||
    path.join(os.tmpdir(), "ingabo-ocr-cache");

  const [{ pdf }, { createWorker }] = await Promise.all([import("pdf-to-img"), import("tesseract.js")]);

  // unpdf registers its bundled PDF.js worker on globalThis.pdfjsWorker.
  // pdf-to-img ships a different PDF.js version and refuses to run with a
  // mismatched global worker, so temporarily detach it while rendering pages.
  const globals = globalThis as { pdfjsWorker?: unknown };
  const savedPdfjsWorker = globals.pdfjsWorker;
  delete globals.pdfjsWorker;

  let pageCount = 0;
  let pagesProcessed = 0;
  const chunks: string[] = [];
  let worker: Awaited<ReturnType<typeof createWorker>> | null = null;

  try {
    const doc = await pdf(bytes, { scale });
    for await (const image of doc) {
      pageCount += 1;
      if (pagesProcessed >= maxPages) continue;
      if (!worker) {
        worker = await createWorker("eng", 1, { cachePath });
      }
      const result = await worker.recognize(image);
      const text = (result.data.text ?? "").trim();
      if (text) chunks.push(text);
      pagesProcessed += 1;
    }
  } finally {
    if (savedPdfjsWorker !== undefined) globals.pdfjsWorker = savedPdfjsWorker;
    if (worker) await worker.terminate().catch(() => undefined);
  }

  return {
    text: chunks.join("\n\n"),
    pagesProcessed,
    pageCount,
    engine: "tesseract.js",
  };
}
