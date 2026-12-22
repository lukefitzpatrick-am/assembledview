import type { LineChannel } from "@/db/schema"
import type { SavePlanLineItem, SavePlanMode } from "@/lib/data/savePlan"
import type { BillingMonth } from "@/lib/billing/types"
import type { BilledMonth, BilledMonthsChoice } from "@/lib/finance/billedMonths/choice"
import { chooseBilledMonths } from "@/lib/mediaplan/billedMonthsChoicePrompt"
import type {
  FeeLoading,
  LineItemApproval,
  LineItemInput,
} from "@/lib/finance/campaignFinancials.types"
import { resolveLineItemBursts } from "@/lib/mediaplan/deriveBursts"
import type { ExtraFee } from "@/lib/mediaplan/extraFees"
import { snapshotMediaTypeLabel } from "@/lib/mediaplan/channelHydrationGate"
import { mapUiMediaTypeToLineChannel } from "@/lib/mediaplan/mapUiMediaTypeToLineChannel"
import { parseMoneyInput, type MoneyInput } from "@/lib/format/money"
import {
  isUnauthorizedStatus,
  noteAuthenticatedWriteOk,
  noteWriteUnauthorized,
} from "@/lib/auth/writeSessionExpiry"
import { DOC_STEP_POSTGRES_GENERATE } from "@/lib/docs/saveDocSteps"
import { normaliseBuyType } from "@/lib/mediaplan/missingBuyTypeGate"
import { fixedCostFromForSave } from "@/lib/mediaplan/fixedCostFrom"
import type { PublisherGuardFinding } from "@/lib/mediaplan/publisherGuard"
import type { PublishProblem } from "@/lib/mediaplan/publishValidation"
import {
  noteSavedLineItemIds,
  registerLineIdFloors,
} from "@/lib/mediaplan/lineItemIds"

const ATTR_SKIP = new Set([
  "id",
  "created_at",
  "mba_number",
  "mp_client_name",
  "mp_plannumber",
  "media_plan_version",
  "line_item_id",
  "lineItemId",
  "bursts",
  "bursts_json",
  "market",
  "buying_demo",
  "buyingDemo",
  "buy_type",
  "buyType",
  "publisher",
  "platform",
  "bid_strategy",
  "bidStrategy",
  "fixed_cost_media",
  "fixedCostMedia",
  "fixed_cost_from",
  "fixedCostFrom",
  "client_pays_for_media",
  "clientPaysForMedia",
  "budget_includes_fees",
  "budgetIncludesFees",
  "no_adserving",
  "noAdserving",
  "feePct",
  "_reactKey",
])

function pickAttrs(raw: Record<string, unknown>): Record<string, unknown> | null {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (ATTR_SKIP.has(k)) continue
    out[k] = v
  }
  return Object.keys(out).length > 0 ? out : null
}

function parseMoney(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0
  return parseMoneyInput(value as string | number | null | undefined) ?? 0
}

/** True when the raw burst has an entered budget, including explicit `"0"`. Blank is unstated. */
function rawBurstStatesBudget(burst: unknown): boolean {
  if (!burst || typeof burst !== "object") return false
  return parseMoneyInput((burst as { budget?: MoneyInput }).budget) != null
}

function stripBillingPrefix(id: string): string {
  const s = String(id ?? "").trim()
  if (!s.startsWith("billing-")) return s
  const idx = s.indexOf("::")
  return idx >= 0 ? s.slice(idx + 2) : s
}

function approvalByRealId(
  billingLines: LineItemInput[]
): Map<string, { approval: LineItemApproval; billingOverride?: LineItemInput["billingOverride"]; feeOverride?: LineItemInput["feeOverride"]; adServingOverride?: LineItemInput["adServingOverride"]; feePct?: number; label?: string }> {
  const map = new Map<
    string,
    {
      approval: LineItemApproval
      billingOverride?: LineItemInput["billingOverride"]
      feeOverride?: LineItemInput["feeOverride"]
      adServingOverride?: LineItemInput["adServingOverride"]
      feePct?: number
      label?: string
    }
  >()
  for (const line of billingLines) {
    const real = stripBillingPrefix(line.lineItemId)
    if (!real || real.startsWith("new-")) continue
    map.set(real, {
      approval: line.approval,
      billingOverride: line.billingOverride,
      feeOverride: line.feeOverride,
      adServingOverride: line.adServingOverride,
      feePct: line.feePct,
      label: line.label,
    })
  }
  return map
}

