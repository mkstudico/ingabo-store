import { apiError, enforcePublicRateLimit, isUuid, ok } from "@/lib/api";
import { getPublicPriceById } from "@/services/public-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const limited = enforcePublicRateLimit(request, "price-by-id", 180);
  if (limited) return limited;
  const { id } = await params;
  if (!isUuid(id)) {
    return apiError(400, "INVALID_ID", "Price id must be a UUID.");
  }
  try {
    const price = await getPublicPriceById(id);
    if (!price) {
      // Pending, rejected and unknown ids all return the same 404 so review state is not disclosed.
      return apiError(404, "NOT_FOUND", "No approved price observation exists with this id.");
    }
    return ok(price);
  } catch (error) {
    console.error("GET /api/v1/prices/:id failed:", error instanceof Error ? error.message : error);
    return apiError(503, "SERVICE_UNAVAILABLE", "Price data is temporarily unavailable.");
  }
}
