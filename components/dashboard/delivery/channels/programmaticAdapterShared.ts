import { formatMoney } from "@/lib/format/money"
import type { DateRange } from "@/lib/dashboard/dateFilter"
import { clipDateRangeToCampaign, parseDateOnly } from "@/lib/dashboard/dateFilter"
import type { KPITargetsMap } from "@/lib/kpi/deliveryTargets"
import { normaliseRatioTarget } from "@/lib/kpi/normaliseRatioTarget"
import {
  aggregateRatioTargetFromLineItems,
  getLineItemKpiRow,
} from "@/lib/kpi/lineItemKpiTargets"
import { applyKpiBandTargetsFromPlan } from "@/lib/kpi/kpiBandTargets"
import type { CampaignKPI } from "@/lib/kpi/types"
import {
  buildProgrammaticAggregatedMetrics,
  buildProgrammaticCampaignDateRange,
  buildProgrammaticLineItemMetrics,
  buildProgrammaticTargetCurveLineItem,
  extractProgrammaticLineItemId,
  getProgrammaticDeliverableLabel,
  mapCombinedRowToDv360,
  normalizeProgrammaticLineItems,
  summarizeDv360Actuals,
  type ProgrammaticLineItem,
  type ProgrammaticLineItemMetrics,
} from "@/lib/delivery/programmatic/programmaticCompute"
import { snowflakeChannelsForDeliverySource } from "@/lib/delivery/deliverySourceMap"
import type { PacingRow as CombinedPacingRow } from "@/lib/snowflake/pacing-service"
import type { ProgressCardProps } from "../shared/ProgressCard"
import type { KpiTileProps } from "../shared/KpiTile"
import type { LineItemBlockProps } from "../shared/LineItemBlock"
import { channelMediaTypeColour } from "./channelMediaTypeColour"
import type { ChannelKey, ChannelSectionData, ConnectionPill } from "./types"
import { aggregateDailyRows } from "./aggregateDaily"
import { lineDatesFromBursts } from "@/lib/delivery/lineChartWindow"
import { PROGRAMMATIC_CHART_SERIES, PROGRAMMATIC_CPV_CHART_SERIES } from "./channelChartSeries"
import { deliveryLineItemDisplayName } from "@/lib/delivery/lineItemDisplayName"
import { aggregateDeliverableLabel } from "@/lib/delivery/deliverableLabel"
import { CLIENT_REPORTED_SPEND_LABEL } from "@/components/dashboard/delivery/shared/clientLineLabels"
import { groupPacingRowsByPlacement } from "./directDigitalAdapterShared"
import { parseBurstsToNormalised } from "@/lib/pacing/burst/parseBursts"
import {
  netSpendBasisForLine,
  pacingAsAtISO,
  paceVsExpected,
  resolvePacingWindow,
} from "@/lib/pacing/expectedForWindow"
import { paceProgressCard } from "../shared/paceProgressCard"
import { deliveryFlagsFromClient } from "@/lib/delivery/deliveryFlags"
import { packageHasNoUnitTarget } from "@/lib/delivery/packageUnitTarget"
import {
  computeLinePace,
  countsTowardsCpm,
  linesByDeliverableUnit,
  sumLinePaces,
  untrackedLineNote,
  untrackedNote,
  type ChannelPacingInputs,
} from "./linePace"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"

const FEE_MEDIA_TYPE: Record<"programmatic-display" | "programmatic-video" | "programmatic-ooh", string> = {
  "programmatic-display": "progDisplay",
  "programmatic-video": "progVideo",
  "programmatic-ooh": "progOoh",
}

const MODELLED_SPEND_LABEL = "Delivered spend (modelled from plan rate)"
const MODELLED_SPEND_TOOLTIP =
  "Rate = planned media ÷ planned deliverables. Capped at the planned total."
const FIXED_COST_SPEND_LABEL = CLIENT_REPORTED_SPEND_LABEL


function formatCurrency2dp(value: number | undefined) {
  return formatMoney(value ?? 0)
}

