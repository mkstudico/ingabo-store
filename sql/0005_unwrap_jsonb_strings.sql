-- =============================================================================
-- Unwrap JSONB values that were double-encoded as JSON strings by earlier
-- collector/ingestion writes (e.g. data_quality = '"{\"note\":...}"' instead of
-- '{"note":...}'). All values were produced by JSON.stringify, so the inner
-- string is valid JSON. Rows already stored as objects are left untouched.
-- =============================================================================

UPDATE price_observations
SET data_quality = CASE WHEN jsonb_typeof(data_quality) = 'string' THEN (data_quality #>> '{}')::jsonb ELSE data_quality END
WHERE jsonb_typeof(data_quality) = 'string';

UPDATE source_records
SET payload = CASE WHEN jsonb_typeof(payload) = 'string' THEN (payload #>> '{}')::jsonb ELSE payload END
WHERE jsonb_typeof(payload) = 'string';

UPDATE quarantined_records
SET raw_payload = CASE WHEN jsonb_typeof(raw_payload) = 'string' THEN (raw_payload #>> '{}')::jsonb ELSE raw_payload END
WHERE jsonb_typeof(raw_payload) = 'string';

UPDATE quarantined_records
SET validation_errors = CASE WHEN jsonb_typeof(validation_errors) = 'string' THEN (validation_errors #>> '{}')::jsonb ELSE validation_errors END
WHERE jsonb_typeof(validation_errors) = 'string';

UPDATE sync_runs
SET metadata = CASE WHEN jsonb_typeof(metadata) = 'string' THEN (metadata #>> '{}')::jsonb ELSE metadata END
WHERE jsonb_typeof(metadata) = 'string';

UPDATE source_documents
SET extraction = CASE WHEN jsonb_typeof(extraction) = 'string' THEN (extraction #>> '{}')::jsonb ELSE extraction END
WHERE extraction IS NOT NULL AND jsonb_typeof(extraction) = 'string';

UPDATE admin_audit_log
SET details = CASE WHEN jsonb_typeof(details) = 'string' THEN (details #>> '{}')::jsonb ELSE details END
WHERE jsonb_typeof(details) = 'string';

UPDATE fx_rate_snapshots
SET change_pct = CASE WHEN jsonb_typeof(change_pct) = 'string' THEN (change_pct #>> '{}')::jsonb ELSE change_pct END
WHERE jsonb_typeof(change_pct) = 'string';
