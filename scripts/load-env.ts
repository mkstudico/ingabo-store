import { existsSync } from "node:fs";
import path from "node:path";

/**
 * Loads local Vercel-pulled environment files for CLI scripts.
 * Next.js does this automatically at runtime; tsx scripts do not.
 * Existing process.env values always win, and missing files are ignored.
 */
export function loadLocalEnv(): void {
  const loader = (process as NodeJS.Process & { loadEnvFile?: (path?: string) => void }).loadEnvFile;
  if (typeof loader !== "function") return;
  for (const file of [".env.local", ".env"]) {
    const full = path.join(process.cwd(), file);
    if (!existsSync(full)) continue;
    try {
      loader.call(process, full);
    } catch {
      // Ignore malformed/unreadable local env files; the script will report missing config.
    }
  }
}
