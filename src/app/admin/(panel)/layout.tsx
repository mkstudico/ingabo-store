import Link from "next/link";
import type { Metadata } from "next";
import { logoutAction } from "../actions";
import { getSql } from "@/lib/db";
import { requireAdminPage } from "@/lib/auth";
import { ADMIN_ROLE_LABELS } from "@/lib/constants";
import { AdminNav } from "@/components/admin/AdminNav";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin",
  robots: { index: false, follow: false },
};

async function counts(): Promise<{ pending: number; quarantine: number }> {
  try {
    const sql = getSql();
    const rows = await sql<{ pending: number; quarantine: number }[]>`
      SELECT
        (SELECT count(*)::int FROM price_observations WHERE review_status IN ('pending', 'needs_review')) AS pending,
        (SELECT count(*)::int FROM quarantined_records WHERE status = 'open') AS quarantine
    `;
    return rows[0] ?? { pending: 0, quarantine: 0 };
  } catch {
    return { pending: 0, quarantine: 0 };
  }
}

export default async function AdminPanelLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireAdminPage();
  const c = await counts();
  const role = ctx.user.role;

  const items = [
    {
      group: "Overview",
      links: [
        { href: "/admin", label: "Dashboard", exact: true },
        { href: "/admin/observations", label: "Observations", count: c.pending },
        { href: "/admin/quarantine", label: "Quarantine", count: c.quarantine },
        { href: "/admin/documents", label: "Source documents" },
      ],
    },
    {
      group: "Collection",
      links: [
        { href: "/admin/providers", label: "Providers & sources" },
        { href: "/admin/syncs", label: "Sync runs" },
        { href: "/admin/freshness", label: "Freshness policies" },
      ],
    },
    {
      group: "Reference data",
      links: [
        { href: "/admin/catalogue", label: "Products & aliases" },
        { href: "/admin/markets", label: "Markets" },
      ],
    },
    {
      group: "Governance",
      links: [
        { href: "/admin/users", label: "Admin users" },
        { href: "/admin/audit", label: "Audit log" },
      ],
    },
  ];

  return (
    <div className="container">
      <div className="admin-shell">
        <aside className="admin-side">
          <div className="admin-who">
            <strong>{ctx.user.full_name || ctx.user.email}</strong>
            <span>{ctx.user.email}</span>
            <span className="badge kind-badge" style={{ marginTop: 6 }}>
              {ADMIN_ROLE_LABELS[role] ?? role}
            </span>
          </div>
          <AdminNav items={items} />
          <div className="admin-side-foot">
            <form action={logoutAction}>
              <button type="submit" className="btn btn-ghost btn-sm">
                Sign out
              </button>
            </form>
            <Link href="/" className="tiny" style={{ display: "block", marginTop: 8, textAlign: "center" }}>
              View public site ↗
            </Link>
          </div>
        </aside>
        <div className="admin-main">{children}</div>
      </div>
    </div>
  );
}
