import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * RFC 6238 TOTP (HMAC-SHA1, 6 digits, 30-second step) with RFC 4648 base32
 * secrets, implemented with node:crypto so no extra dependency is required.
 * Secrets at rest are encrypted with AES-256-GCM using a key derived from the
 * server-only ADMIN_MFA_KEY (or ADMIN_SESSION_SECRET fallback).
 */

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const DEFAULT_STEP_SECONDS = 30;
const DEFAULT_DIGITS = 6;

export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/=+$/, "").replace(/[\s-]/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const idx = BASE32_ALPHABET.indexOf(char);
    if (idx === -1) throw new Error("Invalid base32 character");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(byteLength = 20): string {
  return base32Encode(randomBytes(byteLength));
}

export function hotp(secret: string, counter: number, digits = DEFAULT_DIGITS): string {
  const key = base32Decode(secret);
  const msg = Buffer.alloc(8);
  // 64-bit big-endian counter
  const high = Math.floor(counter / 0x1_0000_0000);
  const low = counter >>> 0;
  msg.writeUInt32BE(high >>> 0, 0);
  msg.writeUInt32BE(low, 4);
  const digest = createHmac("sha1", key).update(msg).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % 10 ** digits).padStart(digits, "0");
}

export function generateTotp(
  secret: string,
  opts: { nowSeconds?: number; stepSeconds?: number; digits?: number } = {},
): string {
  const nowSeconds = opts.nowSeconds ?? Math.floor(Date.now() / 1000);
  const stepSeconds = opts.stepSeconds ?? DEFAULT_STEP_SECONDS;
  return hotp(secret, Math.floor(nowSeconds / stepSeconds), opts.digits ?? DEFAULT_DIGITS);
}

export type TotpVerifyResult = { ok: true; step: number } | { ok: false; reason: "format" | "mismatch" };

/**
 * Verifies a 6-digit TOTP code with +/- 1 step clock skew. The caller should
 * persist the matched step and reject any step <= the last used step to prevent
 * replay within the validity window.
 */
export function verifyTotp(
  secret: string,
  code: string,
  opts: { nowSeconds?: number; window?: number; stepSeconds?: number; digits?: number } = {},
): TotpVerifyResult {
  const digits = opts.digits ?? DEFAULT_DIGITS;
  const normalized = typeof code === "string" ? code.replace(/\s+/g, "") : "";
  if (!new RegExp(`^\\d{${digits}}$`).test(normalized)) return { ok: false, reason: "format" };
  const nowSeconds = opts.nowSeconds ?? Math.floor(Date.now() / 1000);
  const stepSeconds = opts.stepSeconds ?? DEFAULT_STEP_SECONDS;
  const window = opts.window ?? 1;
  const currentStep = Math.floor(nowSeconds / stepSeconds);
  const candidate = Buffer.from(normalized);
  for (let offset = -window; offset <= window; offset += 1) {
    const step = currentStep + offset;
    if (step < 0) continue;
    const expected = Buffer.from(hotp(secret, step, digits));
    if (expected.length === candidate.length && timingSafeEqual(expected, candidate)) {
      return { ok: true, step };
    }
  }
  return { ok: false, reason: "mismatch" };
}

export function buildOtpauthUri(input: { secret: string; email: string; issuer?: string }): string {
  const issuer = input.issuer ?? "Ingabo Store";
  const label = encodeURIComponent(`${issuer}:${input.email}`);
  const params = new URLSearchParams({
    secret: input.secret,
    issuer,
    algorithm: "SHA1",
    digits: String(DEFAULT_DIGITS),
    period: String(DEFAULT_STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

function mfaKey(): Buffer {
  const material = process.env.ADMIN_MFA_KEY?.trim() || process.env.ADMIN_SESSION_SECRET?.trim();
  if (!material || material.length < 16) {
    throw new Error("ADMIN_MFA_KEY or ADMIN_SESSION_SECRET must be configured for MFA.");
  }
  return createHash("sha256").update(`ingabo-mfa-v1:${material}`).digest();
}

/** AES-256-GCM encryption for TOTP secrets stored in admin_users.mfa_secret. */
export function encryptMfaSecret(secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", mfaKey(), iv);
  const encrypted = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

export function decryptMfaSecret(payload: string | null | undefined): string | null {
  if (!payload) return null;
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") return null;
  try {
    const iv = Buffer.from(parts[1], "base64url");
    const tag = Buffer.from(parts[2], "base64url");
    const data = Buffer.from(parts[3], "base64url");
    if (iv.length !== 12 || tag.length !== 16) return null;
    const decipher = createDecipheriv("aes-256-gcm", mfaKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
