# Ingabo Store

Rwanda price intelligence platform — a public informational website and a restricted, password- and MFA-protected admin panel backed by a versioned, read-only (for the public) JSON API.

Every published figure keeps its **original price, currency, unit, market/scope, channel, observation date, source and freshness**. Nothing is interpolated or silently converted: prices default to RWF, other display currencies use live server-fetched exchange rates and still show the original amount, and RWF ranges are labelled estimates across markets. Older observations are never presented as "today's price".

## Public site

The public site is a single canonical board page (`/`) plus a server-rendered analysis page for every commodity (`/commodities/[slug]`) — header, hero, product search, category filters (All / Food / Agriculture / Fuel), market price list, update/source note and footer — while `/admin` keeps its own panel layout.

- **Commodity analysis pages:** every board row, hero "Explore analysis" link, related-commodity card, sitemap entry and JSON-LD item links to `/commodities/[slug]`. Each page is computed only from approved observations on the commodity's representative basis (kind, channel, unit, currency): latest snapshot range, market median/mean/spread, standard deviation, period-over-period change, volatility, an SVG price-history chart with keyboard-accessible period pills, a per-market quote table and source list. Insufficient data is shown as "not enough approved observations" rather than estimated or blended; unpriced commodities (e.g. pending fuel tariffs) render an honest empty state.
- **Multi-search:** results filter instantly as you type (case-insensitive, multi-word), and Enter (or a suggestion click) adds the term as a removable chip so up to 8 searches combine (OR across chips, AND within a term). Search, category and sort state is mirrored in the URL (`?q=Beans,Rice&category=food&sort=name`) so views are shareable.
- **Price estimates:** each product shows its representative approved price and, when the latest observations differ across markets/series, an estimated range such as `700 – 1,200 RWF`.
- **Currency changer:** RWF is the default. Other currencies (USD, EUR, GBP, KES, UGX, TZS, ZAR, CNY, JPY, INR, AED, CAD, AUD, CHF) convert with live rates fetched server-side from public providers (ExchangeRate-API open endpoint, with a currency-api fallback). The browser only calls the same-origin `/api/v1/fx`; no provider keys or browser-side provider calls exist.
- **Live FX analytics:** `/api/v1/fx` reports the RWF rate, provider timestamp, data source state (`live` / `snapshot` / `unavailable`) and percentage change versus the previous stored live snapshot (`fx_rate_snapshots`, migration `0004`). A short server cache (10 minutes) protects upstreams; the UI refreshes periodically and via "Refresh rates", falling back honestly to the last saved live snapshot or original-currency prices if rates cannot be fetched.
- **SEO & AI discovery:** keyword-rich metadata with `metadataBase`/canonical URL; Open Graph + Twitter cards with generated 1200×630 images for `/` and each `/commodities/[slug]`; home JSON-LD graph (WebSite with SearchAction, Organization, WebPage, Dataset with API distributions, ItemList of product price ranges linking to commodity pages); per-commodity JSON-LD (WebPage, BreadcrumbList, Product with AggregateOffer only when priced, Dataset); dynamic `sitemap.xml` including every commodity page; `robots.txt` and `/llms.txt` describing public pages, API endpoints and data rules to AI crawlers; SVG icon and a branded 404 page. There is no PWA manifest or service worker.
- **Advertising:** one ambient Adsterra format loads lazily after the public page is idle — the phone-first Social Bar on viewports up to 767px, the click-driven Popunder on larger screens — plus one responsive Native Banner slot below page content above the footer (loaded via `IntersectionObserver`). The native slot shows a compact skeleton while fetching, collapses if unfilled, and stays hidden rather than leaving an empty card. Ads never render on `/admin`; CSP allowlists Adsterra hosts, their creative/beacon CDNs and template fonts only on public responses. Set `NEXT_PUBLIC_ADS_ENABLED=false` to turn ads off, or `ADS_CSP_HOSTS` to append extra hosts.
- **Developer credit:** the footer includes a "Developed by MKB-NEL" button linking to https://github.com/MKB-NEL.
- Old public routes (`/prices`, `/commodities`, `/food`, `/fuel`, `/benchmarks`, `/analytics`, `/about`, `/sources`) issue permanent 308 redirects to the relevant anchor on `/`.

