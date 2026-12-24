import { beforeEach, describe, expect, it } from "vitest";
import {
  LOGIN_GUARD_POLICY,
  checkLoginGuard,
  clearLoginFailures,
  normalizeLoginEmail,
  recordLoginFailure,
  resetLoginGuards,
} from "@/lib/login-guard";

describe("admin login brute-force guard", () => {
  beforeEach(() => resetLoginGuards());

  it("normalizes emails", () => {
    expect(normalizeLoginEmail("  Admin@Example.COM ")).toBe("admin@example.com");
  });

  it("allows attempts before the failure threshold", () => {
    const now = 1_000_000;
    for (let i = 0; i < LOGIN_GUARD_POLICY.maxFailures - 1; i++) {
      recordLoginFailure("admin@example.com", "1.2.3.4", now);
      expect(checkLoginGuard("admin@example.com", "1.2.3.4", now).allowed).toBe(true);
    }
  });

  it("locks the account key after threshold and unlocks after lockout", () => {
    const now = 1_000_000;
    for (let i = 0; i < LOGIN_GUARD_POLICY.maxFailures; i++) {
      recordLoginFailure("admin@example.com", "1.2.3.4", now + i);
    }
    const blocked = checkLoginGuard("admin@example.com", "9.9.9.9", now + 10);
    expect(blocked.allowed).toBe(false);
    if (!blocked.allowed) expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    const lockedIp = checkLoginGuard("other@example.com", "1.2.3.4", now + 10);
    expect(lockedIp.allowed).toBe(false);

    // After lockout expires, attempts are allowed again.
    expect(checkLoginGuard("admin@example.com", "1.2.3.4", now + LOGIN_GUARD_POLICY.lockoutMs + 60_000).allowed).toBe(true);
  });

  it("clears failures after a successful sign-in", () => {
    const now = 1_000_000;
    for (let i = 0; i < LOGIN_GUARD_POLICY.maxFailures; i++) recordLoginFailure("a@b.co", "1.1.1.1", now + i);
    expect(checkLoginGuard("a@b.co", "1.1.1.1", now + 20).allowed).toBe(false);
    clearLoginFailures("a@b.co", "1.1.1.1");
    expect(checkLoginGuard("a@b.co", "1.1.1.1", now + 20).allowed).toBe(true);
  });
});
