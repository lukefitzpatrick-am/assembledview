/**
 * The Data quality queue's stage 1 sources (S17, B60 Q2 option A). Each turns
 * a check's full result into findings and writes them through `recordFindings`.
 *
 * - Publish validation (S1) on every published version
 *   (`media_plan_masters.published_version_id`): the refuse list, one item
 *   per rule, plan and line. Plans of test and internal clients
 *   (`clients.is_test_client`) are skipped, as the finance checks skip them.
 *   It runs whether or not `publish_validation` is on: that switch decides
 *   whether publish refuses, and the plan pages list the same problems either
 *   way. The queue is the list to clear before it goes on.
 * - Relabel drift: an applied relabel whose label map row is missing or points
 *   elsewhere. Legacy map rows (no relabel) are not problems and write nothing.
 * - Unmatched delivery (S5b, C-387; UX2 D4 A: no longer needs `unmatched_delivery_queue`):
 *   the Relabels > Unmapped queue read (30 days of the three pacing facts),
 *   one item per plan and line where the suggestion names them, else per
 *   campaign. The plan's owner owns it; with no plan, no one (Q468: Unassigned,
 *   shared by every admin).
 *   Test-client plans are skipped. The read stops at 60 s (a failed read).
 *   A failed read leaves the open items as they are: no data is not "fixed".
 *
 * - Started but still Planned (Q410/Q411, Luke 14 Dec 2026): a published plan
 *   whose start date has passed and whose end has not, still marked planned
 *   or draft on the master. Only booked and approved campaigns are paced and
 *   counted, so it shows no pacing, spend or delivery. One item per plan.
 *   Test-client plans are skipped.
 *
 * The B34 Snowflake checks (CM360 drift, label map duplicates) are not
 * sources yet: they read a sample, not every row, and a sample would resolve
 * items still broken. Stage 2.
 *
 * Runs once a day from the relabel-drift cron (07:15 Melbourne).
 */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb, type Db } from "@/db"
import { isFeatureOn } from "@/lib/features/server"
import { publishPlanFromRows, type VersionLineRow } from "@/lib/mediaplan/publishValidation.server"
import { validatePlanForPublish } from "@/lib/mediaplan/publishValidation"
import { getUnmappedDelivery, type UnmappedDeliveryRow } from "@/lib/pacing/admin/unmappedDelivery"
import type { UnmappedPlacementQueryFn } from "@/lib/pacing/admin/unmappedPlacements"
import type { RelabelDriftFinding } from "@/lib/pacing/relabel/drift"
import { relabelsHref } from "@/lib/pacing/relabel/shared/relabelPageUrl"
import { querySnowflake } from "@/lib/snowflake/query"
import { formatDateShort } from "@/lib/format/date"
import { rowsOf } from "@/lib/xero/dbRows"

import { recordFindings, type DataQualityFinding, type RecordResult } from "./items.server"
import { ignoredKey, liveIgnoredKeys } from "./ignoredNames.server"
import { unmatchedDeliveryFindings } from "./unmatchedFindings"
import { PUBLISH_RULES, type DataQualityRuleKey } from "./rules"

type Exec = Pick<Db, "execute">

const PUBLISH_RULE_KEYS = PUBLISH_RULES.map((r) => `publish.${r}` as const)

function planEditHref(mbaNumber: string): string {
  return `/mediaplans/mba/${encodeURIComponent(mbaNumber)}/edit`
}

/** Findings for one published plan: its refusals grouped by rule and line, messages joined in line order. */
function publishFindingsForPlan(mbaNumber: string, rows: readonly VersionLineRow[]): DataQualityFinding[] {
  const byKey = new Map<string, DataQualityFinding>()
  for (const problem of validatePlanForPublish(publishPlanFromRows(rows)).refuse) {
    const ruleKey = `publish.${problem.rule}` as DataQualityRuleKey
    if (!(PUBLISH_RULE_KEYS as readonly string[]).includes(ruleKey)) continue
    const lineItemId = problem.lineItemId || null
    const key = `${ruleKey}|${lineItemId ?? ""}`
    const found = byKey.get(key)
    if (found) {
      found.message = `${found.message} ${problem.message}`.slice(0, 2000)
      continue
    }
    byKey.set(key, {
      ruleKey,
      mbaNumber,
      lineItemId,
      message: problem.message.slice(0, 2000),
      fixLabel: "Open the plan",
      fixHref: planEditHref(mbaNumber),
    })
  }
  return [...byKey.values()]
}

