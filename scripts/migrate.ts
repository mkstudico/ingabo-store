import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { getDatabaseUrl } from "../src/lib/env";
import { loadLocalEnv } from "./load-env";

loadLocalEnv();

function splitStatements(sqlText: string): string[] {
  // Strip full-line comments first, then split on statement terminators.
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
    await sql`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `;

    const migrationsDir = path.join(process.cwd(), "sql");
    const files = readdirSync(migrationsDir)
      .filter((f) => f.endsWith(".sql") && /^\d+_init/.test(f))
      .sort();

    for (const file of files) {
      const applied = await sql<{ filename: string }[]>`
        SELECT filename FROM schema_migrations WHERE filename = ${file}
      `;
      if (applied[0]) {
        console.log(`• ${file} already applied`);
        continue;
      }
      const content = readFileSync(path.join(migrationsDir, file), "utf8");
      const statements = splitStatements(content);
      console.log(`→ applying ${file} (${statements.length} statements)`);
      await sql.begin(async (tx) => {
        for (const statement of statements) {
          await tx.unsafe(statement);
        }
        await tx`INSERT INTO schema_migrations (filename) VALUES (${file})`;
      });
      console.log(`✔ ${file} applied`);
    }
    console.log("Migrations complete.");
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((error) => {
  console.error("Migration failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