function formatWholeNumber(value: number | undefined) {
  return Math.round(value ?? 0).toLocaleString("en-AU")
}

function fmtPct(x: number): string {
  return `${x.toFixed(2)}%`
}

function tileMoney(value: number | null): string | null {
  return value == null ? null : formatCurrency2dp(value)
}

function tilePct(value: number | null): string | null {
  return value == null ? null : fmtPct(value)
}

const DV360_PLATFORMS = new Set(["dv360", "youtube - dv360", "youtube-dv360"])
const TABOOLA_PLATFORMS = new Set(["taboola", "native - taboola", "native"])

function dspConnectionLabel(items: ProgrammaticLineItem[]): string {
  let hasDv360 = false
  let hasTaboola = false
  for (const item of items) {
    const platform = String(item.platform ?? "")
      .trim()
      .toLowerCase()
    if (DV360_PLATFORMS.has(platform)) hasDv360 = true
    if (TABOOLA_PLATFORMS.has(platform)) hasTaboola = true
  }
  if (hasDv360 && hasTaboola) return "DV360 + Taboola connected"
  if (hasTaboola) return "Taboola connected"
  return "DV360 connected"
}

function cm360PartnerLabel(publisherKey: string): string {
  const key = publisherKey.trim().toLowerCase()
  if (key === "quantcast" || key === "quantcast - direct") return "Quantcast"
  return publisherKey.trim() || "CM360"
}

function partnerFileConnectionLabel(publisherKey: string): string {
  const key = publisherKey.trim().toLowerCase()
  if (key === "channel factory") return "Channel Factory (partner file)"
  if (key === "vistar") return "Vistar (partner file)"
  if (key === "broadsign") return "Broadsign (partner file)"
  const pretty = publisherKey.trim() || "Partner file"
  return `${pretty} (partner file)`
}

function programmaticConnectionPills(items: ProgrammaticLineItem[]): ConnectionPill[] {
  const dspItems = items.filter((item) => item.deliverySourceMap?.delivery_source === "dsp")
  const cm360Items = items.filter((item) => item.deliverySourceMap?.delivery_source === "cm360")
  const partnerFileItems = items.filter(
    (item) => item.deliverySourceMap?.delivery_source === "partner_file",
  )
  const pills: ConnectionPill[] = []
  if (dspItems.length > 0) {
    pills.push({ label: dspConnectionLabel(dspItems), tone: "dv360" })
  }
  const seen = new Set<string>()
  for (const item of cm360Items) {
    const label = `CM360 (${cm360PartnerLabel(item.deliverySourceMap?.publisher_key ?? "")})`
    if (seen.has(label)) continue
    seen.add(label)
    pills.push({ label, tone: "cm360" })
  }
  for (const item of partnerFileItems) {
    const label = partnerFileConnectionLabel(item.deliverySourceMap?.publisher_key ?? "")
    if (seen.has(label)) continue
    seen.add(label)
    pills.push({ label, tone: "partner-file" })
  }
  return pills
}

function isCpvBuyType(item: ProgrammaticLineItem): boolean {
  return String(item.buy_type ?? "").trim().toLowerCase() === "cpv"
}

function lineFamilyFromItem(item: ProgrammaticLineItem): string | undefined {
  const raw = item.line_channel ?? item.media_type ?? item.mediaType
  return typeof raw === "string" && raw.trim() ? raw : undefined
}

function mapCombinedRowsForNormalizedLines(
  combinedRows: CombinedPacingRow[],
  normalized: ProgrammaticLineItem[],
  snowflakeChannel: string,
  lineFamily?: string,
) {
  const byId = new Map<string, ProgrammaticLineItem>()
  for (const item of normalized) {
    const id = extractProgrammaticLineItemId(item)
    if (id) byId.set(id, item)
  }

  return combinedRows.flatMap((row) => {
    const rowId = String(row.lineItemId ?? "").trim().toLowerCase()
    if (!rowId) return []
    const item = byId.get(rowId)
    if (!item) return []
    const source = item.deliverySourceMap?.delivery_source
    if (!source) return []
    const accepted = snowflakeChannelsForDeliverySource(
      source,
      snowflakeChannel,
      lineFamilyFromItem(item) ?? lineFamily,
    )
    const channel = String(row.channel ?? "")
    if (!accepted.has(channel)) return []
    return [mapCombinedRowToDv360(row, accepted)]
  })
}

