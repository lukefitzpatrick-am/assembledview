import { cpc, cpm, ctr } from "@/lib/money/rates"
import {
  fetchAllPlanLineItemsForDelivery,
  MEDIA_CONTAINER_ENDPOINTS,
  type MediaContainerLineItem,
} from "@/lib/api/media-containers"
import type { DeliveryChannelGroup, DeliveryLineSnapshot } from "@/lib/ava/tools/summaries"
import {
  cleanPacingLineItemId,
  extractPacingLineItemIdFromItem,
} from "@/lib/pacing/delivery/lineItemIds"
import { extractKpiReviewPlanLine } from "@/lib/kpi/kpiReview"
import { classifySocialPacingPlatform } from "@/lib/pacing/social/resolveLiveSocialLineItems"
import { getCampaignPacingData, type PacingRow } from "@/lib/snowflake/pacing-service"
import { getSearchPacingData, type SearchPacingResponse } from "@/lib/snowflake/search-pacing-service"
import { queryDailyFacts } from "@/lib/pacing/direct/fetchDirectPacingRows"
import {
  indexReportedSpendByLineDate,
  reportedSpendDaysFromDailyFacts,
} from "@/lib/delivery/programmatic/applyReportedSpend"
import {
  hasDeliveryFactActivity,
  lineHasDeliverySource,
  resolveDeliveryState,
} from "@/lib/delivery/deliveryState"
import { estimateDirectDigitalSpend } from "@/lib/delivery/estimateDirectDigitalSpend"
import {
  modelledProgrammaticSpendByDate,
  parseProgrammaticBursts,
} from "@/lib/delivery/programmatic/programmaticCompute"
import {
  deliverySourceLookupKey,
  lookupActiveDeliverySource,
  snowflakeChannelsForDeliverySource,
} from "@/lib/delivery/deliverySourceMap"
import {
  channelKeyForEstimateGroup,
  feePctForScheduleMedia,
  feePctFromVersionMap,
  positiveVersionId,
  versionIdFromLine,
  type DirectDigitalFeeChannelKey,
  type FeePctsByVersionId,
} from "@/lib/delivery/directDigitalFeeLookup"
import { expectedSpendToDateFromBursts } from "@/lib/spend/expectedSpendToDateFromBursts"
import { parseBurstsToNormalised } from "@/lib/pacing/burst/parseBursts"
import { netBurstExpectedInWindow } from "@/lib/reports/campaignReport/reportPace"
import { planDeliverablesFromItem } from "@/lib/reports/campaignReport/reportFigures"
import { computeBurstAmounts } from "@/lib/mediaplan/burstAmounts"
import { buildGanttSidelineLabel } from "@/lib/mediaplan/normalizeLineItem"
import { fromCents, toCents } from "@/lib/money/cents"
import { parseMoney } from "@/lib/money/parse"
import { formatBurstDateLocal } from "@/lib/mediaplan/burstDate"
import { assumedSpendForBurst } from "@/lib/spend/assumedSpend"
import { hasPositiveDelivery, isAssumedSpendLine } from "@/lib/spend/assumeSpendRule"
import {
  assumedExpectedLineFromFields,
  channelMetaForKey,
} from "@/lib/spend/assumedExpectedLines"
import type { AssumedExpectedLine } from "@/lib/spend/assumedSpend"
import type { DeliveryFlags } from "@/lib/delivery/deliveryFlags"
import { ownTrackingType, type TrackingType } from "@/lib/delivery/trackingType"
import { packageHasNoUnitTarget, type PackageUnitTargetOptions } from "@/lib/delivery/packageUnitTarget"
import { mergedSpendInWindow } from "@/lib/delivery/programmatic/applyReportedSpend"
import { effectiveFixedCostFrom } from "@/lib/mediaplan/fixedCostFrom"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"

type MediaTypeKey = keyof typeof MEDIA_CONTAINER_ENDPOINTS

export type LoadDeliverySnapshotInput = {
  mbaNumber: string
  versionNumber?: number
  mediaTypeFilter?: MediaTypeKey[]
  /** When false, search pacing is omitted even if search line items exist. Default true. */
  mpSearchEnabled?: boolean
  startDate?: string
  endDate?: string
  /** When set, Snowflake exec labels are prefixed (campaign-page delivered-totals). */
  snowflakeLabel?: string
  /**
   * Pre-resolved plan lines (e.g. campaign page `campaignData.lineItems`).
   * When provided and non-empty, skips the plans-backend fetch.
   * Keys match `collectChannelPlans` (both spellings: bvod / digiBvod, progVideo, …).
   */
  lineItemsByChannel?: Record<string, unknown[]>
  /**
   * Channel fee percents already loaded for this request. When set, the
   * snapshot does not read `mba_fee_snapshots` again.
   */
  feePctsByVersionId?: FeePctsByVersionId
  /** Version on screen when a line omits `media_plan_version`. */
  estimateVersionId?: number | null
  /**
   * REP-1. When true, programmatic lines whose delivery_source_map row has
   * `derive_spend_from_plan` (CM360 Quantcast and Twitch) carry the
   * dashboard's modelled spend (`modelledProgrammaticSpendByDate`) as
   * spendMode `estimated`. Set by the report deck, AVA's delivery snapshot
   * tool, the campaign strip (getDeliveredTotalsForCampaign) and client totals
   * (getDeliveredTotalsForClient), so they all show the dashboard's spend
   * (Luke, 29 Oct 2026). Default off for any other caller.
   */
  modelProgrammaticSpend?: boolean
  /** Delivery-reader switches (B23). Unset reads them on the server. */
  deliveryFlags?: DeliveryFlags
}

export type LoadedDeliverySnapshot = {
  asOf: string
  window: { startDate: string | null; endDate: string | null }
  mbaNumber: string
  versionNumber: number | null
  channels: DeliveryChannelGroup[]
  planTotals: DeliveryChannelGroup["totals"]
  /** True when the fixed-cost reported-spend overlay query failed. Other snapshot totals still return. */
  fixedCostOverlayFailed?: boolean
  /** True when plan totals include CM360 estimated spend (direct digital, or modelled programmatic). */
  includesEstimatedSpend?: boolean
  /** Assumed-spend lines, including bursts that have not started. */
  assumedExpectedLines?: AssumedExpectedLine[]
  /** Pacing rows already fetched for this window. */
  dailyPacingRows?: PacingRow[]
  /** Search response already fetched for this window. Null when search is off. */
  dailySearch?: SearchPacingResponse | null
}

