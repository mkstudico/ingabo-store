/**
 * Lightweight in-memory fixed-window rate limiter for public endpoints.
 * In a multi-instance/serverless deployment this is per-instance protection;
 * front it with platform-level rate limiting (Vercel Firewall, Cloudflare,
 * or Upstash) for strict global guarantees.
 */

type Bucket = { count: number; resetAt: number };

type GlobalWithBuckets = typeof globalThis & {
  __ingaboRateBuckets?: Map<string, Bucket>;
  __ingaboRateSweepAt?: number;
};

const g = globalThis as GlobalWithBuckets;

function buckets(): Map<string, Bucket> {
  if (!g.__ingaboRateBuckets) g.__ingaboRateBuckets = new Map();
  return g.__ingaboRateBuckets;
}

function sweep(now: number): void {
  if (g.__ingaboRateSweepAt && now - g.__ingaboRateSweepAt < 60_000) return;
  g.__ingaboRateSweepAt = now;
  const map = buckets();
  for (const [key, bucket] of map) {
    if (bucket.resetAt <= now) map.delete(key);
  }
}

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
};

export function checkRateLimit(key: string, limit: number, windowMs: number, now = Date.now()): RateLimitResult {
  sweep(now);
  const map = buckets();
  let bucket = map.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowMs };
    map.set(key, bucket);
  }
  bucket.count += 1;
  const allowed = bucket.count <= limit;
  return {
    allowed,
    limit,
    remaining: Math.max(0, limit - bucket.count),
    resetAt: bucket.resetAt,
    retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
  };
}

export function clientIpFromHeaders(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return headers.get("x-real-ip")?.trim() || headers.get("cf-connecting-ip")?.trim() || "anonymous";
}

export function rateLimitResult(key: string, limit: number, windowMs: number): Response {
  const r = checkRateLimit(key, limit, windowMs);
  if (r.allowed) {
    return new Response(null, {
      status: 200,
      headers: {
        "X-RateLimit-Limit": String(r.limit),
        "X-RateLimit-Remaining": String(r.remaining),
        "X-RateLimit-Reset": String(Math.ceil(r.resetAt / 1000)),
      },
    });
  }
  return new Response(
    JSON.stringify({
      success: false,
      error: { code: "RATE_LIMITED", message: "Too many requests. Please try again shortly." },
    }),
    {
      status: 429,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "Retry-After": String(r.retryAfterSeconds),
      },
    },
  );
}
