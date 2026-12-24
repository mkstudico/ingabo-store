import Link from "next/link";
import type { Metadata } from "next";
import { listAdminObservations, listAdminSources } from "@/services/admin-service";
import { requireAdminPage, can } from "@/lib/auth";
import { formatDateOnly, formatRelative } from "@/lib/format";
import { REVIEW_LABELS } from "@/lib/constants";
import { Flash } from "@/components/admin/Flash";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Observations" };

type SP = Promise<Record<string, string | string[] | undefined>>;

function one(v: string | string[] | undefined): string | undefined {
  return typeof v === "string" && v.trim() !== "" ? v : undefined;
}

export default async function AdminObservationsPage({ searchParams }: { searchParams: SP }) {
  const ctx = await requireAdminPage();
  const sp = await searchParams;
  const status = one(sp.status);
  const source = one(sp.source);
  const kind = one(sp.kind);
  const q = one(sp.q);
  const page = Math.max(1, Number(one(sp.page) ?? "1") || 1);

  let result;
  let sources: Awaited<ReturnType<typeof listAdminSources>> = [];
  try {
    [result, sources] = await Promise.all([
      listAdminObservations({ status, source, kind, q, page, limit: 30 }),
      listAdminSources(),
    ]);
  } catch (error) {
    console.error("Admin observations list failed:", error instanceof Error ? error.message : "database error");
    return (
      <div className="banner banner-error" role="alert">
        <span>Could not load observations. Check the database connection and try again.</span>
      </div>
    );
  }
  const params: Record<string, string | undefined> = { status, source, kind, q };
  const href = (p: number) => {
    const search = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) search.set(k, v);
    if (p > 1) search.set("page", String(p));
    const qs = search.toString();
    return qs ? `/admin/observations?${qs}` : "/admin/observations";
  };

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Observations</h1>
          <p>
            The review queue. Pending and flagged records stay private until approved. Rejected records and their
            reasons remain for audit.
          </p>
        </div>
      </div>

      <Flash searchParams={{ notice: one(sp.notice), error: one(sp.error) }} />

      <form className="filters" method="get" action="/admin/observations">
        <div className="field">
          <label htmlFor="o-status">Review status</label>
          <select id="o-status" name="status" className="select" defaultValue={status ?? ""}>
            <option value="">All statuses</option>
            <option value="pending">Pending</option>
            <option value="needs_review">Needs review</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="o-source">Source</label>
          <select id="o-source" name="source" className="select" defaultValue={source ?? ""}>
            <option value="">All sources</option>
            {sources.map((s) => (
              <option key={s.code} value={s.code}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="o-kind">Kind</label>
          <select id="o-kind" name="kind" className="select" defaultValue={kind ?? ""}>
            <option value="">All kinds</option>
            <option value="market_observation">Market observation</option>
            <option value="official_tariff">Official tariff</option>
            <option value="international_benchmark">International benchmark</option>
            <option value="statistical_series">Statistical series</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="o-q">Search</label>
          <input id="o-q" name="q" className="input" placeholder="Product or external ID" defaultValue={q ?? ""} />
        </div>
        <div className="filters-actions">
          <button type="submit" className="btn btn-primary btn-sm">
            Filter
          </button>
          <Link href="/admin/observations" className="btn btn-ghost btn-sm">
            Reset
          </Link>
        </div>
      </form>

      <div className="card">
        <div style={{ overflowX: "auto" }}>
          <table className="data admin-table">
            <thead>
              <tr>
                <th>Product / kind</th>
                <th>Market</th>
                <th className="num">Price</th>
                <th>Source</th>
                <th>Observed</th>
                <th>Status</th>
                <th>Flags</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {result.data.length === 0 ? (
                <tr>
                  <td colSpan={8} className="muted">
                    No observations match these filters.
                  </td>
                </tr>
              ) : (
                result.data.map((o) => {
                  const flags = Array.isArray(o.data_quality.flags) ? (o.data_quality.flags as string[]) : [];
                  return (
                    <tr key={o.id}>
                      <td>
                        <div className="cell-main">{o.product_name ?? "Unmapped product"}</div>
                        <div className="cell-sub">{o.kind_label}</div>
                      </td>
                      <td>
                        {o.market_name ?? <span className="muted">—</span>}
                        <div className="cell-sub">{o.channel_label}</div>
                      </td>
                      <td className="num">
                        {o.price}
                        <div className="cell-sub">
                          {o.currency} / {o.unit}
                        </div>
                      </td>
                      <td>
                        {o.source_label}
                        <div className="cell-sub">{formatRelative(o.retrieved_at)}</div>
                      </td>
                      <td className="num">{formatDateOnly(o.observation_date)}</td>
                      <td>
                        <span className={`badge status-${o.review_status}`}>{REVIEW_LABELS[o.review_status] ?? o.review_status}</span>
                      </td>
                      <td>
                        <div className="row" style={{ gap: 4 }}>
                          {flags.length === 0 ? (
                            <span className="tiny muted">—</span>
                          ) : (
                            flags.slice(0, 2).map((f) => (
                              <span className="badge status-pending" key={f}>
                                {f.replace(/_/g, " ")}
                              </span>
                            ))
                          )}
                          {flags.length > 2 ? <span className="tiny faint">+{flags.length - 2}</span> : null}
                        </div>
                      </td>
                      <td>
                        <Link href={`/admin/observations/${o.id}`} className="btn btn-soft btn-xs">
                          {can(ctx.user.role, "review:decide") && (o.review_status === "pending" || o.review_status === "needs_review") ? "Review" : "Open"}
                        </Link>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {result.pagination.totalPages > 1 ? (
        <div className="pagination">
          <span>
            Page {result.pagination.page} of {result.pagination.totalPages} · {result.pagination.total} observations
          </span>
          <div className="pagination-links">
            {page > 1 ? (
              <Link href={href(page - 1)} className="btn btn-ghost btn-sm">
                ← Previous
              </Link>
            ) : null}
            {page < result.pagination.totalPages ? (
              <Link href={href(page + 1)} className="btn btn-ghost btn-sm">
                Next →
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
