/**
 * T4a — one transactional media-plan save on Postgres (`DATABASE_URL`).
 *
 * Replaces the Xano 20-table fan-out with a single Drizzle transaction:
 * resolve versionId → (publish/new_version: copy billing_overrides from base
 * version — `baseVersionId` when sent, else version_number = newVn − 1)
 * → load billing_overrides → attachOverridesToLineInputs →
 * computeCampaignFinancials → replace-set line_items → explode schedule_months
 * → reconcileOverrideSources (source='override') → legacy_schedules mirror →
 * publish guards (BOSS006) + mba_fee_snapshots.
 *
 * Financials (and therefore the billing blob) are computed WITH overrides
 * attached so blob months and schedule_months agree. Delivery stays
 * override-free inside computeCampaignFinancials.
 *
 * MB-2: publish/new_version copies base-version overrides onto the new versionId
 * before the MB-22 payload replace-set and the override read that feeds
 * financials; deleted-line overrides are dropped and named in the response
 * (never silent).
 *
 * MB-22: for every line_item_id present in the save payload, billing_overrides
 * become exactly the payload's billingOverride/feeOverride (REPLACE-SET);
 * a payload line with no override deletes that line's rows. Scoped only to
 * line ids in the payload (partial MBA still emits every line).
 *
 * MB-25: REPLACE-SET runs only when `billingOverrides.authoritative === true`
 * (client loaded overrides successfully). Otherwise skip and leave DB rows
 * untouched. `clearedLineIds` deletes Reset-to-auto lines even after refetch.
 */
import { and, count, eq, inArray, sql } from "drizzle-orm"
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js"

import { getDb, schema, type Db } from "@/db"
import { loadTrueUpLocks, type LockExecutor } from "@/lib/finance/trueUp/locks"
import { replaceSetLockConflicts, TRUE_UP_LOCKED_CODE, trueUpLockMessage } from "@/lib/finance/trueUp/resetGuard"
import { DOC_SKIP_REASON } from "@/lib/docs/saveDocSteps"
import {
  runPublishDocumentsBestEffort,
  type PublishDocumentsResult,
} from "@/lib/docs/publishDocumentsAfterCommit"
import type { LineChannel } from "@/db/schema"
import { normalizeMonthKey } from "@/lib/finance/accrual"
import {
  computeCampaignFinancials,
  resolveFeePctFromFeeLoading,
} from "@/lib/finance/computeCampaignFinancials"
import {
  evaluateAdServingZeroTripwire,
  lineAdServingTotalsFromSchedule,
  logAdServingZeroTripwire,
  withAdServingTripwireCompute,
} from "@/lib/billing/adServingSaveTripwire"
import { computeApprovedSlice, type ApprovedSlice } from "@/lib/finance/approvedSlice"
import { extraFeesInput, withoutExtraFees, type ExtraFee } from "@/lib/mediaplan/extraFees"
import { computeSnapshotChecksum } from "@/lib/docs/snapshotChecksum"
import {
  evaluateFullScopeGate,
  getSaveGateFullScopeMode,
} from "@/lib/finance/fullScopeGate"
import type {
  BillingOverride,
  FeeLoading,
  AdServingOverride,
  FeeOverride,
  LineItemInput,
} from "@/lib/finance/campaignFinancials.types"
import {
  attachOverridesToLineInputs,
  type BillingOverrideRow,
} from "@/lib/finance/billingOverrides"
import {
  buildCanonicalBillingLineIdSet,
  canonicalBillingLineIdSetHas,
  toBillingOverrideLineItemId,
} from "@/lib/finance/manualBillingOverridesUi"
import {
  shouldReplaceBillingOverridesFromPayload,
  type BillingOverridesSaveEnvelope,
} from "@/lib/finance/billingOverridesSaveIntent"
import { validateManualOverrideSumRules } from "@/lib/finance/recomputeBillingScheduleOnSave"
import {
  applyMbaScopeLineApprovals,
  billingMonthYearsFromSchedule,
  countableMbaScopeLineIds,
  persistedMbaScopeFromResolved,
  resolveMbaScopeInput,
  selectedMonthYearsForFinancials,
  type PersistedMbaScope,
} from "@/lib/mediaplan/mbaScopeForSave"
import { scheduleHeadersForSaveLine } from "@/lib/billing/scheduleHeaders"
import type { BillingMonth } from "@/lib/billing/types"
import {
  evaluatePostgresAutoDivergence,
  type AutoBillingCorrectionSummary,
} from "@/lib/billing/postgresAutoBillingCorrection"
import {
  assertVersionMutable,
  VersionImmutableError,
} from "@/lib/mediaplan/assertVersionMutable"
import { normalisePublishedByEmail } from "@/lib/mediaplan/versionPublication"
import { campaignStatusForWrite } from "@/lib/mediaplan/campaignStatusGuard"
import { classifySaveUniqueViolation } from "@/lib/data/classifySaveUniqueViolation"
import { loadMasterLineIdHistory } from "@/lib/data/lineIdHistory"
import { computeLineIdFloors } from "@/lib/mediaplan/lineItemIds"
import {
  findRetiredLineIdReuse,
  resolveContinuingVersionIds,
  retiredLineIdMessage,
} from "@/lib/mediaplan/retiredLineIds"
import {
  explodeScheduleToMonthRows,
  type ScheduleMonthInsert,
} from "@/scripts/migration/_scheduleTransform"
import { toCents } from "@/lib/money"
import { readDeliveryFlags } from "@/lib/delivery/deliveryFlags.server"
import { isFeatureOn } from "@/lib/features/server"
import { publishRefusal } from "@/lib/mediaplan/publishValidation.server"
import { billingCellsOf, carryHolds, carryKeptMonths } from "@/lib/finance/billedMonths/billedMonths"
import { centsLabel, monthShort } from "@/lib/finance/revisions/panelModel"
import { billedSentSql } from "@/lib/finance/billedSent"
import { rowsOf } from "@/lib/xero/dbRows"
import { getMelbourneMonthISO } from "@/lib/dates/melbourne"
import { monthRange } from "@/lib/finance/trueUp/compute"
import { computeBillingOverrideDateBasis, type BurstDateLike } from "@/lib/finance/billingOverrideDateBasis"
import type { BilledMonthsChoice } from "@/lib/finance/billedMonths/choice"
import { baseCells, billedMonthsGate } from "@/lib/finance/billedMonths/server"
import { writeCreditRecord } from "@/lib/finance/credits"
import { isUniqueViolation } from "@/lib/db/pgError"

export { classifySaveUniqueViolation } from "@/lib/data/classifySaveUniqueViolation"

type Schema = typeof schema
type Tx = PostgresJsDatabase<Schema>

export type SavePlanMode = "draft" | "new_version" | "publish"

export type SavePlanLineItem = {
  lineItemId: string
  channel: LineChannel
  position?: number | null
  market?: string | null
  buyingDemo?: string | null
  buyType?: string | null
  publisher?: string | null
  platform?: string | null
  bidStrategy?: string | null
  fixedCostMedia?: boolean | null
  /** B23: Melbourne date the line becomes fixed cost (`YYYY-MM-DD`). Null: the whole flight. */
  fixedCostFrom?: string | null
  clientPaysForMedia?: boolean | null
  budgetIncludesFees?: boolean | null
  noAdserving?: boolean | null
  bursts: unknown
  attrs?: Record<string, unknown> | null
  /** Compute path media type (may differ from channel enum, e.g. socialMedia). */
  mediaType: string
  rate: number
  enteredAmount: number
  feePct?: number
  approval?: "approved" | "excluded"
  label?: string
  billingOverride?: BillingOverride
  feeOverride?: FeeOverride
  /** Prebill ad serving months (billing_overrides component 'adserving'). */
  adServingOverride?: AdServingOverride
}

