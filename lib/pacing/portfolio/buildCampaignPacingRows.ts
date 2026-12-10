import "server-only"

import { discardHungPostgresClient } from "@/db"
import type {
  DirectDigitalFeePctsLoader,
  FeePctsByVersionId,
} from "@/lib/delivery/directDigitalFeeLookup"
import { loadDirectDigitalFeePctsOrGross } from "@/lib/delivery/readMbaFeeSnapshots"
import { sourceVersionIds } from "@/lib/pacing/portfolio/sourceVersionIds"
import { readPlanVersionSchedulesByIds, readPublishedOrLivePlanVersions } from "@/lib/data/readMediaPlans"
import { fetchAdServingPacingCampaignRows } from "@/lib/pacing/ad-serving/fetchAdServingPacingCampaignRows"
import { fetchSearchPacingCampaignRows } from "@/lib/pacing/campaigns/fetchSearchPacingCampaignRows"
import {
  getCachedAdServingPacingRows,
  getCachedDirectPacingRows,
  getCachedProgrammaticPacingRows,
  getCachedSearchPacingRows,
  getCachedSocialPacingRows,
} from "@/lib/pacing/campaigns/pacingRowsCache"
import { fetchDirectPacingRows } from "@/lib/pacing/direct/fetchDirectPacingRows"
import { fetchProgrammaticPacingCampaignRows } from "@/lib/pacing/programmatic/fetchProgrammaticPacingCampaignRows"
import { fetchSocialPacingCampaignRows } from "@/lib/pacing/social/fetchSocialPacingCampaignRows"
import {
  assembleCampaignPacingRows,
  countPortfolioRows,
} from "@/lib/pacing/portfolio/assembleCampaignPacingRows"
import {
  completePortfolioSourceTimings,
  loadBoundedSource,
  loadPortfolioChannelSources,
  PORTFOLIO_OVERALL_BUDGET_MS,
  PORTFOLIO_SOURCE_TIMEOUT_MS,
  type PortfolioChannelSources,
  type PortfolioSourceTiming,
} from "@/lib/pacing/portfolio/loadPortfolioChannelSources"
import type { CampaignPacingRow, CampaignScheduleInput } from "@/lib/pacing/portfolio/types"
import { loadAssumedExpectedLinesByVersion } from "@/lib/spend/loadAssumedExpectedLines"
import type { AssumedExpectedLine } from "@/lib/spend/assumedSpend"
import { isListedOnAdminPacing } from "@/lib/pacing/endedCampaigns"

export type BuildCampaignPacingRowsArgs = {
  /** View day. Liveness, versions read and cache keys. */
  asOfDate: string
  /**
   * Last day counted (P1, `lib/pacing/countTo.ts`). Every channel composer
   * and the campaign expected stop here. Unset counts to `asOfDate`.
   */
  countToDate?: string
  allowedClientSlugs: Set<string> | null
  liveOnly?: boolean
  /** Request start. The overall budget is measured from here. */
  startedAt?: number
  overallBudgetMs?: number
  perSourceTimeoutMs?: number
  /** Cron only. Logs pacing_portfolio_pg_timeout on 55P03 or 57014. */
  logPgTimeout?: boolean
  /** Unset uses the 4h composer cache. The cron passes false. */
  cache?: boolean
  /**
   * Fee-snapshot read. Unset calls `loadDirectDigitalFeePcts`.
   * A throw is logged once and the build continues with an empty map.
   */
  loadFeePcts?: DirectDigitalFeePctsLoader
  /** `one_net_media` (M1). Unset reads the switch. */
  oneNetMedia?: boolean
}

export type BuiltCampaignPacingRows = {
  rows: CampaignPacingRow[]
  expectedLiveIds: string[]
  /** The channel rows the campaigns were built from. Line views reuse them. */
  sources: PortfolioChannelSources
  feePctsByVersionId: FeePctsByVersionId
  oneNetMedia: boolean
}

function logPortfolioSourceTiming(startedAt: number, sources: PortfolioSourceTiming[]): void {
  console.log(
    JSON.stringify({
      event: "pacing_portfolio_source_timing",
      durationMs: Date.now() - startedAt,
      sources: completePortfolioSourceTimings(sources),
    }),
  )
}