/**
 * Build T4a line payload from post-reassign channel snapshots (real line_item_ids)
 * plus optional billingSaveInputs for approval / overrides.
 */
export function buildSavePlanLineItemsFromSnapshots(
  snapshotsByMediaType: Record<string, unknown[] | undefined>,
  billingLines: LineItemInput[] = [],
  channelLoadSucceeded?: Record<string, boolean>
): SavePlanLineItem[] {
  const approvals = approvalByRealId(billingLines)
  const out: SavePlanLineItem[] = []
  const seen = new Set<string>()

  for (const [mediaType, rows] of Object.entries(snapshotsByMediaType)) {
    if (channelLoadSucceeded?.[mediaType] === false) {
      throw new Error(
        `Cannot save ${snapshotMediaTypeLabel(mediaType)}: line items did not load successfully`
      )
    }
    if (!rows?.length) continue
    const channel = mapUiMediaTypeToLineChannel(mediaType)
    if (!channel) {
      throw new Error(`Cannot map mediaType "${mediaType}" to line_channel`)
    }

    rows.forEach((rawRow, index) => {
      const raw = (rawRow ?? {}) as Record<string, unknown>
      const lineItemId = String(raw.line_item_id ?? raw.lineItemId ?? "").trim()
      if (!lineItemId) {
        throw new Error(
          `Missing line_item_id for ${mediaType}[${index}] — reassign before Postgres save`
        )
      }
      if (seen.has(lineItemId)) {
        throw new Error(`Duplicate line_item_id "${lineItemId}" in Postgres save payload`)
      }
      seen.add(lineItemId)

      const bursts = resolveLineItemBursts(rawRow)
      let enteredAmount = bursts.reduce(
        (sum, b) => sum + parseMoney((b as { budget?: unknown }).budget),
        0
      )
      const isProduction = channel === "production"
      // Production budgets often live in cost×amount with an empty budget key
      // (`resolveProductionBurstBudget`); a stated-budget test would refill those
      // incorrectly. Non-production: back-fill from the line total only when no
      // raw burst states a budget. Explicit `"0"` is stated and must be kept.
      const shouldBackFillFromLineTotal = isProduction
        ? enteredAmount <= 0
        : !bursts.some(rawBurstStatesBudget)
      if (shouldBackFillFromLineTotal) {
        enteredAmount = parseMoney(raw.totalMedia ?? raw.total_media ?? raw.budget)
      }
      const rate =
        bursts
          .map((b) =>
            parseMoney(
              (b as { buyAmount?: unknown; buy_amount?: unknown }).buyAmount ??
                (b as { buy_amount?: unknown }).buy_amount
            )
          )
          .find((n) => n > 0) ?? 0

      const meta = approvals.get(lineItemId)
      // Prefer stampClientFeePctOnLineItems on the snapshot (save-path truth);
      // billingSaveInputs leave feePct unset so FeeLoading is primary — but a
      // missing feeLoading must not silently drop a stamped non-zero pct.
      const stampedFeePct =
        typeof raw.feePct === "number" && Number.isFinite(raw.feePct)
          ? raw.feePct
          : undefined
      const feePct = stampedFeePct ?? meta?.feePct
      const fixedCostMedia =
        (raw.fixed_cost_media as boolean | undefined) ??
        (raw.fixedCostMedia as boolean | undefined) ??
        null
      // B23 FC2: only a fixed-cost line keeps a date (FC8). No key when none,
      // so a plan without dates sends exactly what it sent before.
      const fixedCostFrom = fixedCostFromForSave(
        fixedCostMedia,
        raw.fixed_cost_from ?? raw.fixedCostFrom
      )

      out.push({
        lineItemId,
        channel: channel as LineChannel,
        position: index,
        market: (raw.market as string | undefined) ?? null,
        buyingDemo:
          (raw.buying_demo as string | undefined) ??
          (raw.buyingDemo as string | undefined) ??
          null,
        buyType: normaliseBuyType(raw.buy_type ?? raw.buyType),
        publisher: (raw.publisher as string | undefined) ?? null,
        platform: (raw.platform as string | undefined) ?? null,
        bidStrategy:
          (raw.bid_strategy as string | undefined) ??
          (raw.bidStrategy as string | undefined) ??
          null,
        fixedCostMedia,
        ...(fixedCostFrom ? { fixedCostFrom } : {}),
        clientPaysForMedia: Boolean(
          raw.client_pays_for_media ?? raw.clientPaysForMedia ?? false
        ),
        budgetIncludesFees: Boolean(
          raw.budget_includes_fees ?? raw.budgetIncludesFees ?? false
        ),
        noAdserving: Boolean(raw.no_adserving ?? raw.noAdserving ?? false),
        bursts,
        attrs: pickAttrs(raw),
        mediaType,
        rate,
        enteredAmount,
        feePct,
        approval: meta?.approval ?? "approved",
        label: meta?.label,
        billingOverride: meta?.billingOverride,
        feeOverride: meta?.feeOverride,
        adServingOverride: meta?.adServingOverride,
      })
    })
  }

  return out
}

