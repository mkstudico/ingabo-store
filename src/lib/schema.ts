import {
  boolean,
  char,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

export const sourceStatusEnum = pgEnum("source_status", [
  "active",
  "paused",
  "not_configured",
  "error",
]);
export const observationKindEnum = pgEnum("observation_kind", [
  "market_observation",
  "official_tariff",
  "international_benchmark",
  "statistical_series",
]);
export const priceChannelEnum = pgEnum("price_channel", [
  "farmgate",
  "wholesale",
  "retail",
  "regulated_maximum",
  "benchmark",
  "unknown",
]);
export const reviewStatusEnum = pgEnum("review_status", [
  "pending",
  "approved",
  "rejected",
  "needs_review",
]);
export const adminRoleEnum = pgEnum("admin_role", ["super_admin", "data_admin", "viewer"]);
export const freshnessModeEnum = pgEnum("freshness_mode", [
  "daily",
  "monthly",
  "tariff",
  "historical",
  "contextual",
]);

export const dataSources = pgTable("data_sources", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  baseUrl: text("base_url"),
  status: sourceStatusEnum("status").notNull().default("not_configured"),
  authSecretName: text("auth_secret_name"),
  licenseName: text("license_name"),
  attributionText: text("attribution_text"),
  redistributionApproved: boolean("redistribution_approved").notNull().default(false),
  updateFrequency: text("update_frequency"),
  lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
  lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
  lastObservationDate: date("last_observation_date"),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const freshnessPolicies = pgTable(
  "freshness_policies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => dataSources.id, { onDelete: "cascade" }),
    kind: observationKindEnum("kind").notNull(),
    mode: freshnessModeEnum("mode").notNull(),
    maxAgeDays: integer("max_age_days"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("freshness_policies_source_kind_key").on(t.sourceId, t.kind)],
);

export const products = pgTable("products", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  category: text("category").notNull(),
  defaultUnit: text("default_unit").notNull(),
  description: text("description"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const productAliases = pgTable(
  "product_aliases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    sourceId: uuid("source_id").references(() => dataSources.id, { onDelete: "cascade" }),
    sourceProductId: text("source_product_id"),
    sourceProductName: text("source_product_name").notNull(),
    variety: text("variety"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("product_aliases_source_id_source_product_id_key").on(t.sourceId, t.sourceProductId)],
);

export const markets = pgTable("markets", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  district: text("district"),
  province: text("province"),
  countryCode: char("country_code").notNull().default("RWA"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sourceRecords = pgTable(
  "source_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => dataSources.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    recordType: text("record_type").notNull(),
    payload: jsonb("payload").notNull(),
    payloadHash: text("payload_hash").notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("source_records_source_external_type_key").on(t.sourceId, t.externalId, t.recordType)],
);

export const sourceDocuments = pgTable(
  "source_documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => dataSources.id, { onDelete: "cascade" }),
    documentUrl: text("document_url").notNull(),
    documentTitle: text("document_title"),
    documentDate: date("document_date"),
    contentHash: text("content_hash").notNull(),
    storagePath: text("storage_path"),
    extraction: jsonb("extraction"),
    reviewStatus: reviewStatusEnum("review_status").notNull().default("pending"),
    discoveredAt: timestamp("discovered_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("source_documents_source_id_content_hash_key").on(t.sourceId, t.contentHash)],
);

export const priceObservations = pgTable(
  "price_observations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => dataSources.id),
    sourceRecordId: uuid("source_record_id").references(() => sourceRecords.id),
    sourceDocumentId: uuid("source_document_id").references(() => sourceDocuments.id),
    externalId: text("external_id").notNull(),
    productId: uuid("product_id").references(() => products.id),
    marketId: uuid("market_id").references(() => markets.id),
    kind: observationKindEnum("kind").notNull(),
    channel: priceChannelEnum("channel").notNull().default("unknown"),
    price: numeric("price", { precision: 20, scale: 6 }).notNull(),
    currency: char("currency").notNull(),
    unit: text("unit").notNull(),
    originalPrice: numeric("original_price", { precision: 20, scale: 6 }),
    originalCurrency: char("original_currency"),
    variety: text("variety"),
    grade: text("grade"),
    observationDate: date("observation_date"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }),
    effectiveTo: timestamp("effective_to", { withTimezone: true }),
    retrievedAt: timestamp("retrieved_at", { withTimezone: true }).notNull().defaultNow(),
    sourceName: text("source_name"),
    sourceUrl: text("source_url"),
    dataQuality: jsonb("data_quality").notNull().default({}),
    reviewStatus: reviewStatusEnum("review_status").notNull().default("pending"),
    approvedBy: uuid("approved_by"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    rejectedReason: text("rejected_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("price_observations_source_id_external_id_key").on(t.sourceId, t.externalId)],
);

export const syncRuns = pgTable("sync_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  sourceId: uuid("source_id")
    .notNull()
    .references(() => dataSources.id, { onDelete: "cascade" }),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  status: text("status").notNull().default("running"),
  recordsFetched: integer("records_fetched").notNull().default(0),
  recordsInserted: integer("records_inserted").notNull().default(0),
  recordsUpdated: integer("records_updated").notNull().default(0),
  recordsRejected: integer("records_rejected").notNull().default(0),
  errorMessage: text("error_message"),
  metadata: jsonb("metadata").notNull().default({}),
});

export const quarantinedRecords = pgTable("quarantined_records", {
  id: uuid("id").primaryKey().defaultRandom(),
  sourceId: uuid("source_id")
    .notNull()
    .references(() => dataSources.id, { onDelete: "cascade" }),
  externalId: text("external_id"),
  rawPayload: jsonb("raw_payload").notNull(),
  validationErrors: jsonb("validation_errors").notNull(),
  status: text("status").notNull().default("open"),
  resolvedBy: uuid("resolved_by"),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const adminUsers = pgTable("admin_users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  fullName: text("full_name"),
  role: adminRoleEnum("role").notNull().default("viewer"),
  active: boolean("active").notNull().default(true),
  passwordHash: text("password_hash"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const adminAuditLog = pgTable(
  "admin_audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    adminUserId: uuid("admin_user_id").notNull(),
    adminEmail: text("admin_email"),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id"),
    details: jsonb("details").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("admin_audit_log_created_idx").on(t.createdAt)],
);
