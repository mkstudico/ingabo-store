import type { Metadata } from "next";
import { EmptyState } from "@/components/EmptyState";
import { PriceTable } from "@/components/PriceTable";
import { dbUnavailableBanner, loadPageData } from "@/lib/page-data";
import { listBenchmarks, type PublicPrice } from "@/services/public-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "International benchmarks",
  description: "World Bank Pink Sheet benchmark prices for coffee, tea, cocoa, wheat and maize — shown in their original currency and unit.",
};

export default async function BenchmarksPage() {
  const res = await loadPageData<{ data: PublicPrice[] }>(() => listBenchmarks({ limit: 100 }));
  const benchmarks = res.ok ? res.data.data : [];

  return (
    <div className="container">
      <div className="page-head">
        <span className="eyebrow">World Bank Pink Sheet · context series</span>
        <h1 style={{ marginTop: 10 }}>International benchmarks</h1>
        <p className="lede">
          Monthly benchmark prices for commodities relevant to Rwandan trade, sourced from the World Bank Commodity
          Markets Pink Sheet. These are international reference series — not Rwandan market prices — and they are
          kept in their original currency and unit with no exchange-rate conversion.
        </p>
      </div>

      {!res.ok && res.unavailable ? dbUnavailableBanner() : null}
      {!res.ok && !res.unavailable ? (
        <div className="banner banner-warning" role="status">
          Benchmark data is temporarily unavailable. Please retry shortly.
        </div>
      ) : null}

      <div className="banner banner-info">
        <span>
          <strong>Reading benchmarks.</strong> A benchmark is an international reference value for a named month. It
          is labelled as a benchmark record type and never mixed with observed Rwandan farmgate or retail prices.
        </span>
      </div>

      {benchmarks.length > 0 ? (
        <PriceTable prices={benchmarks} />
      ) : res.ok ? (
        <EmptyState title="No approved benchmarks yet">
          Benchmarks appear after a World Bank collection run. If the workbook has not changed since the previous
          run, Ingabo Store records a not-modified outcome instead of duplicating data.
        </EmptyState>
      ) : null}
    </div>
  );
}