## Stack

- Next.js 16 (App Router) + React 19 + TypeScript (strict)
- PostgreSQL / Supabase (postgres.js, parameterised queries, RLS-enabled schema)
- Zod validation for every API request
- Plain CSS design system (forest green / charcoal / warm paper / gold accent)
- Vitest unit tests

## Environment variables (Vercel)

Production and preview keys live in **Vercel → Project → Settings → Environment Variables** and are never committed to the repository. Local development pulls the same values:

```bash
vercel link                       # link this folder to the Vercel project
vercel env pull .env.local        # download Development environment variables
```

Required variables (see `.env.example` for the full list):

- `DATABASE_URL` — PostgreSQL/Supabase connection string. If you connect Supabase through the Vercel integration, `POSTGRES_URL` (runtime) and `POSTGRES_URL_NON_POOLING` (migrations) are picked up automatically instead.
- `ADMIN_SESSION_SECRET`, `ADMIN_MFA_KEY` — independent long random secrets (`openssl rand -hex 32`). Rotating the session secret signs out all administrators; rotating the MFA key makes existing TOTP enrolments unreadable, so re-enrol after changing it.
- `SUPABASE_URL`, `SUPABASE_ANON_KEY` — optional, used to verify Supabase-auth admin passwords. `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` are accepted as fallbacks. Never add the service-role key.
- `NEXT_PUBLIC_SITE_URL` — canonical origin (`https://your-domain`), used for metadata, `robots.txt` and `sitemap.xml`.
- `NEXT_PUBLIC_ADS_ENABLED` / `ADS_CSP_HOSTS` — optional ad controls (ads are enabled unless set to `false`; `ADS_CSP_HOSTS` adds comma-separated CSP hosts to the built-in Adsterra allowlist).
- `RURA_OCR_ENABLED` / `RURA_OCR_CACHE_DIR` — scanned RURA PDF OCR toggle and optional persistent Tesseract language-data directory (defaults to the OS temp directory).
- `ALLOWED_ORIGINS` — optional comma-separated extra origins allowed to call the public API / post admin forms (never `*`).
- Provider credentials as available (`TANGABID_API_KEY`, `HAPI_APP_IDENTIFIER`, `FAOSTAT_*`, etc.).

Set each variable for the environments you deploy (Production, Preview, Development). After changing a variable, redeploy so server functions pick up the new value.

> **Scheduled collection:** the daily GitHub Actions workflow (`.github/workflows/daily-sync.yml`) runs outside Vercel. Either add the collector variables (`DATABASE_URL` and provider keys) as GitHub repository secrets, or move collection to a Vercel Cron job if you want every secret stored only in Vercel.

CLI scripts (`db:setup`, `create-admin`, `collect`) automatically load `.env.local`, so after `vercel env pull .env.local` they use the same keys as the deployed app. Never commit `.env.local`; it is gitignored alongside `.vercel/`.

## Getting started

1. Configure the environment variables in Vercel (or copy `.env.example` to `.env.local` for a local-only setup) and pull them with `vercel env pull .env.local` when using Vercel.
2. Install dependencies: `npm install`
3. Create the schema and catalogue: `npm run db:setup`
4. Create the first administrator (must satisfy the strong-password policy):
   `npm run create-admin -- --email you@example.com --password '<strong password>' --role super_admin`
5. Start development: `npm run dev`

### Admin MFA

The first sign-in redirects to `/admin/mfa` where the administrator enrols a TOTP authenticator app; the secret is stored AES-256-GCM encrypted. Every subsequent sign-in requires the current 6-digit code (replay of a used step is rejected). To reset a lost authenticator: `npm run create-admin -- --email you@example.com --reset-mfa`.

