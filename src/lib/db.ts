import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { getDatabaseUrl, isDatabaseUrlConfigured } from "./env";
import * as schema from "./schema";

export type Database = PostgresJsDatabase<typeof schema>;

type GlobalWithDb = typeof globalThis & {
  __ingaboDb?: Database;
  __ingaboClient?: postgres.Sql;
};

const g = globalThis as GlobalWithDb;

export function isDatabaseConfigured(): boolean {
  return isDatabaseUrlConfigured();
}

/**
 * Returns a pooled postgres.js client. `prepare: false` keeps compatibility
 * with Supabase's transaction pooler (PgBouncer) in serverless environments.
 */
export function getSql(): postgres.Sql {
  const url = getDatabaseUrl("runtime");
  if (!url) {
    throw new Error("Database connection is not configured (set DATABASE_URL or connect Supabase in Vercel).");
  }
  if (!g.__ingaboClient) {
    g.__ingaboClient = postgres(url, {
      max: process.env.VERCEL ? 3 : 8,
      idle_timeout: 20,
      connect_timeout: 10,
      prepare: false,
      // Queue queries beyond the pool size instead of pipelining them; the
      // default pipeline stalls when concurrent page queries exceed `max`
      // behind Supabase's transaction pooler.
      max_pipeline: 1,
      onnotice: () => {},
    });
  }
  return g.__ingaboClient;
}

export function getDb(): Database {
  if (!g.__ingaboDb) {
    g.__ingaboDb = drizzle(getSql(), { schema });
  }
  return g.__ingaboDb;
}

/** Test helper: forget cached client so a new DATABASE_URL takes effect. */
export async function resetDbForTests(): Promise<void> {
  if (g.__ingaboClient) {
    await g.__ingaboClient.end({ timeout: 5 }).catch(() => {});
  }
  g.__ingaboClient = undefined;
  g.__ingaboDb = undefined;
}
