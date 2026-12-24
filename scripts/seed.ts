import { readFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { getDatabaseUrl } from "../src/lib/env";
import { loadLocalEnv } from "./load-env";

loadLocalEnv();

function splitStatements(sqlText: string): string[] {
  const withoutComments = sqlText
    .split(/\r?\n/)
    .filter((line) => !/^\s*--/.test(line))
    .join("\n");
  return withoutComments
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

async function main() {
  const url = getDatabaseUrl("direct");
  if (!url) {
    console.error("No database connection configured. Set DATABASE_URL (or connect Supabase in Vercel and run `vercel env pull .env.local`).");
    process.exit(1);
  }
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const seedPath = path.join(process.cwd(), "sql", "0002_seed.sql");
    const statements = splitStatements(readFileSync(seedPath, "utf8"));
    console.log(`→ seeding catalogue, markets, sources and freshness policies (${statements.length} statements)`);
    // Run statements sequentially; seed SQL is idempotent by design.
    for (const statement of statements) {
      await sql.unsafe(statement);
    }
    const counts = await sql<{ table: string; count: string }[]>`
      SELECT 'products' AS table, count(*)::text AS count FROM products
      UNION ALL SELECT 'markets', count(*)::text FROM markets
      UNION ALL SELECT 'data_sources', count(*)::text FROM data_sources
      UNION ALL SELECT 'freshness_policies', count(*)::text FROM freshness_policies
    `;
    for (const row of counts) console.log(`  ${row.table}: ${row.count}`);
    console.log("Seed complete.");
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((error) => {
  console.error("Seed failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
