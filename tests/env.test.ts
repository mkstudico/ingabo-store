import { afterEach, describe, expect, it } from "vitest";
import {
  getDatabaseUrl,
  getSupabaseAnonKey,
  getSupabaseUrl,
  isDatabaseUrlConfigured,
  isSupabaseAuthConfigured,
} from "@/lib/env";
import { sanitizeError } from "@/services/alerts";

const KEYS = [
  "DATABASE_URL",
  "POSTGRES_URL",
  "POSTGRES_PRISMA_URL",
  "POSTGRES_URL_NON_POOLING",
  "SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "TANGABID_API_KEY",
] as const;

const saved = new Map<string, string | undefined>();

function setEnv(values: Partial<Record<(typeof KEYS)[number], string>>) {
  for (const key of KEYS) {
    if (!saved.has(key)) saved.set(key, process.env[key]);
    delete process.env[key];
  }
  for (const [key, value] of Object.entries(values)) {
    process.env[key] = value;
  }
}

afterEach(() => {
  for (const [key, value] of saved) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  saved.clear();
});

describe("environment resolution for Vercel", () => {
  it("prefers DATABASE_URL but falls back to Vercel Supabase integration names", () => {
    setEnv({ POSTGRES_URL: "postgres://pooled" });
    expect(getDatabaseUrl("runtime")).toBe("postgres://pooled");
    expect(isDatabaseUrlConfigured()).toBe(true);

    setEnv({ DATABASE_URL: "postgres://explicit", POSTGRES_URL: "postgres://pooled" });
    expect(getDatabaseUrl("runtime")).toBe("postgres://explicit");
  });

  it("uses the non-pooling connection for migrations when available", () => {
    setEnv({
      DATABASE_URL: "postgres://pooled",
      POSTGRES_URL_NON_POOLING: "postgres://direct",
      POSTGRES_URL: "postgres://pooled-2",
    });
    expect(getDatabaseUrl("direct")).toBe("postgres://direct");
    expect(getDatabaseUrl("runtime")).toBe("postgres://pooled");
  });

  it("returns undefined when no database variable is configured", () => {
    setEnv({});
    expect(getDatabaseUrl()).toBeUndefined();
    expect(isDatabaseUrlConfigured()).toBe(false);
  });

  it("accepts NEXT_PUBLIC_ Supabase names and normalises the URL", () => {
    setEnv({
      NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co///",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
    });
    expect(getSupabaseUrl()).toBe("https://project.supabase.co");
    expect(getSupabaseAnonKey()).toBe("anon-key");
    expect(isSupabaseAuthConfigured()).toBe(true);

    setEnv({ SUPABASE_URL: "https://other.supabase.co" });
    expect(isSupabaseAuthConfigured()).toBe(false);
  });

  it("redacts database credentials and configured secrets from error messages", () => {
    setEnv({ TANGABID_API_KEY: "super-secret-api-key" });
    const message = sanitizeError(
      new Error("connect failed postgres://postgres:my-db-pass@db.example.com:5432/postgres?password=secret123 key=super-secret-api-key"),
    );
    expect(message).not.toContain("my-db-pass");
    expect(message).not.toContain("secret123");
    expect(message).not.toContain("super-secret-api-key");
    expect(message).toContain("postgres://postgres:[redacted]@db.example.com");
  });
});
