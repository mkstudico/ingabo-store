import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { loginAction } from "../actions";
import { getAdminSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin sign in",
  robots: { index: false, follow: false },
};

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const sp = await searchParams;
  const session = await getAdminSession();
  if (session) redirect("/admin");

  return (
    <div className="container">
      <div className="login-wrap">
        <div className="login-card">
          <span className="eyebrow">Ingabo Store · restricted</span>
          <h1 style={{ marginTop: 10 }}>Admin sign in</h1>
          <p className="small muted" style={{ marginTop: 6 }}>
            Sign in with your Ingabo Store administrator account. Access is role-based and every review action is
            recorded in the audit log.
          </p>

          {sp.error ? (
            <div className="banner banner-error" role="alert" style={{ marginTop: 16, marginBottom: 0 }}>
              <span>{sp.error}</span>
            </div>
          ) : null}
          {sp.notice ? (
            <div className="banner banner-success" role="status" style={{ marginTop: 16, marginBottom: 0 }}>
              <span>{sp.notice}</span>
            </div>
          ) : null}

          <form action={loginAction} method="post">
            <div className="field">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                name="email"
                type="email"
                className="input"
                autoComplete="username"
                required
                maxLength={254}
                placeholder="admin@example.com"
                defaultValue=""
              />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                name="password"
                type="password"
                className="input"
                autoComplete="current-password"
                required
                maxLength={128}
              />
            </div>
            <div className="field">
              <label htmlFor="totp">Authentication code (if MFA is enabled)</label>
              <input
                id="totp"
                name="totp"
                type="text"
                className="input"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                placeholder="000000"
              />
            </div>
            <button type="submit" className="btn btn-primary" style={{ width: "100%", marginTop: 4 }}>
              Sign in
            </button>
          </form>

          <p className="login-note">
            Repeated failed attempts are rate-limited and temporarily lock the account. All administrator
            accounts must enrol two-factor authentication before reviewing data.
          </p>

          <p className="login-note">
            Accounts verified by Supabase Auth must be linked to a row in <code>admin_users</code> with the same
            user UUID. Local bootstrap accounts can be created with <code>npm run create-admin</code>.
          </p>
          <p className="login-note">
            <Link href="/">← Back to public site</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