## Data collection

```bash
npm run collect -- worldbank      # one provider
npm run collect -- --all          # all providers (e-Soko skips until authorised)
```

- Raw provider payloads are archived; ingestion is idempotent on `(source, external_id)`.
- Automatic validation rejects impossible values and flags suspicious jumps; flagged records stay `pending` until reviewed.
- Official RURA tariff documents are stored unchanged; text-extracted and OCR-extracted numbers (scanned PDFs are rendered and read with Tesseract when `RURA_OCR_ENABLED` is not `false`) are **candidates only**, stored `pending` and requiring human approval in `/admin` before they can appear publicly or in analytics.
- RURA/NISR documents are archived under `DOCUMENT_STORAGE_DIR` with hash-based file names.
- e-Soko is disabled until authorised API credentials exist and are explicitly enabled.
- Daily scheduled collection runs from `.github/workflows/daily-sync.yml` at 22:00 UTC (00:00 Africa/Kigali).

## Public API

Read-only JSON over `/api/v1` (GET/HEAD/OPTIONS only, bodies rejected, rate limited, 5-minute public cache):

`prices`, `prices/latest`, `prices/:id`, `products`, `categories`, `markets`, `fuel`, `benchmarks`, `sources`, `health`, `fx`.

Only records with `review_status = 'approved'` are visible publicly. Amounts are decimal strings in their original currency and unit; dates are ISO. `lastUpdated` is the response time, not an observation date. `/api/v1/fx` returns the RWF-based live exchange-rate quote (rates as decimal strings), provider metadata, staleness and the change percentage versus the previous stored live snapshot; it is read-only and uses the same guards as the other public endpoints.

## Security summary

- Next.js proxy firewall (`src/proxy.ts`): per-request nonce CSP with `strict-dynamic`, API CORS allowlist, method restrictions, blocked request bodies on the API, cross-site state-changing form blocking, HSTS/COOP/X-Frame/Permissions headers, `no-store`/`noindex` on admin and API. Public pages relax COOP to `same-origin-allow-popups` for ad formats and allowlist Adsterra hosts; admin and API responses keep strict self-only policies.
- Admin auth: HMAC-signed httpOnly `SameSite=Strict` session cookie with expiry, server-side RBAC (`super_admin`, `data_admin`, `viewer`), strong-password policy, mandatory TOTP MFA, brute-force limits both in memory and persisted (5 failures → 15 minute lockout).
- Collector HTTP layer: HTTPS-only, SSRF checks blocking private/loopback/link-local/CGNAT/metadata addresses with DNS verification, same-origin redirect validation, response size and content-type limits.
- RLS is enabled on all tables; the public role can only read approved data (see `sql/0001_init.sql`).

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build / serve |
| `npm run typecheck` | TypeScript strict check |
| `npm test` | Vitest suite |
| `npm run db:setup` | Apply migrations and seed catalogue |
| `npm run create-admin` | Create/reset an administrator (`--password-stdin`, `--reset-mfa`, `--role`) |
| `npm run collect -- <provider>` | Run a collector |

## Project layout

- `src/app` — public pages, admin panel, `/api/v1` routes
- `src/components` — shared UI components
- `src/services` — public queries, live FX service (`fx-service.ts`), admin service, ingestion, sync orchestration
- `src/collectors` — provider adapters (TangaBid, HAPI, FAOSTAT, World Bank, RURA, NISR, e-Soko)
- `src/lib` — validation, freshness, change maths, FX conversion/formatting (`fx.ts`), SEO/JSON-LD (`seo.ts`), price-board search/sort, auth, security helpers, DB
- `sql/` — hand-written migrations and seed
- `scripts/` — migrate, seed, create-admin, collect
- `tests/` — Vitest tests
