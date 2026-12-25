import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSql, isDatabaseConfigured } from "./db";
import { getSupabaseAnonKey, getSupabaseUrl } from "./env";
import { verifyPassword } from "./password";
import { decryptMfaSecret, verifyTotp } from "./totp";

export type AdminRole = "super_admin" | "data_admin" | "viewer";

export type AdminSession = {
  sub: string;
  email: string;
  name: string | null;
  role: AdminRole;
  iat: number;
  exp: number;
};

export type AdminUser = {
  id: string;
  email: string;
  full_name: string | null;
  role: AdminRole;
  active: boolean;
  password_hash: string | null;
  mfa_enabled: boolean;
  mfa_secret: string | null;
  mfa_last_used_step: string | number | null;
  failed_login_attempts: number;
  locked_until: string | Date | null;
};

export const DB_LOGIN_MAX_FAILURES = 5;
export const DB_LOGIN_LOCK_MINUTES = 15;

export const SESSION_COOKIE = "ingabo_admin_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 8; // 8 hours

export const ROLE_PERMISSIONS: Record<AdminRole, readonly string[]> = {
  super_admin: [
    "dashboard:read",
    "observations:read",
    "review:decide",
    "sync:trigger",
    "sources:read",
    "sources:manage",
    "catalogue:write",
    "admins:manage",
    "audit:read",
  ],
  data_admin: [
    "dashboard:read",
    "observations:read",
    "review:decide",
    "sync:trigger",
    "sources:read",
    "sources:manage",
    "catalogue:write",
    "audit:read",
  ],
  viewer: ["dashboard:read", "observations:read", "sources:read", "audit:read"],
};

export function can(role: AdminRole, permission: string): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

function signingSecret(): string | null {
  const value = process.env.ADMIN_SESSION_SECRET?.trim();
  if (!value || value.length < 16) return null;
  return value;
}

function b64urlJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

export function createSessionToken(
  user: { id: string; email: string; name?: string | null; role: AdminRole },
  nowSeconds: number = Math.floor(Date.now() / 1000),
): { token: string; session: AdminSession } {
  const secret = signingSecret();
  if (!secret) {
    throw new Error("ADMIN_SESSION_SECRET must be set (at least 16 characters) before admin login.");
  }
  const session: AdminSession = {
    sub: user.id,
    email: user.email,
    name: user.name ?? null,
    role: user.role,
    iat: nowSeconds,
    exp: nowSeconds + SESSION_TTL_SECONDS,
  };
  const payload = b64urlJson(session);
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return { token: `${payload}.${signature}`, session };
}

export function verifySessionToken(
  token: string | undefined | null,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): AdminSession | null {
  if (!token) return null;
  const secret = signingSecret();
  if (!secret) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const providedSig = token.slice(dot + 1);
  const expectedSig = createHmac("sha256", secret).update(payload).digest("base64url");
  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as AdminSession;
    if (!session || typeof session.sub !== "string" || typeof session.exp !== "number") return null;
    if (session.exp <= nowSeconds) return null;
    if (!["super_admin", "data_admin", "viewer"].includes(session.role)) return null;
    return session;
  } catch {
    return null;
  }
}

export const SESSION_MAX_AGE = SESSION_TTL_SECONDS;

/** Reads the signed session cookie (server components, actions, route handlers). */
export async function getAdminSession(): Promise<AdminSession | null> {
  try {
    const store = await cookies();
    return verifySessionToken(store.get(SESSION_COOKIE)?.value);
  } catch {
    return null;
  }
}

const ADMIN_COLUMNS = `
  id, email, full_name, role::text AS role, active, password_hash,
  mfa_enabled, mfa_secret, mfa_last_used_step, failed_login_attempts, locked_until
`;

export async function findAdminByEmail(email: string): Promise<AdminUser | null> {
  if (!isDatabaseConfigured()) return null;
  const sql = getSql();
  const rows = await sql<AdminUser[]>`
    SELECT ${sql.unsafe(ADMIN_COLUMNS)}
    FROM admin_users WHERE lower(email) = lower(${email}) LIMIT 1
  `;
  return rows[0] ?? null;
}

