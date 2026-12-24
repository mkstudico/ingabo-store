import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getAdminObservation, listAdminProducts, listAdminMarkets } from "@/services/admin-service";
import { requireAdminPage, can } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { REVIEW_LABELS } from "@/lib/constants";
import { Flash } from "@/components/admin/Flash";
import { editObservationAction, reviewAction } from "@/app/admin/actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Observation review" };

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ notice?: string; error?: string }>;
};

function dtLocal(iso: string | null): string {
  return iso ? iso.slice(0, 16) : "";
}

export default async function AdminObservationDetailPage({ params, searchParams }: Props) {
  const { id } = await params;
  const sp = await searchParams;
  const ctx = await requireAdminPage();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  let data;
  let products: Awaited<ReturnType<typeof listAdminProducts>> = [];
  let markets: Awaited<ReturnType<typeof listAdminMarkets>> = [];
  try {
    [data, products, markets] = await Promise.all([
      getAdminObservation(id),
      listAdminProducts(),
      listAdminMarkets(),
    ]);
  } catch (error) {
    console.error("Admin observation detail failed:", error instanceof Error ? error.message : "database error");
    return (
      <div className="banner banner-error" role="alert">
        <span>Could not load this observation. Check the database connection and try again.</span>
      </div>
    );
  }
  if (!data) notFound();
  const { observation: o, rawPayload, document: doc, versions } = data;
  const dq = o.data_quality ?? {};
  const flags = Array.isArray(dq.flags) ? (dq.flags as string[]) : [];
  const flagMessages = Array.isArray(dq.flagMessages) ? (dq.flagMessages as string[]) : [];
  const canDecide = can(ctx.user.role, "review:decide");
  const returnTo = `/admin/observations/${o.id}`;
  const metaEntries = Object.entries(dq).filter(([k]) => !["flags", "flagMessages", "payloadHash"].includes(k));
  const activeMarkets = markets.filter((m) => m.active);

  return (
    <>
      <div className="admin-head">
        <div>
          <div className="tiny" style={{ marginBottom: 6 }}>
            <Link href="/admin/observations">← Observations</Link>
          </div>
          <h1>{o.product_name ?? "Unmapped product"}</h1>
          <p>
            {o.kind_label} · {o.channel_label} · {o.source_label}
          </p>
        </div>
        <span className={`badge status-${o.review_status}`} style={{ fontSize: "0.82rem", padding: "5px 12px" }}>
          {REVIEW_LABELS[o.review_status] ?? o.review_status}
        </span>
      </div>

      <Flash searchParams={sp} />

      {o.review_status === "approved" ? (
        <div className="banner banner-success">
          <span>
            <strong>Published.</strong> This record is visible on the public site and API
            {o.approved_at ? ` (approved ${formatDateTime(o.approved_at)})` : ""}.
          </span>
        </div>
      ) : null}
      {o.review_status === "rejected" && o.rejected_reason ? (
        <div className="banner banner-error">
          <span>
            <strong>Rejected:</strong> {o.rejected_reason}
          </span>
        </div>
      ) : null}

      <div className="grid-2" style={{ alignItems: "start" }}>
        <div className="card">
          <div className="card-head">
            <h2>Record</h2>
            <span className="mono tiny faint">{o.id}</span>
          </div>
          <div className="card-body">
            <dl className="kv">
              <dt>Price</dt>
              <dd className="num strong" style={{ fontSize: "1.2rem" }}>
                {o.price} {o.currency} / {o.unit}
              </dd>
              <dt>Product</dt>
              <dd>{o.product_name ?? "—"} {o.product_slug ? <span className="muted">({o.product_slug})</span> : null}</dd>
              <dt>Market</dt>
              <dd>{o.market_name ?? "Not market-specific"}</dd>
              <dt>Kind / channel</dt>
              <dd>{o.kind_label} / {o.channel_label}</dd>
              <dt>Observation date</dt>
              <dd className="num">{o.observation_date ?? "—"}</dd>
              <dt>Effective from / to</dt>
              <dd className="num">{o.effective_from ? formatDateTime(o.effective_from) : "—"} → {o.effective_to ? formatDateTime(o.effective_to) : "—"}</dd>
              <dt>Source</dt>
              <dd>
                {o.source_label} <span className="mono tiny faint">({o.source_code})</span>
                {o.source_url ? (
                  <>
                    {" "}
                    ·{" "}
                    <a href={o.source_url} target="_blank" rel="noopener noreferrer nofollow">
                      open ↗
                    </a>
                  </>
                ) : null}
              </dd>
              <dt>Source record ID</dt>
              <dd className="mono tiny">{o.external_id}</dd>
              <dt>Retrieved</dt>
              <dd className="num">{o.retrieved_at ? formatDateTime(o.retrieved_at) : "—"}</dd>
              <dt>Variety / grade</dt>
              <dd>{[o.variety, o.grade].filter(Boolean).join(" · ") || "—"}</dd>
            </dl>
          </div>
        </div>

        <div className="stack">
          <div className="card">
            <div className="card-head">
              <h2>Validation flags</h2>
              <span className="badge status-pending">{flags.length} flag{flags.length === 1 ? "" : "s"}</span>
            </div>
            <div className="card-body stack">
              {flags.length === 0 ? (
                <p className="small muted">No data-quality flags were raised for this record.</p>
              ) : (
                flags.map((code, i) => (
                  <div key={`${code}-${i}`} className="row" style={{ alignItems: "flex-start", gap: 8 }}>
                    <span className="badge status-pending nowrap">{code.replace(/_/g, " ")}</span>
                    <span className="small" style={{ flex: 1, minWidth: 180 }}>
                      {flagMessages[i] ?? ""}
                    </span>
                  </div>
                ))
              )}
              {flagMessages.length === 0 && flags.length > 0 ? <p className="small muted">Re-run validation to see detailed messages.</p> : null}
            </div>
          </div>

          {doc ? (
            <div className="card">
              <div className="card-head">
                <h2>Source document</h2>
                <span className={`badge status-${doc.review_status}`}>{doc.review_status}</span>
              </div>
              <div className="card-body stack">
                <div className="strong">{doc.document_title ?? "Untitled document"}</div>
                <div className="small muted">
                  {doc.document_date ? `Document date: ${doc.document_date} · ` : ""}
                  {doc.storage_path ? `Archived: ${doc.storage_path}` : "Not archived on this host"}
                </div>
                <div>
                  <a href={doc.document_url} target="_blank" rel="noopener noreferrer nofollow" className="btn btn-soft btn-sm">
                    Open original PDF ↗
                  </a>
                </div>
                <p className="tiny muted">
                  Verify the value against the original document before approving. For RURA tariffs, check the exact
                  effective date and the correct unit (per litre vs per kg or cylinder).
                </p>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {canDecide ? (
        <div className="card">
          <div className="card-head">
            <h2>Review decision</h2>
            <span className="tiny muted">Recorded in the audit log</span>
          </div>
          <div className="card-body stack">
            {o.review_status !== "approved" ? (
              <form action={reviewAction} className="review-form">
                <input type="hidden" name="observationId" value={o.id} />
                <input type="hidden" name="returnTo" value={returnTo} />
                <input type="hidden" name="decision" value="approve" />
                <button type="submit" className="btn btn-primary">
                  ✓ Approve and publish
                </button>
                <span className="small muted">Publishes this value in the public site and API.</span>
              </form>
            ) : null}

            <form action={reviewAction} className="review-form">
              <input type="hidden" name="observationId" value={o.id} />
              <input type="hidden" name="returnTo" value={returnTo} />
              <div className="field">
                <label htmlFor="reason">Reason / note</label>
                <input id="reason" name="reason" className="input" placeholder="Required for rejection; optional otherwise" maxLength={500} />
              </div>
              <div className="review-buttons">
                <button type="submit" name="decision" value="needs_review" className="btn btn-ghost">
                  Mark needs review
                </button>
                <button type="submit" name="decision" value="reject" className="btn btn-danger">
                  ✕ Reject
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : (
        <div className="banner banner-info">
          <span>Your role is read-only. Only data admins and super admins can approve, edit or reject observations.</span>
        </div>
      )}

      {canDecide && o.review_status !== "approved" ? (
        <div className="card">
          <div className="card-head">
            <h2>Correct values before approval</h2>
            <span className="tiny muted">Every edit creates a new version</span>
          </div>
          <div className="card-body">
            <form action={editObservationAction} className="stack">
              <input type="hidden" name="observationId" value={o.id} />
              <input type="hidden" name="returnTo" value={returnTo} />
              <div className="grid-3">
                <div className="field">
                  <label htmlFor="e-price">Price</label>
                  <input id="e-price" name="price" className="input" required defaultValue={o.price} inputMode="decimal" />
                </div>
                <div className="field">
                  <label htmlFor="e-currency">Currency</label>
                  <input id="e-currency" name="currency" className="input" required defaultValue={o.currency} maxLength={3} />
                </div>
                <div className="field">
                  <label htmlFor="e-unit">Unit</label>
                  <input id="e-unit" name="unit" className="input" required defaultValue={o.unit} />
                </div>
              </div>
              <div className="grid-3">
                <div className="field">
                  <label htmlFor="e-product">Product</label>
                  <select id="e-product" name="productSlug" className="select" defaultValue={o.product_slug ?? ""}>
                    <option value="">— keep / unmap —</option>
                    {products.map((p) => (
                      <option key={p.slug} value={p.slug}>
                        {p.name} ({p.default_unit})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="e-market">Market</label>
                  <select id="e-market" name="marketSlug" className="select" defaultValue={o.market_slug ?? ""}>
                    <option value="">— none / national —</option>
                    {activeMarkets.map((m) => (
                      <option key={m.slug} value={m.slug}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="e-obsdate">Observation date</label>
                  <input id="e-obsdate" name="observationDate" type="date" className="input" defaultValue={o.observation_date ?? ""} />
                </div>
              </div>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="e-eff-from">Effective from (local, optional)</label>
                  <input id="e-eff-from" name="effectiveFrom" type="datetime-local" className="input" defaultValue={dtLocal(o.effective_from)} />
                </div>
                <div className="field">
                  <label htmlFor="e-eff-to">Effective to (local, optional)</label>
                  <input id="e-eff-to" name="effectiveTo" type="datetime-local" className="input" defaultValue={dtLocal(o.effective_to)} />
                </div>
              </div>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="e-variety">Variety</label>
                  <input id="e-variety" name="variety" className="input" defaultValue={o.variety ?? ""} />
                </div>
                <div className="field">
                  <label htmlFor="e-grade">Grade</label>
                  <input id="e-grade" name="grade" className="input" defaultValue={o.grade ?? ""} />
                </div>
              </div>
              <div>
                <button type="submit" className="btn btn-ghost">
                  Save corrected values
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      <div className="card">
        <div className="card-head">
          <h2>Raw provider payload &amp; quality context</h2>
        </div>
        <div className="card-body stack">
          {metaEntries.length > 0 ? (
            <dl className="kv">
              {metaEntries.map(([k, v]) => (
                <div key={k} style={{ display: "contents" }}>
                  <dt>{k}</dt>
                  <dd className="mono tiny" style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                    {typeof v === "string" ? v : JSON.stringify(v, null, 2)}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
          <details className="disclosure">
            <summary>Show archived raw payload</summary>
            <pre>{JSON.stringify(rawPayload, null, 2) ?? "null"}</pre>
          </details>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h2>Version history</h2>
          <span className="tiny muted">{versions.length} version{versions.length === 1 ? "" : "s"}</span>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table className="data admin-table">
            <thead>
              <tr>
                <th>Version</th>
                <th>Changed at</th>
                <th>Changed by</th>
              </tr>
            </thead>
            <tbody>
              {versions.map((v) => (
                <tr key={v.version}>
                  <td className="num">v{v.version}</td>
                  <td className="num">{v.changed_at ? formatDateTime(v.changed_at) : "—"}</td>
                  <td className="mono tiny">{v.changed_by ?? "system (ingestion)"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