/** Every published version's refusals, read in one query. */
async function publishValidationFindings(db: Exec): Promise<DataQualityFinding[]> {
  const rows = rowsOf<VersionLineRow & { mba_number: string }>(
    await db.execute(sql`
      SELECT m.mba_number, v.campaign_start_date::text AS campaign_start_date, v.campaign_end_date::text AS campaign_end_date,
        li.line_item_id, li.channel::text AS channel, li.buy_type, li.publisher, li.platform, li.attrs, li.bursts
      FROM media_plan_masters m
      JOIN media_plan_versions v ON v.id = m.published_version_id
      LEFT JOIN clients c ON c.id = m.client_id
      LEFT JOIN line_items li ON li.version_id = v.id
      WHERE NOT coalesce(c.is_test_client, false)
      ORDER BY m.mba_number, li.position
    `),
  )
  const byPlan = new Map<string, VersionLineRow[]>()
  for (const row of rows) {
    const list = byPlan.get(row.mba_number) ?? []
    list.push(row)
    byPlan.set(row.mba_number, list)
  }
  return [...byPlan].flatMap(([mba, planRows]) => publishFindingsForPlan(mba, planRows))
}

const STARTED_PLANNED_RULE_KEYS = ["status.started_still_planned"] as const

export type StartedStillPlanned = { mbaNumber: string; clientName: string | null; campaignName: string | null; startDate: string }

/**
 * Q411: published plans that have started (Sydney today) and not ended, still
 * planned or draft on the master (`campaign_status` is commercial status and
 * lives there). Test and internal clients are skipped. Also listed on Sources (Q563).
 */
export async function readStartedStillPlanned(db: Exec = getDb()): Promise<StartedStillPlanned[]> {
  const rows = rowsOf<{ mba_number: string; client_name: string | null; campaign_name: string | null; campaign_start_date: string }>(
    await db.execute(sql`
      SELECT m.mba_number, coalesce(nullif(trim(m.mp_client_name), ''), c.mp_client_name) AS client_name,
        m.campaign_name, m.campaign_start_date::text AS campaign_start_date
      FROM media_plan_masters m
      LEFT JOIN clients c ON c.id = m.client_id
      WHERE m.published_version_id IS NOT NULL
        AND lower(trim(coalesce(m.campaign_status, ''))) IN ('planned', 'draft')
        AND m.campaign_start_date <= (now() AT TIME ZONE 'Australia/Sydney')::date
        AND (m.campaign_end_date IS NULL OR m.campaign_end_date >= (now() AT TIME ZONE 'Australia/Sydney')::date)
        AND NOT coalesce(c.is_test_client, false)
      ORDER BY m.mba_number
    `),
  )
  return rows.map((r) => ({ mbaNumber: r.mba_number, clientName: r.client_name, campaignName: r.campaign_name, startDate: r.campaign_start_date }))
}

async function startedStillPlannedFindings(db: Exec): Promise<DataQualityFinding[]> {
  return (await readStartedStillPlanned(db)).map((row) => ({
    ruleKey: "status.started_still_planned",
    mbaNumber: row.mbaNumber,
    lineItemId: null,
    message:
      `Started on ${formatDateShort(`${row.startDate}T00:00:00`)} but still marked Planned, so it has no pacing, ` +
      "spend or delivery. If it is running, set it to Booked or Approved and publish.",
    fixLabel: "Open the plan",
    fixHref: planEditHref(row.mbaNumber),
  }))
}

/** Drift findings with a plan; one per plan and target line (two entities on one line share an item). */
function relabelDriftFindings(drift: readonly RelabelDriftFinding[]): DataQualityFinding[] {
  const byKey = new Map<string, DataQualityFinding>()
  for (const d of drift) {
    const mbaNumber = d.mbaNumber?.trim()
    if (d.kind !== "drift" || !mbaNumber) continue
    const lineItemId = d.relabelLineItemId || null
    const key = `${mbaNumber}|${lineItemId ?? ""}`
    const found = byKey.get(key)
    if (found) {
      found.message = `${found.message} ${d.message}`.slice(0, 2000)
      continue
    }
    byKey.set(key, {
      ruleKey: "relabel.drift",
      mbaNumber,
      lineItemId,
      message: d.message.slice(0, 2000),
      fixLabel: "Open the relabel log",
      fixHref: relabelsHref({ tab: "log", mba: mbaNumber, id: d.relabelId ?? null }),
    })
  }
  return [...byKey.values()]
}

