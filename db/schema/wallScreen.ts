/**
 * Wall screen (migrations 0155 and 0156, markers 0135_wall_screen and 0136_screen_optimisations). SQL is source of truth. One aggregate
 * snapshot per build (no dollar amounts, wall screen D1) and the signed,
 * revocable device links that open the screen (D6). Read and written only
 * through lib/screen/store.server.ts, behind the switch wall_screen, which
 * needs the marker 0135_wall_screen. RLS on; no ava_readonly grant.
 */
import { sql } from "drizzle-orm"
import { bigint, check, date, index, integer, jsonb, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core"

export const screenSnapshots = pgTable(
  "screen_snapshots",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    builtAt: timestamp("built_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    /** `ScreenSnapshot` (lib/screen/types.ts). Never holds a money field. */
    payload: jsonb("payload").notNull(),
    durationMs: integer("duration_ms"),
  },
  (table) => [
    index("screen_snapshots_built_at_idx").on(table.builtAt.desc()),
    check("screen_snapshots_payload_check", sql`jsonb_typeof(${table.payload}) = 'object'`),
  ],
)

export const screenLinks = pgTable(
  "screen_links",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    label: text("label").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    /** Lowercase email of the admin who made it. */
    createdBy: text("created_by").notNull(),
    /** Null = no expiry. */
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "string" }),
    revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "string" }),
    revokedBy: text("revoked_by"),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    check("screen_links_label_check", sql`char_length(btrim(${table.label})) BETWEEN 1 AND 80`),
    check("screen_links_revoked_pair_check", sql`(${table.revokedAt} IS NULL) = (${table.revokedBy} IS NULL)`),
  ],
)

/**
 * Changes made by people per day, platform and ad account (D4, 0136). Filled
 * by the admin import of connector pulls ('connector_import') until the Ava
 * change log reader writes it ('ava'). No person's name, no money.
 */
export const screenOptimisationDays = pgTable(
  "screen_optimisation_days",
  {
    day: date("day", { mode: "string" }).notNull(),
    /** 'google_ads' | 'meta' */
    platform: text("platform").notNull(),
    /** Digits and dashes only (Google 123-456-7890, Meta numeric). */
    accountId: text("account_id").notNull(),
    accountName: text("account_name").notNull(),
    humanChanges: integer("human_changes").notNull(),
    /** 'connector_import' | 'ava' */
    source: text("source").notNull(),
    importedAt: timestamp("imported_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    /** Lowercase email of the admin who imported it, or 'ava'. */
    importedBy: text("imported_by").notNull(),
  },
  (table) => [
    primaryKey({ name: "screen_optimisation_days_pkey", columns: [table.day, table.platform, table.accountId] }),
    check("screen_optimisation_days_platform_check", sql`${table.platform} IN ('google_ads', 'meta')`),
    check("screen_optimisation_days_account_id_check", sql`${table.accountId} ~ '^[0-9-]{1,40}$'`),
    check("screen_optimisation_days_account_name_check", sql`char_length(btrim(${table.accountName})) BETWEEN 1 AND 120`),
    check("screen_optimisation_days_changes_check", sql`${table.humanChanges} >= 0`),
    check("screen_optimisation_days_source_check", sql`${table.source} IN ('connector_import', 'ava')`),
  ],
)
