/**
 * Central environment resolution for Vercel and local development.
 *
 * The app prefers the explicit document names (DATABASE_URL, SUPABASE_URL,
 * SUPABASE_ANON_KEY) but also accepts the variable names created by Vercel's
 * Supabase integration (POSTGRES_URL, POSTGRES_URL_NON_POOLING,
 * NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY). All values stay
 * server-side; nothing here is exposed to browser bundles.
 */

type Env = Record<string, string | undefined>;

const DATABASE_RUNTIME_KEYS = [
  "DATABASE_URL",
  "POSTGRES_URL",
  "POSTGRES_PRISMA_URL",
  "POSTGRES_URL_NON_POOLING",
] as const;

// Migrations and admin writes prefer a direct (non-pooled) connection when
// the Vercel/Supabase integration provides one.
const DATABASE_DIRECT_KEYS = [
  "POSTGRES_URL_NON_POOLING",
  "DATABASE_URL",
  "POSTGRES_URL",
  "POSTGRES_PRISMA_URL",
] as const;

const SUPABASE_URL_KEYS = ["SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL"] as const;
const SUPABASE_ANON_KEY_KEYS = ["SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;

function firstNonEmpty(env: Env, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = env[key]?.trim();
    if (value) return value;
  }
  return undefined;
}

export function getDatabaseUrl(mode: "runtime" | "direct" = "runtime"): string | undefined {
  const keys = mode === "direct" ? DATABASE_DIRECT_KEYS : DATABASE_RUNTIME_KEYS;
  return firstNonEmpty(process.env, keys);
}

export function isDatabaseUrlConfigured(): boolean {
  return Boolean(getDatabaseUrl("runtime"));
}

export function getSupabaseUrl(): string | undefined {
  return firstNonEmpty(process.env, SUPABASE_URL_KEYS)?.replace(/\/+$/, "");
}

export function getSupabaseAnonKey(): string | undefined {
  return firstNonEmpty(process.env, SUPABASE_ANON_KEY_KEYS);
}

export function isSupabaseAuthConfigured(): boolean {
  return Boolean(getSupabaseUrl() && getSupabaseAnonKey());
}

/** Environment variable names whose values must never appear in logs or errors. */
export const SECRET_ENV_KEYS = [
  "DATABASE_URL",
  "POSTGRES_URL",
  "POSTGRES_PRISMA_URL",
  "POSTGRES_URL_NON_POOLING",
  "POSTGRES_PASSWORD",
  "SUPABASE_ANON_KEY",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "TANGABID_API_KEY",
  "HAPI_APP_IDENTIFIER",
  "FAOSTAT_PASSWORD",
  "FAOSTAT_TOKEN",
  "ESOKO_API_KEY",
  "ADMIN_SESSION_SECRET",
  "ADMIN_MFA_KEY",
  "ADMIN_ALERT_WEBHOOK",
] as const;
