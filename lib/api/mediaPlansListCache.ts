import { getCachedMediaPlanVersions } from "@/lib/api/mediaPlanVersionsCache"
import { overlayMasterOwnedListFields } from "@/lib/api/overlayMasterOwnedListFields"
import { mbaJoinKey } from "@/lib/mediaplan/mbaNumber"
import {
  parseVersionNumber,
  publishedVersionFromMaster,
  pickPublishedVersionRow,
} from "@/lib/mediaplan/publishedVersionGuard"

/**
 * Coalesced TTL cache for the media plans list page
 * (`GET /api/mediaplans`): latest-per-MBA versions + masters, joined by mba_number.
 *
 * Versions come from `getCachedMediaPlanVersions` (shared `_latest` walk with the
 * dashboard) so a cold start hits `media_plan_versions_latest` once for both.
 * Masters overlay published `version_number` plus master-owned scalars that Xano
 * `_latest` carried inline (notably `mp_client_name`); Postgres version rows omit
 * those. Versions without a master row are kept.
 *
 * Master-owned overlay lives in `overlayMasterOwnedListFields.ts` â€” shared with
 * `mediaPlanVersionsCache` (dashboard `/api/media_plans`). Twin-file: change both.
 */

/** Re-export for list-cache consumers / tests (canonical: overlayMasterOwnedListFields.ts). */
export {
  MEDIA_PLANS_LIST_MASTER_OWNED_STRING_FIELDS,
  overlayMasterOwnedListFields,
} from "@/lib/api/overlayMasterOwnedListFields"

const DEFAULT_TTL_MS = 60_000

const SCHEDULE_KEYS = [
  "deliverySchedule",
  "delivery_schedule",
  "billingSchedule",
  "billing_schedule",
] as const

export type MediaPlansListCacheResult = {
  data: any[]
  stale: boolean
  fetchedAt?: number
}

type CacheEntry = {
  data: any[]
  fetchedAt: number
}

let cacheEntry: CacheEntry | null = null
let inFlightPromise: Promise<MediaPlansListCacheResult> | null = null

function cacheTtlMs(): number {
  const raw = process.env.MEDIA_PLANS_LIST_CACHE_TTL_MS
  if (raw == null || raw === "") return DEFAULT_TTL_MS
  const n = Number(raw)
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_TTL_MS
}

function stripScheduleFields<T>(row: T): T {
  if (!row || typeof row !== "object") return row
  const next = { ...row } as Record<string, unknown>
  for (const key of SCHEDULE_KEYS) {
    if (key in next) delete next[key]
  }
  return next as T
}

async function fetchVersionsForList() {
  // Shared latest-per-MBA walk. Schedules are already omitted by
  // mediaPlanVersionsCache. Masters ride along so this cache does not
  // call readPlanMasters a second time.
  return getCachedMediaPlanVersions()
}

/**
 * Published rows for every staged MBA (latest vn above the published vn), in one
 * read. It was one read per MBA with schedules (an N+1, like PACE1's plan reads).
 * A failed read returns an empty map, so those rows are left out (as before).
 */
async function fetchPublishedVersionRows(
  wanted: ReadonlyMap<string, number>,
): Promise<Map<string, any>> {
  const out = new Map<string, any>()
  if (wanted.size === 0) return out
  try {
    const { readPlanVersionsForMbas } = await import("@/lib/data/readMediaPlans")
    const rows = await readPlanVersionsForMbas([...wanted.keys()])
    const byMba = new Map<string, any[]>()
    for (const row of rows) {
      const key = mbaJoinKey(row?.mba_number)
      if (key) byMba.set(key, [...(byMba.get(key) ?? []), row])
    }
    for (const [key, published] of wanted) {
      const match = pickPublishedVersionRow(byMba.get(key) ?? [], published)
      if (match) out.set(key, stripScheduleFields(match))
    }
  } catch (err) {
    console.warn(
      `[mediaPlansListCache] failed to fetch published rows for ${wanted.size} staged MBAs`,
      err instanceof Error ? err.message : err,
    )
  }
  return out
}

