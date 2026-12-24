import Link from "next/link";
import type { Metadata } from "next";
import { listQuarantine } from "@/services/admin-service";
import { requireAdminPage, can } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { Flash } from "@/components/admin/Flash";
import { resolveQuarantineAction } from "@/app/admin/actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Quarantine" };

type SP = Promise<Record<string, string | string[] | undefined>>;

type Issue = { code?: string; message?: string };

function issuesOf(value: unknown): Issue[] {
  if (!value || typeof value !== "object") return [];
  const errors = (value as { errors?: unknown }).errors;
  return Array.isArray(errors) ? (errors as Issue[]) : [];
}

export default async function AdminQuarantinePage({ searchParams }: { searchParams: SP }) {
  const ctx = await requireAdminPage();
  const sp = await searchParams;
  const status = typeof sp.status === "string" && ["open", "resolved", "dismissed", "all"].includes(sp.status) ? sp.status : "open";
  const notice = typeof sp.notice === "string" ? sp.notice : undefined;
  const error = typeof sp.error === "string" ? sp.error : undefined;
  const canDecide = can(ctx.user.role, "review:decide");

  let items;
  try {
    items = await listQuarantine(status);
  } catch (e) {
    console.error("Admin page load failed:", e);
    return (
      <div className="banner banner-error" role="alert">
        <span>Could not load quarantine. The data store could not be reached; check server logs and try again.</span>
      </div>
    );
  }

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Quarantine</h1>
          <p>
            Provider records that failed schema or business validation, kept with their raw payload and exact
            rejection reasons. Nothing here is published.
          </p>
        </div>
      </div>

      <Flash searchParams={{ notice, error }} />

      <div className="row">
        {["open", "resolved", "dismissed", "all"].map((s) => (
          <Link
            key={s}
            href={`/admin/quarantine?status=${s}`}
            className={`btn btn-sm ${status === s ? "btn-primary" : "btn-ghost"}`}
          >
            {s.charAt(0).toUpperCase() + s.slice(1)}
          </Link>
        ))}
      </div>

      {items.length === 0 ? (
        <div className="empty-state">
          <h3>No {status === "all" ? "" : status} quarantined records</h3>
          <p>Records land here when a payload cannot be validated. Invalid data is never silently dropped.</p>
        </div>
      ) : (
        <div className="stack">
          {items.map((item) => {
            const issues = issuesOf(item.validation_errors);
            return (
              <div className="card" key={item.id}>
                <div className="card-head">
                  <div>
                    <h2 style={{ fontSize: "0.98rem" }}>{item.source_name}</h2>
                    <div className="mono tiny faint">{item.external_id ?? "no external id"}</div>
                  </div>
                  <div className="row">
                    <span className={`badge status-${item.status === "open" ? "pending" : "approved"}`}>{item.status}</span>
                    {canDecide && item.status === "open" ? (
                      <>
                        <form action={resolveQuarantineAction} className="inline-form">
                          <input type="hidden" name="id" value={item.id} />
                          <input type="hidden" name="resolution" value="resolved" />
                          <input type="hidden" name="returnTo" value={`/admin/quarantine?status=${status}`} />
                          <button type="submit" className="btn btn-soft btn-xs">
                            Mark resolved
                          </button>
                        </form>
                        <form action={resolveQuarantineAction} className="inline-form">
                          <input type="hidden" name="id" value={item.id} />
                          <input type="hidden" name="resolution" value="dismissed" />
                          <input type="hidden" name="returnTo" value={`/admin/quarantine?status=${status}`} />
                          <button type="submit" className="btn btn-ghost btn-xs">
                            Dismiss
                          </button>
                        </form>
                      </>
                    ) : null}
                  </div>
                </div>
                <div className="card-body stack">
                  <div className="tiny faint">Quarantined {formatDateTime(item.created_at)}{item.resolved_at ? ` · closed ${formatDateTime(item.resolved_at)}` : ""}</div>
                  <div className="stack" style={{ gap: 6 }}>
                    {issues.length === 0 ? (
                      <span className="small muted">No structured issues recorded.</span>
                    ) : (
                      issues.map((issue, i) => (
                        <div key={i} className="row" style={{ alignItems: "flex-start", gap: 8 }}>
                          <span className="badge status-rejected nowrap">{(issue.code ?? "invalid").replace(/_/g, " ")}</span>
                          <span className="small" style={{ flex: 1, minWidth: 200 }}>{issue.message}</span>
                        </div>
                      ))
                    )}
                  </div>
                  <details className="disclosure">
                    <summary>Raw payload</summary>
                    <pre>{JSON.stringify(item.raw_payload, null, 2)}</pre>
                  </details>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
