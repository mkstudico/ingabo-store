import { isDatabaseConfigured } from "./db";

export type Loaded<T> = { ok: true; data: T } | { ok: false; unavailable: boolean; message?: string };

/**
 * Loads page data without crashing the page when the database is not configured
 * or temporarily unreachable. Public pages never expose raw error details.
 */
export async function loadPageData<T>(loader: () => Promise<T>): Promise<Loaded<T>> {
  if (!isDatabaseConfigured()) return { ok: false, unavailable: true, message: "Database is not configured." };
  try {
    return { ok: true, data: await loader() };
  } catch (error) {
    console.error("Page data load failed:", error instanceof Error ? error.message : error);
    return { ok: false, unavailable: false };
  }
}

export function dbUnavailableBanner() {
  return (
    <div className="banner banner-warning" role="status">
      <span>
        <strong>Data service is being configured.</strong> Price observations will appear here once the data
        store connection is active and approved records are available. No estimates or placeholder values are
        shown.
      </span>
    </div>
  );
}
