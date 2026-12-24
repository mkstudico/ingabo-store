import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { ProviderPermanentError } from "@/lib/errors";

export type HttpLimits = {
  timeoutMs?: number;
  maxBytes?: number;
  headers?: Record<string, string>;
};

const DEFAULT_TIMEOUT = 30_000;
const DEFAULT_MAX_BYTES = 15 * 1024 * 1024;
const MAX_REDIRECTS = 5;

export function assertSameOrigin(url: URL, allowedOrigin: string, context: string): void {
  if (url.origin !== allowedOrigin) {
    throw new ProviderPermanentError(
      `${context}: refused to follow URL with unexpected origin (${url.origin})`,
    );
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new ProviderPermanentError(`${context}: unsupported protocol ${url.protocol}`);
  }
}

/** True for loopback, private, link-local, CGNAT, multicast and reserved IP literals. */
export function isPrivateIp(address: string): boolean {
  const ip = address.trim().replace(/^\[|\]$/g, "").toLowerCase();
  if (ip.startsWith("::ffff:")) return isPrivateIp(ip.slice(7));
  if (isIP(ip) === 4) {
    const parts = ip.split(".").map((p) => Number(p));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a === 192 && b === 0 && parts[2] === 0) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true; // multicast / reserved / broadcast
    return false;
  }
  if (isIP(ip) === 6) {
    if (ip === "::" || ip === "::1") return true;
    if (ip.startsWith("fe80:") || ip.startsWith("fc") || ip.startsWith("fd")) return true;
    if (ip.startsWith("ff")) return true; // multicast
    if (ip.startsWith("64:ff9b:") || ip.startsWith("2001:db8:")) return true;
    return false;
  }
  return true; // Not an IP literal at all.
}

export function isPrivateHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".home.arpa")) return true;
  if (host === "metadata.google.internal" || host === "metadata" || host === "instance-data") return true;
  if (isIP(host)) return isPrivateIp(host);
  return false;
}

/**
 * SSRF guard for every outbound collector request: HTTPS only, no embedded
 * credentials, no private/local hostnames, and every DNS answer must be a
 * public address. Redirects are re-validated hop by hop by fetchBinary().
 */
export async function assertSafeProviderUrl(url: URL, context = "provider fetch"): Promise<void> {
  if (url.protocol !== "https:") {
    throw new ProviderPermanentError(`${context}: only HTTPS URLs are allowed (${url.protocol})`);
  }
  if (url.username || url.password) {
    throw new ProviderPermanentError(`${context}: credentials in URLs are not allowed`);
  }
  if (isPrivateHostname(url.hostname)) {
    throw new ProviderPermanentError(`${context}: private or local host blocked (${url.hostname})`);
  }
  if (process.env.INGABO_SKIP_DNS_CHECK === "1") return;
  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await lookup(url.hostname, { all: true, verbatim: true });
  } catch {
    throw new ProviderPermanentError(`${context}: could not resolve host ${url.hostname}`);
  }
  if (addresses.length === 0) {
    throw new ProviderPermanentError(`${context}: no DNS records for ${url.hostname}`);
  }
  for (const entry of addresses) {
    if (isPrivateIp(entry.address)) {
      throw new ProviderPermanentError(
        `${context}: host ${url.hostname} resolves to a private address and was blocked`,
      );
    }
  }
}

/** Blocks redirects to other sites (tolerating www.) or non-HTTPS schemes. */
function assertSafeRedirect(from: URL, to: URL, context: string): void {
  if (to.protocol !== "https:") {
    throw new ProviderPermanentError(`${context}: refused non-HTTPS redirect`);
  }
  const strip = (h: string) => h.replace(/^www\./i, "").toLowerCase();
  if (strip(from.hostname) !== strip(to.hostname)) {
    throw new ProviderPermanentError(`${context}: refused cross-site redirect to ${to.host}`);
  }
}

function assertNotHtml(response: Response, context: string): void {
  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  if (contentType.includes("text/html") || contentType.includes("application/xhtml")) {
    throw new ProviderPermanentError(`${context}: unexpected HTML response`);
  }
}

async function readLimited(response: Response, maxBytes: number, context: string): Promise<Uint8Array> {
  const declared = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new ProviderPermanentError(`${context}: response too large (${declared} bytes)`);
  }
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new ProviderPermanentError(`${context}: response exceeded ${maxBytes} bytes`);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export type FetchBinaryResult = {
  status: number;
  contentType: string;
  bytes: Uint8Array;
  headers: Headers;
};

