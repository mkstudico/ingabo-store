import { NextResponse } from "next/server";
import { apiError, enforcePublicRateLimit, ok, parseQuery } from "@/lib/api";
import { apiPriceQuerySchema } from "@/schemas/price";
import { listPrices } from "@/services/public-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const limited = enforcePublicRateLimit(request, "prices", 120);
  if (limited) return limited;
  try {
    const url = new URL(request.url);
    const parsed = parseQuery(url, apiPriceQuerySchema);
    if (!parsed.ok) return parsed.response;
    const result = await listPrices(parsed.data);
    return ok(result.data, { pagination: result.pagination, filters: parsed.data });
  } catch (error) {
    console.error("GET /api/v1/prices failed:", error instanceof Error ? error.message : error);
    return apiError(503, "SERVICE_UNAVAILABLE", "Price data is temporarily unavailable.");
  }
}

export function POST() {
  return apiError(405, "METHOD_NOT_ALLOWED", "This endpoint is read-only.");
}
