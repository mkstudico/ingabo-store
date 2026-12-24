import { NextResponse } from "next/server";
import type { ZodType } from "zod";
import { clientIpFromHeaders, checkRateLimit } from "./rate-limit";

export const CACHE_CONTROL_PUBLIC = "public, s-maxage=300, stale-while-revalidate=60";
export const CACHE_CONTROL_NO_STORE = "no-store";

const MAX_QUERY_PARAMS = 32;

export function ok<T>(data: T, extra: Record<string, unknown> = {}, cache = CACHE_CONTROL_PUBLIC): NextResponse {
  return NextResponse.json(
    { success: true, data, ...extra, lastUpdated: new Date().toISOString() },
    {
      status: 200,
      headers: {
        "Cache-Control": cache,
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}

export function apiError(
  status: number,
  code: string,
  message: string,
  details?: unknown,
  extraHeaders: Record<string, string> = {},
): NextResponse {
  return NextResponse.json(
    {
      success: false,
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
      },
    },
    {
      status,
      headers: {
        "Cache-Control": CACHE_CONTROL_NO_STORE,
        "X-Content-Type-Options": "nosniff",
        ...extraHeaders,
      },
    },
  );
}

/**
 * Applies the public rate limit for an API route and returns a 429 response
 * when exceeded. Also rejects request bodies on read-only endpoints so a route
 * handler remains safe even if invoked outside the proxy layer.
 */
export function enforcePublicRateLimit(
  request: Request,
  bucket: string,
  limit = 120,
  windowMs = 60_000,
): NextResponse | null {
  const method = request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    return apiError(405, "METHOD_NOT_ALLOWED", "This endpoint is read-only.", undefined, {
      Allow: "GET, HEAD, OPTIONS",
    });
  }
  if (request.body !== null) {
    return apiError(400, "INVALID_REQUEST", "Request bodies are not accepted.");
  }
  const ip = clientIpFromHeaders(request.headers);
  const result = checkRateLimit(`${bucket}:${ip}`, limit, windowMs);
  if (result.allowed) return null;
  return apiError(429, "RATE_LIMITED", "Too many requests. Please try again shortly.", undefined, {
    "Retry-After": String(result.retryAfterSeconds),
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": "0",
    "X-RateLimit-Reset": String(Math.ceil(result.resetAt / 1000)),
  });
}

export type ParsedQuery<T> = { ok: true; data: T } | { ok: false; response: NextResponse };

export function parseQuery<T>(url: URL, schema: ZodType<T>): ParsedQuery<T> {
  const keys: string[] = [];
  url.searchParams.forEach((_value, key) => {
    keys.push(key);
  });
  if (keys.length > MAX_QUERY_PARAMS || new Set(keys).size > MAX_QUERY_PARAMS) {
    return { ok: false, response: apiError(400, "INVALID_QUERY", "Too many query parameters.") };
  }
  const raw: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    if (!(key in raw)) raw[key] = value;
  });
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      response: apiError(
        400,
        "INVALID_QUERY",
        "One or more query parameters are invalid.",
        parsed.error.issues.map((issue) => ({
          parameter: issue.path.join("."),
          message: issue.message,
        })),
      ),
    };
  }
  return { ok: true, data: parsed.data as T };
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
