-- =============================================================================
-- Ingabo Store — seed catalogue, markets, sources and freshness policies
-- Idempotent: safe to re-run.
-- =============================================================================

-- ───────────────────────────── Products ─────────────────────────────
INSERT INTO products (slug, name, category, default_unit, description) VALUES
  ('coffee',            'Coffee',             'Agriculture', 'kg',     'Agricultural producer prices and international benchmarks for coffee.'),
  ('tea',               'Tea',                'Agriculture', 'kg',     'Agricultural producer prices and international benchmarks for tea.'),
  ('cocoa',             'Cocoa',              'Agriculture', 'kg',     'International cocoa benchmarks.'),
  ('wheat',             'Wheat',              'Agriculture', 'kg',     'Wheat producer prices and international benchmarks.'),
  ('maize',             'Maize',              'Agriculture', 'kg',     'Maize market observations, producer prices and benchmarks.'),
  ('rice',              'Rice',               'Food',        'kg',     'Rice market prices.'),
  ('beans',             'Beans',              'Food',        'kg',     'Beans market prices.'),
  ('potatoes',          'Potatoes',           'Food',        'kg',     'Potato market prices.'),
  ('tomatoes',          'Tomatoes',           'Food',        'kg',     'Tomato market prices.'),
  ('onions',            'Onions',             'Food',        'kg',     'Onion market prices.'),
  ('cooking-oil',       'Cooking oil',        'Food',        'litre',  'Cooking oil market prices.'),
  ('sugar',             'Sugar',              'Food',        'kg',     'Sugar market prices.'),
  ('flour',             'Flour',              'Food',        'kg',     'Flour market prices.'),
  ('fruits-vegetables', 'Fruits & vegetables', 'Food',       'kg',     'Fruit and vegetable market prices (source-specific units).'),
  ('petrol',            'Petrol',             'Fuel',        'litre',  'Regulated petrol pump tariff.'),
  ('diesel',            'Diesel',             'Fuel',        'litre',  'Regulated diesel pump tariff.'),
  ('kerosene',          'Kerosene',           'Fuel',        'litre',  'Regulated kerosene tariff.'),
  ('lpg',               'LPG / cooking gas',  'Energy',      'kg',     'Regulated LPG tariff (source-specific cylinder sizes preserved).'),
  ('cpi',               'Consumer price index (CPI)', 'Statistics', 'index', 'National statistical context published by NISR. Not a retail market price.')
ON CONFLICT (slug) DO NOTHING;

-- ───────────────────────────── Markets ─────────────────────────────
INSERT INTO markets (slug, name, district, province, country_code) VALUES
  ('kimironko',  'Kimironko Market',  'Gasabo',      'Kigali City',      'RWA'),
  ('nyabugogo',  'Nyabugogo Market',  'Nyarugenge',  'Kigali City',      'RWA'),
  ('kicukiro',   'Kicukiro Market',   'Kicukiro',    'Kigali City',      'RWA'),
  ('nyarugenge', 'Nyarugenge Market', 'Nyarugenge',  'Kigali City',      'RWA'),
  ('musanze',    'Musanze Market',    'Musanze',     'Northern Province', 'RWA'),
  ('huye',       'Huye Market',       'Huye',        'Southern Province', 'RWA'),
  ('muhanga',    'Muhanga Market',    'Muhanga',     'Southern Province', 'RWA'),
  ('rubavu',     'Rubavu Market',     'Rubavu',      'Western Province',  'RWA'),
  ('rwamagana',  'Rwamagana Market',  'Rwamagana',   'Eastern Province',  'RWA'),
  ('nyagatare',  'Nyagatare Market',  'Nyagatare',   'Eastern Province',  'RWA')
ON CONFLICT (slug) DO NOTHING;

-- ───────────────────────────── Data sources ─────────────────────────────
INSERT INTO data_sources
  (code, name, description, base_url, status, auth_secret_name, license_name, attribution_text, redistribution_approved, update_frequency)
