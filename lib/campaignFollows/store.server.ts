/**
 * Campaign follows (migration 0138, Luke 8 Dec 2026). A staff member follows a
 * campaign by its MBA number: it ranks first for them and they hear of its
 * changes. Identity is the login email, lower case. Staff only: no client
 * route may call these. Until 0138 runs every call returns null (the table is
 * missing) and callers show nothing followed.
 *
 * MBA numbers are matched without regard to case (the plan pages load
 * `/mediaplans/mba/strmea001` for STRMEA001); rows hold the master's own
 * spelling.
 *
 * `listFollowedMbas` is the one read other areas (AVA, pacing, Tasks) call to
 * rank or filter by what a person follows.
 */
import "server-only"

import { and, asc, eq, sql } from "drizzle-orm"

import { getDb, type Db } from "@/db"
import { campaignFollows, mediaPlanMasters } from "@/db/schema"
import { FOLLOWS_MARKER } from "@/lib/campaignFollows/markers"
import { loadRosterPeople } from "@/lib/codex/rosterRead"
import { resolveRosterAddress } from "@/lib/codex/rosterResolve"
import { isMarkerApplied } from "@/lib/db/markers"
import { isFeatureOn } from "@/lib/features/server"
import { isMissingRelation } from "@/lib/db/pgError"
import { normaliseEmail } from "@/lib/email/address"

type Reader = Pick<Db, "select">

/**
 * The address a follow is stored and matched under: the login's primary
 * roster email when `codex_roster_aliases` is on (as the bell and My Work
 * read it, `primaryEmailFor`), else the login, lower case. Fails soft to the login.
 */
export async function followIdentity(login: string): Promise<string> {
  const email = normaliseEmail(login)
  if (!email) return email
  try {
    if (!(await isFeatureOn("codex_roster_aliases"))) return email
    const match = resolveRosterAddress(email, await loadRosterPeople(getDb()), { aliases: true })
    return match.kind === "unique" ? normaliseEmail(match.member.email) : email
  } catch (err) {
    console.warn("[campaign-follows] roster read failed; using the login", err)
    return email
  }
}

/** The master's own spelling of an MBA number, or null when there is no such campaign. */
export async function canonicalMba(database: Reader, mbaNumber: string): Promise<string | null> {
  const rows = await database
    .select({ mba: mediaPlanMasters.mbaNumber })
    .from(mediaPlanMasters)
    .where(sql`lower(${mediaPlanMasters.mbaNumber}) = lower(${mbaNumber})`)
    .orderBy(sql`${mediaPlanMasters.mbaNumber} = ${mbaNumber} DESC`)
    .limit(1)
  return rows[0]?.mba ?? null
}

/**
 * MBA numbers this person follows, oldest follow first, in the master's own
 * spelling. Pass the login email: an alias resolves to the follow address.
 * null before 0138.
 */
export async function listFollowedMbas(email: string): Promise<string[] | null> {
  const who = await followIdentity(email)
  if (!who) return []
  try {
    const rows = await getDb()
      .select({ mba: campaignFollows.mbaNumber })
      .from(campaignFollows)
      .where(eq(campaignFollows.email, who))
      .orderBy(asc(campaignFollows.createdAt))
    return rows.map((r) => r.mba)
  } catch (err) {
    if (isMissingRelation(err)) return null
    throw err
  }
}

/**
 * Everyone following one campaign (emails, sorted), any letter case of the
 * MBA. null before 0138. `database`: a transaction to read through (the
 * Codex notify path); the marker is checked first so a missing table never
 * aborts that transaction.
 */
export async function listCampaignFollowers(mbaNumber: string, database: Reader = getDb()): Promise<string[] | null> {
  if (!(await isMarkerApplied(FOLLOWS_MARKER, database))) return null
  try {
    const rows = await database
      .select({ email: campaignFollows.email })
      .from(campaignFollows)
      .where(sql`lower(${campaignFollows.mbaNumber}) = lower(${mbaNumber})`)
      .orderBy(asc(campaignFollows.email))
    return rows.map((r) => r.email)
  } catch (err) {
    if (isMissingRelation(err)) return null
    throw err
  }
}

/** Every follow (email and MBA), for the follower digest (Q320). null before 0138. */
export async function listAllFollows(): Promise<{ email: string; mbaNumber: string }[] | null> {
  if (!(await isMarkerApplied(FOLLOWS_MARKER))) return null
  try {
    return await getDb().select({ email: campaignFollows.email, mbaNumber: campaignFollows.mbaNumber }).from(campaignFollows)
  } catch (err) {
    if (isMissingRelation(err)) return null
    throw err
  }
}

export type SetFollowResult = { status: "ok"; mba: string } | { status: "not_found" } | { status: "missing_table" }

/** Follow (on) or unfollow a campaign. Both are idempotent. Unfollow deletes the row. */
export async function setCampaignFollow(mbaNumber: string, email: string, on: boolean): Promise<SetFollowResult> {
  const who = normaliseEmail(email)
  try {
    const db = getDb()
    const mba = await canonicalMba(db, mbaNumber)
    if (!mba) return { status: "not_found" }
    if (on) {
      await db.insert(campaignFollows).values({ mbaNumber: mba, email: who }).onConflictDoNothing()
    } else {
      await db.delete(campaignFollows).where(and(eq(campaignFollows.mbaNumber, mba), eq(campaignFollows.email, who)))
    }
    return { status: "ok", mba }
  } catch (err) {
    if (isMissingRelation(err)) return { status: "missing_table" }
    throw err
  }
}
