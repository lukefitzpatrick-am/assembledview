import { channelMediaTypeColour } from "./channelMediaTypeColour"
import type { SocialPlatform } from "@/lib/pacing/social/types"
import type { PacingRow as CombinedPacingRow } from "@/lib/snowflake/pacing-service"
import type { KPITargetsMap } from "@/lib/kpi/deliveryTargets"
import { normaliseRatioTarget } from "@/lib/kpi/normaliseRatioTarget"
import {
  aggregateRatioTargetFromLineItems,
  getLineItemKpiRow,
} from "@/lib/kpi/lineItemKpiTargets"
import { applyKpiBandTargetsFromPlan } from "@/lib/kpi/kpiBandTargets"
import type { CampaignKPI } from "@/lib/kpi/types"
import type { DateRange } from "@/lib/dashboard/dateFilter"
import {
  mapCombinedRowToMeta,
  normalizeLineItems,
  classifyPlatform,
  getLineItemNameCandidate,
  computeSocialLineMetricsForPlatform,
  buildSocialAggregatePacing,
  summarizeActuals,
  formatCurrency,
  formatCurrency2dp,
  formatLineItemHeader,
  formatNumber,
  formatWholeNumber,
  getDeliverableLabel,
  type SocialLineItem,
  type SocialLineMetrics,
} from "@/lib/delivery/social/socialChannelCompute"
import { getPacingWindow } from "@/lib/pacing/pacingWindow"
import type { ProgressCardProps } from "../shared/ProgressCard"
import type { KpiTileProps } from "../shared/KpiTile"
import type { LineItemBlockProps } from "../shared/LineItemBlock"
import type { EntityBreakdownRow } from "../shared/EntityBreakdownTable"
import type { ChannelKey, ChannelSectionData } from "./types"
import type { DeliveryStatus } from "../shared/statusColours"
import { aggregateDailyRows } from "./aggregateDaily"
import { lineDatesFromBursts } from "@/lib/delivery/lineChartWindow"
import {
  DELIVERED_LINE_KEYS,
  SPEND_CHART_SERIES,
  deliveredLineSeries,
  panelDeliveredLineSeries,
  panelLines,
} from "./channelChartSeries"
import { aggregateDeliverableLabel } from "@/lib/delivery/deliverableLabel"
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