type PlanLineMeta = {
  id: string
  name: string
  plannedBudget: number | null
  plannedUnits: number | null
  plannedImpressions: number | null
  plannedClicks: number | null
  plannedViews: number | null
  startDate: string | null
  endDate: string | null
  hasSource: boolean
  bursts: unknown
  buyType: string | null
  budgetIncludesFees: boolean
  versionId: number | null
  feeChannel: DirectDigitalFeeChannelKey | null
  sourceTable: string
  mediaTypeLabel: string
  noAdserving: boolean
  publisher: string | null
  platform: string | null
  clientPaysForMedia: boolean
  /** Client-facing gantt label. `name` stays the line id. */
  label: string | null
  /** S7 part 2: the line's own tracking type when pacing reads it, else null. */
  trackingOverride?: TrackingType | null
}

/** Plan buy rate from the line's bursts (the KPI review's `buyAmount`). */
function planBuyRateFromPlan(plan: PlanLineMeta | null | undefined): number | null {
  if (!plan) return null
  const rate = extractKpiReviewPlanLine(
    { bursts: plan.bursts, buy_type: plan.buyType },
    plan.plannedBudget ?? 0,
  ).buyAmount
  return rate != null && Number.isFinite(rate) && rate > 0 ? rate : null
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function asString(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function plannedBudgetFromItem(item: MediaContainerLineItem): number | null {
  return (
    asNumber(item.totalMedia) ??
    asNumber(item.grossMedia) ??
    asNumber(item.budget) ??
    asNumber(item.spend) ??
    asNumber(item.investment) ??
    null
  )
}

function plannedUnitsFromItem(item: MediaContainerLineItem): number | null {
  return (
    asNumber(item.impressions) ??
    asNumber(item.units) ??
    asNumber(item.quantity) ??
    asNumber(item.plannedImpressions) ??
    null
  )
}

function dateFromItem(item: MediaContainerLineItem, keys: string[]): string | null {
  const record = item as Record<string, unknown>
  for (const key of keys) {
    const raw = asString(record[key])
    if (raw) return raw.slice(0, 10)
  }
  return null
}

function toPlanLineMeta(
  item: MediaContainerLineItem,
  group: string,
  fallbackVersionId: number | null,
  origin?: { sourceTable: string; mediaTypeLabel: string },
  packageOptions?: PackageUnitTargetOptions,
): PlanLineMeta | null {
  const id = extractPacingLineItemIdFromItem(item as Record<string, unknown>)
  if (!id) return null
  const plannedBudget = plannedBudgetFromItem(item)
  if (plannedBudget === 0) return null
  const rec = item as Record<string, unknown>
  const deliverables = planDeliverablesFromItem(rec, packageOptions)
  return {
    id,
    name: asString(item.name) || asString(item.placementName) || id,
    plannedBudget,
    plannedUnits: plannedUnitsFromItem(item),
    plannedImpressions: deliverables.impressions,
    plannedClicks: deliverables.clicks,
    plannedViews: deliverables.views,
    startDate: dateFromItem(item, ["start_date", "startDate", "placement_date", "flight_start"]),
    endDate: dateFromItem(item, ["end_date", "endDate", "flight_end"]),
    hasSource: lineHasDeliverySource({
      group,
      publisher: rec.publisher,
      platform: rec.platform,
    }),
    bursts: rec.bursts_json ?? rec.bursts ?? null,
    buyType: asString(rec.buy_type) ?? asString(rec.buyType),
    budgetIncludesFees: rec.budget_includes_fees === true,
    versionId: versionIdFromLine(rec) ?? fallbackVersionId,
    feeChannel: channelKeyForEstimateGroup(group),
    sourceTable: origin?.sourceTable ?? "",
    mediaTypeLabel: origin?.mediaTypeLabel ?? "",
    noAdserving: rec.no_adserving === true || rec.noAdserving === true,
    publisher: asString(rec.publisher),
    platform: asString(rec.platform),
    clientPaysForMedia: rec.client_pays_for_media === true || rec.clientPaysForMedia === true,
    label: planLineLabel(item, id),
  }
}

function planLineLabel(item: MediaContainerLineItem, id: string): string | null {
  const rec = item as Record<string, unknown>
  const text = buildGanttSidelineLabel({
    lineItemId: id,
    mediaType: "",
    publisher: asString(rec.publisher) ?? undefined,
    platform: asString(rec.platform) ?? undefined,
    network: asString(rec.network) ?? undefined,
    station: asString(rec.station) ?? undefined,
    site: asString(rec.site) ?? undefined,
    creativeTargeting:
      asString(rec.creative_targeting) ??
      asString(rec.creativeTargeting) ??
      asString(rec.targeting) ??
      undefined,
    placement: asString(rec.placement) ?? undefined,
    daypart: asString(rec.daypart) ?? undefined,
    bursts: [],
  }).trim()
  return text || null
}

function emptyMetrics() {
  return {
    spendToDate: 0,
    impressions: 0,
    clicks: 0,
    results: 0,
    video3sViews: 0,
  }
}

function deriveRates(m: { spendToDate: number; impressions: number; clicks: number }) {
  return {
    cpm: cpm(m.spendToDate, m.impressions),
    ctr: ctr(m.clicks, m.impressions),
    cpc: cpc(m.spendToDate, m.clicks),
  }
}

function aggregatePacingRows(rows: PacingRow[]): Map<string, ReturnType<typeof emptyMetrics>> {
  const byId = new Map<string, ReturnType<typeof emptyMetrics>>()
  for (const row of rows) {
    const id = cleanPacingLineItemId(row.lineItemId)
    if (!id) continue
    const cur = byId.get(id) ?? emptyMetrics()
    cur.spendToDate += row.amountSpent || 0
    cur.impressions += row.impressions || 0
    cur.clicks += row.clicks || 0
    cur.results += row.results || 0
    cur.video3sViews += row.video3sViews || 0
    byId.set(id, cur)
  }
  return byId
}

const DIRECT_DIGITAL_ESTIMATE_GROUPS = new Set([
  "digital_display",
  "digital_video",
  "digital_audio",
  "bvod",
])

function applyDirectDigitalEstimates(
  groups: Map<string, Map<string, PlanLineMeta>>,
  deliveredById: Map<string, ReturnType<typeof emptyMetrics>>,
  pacingRows: PacingRow[],
  fixedCostIds: ReadonlySet<string>,
  feePctsByVersionId: FeePctsByVersionId,
  packageOptions?: PackageUnitTargetOptions,
  /** B23: dated fixed-cost lines whose estimate days are kept for the per-day merge. */
  captureDays?: Map<string, Map<string, number>>,
  oneNetMedia = false,
): Set<string> {
  const estimatedIds = new Set<string>()
  const daysByLine = new Map<string, PacingRow[]>()
  for (const row of pacingRows) {
    const id = cleanPacingLineItemId(row.lineItemId)
    if (!id) continue
    const list = daysByLine.get(id) ?? []
    list.push(row)
    daysByLine.set(id, list)
  }

  for (const group of DIRECT_DIGITAL_ESTIMATE_GROUPS) {
    const planMap = groups.get(group)
    if (!planMap) continue
    for (const [id, plan] of planMap) {
      if (fixedCostIds.has(id)) continue
      const days = (daysByLine.get(id) ?? []).map((row) => ({
        date: (row.dateDay || "").slice(0, 10) || "1970-01-01",
        impressions: row.impressions,
        clicks: row.clicks,
        results: row.results,
        video3sViews: row.video3sViews,
      }))
      const estimate = estimateDirectDigitalSpend({
        lineItemId: id,
        buyType: plan.buyType,
        budgetIncludesFees: plan.budgetIncludesFees,
        feePct: feePctFromVersionMap(feePctsByVersionId, plan.versionId, plan.feeChannel),
        versionId: plan.versionId,
        bursts: plan.bursts,
        days,
        ...(packageOptions?.packageNoUnitTarget ? { packageNoUnitTarget: true } : {}),
        oneNetMedia,
      })
      if (captureDays?.has(id)) {
        captureDays.set(id, new Map(estimate.days.map((day) => [day.date, day.derivedSpend])))
      }
      const cur = deliveredById.get(id) ?? emptyMetrics()
      if (estimate.amount == null) {
        cur.spendToDate = 0
      } else {
        cur.spendToDate = estimate.amount
        if (estimate.spendMode === "estimated" && estimate.amount > 0) estimatedIds.add(id)
      }
      deliveredById.set(id, cur)
    }
  }
  return estimatedIds
}

const MODELLED_PROGRAMMATIC_GROUPS: ReadonlyArray<{ group: string; dspChannel: string; family: string }> = [
  { group: "programmatic_display", dspChannel: "programmatic-display", family: "prog_display" },
  { group: "programmatic_video", dspChannel: "programmatic-video", family: "prog_video" },
  { group: "programmatic_ooh", dspChannel: "programmatic-ooh", family: "prog_ooh" },
]

type ModelledProgrammaticPlan = {
  plan: PlanLineMeta
  /** Snowflake channels the dashboard reads for this line (`ad-serving` for cm360). */
  channels: ReadonlySet<string>
  bursts: any[]
  /** First burst day (Sydney civil date). Null when no burst has a start. */
  firstDay: string | null
}

/**
 * Programmatic lines the dashboard models from plan rate. Fixed-cost lines keep reported spend.
 * C-171: with P14 on, a package line has no unit target, so it is not modelled (as the dashboard).
 */
function modelledProgrammaticPlans(
  groups: Map<string, Map<string, PlanLineMeta>>,
  fixedCostIds: ReadonlySet<string>,
  packageOptions?: PackageUnitTargetOptions,
): ModelledProgrammaticPlan[] {
  const out: ModelledProgrammaticPlan[] = []
  for (const { group, dspChannel, family } of MODELLED_PROGRAMMATIC_GROUPS) {
    const planMap = groups.get(group)
    if (!planMap) continue
    for (const [id, plan] of planMap) {
      if (fixedCostIds.has(id)) continue
      if (packageHasNoUnitTarget(plan.buyType, packageOptions)) continue
      const mapRow = lookupActiveDeliverySource(deliverySourceLookupKey(plan.publisher, plan.platform), undefined, family)
      if (mapRow?.derive_spend_from_plan !== true) continue
      const bursts = parseProgrammaticBursts(plan.bursts)
      let firstDay: string | null = null
      for (const burst of bursts) {
        const day = formatBurstDateLocal(String(burst?.startDate ?? burst?.start_date ?? ""))
        if (day && (firstDay == null || day < firstDay)) firstDay = day
      }
      out.push({
        plan,
        channels: snowflakeChannelsForDeliverySource(mapRow.delivery_source, dspChannel, family),
        bursts,
        firstDay,
      })
    }
  }
  return out
}

/**
 * Same dollars as the campaign dashboard's programmatic section: modelled
 * per day from the line's start (so the cap matches), then summed for the
 * snapshot window.
 */
function applyModelledProgrammaticSpend(
  modelled: readonly ModelledProgrammaticPlan[],
  deliveredById: Map<string, ReturnType<typeof emptyMetrics>>,
  rows: readonly PacingRow[],
  windowStart: string | undefined,
  windowEnd: string | undefined,
  /** B23: dated fixed-cost lines whose modelled days are kept for the per-day merge. */
  captureDays?: Map<string, Map<string, number>>,
): Set<string> {
  const ids = new Set<string>()
  if (modelled.length === 0) return ids
  const rowsById = new Map<string, PacingRow[]>()
  for (const row of rows) {
    const id = cleanPacingLineItemId(row.lineItemId)
    if (!id) continue
    const list = rowsById.get(id) ?? []
    list.push(row)
    rowsById.set(id, list)
  }
  for (const { plan, channels, bursts } of modelled) {
    const byDate = new Map<string, { date: string; impressions: number; clicks: number; conversions: number }>()
    for (const row of rowsById.get(plan.id) ?? []) {
      if (!channels.has(String(row.channel ?? ""))) continue
      const date = (row.dateDay || "").slice(0, 10)
      if (!date) continue
      const day = byDate.get(date) ?? { date, impressions: 0, clicks: 0, conversions: 0 }
      day.impressions += row.impressions || 0
      day.clicks += row.clicks || 0
      day.conversions += row.results || 0
      byDate.set(date, day)
    }
    const spendByDate = modelledProgrammaticSpendByDate({
      lineItemId: plan.id,
      buyType: plan.buyType,
      bursts,
      days: [...byDate.values()],
    })
    if (captureDays?.has(plan.id)) captureDays.set(plan.id, new Map(spendByDate))
    let cents = 0
    for (const [date, dollars] of spendByDate) {
      if (windowStart && date < windowStart) continue
      if (windowEnd && date > windowEnd) continue
      cents += toCents(dollars)
    }
    const cur = deliveredById.get(plan.id) ?? emptyMetrics()
    cur.spendToDate = fromCents(cents)
    deliveredById.set(plan.id, cur)
    if (cents > 0) ids.add(plan.id)
  }
  return ids
}

function pacingBursts(raw: unknown) {
  return parseBurstsToNormalised(raw).map((burst) => ({
    startDate: burst.startDate,
    endDate: burst.endDate,
    budget: burst.budget,
    mediaAmount: burst.mediaAmount ?? null,
  }))
}

function expectedNetForPlan(
  plan: PlanLineMeta,
  feePcts: FeePctsByVersionId,
  windowStart: string | undefined,
  windowEnd: string | undefined,
  asOf: string,
  oneNetMedia: boolean,
): number {
  return netBurstExpectedInWindow({
    bursts: pacingBursts(plan.bursts),
    budgetIncludesFees: plan.budgetIncludesFees,
    feePct: lineFeePct(plan, feePcts),
    lineBudget: plan.plannedBudget ?? 0,
    lineStart: plan.startDate,
    lineEnd: plan.endDate,
    lineItemId: plan.id,
    windowStart,
    windowEnd,
    asOf,
    oneNetMedia,
  })
}

function snapshotBuyType(plan: PlanLineMeta | undefined): string | null {
  if (!plan?.buyType) return null
  const normalised = plan.buyType.trim().toLowerCase()
  return normalised.length > 0 ? normalised : null
}

function buildLines(
  planById: Map<string, PlanLineMeta>,
  deliveredById: Map<string, ReturnType<typeof emptyMetrics>>,
  factIds: ReadonlySet<string>,
  overlaySpendIds: ReadonlySet<string>,
  estimatedIds: ReadonlySet<string>,
  asOf: string,
  feePcts: FeePctsByVersionId,
  windowStart: string | undefined,
  windowEnd: string | undefined,
  oneNetMedia: boolean,
): DeliveryLineSnapshot[] {
  const lines: DeliveryLineSnapshot[] = []
  for (const id of [...planById.keys()].sort()) {
    const plan = planById.get(id)
    if (plan?.plannedBudget === 0) continue
    const delivered = deliveredById.get(id) ?? emptyMetrics()
    const hasFactRows = factIds.has(id)
    const deliveryState = resolveDeliveryState({
      hasFactRows,
      hasSource: plan?.hasSource ?? false,
      hasFixedCostSpend: overlaySpendIds.has(id) && delivered.spendToDate > 0 && !hasFactRows,
    })
    const noDeliveryRows = deliveryState !== "reported"
    const rates = deriveRates(delivered)
    lines.push({
      lineItemId: id,
      name: plan?.name || id,
      label: plan?.label ?? null,
      plannedBudget: plan?.plannedBudget ?? null,
      plannedUnits: plan?.plannedUnits ?? null,
      plannedImpressions: plan?.plannedImpressions ?? null,
      plannedClicks: plan?.plannedClicks ?? null,
      plannedViews: plan?.plannedViews ?? null,
      planBuyRate: planBuyRateFromPlan(plan),
      startDate: plan?.startDate ?? null,
      endDate: plan?.endDate ?? null,
      spendToDate: delivered.spendToDate,
      impressions: delivered.impressions,
      clicks: delivered.clicks,
      results: delivered.results,
      video3sViews: delivered.video3sViews,
      cpm: rates.cpm,
      ctr: rates.ctr,
      cpc: rates.cpc,
      expectedSpendToDate: expectedSpendToDateFromBursts(
        plan?.bursts,
        plan?.plannedBudget ?? 0,
        asOf,
      ),
      expectedNetToDate: plan
        ? expectedNetForPlan(plan, feePcts, windowStart, windowEnd, asOf, oneNetMedia)
        : null,
      noDeliveryRows,
      deliveryState,
      buyType: snapshotBuyType(plan),
      ...(overlaySpendIds.has(id)
        ? { spendMode: "reported" as const }
        : estimatedIds.has(id)
          ? { spendMode: "estimated" as const }
          : delivered.spendToDate > 0
            ? { spendMode: "actual" as const }
            : {}),
    })
  }
  return lines
}

function sumLines(lines: DeliveryLineSnapshot[]) {
  const totals = emptyMetrics()
  let plannedBudget = 0
  let hasBudget = false
  for (const line of lines) {
    totals.spendToDate += line.spendToDate
    totals.impressions += line.impressions
    totals.clicks += line.clicks
    totals.results += line.results
    totals.video3sViews += line.video3sViews
    if (typeof line.plannedBudget === "number") {
      plannedBudget += line.plannedBudget
      hasBudget = true
    }
  }
  const rates = deriveRates(totals)
  return {
    ...totals,
    plannedBudget: hasBudget ? plannedBudget : null,
    cpm: rates.cpm,
    ctr: rates.ctr,
    cpc: rates.cpc,
  }
}

function flightWindowFromPlan(metas: PlanLineMeta[]): { startDate?: string; endDate?: string } {
  let start: string | undefined
  let end: string | undefined
  for (const m of metas) {
    if (m.startDate && (!start || m.startDate < start)) start = m.startDate
    if (m.endDate && (!end || m.endDate > end)) end = m.endDate
  }
  return { startDate: start, endDate: end }
}

function collectFixedCostLineIds(
  byChannel: Record<string, MediaContainerLineItem[]>,
): string[] {
  const ids = new Set<string>()
  for (const item of [
    ...(byChannel.progDisplay ?? []),
    ...(byChannel.progVideo ?? []),
    ...(byChannel.progOoh ?? []),
    ...(byChannel.progOOH ?? []),
    ...(byChannel.digitalDisplay ?? []),
    ...(byChannel.digiDisplay ?? []),
    ...(byChannel.digitalVideo ?? []),
    ...(byChannel.digiVideo ?? []),
    ...(byChannel.digitalAudio ?? []),
    ...(byChannel.digiAudio ?? []),
    ...(byChannel.bvod ?? []),
    ...(byChannel.digiBvod ?? []),
    ...(byChannel.digi_bvod ?? []),
  ]) {
    if (item.fixedCostMedia !== true && item.fixed_cost_media !== true) continue
    const id = extractPacingLineItemIdFromItem(item as Record<string, unknown>)
    if (id) ids.add(id)
  }
  return [...ids]
}

/** B23 FC2: dated fixed-cost lines on any channel (switch on), id to fixed cost from day. */
function collectDatedFixedCostLines(
  byChannel: Record<string, MediaContainerLineItem[]>,
  switchOn: boolean,
): Map<string, string> {
  const out = new Map<string, string>()
  if (!switchOn) return out
  for (const items of Object.values(byChannel)) {
    for (const item of items ?? []) {
      const fromDay = effectiveFixedCostFrom(item as Record<string, unknown>, true)
      if (!fromDay) continue
      const id = extractPacingLineItemIdFromItem(item as Record<string, unknown>)
      if (id) out.set(id, fromDay)
    }
  }
  return out
}

/** Actual spend per day from the window's pacing rows (platform spend). */
function platformSpendByDate(rows: readonly PacingRow[], id: string): Map<string, number> {
  const out = new Map<string, number>()
  for (const row of rows) {
    if (cleanPacingLineItemId(row.lineItemId) !== id) continue
    const date = (row.dateDay || "").slice(0, 10)
    if (!date) continue
    out.set(date, (out.get(date) ?? 0) + (row.amountSpent || 0))
  }
  return out
}

function overlayReportedSpendOnSnapshot(
  deliveredById: Map<string, ReturnType<typeof emptyMetrics>>,
  byLine: Map<string, Map<string, number>>,
  lineIds: string[],
  startDate?: string,
  endDate?: string,
): Set<string> {
  const overlaySpendIds = new Set<string>()
  for (const id of lineIds) {
    const byDate = byLine.get(id) ?? byLine.get(String(id).toLowerCase())
    if (!byDate || byDate.size === 0) continue
    let spend = 0
    let inWindow = false
    for (const [date, amount] of byDate) {
      if (startDate && date < startDate) continue
      if (endDate && date > endDate) continue
      spend += amount
      inWindow = true
    }
    if (!inWindow) continue
    const cur = deliveredById.get(id) ?? emptyMetrics()
    cur.spendToDate = spend
    deliveredById.set(id, cur)
    if (spend > 0) overlaySpendIds.add(id)
  }
  return overlaySpendIds
}

const ATL_PLAN_KEYS = [
  ["television", "media_plan_television", "Television"],
  ["radio", "media_plan_radio", "Radio"],
  ["newspaper", "media_plan_newspaper", "Newspaper"],
  ["magazines", "media_plan_magazines", "Magazines"],
  ["ooh", "media_plan_ooh", "OOH"],
  ["cinema", "media_plan_cinema", "Cinema"],
] as const

const DIGITAL_PLAN_ORIGIN: Record<string, { sourceTable: string; mediaTypeLabel: string }> = {
  digital_display: { sourceTable: "media_plan_digi_display", mediaTypeLabel: "Digital Display" },
  digital_video: { sourceTable: "media_plan_digi_video", mediaTypeLabel: "Digital Video" },
  digital_audio: { sourceTable: "media_plan_digi_audio", mediaTypeLabel: "Digital Audio" },
  bvod: { sourceTable: "media_plan_digi_bvod", mediaTypeLabel: "BVOD" },
}

function burstRecords(raw: unknown): Record<string, unknown>[] {
  let list: unknown[] = []
  if (Array.isArray(raw)) list = raw
  else if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw) as unknown
      if (Array.isArray(parsed)) list = parsed
    } catch {
      list = []
    }
  }
  return list.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object")
}

