import Link from "next/link";
import type { Metadata } from "next";
import { EmptyState } from "@/components/EmptyState";
import { FreshnessBadge } from "@/components/FreshnessBadge";
import { dbUnavailableBanner, loadPageData } from "@/lib/page-data";
import { STATUS_LABELS } from "@/lib/constants";
import { formatDateTime } from "@/lib/format";
import { listSources, type PublicSource } from "@/services/public-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sources, method & API",
  description: "Where Ingabo Store data comes from, how records are validated and approved, and how to use the versioned public API.",
};

const ENDPOINTS: Array<{ method: string; path: string; description: string }> = [
  { method: "GET", path: "/api/v1/prices", description: "Filterable list of approved observations. Query: product, category, market, district, channel, kind, source, from, to, page, limit (max 100), sort (newest|oldest|updated)." },
  { method: "GET", path: "/api/v1/prices/latest", description: "Latest approved observation per product, market, channel, unit and source. Query: product, category, kind, source, limit." },
  { method: "GET", path: "/api/v1/prices/:id", description: "Single approved observation by UUID. Pending and rejected records return 404." },
  { method: "GET", path: "/api/v1/products", description: "Active product catalogue with approved observation counts. Query: category, q, page, limit." },
  { method: "GET", path: "/api/v1/categories", description: "Product categories with product and approved observation counts." },
  { method: "GET", path: "/api/v1/markets", description: "Approved Rwandan markets with counts. Query: district, province, page, limit." },
  { method: "GET", path: "/api/v1/fuel", description: "Official fuel tariff board: latest approved tariff per fuel product plus recent history." },
  { method: "GET", path: "/api/v1/benchmarks", description: "Latest approved international benchmark per product. Query: product, limit." },
  { method: "GET", path: "/api/v1/sources", description: "Registered sources, licence/attribution, collection status and freshness policies." },
  { method: "GET", path: "/api/v1/health", description: "Database status, catalogue counts, freshness board and last sync per source." },
];

const SAMPLE_CURL = `# Latest approved maize prices
curl "https://your-domain.example/api/v1/prices/latest?product=maize"

# Filtered observations (ISO dates, pagination)
curl "https://your-domain.example/api/v1/prices?product=beans&market=kimironko&from=2026-01-01&limit=50&page=1"

# Official fuel tariffs
curl "https://your-domain.example/api/v1/fuel"`;

const SAMPLE_RESPONSE = `{
  "success": true,
  "data": [
    {
      "id": "…",
      "product": { "id": "…", "slug": "maize", "name": "Maize", "category": "Food", "defaultUnit": "kg" },
      "market": { "id": "…", "slug": "kimironko", "name": "Kimironko", "district": "Gasabo", "province": "Kigali City" },
      "price": { "amount": "650.000000", "amountFormatted": "650", "currency": "RWF", "unit": "kg" },
      "kind": "market_observation",
      "channel": "retail",
      "observationDate": "2026-12-23",
      "publishedAt": null,
      "effectiveFrom": null,
      "effectiveTo": null,
      "freshness": { "status": "fresh", "label": "Fresh", "ageDays": 1, "mode": "daily", "reason": "…" },
      "source": { "code": "hapi", "name": "…", "url": "…", "attribution": "…" }
    }
  ],
  "lastUpdated": "2026-12-24T…Z"
}`;

