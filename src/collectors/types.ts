import type { ObservationKind } from "@/lib/freshness";

export type PriceChannel =
  | "farmgate"
  | "wholesale"
  | "retail"
  | "regulated_maximum"
  | "benchmark"
  | "unknown";

export type NormalizedPrice = {
  externalId: string;
  /** Resolved catalogue slug when the adapter maps it explicitly (e.g. World Bank series). */
  productSlug?: string;
  /** Provider identifiers used by the ingestion engine to resolve catalogue aliases. */
  sourceProductId?: string;
  sourceProductName?: string;
  marketSlug?: string;
  sourceMarketId?: string;
  sourceMarketName?: string;
  kind: ObservationKind;
  channel: PriceChannel;
  /** Decimal string — never a JavaScript float. */
  price: string;
  currency: string;
  unit: string;
  observationDate?: string;
  publishedAt?: string;
  effectiveFrom?: string;
  effectiveTo?: string;
  variety?: string;
  grade?: string;
  sourceUrl?: string;
  sourceDocumentId?: string;
  /** Force human review regardless of automatic validation result (e.g. RURA). */
  forceReview?: boolean;
  /** Extra provider-specific quality context stored alongside validation flags. */
  dataQuality?: Record<string, unknown>;
  raw: unknown;
};

export type CollectMode = "daily" | "reconcile";

export type CollectContext = {
  /** Calendar date in Africa/Kigali (YYYY-MM-DD). */
  runDate: string;
  mode: CollectMode;
  /** Adapters can attach informational metadata (document counts, NO_DATA, etc.). */
  metadata: Record<string, unknown>;
};

export interface ProviderAdapter {
  code: string;
  collect(ctx: CollectContext): Promise<NormalizedPrice[]>;
}


