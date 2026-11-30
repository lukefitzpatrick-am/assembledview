import { PACING_STATUS_THRESHOLDS } from "@/lib/pacing/status"
import { roundMoney2 } from "@/lib/money/cents"
import { cpa, cpc, cpm, cpv, ctr, cvr as cvrRate, vtr } from "@/lib/money/rates"
import { localDateISO } from "@/lib/delivery/lineChartWindow"
import { formatMoney } from "@/lib/format/money"
import { formatDateShort } from "@/lib/format/date"
/**
 * Programmatic delivery metric helpers extracted from ProgrammaticDeliveryContainer.
 */
import type { PacingRow as CombinedPacingRow } from "@/lib/snowflake/pacing-service"
import type { Dv360DailyRow } from "@/lib/pacing/dv360/dv360Pacing"
import { mapDeliverableMetric } from "@/lib/pacing/deliverables/mapDeliverableMetric"
import { parseDateNativeSafe } from "@/lib/dates/parseDateNativeSafe"
import type { KPITargetsMap } from "@/lib/kpi/deliveryTargets"
import {
  buildCumulativeTargetCurve,
  buildCumulativeActualSeries,
  evaluateOnTrack,
  type TargetCurveLineItem,
  type TargetCurvePoint,
  type OnTrackStatus,
} from "@/lib/kpi/deliveryTargetCurve"
import {
  clipDateRangeToCampaign,
  filterDailySeriesByRange,
  parseDateOnly,
  type DateRange,
} from "@/lib/dashboard/dateFilter"
import { deliverableLabelForMetricKey } from "@/lib/delivery/deliverableLabel"
import { deriveSpendFromPlanRate } from "@/lib/delivery/deriveSpendFromPlanRate"
import {
  mergeReportedSpendFromDate,
  overlayReportedSpendOnActuals,
} from "@/lib/delivery/programmatic/applyReportedSpend"
import { deliveryFlagsFromClient } from "@/lib/delivery/deliveryFlags"
import { effectiveFixedCostFrom } from "@/lib/mediaplan/fixedCostFrom"
import { burstsWithoutUnitTarget, packageHasNoUnitTarget } from "@/lib/delivery/packageUnitTarget"
import {
  lookupActiveDeliverySource,
  deliverySourceLookupKey,
  PROGRAMMATIC_DELIVERY_SOURCE_SEED,
  type DeliverySourceMapRow,
} from "@/lib/delivery/deliverySourceMap"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"

/** Payload 2dp, half-up through lib/money (C3a). NaN reads as 0, like the old toFixed path. */
const round2 = (n: number): number => {
  const v = n || 0
  return Number.isFinite(v) ? roundMoney2(v) : v
}

export type ProgrammaticLineItem = {
  line_item_id: string
  line_item_name?: string
  buy_type?: string
  platform?: string
  publisher?: string
  bursts?: any[]
  bursts_json?: string | any[]
  total_budget?: number
  goal_deliverable_total?: number
  start_date?: string
  end_date?: string
  deliverySourceMap?: DeliverySourceMapRow
  [key: string]: any
}

type PacingSeriesPoint = {
  date: string
  actualSpend: number
  actualDeliverable: number
}

export type ProgrammaticPacingResult = {
  asAtDate: string | null
  spend: {
    actualToDate: number
    expectedToDate: number
    delta: number
    pacingPct: number
    goalTotal: number
  }
  deliverable?: {
    actualToDate: number
    expectedToDate: number
    delta: number
    pacingPct: number
    goalTotal: number
  }
  series: PacingSeriesPoint[]
}

export type ProgrammaticLineItemMetrics = {
  lineItem: ProgrammaticLineItem
  pacing: ProgrammaticPacingResult
  bursts: any[]
  window: { startISO?: string; endISO?: string; startDate: Date | null; endDate: Date | null }
  actualsDaily: Array<{
    date: string
    spend: number
    impressions: number
    clicks: number
    conversions: number
    videoViews: number
    deliverable_value: number
  }>
  matchedRows: Dv360DailyRow[]
  /**
   * Impressions and clicks across the line's whole delivery (every row
   * fetched for the campaign), whatever the date filter. Decides "No
   * impression tracking" the same way as Direct Booked Digital (REP-5).
   */
  wholeDelivery: { impressions: number; clicks: number }
  booked: { spend: number; deliverables: number }
  delivered: { spend: number; deliverables: number }
  shouldToDate: { spend: number; deliverables: number }
  deliverableKey: "impressions" | "clicks" | "conversions" | "videoViews"
  targetMetric: "clicks" | "views" | null
  targetCurve: TargetCurvePoint[]
  cumulativeActual: Array<{ date: string; actual: number }>
  onTrackStatus: OnTrackStatus
  spendModelledFromPlanRate: boolean
  spendFromFixedCostReport: boolean
}
function cleanId(v: any) {
  const s = String(v ?? "").trim()
  if (!s) return null
  const lower = s.toLowerCase()
  if (lower === "undefined" || lower === "null") return null
  return lower
}