/** CM360 placement grain from combinedRows — Dv360DailyRow drops entityId. */
function cm360PlacementBreakdown(
  lineItem: ProgrammaticLineItem,
  combinedRows: CombinedPacingRow[],
  snowflakeChannel: "programmatic-display" | "programmatic-video" | "programmatic-ooh",
  knownPlanLineIds: string[],
): LineItemBlockProps["entityBreakdown"] | undefined {
  const source = lineItem.deliverySourceMap?.delivery_source
  if (source !== "cm360") return undefined
  const lineId = extractProgrammaticLineItemId(lineItem)
  if (!lineId) return undefined
  const accepted = snowflakeChannelsForDeliverySource(source, snowflakeChannel)
  const matched = combinedRows.filter((row) => {
    const rowId = String(row.lineItemId ?? "").trim().toLowerCase()
    return rowId === lineId && accepted.has(String(row.channel ?? ""))
  })
  const rows = groupPacingRowsByPlacement(matched)
  if (rows.length === 0) return undefined
  return {
    rows,
    knownPlanLineIds,
    entityNoun: { singular: "placement", plural: "placements" },
    columns: "delivery",
  }
}

function buildProgrammaticKpiTiles(input: {
  kpis: ReturnType<typeof summarizeDv360Actuals>
  accentColour: string
  isVideo: boolean
  isOoh?: boolean
  mbaNumber: string
  kpiVersionNumber: number
  lineItemTargets: Map<string, CampaignKPI> | undefined
  activeItems: ProgrammaticLineItem[]
  lineItem?: ProgrammaticLineItem
  sectionKey: string
  plannedSpendByLineId: Record<string, number>
  isAdmin: boolean
  vtrTracked: boolean
  spendModelled?: boolean
}): KpiTileProps[] {
  const {
    kpis,
    accentColour,
    isVideo,
    isOoh,
    mbaNumber,
    kpiVersionNumber,
    lineItemTargets,
    activeItems,
    lineItem,
    sectionKey,
    plannedSpendByLineId,
    isAdmin,
    vtrTracked,
    spendModelled,
  } = input

  const overlay = (built: KpiTileProps[]) =>
    applyKpiBandTargetsFromPlan(built, {
      key: sectionKey,
      items: lineItem ? [lineItem] : activeItems,
      plannedSpendByLineId,
      impressions: kpis.impressions,
      clicks: kpis.clicks,
      results: kpis.conversions,
      views: kpis.videoViews > 0 ? kpis.videoViews : null,
      spend: Number.isFinite(kpis.spend) ? kpis.spend : null,
      spendModelled,
      vtrTracked,
      lineItemTargets,
      isAdmin,
    })

  const isPerLine = Boolean(lineItem)
  const kpiRow = lineItem
    ? getLineItemKpiRow(lineItemTargets, mbaNumber, kpiVersionNumber, lineItem.line_item_id)
    : undefined

  const ctrRaw = isPerLine
    ? kpiRow?.ctr
    : aggregateRatioTargetFromLineItems(activeItems, lineItemTargets, mbaNumber, kpiVersionNumber, "ctr")
  const vtrRaw = isPerLine
    ? kpiRow?.vtr
    : aggregateRatioTargetFromLineItems(activeItems, lineItemTargets, mbaNumber, kpiVersionNumber, "vtr")

  const ctrTarget = ctrRaw != null && ctrRaw > 0 ? normaliseRatioTarget(ctrRaw) : undefined
  const vtrTarget = vtrRaw != null && vtrRaw > 0 ? normaliseRatioTarget(vtrRaw) : undefined

  const cpmTile: KpiTileProps = {
    label: "CPM",
    value: tileMoney(kpis.cpm),
    emptyHint: "none-recorded",
    accentColour,
  }

  const ctrTile: KpiTileProps = {
    label: "CTR",
    value: kpis.ctr == null ? null : fmtPct(kpis.ctr * 100),
    expected: kpis.ctr != null && ctrTarget !== undefined ? fmtPct(ctrTarget * 100) : undefined,
    progress:
      kpis.ctr != null && ctrTarget !== undefined
        ? Math.max(0, Math.min(1, kpis.ctr / ctrTarget))
        : undefined,
    emptyHint: "none-recorded",
    accentColour,
  }

  if (isOoh) {
    const costPerPlay = kpis.conversions ? kpis.spend / kpis.conversions : null
    return overlay([
      cpmTile,
      {
        label: "Plays",
        value: formatWholeNumber(kpis.conversions),
        emptyHint: "none-recorded",
        accentColour,
      },
      {
        label: "Cost per play",
        value: tileMoney(costPerPlay),
        emptyHint: "none-recorded",
        accentColour,
      },
    ])
  }

  if (isVideo) {
    return overlay([
      cpmTile,
      {
        label: "View rate",
        value: kpis.viewRate == null ? "—" : fmtPct(kpis.viewRate * 100),
        expected: vtrTarget !== undefined ? fmtPct(vtrTarget * 100) : undefined,
        progress:
          kpis.viewRate != null && vtrTarget !== undefined && vtrTarget > 0
            ? Math.max(0, Math.min(1, kpis.viewRate / vtrTarget))
            : undefined,
        caption:
          kpis.viewRate != null && kpis.impressions > 0
            ? `${Math.round(kpis.viewRate * 100)}% of impressions`
            : undefined,
        accentColour,
      },
      {
        label: "CPV",
        value: kpis.cpv == null ? "—" : formatCurrency2dp(kpis.cpv),
        accentColour,
      },
      ctrTile,
    ])
  }

  return overlay([
    cpmTile,
    ctrTile,
    {
      label: "CPC",
      value: tileMoney(kpis.cpc),
      emptyHint: "none-recorded",
      accentColour,
    },
    {
      label: "CPA",
      value: tileMoney(kpis.cpa),
      emptyHint: "not-tracked",
      accentColour,
    },
  ])
}

