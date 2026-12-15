import "server-only"

import {
  countByOwner,
  isOverdue,
  OVERDUE_AFTER_DAYS,
  type DataQualityItem,
  type DataQualityOwnerCount,
} from "@/lib/dataQuality/rules"

/**
 * The pacing digest's Data quality section (S17, switch `data_quality_plan_list`).
 * The digest cron runs Tue and Fri at 09:30 AEDT (08:30 AEST), `30 22 * * 1,4` UTC.
 * The read fails soft: an error gives a "check not available" line and the
 * digest still sends. One deadline (`DATA_CHECKS_DEADLINE_MS`) covers the
 * switch read and the queue read, so they can never stall the digest (B34fix).
 * The B34 data checks (CM360 drift, label map duplicates) and the S5 unmatched
 * delivery count were retired with their switches (Q562).
 */

/**
 * The switch read and the queue read together stop after this. A read still
 * running is "check not available" (reason `deadline`); a switch read still
 * running counts as off. The read is not cancelled.
 */
export const DATA_CHECKS_DEADLINE_MS = 45_000

export type DataCheckUnavailable = {
  status: "unavailable"
  /**
   * `missing_view`: the object isn't there yet (CD1 not applied).
   * `deadline`: the check was still running at `DATA_CHECKS_DEADLINE_MS`.
   */
  reason: "missing_view" | "error" | "deadline"
  message: string
}

export function isMissingSnowflakeObjectError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err)
  return /does not exist or not authorized/i.test(msg)
}

function unavailable(err: unknown): DataCheckUnavailable {
  const message = err instanceof Error ? err.message : String(err)
  return { status: "unavailable", reason: isMissingSnowflakeObjectError(err) ? "missing_view" : "error", message }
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