VALUES
  (
    'tangabid',
    'TangaBid',
    'Primary local agricultural market collector. Authenticated REST API with cursor/next pagination; prices are decimal strings.',
    'https://tangabid.com/api/v1/market-intelligence/',
    'not_configured',
    'TANGABID_API_KEY',
    'TangaBid Data Access Terms — commercial republication permission must be confirmed in writing.',
    'Source: TangaBid',
    FALSE,
    'Daily incremental with periodic wider reconciliation'
  ),
  (
    'hapi',
    'WFP / HDX HAPI',
    'Secondary food-price source. Only Rwanda (RWA) food-price records that are verified to exist are imported.',
    'https://hapi.humdata.org/api/v2',
    'active',
    'HAPI_APP_IDENTIFIER',
    'WFP Global Food Prices — CC BY-IGO (attribution: WFP / HDX HAPI)',
    'Source: WFP / HDX HAPI (CC BY-IGO)',
    TRUE,
    'Daily coverage check; monthly survey rounds'
  ),
  (
    'faostat',
    'FAOSTAT',
    'Historical agricultural producer prices and statistical series. Domain and dimension codes are discovered from FAOSTAT metadata at runtime.',
    'https://faostatservices.fao.org/api/v1',
    'not_configured',
    'FAOSTAT_USERNAME / FAOSTAT_PASSWORD',
    'FAOSTAT terms of use (CC BY-NC-SA 3.0 IGO) — confirm commercial use.',
    'Source: FAOSTAT (FAO)',
    FALSE,
    'Daily availability check; import on changes'
  ),
  (
    'worldbank',
    'World Bank Commodity Markets (Pink Sheet)',
    'Monthly international commodity benchmarks for coffee, tea, cocoa, wheat and maize. Downloaded only when a new workbook is detected.',
    'https://www.worldbank.org/en/research/commodity-markets',
    'active',
    NULL,
    'World Bank Open Data — CC BY 4.0',
    'Source: World Bank Commodity Markets (Pink Sheet)',
    TRUE,
    'Daily publication check; monthly data'
  ),
  (
    'rura',
    'RURA',
    'Official petrol, diesel, kerosene and LPG tariff publications. New PDFs are stored and candidate values are queued for human approval.',
    'https://www.rura.rw/publications/tariffs',
    'active',
    NULL,
    'RURA official publications — government public document',
    'Source: Rwanda Utilities Regulatory Authority (RURA)',
    TRUE,
    'Daily publication check'
  ),
  (
    'nisr',
    'NISR',
    'National statistical context (CPI and official releases). Treated as published statistical context, not a daily retail market feed.',
    'https://www.statistics.gov.rw/',
    'active',
    NULL,
    'NISR official publications',
    'Source: National Institute of Statistics of Rwanda (NISR)',
    TRUE,
    'Daily publication check'
  ),
  (
    'esoko',
    'e-Soko / MINAGRI',
    'Disabled until an authorized API, scheduled export, or official machine-readable feed is provided by MINAGRI.',
    NULL,
    'not_configured',
    'ESOKO_API_KEY',
    'Not licensed — awaiting authorized access.',
    'Source: e-Soko / MINAGRI',
    FALSE,
    'Disabled until authorized access is confirmed'
  )
ON CONFLICT (code) DO NOTHING;

-- ───────────────────────────── Freshness policies ─────────────────────────────
INSERT INTO freshness_policies (source_id, kind, mode, max_age_days, notes)
SELECT ds.id, p.kind::observation_kind, p.mode::freshness_mode, p.max_age_days, p.notes
FROM (VALUES
  ('tangabid',   'market_observation',        'daily',      3,    'Local market observations become stale after 3 days without a newer observation date.'),
  ('hapi',       'market_observation',        'daily',      7,    'HAPI food-price observations become stale after 7 days.'),
  ('faostat',    'statistical_series',        'historical', NULL, 'Historical producer-price statistics never expire; they are labelled as historical.'),
  ('worldbank',  'international_benchmark',   'monthly',    NULL, 'Valid for its published month; never presented as a daily observation.'),
  ('rura',       'official_tariff',           'tariff',     NULL, 'Applicable until effective_to or until a newer approved tariff replaces it.'),
  ('nisr',       'statistical_series',        'historical', NULL, 'Published national statistical context.'),
  ('esoko',      'market_observation',        'daily',      3,    'Inactive until authorized access is granted.')
) AS p(source_code, kind, mode, max_age_days, notes)
JOIN data_sources ds ON ds.code = p.source_code
ON CONFLICT (source_id, kind) DO NOTHING;