/**
 * First call uses the 4h cache. The retry calls `fetch*` so it does not join
 * the in-flight `unstable_cache` promise. Production Snowflake is serverless:
 * that fetch opens a connection and destroys it. `useCache: false` calls
 * `fetch*` on every attempt and does not write the cache.
 */
function channelLoader<T>(
  cached: (asOfDate: string, slugs: Set<string> | null) => Promise<T>,
  fresh: (asOfDate: string, slugs: Set<string> | null) => Promise<T>,
  useCache: boolean,
): (asOfDate: string, slugs: Set<string> | null) => Promise<T> {
  let attempt = 0
  return (asOfDate, slugs) => {
    attempt += 1
    if (!useCache) return fresh(asOfDate, slugs)
    return attempt === 1 ? cached(asOfDate, slugs) : fresh(asOfDate, slugs)
  }
}

/** Second versions read drops the postgres.js client so the hung checkout is not reused. */
function withFreshClient(read: () => Promise<Record<string, unknown>[]>): () => Promise<Record<string, unknown>[]> {
  let attempt = 0
  return async () => {
    attempt += 1
    if (attempt > 1) await discardHungPostgresClient()
    return read()
  }
}

/**
 * The versions the build paces, so only their schedules are read: the
 * published tip of each campaign that can be listed (every tip when not
 * live-only) or that any channel row names (direct rows included, they read
 * the tip by MBA), every live approved or booked version, and every read
 * version a channel row names. Every other old published version is left out.
 */
export function versionIdsToSchedule(
  versions: Record<string, unknown>[],
  channelVersionIds: readonly number[],
  asOfDate: string,
  liveOnly: boolean,
  sourceMbas: ReadonlySet<string> = new Set(),
): number[] {
  const fromChannels = new Set(channelVersionIds)
  const ids = new Set<number>()
  for (const row of versions) {
    const id = Number(row.id)
    if (!Number.isInteger(id) || id <= 0) continue
    if (!row.published_at || fromChannels.has(id)) {
      ids.add(id)
      continue
    }
    if (row.is_published_tip !== true) continue
    if (sourceMbas.has(normMba(row.mba_number))) {
      ids.add(id)
      continue
    }
    const status = row.campaign_status == null ? null : String(row.campaign_status)
    const start = row.campaign_start_date == null ? null : String(row.campaign_start_date)
    const end = row.campaign_end_date == null ? null : String(row.campaign_end_date)
    if (!liveOnly || isListedOnAdminPacing(status, start, end, asOfDate)) ids.add(id)
  }
  return [...ids]
}

function normMba(value: unknown): string {
  return String(value ?? "").trim().toLowerCase()
}

function scheduleFromVersion(row: Record<string, unknown>): CampaignScheduleInput {
  const budgetRaw = row.mp_campaignbudget
  const campaignBudget =
    typeof budgetRaw === "number" && Number.isFinite(budgetRaw) && budgetRaw > 0
      ? budgetRaw
      : undefined
  return {
    billingSchedule: row.billingSchedule,
    deliverySchedule: row.deliverySchedule,
    campaignBudget,
  }
}

/**
 * Distinct campaign ids whose current published tip is listed on admin pacing:
 * live on the view day, or ended within ENDED_CAMPAIGN_LISTED_DAYS.
 * An older approved or booked version does not count.
 */
export function liveCampaignIdsFromVersions(
  versions: Record<string, unknown>[],
  asOfDate: string,
): string[] {
  const seen = new Map<string, string>()
  for (const row of versions) {
    if (row.is_published_tip !== true) continue
    const mba = String(row.mba_number ?? "").trim()
    const key = normMba(mba)
    if (!key) continue
    const status = row.campaign_status == null ? null : String(row.campaign_status)
    const start = row.campaign_start_date == null ? null : String(row.campaign_start_date)
    const end = row.campaign_end_date == null ? null : String(row.campaign_end_date)
    if (!isListedOnAdminPacing(status, start, end, asOfDate)) continue
    if (!seen.has(key)) seen.set(key, mba)
  }
  return [...seen.values()]
}

