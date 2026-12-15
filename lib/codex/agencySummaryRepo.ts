/**
 * Agency summary store (Q670, Q675-677): the active team with their task hours
 * a week (0173) and the open-task rows from `agencyRows`, built into the
 * By client and By person tables.
 */
import "server-only"

import { asc, eq } from "drizzle-orm"

import { db, schema, type Db } from "@/db"
import { agencyWeek, buildAgencySummary, type AgencySummary } from "@/lib/codex/agencySummary"
import { agencyRows } from "@/lib/codex/repo"
import { rosterDisplayName } from "@/lib/codex/rosterResolve"

export async function loadAgencySummary(viewerEmail: string, now: Date = new Date(), database: Db = db): Promise<AgencySummary> {
  const week = agencyWeek(now)
  const people = await database
    .select({ email: schema.teamMembers.email, name: schema.teamMembers.name, hours: schema.teamMembers.taskHoursPerWeek })
    .from(schema.teamMembers)
    .where(eq(schema.teamMembers.active, true))
    .orderBy(asc(schema.teamMembers.name))
  const rows = await agencyRows(viewerEmail, week, database)
  return buildAgencySummary(
    rows,
    people.map((p) => ({ email: p.email, name: rosterDisplayName(p), hours: Number(p.hours ?? 30) })),
    week.today,
    week.weekEnd
  )
}
