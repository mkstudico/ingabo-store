import type { Metadata } from "next";
import { listAdminUsers } from "@/services/admin-service";
import { requireAdminPage, can } from "@/lib/auth";
import { ADMIN_ROLE_LABELS } from "@/lib/constants";
import { formatDateTime } from "@/lib/format";
import { Flash } from "@/components/admin/Flash";
import { deleteUserAction, resetUserMfaAction, upsertUserAction } from "@/app/admin/actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Admin users" };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function AdminUsersPage({ searchParams }: { searchParams: SP }) {
  const ctx = await requireAdminPage();
  const sp = await searchParams;
  const notice = typeof sp.notice === "string" ? sp.notice : undefined;
  const error = typeof sp.error === "string" ? sp.error : undefined;

  if (!can(ctx.user.role, "admins:manage")) {
    return (
      <>
        <div className="admin-head">
          <div>
            <h1>Admin users</h1>
          </div>
        </div>
        <div className="banner banner-info">
          <span>Only super admins can manage admin users. Your role is {ADMIN_ROLE_LABELS[ctx.user.role] ?? ctx.user.role}.</span>
        </div>
      </>
    );
  }

  let users;
  try {
    users = await listAdminUsers();
  } catch (e) {
    console.error("Admin users load failed:", e instanceof Error ? e.message : "database error");
    return (
      <div className="banner banner-error" role="alert">
        <span>Could not load admin users. Check the database connection and try again.</span>
      </div>
    );
  }

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Admin users</h1>
          <p>
            Role-based access is enforced server-side on every page and action. <strong>Viewer</strong> can read
            everything; <strong>Data admin</strong> can review observations, run syncs and manage sources/catalogue;
            <strong> Super admin</strong> can also manage these accounts.
          </p>
        </div>
      </div>

      <Flash searchParams={{ notice, error }} />

      <div className="card">
        <div className="card-head">
          <h2>Create an admin user</h2>
        </div>
        <div className="card-body">
          <form action={upsertUserAction} className="stack">
            <input type="hidden" name="returnTo" value="/admin/users" />
            <div className="grid-4">
              <div className="field">
                <label htmlFor="u-email">Email</label>
                <input id="u-email" name="email" type="email" className="input" required placeholder="person@example.com" />
              </div>
              <div className="field">
                <label htmlFor="u-name">Full name</label>
                <input id="u-name" name="fullName" className="input" placeholder="Optional" />
              </div>
              <div className="field">
                <label htmlFor="u-role">Role</label>
                <select id="u-role" name="role" className="select" defaultValue="viewer">
                  <option value="viewer">Viewer</option>
                  <option value="data_admin">Data admin</option>
                  <option value="super_admin">Super admin</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="u-pass">Local password (optional)</label>
                <input id="u-pass" name="password" type="password" className="input" minLength={12} maxLength={128} autoComplete="new-password" placeholder="Min 12 chars, mixed case, number, symbol" />
              </div>
            </div>
            <input type="hidden" name="active" value="true" />
            <div className="spread">
              <span className="tiny faint">
                For a Supabase Auth account, create the user in Supabase first and insert a matching row with the same
                UUID (or use <code>npm run create-admin -- --id &lt;uuid&gt;</code>). Leave the password blank here.
              </span>
              <button type="submit" className="btn btn-primary btn-sm">
                Create user
              </button>
            </div>
          </form>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h2>Administrators ({users.length})</h2>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table className="data admin-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Role</th>
                <th>Sign-in method</th>
                <th>MFA</th>
                <th>Active</th>
                <th>Created</th>
                <th>Edit</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div className="cell-main">{u.full_name ?? u.email}</div>
                    <div className="cell-sub">{u.email}</div>
                    <div className="cell-sub mono">{u.id}</div>
                  </td>
                  <td>
                    <span className="badge kind-badge">{ADMIN_ROLE_LABELS[u.role] ?? u.role}</span>
                  </td>
                  <td className="tiny">{u.password_hash ? "Local password" : "Supabase Auth"}</td>
                  <td>
                    <span className={`badge ${u.mfa_enabled ? "status-approved" : "status-pending"}`}>
                      {u.mfa_enabled ? "Enrolled" : "Pending"}
                    </span>
                    {u.locked_until && new Date(u.locked_until).getTime() > Date.now() ? (
                      <div className="cell-sub">Locked</div>
                    ) : null}
                  </td>
                  <td>
                    <span className={`badge ${u.active ? "status-approved" : "status-paused"}`}>{u.active ? "Active" : "Inactive"}</span>
                  </td>
                  <td className="num tiny">{formatDateTime(u.created_at)}</td>
                  <td>
                    <details className="disclosure">
                      <summary>Edit</summary>
                      <form action={upsertUserAction} className="stack" style={{ marginTop: 8, minWidth: 230 }}>
                        <input type="hidden" name="id" value={u.id} />
                        <input type="hidden" name="returnTo" value="/admin/users" />
                        <div className="field">
                          <label htmlFor={`e-name-${u.id}`}>Full name</label>
                          <input id={`e-name-${u.id}`} name="fullName" className="input" defaultValue={u.full_name ?? ""} />
                        </div>
                        <div className="field">
                          <label htmlFor={`e-email-${u.id}`}>Email</label>
                          <input id={`e-email-${u.id}`} name="email" type="email" className="input" required defaultValue={u.email} />
                        </div>
                        <div className="field">
                          <label htmlFor={`e-role-${u.id}`}>Role</label>
                          <select id={`e-role-${u.id}`} name="role" className="select" defaultValue={u.role}>
                            <option value="viewer">Viewer</option>
                            <option value="data_admin">Data admin</option>
                            <option value="super_admin">Super admin</option>
                          </select>
                        </div>
                        <div className="field">
                          <label htmlFor={`e-active-${u.id}`}>Active</label>
                          <select id={`e-active-${u.id}`} name="active" className="select" defaultValue={u.active ? "true" : "false"}>
                            <option value="true">Active</option>
                            <option value="false">Inactive</option>
                          </select>
                        </div>
                        <div className="field">
                          <label htmlFor={`e-pass-${u.id}`}>Reset local password (optional)</label>
                          <input id={`e-pass-${u.id}`} name="password" type="password" className="input" minLength={12} maxLength={128} autoComplete="new-password" placeholder="Leave blank to keep current" />
                        </div>
                        <p className="tiny muted">Setting a new password resets MFA enrollment and unlocks the account.</p>
                        <button type="submit" className="btn btn-primary btn-xs">
                          Save changes
                        </button>
                      </form>
                      {u.mfa_enabled && u.id !== ctx.user.id ? (
                        <form action={resetUserMfaAction} style={{ marginTop: 10 }}>
                          <input type="hidden" name="id" value={u.id} />
                          <input type="hidden" name="returnTo" value="/admin/users" />
                          <button type="submit" className="btn btn-ghost btn-xs">
                            Reset MFA
                          </button>
                        </form>
                      ) : null}
                    </details>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {users.length > 1 ? (
        <div className="card">
          <div className="card-head">
            <h2>Danger zone</h2>
          </div>
          <div className="card-body">
            <div className="stack">
              {users
                .filter((u) => u.id !== ctx.user.id)
                .map((u) => (
                  <form action={deleteUserAction} key={u.id} className="spread">
                    <input type="hidden" name="id" value={u.id} />
                    <input type="hidden" name="returnTo" value="/admin/users" />
                    <span className="small">
                      Delete <strong>{u.email}</strong> ({ADMIN_ROLE_LABELS[u.role] ?? u.role})
                    </span>
                    <button type="submit" className="btn btn-danger btn-xs">
                      Delete account
                    </button>
                  </form>
                ))}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
