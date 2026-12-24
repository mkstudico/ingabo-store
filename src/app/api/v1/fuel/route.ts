import { apiError, enforcePublicRateLimit, ok } from "@/lib/api";
import { getFuelBoard } from "@/services/public-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const limited = enforcePublicRateLimit(request, "fuel", 120);
  if (limited) return limited;
  try {
    const entries = await getFuelBoard();
    return ok(entries, { count: entries.length });
  } catch (error) {
    console.error("GET /api/v1/fuel failed:", error instanceof Error ? error.message : error);
    return apiError(503, "SERVICE_UNAVAILABLE", "Fuel tariff data is temporarily unavailable.");
  }
}
