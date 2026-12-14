/**
 * Campaign task seeding — pure plumbing. No route, UI, or create-trigger.
 *
 * Idempotent on (mba_number, source, label). Past-due rows are created FLAGGED,
 * never skipped. Due dates use Australia/Sydney civil days.
 */

import "server-only"

import { and, eq, isNull } from "drizzle-orm"

import { db, type Db } from "@/db"
import { tasks } from "@/db/schema/codex"
import { createTask, type CreateTaskInput } from "@/lib/codex/repo"
import type { CodexTask } from "@/lib/codex/types"
import { melbourneParts } from "@/lib/dates/melbourne"
import { expandSeedDueDates, type CampaignSeedProfile } from "@/lib/codex/seedProfile"

export {
  CAMPAIGN_PROFILE,
  PRE_RESPONSE_LABELS,
  eachMonthEndYmd,
  expandSeedDueDates,
  type CampaignSeedProfile,
  type ExpandedSeedRow,
  type SeedDueRelativeTo,
  type SeedTaskRow,
} from "@/lib/codex/seedProfile"

export const SEED_PAST_DUE_FLAG = "[codex-seed-flag:past-due]"

export type SeedActor = {
  email: string
  name?: string | null
}

export type SeedTasksForCampaignArgs = {
  mbaNumber: string
  clientId: number
  campaignStart: string
  campaignEnd: string
  profile: CampaignSeedProfile
  actor: SeedActor
  /**
   * Create campaign (phase A): the date the response is due to the client.
   * When set, the pre-response rows are dated from it instead of the start.
   */
  responseDue?: string | null
  /** Injectable for tests — overdue uses Sydney civil today of this instant. */
  now?: Date
}

export type SeedTasksResult = {
  created: CodexTask[]
  skipped: Array<{ label: string; existingId: number }>
  flaggedPastDue: CodexTask[]
}


function buildDescription(args: {
  ownerRole: string
  pastDue: boolean
}): string {
  const lines: string[] = []
  if (args.pastDue) lines.push(SEED_PAST_DUE_FLAG)
  lines.push(`Owner role: ${args.ownerRole}`)
  return lines.join("\n")
}

async function findExistingSeededTask(
  args: { mbaNumber: string; source: string; label: string },
  database: Db
): Promise<{ id: number } | null> {
  const [row] = await database
    .select({ id: tasks.id })
    .from(tasks)
    .where(
      and(
        eq(tasks.mbaNumber, args.mbaNumber),
        eq(tasks.source, args.source),
        eq(tasks.title, args.label),
        isNull(tasks.deletedAt)
      )
    )
    .limit(1)
  return row ? { id: Number(row.id) } : null
}

/**
 * Seed tasks for a campaign from a profile. Idempotent on
 * (mba_number, source, label). Does not wire into campaign create.
 */
export async function seedTasksForCampaign(
  args: SeedTasksForCampaignArgs,
  database: Db = db
): Promise<SeedTasksResult> {
  const now = args.now ?? new Date()
  const sydneyToday = melbourneParts(now).ymd
  const expanded = expandSeedDueDates({
    profile: args.profile,
    campaignStart: args.campaignStart,
    campaignEnd: args.campaignEnd,
    responseDue: args.responseDue,
  })

  const created: CodexTask[] = []
  const skipped: SeedTasksResult["skipped"] = []
  const flaggedPastDue: CodexTask[] = []

  const actorEmail = args.actor.email.trim().toLowerCase()

  for (const row of expanded) {
    const existing = await findExistingSeededTask(
      {
        mbaNumber: args.mbaNumber,
        source: row.source,
        label: row.label,
      },
      database
    )
    if (existing) {
      skipped.push({ label: row.label, existingId: existing.id })
      continue
    }

    const pastDue = row.dueYmd < sydneyToday
    const input: CreateTaskInput = {
      title: row.label,
      clientId: args.clientId,
      mbaNumber: args.mbaNumber,
      dueDate: row.dueYmd,
      source: row.source,
      description: buildDescription({
        ownerRole: row.ownerRole,
        pastDue,
      }),
      status: "todo",
      priority: "normal",
      createdByEmail: actorEmail,
      actorKind: "system",
    }

    const task = await createTask(input, actorEmail, database)
    created.push(task)
    if (pastDue) flaggedPastDue.push(task)
  }

  return { created, skipped, flaggedPastDue }
}
