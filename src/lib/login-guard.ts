/**
 * Brute-force protection for admin sign-in.
 *
 * Two independent gates are applied:
 *  1. This in-memory limiter (per process) blocks repeated failures for the
 *     same email and the same client IP with a sliding failure window and a
 *     lockout period. Combined keys make spraying across emails from one IP and
 *     targeting one email from many IPs both expensive.
 *  2. authenticateAdmin() persists failed_login_attempts / locked_until on
 *     admin_users, so lockouts survive restarts and span instances.
 *
 * Unknown emails are also counted here, without writing to the database.
 */

const MAX_FAILURES = 5;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;
const LOCKOUT_MS = 15 * 60 * 1000;

type AttemptState = {
  failures: number;
  windowStartedAt: number;
  lockedUntil: number;
};

type GuardGlobal = typeof globalThis & {
  __ingaboLoginAttempts?: Map<string, AttemptState>;
};

const g = globalThis as GuardGlobal;

function attempts(): Map<string, AttemptState> {
  if (!g.__ingaboLoginAttempts) g.__ingaboLoginAttempts = new Map();
  return g.__ingaboLoginAttempts;
}

export function normalizeLoginEmail(email: string): string {
  return email.trim().toLowerCase().slice(0, 254);
}

function keys(email: string, ip: string): string[] {
  const normalizedEmail = normalizeLoginEmail(email);
  const cleanIp = (ip || "anonymous").trim().slice(0, 64);
  return [`email:${normalizedEmail}`, `ip:${cleanIp}`];
}

export type LoginGuardCheck = { allowed: true } | { allowed: false; retryAfterSeconds: number };

export function checkLoginGuard(email: string, ip: string, now = Date.now()): LoginGuardCheck {
  const map = attempts();
  let retryAfterMs = 0;
  for (const key of keys(email, ip)) {
    const state = map.get(key);
    if (!state) continue;
    if (state.lockedUntil > now) {
      retryAfterMs = Math.max(retryAfterMs, state.lockedUntil - now);
    } else if (now - state.windowStartedAt > FAILURE_WINDOW_MS) {
      // Expired window with no active lockout — clean up.
      map.delete(key);
    }
  }
  if (retryAfterMs > 0) {
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
  }
  return { allowed: true };
}

export function recordLoginFailure(email: string, ip: string, now = Date.now()): void {
  const map = attempts();
  // Opportunistic sweep so the map cannot grow without bound.
  if (map.size > 5000) {
    for (const [key, state] of map) {
      if (state.lockedUntil <= now && now - state.windowStartedAt > FAILURE_WINDOW_MS) map.delete(key);
    }
  }
  for (const key of keys(email, ip)) {
    const existing = map.get(key);
    if (!existing || (now - existing.windowStartedAt > FAILURE_WINDOW_MS && existing.lockedUntil <= now)) {
      map.set(key, { failures: 1, windowStartedAt: now, lockedUntil: 0 });
      continue;
    }
    existing.failures += 1;
    if (existing.failures >= MAX_FAILURES && existing.lockedUntil <= now) {
      existing.lockedUntil = now + LOCKOUT_MS;
    }
  }
}

export function clearLoginFailures(email: string, ip: string): void {
  const map = attempts();
  for (const key of keys(email, ip)) map.delete(key);
}

/** Test helper only. */
export function resetLoginGuards(): void {
  attempts().clear();
}

export const LOGIN_GUARD_POLICY = {
  maxFailures: MAX_FAILURES,
  failureWindowMs: FAILURE_WINDOW_MS,
  lockoutMs: LOCKOUT_MS,
} as const;
