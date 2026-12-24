import { apiError, enforcePublicRateLimit, ok, parseQuery } from "@/lib/api";
import { apiBenchmarksQuerySchema } from "@/schemas/price";
import { listBenchmarks } from "@/services/public-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const limited = enforcePublicRateLimit(request, "benchmarks", 120);
  if (limited) return limited;
  try {
    const url = new URL(request.url);
    const parsed = parseQuery(url, apiBenchmarksQuerySchema);
    if (!parsed.ok) return parsed.response;
    const result = await listBenchmarks(parsed.data);
    return ok(result.data, { count: result.data.length });
  } catch (error) {
    console.error("GET /api/v1/benchmarks failed:", error instanceof Error ? error.message : error);
    return apiError(503, "SERVICE_UNAVAILABLE", "Benchmark data is temporarily unavailable.");
  }
}