export async function findAdminById(id: string): Promise<AdminUser | null> {
  if (!isDatabaseConfigured()) return null;
  const sql = getSql();
  const rows = await sql<AdminUser[]>`
    SELECT ${sql.unsafe(ADMIN_COLUMNS)}
    FROM admin_users WHERE id = ${id}::uuid LIMIT 1
  `;
  return rows[0] ?? null;
}

/** Persists a failed credential / MFA attempt and locks the account after N failures. */
async function recordDbLoginFailure(adminId: string): Promise<void> {
  try {
    const sql = getSql();
    await sql`
      UPDATE admin_users SET
        failed_login_attempts = CASE
          WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1
          ELSE failed_login_attempts + 1
        END,
        locked_until = CASE
          WHEN (CASE WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1 ELSE failed_login_attempts + 1 END) >= ${DB_LOGIN_MAX_FAILURES}
            THEN now() + (${DB_LOGIN_LOCK_MINUTES} * interval '1 minute')
          WHEN locked_until IS NOT NULL AND locked_until <= now() THEN NULL
          ELSE locked_until
        END,
        updated_at = now()
      WHERE id = ${adminId}::uuid
    `;
  } catch (error) {
    console.error("Failed to persist login failure:", error instanceof Error ? error.message : error);
  }
}

async function clearDbLoginFailures(adminId: string): Promise<void> {
  try {
    const sql = getSql();
    await sql`
      UPDATE admin_users SET failed_login_attempts = 0, locked_until = NULL, updated_at = now()
      WHERE id = ${adminId}::uuid
    `;
  } catch (error) {
    console.error("Failed to clear login failures:", error instanceof Error ? error.message : error);
  }
}

function isDbLocked(admin: AdminUser, now: Date): boolean {
  if (!admin.locked_until) return false;
  const until = admin.locked_until instanceof Date ? admin.locked_until : new Date(admin.locked_until);
  return !Number.isNaN(until.getTime()) && until.getTime() > now.getTime();
}

/**
 * Verifies admin credentials:
 *  - Accounts linked to Supabase Auth (no local password hash): verified through the
 *    Supabase Auth password grant using the public anon key, and the Supabase user id
 *    must equal the admin_users.id.
 *  - Bootstrap accounts created with `npm run create-admin -- --password`: verified
 *    against the local scrypt hash.
 */
