import { NextResponse } from "next/server";
import { apiError, enforcePublicRateLimit } from "@/lib/api";
import { getHealth } from "@/services/public-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const limited = enforcePublicRateLimit(request, "health", 120);
  if (limited) return limited;
  try {
    const health = await getHealth();
    return NextResponse.json(
      { success: true, data: health, lastUpdated: health.time },
      { status: 200, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
    );
  } catch (error) {
    console.error("GET /api/v1/health failed:", error instanceof Error ? error.message : error);
    return apiError(503, "SERVICE_UNAVAILABLE", "Health check failed.");
  }
}