/**
 * Shared T4c body assembly — feeLoading / feeSnapshot / adserv* rates always ride
 * the same path for draft overwrite and publish/status-change. Callers must not
 * wire fee fields per-branch.
 */
export function assemblePlansSaveRequestBody(
  base: Omit<
    PlansSaveRequestBody,
    | "feeLoading"
    | "feeSnapshot"
    | "adservaudio"
    | "adservvideo"
    | "adservdisplay"
    | "adservimp"
  >,
  fees: {
    feeLoading: FeeLoading
    adservaudio?: number | null
    adservvideo?: number | null
    adservdisplay?: number | null
    adservimp?: number | null
  }
): PlansSaveRequestBody {
  const feeLoading = fees.feeLoading ?? {}
  const pickRate = (v: number | null | undefined): number | undefined =>
    typeof v === "number" && Number.isFinite(v) ? v : undefined
  const adservaudio = pickRate(fees.adservaudio)
  const adservvideo = pickRate(fees.adservvideo)
  const adservdisplay = pickRate(fees.adservdisplay)
  const adservimp = pickRate(fees.adservimp)
  // CS-B: commercial status is a master fact. Do not send it on the version save.
  const { campaignStatus: _omitCampaignStatus, ...identity } = base
  void _omitCampaignStatus
  return {
    ...identity,
    feeLoading,
    feeSnapshot: feeLoading as Record<string, unknown>,
    ...(adservaudio !== undefined ? { adservaudio } : {}),
    ...(adservvideo !== undefined ? { adservvideo } : {}),
    ...(adservdisplay !== undefined ? { adservdisplay } : {}),
    ...(adservimp !== undefined ? { adservimp } : {}),
  }
}