export function extractProgrammaticLineItemId(item: ProgrammaticLineItem): string | null {
  const id = item.line_item_id ?? item.lineItemId ?? item.LINE_ITEM_ID
  return cleanId(id)
}

/** Programmatic line items with an active delivery_source_map row. Unmapped platforms stay excluded. */
export function normalizeProgrammaticLineItems(
  items: unknown[] | undefined,
  sourceMap: readonly DeliverySourceMapRow[] = PROGRAMMATIC_DELIVERY_SOURCE_SEED,
): ProgrammaticLineItem[] {
  const arr = Array.isArray(items) ? items : []
  return arr.flatMap((item) => {
    const typed = item as ProgrammaticLineItem
    const key = deliverySourceLookupKey(typed.publisher, typed.platform)
    const mapRow = lookupActiveDeliverySource(key, sourceMap, "prog_")
    if (!mapRow) return []
    const id = extractProgrammaticLineItemId(typed)
    if (!id) return []
    return [
      {
        ...typed,
        line_item_id: id,
        bursts: parseBursts(typed.bursts ?? typed.bursts_json),
        deliverySourceMap: mapRow,
      },
    ]
  })
}

function startOfDay(date: Date) {
  const d = new Date(date)
  d.setHours(0, 0, 0, 0)
  return d
}

/**
 * Local calendar day as YYYY-MM-DD. Not `toISOString`: that is UTC, and in an
 * Australian browser it moves local midnight back to the previous day.
 */
function toISO(date: Date) {
  return localDateISO(startOfDay(date))
}

function eachDay(start: Date, end: Date): string[] {
  const dates: string[] = []
  const cursor = startOfDay(start)
  const endDate = startOfDay(end)
  while (cursor <= endDate) {
    dates.push(toISO(cursor))
    cursor.setDate(cursor.getDate() + 1)
  }
  return dates
}

/** ISO dates from campaign start through end (inclusive). */
export function buildProgrammaticCampaignDateRange(campaignStart: string, campaignEnd: string): string[] {
  const cs = parseDateNativeSafe(campaignStart)
  const ce = parseDateNativeSafe(campaignEnd)
  if (!cs || !ce) return []
  return eachDay(cs, ce)
}

function inclusiveDays(start: Date, end: Date): number {
  const msPerDay = 1000 * 60 * 60 * 24
  const diff = end.getTime() - start.getTime()
  if (diff < 0) return 0
  return Math.floor(diff / msPerDay) + 1
}

function parseCurrency(value: unknown): number {
  if (value === null || value === undefined) return 0
  if (typeof value === "number") return Number.isFinite(value) ? value : 0
  if (typeof value === "string") {
    const cleaned = value.replace(/[^0-9.-]/g, "")
    const parsed = Number.parseFloat(cleaned)
    return Number.isFinite(parsed) ? parsed : 0
  }
  return 0
}

function parseBursts(raw: ProgrammaticLineItem["bursts"] | ProgrammaticLineItem["bursts_json"]): any[] {
  if (!raw) return []
  if (Array.isArray(raw)) return raw.map((b) => normalizeBurst(b as Record<string, any>))
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed)
        ? parsed.map((b) => normalizeBurst(b as Record<string, any>))
        : []
    } catch {
      return []
    }
  }
  return []
}

/** Programmatic bursts in the shape the dashboard derives modelled spend from. */
export function parseProgrammaticBursts(raw: unknown): any[] {
  return parseBursts(raw as ProgrammaticLineItem["bursts_json"])
}

/**
 * Modelled delivered spend per day for a programmatic line whose
 * delivery_source_map row has derive_spend_from_plan (Quantcast, Twitch on
 * CM360). The campaign dashboard and the report deck snapshot both call this
 * (REP-1), so the two show the same dollars. `days` must be one row per date.
 * Spend is capped across every day passed, so pass days from the line start.
 */
export function modelledProgrammaticSpendByDate(input: {
  lineItemId: string
  buyType: string | null | undefined
  bursts: ReadonlyArray<Record<string, unknown> | null | undefined>
  days: ReadonlyArray<{ date: string; impressions: number; clicks: number; conversions: number }>
}): Map<string, number> {
  const derived = deriveSpendFromPlanRate({
    lineItemId: input.lineItemId,
    buyType: input.buyType,
    bursts: input.bursts,
    days: input.days.map((d) => ({
      date: d.date,
      impressions: d.impressions,
      clicks: d.clicks,
      results: d.conversions,
    })),
  })
  for (const warning of derived.warnings) {
    console.warn(warning)
  }
  return new Map(derived.days.map((d) => [d.date, d.derivedSpend]))
}

function optionalCurrency(value: unknown): number | undefined {
  if (value === null || value === undefined || value === "") return undefined
  return parseCurrency(value)
}

