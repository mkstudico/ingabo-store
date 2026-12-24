import { apiError, enforcePublicRateLimit, ok } from "@/lib/api";
import { listCategories } from "@/services/public-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const limited = enforcePublicRateLimit(request, "categories", 120);
  if (limited) return limited;
  try {
    const categories = await listCategories();
    return ok(categories, { count: categories.length });
  } catch (error) {
    console.error("GET /api/v1/categories failed:", error instanceof Error ? error.message : error);
    return apiError(503, "SERVICE_UNAVAILABLE", "Catalogue data is temporarily unavailable.");
  }
}
