import { apiError, enforcePublicRateLimit, ok, parseQuery } from "@/lib/api";
import { apiLatestQuerySchema } from "@/schemas/price";
import { listLatestPrices } from "@/services/public-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const limited = enforcePublicRateLimit(request, "prices-latest", 120);
  if (limited) return limited;
  try {
    const url = new URL(request.url);
    const parsed = parseQuery(url, apiLatestQuerySchema);
    if (!parsed.ok) return parsed.response;
    const result = await listLatestPrices(parsed.data);
    return ok(result.data, { count: result.data.length, filters: parsed.data });
  } catch (error) {
    console.error("GET /api/v1/prices/latest failed:", error instanceof Error ? error.message : error);
    return apiError(503, "SERVICE_UNAVAILABLE", "Price data is temporarily unavailable.");
  }
}