function normalizeBurst(raw: Record<string, any>) {
  const startDate = raw.start_date || raw.startDate || raw.start || raw.beginDate || raw.begin_date || ""
  const endDate = raw.end_date || raw.endDate || raw.end || raw.stopDate || raw.stop_date || ""

  const budgetNumber = parseCurrency(
    raw.budget_number ?? raw.budget ?? raw.media_investment ?? raw.mediaInvestment ?? raw.buy_amount_number ?? raw.buyAmount
  )
  const calculatedValueNumber = parseCurrency(
    raw.calculated_value_number ?? raw.calculatedValue ?? raw.deliverables ?? raw.deliverable ?? raw.conversions
  )
  const mediaAmount = optionalCurrency(raw.media_amount ?? raw.mediaAmount)
  const buyAmount = optionalCurrency(raw.buyAmount ?? raw.buy_amount)

  return {
    start_date: startDate,
    end_date: endDate,
    startDate,
    endDate,
    media_investment: Number.isFinite(budgetNumber) ? budgetNumber : 0,
    deliverables: Number.isFinite(calculatedValueNumber) ? calculatedValueNumber : 0,
    budget_number: Number.isFinite(budgetNumber) ? budgetNumber : 0,
    calculated_value_number: Number.isFinite(calculatedValueNumber) ? calculatedValueNumber : 0,
    ...(mediaAmount !== undefined ? { media_amount: mediaAmount, mediaAmount } : {}),
    ...(buyAmount !== undefined ? { buyAmount } : {}),
  }
}

function getLineItemWindow(bursts: any[], fallbackStart?: string, fallbackEnd?: string) {
  const starts: Date[] = []
  const ends: Date[] = []

  bursts.forEach((burst) => {
    const s = parseDateNativeSafe(burst.start_date)
    const e = parseDateNativeSafe(burst.end_date)
    if (s) starts.push(s)
    if (e) ends.push(e)
  })

  const fallbackStartDate = parseDateNativeSafe(fallbackStart ?? undefined)
  const fallbackEndDate = parseDateNativeSafe(fallbackEnd ?? undefined)

  const startDate = starts.length ? new Date(Math.min(...starts.map((d) => d.getTime()))) : fallbackStartDate
  const endDate = ends.length ? new Date(Math.max(...ends.map((d) => d.getTime()))) : fallbackEndDate

  return {
    startDate: startDate ?? null,
    endDate: endDate ?? null,
    startISO: startDate ? toISO(startDate) : undefined,
    endISO: endDate ? toISO(endDate) : undefined,
  }
}

function computeShouldToDateFromBursts(bursts: any[], asAtISO: string, kind: "spend" | "deliverables") {
  const asAtDate = parseDateNativeSafe(asAtISO)
  if (!asAtDate) return 0

  return bursts.reduce((sum, burst) => {
    const burstStart = parseDateNativeSafe(burst.start_date)
    const burstEnd = parseDateNativeSafe(burst.end_date)
    if (!burstStart || !burstEnd) return sum

    const total = kind === "spend" ? burst.budget_number ?? burst.media_investment ?? 0 : burst.calculated_value_number ?? burst.deliverables ?? 0

    const duration = inclusiveDays(burstStart, burstEnd)
    if (duration <= 0) return sum

    if (asAtDate < burstStart) return sum
    const elapsedEnd = asAtDate > burstEnd ? burstEnd : asAtDate
    const elapsed = inclusiveDays(burstStart, elapsedEnd)
    const should = (total / duration) * elapsed
    return sum + should
  }, 0)
}

function previousCalendarDayISOProg(iso: string): string {
  const d = parseDateNativeSafe(iso)
  if (!d) return iso
  const prev = startOfDay(d)
  prev.setDate(prev.getDate() - 1)
  return toISO(prev)
}

function expectedInWindowFromBurstsProg(
  bursts: any[],
  range: DateRange,
  kind: "spend" | "deliverables",
): number {
  if (!range.start || !range.end) return 0
  const startISO = toISO(startOfDay(range.start))
  const endISO = toISO(startOfDay(range.end))
  const beforeISO = previousCalendarDayISOProg(startISO)
  const cumEnd = computeShouldToDateFromBursts(bursts, endISO, kind)
  const cumBefore = computeShouldToDateFromBursts(bursts, beforeISO, kind)
  return Math.max(0, cumEnd - cumBefore)
}

export function mapCombinedRowToDv360(
  row: CombinedPacingRow,
  acceptedChannels: ReadonlySet<string>,
): Dv360DailyRow {
  const channel = String(row.channel ?? "")
  if (!acceptedChannels.has(channel)) {
    throw new Error(`Unexpected channel for programmatic pacing: ${channel}`)
  }

  return {
    date: row.dateDay,
    lineItem: row.adsetName ?? null,
    insertionOrder: row.campaignName ?? null,
    spend: row.amountSpent ?? 0,
    impressions: row.impressions ?? 0,
    clicks: row.clicks ?? 0,
    conversions: row.results ?? 0,
    videoViews: row.video3sViews ?? 0,
    matchedPostfix: row.lineItemId ? String(row.lineItemId).toLowerCase() : null,
  }
}