export type PlansSaveRequestBody = {
  masterId: number
  /** C-318: check only, write nothing (create's first save, masterId 0). */
  validateOnly?: true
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
  /** Extra fees inside the fee total (Q1006). */
  extraFees?: ExtraFee[]
  channelFlags?: Record<string, unknown> | null
  lineItems: SavePlanLineItem[]
  feeLoading: FeeLoading
  feeSnapshot?: Record<string, unknown>
  adservaudio?: number
  adservvideo?: number
  adservdisplay?: number
  adservimp?: number
  /** Create-path: insert PG master with this id when missing (ETL-aligned). */
  ensureMaster?: {
    mbaNumber: string
    mpClientName?: string | null
    campaignName?: string | null
    campaignStatus?: string | null
    campaignStartDate?: string | null
    campaignEndDate?: string | null
    campaignBudgetCents?: number | null
    clientId?: number | null
  }
  /** Version this cut is forked from (loaded editor version). */
  baseVersionId?: number | null
  /**
   * Published pointer the editor saw at load. Stale-base 409 compares this
   * to the current pointer — not `baseVersionId`. Null on create.
   */
  tipVersionIdAtLoad?: number | null
  /** S2 A: set by `postPlansSave` after the billed months question, never by a page. */
  billedMonthsChoice?: BilledMonthsChoice | null
  /** O4 — working billing for AUTO correction toast (server still authoritative). */
  clientBillingSchedulePreview?: BillingMonth[] | null
  /**
   * MB-25 — override REPLACE-SET intent. authoritative:true only when the
   * client successfully loaded billing_overrides.
   */
  billingOverrides?: {
    authoritative: boolean
    clearedLineIds: string[]
  } | null
  /**
   * Staged ingest to complete after this save. Not a plan-txn field —
   * the route hook reads it after savePlanVersion. Assemble must pass it
   * through (do not strip like campaignStatus).
   */
  ingestStageId?: string
  /**
   * Client MBA scope. `isPartialMBA` false → `{ lineItemIds: null, monthYears: null }`.
   * Null ids = all approved; empty array = none. Mapped onto `approved_slice` + `mba_scope`.
   */
  mbaScope?: {
    lineItemIds: string[] | null
    monthYears: string[] | null
  } | null
}

export type PlansSaveResponse = {
  versionId: number
  lineCount: number
  scheduleRowCount: number
  published: boolean
  mirror?: "ok" | "failed" | "disabled"
  mirrorDurationMs?: number
  mirrorError?: string
  error?: string
  code?: string
  /** Q858-869: the reference of an unexpected failure (also on Admin > Errors). */
  ref?: string
  /** Admins only: reference, time, error type; never data (Q860). */
  detail?: string
  lineItemId?: string
  /**
   * 409 `LINE_ITEM_ID_RETIRED`: ids an earlier version used for a different
   * line, with the last version each appeared in.
   */
  retiredLineItemIds?: Array<{ lineItemId: string; lastVersionNumber: number }>
  /** Plan line id floors (code -> highest number ever used). */
  lineIdFloors?: Record<string, number>
  /** BT-1 — 422 MISSING_BUY_TYPE names the offending lines. */
  lineItemIds?: string[]
  /** S2 A — 409 BILLED_MONTHS_* lists each changed invoiced month. */
  billedMonths?: BilledMonth[]
  /** S11: `billing_credits` is on, so the billed months question may offer a credit. */
  creditsAvailable?: boolean
  /** O4 — AUTO-line server correction vs pre-save preview (toast, never silent). */
  billingCorrection?: {
    correctedLineCount: number
    totalDeltaExGst: number
    toastDescription: string
    lines?: Array<{
      lineItemId: string
      header?: string
      field: string
      clientTotal: number
      serverTotal: number
      delta: number
    }>
  } | null
  compare?: {
    baseVersionId: number
    currentVersionId: number
    sections: { base: string; yours: string; current: string }
  }
  /** Present when panels failed after the version committed. */
  ingestPanelError?: string
  /** True when the staged ingest was retained (or already retained). */
  ingestStageRetained?: boolean
  /**
   * Best-effort publish documents (after commit). Missing on older servers;
   * the modal treats a missing payload as a visible error.
   */
  documents?: {
    status: "ok" | "error" | "skipped"
    error?: string
    results?: Array<{ kind: string; status: string; error?: string }>
  }
  /**
   * Publish only. A derived line with a budget and a zero quantity.
   * The save still commits.
   */
  deliverableWarnings?: Array<{
    lineItemId: string
    buyType: string
    message: string
  }>
  /**
   * B19 publisher guard (switch `publisher_guard`). 422
   * `PUBLISHER_NOT_IN_PUBLISHERS` lists the blocked lines here.
   */
  publisherIssues?: PublisherGuardFinding[]
  /** B19 publisher guard. Publish only: media lines with no publisher. The save still commits. */
  publisherWarnings?: PublisherGuardFinding[]
  /** S1 publish validation (switch `publish_validation`). 422 `PUBLISH_VALIDATION_REFUSED` lists each problem here. */
  publishProblems?: PublishProblem[]
  /**
   * Publish only. Line ids stripped because they had no buy type and no
   * burst budget, rate, or quantity. Absent when nothing was stripped.
   */
  removedIds?: string[]
}