function lineFeePct(plan: PlanLineMeta, feePctsByVersionId: FeePctsByVersionId): number {
  return plan.mediaTypeLabel
    ? feePctForScheduleMedia(feePctsByVersionId, plan.versionId, plan.mediaTypeLabel)
    : 0
}

function deliveryMediaCentsForPlan(plan: PlanLineMeta, feePct: number): number {
  let media = 0
  for (const burst of burstRecords(plan.bursts)) {
    const rawBudget = parseMoney(burst.budget ?? burst.mediaAmount ?? burst.media_amount) ?? 0
    const amounts = computeBurstAmounts({
      rawBudget,
      budgetIncludesFees: plan.budgetIncludesFees,
      clientPaysForMedia: plan.clientPaysForMedia,
      feePct,
      buyType: asString(burst.buy_type) ?? asString(burst.buyType) ?? plan.buyType ?? undefined,
    })
    if (amounts.deliveryMediaAmount > 0) media += amounts.deliveryMediaAmount
  }
  return toCents(media)
}

function expectedLineFromPlan(plan: PlanLineMeta, feePct: number): AssumedExpectedLine | null {
  const meta = channelMetaForKey(plan.sourceTable)
  if (!meta) return null
  const bursts = burstRecords(plan.bursts).flatMap((burst) => {
    const startDate = formatBurstDateLocal(String(burst.startDate ?? burst.start_date ?? ""))
    const endDate = formatBurstDateLocal(String(burst.endDate ?? burst.end_date ?? ""))
    if (!startDate || !endDate) return []
    const rawBudget = parseMoney(burst.budget ?? burst.mediaAmount ?? burst.media_amount) ?? 0
    return [
      {
        rawBudget,
        budgetIncludesFees: plan.budgetIncludesFees,
        clientPaysForMedia: plan.clientPaysForMedia,
        feePct,
        buyType: asString(burst.buy_type) ?? asString(burst.buyType) ?? plan.buyType ?? undefined,
        startDate,
        endDate,
      },
    ]
  })
  return assumedExpectedLineFromFields(
    {
      id: plan.id,
      buyType: plan.buyType,
      sourceTable: plan.sourceTable,
      noAdserving: plan.noAdserving,
      publisher: plan.publisher,
      platform: plan.platform,
      budgetIncludesFees: plan.budgetIncludesFees,
      clientPaysForMedia: plan.clientPaysForMedia,
      feePct,
      bursts,
      trackingOverride: plan.trackingOverride ?? null,
    },
    meta.scheduleKey,
  )
}