export type SavePlanVersionInput = {
  masterId: number
  mbaNumber: string
  versionNumber: number
  mode: SavePlanMode
  campaignName?: string | null
  campaignStatus?: string | null
  campaignStartDate?: string | null
  campaignEndDate?: string | null
  brand?: string | null
  clientContact?: string | null
  poNumber?: string | null
  campaignBudgetCents?: number | null
  fixedFee?: boolean | null
  /** Extra fees inside the fee total (Q1006). Omitted = none. */
  extraFees?: ExtraFee[]
  channelFlags?: Record<string, unknown> | null
  mediaPlanFile?: unknown
  mbaPdfFile?: unknown
  aaMediaPlanFile?: unknown
  lineItems: SavePlanLineItem[]
  feeLoading: FeeLoading
  /** On publish — stored in mba_fee_snapshots.fees (defaults to feeLoading). */
  feeSnapshot?: Record<string, unknown>
  /**
   * VC Stage 1 — lowercased email of the publisher. Required for mode:'publish'
   * from the route (missing → stamp published_at, leave published_by null).
   */
  publishedByEmail?: string | null
  /**
   * Month chips at approve time (`January 2026` / `2026-01`). Empty → all
   * billing months in the approved slice. Legacy alias for `mbaScope.monthYears`
   * when `mbaScope` is absent.
   */
  selectedMonthYears?: readonly string[]
  /**
   * Client MBA scope. When present, `lineItemIds` overrides per-line `approval`
   * (null = all approved; [] = none). `monthYears` null = all billing months.
   */
  mbaScope?: {
    lineItemIds: string[] | null
    monthYears: string[] | null
  } | null
  getRateForMediaType?: (mediaType: string) => number
  adservaudio?: number
  /**
   * O4 — editor working billing snapshot for post-save correction toast.
   * AUTO drift vs server recompute never blocks; manual C2 still does.
   */
  clientBillingSchedulePreview?: BillingMonth[] | null
  /**
   * MB-25 — override REPLACE-SET intent. `authoritative: true` only when the
   * client successfully loaded billing_overrides. Missing / false → skip
   * REPLACE-SET (never delete on unknown).
   */
  billingOverrides?: BillingOverridesSaveEnvelope | null
  /**
   * Version this cut is forked from. Publish/new_version billing-override
   * carry reads this row (not the current tip) when set.
   */
  baseVersionId?: number | null
  /**
   * S2 A: what happens to invoiced months this publish would change. Read
   * only with `billed_months_choice` on; `keep` copies the published tip's
   * billing for those months.
   */
  billedMonthsChoice?: BilledMonthsChoice | null
  /**
   * Test-only injection point for the PENFOLD016/BOSS006 kill-shot.
   * Must throw to abort between line_items and schedule_months writes.
   */
  _testHooks?: {
    afterLineItemsInsert?: () => void | Promise<void>
  }
}

/** Override rows dropped on publish/new_version because the line no longer exists. */
export type DroppedBillingOverride = {
  lineItemId: string
  component: "media" | "fee" | "adserving"
  reason?: string | null
}

export type SavePlanVersionResult = {
  versionId: number
  /** Version number actually written (server-resolved for publish/new_version). */
  versionNumber: number
  lineCount: number
  scheduleRowCount: number
  published: boolean
  /**
   * Server-computed billing/delivery blobs persisted on the version
   * (`legacy_schedules`). Required by the post-commit Xano mirror.
   */
  legacySchedules: {
    billingSchedule: unknown
    deliverySchedule: unknown
  }
  /** Present when AUTO lines in the client preview diverged from server recompute. */
  billingCorrection?: AutoBillingCorrectionSummary | null
  /**
   * MB-2 — overrides on the base tip whose line_item_id is absent from the new
   * version's line_items. Always named when non-empty; never silent-drop.
   */
  droppedBillingOverrides?: DroppedBillingOverride[]
  /**
   * Best-effort documents after commit (option b). Always present so the
   * save modal cannot treat a missing payload as silence.
   */
  documents: PublishDocumentsResult
}

export type SavePlanErrorCode =
  | "MISSING_LINE_ITEM_ID"
  | "DUPLICATE_LINE_ITEM_ID"
  | "VERSION_ALREADY_EXISTS"
  | "BOSS006_EMPTY_PUBLISH"
  | "SCHEDULE_EXPLODE_FAILED"
  | "MASTER_NOT_FOUND"
  | "UNIQUE_VIOLATION"
  | "C1_FULL_SCOPE"
  | "BILLING_OVERRIDE_SUM_VIOLATION"
  | "VERSION_PUBLISHED_IMMUTABLE"
  | "LINE_ITEM_ID_RETIRED"
  | "TRUE_UP_LOCKED"
  | "PUBLISH_VALIDATION_REFUSED"
  | "BILLED_MONTHS_CHOICE_REQUIRED"
  | "BILLED_MONTHS_CREDIT_UNAVAILABLE"
  | "BILLED_MONTHS_CHANGED"
  | "BILLED_MONTHS_KEEP_FAILED"
  | "BILLED_MONTHS_NO_OPEN_MONTH"

export class SavePlanError extends Error {
  readonly code: SavePlanErrorCode
  readonly lineItemId?: string
  /** Extra JSON for the route response (e.g. `retiredLineItemIds`). */
  readonly details?: Record<string, unknown>

  constructor(
    code: SavePlanErrorCode,
    message: string,
    lineItemId?: string,
    details?: Record<string, unknown>
  ) {
    super(message)
    this.name = "SavePlanError"
    this.code = code
    this.lineItemId = lineItemId
    this.details = details
  }
}

/**
 * Never reuse a line id within a plan (Luke, 29 Oct 2026). Runs inside the
 * save txn after the version row resolves and before the line_items
 * replace-set, so a draft overwrite still sees the rows it is replacing.
 * A line on the continuing version keeps its id; an id another version used
 * that the continuing version does not carry is refused (409), never
 * renumbered here (the editor's billing, scope, KPI and ingest state all
 * reference the id it sent).
 */
async function assertNoRetiredLineIdReuse(
  tx: Tx,
  input: Pick<
    SavePlanVersionInput,
    "masterId" | "mbaNumber" | "mode" | "baseVersionId" | "lineItems"
  >,
  targetVersionId: number
): Promise<void> {
  if (input.lineItems.length === 0) return
  const history = await loadMasterLineIdHistory(tx, input.masterId)
  const continuingVersionIds = resolveContinuingVersionIds({
    mode: input.mode,
    versions: history.versions,
    targetVersionId,
    baseVersionId: input.baseVersionId ?? null,
  })
  const reuse = findRetiredLineIdReuse({
    versions: history.versions,
    rows: history.rows,
    continuingVersionIds,
    incomingLineItemIds: input.lineItems.map((l) => String(l.lineItemId)),
  })
  if (reuse.length === 0) return
  throw new SavePlanError(
    "LINE_ITEM_ID_RETIRED",
    retiredLineIdMessage(reuse),
    reuse[0]!.lineItemId,
    {
      retiredLineItemIds: reuse,
      lineIdFloors: computeLineIdFloors(
        input.mbaNumber,
        history.rows.map((r) => r.lineItemId)
      ),
    }
  )
}

function monthToDate(monthKey: string): string | null {
  if (!/^\d{4}-\d{2}$/.test(monthKey)) return null
  return `${monthKey}-01`
}

function validateLineItemIds(lines: SavePlanLineItem[]): void {
  const seen = new Map<string, number>()
  for (let i = 0; i < lines.length; i++) {
    const id = String(lines[i]?.lineItemId ?? "").trim()
    if (!id) {
      throw new SavePlanError(
        "MISSING_LINE_ITEM_ID",
        `line_item_id is required (row index ${i}); client must supply stable ids — never regenerate on save`
      )
    }
    if (seen.has(id)) {
      throw new SavePlanError(
        "DUPLICATE_LINE_ITEM_ID",
        `Duplicate line_item_id "${id}" in save payload — aborting transaction`,
        id
      )
    }
    seen.set(id, i)
  }
}

function toLineItemInputs(lines: SavePlanLineItem[]): LineItemInput[] {
  return lines.map((l) => {
    const headers = scheduleHeadersForSaveLine(l.mediaType, l)
    return {
      lineItemId: String(l.lineItemId).trim(),
      mediaType: l.mediaType,
      buyType: l.buyType ?? "cpc",
      rate: l.rate,
      enteredAmount: l.enteredAmount,
      budgetIncludesFees: Boolean(l.budgetIncludesFees),
      clientPaysForMedia: Boolean(l.clientPaysForMedia),
      noAdserving: l.noAdserving ?? undefined,
      feePct: l.feePct,
      bursts: (Array.isArray(l.bursts) ? l.bursts : []) as LineItemInput["bursts"],
      approval: l.approval ?? "approved",
      billingOverride: l.billingOverride,
      feeOverride: l.feeOverride,
      adServingOverride: l.adServingOverride,
      label: l.label,
      scheduleHeader1: headers.header1,
      scheduleHeader2: headers.header2,
    }
  })
}

