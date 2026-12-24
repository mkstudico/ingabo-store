import { ProviderConfigError } from "@/lib/errors";
import type { CollectContext, NormalizedPrice, ProviderAdapter } from "./types";

/**
 * e-Soko / MINAGRI stays disabled until an authorized API, scheduled export or
 * official machine-readable feed is provided. No endpoint is assumed or scraped.
 */
export const esokoAdapter: ProviderAdapter = {
  code: "esoko",
  async collect(ctx: CollectContext): Promise<NormalizedPrice[]> {
    void ctx;
    throw new ProviderConfigError(
      "e-Soko integration is NOT_CONFIGURED: no authorized API/feed has been provided by MINAGRI. No endpoint is assumed.",
    );
  },
};