async function mergeLatestVersionsWithMasters(
  versionsData: any[],
  mastersData: any[],
): Promise<any[]> {
  const masterMap = new Map<string, any>()
  for (const master of mastersData) {
    const key = mbaJoinKey(master?.mba_number)
    if (key) masterMap.set(key, master)
  }

  // Reduce to unique MBA: highest version_number, tie-break highest id.
  const latestByMba = new Map<string, any>()
  for (const plan of versionsData) {
    const key = mbaJoinKey(plan?.mba_number)
    if (!key) continue
    const existing = latestByMba.get(key)
    const planVersion = plan.version_number || 0
    const existingVersion = existing?.version_number || 0
    if (
      !existing ||
      existingVersion < planVersion ||
      (existingVersion === planVersion && (existing.id || 0) < (plan.id || 0))
    ) {
      latestByMba.set(key, plan)
    }
  }

  // Master overlay: published version_number watermark + master-owned scalars
  // (mp_client_name). If `_latest` is an unpublished staged row (vn > master),
  // resolve the published row instead of rewriting the number on staged content.
  const staged = new Map<string, number>()
  for (const [key, versionPlan] of latestByMba) {
    const published = publishedVersionFromMaster(masterMap.get(key))
    if (published > 0 && parseVersionNumber(versionPlan.version_number) > published) staged.set(key, published)
  }
  const publishedRows = await fetchPublishedVersionRows(staged)

  const merged = Array.from(latestByMba.entries()).map(([key, versionPlan]) => {
    const masterData = masterMap.get(key)
    if (!masterData || masterData.version_number === undefined) {
      return overlayMasterOwnedListFields(versionPlan, masterData)
    }
    if (staged.has(key)) {
      const publishedRow = publishedRows.get(key)
      if (publishedRow) {
        return overlayMasterOwnedListFields(
          {
            ...publishedRow,
            version_number: masterData.version_number,
          },
          masterData,
        )
      }
      console.warn(
        `[mediaPlansListCache] omitting unpublished staged list row mba=${versionPlan.mba_number} vn=${parseVersionNumber(versionPlan.version_number)} published=${staged.get(key)}`,
      )
      return null
    }
    return overlayMasterOwnedListFields(
      {
        ...versionPlan,
        version_number: masterData.version_number,
      },
      masterData,
    )
  })
  return merged.filter((row): row is any => row != null)
}

async function fetchUpstream(): Promise<{ data: any[]; stale: boolean; fetchedAt?: number }> {
  // Sequential on purpose: versions first, then the master overlay.
  const versions = await fetchVersionsForList()
  const data = await mergeLatestVersionsWithMasters(versions.data, versions.masters)
  return { data, stale: versions.stale, fetchedAt: versions.fetchedAt }
}

export async function getCachedMediaPlansList(): Promise<MediaPlansListCacheResult> {
  const now = Date.now()
  if (cacheEntry && now - cacheEntry.fetchedAt < cacheTtlMs()) {
    return { data: cacheEntry.data, stale: false, fetchedAt: cacheEntry.fetchedAt }
  }

  if (inFlightPromise) {
    return inFlightPromise
  }

  const promise = (async (): Promise<MediaPlansListCacheResult> => {
    try {
      const { data, stale, fetchedAt } = await fetchUpstream()
      cacheEntry = { data, fetchedAt: Date.now() }
      return {
        data,
        stale,
        fetchedAt: fetchedAt ?? cacheEntry.fetchedAt,
      }
    } catch (err) {
      if (cacheEntry) {
        console.warn(
          "[mediaPlansListCache] upstream failed; serving last-known-good",
          err instanceof Error ? err.message : err
        )
        return { data: cacheEntry.data, stale: true, fetchedAt: cacheEntry.fetchedAt }
      }
      throw err
    } finally {
      inFlightPromise = null
    }
  })()

  inFlightPromise = promise
  return promise
}

/** Fallback path used when the primary list cache fetch fails entirely. Postgres only. */
export async function fetchMediaPlansListFallback(): Promise<any[]> {
  const versions = await getCachedMediaPlanVersions()
  return mergeLatestVersionsWithMasters(versions.data, versions.masters)
}

