import "server-only"

import { roundMoney2 } from "@/lib/money/cents"
import {
  countByOwner,
  isOverdue,
  OVERDUE_AFTER_DAYS,
  type DataQualityItem,
  type DataQualityOwnerCount,
} from "@/lib/dataQuality/rules"
import { supplierNoteDue, type UnmappedDeliveryRow } from "@/lib/pacing/admin/unmappedDelivery"
import {
  LABEL_MAP_DUPLICATE_ACTIVE_KEYS_SQL,
  labelMapDuplicateKeysFromRows,
  type LabelMapDuplicateKey,
} from "@/lib/pacing/relabel/labelMapActive"

/**
 * Data checks in the pacing digest (B34, Luke's Q36 option A, C-180). The
 * digest cron runs Tue and Fri at 09:30 AEDT (08:30 AEST), `30 22 * * 1,4` UTC.
 * Two or three reads: drift counts, the out-of-window sample only when there
 * are out-of-window rows, and the duplicate key check.
 * Switch `pacing_digest_data_checks`. Each check fails soft: an error or a
 * missing view gives a "check not available" line and the digest still sends.
 * One overall deadline (`DATA_CHECKS_DEADLINE_MS`) covers the switch read and
 * both checks, so they can never stall the digest (B34fix).
 */

/**
 * The switch read and both checks together stop after this. A check still
 * running is "check not available" (reason `deadline`); a switch read still
 * running counts as off. The queries are not cancelled: each also has its own
 * Snowflake timeout (`loadDataChecks.ts`).
 */
export const DATA_CHECKS_DEADLINE_MS = 45_000

export const CM360_DRIFT_VIEW = "ASSEMBLEDVIEW.MART.VW_PACING_FACT_CM360_DRIFT"

/** Rows the email lists by name for each check. */
export const DATA_CHECK_SAMPLE_LIMIT = 10

export const CM360_DRIFT_COUNTS_SQL = `
  SELECT
    COUNT(*) AS TOTAL_ROWS,
    COUNT_IF(IN_REFRESH_WINDOW) AS IN_WINDOW_ROWS,
    COUNT_IF(NOT IN_REFRESH_WINDOW) AS OUT_OF_WINDOW_ROWS
  FROM ${CM360_DRIFT_VIEW}
`

/** Drift outside the 14-day MERGE window never self-heals: list it. */
export const CM360_DRIFT_OUT_OF_WINDOW_SQL = `
  SELECT
    CAST(DATE_DAY AS DATE) AS DATE_DAY,
    ENTITY_KEY,
    CAST(LINE_ITEM_ID AS VARCHAR) AS LINE_ITEM_ID,
    DRIFT_KIND,
    FACT_IMPRESSIONS,
    SOURCE_IMPRESSIONS,
    IMPRESSIONS_RATIO
  FROM ${CM360_DRIFT_VIEW}
  WHERE NOT IN_REFRESH_WINDOW
  ORDER BY DATE_DAY DESC, ENTITY_KEY
  LIMIT ${DATA_CHECK_SAMPLE_LIMIT}
`

export type DataCheckUnavailable = {
  status: "unavailable"
  /**
   * `missing_view`: the object isn't there yet (CD1 not applied).
   * `deadline`: the check was still running at `DATA_CHECKS_DEADLINE_MS`.
   */
  reason: "missing_view" | "error" | "deadline"
  message: string
}

export type Cm360DriftOutOfWindowRow = {
  dateDay: string
  entityKey: string
  lineItemId: string | null
  driftKind: string
  factImpressions: number | null
  sourceImpressions: number | null
  impressionsRatio: number | null
}

export type Cm360DriftCheck =
  | {
      status: "ok"
      totalRows: number
      inWindowRows: number
      outOfWindowRows: number
      outOfWindowSample: Cm360DriftOutOfWindowRow[]
    }
  | DataCheckUnavailable

export type LabelMapDuplicateCheck =
  | { status: "ok"; duplicateKeys: number; sample: LabelMapDuplicateKey[] }
  | DataCheckUnavailable

export type PacingDigestDataChecks = {
  cm360Drift: Cm360DriftCheck
  labelMapDuplicates: LabelMapDuplicateCheck
}

export type DataCheckQuery = (sqlText: string) => Promise<Array<Record<string, unknown>>>

export function isMissingSnowflakeObjectError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err)
  return /does not exist or not authorized/i.test(msg)
}

function unavailable(err: unknown): DataCheckUnavailable {
  const message = err instanceof Error ? err.message : String(err)
  return { status: "unavailable", reason: isMissingSnowflakeObjectError(err) ? "missing_view" : "error", message }
}

