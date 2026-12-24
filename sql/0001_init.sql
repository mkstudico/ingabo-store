-- =============================================================================
-- Ingabo Store — production schema (PostgreSQL 15+ / Supabase)
-- Single source of truth for observed prices, official tariffs, benchmarks,
-- statistical series, raw provider records, validation review and audit.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ───────────────────────────── Enums ─────────────────────────────
CREATE TYPE source_status AS ENUM (
  'active', 'paused', 'not_configured', 'error'
);

CREATE TYPE observation_kind AS ENUM (
  'market_observation',
  'official_tariff',
  'international_benchmark',
  'statistical_series'
);

CREATE TYPE price_channel AS ENUM (
  'farmgate', 'wholesale', 'retail',
  'regulated_maximum', 'benchmark', 'unknown'
);

CREATE TYPE review_status AS ENUM (
  'pending', 'approved', 'rejected', 'needs_review'
);

CREATE TYPE admin_role AS ENUM (
  'super_admin', 'data_admin', 'viewer'
);

CREATE TYPE freshness_mode AS ENUM (
  'daily', 'monthly', 'tariff', 'historical', 'contextual'
);

-- ───────────────────────────── Sources ─────────────────────────────
CREATE TABLE data_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  base_url TEXT,
  status source_status NOT NULL DEFAULT 'not_configured',
  auth_secret_name TEXT,
  license_name TEXT,
  attribution_text TEXT,
  redistribution_approved BOOLEAN NOT NULL DEFAULT FALSE,
  update_frequency TEXT,
  last_attempt_at TIMESTAMPTZ,
  last_success_at TIMESTAMPTZ,
  last_observation_date DATE,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Freshness is configured per provider AND per data type, independent of correctness.
CREATE TABLE freshness_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id UUID NOT NULL REFERENCES data_sources(id) ON DELETE CASCADE,
  kind observation_kind NOT NULL,
  mode freshness_mode NOT NULL,
  max_age_days INTEGER CHECK (max_age_days IS NULL OR max_age_days > 0),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (source_id, kind)
);

-- ───────────────────────────── Catalogue ─────────────────────────────
CREATE TABLE products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  default_unit TEXT NOT NULL,
  description TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE product_aliases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  source_id UUID REFERENCES data_sources(id) ON DELETE CASCADE,
  source_product_id TEXT,
  source_product_name TEXT NOT NULL,
  variety TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (source_id, source_product_id)
);

CREATE INDEX product_aliases_source_name_idx
  ON product_aliases(source_id, lower(source_product_name));

CREATE TABLE markets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  district TEXT,
  province TEXT,
  country_code CHAR(3) NOT NULL DEFAULT 'RWA',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ───────────────────────────── Raw provider data ─────────────────────────────
CREATE TABLE source_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id UUID NOT NULL REFERENCES data_sources(id) ON DELETE CASCADE,
  external_id TEXT NOT NULL,
  record_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  payload_hash TEXT NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (source_id, external_id, record_type)
);

CREATE INDEX source_records_payload_idx ON source_records USING GIN(payload);

CREATE TABLE source_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id UUID NOT NULL REFERENCES data_sources(id) ON DELETE CASCADE,
  document_url TEXT NOT NULL,
  document_title TEXT,
  document_date DATE,
  content_hash TEXT NOT NULL,
  storage_path TEXT,
  extraction JSONB,
  review_status review_status NOT NULL DEFAULT 'pending',
  discovered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (source_id, content_hash)
);

CREATE INDEX source_documents_source_url_idx
  ON source_documents(source_id, document_url);

-- ───────────────────────────── Observations ─────────────────────────────
CREATE TABLE price_observations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id UUID NOT NULL REFERENCES data_sources(id),
  source_record_id UUID REFERENCES source_records(id),
  source_document_id UUID REFERENCES source_documents(id),
  external_id TEXT NOT NULL,
  product_id UUID REFERENCES products(id),
  market_id UUID REFERENCES markets(id),
  kind observation_kind NOT NULL,
  channel price_channel NOT NULL DEFAULT 'unknown',
  price NUMERIC(20, 6) NOT NULL CHECK (price >= 0),
  currency CHAR(3) NOT NULL,
  unit TEXT NOT NULL,
  original_price NUMERIC(20, 6),
  original_currency CHAR(3),
  variety TEXT,
  grade TEXT,
  observation_date DATE,
  published_at TIMESTAMPTZ,
  effective_from TIMESTAMPTZ,
  effective_to TIMESTAMPTZ,
  retrieved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  source_name TEXT,
  source_url TEXT,
  data_quality JSONB NOT NULL DEFAULT '{}',
  review_status review_status NOT NULL DEFAULT 'pending',
  approved_by UUID,
  approved_at TIMESTAMPTZ,
  rejected_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (source_id, external_id)
);