/** Keys `${mba}:${versionNumber}` plus mba-only for published_at rows (never max vn). */
export function schedulesByMbaFromVersions(
  versions: Record<string, unknown>[],
  assumedByVersion?: ReadonlyMap<number, AssumedExpectedLine[]>,
  notTrackedByVersion?: ReadonlyMap<number, AssumedExpectedLine[]>,
): Map<string, CampaignScheduleInput> {
  const map = new Map<string, CampaignScheduleInput>()
  for (const row of versions) {
    const mba = normMba(row.mba_number)
    if (!mba) continue
    const vn = Number(row.version_number)
    const schedule = scheduleFromVersion(row)
    const versionId = Number(row.id)
    if (assumedByVersion && Number.isInteger(versionId)) {
      const lines = assumedByVersion.get(versionId)
      if (lines && lines.length > 0) schedule.assumedLines = lines
    }
    const notTracked = Number.isInteger(versionId) ? notTrackedByVersion?.get(versionId) : undefined
    if (notTracked && notTracked.length > 0) schedule.notTrackedLines = notTracked
    if (Number.isFinite(vn)) map.set(`${mba}:${vn}`, schedule)
    // The mba-only key is the published tip (never max version); another published row fills it only when no tip is read.
    if (row.is_published_tip === true || (row.published_at && !map.has(mba))) map.set(mba, schedule)
  }
  return map
}

/**
 * One campaign-level pacing row per live campaign, channels nested.
 * Reuses the five cached channel composers — no new Snowflake queries.
 * Campaign expectedToDate is resolveCampaignExpectedSpendToDate (schedule,
 * basis media), including the campaign page's metricsExpectedSpendToDate
 * fallback. Not a straight-line of budget. The stored row shape is unchanged.
 */