function sumBookedFromBursts(bursts: any[]) {
  return bursts.reduce(
    (acc, burst) => ({
      spend: acc.spend + parseCurrency(burst.budget_number ?? burst.media_investment ?? burst.buy_amount_number ?? burst.buyAmount),
      deliverables: acc.deliverables + parseCurrency(burst.calculated_value_number ?? burst.deliverables ?? burst.conversions),
    }),
    { spend: 0, deliverables: 0 }
  )
}

export function summarizeDv360Actuals(
  rows: Array<{ spend: number; impressions: number; clicks: number; conversions: number; videoViews: number }>
) {
  const totals = rows.reduce(
    (acc, row) => ({
      spend: acc.spend + (row.spend ?? 0),
      impressions: acc.impressions + (row.impressions ?? 0),
      clicks: acc.clicks + (row.clicks ?? 0),
      conversions: acc.conversions + (row.conversions ?? 0),
      videoViews: acc.videoViews + (row.videoViews ?? 0),
    }),
    { spend: 0, impressions: 0, clicks: 0, conversions: 0, videoViews: 0 }
  )

  const cpmValue = cpm(totals.spend, totals.impressions)
  const ctrValue = ctr(totals.clicks, totals.impressions)
  // Percentage points. Conversions / clicks, the same rate as the KPI review.
  const cvrDecimal = cvrRate(totals.conversions, totals.clicks)
  const cvr = cvrDecimal == null ? null : cvrDecimal * 100
  const cpcValue = cpc(totals.spend, totals.clicks)
  const cpaValue = cpa(totals.spend, totals.conversions)
  const cpvValue = cpv(totals.spend, totals.videoViews)
  const viewRate = vtr(totals.videoViews, totals.impressions)

  return { ...totals, cpm: cpmValue, ctr: ctrValue, cvr, cpc: cpcValue, cpa: cpaValue, cpv: cpvValue, viewRate }
}

function formatCurrency(value: number | undefined) {
  return formatMoney(value ?? 0)
}

function formatCurrency2dp(value: number | undefined) {
  return formatMoney(value ?? 0)
}

function formatNumber(value: number | undefined) {
  return (value ?? 0).toLocaleString("en-AU")
}

function formatWholeNumber(value: number | undefined) {
  return Math.round(value ?? 0).toLocaleString("en-AU")
}

function formatDateAU(dateString: string | undefined) {
  return formatDateShort(dateString)
}

function formatChartDateLabel(iso: string | undefined) {
  if (!iso) return "—"
  const d = new Date(`${iso}T00:00:00`)
  if (Number.isNaN(d.getTime())) return iso
  return new Intl.DateTimeFormat("en-AU", { month: "short", day: "numeric" }).format(d)
}

function formatPercent(value: number) {
  const num = Number(value)
  if (Number.isNaN(num)) return "0.00%"
  return `${num.toFixed(2)}%`
}

function buildCumulativeSeries(dates: string[], actualsDaily: ProgrammaticLineItemMetrics["actualsDaily"]) {
  const map = new Map<string, (typeof actualsDaily)[number]>()
  actualsDaily.forEach((day) => map.set(day.date, day))

  return dates.map((date) => {
    const day = map.get(date)
    return {
      date,
      actualSpend: round2(day?.spend ?? 0),
      actualDeliverable: round2(day?.deliverable_value ?? 0),
    }
  })
}

function deriveDeliverableKey(
  buyType?: string | null,
  platform?: string | null,
  mediaType?: "progdisplay" | "progvideo" | "progooh",
): ProgrammaticLineItemMetrics["deliverableKey"] {
  // CPM OOH booked units are impressions; RESULTS stays plays for the KPI band.
  if (mediaType === "progooh") return "impressions"
  const metric = mapDeliverableMetric({ channel: "programmatic", buyType, platform })
  switch (metric) {
    case "VIDEO_3S_VIEWS":
      return "videoViews"
    case "RESULTS":
      return "conversions"
    case "CLICKS":
      return "clicks"
    case "IMPRESSIONS":
    default:
      return "impressions"
  }
}

function targetMetricForProgrammaticDeliverable(
  deliverableKey: ProgrammaticLineItemMetrics["deliverableKey"] | "deliverable_value" | null,
): "clicks" | "views" | null {
  switch (deliverableKey) {
    case "clicks":
      return "clicks"
    case "videoViews":
      return "views"
    default:
      return null
  }
}

