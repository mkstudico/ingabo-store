import type { Metadata } from "next";
import { listAdminSources, listSyncRuns } from "@/services/admin-service";
import { requireAdminPage, can } from "@/lib/auth";
import { formatDateTime, formatRelative } from "@/lib/format";
import { Flash } from "@/components/admin/Flash";
import { triggerSyncAction } from "@/app/admin/actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sync runs" };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function AdminSyncsPage({ searchParams }: { searchParams: SP }) {
  const ctx = await requireAdminPage();
  const sp = await searchParams;
  const notice = typeof sp.notice === "string" ? sp.notice : undefined;
  const error = typeof sp.error === "string" ? sp.error : undefined;
  const canTrigger = can(ctx.user.role, "sync:trigger");

  let runs;
  let sources;
  try {
    [runs, sources] = await Promise.all([listSyncRuns(60), listAdminSources()]);
  } catch (e) {
    console.error("Admin page load failed:", e);
    return (
      <div className="banner banner-error" role="alert">
        <span>Could not load sync runs. The data store could not be reached; check server logs and try again.</span>
      </div>
    );
  }

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Sync runs</h1>
          <p>
            Collection history with counts for fetched, inserted, updated and rejected records. Each run is
            independent: one provider failing never stops the others. Daily runs are scheduled for 00:00
            Africa/Kigali.
          </p>
        </div>
      </div>

      <Flash searchParams={{ notice, error }} />

      {canTrigger ? (
        <div className="card">
          <div className="card-head">
            <h2>Trigger a collection</h2>
            <span className="tiny muted">Runs in this request; keep the page open until it returns</span>
          </div>
          <div className="card-body">
            <div className="grid-3">
              {sources.map((s) => (
                <div key={s.code} className="card card-pad" style={{ boxShadow: "none" }}>
                  <div className="spread">
                    <div>
                      <div className="strong">{s.name}</div>
                      <div className="mono tiny faint">{s.code}</div>
                    </div>
                    <span className={`badge status-${s.status}`}>{s.status.replace(/_/g, " ")}</span>
                  </div>
                  {s.last_error ? <p className="tiny" style={{ color: "var(--danger)", marginTop: 6 }}>{s.last_error.slice(0, 140)}</p> : null}
                  <div className="actions-row" style={{ marginTop: 10 }}>
                    <form action={triggerSyncAction} className="inline-form">
                      <input type="hidden" name="code" value={s.code} />
                      <input type="hidden" name="mode" value="daily" />
                      <input type="hidden" name="returnTo" value="/admin/syncs" />
                      <button type="submit" className="btn btn-soft btn-xs">
                        Run daily
                      </button>
                    </form>
                    <form action={triggerSyncAction} className="inline-form">
                      <input type="hidden" name="code" value={s.code} />
                      <input type="hidden" name="mode" value="reconcile" />
                      <input type="hidden" name="returnTo" value="/admin/syncs" />
                      <button type="submit" className="btn btn-ghost btn-xs">
                        Reconcile
                      </button>
                    </form>
                  </div>
                </div>
              ))}
            </div>
            <p className="tiny faint" style={{ marginTop: 12 }}>
              Reconcile uses a wider lookback window for HAPI/FAOSTAT and processes more documents for RURA/NISR. It
              is safe to re-run: ingestion is idempotent by provider record ID.
            </p>
          </div>
        </div>
      ) : null}

      <div className="card">
        <div className="card-head">
          <h2>Run history</h2>
          <span className="tiny muted">{runs.length} most recent</span>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table className="data admin-table">
            <thead>
              <tr>
                <th>Source</th>
                <th>Status</th>
                <th>Outcome</th>
                <th className="num">Fetched</th>
                <th className="num">Inserted</th>
                <th className="num">Updated</th>
                <th className="num">Rejected</th>
                <th>Started</th>
                <th>Finished</th>
              </tr>
            </thead>
            <tbody>
              {runs.length === 0 ? (
                <tr>
                  <td colSpan={9} className="muted">No sync runs yet.</td>
                </tr>
              ) : (
                runs.map((r) => {
                  const outcome = typeof r.metadata.outcome === "string" ? r.metadata.outcome : typeof r.metadata.noData === "string" ? r.metadata.noData : "—";
                  return (
                    <tr key={r.id}>
                      <td>
                        <div className="cell-main">{r.source_code}</div>
                        {r.error_message ? (
                          <div className="cell-sub" style={{ color: "var(--danger)", maxWidth: 360 }}>
                            {r.error_message.slice(0, 200)}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        <span className={`badge status-${r.status}`}>{r.status}</span>
                      </td>
                      <td className="mono tiny">{String(outcome)}</td>
                      <td className="num">{r.records_fetched}</td>
                      <td className="num">{r.records_inserted}</td>
                      <td className="num">{r.records_updated}</td>
                      <td className="num">{r.records_rejected}</td>
                      <td className="num" title={r.started_at ? formatDateTime(r.started_at) : undefined}>
                        {r.started_at ? formatRelative(r.started_at) : "—"}
                      </td>
                      <td className="num">{r.finished_at ? formatDateTime(r.finished_at) : "—"}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