/** Fetch binary content with a timeout and a hard response-size cap. */
export async function fetchBinary(url: string, opts: HttpLimits = {}): Promise<FetchBinaryResult> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT;
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
  let current: URL;
  try {
    current = new URL(url);
  } catch {
    throw new ProviderPermanentError("Invalid provider URL");
  }

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    await assertSafeProviderUrl(current);
    const response = await fetch(current.toString(), {
      headers: {
        "User-Agent": "IngaboStore-Collector/1.0 (+https://ingabostore.vercel.app)",
        ...opts.headers,
      },
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      // Drain tiny redirect bodies so sockets can be reused.
      await response.body?.cancel().catch(() => {});
      if (!location) throw new ProviderPermanentError("Redirect response without Location header");
      let next: URL;
      try {
        next = new URL(location, current);
      } catch {
        throw new ProviderPermanentError("Invalid redirect Location header");
      }
      assertSafeRedirect(current, next, current.hostname);
      if (hop === MAX_REDIRECTS) throw new ProviderPermanentError("Too many redirects");
      current = next;
      continue;
    }

    if (response.status === 304) {
      await response.body?.cancel().catch(() => {});
      return {
        status: 304,
        contentType: response.headers.get("content-type") ?? "",
        bytes: new Uint8Array(),
        headers: response.headers,
      };
    }
    if (response.status === 429) {
      await response.body?.cancel().catch(() => {});
      const retry = response.headers.get("retry-after");
      throw new ProviderPermanentError(`Rate limited (429); retry after ${retry ?? "unknown"}`);
    }
    if (response.status >= 400 && response.status < 500) {
      await response.body?.cancel().catch(() => {});
      throw new ProviderPermanentError(`HTTP ${response.status}`);
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new Error(`HTTP ${response.status}`);
    }
    const bytes = await readLimited(response, maxBytes, current.toString());
    return {
      status: response.status,
      contentType: response.headers.get("content-type") ?? "",
      bytes,
      headers: response.headers,
    };
  }
  throw new ProviderPermanentError("Too many redirects");
}

export async function fetchJson<T = unknown>(url: string, opts: HttpLimits = {}): Promise<T> {
  const result = await fetchBinary(url, opts);
  const contentType = result.contentType.toLowerCase();
  if (contentType.includes("text/html") || contentType.includes("application/xhtml")) {
    throw new ProviderPermanentError(`Expected JSON from ${new URL(url).host}, received HTML`);
  }
  const text = new TextDecoder().decode(result.bytes);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ProviderPermanentError(`Expected JSON from ${new URL(url).host}`);
  }
}

export async function fetchText(url: string, opts: HttpLimits = {}): Promise<string> {
  const result = await fetchBinary(url, opts);
  const contentType = result.contentType.toLowerCase();
  if (
    contentType &&
    !contentType.includes("text/") &&
    !contentType.includes("application/xhtml") &&
    !contentType.includes("application/xml")
  ) {
    throw new ProviderPermanentError(`Expected text from ${new URL(url).host}, received ${contentType}`);
  }
  return new TextDecoder().decode(result.bytes);
}

/** Exponential backoff with jitter for transient network failures. */
export async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  options: { retries?: number; baseDelayMs?: number; maxDelayMs?: number } = {},
): Promise<T> {
  const retries = options.retries ?? 3;
  const base = options.baseDelayMs ?? 500;
  const max = options.maxDelayMs ?? 8_000;
  let lastError: unknown;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await fn(attempt);
    } catch (error) {
      lastError = error;
      if (error instanceof ProviderPermanentError) throw error;
      if (attempt === retries) break;
      const delay = Math.min(max, base * 2 ** (attempt - 1));
      const jitter = Math.floor(Math.random() * base);
      await new Promise((resolve) => setTimeout(resolve, delay + jitter));
    }
  }
  throw lastError;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function sha256Hex(input: string | Uint8Array): string {
  return createHash("sha256").update(input).digest("hex");
}

/** Calendar date arithmetic on YYYY-MM-DD strings (UTC, no timezone drift). */
export function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** true when both URLs share a host, tolerating a leading www. difference. */
export function isSameSite(a: URL, b: URL): boolean {
  const strip = (h: string) => h.replace(/^www\./i, "").toLowerCase();
  return strip(a.hostname) === strip(b.hostname);
}