/** Plan bucket key → line channel, for lines the planner marked Assumed outside the ATL buckets. */
const BUCKET_CHANNEL: Readonly<Record<string, string>> = {
  socialMedia: "social",
  search: "search",
  progDisplay: "prog_display",
  progVideo: "prog_video",
  progOoh: "prog_ooh",
  progOOH: "prog_ooh",
  digitalDisplay: "digi_display",
  digiDisplay: "digi_display",
  digitalVideo: "digi_video",
  digiVideo: "digi_video",
  digitalAudio: "digi_audio",
  digiAudio: "digi_audio",
  bvod: "digi_bvod",
  digiBvod: "digi_bvod",
  digi_bvod: "digi_bvod",
}

type MovedAssumedItem = { item: MediaContainerLineItem; sourceTable: string; mediaTypeLabel: string }

/**
 * S7 part 2: with the switch on, a Not tracked line leaves every bucket and a
 * line marked Assumed leaves its platform bucket for the assumed spend path,
 * so neither reads platform rows. Off: the buckets as given.
 */
function applyTrackingOverrides(
  byChannel: Record<string, MediaContainerLineItem[]>,
  on: boolean,
): { byChannel: Record<string, MediaContainerLineItem[]>; movedAssumed: MovedAssumedItem[] } {
  if (!on) return { byChannel, movedAssumed: [] }
  const movedAssumed: MovedAssumedItem[] = []
  const out: Record<string, MediaContainerLineItem[]> = {}
  for (const [key, items] of Object.entries(byChannel)) {
    const meta = channelMetaForKey(BUCKET_CHANNEL[key])
    out[key] = (items ?? []).filter((item) => {
      const own = ownTrackingType(item as Record<string, unknown>)
      if (own === "not_tracked") return false
      if (own !== "assumed" || !meta) return true
      movedAssumed.push({ item, sourceTable: meta.sourceTable, mediaTypeLabel: meta.mediaLabel })
      return false
    })
  }
  return { byChannel: out, movedAssumed }
}

