import { runAllProviders } from "../src/services/sync-service";
import { PROVIDER_CODES, isProviderCode } from "../src/collectors/registry";
import { getDatabaseUrl } from "../src/lib/env";
import { loadLocalEnv } from "./load-env";
import type { CollectMode } from "../src/collectors/types";

loadLocalEnv();

type Args = { providers: string[]; mode: CollectMode; runDate?: string };

function parseArgs(argv: string[]): Args {
  const args: Args = { providers: [], mode: "daily" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--mode") {
      const next = argv[++i];
      args.mode = next === "reconcile" ? "reconcile" : "daily";
    } else if (a === "--run-date") {
      args.runDate = argv[++i];
    } else if (a === "--all") {
      args.providers = [...PROVIDER_CODES];
    } else if (!a.startsWith("--")) {
      // Support both `npm run collect -- tangabid` and `npm run collect tangabid`.
      args.providers.push(a);
    }
  }
  if (args.providers.length === 0) args.providers = [...PROVIDER_CODES];
  return args;
}

async function main() {
  if (!getDatabaseUrl("runtime")) {
    console.error("No database connection configured. Set DATABASE_URL (or POSTGRES_URL) before running collectors.");
    process.exit(1);
  }
  const args = parseArgs(process.argv.slice(2));
  const unknown = args.providers.filter((p) => !isProviderCode(p));
  if (unknown.length > 0) {
    console.error(`Unknown provider(s): ${unknown.join(", ")}. Valid providers: ${PROVIDER_CODES.join(", ")}`);
    process.exit(1);
  }

  const results = await runAllProviders({ mode: args.mode, runDate: args.runDate, codes: args.providers });
  console.log(JSON.stringify({ runDate: args.runDate ?? "today (Africa/Kigali)", mode: args.mode, results }, null, 2));

  // Missing credentials are a skip (not a job failure) so optional providers
  // (e.g. e-Soko, or a provider awaiting approval) do not block the workflow.
  const failed = results.filter((r) => r.status === "failed");
  if (failed.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error("Fatal collector runner error:", error instanceof Error ? error.message : error);
  process.exit(1);
});