export function buildProgrammaticChannelSection(input: {
  key: ChannelKey
  title: string
  snowflakeChannel: "programmatic-display" | "programmatic-video" | "programmatic-ooh"
  mediaCurveKey: "progdisplay" | "progvideo" | "progooh"
  curveMetric: "clicks" | "views" | "plays"
  lineFamily?: string
  /** Fee key for netSpendBasisForLine when it differs from the DSP channel's (progBvod, progAudio). */
  feeMediaType?: string
  rawLineItems: unknown[] | undefined
  combinedRows: CombinedPacingRow[]
  campaignStart: string
  campaignEnd: string
  mbaNumber: string
  filterRange: DateRange
  kpiVersionNumber: number
  kpiTargets: KPITargetsMap | undefined
  lineItemTargets: Map<string, CampaignKPI> | undefined
  pacingWindow: {
    asAtISO: string
    campaignStartISO: string
    campaignEndISO: string
  }
  brandColour?: string
  lastSyncedAt: Date | null
  reportedSpendByLineDate?: Map<string, Map<string, number>>
  isAdmin?: boolean
} & ChannelPacingInputs): ChannelSectionData | null {
  const {
    key,
    title,
    snowflakeChannel,
    mediaCurveKey,
    curveMetric,
    lineFamily,
    feeMediaType,
    rawLineItems,
    combinedRows,
    campaignStart,
    campaignEnd,
    mbaNumber,
    filterRange,
    kpiVersionNumber,
    kpiTargets,
    lineItemTargets,
    pacingWindow,
    brandColour,
    lastSyncedAt,
    reportedSpendByLineDate,
    isAdmin = false,
    feePctsByVersionId,
    estimateVersionId,
  } = input

  const normalized = normalizeProgrammaticLineItems(rawLineItems)
  if (!normalized.length) return null
  // B23fix P14: a package line has no unit target (switch off: unchanged).
  const packageOptions = {
    packageNoUnitTarget: input.packageNoUnitTarget ?? deliveryFlagsFromClient().packageNoUnitTarget,
  }

  const dvRows = mapCombinedRowsForNormalizedLines(
    combinedRows,
    normalized,
    snowflakeChannel,
    lineFamily,
  )

  const campaignDateSeries = buildProgrammaticCampaignDateRange(campaignStart, campaignEnd)

  const metrics = buildProgrammaticLineItemMetrics(
    normalized,
    dvRows,
    campaignDateSeries,
    pacingWindow.asAtISO,
    mediaCurveKey,
    kpiTargets,
    {
      startISO: pacingWindow.campaignStartISO,
      endISO: pacingWindow.campaignEndISO,
    },
    campaignStart,
    campaignEnd,
    filterRange,
    reportedSpendByLineDate,
    { packageNoUnitTarget: packageOptions.packageNoUnitTarget },
  )

  const knownPlanLineIds = normalized
    .map((item) => extractProgrammaticLineItemId(item))
    .filter((id): id is string => Boolean(id))

  const aggregatePacing = buildProgrammaticAggregatedMetrics(
    metrics,
    pacingWindow.asAtISO,
    campaignStart,
    campaignEnd,
    filterRange,
  )

  // Pacing compares delivered with what was expected for the selected window
  // (to date = Melbourne yesterday). Charts keep running to today.
  const asAtISO = input.pacingAsAtISO ?? pacingAsAtISO(campaignEnd)
  const window = resolvePacingWindow({
    filterRange,
    campaignStartISO: campaignStart,
    campaignEndISO: campaignEnd,
    asAtISO,
  })
  const toDate = resolvePacingWindow({ campaignStartISO: campaignStart, campaignEndISO: campaignEnd, asAtISO })
  const linePaces = metrics.map((m) => {
    const raw = m.lineItem.bursts_json ?? m.lineItem.bursts
    return computeLinePace({
      rawBursts: parseBurstsToNormalised(raw).length > 0 ? raw : m.bursts,
      daily: m.actualsDaily.map((d) => ({
        date: d.date,
        spend: Number(d.spend ?? 0),
        deliverable: Number(d.deliverable_value ?? 0),
        impressions: Number(d.impressions ?? 0),
        clicks: Number(d.clicks ?? 0),
      })),
      window,
      toDate,
      basis: netSpendBasisForLine(m.lineItem, {
        mediaType: feeMediaType ?? FEE_MEDIA_TYPE[snowflakeChannel],
        feePctsByVersionId,
        fallbackVersionId: estimateVersionId,
      }),
      deliverableIsImpressions: m.deliverableKey === "impressions",
      wholeDelivery: m.wholeDelivery,
      ...(packageHasNoUnitTarget(m.lineItem.buy_type, packageOptions) ? { noUnitTarget: true } : {}),
    })
  })
  const channelPace = sumLinePaces(linePaces)

  const rollupOf = (lines: typeof metrics) =>
    summarizeDv360Actuals(
      lines.flatMap((m) =>
        m.actualsDaily.map((d) => ({
          spend: d.spend,
          impressions: d.impressions,
          clicks: d.clicks,
          conversions: d.conversions,
          videoViews: d.videoViews,
        })),
      ),
    )
  const kpisRollup = rollupOf(metrics)
  // REP-5: CPM leaves out lines with no impression tracking, as Direct Booked Digital does.
  const cpmMetrics = metrics.filter((_, i) => countsTowardsCpm(linePaces[i]!))
  const cpmLeavesLinesOut = cpmMetrics.length < metrics.length
  const cpmRollup = cpmLeavesLinesOut ? rollupOf(cpmMetrics) : kpisRollup

  // Channel chrome uses media-type colour; brandColour stays on chart props only (AVU5-4).
  const mediaTypeColour = channelMediaTypeColour(key)
  const accentColour = mediaTypeColour
  const isVideoChannel = snowflakeChannel === "programmatic-video"
  const isOohChannel = snowflakeChannel === "programmatic-ooh"
  const allSpendModelled =
    metrics.length > 0 && metrics.every((m) => m.spendModelledFromPlanRate)
  const allFixedCostReported =
    metrics.length > 0 && metrics.every((m) => m.spendFromFixedCostReport)
  const someSpendModelled = metrics.some((m) => m.spendModelledFromPlanRate)
  const spendTitle = allSpendModelled
    ? MODELLED_SPEND_LABEL
    : allFixedCostReported
      ? FIXED_COST_SPEND_LABEL
      : isOohChannel
        ? "Delivered spend"
        : "Spend delivery"
  const spendChipLabel = allSpendModelled
    ? MODELLED_SPEND_LABEL
    : allFixedCostReported
      ? FIXED_COST_SPEND_LABEL
      : "Total spend"
  const isCpvSection = normalized.length > 0 && normalized.every(isCpvBuyType)

  // Q99 (coordinator default, pending Luke): with mixed units the average adds
  // clicks to impressions, so it shows a dash; the per-unit cards carry the figures.
  const mixedUnits = new Set(metrics.map((m) => m.deliverableKey)).size > 1
  const avgDeliveryPct = mixedUnits
    ? null
    : paceVsExpected(channelPace.deliverables.delivered, channelPace.deliverables.expected).pct

  const spendChip = {
    label: spendChipLabel,
    value: formatCurrency2dp(channelPace.spend.delivered),
    ...(someSpendModelled && !allSpendModelled
      ? { caption: "includes modelled spend" }
      : {}),
  }
  const rateChip = isCpvSection
    ? {
        label: "Avg CPV",
        value:
          kpisRollup.cpv == null ? "—" : formatCurrency2dp(kpisRollup.cpv),
      }
    : {
        label: "Avg CPM",
        value: cpmRollup.cpm == null ? "—" : formatCurrency2dp(cpmRollup.cpm),
      }
  const summaryChips = [
    spendChip,
    { label: "Total impressions", value: formatWholeNumber(kpisRollup.impressions) },
    rateChip,
    { label: "Avg delivery", value: avgDeliveryPct == null ? "—" : `${avgDeliveryPct.toFixed(1)}%` },
    ...(isOohChannel
      ? [{ label: "Plays", value: formatWholeNumber(kpisRollup.conversions) }]
      : []),
  ]

  const spendCard: ProgressCardProps = paceProgressCard({
    title: spendTitle,
    delivered: channelPace.spend.delivered,
    expected: channelPace.spend.expected,
    expectedToDate: channelPace.spend.expectedToDate,
    plannedTotal: channelPace.spend.planned,
    window,
    format: formatCurrency2dp,
    sparkline: aggregatePacing.series.map((p) => Number(p.actualSpend ?? 0)),
    ...(allSpendModelled ? { titleTooltip: MODELLED_SPEND_TOOLTIP } : {}),
  })

  const deliverableCard: ProgressCardProps = paceProgressCard({
    title: `${aggregateDeliverableLabel(normalized.map((li) => li.buy_type))} delivery`,
    delivered: channelPace.deliverables.delivered,
    expected: channelPace.deliverables.expected,
    expectedToDate: channelPace.deliverables.expectedToDate,
    plannedTotal: channelPace.deliverables.planned,
    window,
    format: formatWholeNumber,
    sparkline: aggregatePacing.series.map((p) => Number(p.actualDeliverable ?? 0)),
    note: untrackedNote(linePaces),
  })
  // C-41: lines with different units (Taboola clicks, DV360 impressions) get
  // one card per unit. One unit: the card above, unchanged.
  const unitGroups = linesByDeliverableUnit(metrics.map((m) => m.deliverableKey))
  const deliverableCards: ProgressCardProps[] =
    unitGroups.length > 1
      ? unitGroups.map(({ unit, indexes }) => {
          const paces = indexes.map((i) => linePaces[i]!)
          const pace = sumLinePaces(paces).deliverables
          const series = buildProgrammaticAggregatedMetrics(
            indexes.map((i) => metrics[i]!),
            pacingWindow.asAtISO,
            campaignStart,
            campaignEnd,
            filterRange,
          ).series
          return paceProgressCard({
            title: `${getProgrammaticDeliverableLabel(unit)} delivery`,
            delivered: pace.delivered,
            expected: pace.expected,
            expectedToDate: pace.expectedToDate,
            plannedTotal: pace.planned,
            window,
            format: formatWholeNumber,
            sparkline: series.map((p) => Number(p.actualDeliverable ?? 0)),
            note: untrackedNote(paces),
          })
        })
      : [deliverableCard]

  const plannedSpendByLineId: Record<string, number> = {}
  for (const m of metrics) {
    const id = String(m.lineItem.line_item_id ?? "").trim()
    if (id) plannedSpendByLineId[id] = m.booked.spend
  }
  const vtrTracked =
    isVideoChannel &&
    normalized.some((li) => li.deliverySourceMap?.delivery_source === "partner_file")

  const tileInputs = {
    accentColour,
    isVideo: isVideoChannel,
    isOoh: isOohChannel,
    mbaNumber,
    kpiVersionNumber,
    lineItemTargets,
    sectionKey: key,
    isAdmin,
    vtrTracked,
    spendModelled: allSpendModelled,
  }
  let aggregateKpiTiles = buildProgrammaticKpiTiles({
    ...tileInputs,
    kpis: kpisRollup,
    activeItems: normalized,
    plannedSpendByLineId,
  })
  if (cpmLeavesLinesOut) {
    // The CPM tile and its target read the tracked lines only (REP-5).
    const cpmPlannedSpend: Record<string, number> = {}
    for (const m of cpmMetrics) {
      const id = String(m.lineItem.line_item_id ?? "").trim()
      if (id) cpmPlannedSpend[id] = m.booked.spend
    }
    const cpmTile = buildProgrammaticKpiTiles({
      ...tileInputs,
      kpis: cpmRollup,
      activeItems: cpmMetrics.map((m) => m.lineItem),
      plannedSpendByLineId: cpmPlannedSpend,
    }).find((tile) => tile.label === "CPM")
    if (cpmTile) aggregateKpiTiles = aggregateKpiTiles.map((tile) => (tile.label === "CPM" ? cpmTile : tile))
  }

  const accordionItems = metrics.map((m, lineIndex) => {
    const pace = linePaces[lineIndex]!
    const liKpis = summarizeDv360Actuals(
      m.actualsDaily.map((d) => ({
        spend: d.spend,
        impressions: d.impressions,
        clicks: d.clicks,
        conversions: d.conversions,
        videoViews: d.videoViews,
      })),
    )

    const kpiBandTiles = buildProgrammaticKpiTiles({
      kpis: liKpis,
      accentColour,
      isVideo: isVideoChannel,
      isOoh: isOohChannel,
      mbaNumber,
      kpiVersionNumber,
      lineItemTargets,
      activeItems: normalized,
      lineItem: m.lineItem,
      sectionKey: key,
      plannedSpendByLineId,
      isAdmin,
      vtrTracked,
      spendModelled: m.spendModelledFromPlanRate === true,
    })

    const li = m.lineItem as ProgrammaticLineItem & {
      line_item_name?: string
      lineItemName?: string
    }
    const isVideoLine = snowflakeChannel === "programmatic-video"
    const dailyRows = m.actualsDaily.map((d) => ({
      date: d.date,
      amount_spent: Number(d.spend ?? 0),
      impressions: Number(d.impressions ?? 0),
      ...(isVideoLine ? { video_3s_views: Number(d.videoViews ?? 0) } : {}),
    }))
    const modelled = m.spendModelledFromPlanRate === true
    const fixedCostReported = m.spendFromFixedCostReport === true
    const lineSpendTitle = modelled
      ? MODELLED_SPEND_LABEL
      : fixedCostReported
        ? FIXED_COST_SPEND_LABEL
        : isOohChannel
          ? "Delivered spend"
          : "Spend delivery"
    const lineDeliverableTitle = getProgrammaticDeliverableLabel(m.deliverableKey)
    const displayName = deliveryLineItemDisplayName(li as Record<string, unknown>)
    const entityBreakdown = cm360PlacementBreakdown(
      m.lineItem,
      combinedRows,
      snowflakeChannel,
      knownPlanLineIds,
    )
    const block: LineItemBlockProps = {
      name: displayName.label,
      fullName: displayName.full,
      platform: String(m.lineItem.buy_type ?? ""),
      progressCards: [
        paceProgressCard({
          title: lineSpendTitle,
          delivered: pace.spend.delivered,
          expected: pace.spend.expected,
          expectedToDate: pace.spend.expectedToDate,
          plannedTotal: pace.spend.planned,
          window,
          format: formatCurrency2dp,
          sparkline: m.pacing.series.map((p) => Number(p.actualSpend ?? 0)),
          dense: true,
          ...(modelled ? { titleTooltip: MODELLED_SPEND_TOOLTIP } : {}),
        }),
        paceProgressCard({
          title: `${lineDeliverableTitle} delivery`,
          delivered: pace.deliverables.delivered,
          expected: pace.deliverables.expected,
          expectedToDate: pace.deliverables.expectedToDate,
          plannedTotal: pace.deliverables.planned,
          window,
          format: formatWholeNumber,
          sparkline: m.pacing.series.map((p) => Number(p.actualDeliverable ?? 0)),
          dense: true,
          note: untrackedLineNote(pace),
        }),
      ],
      kpiBand: {
        title: "Delivery KPIs",
        tiles: kpiBandTiles,
      },
      chart: {
        kind: "daily-delivery",
        daily: dailyRows,
        series: isCpvSection && isVideoLine ? PROGRAMMATIC_CPV_CHART_SERIES : PROGRAMMATIC_CHART_SERIES,
        asAtDate: m.pacing.asAtDate,
        brandColour,
        lineDates: lineDatesFromBursts(li.bursts_json ?? li.bursts, {
          startISO: campaignStart,
          endISO: campaignEnd,
        }),
      },
      ...(entityBreakdown ? { entityBreakdown } : {}),
    }

    return {
      id: String(m.lineItem.line_item_id),
      block,
    }
  })

  return {
    key,
    title,
    dateRange: { startISO: campaignStart, endISO: campaignEnd },
    lastSyncedAt,
    connections: programmaticConnectionPills(normalized),
    mediaTypeColour,
    aggregate: {
      summaryChips,
      progressCards: [spendCard, deliverableCards[0]!, ...deliverableCards.slice(1)],
      kpiBand: {
        title: "Delivery KPIs",
        subtitle: isOohChannel
          ? "CPM, plays and cost per play"
          : snowflakeChannel === "programmatic-video"
            ? "Video efficiency & engagement"
            : "Display efficiency",
        tiles: aggregateKpiTiles,
      },
      chart: {
        daily: aggregateDailyRows(
          accordionItems.flatMap((item) => (item.block.chart.kind === "daily-delivery" ? item.block.chart.daily : [])),
          isCpvSection
            ? ["amount_spent", "video_3s_views"]
            : ["amount_spent", "impressions"],
        ),
        series: isCpvSection ? PROGRAMMATIC_CPV_CHART_SERIES : PROGRAMMATIC_CHART_SERIES,
        asAtDate: aggregatePacing.asAtDate,
        brandColour,
      },
    },
    lineItems: accordionItems,
  }
}