-- Every changed version of an observation is preserved (audit trail).
CREATE TABLE price_observation_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  observation_id UUID NOT NULL REFERENCES price_observations(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  snapshot JSONB NOT NULL,
  changed_by UUID,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (observation_id, version)
);

CREATE INDEX price_product_date_idx
  ON price_observations(product_id, observation_date DESC);
CREATE INDEX price_market_date_idx
  ON price_observations(market_id, observation_date DESC);
CREATE INDEX price_source_date_idx
  ON price_observations(source_id, observation_date DESC);
CREATE INDEX price_review_idx
  ON price_observations(review_status, retrieved_at DESC);
CREATE INDEX price_public_idx
  ON price_observations(review_status, kind, observation_date DESC);

-- ───────────────────────────── Sync + quarantine ─────────────────────────────
CREATE TABLE sync_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id UUID NOT NULL REFERENCES data_sources(id) ON DELETE CASCADE,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'running',
  records_fetched INTEGER NOT NULL DEFAULT 0,
  records_inserted INTEGER NOT NULL DEFAULT 0,
  records_updated INTEGER NOT NULL DEFAULT 0,
  records_rejected INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'
);

CREATE INDEX sync_runs_source_started_idx ON sync_runs(source_id, started_at DESC);

-- Provider-specific lock: at most one running sync per data source.
CREATE UNIQUE INDEX sync_runs_one_running_per_source
  ON sync_runs(source_id) WHERE status = 'running';

CREATE TABLE quarantined_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id UUID NOT NULL REFERENCES data_sources(id) ON DELETE CASCADE,
  external_id TEXT,
  raw_payload JSONB NOT NULL,
  validation_errors JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  resolved_by UUID,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX quarantined_records_source_status_idx
  ON quarantined_records(source_id, status, created_at DESC);

-- ───────────────────────────── Admin / audit ─────────────────────────────
CREATE TABLE admin_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), -- equals Supabase auth.users.id when Supabase Auth is used
  email TEXT UNIQUE NOT NULL,
  full_name TEXT,
  role admin_role NOT NULL DEFAULT 'viewer',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  -- Local bootstrap fallback only (scrypt hash); not used when Supabase Auth verifies the user.
  password_hash TEXT,
  -- TOTP MFA. mfa_secret is AES-256-GCM encrypted by the application before storage.
  -- mfa_enabled becomes TRUE only after the administrator confirms a valid code.
  mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  mfa_secret TEXT,
  mfa_last_used_step BIGINT,
  -- Persistent brute-force lockout (also enforced in-memory per process).
  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE admin_audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id UUID NOT NULL,
  admin_email TEXT,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id UUID,
  details JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX admin_audit_log_created_idx ON admin_audit_log(created_at DESC);

-- ───────────────────────────── Row level security ─────────────────────────────
-- If Supabase's public REST API is exposed, RLS prevents anon/authenticated
-- clients from reading pending/rejected data or writing anything directly.
-- The Next.js backend connects with the database owner / service role.
ALTER TABLE data_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE freshness_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_aliases ENABLE ROW LEVEL SECURITY;
ALTER TABLE markets ENABLE ROW LEVEL SECURITY;
ALTER TABLE source_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE source_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE price_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE price_observation_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE quarantined_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_audit_log ENABLE ROW LEVEL SECURITY;

-- Public API reads go through Next.js route handlers, not PostgREST.
-- These policies allow only approved observations + catalogue/source metadata
-- if a read-only Supabase anon client is ever introduced.
CREATE POLICY "public read approved observations" ON price_observations
  FOR SELECT USING (review_status = 'approved');
CREATE POLICY "public read active products" ON products
  FOR SELECT USING (active = TRUE);
CREATE POLICY "public read active markets" ON markets
  FOR SELECT USING (active = TRUE);
CREATE POLICY "public read sources" ON data_sources
  FOR SELECT USING (TRUE);
CREATE POLICY "public read freshness policies" ON freshness_policies
  FOR SELECT USING (TRUE);
CREATE POLICY "public read aliases" ON product_aliases
  FOR SELECT USING (TRUE);
-- No INSERT/UPDATE/DELETE policies are granted to anon/authenticated roles.
-- All writes happen server-side via the database owner connection.
