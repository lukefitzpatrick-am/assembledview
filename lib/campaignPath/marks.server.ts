/**
 * Campaign path phase C: the facts the seven-step strip reads, and the ticks
 * (campaign_step_marks, 0151). The only reader and writer of that table.
 * Never writes a campaign status or a plan version.
 */
import "server-only"

import { and, desc, eq, isNull, sql } from "drizzle-orm"

import { getDb, type Db } from "@/db"
import { campaignSetups, campaignStepMarks, m365Links, mediaPlanMasters, mediaPlanVersions, type CampaignStepMark } from "@/db/schema"
import { campaignPath, markRefusal, type CampaignPath, type PathFacts } from "@/lib/campaignPath/strip"
import { isUniqueViolation } from "@/lib/db/pgError"

export const STEP_MARKS_MARKER = "0151_campaign_step_marks"

type Reader = Pick<Db, "select">

/** The strip's facts for one MBA (any spelling), or null when no such campaign. */
async function loadFacts(db: Reader, mbaInput: string, today: string): Promise<{ mba: string; facts: PathFacts } | null> {
  const [master] = await db
    .select({ id: mediaPlanMasters.id, mba: mediaPlanMasters.mbaNumber, status: mediaPlanMasters.campaignStatus, start: mediaPlanMasters.campaignStartDate, end: mediaPlanMasters.campaignEndDate })
    .from(mediaPlanMasters)
    .where(sql`lower(${mediaPlanMasters.mbaNumber}) = lower(${mbaInput.trim()})`)
    .orderBy(sql`${mediaPlanMasters.mbaNumber} = ${mbaInput.trim()} DESC`)
    .limit(1)
  if (!master) return null
  const lowerMba = master.mba.toLowerCase()
  const [[version], [setup], [link], marks] = await Promise.all([
    // Highest version number: what Build shows and Peer reviewed ticks. Not the published version (that is published_version_id).
    db.select({ n: mediaPlanVersions.versionNumber }).from(mediaPlanVersions).where(eq(mediaPlanVersions.masterId, master.id)).orderBy(desc(mediaPlanVersions.versionNumber)).limit(1),
    db.select({ skipped: campaignSetups.teamsSkippedReason }).from(campaignSetups).where(and(eq(campaignSetups.masterId, master.id), isNull(campaignSetups.archivedAt))).limit(1),
    db
      .select({ status: m365Links.status })
      .from(m365Links)
      .where(and(eq(m365Links.recordType, "campaign"), isNull(m365Links.archivedAt), sql`lower(${m365Links.recordKey}) = ${lowerMba}`))
      .limit(1),
    db
      .select({ step: campaignStepMarks.step, versionNumber: campaignStepMarks.versionNumber, markedBy: campaignStepMarks.markedBy, markedAt: campaignStepMarks.markedAt })
      .from(campaignStepMarks)
      .where(and(eq(campaignStepMarks.mbaNumber, master.mba), isNull(campaignStepMarks.archivedAt))),
  ])
  const linkStatus = (link?.status ?? "").toLowerCase()
  return {
    mba: master.mba,
    facts: {
      today,
      status: master.status,
      start: master.start,
      end: master.end,
      hasSetup: Boolean(setup),
      teams: !link ? "none" : linkStatus === "failed" ? "failed" : linkStatus === "pending" ? "pending" : "ready",
      teamsSkipped: Boolean(setup?.skipped),
      latestVersion: version?.n == null ? null : Number(version.n),
      marks,
    },
  }
}

export type PathView = { mba: string; latestVersion: number | null } & CampaignPath

export async function getCampaignPath(mbaInput: string, today: string): Promise<PathView | null> {
  const loaded = await loadFacts(getDb(), mbaInput, today)
  if (!loaded) return null
  return { mba: loaded.mba, latestVersion: loaded.facts.latestVersion, ...campaignPath(loaded.facts) }
}

export type MarkInput = { mark: CampaignStepMark; on: boolean; versionNumber?: number }
export type MarkOutcome = { ok: true; path: PathView } | { ok: false; status: number; error: string }

/**
 * Ticks or unticks one step. The campaign row is locked so two presses are
 * judged one after the other; the strip's rules are checked again on fresh
 * facts. Untick archives the active row (kept). A tick already as asked is a
 * no-op that answers ok.
 */
export async function setStepMark(mbaInput: string, input: MarkInput, actor: string, today: string): Promise<MarkOutcome> {
  try {
    return await getDb().transaction(async (tx) => {
      const first = await loadFacts(tx, mbaInput, today)
      if (!first) return { ok: false, status: 404, error: "Campaign not found." }
      // Lock the campaign judged above (exact spelling), so two presses are judged one after the other.
      await tx.select({ id: mediaPlanMasters.id }).from(mediaPlanMasters).where(eq(mediaPlanMasters.mbaNumber, first.mba)).limit(1).for("no key update")
      const loaded = (await loadFacts(tx, first.mba, today))!
      const view = (facts: PathFacts): PathView => ({ mba: loaded.mba, latestVersion: facts.latestVersion, ...campaignPath(facts) })
      // Already as asked (a second tab, a double press): nothing to save.
      const wanted = input.mark === "peer_reviewed" ? (input.versionNumber ?? null) : null
      const present = loaded.facts.marks.some((m) => m.step === input.mark && (wanted == null || m.versionNumber === wanted))
      if (present === input.on) return { ok: true, path: view(loaded.facts) }
      const refusal = markRefusal(campaignPath(loaded.facts), input, loaded.facts.latestVersion)
      if (refusal) return { ok: false, status: 409, error: refusal }
      const versionNumber = input.mark === "peer_reviewed" ? (input.versionNumber ?? null) : null
      if (input.on) {
        await tx.insert(campaignStepMarks).values({ mbaNumber: loaded.mba, step: input.mark, versionNumber, markedBy: actor })
      } else {
        await tx
          .update(campaignStepMarks)
          .set({ archivedAt: sql`now()`, archivedBy: actor })
          .where(
            and(
              eq(campaignStepMarks.mbaNumber, loaded.mba),
              eq(campaignStepMarks.step, input.mark),
              versionNumber == null ? isNull(campaignStepMarks.versionNumber) : eq(campaignStepMarks.versionNumber, versionNumber),
              isNull(campaignStepMarks.archivedAt),
            ),
          )
      }
      return { ok: true, path: view((await loadFacts(tx, loaded.mba, today))!.facts) }
    })
  } catch (err) {
    // Belt and braces: the lock makes this rare; the first tick won, so this one is done too.
    if (isUniqueViolation(err)) {
      const path = await getCampaignPath(mbaInput, today)
      if (path) return { ok: true, path }
    }
    throw err
  }
}