/** S5b: MBAs of test and internal clients' plans, lower case. */
async function testClientMbas(db: Exec): Promise<Set<string>> {
  const rows = rowsOf<{ mba: string }>(
    await db.execute(sql`
      SELECT lower(m.mba_number) AS mba FROM media_plan_masters m JOIN clients c ON c.id = m.client_id
      WHERE c.is_test_client
    `),
  )
  return new Set(rows.map((r) => r.mba))
}

async function withoutIgnored(rows: UnmappedDeliveryRow[], db: Exec): Promise<UnmappedDeliveryRow[]> {
  const ignored = await liveIgnoredKeys(db)
  return ignored.size ? rows.filter((r) => !ignored.has(ignoredKey(r.channel, r.platformEntityId))) : rows
}

/** S5b: the whole unmatched read stops here, as the digest's does, so the cron keeps its 300 s. */
const UNMATCHED_READ_DEADLINE_MS = 60_000

/** The live warehouse read, each query capped like the digest's (`loadDigestUnmatched`). */
const liveQuery: UnmappedPlacementQueryFn = (sqlText, binds, options) =>
  querySnowflake<Record<string, unknown>>(sqlText, binds, { ...options, timeoutMs: UNMATCHED_READ_DEADLINE_MS })

/**
 * S5b: the queue's rows, or null when the read fails or passes the deadline.
 * UX2 (D4 A, Luke 30 Nov 2026): Data quality is the one inbox, so the sweep
 * reads the queue whenever `data_quality_queue` is on; `unmatched_delivery_queue`
 * keeps only the Relabels age column, the supplier note and the digest section.
 * `unmapped_delivery` (on by default) still gates it: its fix links open that tab.
 */
async function readUnmatchedDelivery(query: UnmappedPlacementQueryFn, deadlineMs: number): Promise<UnmappedDeliveryRow[] | null> {
  if (!(await isFeatureOn("unmapped_delivery"))) return null
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`unmatched delivery read passed ${deadlineMs} ms`)), deadlineMs)
    })
    return (await Promise.race([getUnmappedDelivery(query), deadline])).rows
  } catch (err) {
    console.warn("[data-quality] unmatched delivery not available; its open items are left as they are", err)
    return null
  } finally {
    clearTimeout(timer)
  }
}

export type SweepResult = {
  publish: RecordResult | null
  relabelDrift: RecordResult | null
  /** Q411: started but still Planned. */
  startedPlanned?: RecordResult | null
  /** S5b: absent when the queue read failed. */
  unmatchedDelivery?: RecordResult
}

/**
 * The daily sweep. Null when `data_quality_queue` is off (nothing read or
 * written). `relabelDrift` is the full drift report's findings, or null when
 * the drift check failed: then relabel items are left as they are. The
 * unmatched delivery queue is read (Snowflake) before the transaction opens.
 *
 * One transaction under an advisory lock: a second sweep waits for the first
 * to commit, then reads afresh, so it never resolves an item the other has
 * just found again.
 */
export async function runDataQualitySweep(
  relabelDrift: readonly RelabelDriftFinding[] | null,
  db: Pick<Db, "transaction"> = getDb(),
  query: UnmappedPlacementQueryFn = liveQuery,
  unmatchedDeadlineMs: number = UNMATCHED_READ_DEADLINE_MS,
): Promise<SweepResult | null> {
  if (!(await isFeatureOn("data_quality_queue"))) return null
  const unmatched = await readUnmatchedDelivery(query, unmatchedDeadlineMs)
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('data_quality_sweep'))`)
    const publish = await recordFindings(PUBLISH_RULE_KEYS, await publishValidationFindings(tx), tx)
    const drift = relabelDrift ? await recordFindings(["relabel.drift"], relabelDriftFindings(relabelDrift), tx) : null
    const startedPlanned = await recordFindings(STARTED_PLANNED_RULE_KEYS, await startedStillPlannedFindings(tx), tx)
    const delivery = unmatched
      ? await recordFindings(
          ["delivery.unmatched"],
          // Q468: no plan means no owner; Unassigned is the admins' shared list. Q464: ignored names drop out (their items resolve).
          unmatchedDeliveryFindings(await withoutIgnored(unmatched, tx), null, await testClientMbas(tx)),
          tx,
        )
      : null
    return { publish, relabelDrift: drift, startedPlanned, ...(delivery ? { unmatchedDelivery: delivery } : {}) }
  })
}