export async function authenticateAdmin(
  email: string,
  password: string,
  totpCode?: string,
): Promise<{ ok: true; user: AdminUser } | { ok: false; reason: string }> {
  if (!email.trim() || !password) return { ok: false, reason: "Email and password are required." };
  let admin: AdminUser | null = null;
  try {
    admin = await findAdminByEmail(email.trim());
  } catch {
    return { ok: false, reason: "Database is unavailable. Try again shortly." };
  }
  if (!admin || !admin.active) return { ok: false, reason: "Invalid email or password." };
  if (isDbLocked(admin, new Date())) {
    return { ok: false, reason: "Too many failed sign-in attempts. Try again in 15 minutes." };
  }

  const supabaseUrl = getSupabaseUrl();
  const supabaseAnonKey = getSupabaseAnonKey();
  let credentialsValid = false;

  // Supabase Auth account path.
  if (!admin.password_hash && supabaseUrl && supabaseAnonKey) {
    try {
      const response = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
        method: "POST",
        headers: {
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${supabaseAnonKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ email: admin.email, password }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        await recordDbLoginFailure(admin.id);
        return { ok: false, reason: "Invalid email or password." };
      }
      const data = (await response.json()) as { user?: { id?: string } };
      if (!data.user?.id || data.user.id !== admin.id) {
        await recordDbLoginFailure(admin.id);
        return { ok: false, reason: "Invalid email or password." };
      }
      credentialsValid = true;
    } catch {
      return { ok: false, reason: "Supabase Auth is unavailable. Try again shortly." };
    }
  } else if (admin.password_hash && verifyPassword(password, admin.password_hash)) {
    credentialsValid = true;
  }

  if (!credentialsValid) {
    await recordDbLoginFailure(admin.id);
    return { ok: false, reason: "Invalid email or password." };
  }

  // Second factor: required for every administrator once enrolled.
  if (admin.mfa_enabled) {
    const code = (totpCode ?? "").trim();
    if (!code) {
      return { ok: false, reason: "Enter the 6-digit code from your authenticator app." };
    }
    const secret = decryptMfaSecret(admin.mfa_secret);
    if (!secret) {
      await recordDbLoginFailure(admin.id);
      return { ok: false, reason: "Invalid authentication code." };
    }
    const verified = verifyTotp(secret, code);
    if (!verified.ok) {
      await recordDbLoginFailure(admin.id);
      return { ok: false, reason: "Invalid authentication code." };
    }
    const lastStep = admin.mfa_last_used_step === null ? null : Number(admin.mfa_last_used_step);
    if (lastStep !== null && Number.isFinite(lastStep) && verified.step <= lastStep) {
      await recordDbLoginFailure(admin.id);
      return { ok: false, reason: "This authentication code has already been used. Wait for the next code." };
    }
    try {
      const sql = getSql();
      await sql`
        UPDATE admin_users
        SET mfa_last_used_step = ${verified.step}, failed_login_attempts = 0, locked_until = NULL, updated_at = now()
        WHERE id = ${admin.id}::uuid
      `;
    } catch {
      return { ok: false, reason: "Sign-in could not be completed. Try again shortly." };
    }
  } else {
    await clearDbLoginFailures(admin.id);
  }

  return { ok: true, user: admin };
}

export type AdminContext = {
  session: AdminSession;
  user: AdminUser;
};

export type AdminGuardResult = { ok: true; ctx: AdminContext } | { ok: false; error: string };

/** Server-side action guard: verifies token, reloads the admin user, checks active + permission. */
export async function requirePermission(permission: string): Promise<AdminGuardResult> {
  const session = await getAdminSession();
  if (!session) return { ok: false, error: "You must sign in to perform this action." };
  const user = await findAdminById(session.sub).catch(() => null);
  if (!user || !user.active) return { ok: false, error: "Your admin account is not active." };
  if (permission === "mfa:enroll") {
    return { ok: true, ctx: { session, user } };
  }
  if (!user.mfa_enabled) {
    return { ok: false, error: "Two-factor authentication enrollment is required before continuing." };
  }
  if (!can(user.role, permission)) {
    return { ok: false, error: `Your role (${user.role}) is not allowed to perform this action.` };
  }
  return { ok: true, ctx: { session, user } };
}

/** Page guard: redirects unauthenticated visitors to login and unenrolled admins to MFA setup. */
export async function requireAdminPage(opts: { allowUnenrolled?: boolean } = {}): Promise<AdminContext> {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  const user = await findAdminById(session.sub).catch(() => null);
  if (!user || !user.active) redirect("/admin/login?error=session");
  if (!user.mfa_enabled && !opts.allowUnenrolled) redirect("/admin/mfa");
  return { session, user };
}

export async function writeAuditLog(
  ctx: AdminContext,
  entry: {
    action: string;
    targetType: string;
    targetId?: string | null;
    details?: Record<string, unknown>;
  },
): Promise<void> {
  try {
    const sql = getSql();
    await sql`
      INSERT INTO admin_audit_log (admin_user_id, admin_email, action, target_type, target_id, details)
      VALUES (${ctx.user.id}::uuid, ${ctx.user.email}, ${entry.action}, ${entry.targetType},
              ${entry.targetId ?? null}::uuid, ${sql.json((entry.details ?? {}) as Parameters<typeof sql.json>[0])})
    `;
  } catch (error) {
    console.error("Failed to write audit log:", error instanceof Error ? error.message : error);
  }
}