type ScheduleRow = ScheduleMonthInsert

/**
 * Mark billing schedule months covered by `billing_overrides` as source='override',
 * using override amounts (schema: months jsonb → schedule_months.source='override').
 * Ad serving rows keep the computed amount (the compute rescales Prebill months to
 * the line's ad serving) and are only stamped; a month the compute left out stays out.
 */
export function reconcileOverrideSources(
  rows: ScheduleMonthInsert[],
  overrides: Array<{
    lineItemId: string
    component: string | null
    months: unknown
  }>
): ScheduleRow[] {
  const out: ScheduleRow[] = rows.map((r) => ({ ...r, source: "computed" as const }))
  const index = new Map<string, number>()
  for (let i = 0; i < out.length; i++) {
    const r = out[i]!
    index.set(
      [r.versionId, r.lineItemId, r.component, r.basis, r.month].join("|"),
      i
    )
  }

  for (const ov of overrides) {
    const lineItemId = String(ov.lineItemId ?? "").trim()
    if (!lineItemId) continue
    const component =
      ov.component === "fee" ? "fee" : ov.component === "adserving" ? "adserving" : "media"
    let monthsRaw = ov.months
    if (typeof monthsRaw === "string") {
      try {
        monthsRaw = JSON.parse(monthsRaw)
      } catch {
        continue
      }
    }
    if (!Array.isArray(monthsRaw)) continue
    for (const entry of monthsRaw) {
      if (!entry || typeof entry !== "object") continue
      const monthLabel = String((entry as { month?: unknown }).month ?? "").trim()
      const monthKey = normalizeMonthKey(monthLabel)
      if (!monthKey) continue
      const monthDate = monthToDate(monthKey)
      if (!monthDate) continue
      const amountRaw = (entry as { amount?: unknown }).amount
      const amountNum =
        typeof amountRaw === "number"
          ? amountRaw
          : Number.parseFloat(String(amountRaw ?? "").replace(/[$,\s]/g, ""))
      if (!Number.isFinite(amountNum)) continue
      const amountCents = toCents(amountNum)
      const versionId = out[0]?.versionId ?? rows[0]?.versionId
      if (versionId == null) continue
      const key = [versionId, lineItemId, component, "billing", monthDate].join("|")
      const existingIdx = index.get(key)
      if (existingIdx != null) {
        out[existingIdx] = {
          ...out[existingIdx]!,
          ...(component === "adserving" ? {} : { amountCents }),
          source: "override",
        }
      } else if (component !== "adserving") {
        const row: ScheduleRow = {
          versionId,
          lineItemId,
          component,
          basis: "billing",
          month: monthDate,
          amountCents,
          source: "override",
        }
        index.set(key, out.length)
        out.push(row)
      }
    }
  }
  return out
}

function approvedLineIdsFromInput(lines: SavePlanLineItem[]): string[] {
  return lines
    .filter((l) => (l.approval ?? "approved") !== "excluded")
    .map((l) => String(l.lineItemId).trim())
    .filter(Boolean)
}

function extractOffendingLineItemId(err: unknown, fallbackIds: string[]): string | undefined {
  const msg = err instanceof Error ? err.message : String(err ?? "")
  for (const id of fallbackIds) {
    if (id && msg.includes(id)) return id
  }
  const m = msg.match(/line_item_id[^=]*=\(([^)]+)\)/i)
  return m?.[1]?.split(",")[1]?.trim() ?? m?.[1]?.trim()
}

/**
 * O4.6 — publish/new_version ignore the client number and take Postgres tip+1
 * inside the txn. Draft-overwrite keeps targeting the loaded version.
 */
async function resolveVersionNumberForSave(
  tx: Tx,
  input: Pick<SavePlanVersionInput, "masterId" | "mode" | "versionNumber">
): Promise<number> {
  if (input.mode === "draft") return input.versionNumber

  const [tip] = await tx
    .select({
      maxVn: sql<number>`coalesce(max(${schema.mediaPlanVersions.versionNumber}), 0)`,
    })
    .from(schema.mediaPlanVersions)
    .where(eq(schema.mediaPlanVersions.masterId, input.masterId))
  return Number(tip?.maxVn ?? 0) + 1
}

const BILLING_OVERRIDES_PUBLISH_CARRY_KIND = "billing_overrides_publish_carry"

type BaseOverrideRow = {
  lineItemId: string
  component: "media" | "fee" | "adserving"
  months: unknown
  mode: string | null
  reason: string | null
  dateBasis: string | null
}

/**
 * MB-2 — when publish/new_version inserts a new version row, copy billing_overrides
 * from the fork base (`baseVersionId` when sent; else version_number = newVn − 1)
 * for line_item_ids that still exist. Deleted-line overrides are returned as
 * `dropped` (never silent).
 *
 * TRANSITIONAL (VC-3): once Revisions land, the revision holds its own overrides
 * and Publish promotes them. At that point copying from the prior row becomes a
 * competing second source and this carry must go. Do not expand this path meanwhile.
 */
async function carryBillingOverridesToNewVersion(
  tx: Tx,
  args: {
    masterId: number
    newVersionId: number
    newVersionNumber: number
    livingLineItemIds: ReadonlySet<string>
    baseVersionId?: number | null
  }
): Promise<{
  carried: number
  dropped: DroppedBillingOverride[]
  fromVersionId: number | null
}> {
  if (args.newVersionNumber <= 1) {
    return { carried: 0, dropped: [], fromVersionId: null }
  }

  let base: { id: number } | undefined
  if (args.baseVersionId != null) {
    const [row] = await tx
      .select({ id: schema.mediaPlanVersions.id })
      .from(schema.mediaPlanVersions)
      .where(
        and(
          eq(schema.mediaPlanVersions.id, args.baseVersionId),
          eq(schema.mediaPlanVersions.masterId, args.masterId)
        )
      )
      .limit(1)
    base = row
  } else {
    const [row] = await tx
      .select({ id: schema.mediaPlanVersions.id })
      .from(schema.mediaPlanVersions)
      .where(
        and(
          eq(schema.mediaPlanVersions.masterId, args.masterId),
          eq(schema.mediaPlanVersions.versionNumber, args.newVersionNumber - 1)
        )
      )
      .limit(1)
    base = row
  }
  if (!base) {
    return { carried: 0, dropped: [], fromVersionId: null }
  }

  const baseRows: BaseOverrideRow[] = await tx
    .select({
      lineItemId: schema.billingOverrides.lineItemId,
      component: schema.billingOverrides.component,
      months: schema.billingOverrides.months,
      mode: schema.billingOverrides.mode,
      reason: schema.billingOverrides.reason,
      dateBasis: schema.billingOverrides.dateBasis,
    })
    .from(schema.billingOverrides)
    .where(eq(schema.billingOverrides.versionId, base.id))

  if (baseRows.length === 0) {
    return { carried: 0, dropped: [], fromVersionId: base.id }
  }

  const toCopy: BaseOverrideRow[] = []
  const dropped: DroppedBillingOverride[] = []
  for (const row of baseRows) {
    const lineItemId = String(row.lineItemId ?? "").trim()
    const component: "media" | "fee" | "adserving" =
      row.component === "fee" || row.component === "adserving" ? row.component : "media"
    // MB-11: membership is canonical (bare ↔ billing-{media}::bare).
    if (!lineItemId || !canonicalBillingLineIdSetHas(args.livingLineItemIds, lineItemId)) {
      dropped.push({
        lineItemId: lineItemId || "(missing)",
        component,
        reason: row.reason,
      })
      continue
    }
    toCopy.push(row)
  }

  if (toCopy.length > 0) {
    await tx.insert(schema.billingOverrides).values(
      toCopy.map((r) => ({
        versionId: args.newVersionId,
        lineItemId: String(r.lineItemId).trim(),
        // Raw component: a Prebill adserving row must not become a second media row.
        component: r.component === "fee" || r.component === "adserving" ? r.component : ("media" as const),
        mode: r.mode ?? "manual",
        reason: r.reason,
        months: r.months,
        dateBasis: r.dateBasis,
      }))
    )
  }

  return { carried: toCopy.length, dropped, fromVersionId: base.id }
}