export async function buildCampaignPacingRows(
  args: BuildCampaignPacingRowsArgs,
): Promise<BuiltCampaignPacingRows> {
  const liveOnly = args.liveOnly !== false
  const useCache = args.cache !== false
  const countToDate = args.countToDate
  const startedAt = args.startedAt ?? Date.now()
  const timings: PortfolioSourceTiming[] = []
  const budget = {
    startedAt,
    overallBudgetMs: args.overallBudgetMs ?? PORTFOLIO_OVERALL_BUDGET_MS,
    perSourceTimeoutMs: args.perSourceTimeoutMs ?? PORTFOLIO_SOURCE_TIMEOUT_MS,
    timings,
    logPgTimeout: args.logPgTimeout,
  }
  let sources
  let versions: Record<string, unknown>[]
  // Every published or live version (no schedules): the live count reads every tip.
  let allVersions: Record<string, unknown>[] = []
  try {
    ;[sources, versions] = await Promise.all([
      loadPortfolioChannelSources(
        { asOfDate: args.asOfDate, allowedClientSlugs: args.allowedClientSlugs },
        {
          search: channelLoader(
            (asOfDate, slugs) => getCachedSearchPacingRows(asOfDate, slugs, countToDate),
            (asOfDate, slugs) =>
              fetchSearchPacingCampaignRows({ asOfDate, allowedClientSlugs: slugs, countToDate }),
            useCache,
          ),
          social: channelLoader(
            (asOfDate, slugs) => getCachedSocialPacingRows(asOfDate, slugs, countToDate),
            (asOfDate, slugs) =>
              fetchSocialPacingCampaignRows({ asOfDate, allowedClientSlugs: slugs, countToDate }),
            useCache,
          ),
          programmatic: channelLoader(
            (asOfDate, slugs) => getCachedProgrammaticPacingRows(asOfDate, slugs, countToDate),
            (asOfDate, slugs) =>
              fetchProgrammaticPacingCampaignRows({
                asOfDate,
                allowedClientSlugs: slugs,
                countToDate,
              }),
            useCache,
          ),
          adServing: channelLoader(
            (asOfDate, slugs) => getCachedAdServingPacingRows(asOfDate, slugs, countToDate),
            (asOfDate, slugs) =>
              fetchAdServingPacingCampaignRows({ asOfDate, allowedClientSlugs: slugs, countToDate }),
            useCache,
          ),
          direct: channelLoader(
            (asOfDate, slugs) => getCachedDirectPacingRows(asOfDate, slugs, false, countToDate),
            (asOfDate, slugs) =>
              fetchDirectPacingRows({
                asOfDate,
                allowedClientSlugs: slugs,
                includeHistorical: false,
                countToDate,
              }),
            useCache,
          ),
        },
        { parallel: true, ...budget },
      ),
      loadBoundedSource("versions", withFreshClient(() => readPublishedOrLivePlanVersions(args.asOfDate)), budget),
    ])
    allVersions = versions
    // Schedules only for the versions paced (about 5 MB, not 78 MB): read limits, deadline and retry as the versions read.
    // Every MBA a channel names keeps its published tip, so direct rows (version 0) read the tip.
    const sourceMbas = new Set(
      [...sources.search, ...sources.social, ...sources.programmatic, ...sources.adServing, ...sources.direct].map((row) =>
        normMba(row.mbaNumber),
      ),
    )
    const wanted = new Set(versionIdsToSchedule(versions, sourceVersionIds(sources), args.asOfDate, liveOnly, sourceMbas))
    const schedules = wanted.size
      ? await loadBoundedSource(
          "versions",
          withFreshClient(() => readPlanVersionSchedulesByIds([...wanted], { readLimits: true })),
          budget,
        )
      : []
    const byId = new Map(schedules.map((row) => [Number(row.id), row]))
    versions = versions
      .filter((row) => wanted.has(Number(row.id)))
      .map((row) => {
        const full = byId.get(Number(row.id))
        return full ? { ...row, billingSchedule: full.billingSchedule, deliverySchedule: full.deliverySchedule } : row
      })
  } catch (err) {
    logPortfolioSourceTiming(startedAt, timings)
    if (err instanceof Error && err.message === "portfolio source timeout: versions") {
      throw new Error("portfolio versions read timed out")
    }
    throw err
  }
  logPortfolioSourceTiming(startedAt, timings)
  if (timings.some((row) => row.source === "versions" && row.timedOut)) {
    throw new Error("portfolio versions read timed out")
  }
  const timedOutSource = timings.find((row) => row.timedOut)
  if (timedOutSource) {
    throw new Error(`portfolio source timeout: ${timedOutSource.source}`)
  }

  const versionIds = versions
    .map((row) => Number(row.id))
    .filter((id) => Number.isInteger(id) && id > 0)
  // Every version a channel row was read from, as the campaign detail reads
  // (fee-map parity), plus the live versions.
  const feeVersionIds = [...new Set([...sourceVersionIds(sources), ...versionIds])]
  const feePctsByVersionId = await loadDirectDigitalFeePctsOrGross(
    feeVersionIds,
    args.loadFeePcts,
  )
  const flags = await (await import("@/lib/delivery/deliveryFlags.server")).readDeliveryFlags()
  const notTrackedByVersion = new Map<number, AssumedExpectedLine[]>()
  const assumedByVersion = await loadAssumedExpectedLinesByVersion(
    versionIds,
    feePctsByVersionId,
    flags.pacingReadsTrackingType,
    notTrackedByVersion,
  )
  const oneNetMedia = args.oneNetMedia ?? flags.oneNetMedia

  const rows = assembleCampaignPacingRows({
    asOfDate: args.asOfDate,
    countToDate,
    allowedClientSlugs: args.allowedClientSlugs,
    liveOnly,
    ...sources,
    schedulesByMba: schedulesByMbaFromVersions(versions, assumedByVersion, notTrackedByVersion),
    feePctsByVersionId,
    oneNetMedia,
    pacedLinesBasis: flags.pacedLinesBasis,
  })
  return {
    rows,
    expectedLiveIds: liveCampaignIdsFromVersions(allVersions, args.asOfDate),
    sources,
    feePctsByVersionId,
    oneNetMedia: oneNetMedia ?? false,
  }
}

export { assembleCampaignPacingRows, countPortfolioRows }
