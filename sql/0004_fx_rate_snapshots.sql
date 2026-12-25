-- =============================================================================
-- Live FX rate snapshots (RWF base).
-- Each row is a real provider fetch used for the public currency switcher's
-- fallback and for rate analytics (percentage change versus the prior snapshot).
-- Rates are never seeded or hardcoded here; rows are written only by the
-- server-side FX service.
-- =============================================================================

CREATE TABLE IF NOT EXISTS fx_rate_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  base_currency CHAR(3) NOT NULL DEFAULT 'RWF',
  provider TEXT NOT NULL,
  provider_url TEXT,
  provider_updated_at TIMESTAMPTZ,
  next_update_at TIMESTAMPTZ,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  units_per_rwf JSONB NOT NULL,
  rwf_per_unit JSONB NOT NULL,
  change_pct JSONB NOT NULL DEFAULT '{}'::jsonb,
  previous_fetched_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS fx_rate_snapshots_fetched_at_idx ON fx_rate_snapshots (fetched_at DESC);

ALTER TABLE fx_rate_snapshots ENABLE ROW LEVEL SECURITY;

CREATE POLICY "public read fx rate snapshots" ON fx_rate_snapshots
  FOR SELECT USING (TRUE);
-- No INSERT/UPDATE/DELETE policies: writes happen only through the server-side
-- database owner connection in src/services/fx-service.ts.