function num(v: unknown): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

function numOrNull(v: unknown): number | null {
  if (v == null) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

function isoDay(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  return String(v ?? "").slice(0, 10)
}

export async function checkCm360Drift(query: DataCheckQuery): Promise<Cm360DriftCheck> {
  try {
    const counts = (await query(CM360_DRIFT_COUNTS_SQL))[0] ?? {}
    const outOfWindowRows = num(counts.OUT_OF_WINDOW_ROWS)
    const sample =
      outOfWindowRows > 0
        ? (await query(CM360_DRIFT_OUT_OF_WINDOW_SQL)).map((r) => ({
            dateDay: isoDay(r.DATE_DAY),
            entityKey: String(r.ENTITY_KEY ?? ""),
            lineItemId: r.LINE_ITEM_ID == null ? null : String(r.LINE_ITEM_ID),
            driftKind: String(r.DRIFT_KIND ?? ""),
            factImpressions: numOrNull(r.FACT_IMPRESSIONS),
            sourceImpressions: numOrNull(r.SOURCE_IMPRESSIONS),
            impressionsRatio: numOrNull(r.IMPRESSIONS_RATIO),
          }))
        : []
    return {
      status: "ok",
      totalRows: num(counts.TOTAL_ROWS),
      inWindowRows: num(counts.IN_WINDOW_ROWS),
      outOfWindowRows,
      outOfWindowSample: sample,
    }
  } catch (err) {
    console.warn("[pacing-digest] CM360 drift check not available", err)
    return unavailable(err)
  }
}

export async function checkLabelMapDuplicates(query: DataCheckQuery): Promise<LabelMapDuplicateCheck> {
  try {
    const keys = labelMapDuplicateKeysFromRows(await query(LABEL_MAP_DUPLICATE_ACTIVE_KEYS_SQL))
    return { status: "ok", duplicateKeys: keys.length, sample: keys.slice(0, DATA_CHECK_SAMPLE_LIMIT) }
  } catch (err) {
    console.warn("[pacing-digest] label map duplicate check not available", err)
    return unavailable(err)
  }
}

const DEADLINE = Symbol("data-checks-deadline")

type Deadline = { ms: number; reached: Promise<typeof DEADLINE>; clear: () => void }

function startDeadline(ms: number): Deadline {
  let timer: ReturnType<typeof setTimeout> | undefined
  const reached = new Promise<typeof DEADLINE>((resolve) => {
    timer = setTimeout(() => resolve(DEADLINE), ms)
  })
  return { ms, reached, clear: () => clearTimeout(timer) }
}

async function withinDeadline<T>(
  work: Promise<T>,
  deadline: Deadline,
  label: string,
): Promise<T | DataCheckUnavailable> {
  const out = await Promise.race([work, deadline.reached])
  if (out !== DEADLINE) return out
  console.warn(`[pacing-digest] ${label} still running at the ${deadline.ms} ms data checks deadline; check not available`)
  return {
    status: "unavailable",
    reason: "deadline",
    message: `${label} did not finish within ${deadline.ms} ms`,
  }
}

async function runChecksWithin(query: DataCheckQuery, deadline: Deadline): Promise<PacingDigestDataChecks> {
  const [cm360Drift, labelMapDuplicates] = await Promise.all([
    withinDeadline(checkCm360Drift(query), deadline, "CM360 drift check"),
    withinDeadline(checkLabelMapDuplicates(query), deadline, "label map duplicate check"),
  ])
  return { cm360Drift, labelMapDuplicates }
}

export async function runPacingDigestDataChecks(
  query: DataCheckQuery,
  deadlineMs: number = DATA_CHECKS_DEADLINE_MS,
): Promise<PacingDigestDataChecks> {
  const deadline = startDeadline(deadlineMs)
  try {
    return await runChecksWithin(query, deadline)
  } finally {
    deadline.clear()
  }
}

/** A switch read that throws, or is still running at the deadline, counts as off. */
async function switchOnWithin(isOn: () => Promise<boolean>, deadline: Deadline, key: string): Promise<boolean> {
  try {
    const read = await Promise.race([isOn(), deadline.reached])
    if (read === DEADLINE) console.warn(`[pacing-digest] ${key} read still running at the ${deadline.ms} ms deadline; treating as off`)
    return read === true
  } catch (err) {
    console.warn(`[pacing-digest] ${key} read failed; treating as off`, err)
    return false
  }
}

export type LoadDataChecksDeps = {
  isOn: () => Promise<boolean>
  query: DataCheckQuery
  /** Defaults to `DATA_CHECKS_DEADLINE_MS`. */
  deadlineMs?: number
}

/**
 * Null when the switch is off (or its read fails, or is still running at the
 * deadline): the digest has no data checks section. Never runs past the deadline.
 */
export async function loadPacingDigestDataChecks(deps: LoadDataChecksDeps): Promise<PacingDigestDataChecks | null> {
  const deadline = startDeadline(deps.deadlineMs ?? DATA_CHECKS_DEADLINE_MS)
  try {
    if (!(await switchOnWithin(deps.isOn, deadline, "pacing_digest_data_checks"))) return null
    return await runChecksWithin(deps.query, deadline)
  } finally {
    deadline.clear()
  }
}

/** S5: the unmatched delivery queue as the digest counts it. */
export type DigestUnmatchedDelivery =
  | {
      status: "ok"
      windowDays: number
      entities: number
      spend: number
      /** Entities with a supplier note ready (`supplierNoteDue`). */
      noteDue: number
      /** The queue: Relabels > Unmapped. */
      href: string
    }
  | DataCheckUnavailable

export type LoadDigestUnmatchedDeps = {
  isOn: () => Promise<boolean>
  /** The queue read (`getUnmappedDelivery`). */
  load: () => Promise<{ windowDays: number; rows: UnmappedDeliveryRow[] }>
  todayISO: string
  href: string
  /** Defaults to `DATA_CHECKS_DEADLINE_MS`. */
  deadlineMs?: number
}

/**
 * S5 (switch `unmatched_delivery_queue`). Null when the switch is off, its
 * read fails or is still running at the deadline. The queue read fails soft
 * to "not available" and never runs the digest past the deadline.
 */
export async function loadDigestUnmatchedDelivery(deps: LoadDigestUnmatchedDeps): Promise<DigestUnmatchedDelivery | null> {
  const deadline = startDeadline(deps.deadlineMs ?? DATA_CHECKS_DEADLINE_MS)
  try {
    if (!(await switchOnWithin(deps.isOn, deadline, "unmatched_delivery_queue"))) return null
    const counted = deps.load().then(
      ({ windowDays, rows }): DigestUnmatchedDelivery => ({
        status: "ok",
        windowDays,
        entities: rows.length,
        spend: roundMoney2(rows.reduce((sum, row) => sum + row.spend, 0)),
        noteDue: rows.filter((row) => supplierNoteDue(row, deps.todayISO)).length,
        href: deps.href,
      }),
      (err: unknown) => {
        console.warn("[pacing-digest] unmatched delivery not available", err)
        return unavailable(err)
      },
    )
    return await withinDeadline(counted, deadline, "unmatched delivery read")
  } finally {
    deadline.clear()
  }
}

/** S17: the Data quality queue as the digest shows it. */
export type DigestDataQuality =
  | {
      status: "ok"
      open: number
      overdue: number
      overdueAfterDays: number
      /** Most overdue first; unassigned is one owner (ownerEmail null). */
      owners: DataQualityOwnerCount[]
      /** The queue: /data-quality, absolute, or empty when APP_BASE_URL is not set. */
      href: string
    }
  | DataCheckUnavailable

export type LoadDigestDataQualityDeps = {
  isOn: () => Promise<boolean>
  /** Every open item (`listOpenDataQualityItems`). */
  load: () => Promise<DataQualityItem[]>
  now: Date
  href: string
  /** Defaults to `DATA_CHECKS_DEADLINE_MS`. */
  deadlineMs?: number
}

/**
 * S17 (switch `data_quality_plan_list`). Null when the switch is off, its read
 * fails or is still running at the deadline: no section, so the email is as
 * before. A failed read is "not available"; the digest always sends.
 */
export async function loadDigestDataQualitySection(deps: LoadDigestDataQualityDeps): Promise<DigestDataQuality | null> {
  const deadline = startDeadline(deps.deadlineMs ?? DATA_CHECKS_DEADLINE_MS)
  try {
    if (!(await switchOnWithin(deps.isOn, deadline, "data_quality_plan_list"))) return null
    const counted = deps.load().then(
      (items): DigestDataQuality => ({
        status: "ok",
        open: items.length,
        overdue: items.filter((item) => isOverdue(item, deps.now)).length,
        overdueAfterDays: OVERDUE_AFTER_DAYS,
        owners: countByOwner(items, deps.now),
        href: deps.href,
      }),
      (err: unknown) => {
        console.warn("[pacing-digest] data quality queue not available", err)
        return unavailable(err)
      },
    )
    return await withinDeadline(counted, deadline, "data quality read")
  } finally {
    deadline.clear()
  }
}