export function buildProgrammaticTargetCurveLineItem(
  item: ProgrammaticLineItem,
  bursts: any[],
  mediaType: "progdisplay" | "progvideo" | "progooh",
  /** B23fix P14: a package line with `expert_package_quantity` on has no target curve. */
  noUnitTarget = false,
): TargetCurveLineItem | null {
  if (noUnitTarget) return null
  const publisher = String(
    (item as any)?.platform ??
      (item as any)?.site ??
      (item as any)?.publisher ??
      "",
  )
    .trim()
    .toLowerCase()
  const bidStrategy = String(
    (item as any)?.bid_strategy ??
      (item as any)?.bidStrategy ??
      (item as any)?.buy_type ??
      "",
  )
    .trim()
    .toLowerCase()
  const buyType = String((item as any)?.buy_type ?? "").trim().toLowerCase()

  const explicitDeliverables =
    Number(
      (item as any)?.goal_deliverable_total ??
        (item as any)?.deliverables_total ??
        0,
    ) || 0
  const burstDeliverables = bursts.reduce(
    (sum: number, b: any) =>
      sum +
      (Number(b?.deliverables ?? b?.deliverablesAmount ?? 0) || 0),
    0,
  )
  const deliverables = explicitDeliverables > 0 ? explicitDeliverables : burstDeliverables
  if (deliverables <= 0) return null

  let earliestStartISO: string | null = null
  let latestEndISO: string | null = null
  for (const b of bursts) {
    const start = b?.startISO ?? b?.start ?? b?.startDate ?? b?.start_date ?? null
    const end = b?.endISO ?? b?.end ?? b?.endDate ?? b?.end_date ?? null
    if (start && (!earliestStartISO || start < earliestStartISO)) earliestStartISO = start
    if (end && (!latestEndISO || end > latestEndISO)) latestEndISO = end
  }

  return {
    mediaType,
    publisher,
    bidStrategy,
    buyType,
    deliverables,
    earliestStartISO,
    latestEndISO,
  }
}