export default async function SourcesPage() {
  const res = await loadPageData<PublicSource[]>(() => listSources());
  const sources = res.ok ? res.data : [];

  return (
    <div className="container">
      <div className="page-head">
        <span className="eyebrow">Transparency</span>
        <h1 style={{ marginTop: 10 }}>Sources, method &amp; API</h1>
        <p className="lede">
          Ingabo Store publishes only approved records and keeps the provenance of every value: the named source,
          its original unit and currency, the observation date, and when the value was collected.
        </p>
      </div>

      {!res.ok && res.unavailable ? dbUnavailableBanner() : null}
      {!res.ok && !res.unavailable ? (
        <div className="banner banner-warning" role="status">
          Source metadata is temporarily unavailable. The method below still applies.
        </div>
      ) : null}

      <section className="section" style={{ paddingTop: 8 }}>
        <div className="section-head">
          <div>
            <span className="eyebrow">Data pipeline</span>
            <h2 style={{ marginTop: 6 }}>How a number gets published</h2>
          </div>
        </div>
        <div className="grid-4">
          {[
            { n: "01", t: "Collect", d: "A provider adapter fetches from a named public source. Raw payloads are archived in full for audit." },
            { n: "02", t: "Validate", d: "Schema, unit compatibility, currency, date plausibility, duplicate keys and price-movement checks run before storage." },
            { n: "03", t: "Review", d: "Flagged records — including every RURA and NISR document extraction — wait for a human decision." },
            { n: "04", t: "Publish", d: "Only approved records appear on this site and in the public API. Every change creates a version." },
          ].map((s) => (
            <div className="card card-pad" key={s.n}>
              <div className="eyebrow" style={{ letterSpacing: "0.08em" }}>{s.n}</div>
              <h3 style={{ marginTop: 8 }}>{s.t}</h3>
              <p className="small muted" style={{ marginTop: 6 }}>{s.d}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="section-head">
          <div>
            <span className="eyebrow">Registered sources</span>
            <h2 style={{ marginTop: 6 }}>Where the prices come from</h2>
            <p>
              A source is never inferred to be up to date when it is not. Collection status and freshness policy are
              shown for each source.
            </p>
          </div>
        </div>
        {sources.length > 0 ? (
          <div className="grid-2">
            {sources.map((source) => (
              <article className="source-card" key={source.id}>
                <div className="source-card-top">
                  <div>
                    <span className="source-code">{source.code}</span>
                    <h3>{source.name}</h3>
                  </div>
                  <span className={`badge status-${source.status}`}>{STATUS_LABELS[source.status] ?? source.status}</span>
                </div>
                {source.description ? <p className="desc">{source.description}</p> : null}
                <div className="source-meta">
                  <div>
                    <span className="meta-label">Approved</span>
                    <span className="meta-value num">{source.approvedObservations.toLocaleString("en-GB")}</span>
                  </div>
                  <div>
                    <span className="meta-label">Awaiting review</span>
                    <span className="meta-value num">{source.pendingObservations.toLocaleString("en-GB")}</span>
                  </div>
                  <div>
                    <span className="meta-label">Last observation</span>
                    <span className="meta-value num">{source.lastObservationDate ?? "—"}</span>
                  </div>
                  <div>
                    <span className="meta-label">Last successful collection</span>
                    <span className="meta-value num">{source.lastSuccessAt ? formatDateTime(source.lastSuccessAt) : "—"}</span>
                  </div>
                </div>
                {source.freshnessPolicies.length > 0 ? (
                  <div className="row" style={{ gap: 6 }}>
                    {source.freshnessPolicies.map((p) => (
                      <span className="badge kind-badge" key={p.kind}>
                        {p.kindLabel}: {p.mode}
                        {p.maxAgeDays ? ` · ${p.maxAgeDays}d` : ""}
                      </span>
                    ))}
                  </div>
                ) : null}
                {source.status === "not_configured" ? (
                  <p className="tiny muted">
                    Not active yet. {source.code === "esoko" ? "The e-Soko/MINAGRI integration stays disabled until an authorized API or feed is provided." : "Credentials or authorization are required before collection can run."}
                  </p>
                ) : null}
                {source.status === "error" && source.lastError ? (
                  <p className="tiny" style={{ color: "var(--danger)" }}>
                    Last collection error: {source.lastError}
                  </p>
                ) : null}
                <div className="row" style={{ justifyContent: "space-between", marginTop: "auto" }}>
                  <span className="tiny faint">
                    {source.licenseName ? `Licence: ${source.licenseName}` : "Licence not specified"}
                    {source.redistributionApproved ? " · redistribution approved" : " · redistribution not confirmed"}
                  </span>
                  {source.baseUrl ? (
                    <a href={source.baseUrl} target="_blank" rel="noopener noreferrer nofollow" className="tiny">
                      Visit source ↗
                    </a>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        ) : res.ok ? (
          <EmptyState title="No sources registered yet">Run the database seed to register the seven supported sources.</EmptyState>
        ) : null}
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="section-head">
          <div>
            <span className="eyebrow">Freshness rules</span>
            <h2 style={{ marginTop: 6 }}>Freshness is always shown separately from correctness</h2>
            <p>A valid price can still be old. We tell you which it is instead of hiding or “fixing” it.</p>
          </div>
        </div>
        <div className="card card-pad">
          <div className="freshness-legend" style={{ marginTop: 0 }}>
            <FreshnessBadge freshness={{ status: "fresh", label: "Fresh", reason: "Within the expected update window." }} />
            <FreshnessBadge freshness={{ status: "aging", label: "Aging", reason: "Older than expected but within twice the limit." }} />
            <FreshnessBadge freshness={{ status: "stale", label: "Stale", reason: "No newer observation for more than twice the policy limit." }} />
            <FreshnessBadge freshness={{ status: "current", label: "Current", reason: "Official tariff in effect and not yet expired." }} />
            <FreshnessBadge freshness={{ status: "scheduled", label: "Scheduled", reason: "Official tariff effective in the future." }} />
            <FreshnessBadge freshness={{ status: "expired", label: "Expired", reason: "Official tariff past its effective end date." }} />
            <FreshnessBadge freshness={{ status: "historical", label: "Historical", reason: "Reference series with no daily freshness expectation." }} />
            <FreshnessBadge freshness={{ status: "unknown", label: "Unknown", reason: "Not enough date information to judge freshness." }} />
          </div>
          <div className="kv" style={{ marginTop: 18 }}>
            <dt>Daily market prices</dt>
            <dd>HAPI food prices for Rwanda: “fresh” within 3 days, “aging” up to 6 days, then “stale”.</dd>
            <dt>Official tariffs</dt>
            <dd>RURA: “scheduled” before the effective date, “current” while in force, “expired” after effective-to or once superseded by a newer approved tariff for the same product.</dd>
            <dt>International benchmarks</dt>
            <dd>World Bank Pink Sheet: monthly series, judged mainly against publication cadence.</dd>
            <dt>Statistical series</dt>
            <dd>NISR and FAOSTAT: historical context; never marked stale merely because a series is annual.</dd>
          </div>
        </div>
      </section>

      <section className="section" id="api" style={{ paddingTop: 0, scrollMarginTop: 90 }}>
        <div className="section-head">
          <div>
            <span className="eyebrow">Developer access</span>
            <h2 style={{ marginTop: 6 }}>Versioned public API</h2>
            <p>
              Read-only JSON over HTTPS. Responses are cacheable for 5 minutes at the edge and rate-limited per
              client. Only approved records are ever returned.
            </p>
          </div>
          <Link href="/api/v1/health" className="btn btn-ghost btn-sm" prefetch={false}>
            Check health endpoint →
          </Link>
        </div>
        <div className="card">
          <div className="card-body">
            <div className="endpoint-list">
              {ENDPOINTS.map((e) => (
                <div className="endpoint-row" key={e.path}>
                  <span className="method">{e.method}</span>
                  <code className="endpoint-path">{e.path}</code>
                  <span className="small muted">{e.description}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="grid-2" style={{ marginTop: 16 }}>
          <div>
            <h3 style={{ marginBottom: 8 }}>Example requests</h3>
            <pre className="code-block">{SAMPLE_CURL}</pre>
            <div className="banner banner-info" style={{ marginTop: 14 }}>
              <span>
                <strong>Contract.</strong> Amounts are decimal strings (never floats), dates are ISO 8601, the maximum
                page size is 100, and sort keys are allowlisted. Errors use{" "}
                <code>{`{ success: false, error: { code, message } }`}</code>.
              </span>
            </div>
          </div>
          <div>
            <h3 style={{ marginBottom: 8 }}>Example response</h3>
            <pre className="code-block" style={{ maxHeight: 420, overflowY: "auto" }}>{SAMPLE_RESPONSE}</pre>
          </div>
        </div>
      </section>
    </div>
  );
}
