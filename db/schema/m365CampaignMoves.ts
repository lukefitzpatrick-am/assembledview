/**
 * m365_campaign_moves and m365_previous_campaign_clients (migration 0167). SQL is source of truth.
 * The zz Previous Campaigns rule (Luke, Q490 to Q499, 15 Dec 2026): each move
 * of a campaign folder into "zz Previous Campaigns / FY<yy>" and the archive
 * of its channel, and the clients the daily rule is turned on for. Move back
 * sets undone_at (never deleted). Turning a client off sets turned_off_at.
 * Read and written only by lib/m365/links/previousCampaigns.server.ts. RLS on; no ava_readonly grant.
 */
import { sql } from "drizzle-orm"
import { bigint, boolean, check, index, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"

export const m365CampaignMoves = pgTable(
  "m365_campaign_moves",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    mbaNumber: text("mba_number").notNull(),
    clientCode: text("client_code").notNull(),
    /** cancelled | ended (end date on the published plan more than 6 months ago) | person (Move pressed) */
    reason: text("reason").notNull(),
    teamId: text("team_id").notNull(),
    channelId: text("channel_id").notNull(),
    sitePath: text("site_path").notNull(),
    itemId: text("item_id").notNull(),
    folderName: text("folder_name").notNull(),
    fy: text("fy").notNull(),
    fromParentId: text("from_parent_id").notNull(),
    toParentId: text("to_parent_id").notNull(),
    fromWebUrl: text("from_web_url").notNull(),
    toWebUrl: text("to_web_url").notNull(),
    channelArchived: boolean("channel_archived").notNull().default(false),
    lastError: text("last_error"),
    /** A person's email, or "daily rule". */
    movedBy: text("moved_by").notNull(),
    movedAt: timestamp("moved_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    undoneAt: timestamp("undone_at", { withTimezone: true, mode: "string" }),
    undoneByEmail: text("undone_by_email"),
  },
  (table) => [
    uniqueIndex("m365_campaign_moves_active_uq").on(sql`lower(${table.mbaNumber})`).where(sql`${table.undoneAt} IS NULL`),
    index("m365_campaign_moves_mba_idx").on(sql`lower(${table.mbaNumber})`, table.id.desc()),
    index("m365_campaign_moves_moved_at_idx").on(table.movedAt.desc()),
    check("m365_campaign_moves_reason_check", sql`${table.reason} IN ('cancelled', 'ended', 'person')`),
  ],
)

export const m365PreviousCampaignClients = pgTable(
  "m365_previous_campaign_clients",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    clientCode: text("client_code").notNull(),
    turnedOnBy: text("turned_on_by").notNull(),
    turnedOnAt: timestamp("turned_on_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    turnedOffAt: timestamp("turned_off_at", { withTimezone: true, mode: "string" }),
    turnedOffBy: text("turned_off_by"),
  },
  (table) => [
    uniqueIndex("m365_previous_campaign_clients_on_uq").on(table.clientCode).where(sql`${table.turnedOffAt} IS NULL`),
    check("m365_previous_campaign_clients_code_check", sql`${table.clientCode} = lower(btrim(${table.clientCode})) AND ${table.clientCode} <> ''`),
  ],
)