export function buildProgrammaticLineItemMetrics(
  items: ProgrammaticLineItem[],
  apiRows: Dv360DailyRow[],
  campaignDateRange: string[],
  pacingAsAtISO: string,
  mediaType: "progdisplay" | "progvideo" | "progooh",
  kpiTargets: KPITargetsMap | undefined,
  campaignWindow: { startISO: string; endISO: string },
  fallbackStart?: string,
  fallbackEnd?: string,
  urlFilter?: DateRange,
  reportedSpendByLineDate?: Map<string, Map<string, number>>,
  options?: { fixedCostFromDate?: boolean; packageNoUnitTarget?: boolean },
): ProgrammaticLineItemMetrics[] {
  // B23 FC2: unset reads the browser switch snapshot (off on the server).
  const fixedCostFromOn = options?.fixedCostFromDate ?? deliveryFlagsFromClient().fixedCostFromDate
  // B23fix P14: a package line has no deliverable goal (switch off: unchanged).
  const packageOptions = {
    packageNoUnitTarget: options?.packageNoUnitTarget ?? deliveryFlagsFromClient().packageNoUnitTarget,
  }
  return items.map((item) => {
    const bursts = item.bursts ?? parseBursts(item.bursts_json)
    const window = getLineItemWindow(bursts, fallbackStart, fallbackEnd)
    const targetId = extractProgrammaticLineItemId(item)

    const matched = apiRows.filter((row) => {
      if (!targetId) return false
      return row.matchedPostfix === targetId
    })

    const dateRange =
      campaignDateRange.length > 0
        ? campaignDateRange
        : window.startDate && window.endDate
          ? eachDay(window.startDate, window.endDate)
          : Array.from(new Set(matched.map((m) => m.date))).sort()

    const groupedByDate = new Map<
      string,
      { spend: number; impressions: number; clicks: number; conversions: number; videoViews: number }
    >()
    matched.forEach((row) => {
      const existing =
        groupedByDate.get(row.date) ?? { spend: 0, impressions: 0, clicks: 0, conversions: 0, videoViews: 0 }
      groupedByDate.set(row.date, {
        spend: existing.spend + (row.spend ?? 0),
        impressions: existing.impressions + (row.impressions ?? 0),
        clicks: existing.clicks + (row.clicks ?? 0),
        conversions: existing.conversions + (row.conversions ?? 0),
        videoViews: existing.videoViews + (row.videoViews ?? 0),
      })
    })

    const deliverableKey = deriveDeliverableKey(item.buy_type, item.platform, mediaType)

    const actualsDaily = dateRange.map((date) => {
      const day =
        groupedByDate.get(date) ?? { spend: 0, impressions: 0, clicks: 0, conversions: 0, videoViews: 0 }
      const deliverable_value =
        deliverableKey === "impressions"
          ? day.impressions
          : deliverableKey === "clicks"
            ? day.clicks
            : deliverableKey === "videoViews"
              ? day.videoViews
              : day.conversions
      return {
        date,
        spend: day.spend,
        impressions: day.impressions,
        clicks: day.clicks,
        conversions: day.conversions,
        videoViews: day.videoViews,
        deliverable_value,
      }
    })

    const isFixedCostMedia = item.fixedCostMedia === true || item.fixed_cost_media === true
    // C-171 (Luke, 29 Nov 2026): with P14 on, a package line (card or expert grid)
    // has no unit target, so spend is not modelled per delivery.
    let spendModelledFromPlanRate =
      item.deliverySourceMap?.derive_spend_from_plan === true &&
      !packageHasNoUnitTarget(item.buy_type, packageOptions)
    let spendFromFixedCostReport = false
    const fixedCostFrom = effectiveFixedCostFrom(item as Record<string, unknown>, fixedCostFromOn)
    if (isFixedCostMedia && fixedCostFrom) {
      // B23: actual (or modelled) before the date, reported from it.
      if (spendModelledFromPlanRate) {
        const spendByDate = modelledProgrammaticSpendByDate({
          lineItemId: targetId ?? String(item.line_item_id ?? ""),
          buyType: item.buy_type,
          bursts,
          days: actualsDaily,
        })
        for (const day of actualsDaily) {
          day.spend = spendByDate.get(day.date) ?? 0
        }
      }
      mergeReportedSpendFromDate(actualsDaily, reportedSpendByLineDate?.get(targetId ?? ""), fixedCostFrom)
      spendFromFixedCostReport = true
      spendModelledFromPlanRate = false
    } else if (isFixedCostMedia) {
      overlayReportedSpendOnActuals(
        actualsDaily,
        reportedSpendByLineDate?.get(targetId ?? ""),
      )
      spendFromFixedCostReport = true
      spendModelledFromPlanRate = false
    } else if (spendModelledFromPlanRate) {
      const spendByDate = modelledProgrammaticSpendByDate({
        lineItemId: targetId ?? String(item.line_item_id ?? ""),
        buyType: item.buy_type,
        bursts,
        days: actualsDaily,
      })
      for (const day of actualsDaily) {
        day.spend = spendByDate.get(day.date) ?? 0
      }
    }

    const asAtDate = pacingAsAtISO

    const clipCampaignStart = fallbackStart ?? campaignWindow.startISO
    const clipCampaignEnd = fallbackEnd ?? campaignWindow.endISO
    const clippedFilter = clipDateRangeToCampaign(
      urlFilter ?? { start: null, end: null },
      clipCampaignStart,
      clipCampaignEnd,
    )
    const urlWindowActive = Boolean(urlFilter?.start && urlFilter?.end)

    const filteredActualsDaily = urlWindowActive
      ? clippedFilter
        ? filterDailySeriesByRange(actualsDaily, clippedFilter)
        : []
      : actualsDaily

    const seriesDates =
      filteredActualsDaily.length > 0
        ? [...new Set(filteredActualsDaily.map((d) => d.date))].sort()
        : urlWindowActive
          ? []
          : dateRange

    const deliveredTotals = urlWindowActive
      ? filteredActualsDaily.reduce(
          (acc, day) => ({
            spend: acc.spend + day.spend,
            deliverables: acc.deliverables + day.deliverable_value,
          }),
          { spend: 0, deliverables: 0 },
        )
      : actualsDaily.reduce(
          (acc, day) => {
            if (asAtDate && day.date > asAtDate) return acc
            return {
              spend: acc.spend + day.spend,
              deliverables: acc.deliverables + day.deliverable_value,
            }
          },
          { spend: 0, deliverables: 0 },
        )

    const hasSchedule = (bursts ?? []).length > 0
    const fallbackBurst: any[] =
      !hasSchedule && window.startISO && window.endISO
        ? [
            {
              start_date: window.startISO,
              end_date: window.endISO,
              media_investment: item.total_budget ?? 0,
              deliverables: item.goal_deliverable_total ?? 0,
              budget_number: item.total_budget ?? 0,
              calculated_value_number: item.goal_deliverable_total ?? 0,
            },
          ]
        : []
    const burstsToUse = burstsWithoutUnitTarget(hasSchedule ? bursts : fallbackBurst, item.buy_type, packageOptions)

    const booked = sumBookedFromBursts(burstsToUse ?? [])
    const shouldSpend =
      urlWindowActive && clippedFilter
        ? expectedInWindowFromBurstsProg(burstsToUse ?? [], clippedFilter, "spend")
        : urlWindowActive && !clippedFilter
          ? 0
          : computeShouldToDateFromBursts(burstsToUse ?? [], asAtDate, "spend")
    const shouldDeliverables =
      urlWindowActive && clippedFilter
        ? expectedInWindowFromBurstsProg(burstsToUse ?? [], clippedFilter, "deliverables")
        : urlWindowActive && !clippedFilter
          ? 0
          : computeShouldToDateFromBursts(burstsToUse ?? [], asAtDate, "deliverables")

    const pacing: ProgrammaticPacingResult = {
      asAtDate,
      spend: {
        actualToDate: round2(deliveredTotals.spend),
        expectedToDate: round2(shouldSpend),
        delta: round2(deliveredTotals.spend - shouldSpend),
        pacingPct: round2(shouldSpend > 0 ? (deliveredTotals.spend / shouldSpend) * 100 : 0),
        goalTotal: round2(booked.spend),
      },
      series: buildCumulativeSeries(
        urlWindowActive ? seriesDates : dateRange,
        urlWindowActive ? filteredActualsDaily : actualsDaily,
      ),
    }

    pacing.deliverable = {
      actualToDate: round2(deliveredTotals.deliverables),
      expectedToDate: round2(shouldDeliverables),
      delta: round2(deliveredTotals.deliverables - shouldDeliverables),
      pacingPct: round2(
        shouldDeliverables > 0 ? (deliveredTotals.deliverables / shouldDeliverables) * 100 : 0,
      ),
      goalTotal: round2(booked.deliverables),
    }

    const targetMetric = targetMetricForProgrammaticDeliverable(deliverableKey)
    let targetCurve: TargetCurvePoint[] = []
    let cumulativeActual: Array<{ date: string; actual: number }> = []
    let onTrackStatus: OnTrackStatus = "no-data"

    if (
      targetMetric &&
      kpiTargets &&
      kpiTargets.size > 0 &&
      campaignWindow.startISO &&
      campaignWindow.endISO
    ) {
      const tcli = buildProgrammaticTargetCurveLineItem(
        item,
        burstsToUse ?? [],
        mediaType,
        packageHasNoUnitTarget(item.buy_type, packageOptions),
      )
      if (tcli) {
        targetCurve = buildCumulativeTargetCurve({
          campaignStartISO: campaignWindow.startISO,
          campaignEndISO: campaignWindow.endISO,
          lineItems: [tcli],
          kpiTargets,
          metric: targetMetric,
          tolerance: PACING_STATUS_THRESHOLDS.targetBandTolerance,
        })
        if (clippedFilter?.start && clippedFilter?.end && targetCurve.length) {
          const rs = clippedFilter.start
          const re = clippedFilter.end
          targetCurve = targetCurve.filter((p) => {
            const d = parseDateOnly(p.date)
            if (!d) return true
            return d >= rs && d <= re
          })
        }
        if (targetCurve.length) {
          const dailyByDate = new Map<string, number>()
          const rowsForCumulative = urlWindowActive ? filteredActualsDaily : actualsDaily
          for (const row of rowsForCumulative) {
            const dateKey = String((row as any).date ?? (row as any).day ?? "")
            if (!dateKey) continue
            const value =
              deliverableKey === "clicks"
                ? (row as any).clicks ?? 0
                : deliverableKey === "videoViews"
                  ? (row as any).videoViews ?? 0
                  : (row as any).deliverable_value ?? 0
            const prev = dailyByDate.get(dateKey) ?? 0
            dailyByDate.set(dateKey, prev + (Number(value) || 0))
          }
          cumulativeActual = buildCumulativeActualSeries(
            targetCurve.map((p) => p.date),
            dailyByDate,
          )
          const cumActualByDate = new Map(
            cumulativeActual.map((r) => [r.date, r.actual]),
          )
          const asAt = pacing.asAtDate ?? getMelbourneTodayISO()
          onTrackStatus = evaluateOnTrack(targetCurve, cumActualByDate, asAt)
        }
      }
    }

    return {
      lineItem: item,
      pacing,
      bursts: burstsToUse ?? [],
      window,
      actualsDaily: urlWindowActive ? filteredActualsDaily : actualsDaily,
      matchedRows: matched,
      wholeDelivery: {
        impressions: matched.reduce((sum, row) => sum + (row.impressions ?? 0), 0),
        clicks: matched.reduce((sum, row) => sum + (row.clicks ?? 0), 0),
      },
      booked,
      delivered: {
        spend: round2(deliveredTotals.spend),
        deliverables: round2(deliveredTotals.deliverables),
      },
      shouldToDate: {
        spend: round2(shouldSpend),
        deliverables: round2(shouldDeliverables),
      },
      deliverableKey,
      targetMetric,
      targetCurve,
      cumulativeActual,
      onTrackStatus,
      spendModelledFromPlanRate,
      spendFromFixedCostReport,
    }
  })
}

