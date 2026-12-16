/**
 * Meta ad builder phase 1 storage and plan read (migration 0180). Staff only:
 * no client route may call these. Before 0180 reads return null and writes
 * "missing_table". Nothing here talks to Meta.
 */
import "server-only"

import { eq, sql } from "drizzle-orm"

import { getDb } from "@/db"
import * as schema from "@/db/schema"
import { fetchLineItemsFromPostgres } from "@/lib/data/readMediaPlans"
import { loadDirectDigitalFeePcts } from "@/lib/delivery/readMbaFeeSnapshots"
import { isMissingRelation } from "@/lib/db/pgError"
import { baseRowsForPlatform, extractPlanGlobals } from "@/lib/naming/fromPlan"
import { plannedExpectedLineFromItem } from "@/lib/spend/assumedExpectedLines"
import { toCents } from "@/lib/money/cents"

import {
  ASSEMBLED_DEFAULTS,
  META_SOCIAL_CODES,
  parseBuildSpec,
  parseMetaSettings,
  type BuildSpec,
  type MetaSettings,
  type PlanGlobalsLite,
  type PlanMetaLine,
} from "./builder"

const PROFILE_KEY = "assembled_defaults"

export type MetaBuildPlan = {
  versionNumber: number
  globals: PlanGlobalsLite
  lines: PlanMetaLine[]
}

/**
 * The published version's Meta lines (social lines coded fbig, fb or ig), with
 * planned delivery media through burstAmounts (plannedExpectedLineFromItem)
 * and the span of their bursts. null when the plan has no published version.
 */
export async function readMetaBuildPlan(mbaNumber: string): Promise<MetaBuildPlan | null> {
  const db = getDb()
  const [row] = await db
    .select({
      versionId: schema.mediaPlanVersions.id,
      versionNumber: schema.mediaPlanVersions.versionNumber,
      campaignName: schema.mediaPlanVersions.campaignName,
      brand: schema.mediaPlanVersions.brand,
      startDate: schema.mediaPlanVersions.campaignStartDate,
      clientName: schema.mediaPlanMasters.mpClientName,
    })
    .from(schema.mediaPlanMasters)
    .innerJoin(schema.mediaPlanVersions, eq(schema.mediaPlanVersions.id, schema.mediaPlanMasters.publishedVersionId))
    .where(sql`lower(${schema.mediaPlanMasters.mbaNumber}) = ${mbaNumber}`)
    .limit(1)
  if (!row) return null

  const globals = extractPlanGlobals(
    { mp_client_name: row.clientName, mp_brand: row.brand, mp_campaignname: row.campaignName, campaign_start_date: row.startDate },
    mbaNumber,
  )
  const items = await fetchLineItemsFromPostgres(mbaNumber, row.versionNumber, "social")
  const feePcts = await loadDirectDigitalFeePcts({ versionIds: [row.versionId] })
  const base = baseRowsForPlatform("meta", { socialMedia: items }, { platform: "meta", label: "Social", mappingLabels: [], channelKeys: ["socialMedia"] })

  const lines: PlanMetaLine[] = []
  for (const item of items) {
    const planned = plannedExpectedLineFromItem({
      item,
      sourceTable: "media_plan_social",
      scheduleKey: "social",
      mediaLabel: "Social Media",
      feePcts,
      fallbackVersionId: row.versionId,
    })
    const b = base.find((x) => x.line_item_id.toLowerCase() === planned?.id.toLowerCase())
    if (!planned || !b || !META_SOCIAL_CODES.has(b.social_code ?? "")) continue
    const starts = planned.bursts.map((x) => x.startDate).sort()
    const ends = planned.bursts.map((x) => x.endDate).sort()
    lines.push({
      lineItemId: b.line_item_id.toLowerCase(),
      platformCode: b.social_code!,
      targeting: b.targeting,
      netMediaCents: toCents(planned.plannedMedia),
      start: starts[0] ?? "",
      end: ends.at(-1) ?? "",
    })
  }
  return { versionNumber: row.versionNumber, globals: { client: globals.client, campaign: globals.campaign }, lines }
}

export type SavedBuild = { spec: BuildSpec; versionNumber: number | null; updatedBy: string; updatedAt: string }

/** The saved build, or null if none. undefined before 0180 runs. */
export async function readMetaBuild(mbaNumber: string): Promise<SavedBuild | null | undefined> {
  try {
    const [row] = await getDb().select().from(schema.metaAdBuilds).where(eq(schema.metaAdBuilds.mbaNumber, mbaNumber)).limit(1)
    if (!row) return null
    const spec = parseBuildSpec(row.spec)
    if (!spec) console.warn("[meta-ad-builder] saved build no longer parses; starting from the plan", mbaNumber)
    return spec ? { spec, versionNumber: row.versionNumber, updatedBy: row.updatedBy, updatedAt: row.updatedAt } : null
  } catch (err) {
    if (isMissingRelation(err)) return undefined
    throw err
  }
}

export async function saveMetaBuild(
  mbaNumber: string,
  spec: BuildSpec,
  versionNumber: number,
  email: string,
): Promise<"ok" | "missing_table"> {
  try {
    const now = new Date().toISOString()
    await getDb()
      .insert(schema.metaAdBuilds)
      .values({ mbaNumber, spec, versionNumber, updatedBy: email, updatedAt: now })
      .onConflictDoUpdate({
        target: schema.metaAdBuilds.mbaNumber,
        set: { spec, versionNumber, updatedBy: email, updatedAt: now },
      })
    return "ok"
  } catch (err) {
    if (isMissingRelation(err)) return "missing_table"
    throw err
  }
}

/** The Assembled defaults: the edited row, else the code defaults (also before 0180). */
export async function readMetaProfile(): Promise<{ settings: MetaSettings; updatedBy: string | null; updatedAt: string | null }> {
  try {
    const [row] = await getDb().select().from(schema.metaSettingsProfiles).where(eq(schema.metaSettingsProfiles.key, PROFILE_KEY)).limit(1)
    const settings = row ? parseMetaSettings(row.settings) : null
    return settings && row ? { settings, updatedBy: row.updatedBy, updatedAt: row.updatedAt } : { settings: ASSEMBLED_DEFAULTS, updatedBy: null, updatedAt: null }
  } catch (err) {
    if (isMissingRelation(err)) return { settings: ASSEMBLED_DEFAULTS, updatedBy: null, updatedAt: null }
    throw err
  }
}

export async function saveMetaProfile(settings: MetaSettings, email: string): Promise<"ok" | "missing_table"> {
  try {
    const now = new Date().toISOString()
    await getDb()
      .insert(schema.metaSettingsProfiles)
      .values({ key: PROFILE_KEY, settings, updatedBy: email, updatedAt: now })
      .onConflictDoUpdate({ target: schema.metaSettingsProfiles.key, set: { settings, updatedBy: email, updatedAt: now } })
    return "ok"
  } catch (err) {
    if (isMissingRelation(err)) return "missing_table"
    throw err
  }
}
