import { describe, expect, it } from "vitest";
import { hashPassword, validatePasswordStrength, verifyPassword } from "@/lib/password";

describe("admin password policy and hashing", () => {
  it("accepts a strong password", () => {
    expect(validatePasswordStrength("Rwanda-Price#2026")).toEqual({ ok: true });
  });

  it("rejects weak, short, common or whitespace passwords", () => {
    for (const pwd of ["short1!A", "alllowercase123!", "NoNumbersHere!!", "NoSymbols12345", "Password123!", "Uses Spaces 123!"]) {
      const result = validatePasswordStrength(pwd);
      expect(result.ok, pwd).toBe(false);
    }
  });

  it("hashes and verifies without storing plaintext", () => {
    const hash = hashPassword("Rwanda-Price#2026");
    expect(hash).not.toContain("Rwanda-Price");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(verifyPassword("Rwanda-Price#2026", hash)).toBe(true);
    expect(verifyPassword("wrong-Password#2026", hash)).toBe(false);
    expect(verifyPassword("anything", null)).toBe(false);
  });
});
