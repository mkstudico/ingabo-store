import { NextResponse } from "next/server";
import { apiError, enforcePublicRateLimit, ok } from "@/lib/api";
import { DEFAULT_CURRENCY } from "@/lib/fx";
import { getFxQuote } from "@/services/fx-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const limited = enforcePublicRateLimit(request, "fx", 120);
  if (limited) return limited;
  try {
    const url = new URL(request.url);
    const forceRefresh = url.searchParams.get("refresh") === "1";
    const quote = await getFxQuote({ forceRefresh });
    return ok(quote, { base: "RWF", defaultCurrency: DEFAULT_CURRENCY });
  } catch (error) {
    console.error("GET /api/v1/fx failed:", error instanceof Error ? error.message : error);
    return apiError(503, "SERVICE_UNAVAILABLE", "Exchange rates are temporarily unavailable.");
  }
}

export function POST() {
  return apiError(405, "METHOD_NOT_ALLOWED", "This endpoint is read-only.", undefined, {
    Allow: "GET, HEAD, OPTIONS",
  });
}
