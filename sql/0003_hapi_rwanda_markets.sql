-- =============================================================================
-- Ingabo Store — WFP / HDX HAPI Rwanda market coverage
--
-- The HDX HAPI food-price market monitor publishes Rwanda (RWA) retail prices
-- for the markets below. Ingestion only accepts records for markets that exist
-- in this table, so the markets are registered explicitly before collection.
-- Source dataset: WFP Global Food Prices — CC BY-IGO (attribution required).
-- =============================================================================

INSERT INTO markets (slug, name, district, province, country_code, active) VALUES
  ('bubare',           'Bubare',           'Gatsibo',     'Eastern Province',  'RWA', TRUE),
  ('gasarenda',        'Gasarenda',        'Nyamagabe',   'Southern Province', 'RWA', TRUE),
  ('gatore',           'Gatore',           'Kirehe',      'Eastern Province',  'RWA', TRUE),
  ('gatunda',          'Gatunda',          'Gisagara',    'Southern Province', 'RWA', TRUE),
  ('gisagara',         'Gisagara',         'Gisagara',    'Southern Province', 'RWA', TRUE),
  ('kabacuzi',         'Kabacuzi',         'Nyamagabe',   'Southern Province', 'RWA', TRUE),
  ('kabeza',           'Kabeza',           'Kirehe',      'Eastern Province',  'RWA', TRUE),
  ('kabuga',           'Kabuga',           'Gisagara',    'Southern Province', 'RWA', TRUE),
  ('karongi',          'Karongi',          'Karongi',     'Western Province',  'RWA', TRUE),
  ('kibirizi',         'Kibirizi',         'Gisagara',    'Southern Province', 'RWA', TRUE),
  ('kigeme',           'Kigeme',           'Nyamagabe',   'Southern Province', 'RWA', TRUE),
  ('kigeme-camp',      'Kigeme (Camp)',    'Nyamagabe',   'Southern Province', 'RWA', TRUE),
  ('kigufi',           'Kigufi',           'Kirehe',      'Eastern Province',  'RWA', TRUE),
  ('kivuruga',         'Kivuruga',         'Karongi',     'Western Province',  'RWA', TRUE),
  ('kiyanzi',          'Kiyanzi',          'Kirehe',      'Eastern Province',  'RWA', TRUE),
  ('kiziba-camp',      'Kiziba (Camp)',    'Karongi',     'Western Province',  'RWA', TRUE),
  ('mahama-camp',      'Mahama (Camp)',    'Kirehe',      'Eastern Province',  'RWA', TRUE),
  ('mubuga',           'Mubuga',           'Karongi',     'Western Province',  'RWA', TRUE),
  ('mugera',           'Mugera',           'Gatsibo',     'Eastern Province',  'RWA', TRUE),
  ('mugombwa',         'Mugombwa',         'Gisagara',    'Southern Province', 'RWA', TRUE),
  ('mugombwa-camp',    'Mugombwa (Camp)',  'Gisagara',    'Southern Province', 'RWA', TRUE),
  ('mulindi',          'Mulindi',          'Nyarugenge',  'Kigali City',       'RWA', TRUE),
  ('munini',           'Munini',           'Kirehe',      'Eastern Province',  'RWA', TRUE),
  ('nganda',           'Nganda',           'Kirehe',      'Eastern Province',  'RWA', TRUE),
  ('ngarama',          'Ngarama',          'Gatsibo',     'Eastern Province',  'RWA', TRUE),
  ('ntungaruze',       'Ntungaruze',       'Gatsibo',     'Eastern Province',  'RWA', TRUE),
  ('nyabiheke-camp',   'Nyabiheke (Camp)', 'Gatsibo',     'Eastern Province',  'RWA', TRUE),
  ('nyagahanga',       'Nyagahanga',       'Gatsibo',     'Eastern Province',  'RWA', TRUE),
  ('nyakarambi',       'Nyakarambi',       'Kirehe',      'Eastern Province',  'RWA', TRUE),
  ('nyamugari',        'Nyamugari',        'Kirehe',      'Eastern Province',  'RWA', TRUE),
  ('rubengera',        'Rubengera',        'Karongi',     'Western Province',  'RWA', TRUE),
  ('rushonga',         'Rushonga',         'Kirehe',      'Eastern Province',  'RWA', TRUE)
ON CONFLICT (slug) DO UPDATE
  SET district = EXCLUDED.district,
      province = EXCLUDED.province,
      active = TRUE;

UPDATE data_sources
SET status = 'active',
    base_url = 'https://hapi.humdata.org/api/v2',
    license_name = 'WFP Global Food Prices — CC BY-IGO (attribution: WFP / HDX HAPI)',
    attribution_text = 'Source: WFP / HDX HAPI (CC BY-IGO)',
    redistribution_approved = TRUE,
    update_frequency = 'Daily coverage check; monthly survey rounds'
WHERE code = 'hapi';
