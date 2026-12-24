import Link from "next/link";
import type { Metadata } from "next";
import { dbUnavailableBanner, loadPageData } from "@/lib/page-data";
import { ADMIN_ROLE_LABELS } from "@/lib/constants";
import { formatDateOnly, formatDateTime } from "@/lib/format";
import { listSources, type PublicSource } from "@/services/public-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "About & data sources",
  description:
    "What Ingabo Store is for, which providers supply its data, how prices are collected and reviewed, update frequency, licences and limitations of the data.",
};

const SOURCE_NOTES: Record<string, { provider: string; method: string; frequency: string }> = {
  tangabid: {
    provider: "TangaBid (Rwanda market intelligence)",
    method: "Authenticated REST API; incremental pagination with periodic reconciliation; raw payloads archived.",
    frequency: "Daily (when credentials are configured).",
  },
  hapi: {
    provider: "WFP / HDX HAPI",
    method: "Public food-price API filtered to Rwanda (RWA); only records explicitly present in the dataset are imported.",
    frequency: "Daily availability check; import when new records appear.",
  },
  faostat: {
    provider: "FAOSTAT (Food and Agriculture Organization)",
    method: "Official statistical bulk files / API; producer prices imported as context only.",
    frequency: "Periodic, on data change.",
  },
  worldbank: {
    provider: "World Bank Commodity Markets (Pink Sheet)",
    method: "Monthly workbook checked with conditional requests (ETag / Last-Modified); downloaded only when changed.",
    frequency: "Monthly (checked daily).",
  },
  rura: {
    provider: "Rwanda Utilities Regulatory Authority (RURA)",
    method: "Official tariff publications (PDF) fetched, archived, parsed as candidates, and approved by a human reviewer before publication.",
    frequency: "When new tariff notices are published.",
  },
  nisr: {
    provider: "National Institute of Statistics of Rwanda (NISR)",
    method: "Official statistical releases fetched and archived; CPI/inflation figures extracted as candidates requiring human approval.",
    frequency: "Monthly / per statistical release.",
  },
  esoko: {
    provider: "e-Soko / MINAGRI",
    method: "Disabled. The connector remains inactive until authorised API or feed access is granted in writing.",
    frequency: "Not collected.",
  },
};

