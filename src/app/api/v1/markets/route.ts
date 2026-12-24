import { apiError, enforcePublicRateLimit, ok, parseQuery } from "@/lib/api";
import { apiMarketsQuerySchema } from "@/schemas/price";
import { listMarkets } from "@/services/public-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const limited = enforcePublicRateLimit(request, "markets", 120);
  if (limited) return limited;
  try {
    const url = new URL(request.url);
    const parsed = parseQuery(url, apiMarketsQuerySchema);
    if (!parsed.ok) return parsed.response;
    const result = await listMarkets(parsed.data);
    return ok(result.data, { pagination: result.pagination });
  } catch (error) {
    console.error("GET /api/v1/markets failed:", error instanceof Error ? error.message : error);
    return apiError(503, "SERVICE_UNAVAILABLE", "Market data is temporarily unavailable.");
  }
}
