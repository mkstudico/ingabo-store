import type { Metadata } from "next";
import { listAuditLog } from "@/services/admin-service";
import { requireAdminPage, can } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Audit log" };

export default async function AdminAuditPage() {
  const ctx = await requireAdminPage();
  if (!can(ctx.user.role, "audit:read")) {
    return (
      <div className="banner banner-info">
        <span>Your role does not have access to the audit log.</span>
      </div>
    );
  }
  let entries;
  try {
    entries = await listAuditLog(150);
  } catch (e) {
    console.error("Admin page load failed:", e);
    return (
      <div className="banner banner-error" role="alert">
        <span>Could not load audit log. The data store could not be reached; check server logs and try again.</span>
      </div>
    );
  }
  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Audit log</h1>
          <p>
            Every review decision, edit, sync trigger, source change and account change is recorded with the acting
            administrator and a timestamp. Entries are append-only from the application.
          </p>
        </div>
      </div>

      <div className="card">
        <div style={{ overflowX: "auto" }}>
          <table className="data admin-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Target</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {entries.length === 0 ? (
                <tr>
                  <td colSpan={5} className="muted">
                    No administrative actions have been recorded yet.
                  </td>
                </tr>
              ) : (
                entries.map((e) => (
                  <tr key={e.id}>
                    <td className="num nowrap tiny">{formatDateTime(e.created_at)}</td>
                    <td className="small">{e.admin_email ?? "—"}</td>
                    <td>
                      <span className="badge kind-badge mono">{e.action}</span>
                    </td>
                    <td className="mono tiny">
                      {e.target_type}
                      {e.target_id ? ` · ${e.target_id}` : ""}
                    </td>
                    <td className="small" style={{ maxWidth: 420 }}>
                      {Object.keys(e.details).length > 0 ? (
                        <code className="tiny" style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                          {JSON.stringify(e.details)}
                        </code>
                      ) : (
                        <span className="faint">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
