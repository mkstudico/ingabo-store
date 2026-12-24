# Ingabo Store

Rwanda price intelligence platform — a public informational website and a restricted, password- and MFA-protected admin panel backed by a versioned, read-only (for the public) JSON API.

Every published figure keeps its **original price, currency, unit, market/scope, channel, observation date, source and freshness**. Nothing is estimated, interpolated, silently converted or presented as "today's price" when it is older.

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
- Official RURA tariff documents are stored unchanged; extracted numbers are **candidates only** and require human approval.
- RURA/NISR documents are archived under `DOCUMENT_STORAGE_DIR` with hash-based file names.
- e-Soko is disabled until authorised API credentials exist and are explicitly enabled.
- Daily scheduled collection runs from `.github/workflows/daily-sync.yml` at 22:00 UTC (00:00 Africa/Kigali).

## Public API

Read-only JSON over `/api/v1` (GET/HEAD/OPTIONS only, bodies rejected, rate limited, 5-minute public cache):

`prices`, `prices/latest`, `prices/:id`, `products`, `categories`, `markets`, `fuel`, `benchmarks`, `sources`, `health`.

Only records with `review_status = 'approved'` are visible publicly. Amounts are decimal strings in their original currency and unit; dates are ISO. `lastUpdated` is the response time, not an observation date.

## Security summary

- Next.js proxy firewall (`src/proxy.ts`): per-request nonce CSP with `strict-dynamic`, API CORS allowlist, method restrictions, blocked request bodies on the API, cross-site state-changing form blocking, HSTS/COOP/X-Frame/Permissions headers, `no-store`/`noindex` on admin and API.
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
- `src/services` — public queries, admin service, ingestion, sync orchestration
- `src/collectors` — provider adapters (TangaBid, HAPI, FAOSTAT, World Bank, RURA, NISR, e-Soko)
- `src/lib` — validation, freshness, change maths, auth, security helpers, DB
- `sql/` — hand-written migrations and seed
- `scripts/` — migrate, seed, create-admin, collect
- `tests/` — Vitest tests