function planHasDeliveryPresence(
  id: string,
  metrics: ReturnType<typeof emptyMetrics> | undefined,
  estimatedIds: ReadonlySet<string>,
  overlaySpendIds: ReadonlySet<string>,
): boolean {
  if (estimatedIds.has(id) || overlaySpendIds.has(id)) return true
  if (!metrics) return false
  return hasPositiveDelivery({
    impressions: metrics.impressions,
    clicks: metrics.clicks,
    spend: metrics.spendToDate,
  })
}

function planCanAssumeSpend(plan: PlanLineMeta, feePct: number, deliveryPresence: boolean): boolean {
  return isAssumedSpendLine(
    {
      buyType: plan.buyType,
      sourceTable: plan.sourceTable,
      noAdserving: plan.noAdserving,
      publisher: plan.publisher,
      platform: plan.platform,
      deliveryMediaCents: deliveryMediaCentsForPlan(plan, feePct),
      trackingOverride: plan.trackingOverride ?? null,
    },
    deliveryPresence,
  )
}

function assumedSpendDollars(
  plan: PlanLineMeta,
  feePct: number,
  windowStart: string | undefined,
  windowEnd: string | undefined,
  asOf: string,
): number {
  const cap = windowEnd && windowEnd < asOf ? windowEnd : asOf
  let cents = 0
  for (const burst of burstRecords(plan.bursts)) {
    const rawBudget = parseMoney(burst.budget ?? burst.mediaAmount ?? burst.media_amount) ?? 0
    const startDate = formatBurstDateLocal(String(burst.startDate ?? burst.start_date ?? ""))
    const endDate = formatBurstDateLocal(String(burst.endDate ?? burst.end_date ?? ""))
    if (!startDate || !endDate) continue
    const days = assumedSpendForBurst({
      rawBudget,
      budgetIncludesFees: plan.budgetIncludesFees,
      clientPaysForMedia: plan.clientPaysForMedia,
      feePct,
      buyType: asString(burst.buy_type) ?? asString(burst.buyType) ?? plan.buyType ?? undefined,
      startDate,
      endDate,
      asOfDate: cap,
    })
    for (const day of days) {
      if (windowStart && day.date < windowStart) continue
      cents += day.cents
    }
  }
  return fromCents(cents)
}

