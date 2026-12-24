import { apiError, enforcePublicRateLimit, ok, parseQuery } from "@/lib/api";
import { apiProductsQuerySchema } from "@/schemas/price";
import { listProducts } from "@/services/public-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const limited = enforcePublicRateLimit(request, "products", 120);
  if (limited) return limited;
  try {
    const url = new URL(request.url);
    const parsed = parseQuery(url, apiProductsQuerySchema);
    if (!parsed.ok) return parsed.response;
    const result = await listProducts(parsed.data);
    return ok(result.data, { pagination: result.pagination });
  } catch (error) {
    console.error("GET /api/v1/products failed:", error instanceof Error ? error.message : error);
    return apiError(503, "SERVICE_UNAVAILABLE", "Catalogue data is temporarily unavailable.");
  }
}
