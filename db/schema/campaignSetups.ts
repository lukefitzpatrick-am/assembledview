/**
 * campaign_setups (migration 0150). SQL is source of truth.
 * One row per campaign made by the Create campaign screen. A master with a row
 * here and no plan version is a campaign shell, not a failed save.
 * Read and written only by lib/campaignSetup/*.server.ts. RLS on; no ava_readonly grant.
 */
import { sql } from "drizzle-orm"
import { bigint, check, date, jsonb, pgTable, text, timestamp, unique, uniqueIndex } from "drizzle-orm/pg-core"

import { mediaPlanMasters } from "./planCore"

export type CampaignBriefFile = {
  name: string
  pathname: string
  size: number
  contentType: string
  uploadedAt: string
  filedAt?: string | null
  filedName?: string | null
  filedWebUrl?: string | null
  filedError?: string | null
  /** Set while one run is filing this file (a lock; a stale one is taken over after 10 minutes). */
  filingStartedAt?: string | null
}

export const campaignSetups = pgTable(
  "campaign_setups",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    masterId: bigint("master_id", { mode: "number" })
      .notNull()
      .references(() => mediaPlanMasters.id),
    mbaNumber: text("mba_number").notNull(),
    requestId: text("request_id").notNull(),
    accountLeadEmail: text("account_lead_email").notNull(),
    teamEmails: text("team_emails").array().notNull().default(sql`'{}'`),
    responseDueOn: date("response_due_on", { mode: "string" }).notNull(),
    approvalDueOn: date("approval_due_on", { mode: "string" }),
    howBriefed: text("how_briefed"),
    teamsSkippedReason: text("teams_skipped_reason"),
    briefFiles: jsonb("brief_files").$type<CampaignBriefFile[]>().notNull().default(sql`'[]'::jsonb`),
    briefConfirmedAt: timestamp("brief_confirmed_at", { withTimezone: true, mode: "string" }),
    briefConfirmedBy: text("brief_confirmed_by"),
    createdByEmail: text("created_by_email").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    unique("campaign_setups_master_uq").on(table.masterId),
    unique("campaign_setups_request_uq").on(table.requestId),
    uniqueIndex("campaign_setups_mba_active_uq").on(table.mbaNumber).where(sql`archived_at IS NULL`),
    check("campaign_setups_mba_lower_check", sql`${table.mbaNumber} = lower(btrim(${table.mbaNumber})) AND ${table.mbaNumber} <> ''`),
    check("campaign_setups_how_briefed_check", sql`${table.howBriefed} IS NULL OR ${table.howBriefed} IN ('email', 'meeting', 'other')`),
    check("campaign_setups_skip_reason_check", sql`${table.teamsSkippedReason} IS NULL OR btrim(${table.teamsSkippedReason}) <> ''`),
    check("campaign_setups_team_check", sql`cardinality(${table.teamEmails}) <= 10`),
    check("campaign_setups_brief_files_check", sql`jsonb_typeof(${table.briefFiles}) = 'array'`),
  ],
)