function assumedSnapshotLine(plan: PlanLineMeta, spend: number): DeliveryLineSnapshot {
  return {
    lineItemId: plan.id,
    name: plan.name,
    label: plan.label,
    plannedBudget: plan.plannedBudget,
    plannedUnits: plan.plannedUnits,
    plannedImpressions: plan.plannedImpressions,
    plannedClicks: plan.plannedClicks,
    plannedViews: plan.plannedViews,
    planBuyRate: planBuyRateFromPlan(plan),
    startDate: plan.startDate,
    endDate: plan.endDate,
    spendToDate: spend,
    impressions: 0,
    clicks: 0,
    results: 0,
    video3sViews: 0,
    cpm: null,
    ctr: null,
    cpc: null,
    expectedSpendToDate: spend,
    expectedNetToDate: spend,
    noDeliveryRows: true,
    deliveryState: "assumed",
    spendMode: "assumed",
  }
}

function collectChannelPlans(
  byChannel: Record<string, MediaContainerLineItem[]>,
  fallbackVersionId: number | null,
  packageOptions?: PackageUnitTargetOptions,
  tracking: { on: boolean; movedAssumed: readonly MovedAssumedItem[] } = { on: false, movedAssumed: [] },
): {
  groups: Map<string, Map<string, PlanLineMeta>>
  allMetas: PlanLineMeta[]
  assumedOffline: PlanLineMeta[]
  searchIds: string[]
  nonSearchIds: string[]
} {
  const groups = new Map<string, Map<string, PlanLineMeta>>()
  const ensure = (group: string) => {
    if (!groups.has(group)) groups.set(group, new Map())
    return groups.get(group)!
  }
  const allMetas: PlanLineMeta[] = []
  const toMeta: typeof toPlanLineMeta = (item, group, fallback, origin, options) => {
    const meta = toPlanLineMeta(item, group, fallback, origin, options)
    if (meta && tracking.on) meta.trackingOverride = ownTrackingType(item as Record<string, unknown>)
    return meta
  }

  const social = byChannel.socialMedia ?? []
  for (const item of social) {
    const platform = classifySocialPacingPlatform(item as Record<string, unknown>)
    const group =
      platform === "meta"
        ? "social_meta"
        : platform === "tiktok"
          ? "social_tiktok"
          : platform === "reddit"
            ? "social_reddit"
            : platform === "pinterest"
              ? "social_pinterest"
              : "plan_only"
    const meta = toMeta(item, group, fallbackVersionId, undefined, packageOptions)
    if (!meta) continue
    allMetas.push(meta)
    ensure(group).set(meta.id, meta)
  }

  for (const item of byChannel.progDisplay ?? []) {
    const meta = toMeta(item, "programmatic_display", fallbackVersionId, undefined, packageOptions)
    if (!meta) continue
    allMetas.push(meta)
    ensure("programmatic_display").set(meta.id, meta)
  }

  for (const item of byChannel.progVideo ?? []) {
    const meta = toMeta(item, "programmatic_video", fallbackVersionId, undefined, packageOptions)
    if (!meta) continue
    allMetas.push(meta)
    ensure("programmatic_video").set(meta.id, meta)
  }

  for (const item of [...(byChannel.progOoh ?? []), ...(byChannel.progOOH ?? [])]) {
    const meta = toMeta(item, "programmatic_ooh", fallbackVersionId, undefined, packageOptions)
    if (!meta) continue
    allMetas.push(meta)
    ensure("programmatic_ooh").set(meta.id, meta)
  }

  const ingestDirectDigital = (keys: readonly string[], group: string) => {
    const origin = DIGITAL_PLAN_ORIGIN[group]
    for (const key of keys) {
      for (const item of byChannel[key] ?? []) {
        const meta = toMeta(item, group, fallbackVersionId, origin, packageOptions)
        if (!meta) continue
        allMetas.push(meta)
        ensure(group).set(meta.id, meta)
      }
    }
  }
  ingestDirectDigital(["digitalDisplay", "digiDisplay"], "digital_display")
  ingestDirectDigital(["digitalVideo", "digiVideo"], "digital_video")
  ingestDirectDigital(["digitalAudio", "digiAudio"], "digital_audio")
  ingestDirectDigital(["bvod", "digiBvod", "digi_bvod"], "bvod")

  const assumedOffline: PlanLineMeta[] = []
  for (const [key, sourceTable, mediaTypeLabel] of ATL_PLAN_KEYS) {
    for (const item of byChannel[key] ?? []) {
      const meta = toMeta(
        item,
        "assumed_spend",
        fallbackVersionId,
        { sourceTable, mediaTypeLabel },
        packageOptions,
      )
      if (!meta) continue
      allMetas.push(meta)
      assumedOffline.push(meta)
    }
  }
  for (const { item, sourceTable, mediaTypeLabel } of tracking.movedAssumed) {
    const meta = toMeta(item, "assumed_spend", fallbackVersionId, { sourceTable, mediaTypeLabel }, packageOptions)
    if (!meta) continue
    allMetas.push(meta)
    assumedOffline.push(meta)
  }

  for (const item of byChannel.search ?? []) {
    const meta = toMeta(item, "search", fallbackVersionId, undefined, packageOptions)
    if (!meta) continue
    allMetas.push(meta)
    ensure("search").set(meta.id, meta)
  }

  const searchIds = [...(groups.get("search")?.keys() ?? [])].sort()
  const nonSearchIds = new Set<string>()
  for (const [group, map] of groups) {
    if (group === "search") continue
    for (const id of map.keys()) nonSearchIds.add(id)
  }

  return {
    groups,
    allMetas,
    assumedOffline,
    searchIds,
    nonSearchIds: [...nonSearchIds].sort(),
  }
}

