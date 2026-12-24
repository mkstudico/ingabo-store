import { getSql } from "@/lib/db";
import { writeAuditLog, type AdminContext } from "@/lib/auth";
import { verifyTotp, generateTotpSecret, buildOtpauthUri, encryptMfaSecret, decryptMfaSecret } from "@/lib/totp";

export type MfaStartResult =
  | { ok: true; secret: string; otpauthUri: string }
  | { ok: false; error: string };

/**
 * Begins (or resumes) TOTP enrollment for the signed-in administrator. The
 * generated secret is stored encrypted with mfa_enabled = FALSE until the
 * administrator proves possession by entering a valid code.
 */
export async function startMfaEnrollment(ctx: AdminContext): Promise<MfaStartResult> {
  const sql = getSql();
  try {
    if (ctx.user.mfa_enabled) {
      return { ok: false, error: "Two-factor authentication is already enabled." };
    }
    const secret = generateTotpSecret();
    const encrypted = encryptMfaSecret(secret);
    await sql`
      UPDATE admin_users SET mfa_secret = ${encrypted}, mfa_last_used_step = NULL, updated_at = now()
      WHERE id = ${ctx.user.id}::uuid AND mfa_enabled = FALSE
    `;
    return { ok: true, secret, otpauthUri: buildOtpauthUri({ secret, email: ctx.user.email }) };
  } catch (error) {
    console.error("MFA enrollment start failed:", error instanceof Error ? error.message : error);
    return { ok: false, error: "Could not start two-factor enrollment. Check server configuration." };
  }
}

export type MfaConfirmResult = { ok: true } | { ok: false; error: string };

export async function confirmMfaEnrollment(ctx: AdminContext, code: string): Promise<MfaConfirmResult> {
  const sql = getSql();
  const rows = await sql<{ mfa_secret: string | null; mfa_enabled: boolean }[]>`
    SELECT mfa_secret, mfa_enabled FROM admin_users WHERE id = ${ctx.user.id}::uuid LIMIT 1
  `;
  const row = rows[0];
  if (!row) return { ok: false, error: "Admin account not found." };
  if (row.mfa_enabled) return { ok: false, error: "Two-factor authentication is already enabled." };
  const secret = decryptMfaSecret(row.mfa_secret);
  if (!secret) return { ok: false, error: "No enrollment key found. Generate a new key first." };
  const verified = verifyTotp(secret, code);
  if (!verified.ok) return { ok: false, error: "Invalid authentication code. Check your device clock and try again." };
  await sql`
    UPDATE admin_users
    SET mfa_enabled = TRUE, mfa_last_used_step = ${verified.step}, updated_at = now()
    WHERE id = ${ctx.user.id}::uuid
  `;
  await writeAuditLog(ctx, { action: "mfa.enable", targetType: "admin_user", targetId: ctx.user.id });
  return { ok: true };
}

/** Reads the pending enrollment secret (if any) for display during setup. */
export async function getPendingMfaSecret(ctx: AdminContext): Promise<string | null> {
  const sql = getSql();
  const rows = await sql<{ mfa_secret: string | null; mfa_enabled: boolean }[]>`
    SELECT mfa_secret, mfa_enabled FROM admin_users WHERE id = ${ctx.user.id}::uuid LIMIT 1
  `;
  const row = rows[0];
  if (!row || row.mfa_enabled) return null;
  return decryptMfaSecret(row.mfa_secret);
}

/** Super-admin recovery: clears a locked-out administrator's MFA so they can re-enroll. */
export async function resetAdminMfa(ctx: AdminContext, targetId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const sql = getSql();
  if (targetId === ctx.user.id) {
    return { ok: false, error: "You cannot reset your own MFA from here." };
  }
  const updated = await sql<{ id: string }[]>`
    UPDATE admin_users
    SET mfa_enabled = FALSE, mfa_secret = NULL, mfa_last_used_step = NULL,
        failed_login_attempts = 0, locked_until = NULL, updated_at = now()
    WHERE id = ${targetId}::uuid
    RETURNING id
  `;
  if (!updated[0]) return { ok: false, error: "Admin user not found." };
  await writeAuditLog(ctx, { action: "mfa.reset", targetType: "admin_user", targetId });
  return { ok: true };
}
