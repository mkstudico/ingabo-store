import type { Metadata } from "next";
import { listAdminSources } from "@/services/admin-service";
import { requireAdminPage, can } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { STATUS_LABELS } from "@/lib/constants";
import { Flash } from "@/components/admin/Flash";
import { redistributionAction, sourceStatusAction } from "@/app/admin/actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Providers & sources" };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function AdminProvidersPage({ searchParams }: { searchParams: SP }) {
  const ctx = await requireAdminPage();
  const sp = await searchParams;
  const notice = typeof sp.notice === "string" ? sp.notice : undefined;
  const error = typeof sp.error === "string" ? sp.error : undefined;
  const canManage = can(ctx.user.role, "sources:manage");

  let sources;
  try {
    sources = await listAdminSources();
  } catch (e) {
    console.error("Admin page load failed:", e);
    return (
      <div className="banner banner-error" role="alert">
        <span>Could not load sources. The data store could not be reached; check server logs and try again.</span>
      </div>
    );
  }

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Providers &amp; sources</h1>
          <p>
            Registered data sources, their status, credentials reference and licensing. Pausing a source stops
            scheduled collection without deleting any data. Redistribution approval controls whether newly collected
            records publish automatically or wait in the review queue.
          </p>
        </div>
      </div>

      <Flash searchParams={{ notice, error }} />

      <div className="stack">
        {sources.map((s) => (
          <div className="card" key={s.id}>
            <div className="card-head">
              <div>
                <div className="row" style={{ gap: 8 }}>
                  <h2 style={{ fontSize: "1.05rem" }}>{s.name}</h2>
                  <span className="mono tiny faint">{s.code}</span>
                </div>
                {s.description ? <p className="small muted" style={{ marginTop: 4, maxWidth: "80ch" }}>{s.description}</p> : null}
              </div>
              <span className={`badge status-${s.status}`}>{STATUS_LABELS[s.status] ?? s.status}</span>
            </div>
            <div className="card-body stack">
              <dl className="kv">
                <dt>Base URL</dt>
                <dd>{s.base_url ? <a href={s.base_url} target="_blank" rel="noopener noreferrer nofollow">{s.base_url} ↗</a> : "—"}</dd>
                <dt>Auth / credential note</dt>
                <dd className="mono tiny">{s.auth_secret_name ?? "—"}</dd>
                <dt>Licence</dt>
                <dd>{s.license_name ?? "Not specified"}</dd>
                <dt>Attribution</dt>
                <dd>{s.attribution_text ?? "—"}</dd>
                <dt>Update frequency</dt>
                <dd>{s.update_frequency ?? "—"}</dd>
                <dt>Last attempt</dt>
                <dd className="num">{s.last_attempt_at ? formatDateTime(s.last_attempt_at) : "—"}</dd>
                <dt>Last success</dt>
                <dd className="num">{s.last_success_at ? formatDateTime(s.last_success_at) : "—"}</dd>
                <dt>Latest observation</dt>
                <dd className="num">{s.last_observation_date ?? "—"}</dd>
                <dt>Documents stored</dt>
                <dd className="num">{s.document_count} ({s.pending_document_count} awaiting review)</dd>
                {s.last_error ? (
                  <>
                    <dt>Last error</dt>
                    <dd style={{ color: "var(--danger)" }}>{s.last_error}</dd>
                  </>
                ) : null}
              </dl>

              <div className="row" style={{ gap: 8 }}>
                <span className={`badge ${s.redistribution_approved ? "status-approved" : "status-pending"}`}>
                  {s.redistribution_approved ? "Redistribution approved" : "Redistribution not confirmed"}
                </span>
                {s.policies.map((p) => (
                  <span className="badge kind-badge" key={p.id}>
                    {p.kind_label}: {p.mode}{p.max_age_days ? ` · ${p.max_age_days}d` : ""}
                  </span>
                ))}
              </div>

              {canManage ? (
                <div className="actions-row">
                  {s.status === "paused" ? (
                    <form action={sourceStatusAction} className="inline-form">
                      <input type="hidden" name="code" value={s.code} />
                      <input type="hidden" name="status" value="active" />
                      <input type="hidden" name="returnTo" value="/admin/providers" />
                      <button type="submit" className="btn btn-soft btn-sm">Resume collection</button>
                    </form>
                  ) : (
                    <form action={sourceStatusAction} className="inline-form">
                      <input type="hidden" name="code" value={s.code} />
                      <input type="hidden" name="status" value="paused" />
                      <input type="hidden" name="returnTo" value="/admin/providers" />
                      <button type="submit" className="btn btn-ghost btn-sm">Pause collection</button>
                    </form>
                  )}
                  {s.redistribution_approved ? (
                    <form action={redistributionAction} className="inline-form">
                      <input type="hidden" name="code" value={s.code} />
                      <input type="hidden" name="approved" value="false" />
                      <input type="hidden" name="returnTo" value="/admin/providers" />
                      <button type="submit" className="btn btn-ghost btn-sm">Revoke redistribution approval</button>
                    </form>
                  ) : (
                    <form action={redistributionAction} className="inline-form">
                      <input type="hidden" name="code" value={s.code} />
                      <input type="hidden" name="approved" value="true" />
                      <input type="hidden" name="returnTo" value="/admin/providers" />
                      <button type="submit" className="btn btn-soft btn-sm">Confirm redistribution approved</button>
                    </form>
                  )}
                </div>
              ) : (
                <p className="tiny faint">Read-only role: only data admins and super admins can change source settings.</p>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="banner banner-info">
        <span>
          <strong>Secrets never live in the database.</strong> Provider credentials are read from the deployment
          environment (see <code>.env.example</code>). The e-Soko integration is intentionally disabled until an
          authorized API or feed is granted by MINAGRI.
        </span>
      </div>
    </>
  );
}
