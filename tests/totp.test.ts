import { afterEach, describe, expect, it } from "vitest";
import {
  base32Decode,
  base32Encode,
  buildOtpauthUri,
  decryptMfaSecret,
  encryptMfaSecret,
  generateTotp,
  generateTotpSecret,
  hotp,
  verifyTotp,
} from "@/lib/totp";

const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890", "ascii"));

describe("TOTP (RFC 6238)", () => {
  it("matches the RFC 6238 SHA-1 test vectors", () => {
    expect(RFC_SECRET).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(hotp(RFC_SECRET, Math.floor(59 / 30), 8)).toBe("94287082");
    expect(hotp(RFC_SECRET, Math.floor(1111111109 / 30), 8)).toBe("07081804");
  });

  it("round-trips base32 secrets", () => {
    const secret = generateTotpSecret();
    expect(secret.length).toBeGreaterThan(20);
    expect(base32Decode(secret).length).toBe(20);
  });

  it("verifies the current code within +/-1 step and rejects wrong/format codes", () => {
    const secret = generateTotpSecret();
    const nowSeconds = 1_800_000_000;
    const code = generateTotp(secret, { nowSeconds });
    expect(code).toMatch(/^\d{6}$/);
    const ok = verifyTotp(secret, code, { nowSeconds });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.step).toBe(Math.floor(nowSeconds / 30));
    expect(verifyTotp(secret, "abcdef", { nowSeconds })).toEqual({ ok: false, reason: "format" });
    expect(verifyTotp(secret, "000000", { nowSeconds })).toEqual({ ok: false, reason: "mismatch" });
  });

  it("rejects replay of a previously-used step (caller compares step)", () => {
    const secret = generateTotpSecret();
    const nowSeconds = 1_800_000_000;
    const result = verifyTotp(secret, generateTotp(secret, { nowSeconds }), { nowSeconds });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const lastUsedStep = result.step;
      const again = verifyTotp(secret, generateTotp(secret, { nowSeconds }), { nowSeconds });
      expect(again.ok && again.step <= lastUsedStep).toBe(true);
    }
  });

  it("builds a valid otpauth URI", () => {
    const uri = buildOtpauthUri({ secret: RFC_SECRET, email: "admin@example.com" });
    expect(uri.startsWith("otpauth://totp/")).toBe(true);
    const parsed = new URL(uri);
    expect(parsed.searchParams.get("secret")).toBe(RFC_SECRET);
    expect(parsed.searchParams.get("digits")).toBe("6");
  });
});

describe("MFA secret encryption at rest", () => {
  const prevKey = process.env.ADMIN_MFA_KEY;
  const prevSession = process.env.ADMIN_SESSION_SECRET;
  afterEach(() => {
    if (prevKey === undefined) delete process.env.ADMIN_MFA_KEY;
    else process.env.ADMIN_MFA_KEY = prevKey;
    if (prevSession === undefined) delete process.env.ADMIN_SESSION_SECRET;
    else process.env.ADMIN_SESSION_SECRET = prevSession;
  });

  it("encrypts with AES-256-GCM and rejects tampering", () => {
    process.env.ADMIN_MFA_KEY = "test-mfa-key-0123456789abcdef";
    const encrypted = encryptMfaSecret("JBSWY3DPEHPK3PXP");
    expect(encrypted.startsWith("v1:")).toBe(true);
    expect(encrypted).not.toContain("JBSWY3DPEHPK3PXP");
    expect(decryptMfaSecret(encrypted)).toBe("JBSWY3DPEHPK3PXP");
    const parts = encrypted.split(":");
    parts[3] = parts[3].slice(0, -2) + (parts[3].endsWith("AA") ? "BB" : "AA");
    expect(decryptMfaSecret(parts.join(":"))).toBeNull();
    expect(decryptMfaSecret("garbage")).toBeNull();
  });

  it("produces a unique ciphertext each time (random IV)", () => {
    process.env.ADMIN_MFA_KEY = "test-mfa-key-0123456789abcdef";
    expect(encryptMfaSecret("SECRET")).not.toBe(encryptMfaSecret("SECRET"));
  });
});
