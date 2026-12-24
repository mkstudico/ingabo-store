import { apiError, enforcePublicRateLimit, ok } from "@/lib/api";
import { listSources } from "@/services/public-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const limited = enforcePublicRateLimit(request, "sources", 120);
  if (limited) return limited;
  try {
    const sources = await listSources();
    return ok(sources, { count: sources.length });
  } catch (error) {
    console.error("GET /api/v1/sources failed:", error instanceof Error ? error.message : error);
    return apiError(503, "SERVICE_UNAVAILABLE", "Source metadata is temporarily unavailable.");
  }
}
