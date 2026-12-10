/**
 * m365_links (migration 0143). SQL is source of truth.
 * One row per link between an AV record and Microsoft 365: a client's Team
 * and site, a campaign's channel and folder, or a root folder a person marked
 * "not a campaign", or a Team a person marked "not a client" (0147). Phase 0 only matches and links what already exists; it
 * makes nothing in Microsoft 365. Unlink archives the row (never deleted).
 * Read and written only by lib/m365/links/store.server.ts. RLS on; no ava_readonly grant.
 */
import { sql } from "drizzle-orm"
import { bigint, check, index, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"

export const m365Links = pgTable(
  "m365_links",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    /** client | campaign | not_a_campaign | not_a_client (0147) */
    recordType: text("record_type").notNull(),
    /** client: lower client code; campaign: the master's MBA spelling; not_a_campaign: the folder's item id; not_a_client: the Team id. */
    recordKey: text("record_key").notNull(),
    /** Lower client code of the Team the link sits in. Null only for not_a_client (0147). */
    clientCode: text("client_code"),
    teamId: text("team_id"),
    channelId: text("channel_id"),
    driveId: text("drive_id"),
    itemId: text("item_id"),
    name: text("name").notNull(),
    webUrl: text("web_url").notNull(),
    channelWebUrl: text("channel_web_url"),
    /** matched (by the scan) | person (picked by an admin) | created (AV made it, 0149) */
    linkedBy: text("linked_by").notNull(),
    createdByEmail: text("created_by_email").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true, mode: "string" }),
    archivedByEmail: text("archived_by_email"),
    /** ready | pending (AV is making it) | failed (last_error; Retry finishes it). 0149. */
    status: text("status").notNull().default("ready"),
    lastError: text("last_error"),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("m365_links_active_record_uq")
      .on(table.recordType, sql`lower(${table.recordKey})`)
      .where(sql`${table.archivedAt} IS NULL`),
    index("m365_links_client_code_idx").on(table.clientCode),
    check("m365_links_record_type_check", sql`${table.recordType} IN ('client', 'campaign', 'not_a_campaign', 'not_a_client')`),
    check("m365_links_linked_by_check", sql`${table.linkedBy} IN ('matched', 'person', 'created')`),
    check("m365_links_status_check", sql`${table.status} IN ('ready', 'pending', 'failed')`),
    check(
      "m365_links_client_code_check",
      sql`(${table.recordType} = 'not_a_client' AND ${table.clientCode} IS NULL) OR (${table.recordType} <> 'not_a_client' AND ${table.clientCode} IS NOT NULL AND ${table.clientCode} = lower(btrim(${table.clientCode})) AND ${table.clientCode} <> '')`,
    ),
  ],
)