export default async function AboutPage() {
  const [sourcesRes] = await Promise.all([loadPageData<PublicSource[]>(() => listSources())]);
  const sources = sourcesRes.ok ? sourcesRes.data : [];

  return (
    <div className="container">
      <div className="page-head">
        <span className="eyebrow">About Ingabo Store</span>
        <h1 style={{ marginTop: 10 }}>About &amp; data sources</h1>
        <p className="lede">
          Ingabo Store is a Rwanda-focused price intelligence platform. It publishes approved market prices, official
          fuel tariffs, official statistical series and international benchmarks — each with its source, unit,
          observation date, retrieval time and freshness. It is built for analysts, researchers, businesses and
          developers who need to know where a number came from before they rely on it.
        </p>
      </div>

      {!sourcesRes.ok && sourcesRes.unavailable ? dbUnavailableBanner() : null}

      <section className="section section-tight" aria-labelledby="purpose-heading">
        <div className="section-head">
          <div>
            <span className="eyebrow">Purpose &amp; principles</span>
            <h2 id="purpose-heading" style={{ marginTop: 6 }}>
              What Ingabo Store is — and is not
            </h2>
          </div>
        </div>
        <div className="method-grid">
          <div className="method-card">
            <h3>Observed, not estimated</h3>
            <p className="small muted">
              Every published value is an observation recorded by a named source. Missing values are shown as missing:
              we do not interpolate, average across markets, back-fill gaps, or publish placeholder figures.
            </p>
          </div>
          <div className="method-card">
            <h3>No silent conversions</h3>
            <p className="small muted">
              Amounts stay in the source currency and unit (for example RWF per kilogram, USD per tonne, RWF per
              litre). Currency conversion and unit conversion are never applied automatically.
            </p>
          </div>
          <div className="method-card">
            <h3>Freshness ≠ correctness</h3>
            <p className="small muted">
              A freshness badge tells you whether an observation is within its source&apos;s expected update policy.
              It is displayed separately from validation and human approval.
            </p>
          </div>
          <div className="method-card">
            <h3>Human approval for official documents</h3>
            <p className="small muted">
              Official fuel tariffs and statistical releases are extracted from published PDFs as candidates. A
              reviewer compares them with the source document before they become public.
            </p>
          </div>
          <div className="method-card">
            <h3>Full provenance</h3>
            <p className="small muted">
              Raw provider payloads and source documents are archived unchanged. Corrections create new versions; the
              original observation is preserved and the audit trail records who changed what and why.
            </p>
          </div>
          <div className="method-card">
            <h3>Not official statistics</h3>
            <p className="small muted">
              Ingabo Store is an independent aggregator. It does not replace RURA, NISR, MINAGRI or other official
              publications, and figures should be cited together with their original source.
            </p>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="providers-heading">
        <div className="section-head">
          <div>
            <span className="eyebrow">Providers &amp; collection methods</span>
            <h2 id="providers-heading" style={{ marginTop: 6 }}>
              Where the data comes from
            </h2>
            <p>
              Each provider has a dedicated adapter with its own validation rules, update cadence and freshness
              policy. A provider only appears as contributing data when it is active, authorised and its records are
              approved.
            </p>
          </div>
          <Link href="/sources" className="btn btn-ghost btn-sm">
            Technical method &amp; API →
          </Link>
        </div>

        <div className="table-wrap">
          <table className="data">
            <caption className="sr-only">Data providers, status, update frequency and latest approved observation</caption>
            <thead>
              <tr>
                <th scope="col">Provider</th>
                <th scope="col">Collection method</th>
                <th scope="col">Update frequency</th>
                <th scope="col">Status</th>
                <th scope="col">Latest observation</th>
                <th scope="col">Licence / attribution</th>
              </tr>
            </thead>
            <tbody>
              {sources.length > 0
                ? sources.map((s) => {
                    const notes = SOURCE_NOTES[s.code];
                    return (
                      <tr key={s.code}>
                        <td>
                          <div className="cell-main">{s.name}</div>
                          <div className="cell-sub">{s.baseUrl ? <code>{s.baseUrl.replace(/^https?:\/\//, "").split("/")[0]}</code> : null}</div>
                        </td>
                        <td>
                          <div className="small">{notes?.method ?? s.description ?? "Configured provider adapter."}</div>
                        </td>
                        <td className="small">{s.updateFrequency ?? notes?.frequency ?? "Per source publication."}</td>
                        <td>
                          <span className={`badge status-${s.status}`}>{s.status.replace(/_/g, " ")}</span>
                          {s.redistributionApproved ? (
                            <div className="cell-sub">Republication approved</div>
                          ) : (
                            <div className="cell-sub">Not yet republication-approved</div>
                          )}
                        </td>
                        <td className="nowrap num">
                          {s.lastObservationDate ? formatDateOnly(s.lastObservationDate) : "—"}
                          <div className="cell-sub">
                            {s.approvedObservations.toLocaleString("en-GB")} approved obs.
                          </div>
                        </td>
                        <td className="small">
                          <div>{s.licenseName ?? "See source terms"}</div>
                          <div className="cell-sub">{s.attributionText ?? "Attribution to original source"}</div>
                        </td>
                      </tr>
                    );
                  })
                : Object.entries(SOURCE_NOTES).map(([code, notes]) => (
                    <tr key={code}>
                      <td>
                        <div className="cell-main">{notes.provider}</div>
                        <div className="cell-sub">{code}</div>
                      </td>
                      <td className="small">{notes.method}</td>
                      <td className="small">{notes.frequency}</td>
                      <td>
                        <span className="badge status-not_configured">status unavailable</span>
                      </td>
                      <td className="muted">—</td>
                      <td className="small muted">Source terms apply</td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>

        <p className="tiny muted" style={{ marginTop: 10 }}>
          {sources.length > 0
            ? `Provider status snapshot loaded ${formatDateTime(new Date())} (Africa/Kigali).`
            : "Live provider status is unavailable until the data store is connected; the table above lists the providers configured in the platform."}
        </p>
      </section>

      <section className="section" aria-labelledby="dates-heading">
        <div className="section-head">
          <div>
            <span className="eyebrow">Reading dates correctly</span>
            <h2 id="dates-heading" style={{ marginTop: 6 }}>
              Four dates, four different meanings
            </h2>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data">
            <caption className="sr-only">Meanings of dates and timestamps displayed on Ingabo Store</caption>
            <thead>
              <tr>
                <th scope="col">Field</th>
                <th scope="col">Meaning</th>
                <th scope="col">Where you see it</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="cell-main">Observation date</td>
                <td>The date the price was observed or recorded by the original source (or the first day of the reference month for monthly series such as the World Bank Pink Sheet).</td>
                <td>Tables, cards, charts, API <code>observationDate</code></td>
              </tr>
              <tr>
                <td className="cell-main">Tariff effective date</td>
                <td>For regulated fuel tariffs: the date from which the published maximum price applies. It can differ from the date the notice was collected.</td>
                <td>Fuel page, cards, API <code>effectiveFrom</code> / <code>effectiveTo</code></td>
              </tr>
              <tr>
                <td className="cell-main">Publication date</td>
                <td>When the source itself published or last revised the release, if the source provides it.</td>
                <td>Price detail, API <code>publishedAt</code></td>
              </tr>
              <tr>
                <td className="cell-main">Retrieval time</td>
                <td>When Ingabo Store&apos;s collector fetched the record from the source. A recent retrieval of an old observation does not make the observation current.</td>
                <td>Detail rows, API <code>retrievedAt</code></td>
              </tr>
              <tr>
                <td className="cell-main">API response <code>lastUpdated</code></td>
                <td>The server time at which the API response was generated. It is not an observation date.</td>
                <td>All <code>/api/v1</code> responses</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="section" aria-labelledby="limitations-heading">
        <div className="section-head">
          <div>
            <span className="eyebrow">Honest limitations</span>
            <h2 id="limitations-heading" style={{ marginTop: 6 }}>
              What this data cannot tell you
            </h2>
          </div>
        </div>
        <ul className="plain-list">
          <li>
            <strong>Coverage is partial.</strong> Only providers that are authorised, configured and active contribute
            data. A market or product with no approved record is shown as having no data, not as zero or &ldquo;typical&rdquo;.
          </li>
          <li>
            <strong>Sampling is not controlled.</strong> Prices come from official publications and partner feeds as
            published. They are not a statistically representative survey.
          </li>
          <li>
            <strong>Freshness reflects source cadence.</strong> Daily market prices, monthly benchmarks and occasional
            tariff notices age differently. Check the observation date and freshness badge before use.
          </li>
          <li>
            <strong>No derived economic indicators.</strong> Ingabo Store does not compute inflation, real prices,
            price indices, forecasts or cross-currency conversions. Context series such as NISR CPI are republished as
            published.
          </li>
          <li>
            <strong>Third-party terms apply.</strong> Some providers require written permission before republication.
            Where permission is pending or absent, records are not exposed publicly even if they exist internally.
          </li>
          <li>
            <strong>Human review can lag.</strong> Newly collected candidates, including official tariff PDFs, remain
            unpublished until a reviewer approves them. If a source changes unexpectedly, records may be withheld
            while the format is reconciled.
          </li>
        </ul>
      </section>

      <section className="section section-tight" aria-labelledby="access-heading">
        <div className="section-head">
          <div>
            <span className="eyebrow">Platform &amp; governance</span>
            <h2 id="access-heading" style={{ marginTop: 6 }}>
              Public data, controlled editorial access
            </h2>
            <p>
              The public website and the read-only public API expose approved records only. Editorial changes happen
              in a password-protected admin area with server-enforced role-based access, mandatory two-factor
              authentication for administrators, login brute-force protection, and an audit log for every review or
              configuration change.
            </p>
          </div>
        </div>
        <div className="method-grid">
          <div className="method-card">
            <h3>Role-based access</h3>
            <p className="small muted">
              {Object.values(ADMIN_ROLE_LABELS).join(", ")} — permissions are checked on the server for every page
              and action; client-side checks are never trusted.
            </p>
          </div>
          <div className="method-card">
            <h3>Approval workflow</h3>
            <p className="small muted">
              Collected candidates enter a review queue. Reviewers approve, reject or send them back with notes.
              Quarantined records capture validation failures for investigation instead of corrupting published data.
            </p>
          </div>
          <div className="method-card">
            <h3>Open API</h3>
            <p className="small muted">
              Approved records are available as JSON under <code>/api/v1</code> with pagination, allowlisted sorting,
              a maximum page size of 100 and rate limiting. See the <Link href="/sources#api">API reference</Link>.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