/** The save stops when the billed months question is closed without a choice. */
export const BILLED_MONTHS_NOT_CHOSEN =
  "Not published. This version changes invoiced months, and no choice was made for them. Nothing was saved."

export async function postPlansSave(
  body: PlansSaveRequestBody
): Promise<
  | { ok: true; data: PlansSaveResponse }
  | { ok: false; status: number; data: PlansSaveResponse }
> {
  const res = await fetch("/api/plans/save", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const data = (await res.json().catch(() => ({}))) as PlansSaveResponse
  // S2 A: the publish changes invoiced months. Ask once, then send the choice.
  if (res.status === 409 && data?.code === "BILLED_MONTHS_CHOICE_REQUIRED" && !body.billedMonthsChoice) {
    const choice = await chooseBilledMonths(data.billedMonths ?? [], { creditsAvailable: data.creditsAvailable === true })
    if (choice) return postPlansSave({ ...body, billedMonthsChoice: choice })
    return { ok: false, status: res.status, data: { ...data, error: BILLED_MONTHS_NOT_CHOSEN } }
  }
  if (!res.ok) {
    if (isUnauthorizedStatus(res.status)) noteWriteUnauthorized()
    // A retired-id refusal carries the plan's floors, so a re-added line
    // mints above every id an earlier version used.
    if (data?.lineIdFloors) registerLineIdFloors(body.mbaNumber, data.lineIdFloors)
    return { ok: false, status: res.status, data }
  }
  noteAuthenticatedWriteOk()
  // A dry run (C-318) saved nothing, so no id is history yet.
  if (body.validateOnly) return { ok: true, data }
  // The ids just saved are now history: a line added after this save numbers
  // above them even if one of them is deleted in this session.
  noteSavedLineItemIds(
    body.mbaNumber,
    (body.lineItems ?? []).map((l) => l.lineItemId),
  )
  return { ok: true, data }
}

/** Modal step names for the Postgres transactional path (T4c). */
export const POSTGRES_SAVE_DOC_STEP = DOC_STEP_POSTGRES_GENERATE
export const POSTGRES_SAVE_MODAL_STEPS = [
  "Save plan (transactional)",
  POSTGRES_SAVE_DOC_STEP,
  "KPI sync",
] as const

export function dollarsToCampaignBudgetCents(
  dollars: unknown
): number | null {
  const n =
    typeof dollars === "number"
      ? dollars
      : parseMoneyInput(dollars as string | number | null | undefined)
  if (n == null || !Number.isFinite(n)) return null
  return Math.round(n * 100)
}

/**
 * Combined MBA GET / version payload uses `id` as the **version** row id when
 * `media_plan_master_id` is present and differs. Postgres save must send the
 * master id (ETL-aligned with Xano), never the version id.
 */
export function resolveMasterIdFromCombinedPlan(
  plan:
    | {
        id?: unknown
        media_plan_master_id?: unknown
        mediaPlanMasterId?: unknown
      }
    | null
    | undefined
): number | null {
  if (!plan) return null
  const fromFk = Number(plan.media_plan_master_id ?? plan.mediaPlanMasterId)
  if (Number.isFinite(fromFk) && fromFk > 0) return fromFk
  const id = Number(plan.id)
  if (Number.isFinite(id) && id > 0) return id
  return null
}