async function feePctsForDirectDigital(
  provided: FeePctsByVersionId | undefined,
  versionIds: number[],
): Promise<FeePctsByVersionId> {
  if (provided) return provided
  if (versionIds.length === 0) return {}
  const { loadDirectDigitalFeePcts } = await import("@/lib/delivery/readMbaFeeSnapshots")
  return loadDirectDigitalFeePcts({ versionIds })
}

async function deliveryFlagsFor(provided: DeliveryFlags | undefined): Promise<DeliveryFlags> {
  if (provided) return provided
  const { readDeliveryFlags } = await import("@/lib/delivery/deliveryFlags.server")
  return readDeliveryFlags()
}

function hasProvidedLineItems(
  map: Record<string, unknown[]> | undefined,
): map is Record<string, unknown[]> {
  if (!map) return false
  return Object.values(map).some((arr) => Array.isArray(arr) && arr.length > 0)
}

/**
 * Same Snowflake + media-container delivery totals used by get_delivery_snapshot
 * and the performance deck. Throws on Snowflake failure so callers can decide UX.
 */
export async function loadDeliverySnapshot(
  input: LoadDeliverySnapshotInput,
): Promise<LoadedDeliverySnapshot> {
  const mba = input.mbaNumber.trim()
  if (!mba) {
    throw new Error("mbaNumber is required")
  }

  const versionNumber = input.versionNumber
  const planByChannel = hasProvidedLineItems(input.lineItemsByChannel)
    ? (input.lineItemsByChannel as Record<string, MediaContainerLineItem[]>)
    : await fetchAllPlanLineItemsForDelivery(mba, versionNumber, input.mediaTypeFilter)
  const fallbackVersionId = positiveVersionId(input.estimateVersionId)
  const deliveryFlags = await deliveryFlagsFor(input.deliveryFlags)
  const { byChannel, movedAssumed } = applyTrackingOverrides(planByChannel, deliveryFlags.pacingReadsTrackingType)
  const packageOptions: PackageUnitTargetOptions = {
    packageNoUnitTarget: deliveryFlags.packageNoUnitTarget,
  }
  const { groups, allMetas, assumedOffline, searchIds, nonSearchIds } = collectChannelPlans(
    byChannel,
    fallbackVersionId,
    packageOptions,
    { on: deliveryFlags.pacingReadsTrackingType, movedAssumed },
  )
  const feeVersionIds: number[] = []
  for (const plan of allMetas) {
    if (plan.versionId != null) feeVersionIds.push(plan.versionId)
  }
  const feePctsByVersionId = await feePctsForDirectDigital(
    input.feePctsByVersionId,
    feeVersionIds,
  )
  // B23: lines with a fixed cost from date merge per day; the rest keep the
  // whole-line overlay exactly as before.
  const datedFixedCost = collectDatedFixedCostLines(byChannel, deliveryFlags.fixedCostFromDate)
  const wholeLineFixedCostIds = collectFixedCostLineIds(byChannel).filter((id) => !datedFixedCost.has(id))
  const fixedCostLineIds =
    datedFixedCost.size === 0
      ? wholeLineFixedCostIds
      : [...new Set([...wholeLineFixedCostIds, ...datedFixedCost.keys()])]
  if (allMetas.length === 0) {
    console.warn("[loadDeliverySnapshot] no plan lines resolved", {
      mba,
      versionNumber,
    })
  }

  const flight = flightWindowFromPlan(allMetas)
  const startDate = input.startDate ?? flight.startDate
  const endDate = input.endDate ?? flight.endDate

  const mpSearchEnabled = input.mpSearchEnabled !== false
  const includeSearch = Boolean(mpSearchEnabled && searchIds.length > 0)
  const snowflakeLabel = input.snowflakeLabel

  let pacingRows: PacingRow[] = []
  const searchDelivered = new Map<string, ReturnType<typeof emptyMetrics>>()

  const pacingPromise =
    nonSearchIds.length > 0
      ? getCampaignPacingData(
          mba,
          nonSearchIds,
          { startDate, endDate },
          snowflakeLabel ? { label: snowflakeLabel } : undefined,
        )
      : Promise.resolve([] as PacingRow[])

  const searchPromise = includeSearch
    ? getSearchPacingData({
        lineItemIds: searchIds,
        startDate,
        endDate,
      })
    : Promise.resolve(null)

  let fixedCostOverlayFailed = false
  const overlayPromise =
    fixedCostLineIds.length > 0
      ? queryDailyFacts(
          fixedCostLineIds,
          snowflakeLabel ? { label: snowflakeLabel } : undefined,
        ).catch((err) => {
          fixedCostOverlayFailed = true
          console.error("[loadDeliverySnapshot] reported daily facts failed", {
            mba,
            error: err instanceof Error ? err.message : String(err),
            cause: err,
          })
          return [] as Awaited<ReturnType<typeof queryDailyFacts>>
        })
      : Promise.resolve([] as Awaited<ReturnType<typeof queryDailyFacts>>)

  // REP-1: modelled programmatic spend is capped from the line start, so a
  // window that starts after a line does needs that line's earlier rows.
  const modelled = input.modelProgrammaticSpend
    ? modelledProgrammaticPlans(groups, new Set(wholeLineFixedCostIds), packageOptions)
    : []
  let historyStart: string | undefined
  for (const m of modelled) {
    if (m.firstDay && startDate && m.firstDay < startDate) {
      if (!historyStart || m.firstDay < historyStart) historyStart = m.firstDay
    }
  }
  const historyPromise: Promise<PacingRow[] | null> = historyStart
    ? getCampaignPacingData(
        mba,
        modelled.map((m) => m.plan.id),
        { startDate: historyStart, endDate },
        snowflakeLabel ? { label: snowflakeLabel } : undefined,
      )
    : Promise.resolve(null)

  const [rows, search, facts, historyRows] = await Promise.all([
    pacingPromise,
    searchPromise,
    overlayPromise,
    historyPromise,
  ])
  pacingRows = rows
  if (search) {
    for (const series of search.lineItems ?? []) {
      const id = cleanPacingLineItemId(series.lineItemId)
      if (!id) continue
      searchDelivered.set(id, {
        spendToDate: series.totals.cost || 0,
        impressions: series.totals.impressions || 0,
        clicks: series.totals.clicks || 0,
        results: series.totals.conversions || 0,
        video3sViews: 0,
      })
    }
  }

  const deliveredById = aggregatePacingRows(pacingRows)
  for (const [id, metrics] of searchDelivered) {
    deliveredById.set(id, metrics)
  }

  const actualDaysForDated = new Map<string, Map<string, number>>()
  for (const id of datedFixedCost.keys()) actualDaysForDated.set(id, new Map())
  const estimatedIds = applyDirectDigitalEstimates(
    groups,
    deliveredById,
    pacingRows,
    new Set(wholeLineFixedCostIds),
    feePctsByVersionId,
    packageOptions,
    datedFixedCost.size > 0 ? actualDaysForDated : undefined,
    deliveryFlags.oneNetMedia,
  )
  const modelledIds = applyModelledProgrammaticSpend(
    modelled,
    deliveredById,
    historyRows ?? pacingRows,
    startDate,
    endDate,
    datedFixedCost.size > 0 ? actualDaysForDated : undefined,
  )
  for (const id of modelledIds) {
    estimatedIds.add(id)
  }

  let overlaySpendIds = new Set<string>()
  if (wholeLineFixedCostIds.length > 0 && facts.length > 0) {
    overlaySpendIds = overlayReportedSpendOnSnapshot(
      deliveredById,
      indexReportedSpendByLineDate(reportedSpendDaysFromDailyFacts(facts)),
      wholeLineFixedCostIds,
      startDate,
      endDate,
    )
  }
  if (datedFixedCost.size > 0) {
    const reportedIndex = indexReportedSpendByLineDate(reportedSpendDaysFromDailyFacts(facts))
    const estimateGroupIds = new Set<string>()
    for (const group of DIRECT_DIGITAL_ESTIMATE_GROUPS) {
      for (const id of groups.get(group)?.keys() ?? []) estimateGroupIds.add(id)
    }
    const modelledPlanIds = new Set(modelled.map((m) => m.plan.id))
    const searchDaily = new Map<string, Map<string, number>>()
    for (const series of search?.lineItems ?? []) {
      const id = cleanPacingLineItemId(series.lineItemId)
      if (!id || !datedFixedCost.has(id)) continue
      searchDaily.set(id, new Map((series.daily ?? []).map((d) => [d.date, d.cost || 0])))
    }
    for (const [id, fromDay] of datedFixedCost) {
      // Before the date: what the line shows when it isn't fixed cost.
      const actualByDate =
        estimateGroupIds.has(id) || modelledPlanIds.has(id)
          ? (actualDaysForDated.get(id) ?? new Map<string, number>())
          : searchDaily.get(id) ?? platformSpendByDate(pacingRows, id)
      const merged = mergedSpendInWindow({
        actualByDate,
        reportedByDate: reportedIndex.get(id),
        fromDay,
        startDate,
        endDate,
      })
      const cur = deliveredById.get(id) ?? emptyMetrics()
      cur.spendToDate = merged.spend
      deliveredById.set(id, cur)
      if (merged.reportedDays > 0 && merged.spend > 0) {
        overlaySpendIds.add(id)
        estimatedIds.delete(id)
      }
    }
  }

  const factIds = new Set(
    [...deliveredById.entries()]
      .filter(([, metrics]) => hasDeliveryFactActivity(metrics))
      .map(([id]) => id),
  )

  const channelOrder = [
    "social_meta",
    "social_tiktok",
    "social_reddit",
    "social_pinterest",
    "programmatic_display",
    "programmatic_video",
    "programmatic_ooh",
    "digital_display",
    "digital_video",
    "digital_audio",
    "bvod",
    "search",
    "plan_only",
  ]

  const asOf = getMelbourneTodayISO()
  const channels: DeliveryChannelGroup[] = []
  const assumedLines: DeliveryLineSnapshot[] = []
  const assumedExpectedLines: AssumedExpectedLine[] = []
  const pushAssumed = (plan: PlanLineMeta, feePct: number, spend: number) => {
    assumedLines.push(assumedSnapshotLine(plan, spend))
    const expected = expectedLineFromPlan(plan, feePct)
    if (expected) assumedExpectedLines.push(expected)
  }
  for (const group of channelOrder) {
    const planMap = groups.get(group)
    if (!planMap || planMap.size === 0) continue
    if (group === "search" && !includeSearch) continue
    let lines = buildLines(
      planMap,
      deliveredById,
      factIds,
      overlaySpendIds,
      estimatedIds,
      asOf,
      feePctsByVersionId,
      startDate,
      endDate,
      deliveryFlags.oneNetMedia,
    )
    if (DIRECT_DIGITAL_ESTIMATE_GROUPS.has(group)) {
      const kept: DeliveryLineSnapshot[] = []
      for (const line of lines) {
        const plan = planMap.get(line.lineItemId)
        const metrics = deliveredById.get(line.lineItemId)
        const hasDelivery = planHasDeliveryPresence(
          line.lineItemId,
          metrics,
          estimatedIds,
          overlaySpendIds,
        )
        const feePct = plan ? lineFeePct(plan, feePctsByVersionId) : 0
        if (plan && planCanAssumeSpend(plan, feePct, hasDelivery)) {
          const spend = assumedSpendDollars(plan, feePct, startDate, endDate, asOf)
          pushAssumed(plan, feePct, spend)
          continue
        }
        kept.push(line)
      }
      lines = kept
    }
    if (lines.length === 0) continue
    channels.push({
      group,
      lines,
      totals: sumLines(lines),
    })
  }

  for (const plan of assumedOffline) {
    const feePct = lineFeePct(plan, feePctsByVersionId)
    const metrics = deliveredById.get(plan.id)
    if (!planCanAssumeSpend(plan, feePct, planHasDeliveryPresence(plan.id, metrics, estimatedIds, overlaySpendIds))) {
      continue
    }
    const spend = assumedSpendDollars(plan, feePct, startDate, endDate, asOf)
    pushAssumed(plan, feePct, spend)
  }
  if (assumedLines.length > 0) {
    channels.push({
      group: "assumed_spend",
      lines: assumedLines,
      totals: sumLines(assumedLines),
    })
  }

  const planTotals = sumLines(
    channels.filter((channel) => channel.group !== "assumed_spend").flatMap((c) => c.lines),
  )
  const includesEstimatedSpend = channels.some((channel) =>
    channel.lines.some((line) => line.spendMode === "estimated" && line.spendToDate > 0),
  )

  return {
    asOf,
    window: { startDate: startDate ?? null, endDate: endDate ?? null },
    mbaNumber: mba,
    versionNumber: versionNumber ?? null,
    channels,
    planTotals,
    ...(fixedCostOverlayFailed ? { fixedCostOverlayFailed: true } : {}),
    ...(includesEstimatedSpend ? { includesEstimatedSpend: true } : {}),
    assumedExpectedLines,
    dailyPacingRows: pacingRows,
    dailySearch: search,
  }
}