/**
 * MB-22 REPLACE-SET + MB-25 intent gate.
 * For each line id present in the payload, billing_overrides become exactly
 * the payload's billingOverride / feeOverride. A payload line with no override
 * deletes that line's rows. Scoped to payload line ids only (canonical match).
 * Additionally deletes every clearedLineIds entry (Reset-to-auto tombstone).
 */
async function replaceBillingOverridesFromPayload(
  tx: Tx,
  versionId: number,
  lineItems: SavePlanLineItem[],
  envelope: BillingOverridesSaveEnvelope | null | undefined,
  mbaNumber: string
): Promise<"applied" | "skipped"> {
  if (!shouldReplaceBillingOverridesFromPayload(envelope)) {
    console.warn(
      "[savePlan] MB-25: skipping billing_overrides REPLACE-SET (authoritative≠true)",
      {
        versionId,
        authoritative: envelope?.authoritative ?? null,
        clearedLineIds: envelope?.clearedLineIds?.length ?? 0,
      }
    )
    return "skipped"
  }

  if (lineItems.length === 0 && !(envelope?.clearedLineIds?.length)) {
    return "applied"
  }

  const payloadCanon = buildCanonicalBillingLineIdSet([
    ...lineItems.map((l) => String(l.lineItemId ?? "")),
    ...(envelope?.clearedLineIds ?? []),
  ])

  const existing = await tx
    .select({
      id: schema.billingOverrides.id,
      lineItemId: schema.billingOverrides.lineItemId,
      component: schema.billingOverrides.component,
      months: schema.billingOverrides.months,
    })
    .from(schema.billingOverrides)
    .where(eq(schema.billingOverrides.versionId, versionId))

  const replaced = (r: { lineItemId: string | null }) =>
    canonicalBillingLineIdSetHas(payloadCanon, String(r.lineItemId ?? ""))
  const idsToDelete = existing.filter(replaced).map((r) => r.id)

  const inserts: Array<{
    versionId: number
    lineItemId: string
    component: "media" | "fee" | "adserving"
    mode: string
    reason: string | null
    months: unknown
    dateBasis: string
  }> = []

  const clearedCanon = buildCanonicalBillingLineIdSet(
    envelope?.clearedLineIds ?? []
  )

  for (const line of lineItems) {
    const lineItemId = String(line.lineItemId ?? "").trim()
    if (!lineItemId) continue
    // Tombstoned lines stay deleted even if a stale override slipped onto the line.
    if (canonicalBillingLineIdSetHas(clearedCanon, lineItemId)) continue

    const media = line.billingOverride
    if (
      media?.mode === "manual" &&
      Array.isArray(media.months) &&
      media.months.length > 0
    ) {
      inserts.push({
        versionId,
        lineItemId,
        component: "media",
        mode: "manual",
        reason: media.reason ?? "manual",
        months: media.months,
        dateBasis: String(media.dateBasis ?? ""),
      })
    }

    const fee = line.feeOverride
    if (
      fee?.mode === "manual" &&
      Array.isArray(fee.months) &&
      fee.months.length > 0
    ) {
      inserts.push({
        versionId,
        lineItemId,
        component: "fee",
        mode: "manual",
        reason: fee.reason ?? "manual",
        months: fee.months,
        dateBasis: String(fee.dateBasis ?? ""),
      })
    }

    const ad = line.adServingOverride
    if (ad?.mode === "manual" && Array.isArray(ad.months) && ad.months.length > 0) {
      inserts.push({
        versionId,
        lineItemId,
        component: "adserving",
        mode: "manual",
        reason: ad.reason ?? "manual",
        months: ad.months,
        dateBasis: String(ad.dateBasis ?? ""),
      })
    }
  }

  // True-up hard block (C-157): a reset, or any override change, may not move a
  // month an applied true-up schedule fix set to what Xero invoiced.
  const locks = await loadTrueUpLocks(mbaNumber, { exec: tx as unknown as LockExecutor })
  if (locks.length > 0) {
    const toRow = (r: { lineItemId: string | null; component: string | null; months: unknown }) => ({
      lineItemId: String(r.lineItemId ?? ""),
      component: String(r.component ?? ""),
      months: r.months,
    })
    const conflicts = replaceSetLockConflicts({
      locks,
      existing: existing.map(toRow),
      isReplaced: (r) => replaced(r),
      inserts: inserts.map(toRow),
      canon: (id) => toBillingOverrideLineItemId(String(id ?? "").trim()),
    })
    if (conflicts.length > 0) {
      throw new SavePlanError(TRUE_UP_LOCKED_CODE, trueUpLockMessage(conflicts), conflicts[0]!.lineItemId, {
        trueUpConflicts: conflicts,
      })
    }
  }

  if (idsToDelete.length > 0) {
    await tx
      .delete(schema.billingOverrides)
      .where(inArray(schema.billingOverrides.id, idsToDelete))
  }

  if (inserts.length > 0) {
    await tx.insert(schema.billingOverrides).values(inserts)
  }
  return "applied"
}

async function upsertVersionRow(
  tx: Tx,
  input: SavePlanVersionInput,
  legacySchedules: unknown,
  versionNumber: number
): Promise<number> {
  const baseValues = {
    masterId: input.masterId,
    versionNumber,
    mbaNumber: input.mbaNumber,
    campaignName: input.campaignName ?? null,
    campaignStartDate: input.campaignStartDate ?? null,
    campaignEndDate: input.campaignEndDate ?? null,
    brand: input.brand ?? null,
    clientContact: input.clientContact ?? null,
    poNumber: input.poNumber ?? null,
    campaignBudgetCents: input.campaignBudgetCents ?? null,
    fixedFee: input.fixedFee ?? null,
    extraFees: input.extraFees ?? [],
    channelFlags: input.channelFlags ?? null,
    legacySchedules,
    // DOC-1b: do not `?? null`. Save bodies never send these (documents POST /
    // regenerate own the columns). Undefined → Drizzle omits the key, so a
    // draft-overwrite UPDATE leaves existing jsonb alone. INSERT still lands
    // NULL (omit / column default). An explicit `null` still clears.
    mediaPlanFile: input.mediaPlanFile,
    mbaPdfFile: input.mbaPdfFile,
    aaMediaPlanFile: input.aaMediaPlanFile,
  }

  if (input.mode === "draft") {
    // Draft overwrite must NOT touch published_at / published_by — a re-save of
    // an already-published row must not clear or re-stamp publication.
    // VC Stage 2a: refuse the overwrite when published_at is set (P1-2 routes
    // around this path; do not change save-mode behaviour here).
    const existing = await tx
      .select({ id: schema.mediaPlanVersions.id })
      .from(schema.mediaPlanVersions)
      .where(
        and(
          eq(schema.mediaPlanVersions.masterId, input.masterId),
          eq(schema.mediaPlanVersions.versionNumber, versionNumber)
        )
      )
      .limit(1)
    if (existing[0]) {
      try {
        await assertVersionMutable(existing[0].id, tx)
      } catch (err) {
        if (err instanceof VersionImmutableError) {
          throw new SavePlanError("VERSION_PUBLISHED_IMMUTABLE", err.message)
        }
        throw err
      }
      await tx
        .update(schema.mediaPlanVersions)
        .set({
          campaignName: baseValues.campaignName,
          campaignStartDate: baseValues.campaignStartDate,
          campaignEndDate: baseValues.campaignEndDate,
          brand: baseValues.brand,
          clientContact: baseValues.clientContact,
          poNumber: baseValues.poNumber,
          campaignBudgetCents: baseValues.campaignBudgetCents,
          fixedFee: baseValues.fixedFee,
          extraFees: baseValues.extraFees,
          channelFlags: baseValues.channelFlags,
          legacySchedules: baseValues.legacySchedules,
          mediaPlanFile: baseValues.mediaPlanFile,
          mbaPdfFile: baseValues.mbaPdfFile,
          aaMediaPlanFile: baseValues.aaMediaPlanFile,
        })
        .where(eq(schema.mediaPlanVersions.id, existing[0].id))
      return existing[0].id
    }
  }

  // Insert path: draft (first row) / publish / new_version.
  // VC Stage 1 asymmetry (intentional — do not "tidy"): only mode==='publish'
  // stamps published_at below. mode==='new_version' inserts without advancing the
  // publish tip, so the row stays unpublished (published_at null) by definition.
  const [masterStatus] = await tx
    .select({ campaignStatus: schema.mediaPlanMasters.campaignStatus })
    .from(schema.mediaPlanMasters)
    .where(eq(schema.mediaPlanMasters.id, input.masterId))
    .limit(1)

  const [inserted] = await tx
    .insert(schema.mediaPlanVersions)
    .values({
      ...baseValues,
      // Historical snapshot of the master at cut time — not from the save payload.
      // Lower case (DQ-6), so a legacy "Draft" master never cuts a "Draft" version.
      campaignStatus: campaignStatusForWrite(masterStatus?.campaignStatus),
    })
    .returning({ id: schema.mediaPlanVersions.id })
  if (!inserted) {
    throw new Error("Failed to insert media_plan_versions row")
  }
  return inserted.id
}