function onTrackToDelivery(s: SocialLineMetrics["onTrackStatus"]): DeliveryStatus {
  return s as DeliveryStatus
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

function isVideoBuySocial(lineItems: SocialLineItem[]): boolean {
  return lineItems.some((li) => /\bvideo\b/i.test(String(li.buy_type ?? "")))
}


/** campaign_kpi ratio → 0–100 percentage points (same scale as summarizeActuals). */
function ratioTargetPercentPoints(raw: number | null | undefined): number | undefined {
  if (raw == null || raw <= 0) return undefined
  return normaliseRatioTarget(raw) * 100
}

function burstsForLineItem(lineItem: SocialLineItem): unknown {
  return lineItem.bursts_json ?? lineItem.bursts ?? null
}

function cleanLineId(v: unknown): string | null {
  const s = String(v ?? "").trim().toLowerCase()
  if (!s || s === "undefined" || s === "null") return null
  return s
}

export function socialBreakdownNoun(platform: SocialPlatform): {
  singular: string
  plural: string
} {
  return platform === "meta"
    ? { singular: "ad set", plural: "ad sets" }
    : { singular: "ad group", plural: "ad groups" }
}

type AdSetFactRow = {
  entityId?: string | null
  entityName?: string | null
  amountSpent?: number
  impressions?: number
  clicks?: number
  results?: number
}

/** Group social fact rows by ad-set/ad-group entityId. Blank ids are dropped, not "unknown". */
export function groupPacingRowsByAdSet(rows: AdSetFactRow[]): EntityBreakdownRow[] {
  type Acc = {
    id: string
    name: string
    spend: number
    impressions: number
    clicks: number
    conversions: number
  }
  const byId = new Map<string, Acc>()
  for (const row of rows) {
    const rawId = String(row.entityId ?? "").trim()
    const id = rawId.toLowerCase()
    if (!id) continue
    const nextName = String(row.entityName ?? "").trim()
    const existing = byId.get(id)
    const spend = Number(row.amountSpent ?? 0) || 0
    const impressions = Number(row.impressions ?? 0) || 0
    const clicks = Number(row.clicks ?? 0) || 0
    const conversions = Number(row.results ?? 0) || 0
    if (!existing) {
      byId.set(id, { id, name: nextName, spend, impressions, clicks, conversions })
    } else {
      existing.spend += spend
      existing.impressions += impressions
      existing.clicks += clicks
      existing.conversions += conversions
      if (!existing.name && nextName) existing.name = nextName
    }
  }
  return [...byId.values()].map((acc) => ({
    id: acc.id,
    name: acc.name || acc.id,
    spend: acc.spend,
    impressions: acc.impressions,
    clicks: acc.clicks,
    conversions: acc.conversions,
  }))
}

/** Undefined when every matched row lacks entityId — caller must not pass an empty table. */
export function socialEntityBreakdownProps(
  platform: SocialPlatform,
  matchedRows: AdSetFactRow[],
  knownPlanLineIds: string[],
): LineItemBlockProps["entityBreakdown"] | undefined {
  const rows = groupPacingRowsByAdSet(matchedRows)
  if (rows.length === 0) return undefined
  return {
    rows,
    knownPlanLineIds,
    entityNoun: socialBreakdownNoun(platform),
    columns: "spend",
  }
}

function buildKpiTiles(input: {
  kpis: ReturnType<typeof summarizeActuals>
  accentColour: string
  includeVideoMetrics: boolean
  mbaNumber: string
  kpiVersionNumber: number
  lineItemTargets: Map<string, CampaignKPI> | undefined
  activeItems: SocialLineItem[]
  lineItem?: SocialLineItem
  sectionKey: string
  plannedSpendByLineId: Record<string, number>
  isAdmin: boolean
  /** Meta, TikTok, Reddit and Pinterest: VTR is 3-second views ÷ impressions (C1b). */
  vtrThreeSecondViews: boolean
}): KpiTileProps[] {
  const {
    kpis,
    accentColour,
    includeVideoMetrics,
    mbaNumber,
    kpiVersionNumber,
    lineItemTargets,
    activeItems,
    lineItem,
  } = input

  const isPerLine = Boolean(lineItem)
  const kpiRow = lineItem
    ? getLineItemKpiRow(lineItemTargets, mbaNumber, kpiVersionNumber, lineItem.line_item_id)
    : undefined

  const ctrRaw = isPerLine
    ? kpiRow?.ctr
    : aggregateRatioTargetFromLineItems(activeItems, lineItemTargets, mbaNumber, kpiVersionNumber, "ctr")
  const cvrRaw = isPerLine
    ? kpiRow?.conversion_rate
    : aggregateRatioTargetFromLineItems(
        activeItems,
        lineItemTargets,
        mbaNumber,
        kpiVersionNumber,
        "conversion_rate",
      )
  const vtrRaw = isPerLine
    ? kpiRow?.vtr
    : aggregateRatioTargetFromLineItems(activeItems, lineItemTargets, mbaNumber, kpiVersionNumber, "vtr")

  const ctrTarget = ctrRaw != null && ctrRaw > 0 ? normaliseRatioTarget(ctrRaw) : undefined
  const cvrTarget = ratioTargetPercentPoints(cvrRaw)
  const vtrTarget = vtrRaw != null && vtrRaw > 0 ? normaliseRatioTarget(vtrRaw) : undefined

  const tiles: KpiTileProps[] = []

  tiles.push({
    label: "CPM",
    value: tileMoney(kpis.cpm),
    emptyHint: "none-recorded",
    accentColour,
  })

  tiles.push({
    label: "CTR",
    value: kpis.ctr == null ? null : fmtPct(kpis.ctr * 100),
    expected: kpis.ctr != null && ctrTarget !== undefined ? fmtPct(ctrTarget * 100) : undefined,
    progress:
      kpis.ctr != null && ctrTarget !== undefined
        ? Math.max(0, Math.min(1, kpis.ctr / ctrTarget))
        : undefined,
    emptyHint: "none-recorded",
    accentColour,
  })

  tiles.push({
    label: "CPC",
    value: tileMoney(kpis.cpc),
    emptyHint: "none-recorded",
    accentColour,
  })

  tiles.push({
    label: "CVR",
    value: tilePct(kpis.cvr),
    expected: kpis.cvr != null && cvrTarget !== undefined ? fmtPct(cvrTarget) : undefined,
    progress:
      kpis.cvr != null && cvrTarget !== undefined
        ? Math.max(0, Math.min(1, kpis.cvr / cvrTarget))
        : undefined,
    emptyHint: "not-tracked",
    accentColour,
  })

  tiles.push({
    label: "CPA",
    value: tileMoney(kpis.cost_per_result),
    emptyHint: "not-tracked",
    accentColour,
  })

  if (includeVideoMetrics) {
    tiles.push({
      label: "View rate",
      value: kpis.view_rate == null ? "—" : fmtPct(kpis.view_rate * 100),
      expected: vtrTarget !== undefined ? fmtPct(vtrTarget * 100) : undefined,
      caption:
        kpis.view_rate != null && kpis.impressions > 0
          ? `${Math.round(kpis.view_rate * 100)}% of impressions`
          : undefined,
      accentColour,
    })
    tiles.push({
      label: "CPV",
      value: kpis.cpv == null ? "—" : formatCurrency2dp(kpis.cpv),
      accentColour,
    })
  }

  const items = lineItem ? [lineItem] : activeItems
  return applyKpiBandTargetsFromPlan(tiles, {
    key: input.sectionKey,
    items,
    plannedSpendByLineId: input.plannedSpendByLineId,
    impressions: kpis.impressions,
    clicks: kpis.clicks,
    results: kpis.results,
    views: kpis.video_3s_views > 0 ? kpis.video_3s_views : null,
    spend: Number.isFinite(kpis.spend) ? kpis.spend : null,
    vtrThreeSecondViews: input.vtrThreeSecondViews,
    lineItemTargets,
    isAdmin: input.isAdmin,
  })
}

export function buildSocialChannelSectionForPlatform(input: {
  key: ChannelKey
  platform: SocialPlatform
  title: string
  lineItems: SocialLineItem[]
  snowflakeRows: CombinedPacingRow[]
  campaignStart: string
  campaignEnd: string
  mbaNumber: string
  kpiVersionNumber: number
  kpiTargets: KPITargetsMap | undefined
  lineItemTargets: Map<string, CampaignKPI> | undefined
  filterRange: DateRange
  brandColour?: string
  lastSyncedAt: Date | null
  isAdmin?: boolean
} & ChannelPacingInputs): ChannelSectionData {
  const {
    key,
    platform,
    title,
    lineItems,
    snowflakeRows,
    campaignStart,
    campaignEnd,
    mbaNumber,
    kpiVersionNumber,
    kpiTargets,
    lineItemTargets,
    filterRange,
    brandColour,
    lastSyncedAt,
    isAdmin = false,
    feePctsByVersionId,
    estimateVersionId,
    reportedSpendByLineDate,
  } = input

  const wantChannel = platform
  const pacingWindow = getPacingWindow(campaignStart, campaignEnd)
  // B23fix P14: a package line has no unit target (switch off: unchanged).
  const packageOptions = {
    packageNoUnitTarget: input.packageNoUnitTarget ?? deliveryFlagsFromClient().packageNoUnitTarget,
  }
  const normalized = normalizeLineItems(lineItems ?? [])
  const activeItems = normalized.filter(
    (item) => classifyPlatform(item.platform, getLineItemNameCandidate(item)) === platform,
  )

  const platformSnowflake = snowflakeRows.filter(
    (r) => String(r.channel ?? "").toLowerCase() === wantChannel,
  )
  const platformRows = platformSnowflake.map(mapCombinedRowToMeta)

  const metrics = computeSocialLineMetricsForPlatform({
    activeItems,
    socialRows: platformRows,
    campaignStart,
    campaignEnd,
    mbaNumber,
    kpiTargets,
    filterRange,
    pacingWindow,
    reportedSpendByLineDate,
    fixedCostFromDate: input.fixedCostFromDate,
    packageNoUnitTarget: packageOptions.packageNoUnitTarget,
  })

  const aggregatePacing = buildSocialAggregatePacing(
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
        mediaType: "socialMedia",
        feePctsByVersionId,
        fallbackVersionId: estimateVersionId,
      }),
      deliverableIsImpressions: m.deliverableKey === "impressions",
      wholeDelivery: m.wholeDelivery,
      ...(packageHasNoUnitTarget(m.lineItem.buy_type, packageOptions) ? { noUnitTarget: true } : {}),
    })
  })
  const channelPace = sumLinePaces(linePaces)

  const kpisRaw = summarizeActuals(metrics.flatMap((m) => m.actualsDaily))
  // REP-5: CPM leaves out lines with no impression tracking, as Direct Booked Digital does.
  const cpmMetrics = metrics.filter((_, i) => countsTowardsCpm(linePaces[i]!))
  const cpmLeavesLinesOut = cpmMetrics.length < metrics.length
  const cpmKpis = cpmLeavesLinesOut ? summarizeActuals(cpmMetrics.flatMap((m) => m.actualsDaily)) : kpisRaw

  // Channel chrome uses media-type colour; brandColour stays on chart props only (AVU5-4).
  const mediaTypeColour = channelMediaTypeColour(key)
  const accentColour = mediaTypeColour
  const includeVideo = platform === "reddit" || isVideoBuySocial(activeItems)

  const summaryChips = [
    { label: "Total spend", value: formatCurrency(channelPace.spend.delivered) },
    { label: "Total impressions", value: formatNumber(kpisRaw.impressions) },
    { label: "Avg CPM", value: cpmKpis.cpm == null ? "—" : formatCurrency2dp(cpmKpis.cpm) },
    {
      label: "Avg delivery",
      value: (() => {
        const pct = paceVsExpected(channelPace.spend.delivered, channelPace.spend.expected).pct
        return pct == null ? "—" : `${pct.toFixed(1)}%`
      })(),
    },
  ]

  const spendCard: ProgressCardProps = paceProgressCard({
    title: "Spend delivery",
    delivered: channelPace.spend.delivered,
    expected: channelPace.spend.expected,
    expectedToDate: channelPace.spend.expectedToDate,
    plannedTotal: channelPace.spend.planned,
    window,
    format: formatCurrency,
    sparkline: aggregatePacing.series.map((p) => Number(p.actualSpend ?? 0)),
  })

  const deliverableCard: ProgressCardProps = paceProgressCard({
    title: `${aggregateDeliverableLabel(activeItems.map((li) => li.buy_type))} delivery`,
    delivered: channelPace.deliverables.delivered,
    expected: channelPace.deliverables.expected,
    expectedToDate: channelPace.deliverables.expectedToDate,
    plannedTotal: channelPace.deliverables.planned,
    window,
    format: formatWholeNumber,
    sparkline: aggregatePacing.series.map((p) => Number(p.actualDeliverable ?? 0)),
    note: untrackedNote(linePaces),
  })
  // C-41: lines with different units (clicks, impressions) get one card per
  // unit. One unit: the card above, unchanged.
  const unitGroups = linesByDeliverableUnit(metrics.map((m) => m.deliverableKey))
  const deliverableCards: ProgressCardProps[] =
    unitGroups.length > 1
      ? unitGroups.map(({ unit, indexes }) => {
          const paces = indexes.map((i) => linePaces[i]!)
          const pace = sumLinePaces(paces).deliverables
          const series = buildSocialAggregatePacing(
            indexes.map((i) => metrics[i]!),
            pacingWindow.asAtISO,
            campaignStart,
            campaignEnd,
            filterRange,
          ).series
          return paceProgressCard({
            title: `${getDeliverableLabel(unit)} delivery`,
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

  const tileInputs = {
    accentColour,
    includeVideoMetrics: includeVideo,
    mbaNumber,
    kpiVersionNumber,
    lineItemTargets,
    sectionKey: key,
    isAdmin,
    vtrThreeSecondViews: true,
  }
  let kpiTiles = buildKpiTiles({ ...tileInputs, kpis: kpisRaw, activeItems, plannedSpendByLineId })
  if (cpmLeavesLinesOut) {
    // The CPM tile and its target read the tracked lines only (REP-5).
    const cpmPlannedSpend: Record<string, number> = {}
    for (const m of cpmMetrics) {
      const id = String(m.lineItem.line_item_id ?? "").trim()
      if (id) cpmPlannedSpend[id] = m.booked.spend
    }
    const cpmTile = buildKpiTiles({
      ...tileInputs,
      kpis: cpmKpis,
      activeItems: cpmMetrics.map((m) => m.lineItem),
      plannedSpendByLineId: cpmPlannedSpend,
    }).find((tile) => tile.label === "CPM")
    if (cpmTile) kpiTiles = kpiTiles.map((tile) => (tile.label === "CPM" ? cpmTile : tile))
  }

  const knownPlanLineIds = activeItems
    .map((item) => String(item.line_item_id ?? "").trim())
    .filter(Boolean)

  const accordionItems = metrics.map((m, lineIndex) => {
    const liKpis = summarizeActuals(m.actualsDaily)
    const videoLi = platform === "reddit" || /\bvideo\b/i.test(String(m.lineItem.buy_type ?? ""))
    const pace = linePaces[lineIndex]!

    const lineId = cleanLineId(m.lineItem.line_item_id)
    const matchedFacts = lineId
      ? platformSnowflake.filter((r) => cleanLineId(r.lineItemId) === lineId)
      : []
    const entityBreakdown = socialEntityBreakdownProps(platform, matchedFacts, knownPlanLineIds)

    const block: LineItemBlockProps = {
      name: formatLineItemHeader(m.lineItem),
      platform: String(m.lineItem.buy_type ?? ""),
      progressCards: [
        paceProgressCard({
          title: "Spend delivery",
          delivered: pace.spend.delivered,
          expected: pace.spend.expected,
          expectedToDate: pace.spend.expectedToDate,
          plannedTotal: pace.spend.planned,
          window,
          format: formatCurrency,
          sparkline: m.pacing.series.map((p) => Number(p.actualSpend ?? 0)),
          dense: true,
        }),
        paceProgressCard({
          title: `${getDeliverableLabel(m.deliverableKey)} delivery`,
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
        tiles: buildKpiTiles({
          kpis: liKpis,
          accentColour,
          includeVideoMetrics: videoLi,
          mbaNumber,
          kpiVersionNumber,
          lineItemTargets,
          activeItems,
          lineItem: m.lineItem,
          sectionKey: key,
          plannedSpendByLineId,
          isAdmin,
          vtrThreeSecondViews: true,
        }),
      },
      chart: {
        kind: "daily-delivery",
        daily: m.actualsDaily.map((d) => ({
          date: d.date,
          amount_spent: Number(d.spend ?? 0),
          impressions: Number(d.impressions ?? 0),
          clicks: Number(d.clicks ?? 0),
          video_3s_views: Number(d.video_3s_views ?? 0),
        })),
        series: [SPEND_CHART_SERIES, deliveredLineSeries(m.lineItem.buy_type)],
        asAtDate: m.pacing.asAtDate,
        brandColour,
        lineDates: lineDatesFromBursts(burstsForLineItem(m.lineItem), {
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
    connections:
      platform === "meta"
        ? [{ label: "Meta connected", tone: "meta" }]
        : platform === "tiktok"
          ? [{ label: "TikTok connected", tone: "tiktok" }]
          : platform === "reddit"
            ? [{ label: "Reddit connected", tone: "reddit" }]
            : [{ label: "Pinterest connected", tone: "pinterest" }],
    mediaTypeColour,
    aggregate: {
      summaryChips,
      progressCards: [spendCard, deliverableCards[0]!, ...deliverableCards.slice(1)],
      kpiBand: {
        title: "Delivery KPIs",
        subtitle: "Impressions, clicks, conversions & views",
        tiles: kpiTiles,
      },
      chart: {
        daily: aggregateDailyRows(
          accordionItems.flatMap((item) => (item.block.chart.kind === "daily-delivery" ? item.block.chart.daily : [])),
          ["amount_spent", ...DELIVERED_LINE_KEYS],
        ),
        series: [SPEND_CHART_SERIES, panelDeliveredLineSeries(panelLines(accordionItems))],
        asAtDate: aggregatePacing.asAtDate,
        brandColour,
      },
    },
    lineItems: accordionItems,
  }
}
