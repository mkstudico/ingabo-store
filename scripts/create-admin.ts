import { readFileSync } from "node:fs";
import postgres from "postgres";
import { getDatabaseUrl } from "../src/lib/env";
import { hashPassword, validatePasswordStrength } from "../src/lib/password";
import { loadLocalEnv } from "./load-env";

loadLocalEnv();

function parseArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const value = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : "true";
      out[key] = value;
    }
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const email = args.email?.trim().toLowerCase();
  const role = args.role?.trim() || "super_admin";
  const name = args.name?.trim() || null;
  const password = args["password-stdin"] ? readFileSync(0, "utf8").trim() : args.password ?? process.env.ADMIN_PASSWORD;
  const id = args.id?.trim();
  const resetMfa = args["reset-mfa"] === "true";

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error(
      'Usage: npm run create-admin -- --email you@example.com --role super_admin [--name "Your Name"] [--password-stdin | --password "..." | ADMIN_PASSWORD env] [--id <supabase-auth-uuid>] [--reset-mfa]',
    );
    process.exit(1);
  }
  if (!["super_admin", "data_admin", "viewer"].includes(role)) {
    console.error("Role must be one of: super_admin, data_admin, viewer");
    process.exit(1);
  }
  if (id && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    console.error("--id must be a valid UUID (the Supabase auth.users id).");
    process.exit(1);
  }
  if (!password && !id) {
    console.error("Provide a strong --password (or --password-stdin) and/or --id (Supabase auth user id).");
    process.exit(1);
  }
  if (password) {
    const policy = validatePasswordStrength(password);
    if (!policy.ok) {
      console.error("Password does not meet the admin password policy:");
      for (const err of policy.errors) console.error(`  - ${err}`);
      process.exit(1);
    }
  }
  const databaseUrl = getDatabaseUrl("direct");
  if (!databaseUrl) {
    console.error("No database connection configured. Set DATABASE_URL (or connect Supabase in Vercel and run `vercel env pull .env.local`).");
    process.exit(1);
  }

  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  try {
    const passwordHash = password ? hashPassword(password) : null;
    if (id) {
      await sql`
        INSERT INTO admin_users (id, email, full_name, role, active, password_hash)
        VALUES (${id}::uuid, ${email}, ${name}, ${role}::admin_role, TRUE, ${passwordHash})
        ON CONFLICT (email) DO UPDATE SET
          full_name = COALESCE(EXCLUDED.full_name, admin_users.full_name),
          role = EXCLUDED.role,
          active = TRUE,
          password_hash = COALESCE(EXCLUDED.password_hash, admin_users.password_hash),
          mfa_enabled = CASE WHEN ${resetMfa} OR ${passwordHash !== null} THEN FALSE ELSE admin_users.mfa_enabled END,
          mfa_secret = CASE WHEN ${resetMfa} OR ${passwordHash !== null} THEN NULL ELSE admin_users.mfa_secret END,
          mfa_last_used_step = CASE WHEN ${resetMfa} OR ${passwordHash !== null} THEN NULL ELSE admin_users.mfa_last_used_step END,
          failed_login_attempts = 0,
          locked_until = NULL,
          updated_at = now()
      `;
    } else {
      await sql`
        INSERT INTO admin_users (id, email, full_name, role, active, password_hash)
        VALUES (gen_random_uuid(), ${email}, ${name}, ${role}::admin_role, TRUE, ${passwordHash})
        ON CONFLICT (email) DO UPDATE SET
          full_name = COALESCE(EXCLUDED.full_name, admin_users.full_name),
          role = EXCLUDED.role,
          active = TRUE,
          password_hash = EXCLUDED.password_hash,
          mfa_enabled = CASE WHEN ${resetMfa} THEN FALSE ELSE admin_users.mfa_enabled END,
          mfa_secret = CASE WHEN ${resetMfa} THEN NULL ELSE admin_users.mfa_secret END,
          mfa_last_used_step = CASE WHEN ${resetMfa} THEN NULL ELSE admin_users.mfa_last_used_step END,
          failed_login_attempts = 0,
          locked_until = NULL,
          updated_at = now()
      `;
    }
    console.log(`✔ Admin ${email} configured with role ${role}.`);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((error) => {
  console.error("Failed to create admin:", error instanceof Error ? error.message : error);
  process.exit(1);
});