/**
 * Single-transaction save. Always writes Postgres. Callers: `POST /api/plans/save`
 * and the ingest accept path (`acceptIngestProposal`).
 */
export async function savePlanVersion(
  input: SavePlanVersionInput,
  db: Db = getDb()
): Promise<SavePlanVersionResult> {
  validateLineItemIds(input.lineItems)

  // S1 A: every publish through this function runs the one validation set
  // before anything is read or written (switch publish_validation).
  if (input.mode === "publish") {
    const refusal = await publishRefusal({
      campaignStartDate: input.campaignStartDate,
      campaignEndDate: input.campaignEndDate,
      lineItems: input.lineItems,
    })
    if (refusal) {
      throw new SavePlanError("PUBLISH_VALIDATION_REFUSED", refusal.error, undefined, { ...refusal })
    }
  }

  const [master] = await db
    .select({ id: schema.mediaPlanMasters.id })
    .from(schema.mediaPlanMasters)
    .where(eq(schema.mediaPlanMasters.id, input.masterId))
    .limit(1)
  if (!master) {
    throw new SavePlanError(
      "MASTER_NOT_FOUND",
      `media_plan_masters id=${input.masterId} not found`
    )
  }

  const resolvedMbaScope = resolveMbaScopeInput({
    mbaScope: input.mbaScope,
    selectedMonthYears: input.selectedMonthYears,
  })
  const scopedLineItems =
    resolvedMbaScope.source === "mbaScope"
      ? applyMbaScopeLineApprovals(
          input.lineItems,
          resolvedMbaScope.scope.lineItemIds
        )
      : input.lineItems
  const lineInputs = toLineItemInputs(scopedLineItems)
  const selectedMonthYears = selectedMonthYearsForFinancials(resolvedMbaScope)
  const feeLoading = input.feeLoading ?? {}

  const lineIds = input.lineItems.map((l) => String(l.lineItemId).trim())
  /** Captured for 23505 messaging — publish path may differ from client number. */
  let attemptedVersionNumber = input.versionNumber
  // Read once before the transaction (cached switch read, never inside the txn).
  const billedMonthsOn = input.mode === "publish"
  const creditsOn = billedMonthsOn && (await isFeatureOn("billing_credits"))
  // C-417: planned deliverables (and the ad serving they price) follow the same switch as the editor.
  const { oneNetMedia } = await readDeliveryFlags()
  const extraFees = extraFeesInput(input.extraFees ?? [], input.campaignStartDate, input.campaignEndDate)

  try {
    const result = await db.transaction(async (tx) => {
      // MB-1 order (one txn): resolve versionId → load overrides → attach →
      // compute financials → explode → reconcile. Publish tip+1 stays inside
      // the txn (resolveVersionNumberForSave) — no pre-txn version upsert.
      const versionNumber = await resolveVersionNumberForSave(tx as Tx, input)
      attemptedVersionNumber = versionNumber
      const versionId = await upsertVersionRow(
        tx as Tx,
        input,
        { billingSchedule: [], deliverySchedule: [] },
        versionNumber
      )

      await assertNoRetiredLineIdReuse(tx as Tx, input, versionId)

      // Replace-set line_items (atomic inside txn — readers never see the gap).
      await tx
        .delete(schema.lineItems)
        .where(eq(schema.lineItems.versionId, versionId))

      if (input.lineItems.length > 0) {
        await tx.insert(schema.lineItems).values(
          input.lineItems.map((l, position) => ({
            versionId,
            channel: l.channel,
            lineItemId: String(l.lineItemId).trim(),
            position: l.position ?? position,
            market: l.market ?? null,
            buyingDemo: l.buyingDemo ?? null,
            buyType: l.buyType ?? null,
            publisher: l.publisher ?? null,
            platform: l.platform ?? null,
            bidStrategy: l.bidStrategy ?? null,
            fixedCostMedia: l.fixedCostMedia ?? null,
            // B23: only a fixed-cost line keeps a date; no key when none.
            ...(l.fixedCostMedia === true && l.fixedCostFrom
              ? { fixedCostFrom: l.fixedCostFrom }
              : {}),
            clientPaysForMedia: l.clientPaysForMedia ?? null,
            budgetIncludesFees: l.budgetIncludesFees ?? null,
            noAdserving: l.noAdserving ?? null,
            bursts: l.bursts ?? [],
            attrs: l.attrs ?? {},
          }))
        )
      }

      if (input._testHooks?.afterLineItemsInsert) {
        await input._testHooks.afterLineItemsInsert()
      }

      // MB-2: publish/new_version inserts a new version row — copy overrides
      // from the fork base (baseVersionId, else ordinal tip−1) BEFORE the
      // override read that feeds financials. Draft overwrite keeps the same
      // versionId (no copy).
      let droppedBillingOverrides: DroppedBillingOverride[] = []
      let carryAudit: {
        carried: number
        dropped: DroppedBillingOverride[]
        fromVersionId: number | null
      } | null = null
      if (input.mode === "publish" || input.mode === "new_version") {
        // MB-11: canonicalise living ids so decorated schedule ids match bare overrides.
        const livingIds = buildCanonicalBillingLineIdSet(
          input.lineItems.map((l) => String(l.lineItemId ?? ""))
        )
        carryAudit = await carryBillingOverridesToNewVersion(tx as Tx, {
          masterId: input.masterId,
          newVersionId: versionId,
          newVersionNumber: versionNumber,
          livingLineItemIds: livingIds,
          baseVersionId: input.baseVersionId ?? null,
        })
        droppedBillingOverrides = carryAudit.dropped
      }

      // MB-22/MB-25: payload REPLACE-SET when authoritative; otherwise leave DB
      // rows untouched (never delete on unknown/failed load).
      await replaceBillingOverridesFromPayload(
        tx as Tx,
        versionId,
        input.lineItems,
        input.billingOverrides,
        input.mbaNumber
      )

      const overrideRows = await tx
        .select({
          lineItemId: schema.billingOverrides.lineItemId,
          component: schema.billingOverrides.component,
          months: schema.billingOverrides.months,
          mode: schema.billingOverrides.mode,
          reason: schema.billingOverrides.reason,
          dateBasis: schema.billingOverrides.dateBasis,
        })
        .from(schema.billingOverrides)
        .where(eq(schema.billingOverrides.versionId, versionId))

      const overrideRowsForAttach: BillingOverrideRow[] = overrideRows.map((r) => ({
        line_item_id: r.lineItemId,
        // Raw component: attach maps fee / adserving / media itself.
        component: r.component,
        mode: r.mode ?? "manual",
        reason: r.reason,
        months: r.months as BillingOverrideRow["months"],
        date_basis: r.dateBasis,
      }))
      const lineItemsWithOverrides = attachOverridesToLineInputs(
        lineInputs,
        overrideRowsForAttach
      )

      // Billing schedule + blob from override-attached inputs; delivery months
      // remain burst-prorated (billingOverride does not touch delivery).
      const autoFinancials = computeCampaignFinancials(
        lineInputs.map((l) => ({
          ...l,
          billingOverride: undefined,
          feeOverride: undefined,
          adServingOverride: undefined,
        })),
        { feeLoading },
        {
          getRateForMediaType: input.getRateForMediaType,
          adservaudio: input.adservaudio,
          selectedMonthYears,
          oneNetMedia,
          extraFees,
        }
      )
      let financials = computeCampaignFinancials(
        lineItemsWithOverrides,
        { feeLoading },
        {
          getRateForMediaType: input.getRateForMediaType,
          adservaudio: input.adservaudio,
          selectedMonthYears,
          oneNetMedia,
          extraFees,
        }
      )

      // O4.5 tripwire (always-on, never blocks): non-zero resolved feePct but $0 fee total.
      {
        const feeTotal = Number(financials.mbaScopeTotals?.fee ?? 0)
        if (Number.isFinite(feeTotal) && Math.abs(feeTotal) < 0.005) {
          const nonzeroPctLines: Array<{
            lineItemId: string
            mediaType: string
            feePct: number
          }> = []
          for (const line of lineInputs) {
            if (line.approval === "excluded") continue
            const feePct =
              typeof line.feePct === "number" && Number.isFinite(line.feePct)
                ? line.feePct
                : resolveFeePctFromFeeLoading(line.mediaType, feeLoading)
            if (feePct > 0 && (Number(line.enteredAmount) || 0) > 0) {
              nonzeroPctLines.push({
                lineItemId: String(line.lineItemId),
                mediaType: line.mediaType,
                feePct,
              })
            }
          }
          if (nonzeroPctLines.length > 0) {
            console.error("[savePlan-fee-zero]", {
              mba: input.mbaNumber,
              version: input.versionNumber,
              mode: input.mode,
              feeTotal,
              feeLoadingKeys: Object.keys(feeLoading),
              lines: nonzeroPctLines.slice(0, 12),
            })
          }
        }
      }

      // Ad-serving twin of O4.5 (always-on, never blocks): campaign-total $0
      // with eligible chargeable lines, OR partial — some eligible lines charge
      // and others unexpectedly stay $0.
      {
        const adServingTotal = Number(financials.mbaScopeTotals?.adServing ?? 0)
        const noAdservingByLineId = new Map(
          lineInputs.map(
            (l) => [String(l.lineItemId), Boolean(l.noAdserving)] as const
          )
        )
        const trip = evaluateAdServingZeroTripwire({
          adServingTotal,
          perLine: withAdServingTripwireCompute(
            financials.perLine,
            lineInputs,
            input.getRateForMediaType,
            input.adservaudio,
          ),
          noAdservingByLineId,
          lineAdServingById: lineAdServingTotalsFromSchedule(
            financials.billingSchedule
          ),
        })
        if (trip) {
          logAdServingZeroTripwire(trip, {
            mba: input.mbaNumber,
            version: input.versionNumber,
            mode: input.mode,
            hasResolver: typeof input.getRateForMediaType === "function",
            adservaudio: input.adservaudio ?? null,
          })
        }
      }

      // O4: never block on AUTO preview drift — server schedule is authoritative.
      let billingCorrection: AutoBillingCorrectionSummary | null = null
      const preview = input.clientBillingSchedulePreview
      if (Array.isArray(preview) && preview.length > 0) {
        const evaluated = evaluatePostgresAutoDivergence({
          working: preview,
          // The editor's preview bills line fees only; extra fees are not a correction.
          autoReference: withoutExtraFees(financials.billingSchedule),
        })
        if (evaluated.autoOnly) {
          billingCorrection = evaluated.correction
        }
      }

      // O4 / MB-22 D2: blocking media+fee sum gate vs AUTO burst-derived totals.
      // PC4 collision worksheet is client-only — when months no longer sum after
      // a media-total change, block here with named lines (never copy blind).
      const sumViolations = validateManualOverrideSumRules({
        lineItems: lineItemsWithOverrides,
        autoFinancials,
      })
      if (sumViolations.length > 0) {
        throw new SavePlanError(
          "BILLING_OVERRIDE_SUM_VIOLATION",
          sumViolations.map((v) => v.message).join("\n")
        )
      }

      // MB-2 audit: one notification when a publish/new_version carried or dropped.
      if (
        carryAudit &&
        (carryAudit.carried > 0 || carryAudit.dropped.length > 0)
      ) {
        try {
          await tx.execute(sql`
            INSERT INTO app_notifications (audience, kind, payload)
            VALUES (
              ${"admin"},
              ${BILLING_OVERRIDES_PUBLISH_CARRY_KIND},
              ${JSON.stringify({
                mba: input.mbaNumber,
                mode: input.mode,
                fromVersionId: carryAudit.fromVersionId,
                toVersionId: versionId,
                toVersionNumber: versionNumber,
                carried: carryAudit.carried,
                dropped: carryAudit.dropped,
              })}::jsonb
            )
          `)
        } catch (auditErr) {
          console.warn("[MB-2] failed to persist billing_overrides carry audit", {
            mba: input.mbaNumber,
            versionId,
            err: auditErr,
          })
        }
      }

      const billingExplode = explodeScheduleToMonthRows(
        versionId,
        "billing",
        financials.billingSchedule
      )
      const deliveryExplode = explodeScheduleToMonthRows(
        versionId,
        "delivery",
        financials.deliverySchedule
      )
      if (billingExplode.failureReason || deliveryExplode.failureReason) {
        throw new SavePlanError(
          "SCHEDULE_EXPLODE_FAILED",
          [
            billingExplode.failureReason,
            deliveryExplode.failureReason,
          ]
            .filter(Boolean)
            .join("; ")
        )
      }

      // Belt-and-braces: stamp source='override' (amounts already match via compute).
      let scheduleRows = reconcileOverrideSources(
        [...billingExplode.rows, ...deliveryExplode.rows],
        overrideRows.map((r) => ({
          lineItemId: r.lineItemId,
          component: r.component,
          months: r.months,
        }))
      )

      // S2 A: a publish that changes an invoiced month needs a choice
      // (switch billed_months_choice). Keep (V48 A) leaves those months as
      // billed and carries each line's difference to its next open months.
      let billingSchedule = financials.billingSchedule
      const billed = await billedMonthsGate(tx, {
        on: billedMonthsOn,
        mbaNumber: input.mbaNumber,
        candidateSchedule: billingSchedule,
        choice: input.billedMonthsChoice,
        choiceAllowed: true,
        creditsOn,
      })
      if (billed.decision.kind === "refuse") {
        throw new SavePlanError(billed.decision.code, billed.decision.message, undefined, {
          billedMonths: billed.decision.billedMonths,
          creditsAvailable: creditsOn,
        })
      }
      if (billed.decision.kind === "keep" && billed.base && billed.check) {
        // V48 A: keep is a true-up carry, stored as billing overrides so the true-up and the next save see it.
        const base = baseCells(billed.base)
        // An override covers the whole plan, so a partial MBA carries from the unscoped schedule.
        const fullSchedule = selectedMonthYears?.length
          ? computeCampaignFinancials(lineItemsWithOverrides, { feeLoading }, {
              getRateForMediaType: input.getRateForMediaType,
              adservaudio: input.adservaudio,
              oneNetMedia,
              extraFees,
            }).billingSchedule
          : billingSchedule
        const candidate = billingCellsOf(fullSchedule) ?? []
        const invoiced = billed.check.months.map((m) => m.month)
        const currentMonth = getMelbourneMonthISO()
        const locked = new Set(billed.lockedMonths)
        // The campaign's months and any month the schedule bills, never a past or locked one.
        const campaignMonths = monthRange(String(input.campaignStartDate ?? "").slice(0, 7), String(input.campaignEndDate ?? "").slice(0, 7))
        const openMonths = [...new Set([...campaignMonths, ...candidate.map((c) => String(c.month).slice(0, 7))])]
          .filter((m) => m >= currentMonth && !locked.has(m))
          .sort()
        const carry = carryKeptMonths({
          invoiced,
          changed: billed.check.months.filter((m) => m.changed),
          base,
          candidate,
          openMonths,
          scopeMonths: selectedMonthYears?.length ? selectedMonthYears.map((m) => normalizeMonthKey(m) || m) : null,
          credit: billed.decision.credit,
          creditsOn,
        })
        if (!carry.ok) {
          throw new SavePlanError(carry.code, carry.message, undefined, {
            billedMonths: billed.check.months.filter((m) => m.changed),
            creditsAvailable: creditsOn,
          })
        }

        const canon = (id: string | null) => toBillingOverrideLineItemId(String(id ?? "").trim())
        const carried = (r: { lineItemId: string | null; component: string | null }) =>
          carry.overrides.some((o) => o.lineItemId === canon(r.lineItemId) && o.component === (r.component ?? "media"))
        // C-157: a carry may not move a month an applied true-up fix set.
        const trueUpLocks = await loadTrueUpLocks(input.mbaNumber, { exec: tx as unknown as LockExecutor })
        const lockConflicts = replaceSetLockConflicts({
          locks: trueUpLocks,
          existing: overrideRows.map((r) => ({ lineItemId: String(r.lineItemId ?? ""), component: String(r.component ?? ""), months: r.months })),
          isReplaced: (r) => carried(r),
          inserts: carry.overrides.map((o) => ({ lineItemId: o.lineItemId, component: o.component, months: o.months })),
          canon: (id) => canon(id),
        })
        if (lockConflicts.length > 0) {
          throw new SavePlanError(TRUE_UP_LOCKED_CODE, trueUpLockMessage(lockConflicts), lockConflicts[0]!.lineItemId, {
            trueUpConflicts: lockConflicts,
          })
        }

        for (const o of carry.overrides) {
          const line = input.lineItems.find((l) => toBillingOverrideLineItemId(String(l.lineItemId ?? "")) === o.lineItemId)
          // An existing override keeps its reason (prepayment and client terms mean something to finance).
          const existingReason = overrideRows.find((r) => carried(r) && canon(r.lineItemId) === o.lineItemId && (r.component ?? "media") === o.component)?.reason
          await tx
            .delete(schema.billingOverrides)
            .where(
              and(
                eq(schema.billingOverrides.versionId, versionId),
                eq(schema.billingOverrides.component, o.component),
                inArray(
                  schema.billingOverrides.lineItemId,
                  overrideRows.filter((r) => canon(r.lineItemId) === o.lineItemId).map((r) => r.lineItemId).concat(o.lineItemId),
                ),
              ),
            )
          await tx.insert(schema.billingOverrides).values({
            versionId,
            lineItemId: o.lineItemId,
            component: o.component,
            mode: "manual",
            reason: existingReason && existingReason !== "manual" ? existingReason : o.reason,
            months: o.months,
            dateBasis: line ? await computeBillingOverrideDateBasis((line.bursts ?? []) as BurstDateLike[]) : "",
          })
        }

        const keptRows = await tx
          .select({
            lineItemId: schema.billingOverrides.lineItemId,
            component: schema.billingOverrides.component,
            months: schema.billingOverrides.months,
            mode: schema.billingOverrides.mode,
            reason: schema.billingOverrides.reason,
            dateBasis: schema.billingOverrides.dateBasis,
          })
          .from(schema.billingOverrides)
          .where(eq(schema.billingOverrides.versionId, versionId))
        const keptLines = attachOverridesToLineInputs(
          lineInputs,
          keptRows.map((r) => ({
            line_item_id: r.lineItemId,
            component: r.component,
            mode: r.mode ?? "manual",
            reason: r.reason,
            months: r.months as BillingOverrideRow["months"],
            date_basis: r.dateBasis,
          })),
        )
        financials = computeCampaignFinancials(keptLines, { feeLoading }, {
          getRateForMediaType: input.getRateForMediaType,
          adservaudio: input.adservaudio,
          selectedMonthYears,
          oneNetMedia,
          extraFees,
        })
        const keptViolations = validateManualOverrideSumRules({ lineItems: keptLines, autoFinancials })
        const keptBilling = explodeScheduleToMonthRows(versionId, "billing", financials.billingSchedule)
        const after = billingCellsOf(financials.billingSchedule)
        if (
          keptViolations.length > 0 ||
          keptBilling.failureReason ||
          !after ||
          !carryHolds({ overrides: carry.overrides, invoiced, base, after, credits: carry.credits })
        ) {
          throw new SavePlanError(
            "BILLED_MONTHS_KEEP_FAILED",
            `The billed rows for ${billed.decision.months.map(monthShort).join(", ")} could not be carried exactly. Nothing was saved.`,
          )
        }
        // S11: what open months could not absorb is owed back on a credit note, written with the version.
        if (carry.credits.length > 0) {
          // A credit moves real money: only from a month whose published plan is what was invoiced (within $1).
          const sent = rowsOf<{ billing_month: string; cents: string | number | null }>(
            await tx.execute(sql`
              SELECT b.billing_month, sum(b.cents) AS cents
              FROM (${billedSentSql(sql`lower(btrim(finance_billing_records.mba_number)) = lower(${input.mbaNumber.trim()})`)}) b
              GROUP BY 1`),
          )
          for (const month of [...new Set(carry.credits.map((c) => c.month))].sort()) {
            const planned = base.filter((c) => String(c.month).slice(0, 7) === month).reduce((s, c) => s + (Number(c.amountCents) || 0), 0)
            const invoicedCents = Number(sent.find((r) => String(r.billing_month).slice(0, 7) === month)?.cents ?? 0)
            if (Math.abs(planned - invoicedCents) > 100) {
              throw new SavePlanError(
                "BILLED_MONTHS_KEEP_FAILED",
                `${monthShort(month)} was invoiced at ${centsLabel(invoicedCents)} but the published plan bills ${centsLabel(planned)} there, so a credit can't be worked out from the plan. Bring the month into line with the true-up first. Nothing was saved.`,
                undefined,
                { billedMonths: billed.check.months.filter((m) => m.changed), creditsAvailable: creditsOn },
              )
            }
          }
          const [master] = await tx
            .select({
              clientId: schema.mediaPlanMasters.clientId,
              clientName: schema.mediaPlanMasters.mpClientName,
              campaignName: schema.mediaPlanMasters.campaignName,
            })
            .from(schema.mediaPlanMasters)
            .where(eq(schema.mediaPlanMasters.id, input.masterId))
          await writeCreditRecord(tx, {
            mbaNumber: input.mbaNumber,
            versionNumber,
            raisedMonth: currentMonth,
            clientsId: master?.clientId ?? null,
            clientName: master?.clientName ?? null,
            campaignName: master?.campaignName ?? input.campaignName ?? null,
            credits: carry.credits,
            labels: new Map(
              input.lineItems.map((l) => [
                toBillingOverrideLineItemId(String(l.lineItemId ?? "")),
                { mediaType: l.mediaType, description: [l.platform, l.mediaType].filter(Boolean).join(" ") || String(l.lineItemId) },
              ]),
            ),
          })
        }
        billingSchedule = financials.billingSchedule
        scheduleRows = reconcileOverrideSources(
          [...keptBilling.rows, ...scheduleRows.filter((r) => r.basis !== "billing")],
          keptRows.map((r) => ({ lineItemId: r.lineItemId, component: r.component, months: r.months })),
        )
      }

      const legacySchedules = {
        billingSchedule,
        deliverySchedule: financials.deliverySchedule,
      }

      await tx
        .delete(schema.scheduleMonths)
        .where(eq(schema.scheduleMonths.versionId, versionId))

      if (scheduleRows.length > 0) {
        await tx.insert(schema.scheduleMonths).values(
          scheduleRows.map((r) => ({
            versionId: r.versionId,
            lineItemId: r.lineItemId,
            component: r.component,
            basis: r.basis,
            month: r.month,
            amountCents: r.amountCents,
            source: r.source,
          }))
        )
      }

      const unscopedMonthYears =
        selectedMonthYears != null && selectedMonthYears.length > 0
          ? billingMonthYearsFromSchedule(
              computeCampaignFinancials(
                lineItemsWithOverrides,
                { feeLoading },
                {
                  getRateForMediaType: input.getRateForMediaType,
                  adservaudio: input.adservaudio,
                  oneNetMedia,
                  extraFees,
                }
              ).billingSchedule
            )
          : billingMonthYearsFromSchedule(financials.billingSchedule)
      const persistedMbaScope: PersistedMbaScope | null =
        persistedMbaScopeFromResolved(
          resolvedMbaScope,
          countableMbaScopeLineIds(input.lineItems),
          unscopedMonthYears
        )

      // Mirror override-aware billing + override-free delivery into the blob.
      await tx
        .update(schema.mediaPlanVersions)
        .set({
          legacySchedules,
          mbaScope: persistedMbaScope,
        })
        .where(eq(schema.mediaPlanVersions.id, versionId))

      const published = input.mode === "publish"
      // BOSS006: empty-cut abort for publish AND new_version (NV-1 approval-change
      // cut with 0 lines is the same defect). mode: "draft" stays exempt.
      if (published || input.mode === "new_version") {
        const [lineCountRow] = await tx
          .select({ n: count() })
          .from(schema.lineItems)
          .where(eq(schema.lineItems.versionId, versionId))
        const lineCount = Number(lineCountRow?.n ?? 0)
        if (lineCount === 0) {
          throw new SavePlanError(
            "BOSS006_EMPTY_PUBLISH",
            "Cannot publish version with 0 line_items (BOSS006 gate)"
          )
        }
      }
      if (published) {
        // PC2: freeze approved_slice once (never mutate after write).
        // VC Stage 2a: do NOT assertVersionMutable here — this is first-write
        // on a new publish row (published_at still null). Guarding would block
        // legitimate first publish; re-mutation is already prevented by the
        // null-check below.
        const [existingSliceRow] = await tx
          .select({ approvedSlice: schema.mediaPlanVersions.approvedSlice })
          .from(schema.mediaPlanVersions)
          .where(eq(schema.mediaPlanVersions.id, versionId))
          .limit(1)
        let approvedSlice = existingSliceRow?.approvedSlice as ApprovedSlice | null | undefined
        if (approvedSlice == null || typeof approvedSlice !== "object") {
          approvedSlice = computeApprovedSlice({
            financials: { ...financials, billingSchedule },
            selectedMonthYears,
            approvedLineItemIds: approvedLineIdsFromInput(scopedLineItems),
          })
          await tx
            .update(schema.mediaPlanVersions)
            .set({ approvedSlice })
            .where(eq(schema.mediaPlanVersions.id, versionId))
        }

        // Widened C1 gate: schedule_months full scope ↔ approved_slice.
        const gateMode = getSaveGateFullScopeMode()
        if (gateMode !== "off") {
          const gate = evaluateFullScopeGate({
            scheduleRows: scheduleRows.filter((r) => r.basis === "billing"),
            approvedSlice: approvedSlice as ApprovedSlice,
            mode: gateMode,
          })
          if (!gate.ok) {
            console.warn("[SAVE_GATE_FULL_SCOPE]", gate.message, {
              versionId,
              mba: input.mbaNumber,
              deltaCents: gate.deltaCents,
              drifts: gate.drifts.slice(0, 8),
            })
            if (gateMode === "enforce") {
              const named = gate.drifts.find((d) => d.lineItemId) ?? gate.drifts[0]
              throw new SavePlanError(
                "C1_FULL_SCOPE",
                gate.message,
                named?.lineItemId ?? undefined
              )
            }
          }
        }

        // VC Stage 1: stamp publication in the SAME txn as the rest of publish.
        // A published-but-unstamped row is the failure mode Stage 1 removes.
        // draft / new_version never reach this block.
        // CS-B: commercial status is a master fact (PATCH /status). Do not
        // write campaign_status onto the version or master from this payload.
        // Stamp created_at and published_at from the same now() so they are
        // equal to the microsecond (smoke S5 / unit assertion). Production R1
        // omits createdAt — publish is a separate act from version creation
        // when plan_private_drafts is on; resetting created_at would
        // misstate when the row was made. That writer convention is C-114.
        await tx
          .update(schema.mediaPlanVersions)
          .set({
            createdAt: sql`now()`,
            publishedAt: sql`now()`,
            publishedBy: normalisePublishedByEmail(input.publishedByEmail),
          })
          .where(eq(schema.mediaPlanVersions.id, versionId))

        await tx
          .update(schema.mediaPlanMasters)
          .set({
            publishedVersionId: versionId,
            campaignName: input.campaignName ?? undefined,
            campaignStartDate: input.campaignStartDate ?? undefined,
            campaignEndDate: input.campaignEndDate ?? undefined,
            campaignBudgetCents: input.campaignBudgetCents ?? undefined,
          })
          .where(eq(schema.mediaPlanMasters.id, input.masterId))

        const fees = input.feeSnapshot ?? (input.feeLoading as Record<string, unknown>) ?? {}
        // Audit §5.3 (Q550): write-once per version; the checksum covers the snapshot kept.
        const [keptFees] = await tx
          .insert(schema.mbaFeeSnapshots)
          .values({
            versionId,
            fees,
          })
          .onConflictDoNothing({
            target: schema.mbaFeeSnapshots.versionId,
          })
          .returning({ fees: schema.mbaFeeSnapshots.fees })
        const [storedFees] = keptFees
          ? [keptFees]
          : await tx
              .select({ fees: schema.mbaFeeSnapshots.fees })
              .from(schema.mbaFeeSnapshots)
              .where(eq(schema.mbaFeeSnapshots.versionId, versionId))

        // PC3: snapshot_checksum over schedule_months + approved_slice + fee snapshot.
        // VC Stage 2a: do NOT assertVersionMutable here — runs after published_at
        // is stamped in this same txn (first-write on publish). A guard would
        // break every publish; there is no separate checksum mutator for
        // already-published rows (cron tripwire is report-only).
        const checksumRows = scheduleRows.map((r) => ({
          lineItemId: r.lineItemId,
          component: r.component,
          basis: r.basis,
          month: String(r.month).slice(0, 10),
          amountCents: Number(r.amountCents) || 0,
          source: String(r.source ?? "computed"),
        }))
        const checksumHex = computeSnapshotChecksum({
          scheduleMonths: checksumRows,
          approvedSlice: approvedSlice as ApprovedSlice,
          feeSnapshot: storedFees?.fees ?? fees,
        })
        await tx
          .update(schema.mediaPlanVersions)
          .set({ snapshotChecksum: checksumHex })
          .where(eq(schema.mediaPlanVersions.id, versionId))
      }

      const [finalLineCount] = await tx
        .select({ n: count() })
        .from(schema.lineItems)
        .where(eq(schema.lineItems.versionId, versionId))
      const [finalScheduleCount] = await tx
        .select({ n: count() })
        .from(schema.scheduleMonths)
        .where(eq(schema.scheduleMonths.versionId, versionId))

      return {
        versionId,
        versionNumber,
        lineCount: Number(finalLineCount?.n ?? 0),
        scheduleRowCount: Number(finalScheduleCount?.n ?? 0),
        published,
        legacySchedules,
        billingCorrection,
        droppedBillingOverrides,
      }
    })

    let documents: PublishDocumentsResult = {
      status: "skipped",
      error: DOC_SKIP_REASON,
    }

    // PC5: after publish, flip open-period finance run items for this MBA to stale.
    if (result.published) {
      try {
        const { markRunItemsStaleOnPublish } = await import(
          "@/lib/finance/periods/markStaleOnPublish"
        )
        await markRunItemsStaleOnPublish({
          mbaNumber: input.mbaNumber,
          versionId: result.versionId,
        })
      } catch (err) {
        console.warn("[PC5] stale flip after publish failed", err)
      }

      try {
        documents = await runPublishDocumentsBestEffort({
          published: true,
          versionId: result.versionId,
        })
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err)
        console.warn("[docs] generate after publish failed", err)
        documents = { status: "error", error }
      }
    }

    return { ...result, documents }
  } catch (err) {
    if (err instanceof SavePlanError) throw err
    if (isUniqueViolation(err)) {
      const classified = classifySaveUniqueViolation(err)
      if (classified.code === "VERSION_ALREADY_EXISTS") {
        throw new SavePlanError(
          "VERSION_ALREADY_EXISTS",
          `UNIQUE(master_id, version_number) violated for master ${input.masterId} version_number ${attemptedVersionNumber}${
            classified.constraint ? ` (constraint ${classified.constraint})` : ""
          } — aborting`
        )
      }
      if (classified.code === "DUPLICATE_LINE_ITEM_ID") {
        const offending = extractOffendingLineItemId(err, lineIds)
        throw new SavePlanError(
          "DUPLICATE_LINE_ITEM_ID",
          `UNIQUE(version_id, line_item_id) violated${
            offending ? ` for line_item_id "${offending}"` : ""
          }${classified.constraint ? ` (constraint ${classified.constraint})` : ""} — transaction aborted`,
          offending
        )
      }
      throw new SavePlanError(
        "UNIQUE_VIOLATION",
        `Unique constraint violated${
          classified.constraint ? ` (${classified.constraint})` : ""
        } — transaction aborted`
      )
    }
    throw err
  }
}
