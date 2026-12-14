/**
 * opportunities + opportunity_stage_events (0162). SQL is source of truth.
 * New business (NB1, Q360-369): one row per pitch or prospect, with its New
 * Business Team channel and folder. value_cents is expected total billing,
 * ex GST. Archive, never delete. Read and written only by
 * lib/newBusiness/store.server.ts. RLS on; no ava_readonly grant. Staff only.
 */
import { sql } from "drizzle-orm"
import { bigint, boolean, check, date, index, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"

import { codexProjects } from "./codex"
import { clients } from "./ported"

export const opportunities = pgTable(
  "opportunities",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    name: text("name").notNull(),
    /** Set when it is new work for an existing client (Q362). */
    clientId: bigint("client_id", { mode: "number" }).references(() => clients.id, { onDelete: "set null" }),
    stage: text("stage").notNull().default("lead"),
    ownerEmail: text("owner_email").notNull(),
    /** Expected total billing, ex GST, cents (Q363). */
    valueCents: bigint("value_cents", { mode: "number" }),
    source: text("source"),
    nextStep: text("next_step"),
    nextStepDue: date("next_step_due", { mode: "string" }),
    nda: boolean("nda").notNull().default(false),
    notes: text("notes"),
    lostReason: text("lost_reason"),
    codexProjectId: bigint("codex_project_id", { mode: "number" }).references(() => codexProjects.id, { onDelete: "set null" }),
    teamsStatus: text("teams_status").notNull().default("none"),
    teamsError: text("teams_error"),
    teamId: text("team_id"),
    channelId: text("channel_id"),
    channelWebUrl: text("channel_web_url"),
    folderItemId: text("folder_item_id"),
    folderWebUrl: text("folder_web_url"),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    closedAt: timestamp("closed_at", { withTimezone: true, mode: "string" }),
    archivedAt: timestamp("archived_at", { withTimezone: true, mode: "string" }),
    archivedBy: text("archived_by"),
  },
  (table) => [
    uniqueIndex("opportunities_channel_uq").on(table.channelId).where(sql`channel_id IS NOT NULL AND archived_at IS NULL`),
    index("opportunities_stage_idx").on(table.stage).where(sql`archived_at IS NULL`),
    check("opportunities_name_check", sql`char_length(btrim(${table.name})) BETWEEN 1 AND 120`),
    check("opportunities_stage_check", sql`${table.stage} IN ('lead', 'rfp', 'pitch', 'won', 'lost')`),
    check("opportunities_owner_check", sql`${table.ownerEmail} = lower(btrim(${table.ownerEmail})) AND char_length(${table.ownerEmail}) BETWEEN 3 AND 320`),
    check("opportunities_value_check", sql`${table.valueCents} IS NULL OR ${table.valueCents} >= 0`),
    check("opportunities_source_check", sql`${table.source} IS NULL OR ${table.source} IN ('referral', 'tender', 'inbound', 'outbound')`),
    check("opportunities_next_step_check", sql`${table.nextStep} IS NULL OR char_length(${table.nextStep}) <= 300`),
    check("opportunities_notes_check", sql`${table.notes} IS NULL OR char_length(${table.notes}) <= 4000`),
    check("opportunities_lost_reason_check", sql`${table.lostReason} IS NULL OR char_length(${table.lostReason}) <= 500`),
    check("opportunities_teams_status_check", sql`${table.teamsStatus} IN ('none', 'pending', 'ready', 'failed', 'linked')`),
  ],
)

export const opportunityStageEvents = pgTable(
  "opportunity_stage_events",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    opportunityId: bigint("opportunity_id", { mode: "number" })
      .notNull()
      .references(() => opportunities.id, { onDelete: "cascade" }),
    fromStage: text("from_stage"),
    toStage: text("to_stage").notNull(),
    changedBy: text("changed_by").notNull(),
    changedAt: timestamp("changed_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [index("opportunity_stage_events_opp_idx").on(table.opportunityId, table.changedAt)],
)