export function getProgrammaticDeliverableLabel(key: ProgrammaticLineItemMetrics["deliverableKey"]) {
  return deliverableLabelForMetricKey(key)
}

export function buildProgrammaticAggregatedMetrics(
  lineItemMetrics: ProgrammaticLineItemMetrics[],
  asAtDate: string | undefined,
  campaignStartISO: string,
  campaignEndISO: string,
  filterRange?: DateRange,
): ProgrammaticPacingResult {
  const cs = parseDateNativeSafe(campaignStartISO)
  const ce = parseDateNativeSafe(campaignEndISO)
  if (!cs || !ce) {
    return {
      asAtDate: asAtDate ?? null,
      spend: { actualToDate: 0, expectedToDate: 0, delta: 0, pacingPct: 0, goalTotal: 0 },
      deliverable: { actualToDate: 0, expectedToDate: 0, delta: 0, pacingPct: 0, goalTotal: 0 },
      series: [],
    }
  }

  let rangeStart = cs
  let rangeEnd = ce
  if (filterRange?.start && filterRange?.end) {
    const fs = startOfDay(filterRange.start)
    const fe = startOfDay(filterRange.end)
    rangeStart = new Date(Math.max(cs.getTime(), fs.getTime()))
    rangeEnd = new Date(Math.min(ce.getTime(), fe.getTime()))
  }
  if (rangeEnd < rangeStart) {
    return {
      asAtDate: asAtDate ?? null,
      spend: { actualToDate: 0, expectedToDate: 0, delta: 0, pacingPct: 0, goalTotal: 0 },
      deliverable: { actualToDate: 0, expectedToDate: 0, delta: 0, pacingPct: 0, goalTotal: 0 },
      series: [],
    }
  }

  const dateRange = eachDay(rangeStart, rangeEnd)

  const actualMap = new Map<
    string,
    { spend: number; deliverable: number }
  >()
  lineItemMetrics.forEach((metric) => {
    metric.actualsDaily.forEach((day) => {
      const existing = actualMap.get(day.date) ?? { spend: 0, deliverable: 0 }
      actualMap.set(day.date, {
        spend: existing.spend + (day.spend ?? 0),
        deliverable: existing.deliverable + (day.deliverable_value ?? 0),
      })
    })
  })

  const aggregateActuals = dateRange.map((date) => {
    const values = actualMap.get(date) ?? { spend: 0, deliverable: 0 }
    return {
      date,
      spend: round2(values.spend),
      impressions: 0,
      clicks: 0,
      conversions: round2(values.deliverable),
      videoViews: 0,
      deliverable_value: round2(values.deliverable),
    }
  })

  const asAt = asAtDate ?? null
  const deliveredTotals = aggregateActuals.reduce(
    (acc, day) => {
      if (asAt && day.date > asAt) return acc
      return {
        spend: acc.spend + (day.spend ?? 0),
        deliverables: acc.deliverables + (day.deliverable_value ?? 0),
      }
    },
    { spend: 0, deliverables: 0 },
  )

  const bookedTotals = {
    spend: round2(
      lineItemMetrics.reduce((s, m) => s + (m.booked?.spend ?? 0), 0)
    ),
    deliverables: round2(
      lineItemMetrics.reduce((s, m) => s + (m.booked?.deliverables ?? 0), 0)
    ),
  }

  const shouldAt = asAt ?? campaignEndISO
  const windowRange: DateRange =
    filterRange?.start && filterRange?.end ? { start: rangeStart, end: rangeEnd } : { start: null, end: null }

  const shouldSpend = round2(
    windowRange.start && windowRange.end
      ? lineItemMetrics.reduce(
          (sum, m) => sum + expectedInWindowFromBurstsProg(m.bursts, windowRange, "spend"),
          0,
        )
      : lineItemMetrics.reduce(
          (sum, m) => sum + computeShouldToDateFromBursts(m.bursts, shouldAt, "spend"),
          0,
        ),
  )
  const shouldDeliverables = round2(
    windowRange.start && windowRange.end
      ? lineItemMetrics.reduce(
          (sum, m) => sum + expectedInWindowFromBurstsProg(m.bursts, windowRange, "deliverables"),
          0,
        )
      : lineItemMetrics.reduce(
          (sum, m) =>
            sum + computeShouldToDateFromBursts(m.bursts, shouldAt, "deliverables"),
          0,
        ),
  )

  const spendPacing = shouldSpend > 0 ? (deliveredTotals.spend / shouldSpend) * 100 : 0
  const deliverablePacing =
    shouldDeliverables > 0 ? (deliveredTotals.deliverables / shouldDeliverables) * 100 : 0

  return {
    asAtDate: asAt ?? null,
    spend: {
      actualToDate: round2(deliveredTotals.spend),
      expectedToDate: shouldSpend,
      delta: round2(deliveredTotals.spend - shouldSpend),
      pacingPct: round2(spendPacing),
      goalTotal: bookedTotals.spend,
    },
    deliverable: {
      actualToDate: round2(deliveredTotals.deliverables),
      expectedToDate: shouldDeliverables,
      delta: round2(deliveredTotals.deliverables - shouldDeliverables),
      pacingPct: round2(deliverablePacing),
      goalTotal: bookedTotals.deliverables,
    },
    series: buildCumulativeSeries(dateRange, aggregateActuals),
  }
}
