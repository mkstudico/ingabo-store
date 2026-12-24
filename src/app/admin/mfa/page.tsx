import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAdminPage } from "@/lib/auth";
import { getPendingMfaSecret } from "@/services/mfa-service";
import { beginMfaAction, confirmMfaAction, logoutAction } from "../actions";
import { Flash } from "@/components/admin/Flash";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Two-factor authentication",
  robots: { index: false, follow: false },
};

type SP = Promise<{ error?: string; notice?: string }>;

/**
 * Administrators without MFA confirm their password and enrol a TOTP app here
 * before any panel page or mutation is available to them.
 */
export default async function MfaPage({ searchParams }: { searchParams: SP }) {
  const ctx = await requireAdminPage({ allowUnenrolled: true });
  const sp = await searchParams;

  if (ctx.user.mfa_enabled) {
    return (
      <div className="container">
        <div className="login-wrap">
          <div className="login-card">
            <span className="eyebrow">Account security</span>
            <h1 style={{ marginTop: 10 }}>Two-factor authentication is active</h1>
            <p className="small muted" style={{ marginTop: 8 }}>
              {ctx.user.email} is protected with a time-based one-time code. Every new sign-in requires a code
              from your authenticator app.
            </p>
            <div className="actions-row" style={{ marginTop: 18 }}>
              <Link href="/admin" className="btn btn-primary">
                Continue to admin
              </Link>
              <form action={logoutAction}>
                <button type="submit" className="btn btn-ghost">
                  Sign out
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const pendingSecret = await getPendingMfaSecret(ctx).catch(() => null);

  return (
    <div className="container">
      <div className="login-wrap">
        <div className="login-card">
          <span className="eyebrow">Required · account security</span>
          <h1 style={{ marginTop: 10 }}>Set up two-factor authentication</h1>
          <p className="small muted" style={{ marginTop: 8 }}>
            Before you can review data or change settings, enrol an authenticator app. Ingabo Store requires a
            6-digit TOTP code in addition to your password at every sign-in.
          </p>
          <Flash searchParams={{ error: sp.error, notice: sp.notice }} />

          {!pendingSecret ? (
            <form action={beginMfaAction} style={{ marginTop: 18 }}>
              <input type="hidden" name="returnTo" value="/admin/mfa" />
              <div className="field">
                <label htmlFor="mfa-password">Confirm your password</label>
                <input
                  id="mfa-password"
                  name="password"
                  type="password"
                  className="input"
                  autoComplete="current-password"
                  required
                  maxLength={128}
                />
              </div>
              <button type="submit" className="btn btn-primary" style={{ width: "100%" }}>
                Generate setup key
              </button>
            </form>
          ) : (
            <>
              <div className="mfa-setup" style={{ marginTop: 18 }}>
                <h2 style={{ fontSize: 16 }}>1. Add this key to your authenticator app</h2>
                <p className="small muted">
                  In Google Authenticator, Microsoft Authenticator, 1Password or any TOTP app, choose “Enter a
                  setup key manually”. Use a 30-second, SHA-1, 6-digit account.
                </p>
                <div className="code-block mfa-secret" aria-label="Setup key">
                  {pendingSecret.replace(/(.{4})/g, "$1 ").trim()}
                </div>
                <p className="tiny muted">
                  Account: {ctx.user.email} · Issuer: Ingabo Store. Keep this key private; anyone with it can
                  generate sign-in codes.
                </p>
                <h2 style={{ fontSize: 16, marginTop: 18 }}>2. Enter the 6-digit code</h2>
                <form action={confirmMfaAction}>
                  <input type="hidden" name="returnTo" value="/admin/mfa" />
                  <div className="field">
                    <label htmlFor="mfa-code">Authentication code</label>
                    <input
                      id="mfa-code"
                      name="code"
                      type="text"
                      className="input"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      required
                      placeholder="000000"
                    />
                  </div>
                  <button type="submit" className="btn btn-primary" style={{ width: "100%" }}>
                    Enable two-factor authentication
                  </button>
                </form>
              </div>
            </>
          )}

          <div className="actions-row" style={{ marginTop: 18 }}>
            <form action={logoutAction}>
              <button type="submit" className="btn btn-ghost btn-sm">
                Sign out
              </button>
            </form>
            <Link href="/" className="small">
              ← Back to public site
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

