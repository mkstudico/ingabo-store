import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 64;

/** scrypt password hash for local bootstrap admin accounts (never plain text). */
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const derived = scryptSync(password, salt, KEYLEN, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString("hex")}$${derived.toString("hex")}`;
}

export type PasswordCheck = { ok: true } | { ok: false; errors: string[] };

const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 128;
const COMMON_PASSWORDS = new Set([
  "password",
  "password123",
  "password1234",
  "123456789012",
  "qwertyuiop12",
  "administrator",
  "ingabostore123",
  "changeme12345",
  "letmein12345",
  "welcome12345",
]);

/**
 * Strong password policy for administrator accounts: length >= 12 with mixed
 * character classes. Enforced server-side on creation, password change and CLI
 * bootstrap. Never rely on client-side `minLength` alone.
 */
export function validatePasswordStrength(password: string): PasswordCheck {
  const errors: string[] = [];
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    errors.push(`Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`);
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    errors.push(`Password must be at most ${MAX_PASSWORD_LENGTH} characters long.`);
  }
  if (!/[a-z]/.test(password)) errors.push("Password must include a lowercase letter.");
  if (!/[A-Z]/.test(password)) errors.push("Password must include an uppercase letter.");
  if (!/[0-9]/.test(password)) errors.push("Password must include a number.");
  if (!/[^A-Za-z0-9\s]/.test(password)) errors.push("Password must include a symbol.");
  if (/\s/.test(password)) errors.push("Password must not contain whitespace.");
  const simplified = password.toLowerCase().replace(/[^a-z0-9]/g, "");
  const commonStems = ["password", "qwerty", "letmein", "welcome", "changeme", "administrator", "ingabostore"];
  if (COMMON_PASSWORDS.has(password.toLowerCase()) || COMMON_PASSWORDS.has(simplified)) {
    errors.push("Password is too common.");
  } else if (commonStems.some((stem) => simplified.includes(stem))) {
    errors.push("Password contains a common or easily guessed word.");
  }
  if (/^(.)\1+$/.test(password)) errors.push("Password must not be a single repeated character.");
  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}

export function verifyPassword(password: string, stored: string | null | undefined): boolean {
  if (!stored) return false;
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = Buffer.from(parts[4], "hex");
  const expected = Buffer.from(parts[5], "hex");
  if (!n || !r || !p || salt.length === 0 || expected.length === 0) return false;
  try {
    const derived = scryptSync(password, salt, expected.length, { N: n, r, p });
    return derived.length === expected.length && timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}
