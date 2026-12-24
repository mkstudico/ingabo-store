import Link from "next/link";
import type { Metadata } from "next";
import { getAdminDashboard } from "@/services/admin-service";
import { requireAdminPage } from "@/lib/auth";
import { formatDateTime, formatRelative } from "@/lib/format";
import { STATUS_LABELS } from "@/lib/constants";

export const metadata: Metadata = { title: "Admin dashboard" };

export default async function AdminDashboardPage() {
  await requireAdminPage();
  let data;
  try {
    data = await getAdminDashboard();
  } catch (error) {
    console.error("Admin dashboard failed:", error instanceof Error ? error.message : "database error");
    return (
      <div className="admin-main">
        <div className="banner banner-error" role="alert">
          <span>Could not load the dashboard. Check the database connection and try again.</span>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Dashboard</h1>
          <p>Operational overview of collection health, the review queue and what is currently publishable.</p>
        </div>
        <div className="actions-row">
          <Link href="/admin/observations?status=pending" className="btn btn-primary btn-sm">
            Review queue ({data.counts.pending + data.counts.needs_review})
          </Link>
          <Link href="/admin/syncs" className="btn btn-ghost btn-sm">
            Sync runs
          </Link>
        </div>
      </div>

      <div className="kpi-grid">
        <div className="kpi kpi-warn">
          <div className="kpi-value">{data.counts.pending}</div>
          <div className="kpi-label">Pending approval</div>
        </div>
        <div className="kpi kpi-warn">
          <div className="kpi-value">{data.counts.needs_review}</div>
          <div className="kpi-label">Needs review</div>
        </div>
        <div className="kpi kpi-good">
          <div className="kpi-value">{data.counts.approved.toLocaleString("en-GB")}</div>
          <div className="kpi-label">Approved &amp; public</div>
        </div>
        <div className="kpi kpi-danger">
          <div className="kpi-value">{data.counts.rejected}</div>
          <div className="kpi-label">Rejected</div>
        </div>
        <div className="kpi kpi-danger">
          <div className="kpi-value">{data.counts.quarantineOpen}</div>
          <div className="kpi-label">Open quarantine</div>
        </div>
        <div className="kpi">
          <div className="kpi-value">{data.documentsPending}</div>
          <div className="kpi-label">Documents awaiting review</div>
        </div>
      </div>

      {data.counts.pending + data.counts.needs_review === 0 && data.counts.approved === 0 ? (
        <div className="banner banner-info">
          <span>
            <strong>Nothing collected yet.</strong> Trigger a provider from <Link href="/admin/syncs">Sync runs</Link>{" "}
            or wait for the scheduled daily collection. Configure provider credentials in the deployment environment
            first.
          </span>
        </div>
      ) : null}

      <div className="card">
        <div className="card-head">
          <h2>Pending review</h2>
          <Link href="/admin/observations?status=pending" className="btn btn-ghost btn-xs">
            View all
          </Link>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table className="data admin-table">
            <thead>
              <tr>
                <th>Product</th>
                <th>Price</th>
                <th>Source</th>
                <th>Observed</th>
                <th>Flags</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {data.pending.length === 0 ? (
                <tr>
                  <td colSpan={6} className="muted">
                    No pending observations. Everything collected has been actioned.
                  </td>
                </tr>
              ) : (
                data.pending.map((o) => {
                  const flags = Array.isArray(o.data_quality.flags) ? (o.data_quality.flags as string[]) : [];
                  return (
                    <tr key={o.id}>
                      <td>
                        <div className="cell-main">{o.product_name ?? "Unmapped"}</div>
                        <div className="cell-sub">{o.kind_label}</div>
                      </td>
                      <td className="num">
                        {o.price} {o.currency}
                        <div className="cell-sub">/ {o.unit}</div>
                      </td>
                      <td>{o.source_label}</td>
                      <td className="num">{o.observation_date ?? "—"}</td>
                      <td>
                        <div className="row" style={{ gap: 4 }}>
                          {flags.length === 0 ? <span className="tiny muted">none</span> : flags.slice(0, 3).map((f) => <span className="badge status-pending" key={f}>{f.replace(/_/g, " ")}</span>)}
                        </div>
                      </td>
                      <td>
                        <Link href={`/admin/observations/${o.id}`} className="btn btn-soft btn-xs">
                          Review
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

      <div className="grid-2" style={{ alignItems: "start" }}>
        <div className="card">
          <div className="card-head">
            <h2>Source status</h2>
            <Link href="/admin/providers" className="btn btn-ghost btn-xs">
              Manage
            </Link>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table className="data admin-table">
              <thead>
                <tr>
                  <th>Source</th>
                  <th>Status</th>
                  <th>Last success</th>
                  <th>Last obs.</th>
                </tr>
              </thead>
              <tbody>
                {data.sources.map((s) => (
                  <tr key={s.code}>
                    <td>
                      <div className="cell-main">{s.name}</div>
                      <div className="cell-sub mono">{s.code}</div>
                      {s.last_error && s.status === "error" ? <div className="cell-sub" style={{ color: "var(--danger)" }}>{s.last_error.slice(0, 120)}</div> : null}
                    </td>
                    <td>
                      <span className={`badge status-${s.status}`}>{STATUS_LABELS[s.status] ?? s.status}</span>
                    </td>
                    <td className="num">{s.last_success_at ? formatRelative(s.last_success_at) : "—"}</td>
                    <td className="num">{s.last_observation_date ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <h2>Recent sync runs</h2>
            <Link href="/admin/syncs" className="btn btn-ghost btn-xs">
              All runs
            </Link>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table className="data admin-table">
              <thead>
                <tr>
                  <th>Source</th>
                  <th>Status</th>
                  <th className="num">Fetched</th>
                  <th className="num">Inserted</th>
                  <th>Started</th>
                </tr>
              </thead>
              <tbody>
                {data.recentRuns.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="muted">
                      No sync runs recorded yet.
                    </td>
                  </tr>
                ) : (
                  data.recentRuns.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <div className="cell-main">{r.source_code}</div>
                        {r.error_message ? <div className="cell-sub" style={{ color: "var(--danger)" }}>{r.error_message.slice(0, 90)}</div> : null}
                      </td>
                      <td>
                        <span className={`badge status-${r.status}`}>{r.status}</span>
                      </td>
                      <td className="num">{r.records_fetched}</td>
                      <td className="num">{r.records_inserted}</td>
                      <td className="num" title={r.started_at ? formatDateTime(r.started_at) : undefined}>
                        {r.started_at ? formatRelative(r.started_at) : "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
