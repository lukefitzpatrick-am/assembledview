import { cpm } from "@/lib/money/rates"
import {
  lineExpectedNetToDate,
  spendPctOfExpected,
  type PacingBurstMoney,
} from "@/lib/pacing/detail/netBurstMediaForPacing"
import type { SearchPacingCampaignRow } from "@/lib/pacing/campaigns/types"
import type { SocialPacingCampaignRow } from "@/lib/pacing/social/types"
import type { ProgrammaticPacingCampaignRow } from "@/lib/pacing/programmatic/types"
import type { AdServingPacingCampaignRow } from "@/lib/pacing/ad-serving/types"
import { adServingDeliverySourceShort, PARTNER_REPORTED } from "@/lib/pacing/ad-serving/deliverySourceLabel"
import type { DirectCampaignGroup, DirectLineItemRow } from "@/lib/pacing/direct/types"
import {
  buildKpiComparisons,
  computeRowKpiStatus,
  type SingleKpiStatus,
} from "@/lib/pacing/kpi/computeKpiStatus"
import {
  buildSocialKpiComparisons,
  computeSocialRowKpiStatus,
} from "@/lib/pacing/social/computeSocialKpiStatus"
import {
  buildProgrammaticKpiComparisons,
  computeProgrammaticRowKpiStatus,
} from "@/lib/pacing/programmatic/computeProgrammaticKpiStatus"
import { labelForMetric } from "@/lib/pacing/kpi/formatKpi"
import { slugifyPlanClientName } from "@/lib/pacing/scope/slugifyPlanClientName"
import { computeDaysPassed, computeExpectedSpend } from "@/lib/pacing/maths"
import { findCurrentBurstIndex } from "@/lib/pacing/burst/currentBurst"
import { lineIsAssumedSpend } from "@/lib/pacing/direct/assumedSpendLine"
import type { ChannelSpendMode } from "@/lib/pacing/portfolio/types"
import { ASSUMED_SPEND_LABEL } from "@/lib/spend/assumedSpend"
import type { LineCardKpi, LineCardMetric, LineCardModel, LineCardPlanBurst } from "./lineCardTypes"
import {
  burstMonthLabel,
  burstStates,
  lineDaysLeft,
  lineTimePct,
  perDayLeftForWindow,
  perDayPlanForWindow,
  projectLineFinish,
  resolveLinePace,
  resolveSourceState,
  spendVsExpectedPct,
} from "./lineCardPace"
import { burstWhyClause, lineWhySentence } from "./lineCardWhy"
import {
  formatCount,
  formatRateMoney,
  formatWholeMoney,
  kpiChip,
  ratioOrDash,
} from "./lineCardFormat"

function finite(n: number | null | undefined): number {
  return typeof n === "number" && Number.isFinite(n) ? n : 0
}

function planBurstsFromNormalised(
  bursts: ReadonlyArray<{
    index: number
    startDate: string
    endDate: string
    budget: number
    calculatedValue: number
  }>,
): LineCardPlanBurst[] {
  return bursts.map((burst) => ({
    index: burst.index,
    start: burst.startDate,
    end: burst.endDate,
    budget: burst.budget,
    calculatedValue: burst.calculatedValue,
  }))
}

function daysElapsed(start: string | null | undefined, end: string | null | undefined, asOf: string): number {
  if (!start || !end) return 0
  return computeDaysPassed(start, end, asOf)
}

function comparisonToKpi(
  label: string,
  delivered: string,
  target: string,
  status: SingleKpiStatus,
  source: LineCardKpi["source"] = status === "no-target" ? null : "target",
): LineCardKpi {
  return kpiChip({ label, delivered, target, source, status })
}

function finishModel(base: Draft): LineCardModel {
  const daysLeft = lineDaysLeft(base.lineStart, base.lineEnd, base._asOf)
  const elapsed = daysElapsed(base.lineStart, base.lineEnd, base._asOf)
  const projected = projectLineFinish(base.spend, base.timePct)
  const burstClause = burstWhyClause({
    burstStart: base.burstStart,
    burstPct: base.burstPct,
    daysLeft: base.burstPct == null ? null : lineDaysLeft(base.burstStart, base._burstEnd, base._asOf),
  })
  const why = lineWhySentence({
    pace: base.pace,
    platform: base.platform,
    linePct: base.linePct,
    daysElapsed: elapsed,
    daysLeft,
    spend: base.spend,
    budget: base.budget,
    projectedFinish: projected,
    perDayLeft: base.perDayLeft,
    perDayPlan: base.perDayPlan,
    sourceState: base.sourceState,
    burstClause,
  })
  const { _asOf, _burstEnd, ...model } = base
  void _asOf
  void _burstEnd
  return { ...model, why }
}

type Draft = Omit<LineCardModel, "why"> & {
  _asOf: string
  _burstEnd: string | null
}

function spendDraft(input: {
  client: string
  campaignName: string
  mba: string
  lineItemId: string
  platform: string
  asOf: string
  start: string | null
  end: string | null
  targeting: string
  spend: number
  budget: number
  burstSpend: number | null
  burstBudget: number | null
  burstStart: string | null
  burstEnd: string | null
  yesterday: number
  currentBurstIndex: number | null
  totalBursts: number
  hasFactRows: boolean
  spendMode: ChannelSpendMode | null
  metrics: LineCardMetric[]
  kpis: LineCardKpi[]
  kpiStatus: LineCardModel["kpiStatus"]
  verificationOnly?: boolean
  ended?: boolean
  channel: LineCardModel["channel"]
  buyType?: string | null
  fixedCost?: boolean
  /** B23 FC11. */
  fixedCostFrom?: string
  impressions?: number | null
  clicks?: number | null
  ctr?: number | null
  cpc?: number | null
  cpm?: number | null
  conversions?: number | null
  views?: number | null
  remainingBurst?: number | null
  burstDays?: number | null
  planBursts?: LineCardModel["planBursts"]
  rate?: {
    bursts: readonly PacingBurstMoney[]
    budgetIncludesFees: boolean
    feePct: number
    oneNetMedia?: boolean
  }
}): Draft {
  const timePct = lineTimePct(input.start, input.end, input.asOf)
  const burstTimePct =
    input.burstStart && input.burstEnd && input.burstBudget != null
      ? lineTimePct(input.burstStart, input.burstEnd, input.asOf)
      : 0
  const expectedToDate = input.rate
    ? lineExpectedNetToDate({
        bursts: input.rate.bursts,
        budgetIncludesFees: input.rate.budgetIncludesFees,
        feePct: input.rate.feePct,
        oneNetMedia: input.rate.oneNetMedia,
        lineBudget: input.budget,
        lineStart: input.start,
        lineEnd: input.end,
        asOf: input.asOf,
        lineItemId: input.lineItemId,
      })
    : 0
  const linePct = input.rate
    ? spendPctOfExpected(input.spend, expectedToDate)
    : spendVsExpectedPct(input.spend, input.budget, timePct)
  const burstPct =
    input.burstSpend != null && input.burstBudget != null && input.burstStart
      ? spendVsExpectedPct(input.burstSpend, input.burstBudget, burstTimePct)
      : null
  const remainingLine = input.budget - input.spend
  const perDayLeft = perDayLeftForWindow(remainingLine, input.start, input.end, input.asOf)
  const perDayPlan = perDayPlanForWindow(input.budget, input.start, input.end)
  const inFlight = !input.start || input.asOf >= input.start
  const sourceState = resolveSourceState({
    start: input.start,
    asOf: input.asOf,
    hasFactRows: input.hasFactRows,
    inFlight,
  })
  const pace = resolveLinePace({
    timePct,
    linePct,
    spend: input.spend,
    budget: input.budget,
    start: input.start,
    asOf: input.asOf,
    hasFactRows: input.hasFactRows,
    expected: input.rate ? expectedToDate : computeExpectedSpend(input.budget, timePct / 100),
  })
  return {
    client: input.client,
    campaignName: input.campaignName,
    mba: input.mba,
    clientSlug: slugifyPlanClientName(input.client),
    lineItemId: input.lineItemId,
    platform: input.platform,
    pace,
    kpiStatus: input.kpiStatus,
    timePct,
    linePct,
    expectedToDate,
    burstPct,
    spend: input.spend,
    budget: input.budget,
    burstSpend: input.burstSpend,
    burstBudget: input.burstBudget,
    remainingLine,
    perDayLeft,
    perDayPlan,
    yesterday: input.yesterday,
    metrics: input.metrics.slice(0, 4),
    kpis: input.kpis,
    bursts: burstStates(input.totalBursts, input.currentBurstIndex),
    lineStart: input.start,
    lineEnd: input.end,
    targeting: input.targeting,
    spendMode: input.spendMode,
    sourceState,
    burstMonth: burstMonthLabel(input.burstStart),
    verificationOnly: input.verificationOnly === true,
    ...(input.ended ? { ended: true } : {}),
    channel: input.channel,
    buyType: input.buyType ?? null,
    fixedCost: input.fixedCost === true,
    ...(input.fixedCostFrom ? { fixedCostFrom: input.fixedCostFrom } : {}),
    impressions: input.impressions ?? null,
    clicks: input.clicks ?? null,
    ctr: input.ctr ?? null,
    cpc: input.cpc ?? null,
    cpm: input.cpm ?? null,
    conversions: input.conversions ?? null,
    views: input.views ?? null,
    remainingBurst: input.remainingBurst ?? null,
    burstDays: input.burstDays ?? null,
    planBursts: input.planBursts ?? [],
    _asOf: input.asOf,
    burstStart: input.burstStart,
    burstEnd: input.burstEnd,
    _burstEnd: input.burstEnd,
  }
}

export function lineCardFromSearch(
  row: SearchPacingCampaignRow,
  asOf: string,
  feePct = 0,
  /** `one_net_media` (M1). Unset reads the browser switch snapshot. */
  oneNetMedia?: boolean,
): LineCardModel {
  const burst = row.currentBurst
  const kpis: LineCardKpi[] = buildKpiComparisons(row).map((cmp) =>
    comparisonToKpi(
      labelForMetric(cmp.metric),
      ratioOrDash(cmp.actual),
      ratioOrDash(cmp.target),
      cmp.status,
    ),
  )
  if (row.cpc != null) {
    kpis.push(
      kpiChip({
        label: "CPC",
        delivered: formatRateMoney(row.cpc),
        target: "",
        source: "rate",
        status: "no-target",
      }),
    )
  }
  const draft = spendDraft({
    client: row.clientName,
    ended: row.campaignEnded === true,
    campaignName: row.campaignName,
    mba: row.mbaNumber,
    lineItemId: row.lineItemId,
    platform: row.platform || "Google Ads",
    asOf,
    start: row.lineItemStartDate,
    end: row.lineItemEndDate,
    targeting: row.creativeTargeting,
    spend: finite(row.spendToDateLineTotal),
    budget: finite(row.totalLineItemBudget),
    burstSpend: burst ? finite(row.spendToDateCurrentBurst) : null,
    burstBudget: burst ? finite(burst.budget) : null,
    burstStart: burst?.startDate ?? null,
    burstEnd: burst?.endDate ?? null,
    yesterday: finite(row.spendYesterday),
    currentBurstIndex: row.currentBurstIndex,
    totalBursts: row.totalBursts,
    hasFactRows: row.impressions > 0 || row.clicks > 0 || row.spendToDateLineTotal > 0,
    spendMode: "actual",
    kpiStatus: computeRowKpiStatus(row),
    channel: "search",
    buyType: row.buyType || null,
    fixedCost: row.fixedCostMedia === true,
    impressions: finite(row.impressions),
    clicks: finite(row.clicks),
    ctr: row.ctr,
    cpc: row.cpc,
    conversions: finite(row.conversions),
    remainingBurst: row.spendRemainingCurrentBurst,
    burstDays: row.burstDays,
    planBursts: planBurstsFromNormalised(row.bursts),
    rate: {
      bursts: row.bursts,
      budgetIncludesFees: row.budgetIncludesFees,
      feePct,
      oneNetMedia,
    },
    metrics: [
      { label: "Clicks", value: formatCount(row.clicks) },
      { label: "Conversions", value: formatCount(row.conversions) },
      { label: "CTR", value: ratioOrDash(row.ctr) },
      { label: "CPC", value: formatRateMoney(row.cpc) },
    ],
    kpis,
  })
  return finishModel(draft)
}

export function lineCardFromSocial(
  row: SocialPacingCampaignRow,
  asOf: string,
  feePct = 0,
  /** `one_net_media` (M1). Unset reads the browser switch snapshot. */
  oneNetMedia?: boolean,
): LineCardModel {
  const burst = row.currentBurst
  const metrics: LineCardMetric[] = [
    { label: "Impressions", value: formatCount(row.impressions) },
    { label: "CTR", value: ratioOrDash(row.ctr) },
    { label: "CPM", value: formatRateMoney(cpm(row.spend, row.impressions)) },
  ]
  if (row.videoViews > 0) {
    metrics.push({ label: "3s views", value: formatCount(row.videoViews) })
  }
  const kpis: LineCardKpi[] = buildSocialKpiComparisons(row).map((cmp) => {
    const delivered =
      cmp.metric === "cpv" ? formatRateMoney(cmp.actual) : ratioOrDash(cmp.actual)
    const target = cmp.metric === "cpv" ? formatRateMoney(cmp.target) : ratioOrDash(cmp.target)
    const label =
      cmp.metric === "conversionRate"
        ? "Conv. rate"
        : cmp.metric === "cpv"
          ? "CPV"
          : cmp.metric === "vtr"
            ? "VTR"
            : "CTR"
    return comparisonToKpi(label, delivered, target, cmp.status)
  })
  const draft = spendDraft({
    client: row.clientName,
    ended: row.campaignEnded === true,
    campaignName: row.campaignName,
    mba: row.mbaNumber,
    lineItemId: row.lineItemId,
    platform: row.platform || row.socialPlatform,
    asOf,
    start: row.lineItemStartDate,
    end: row.lineItemEndDate,
    targeting: row.creativeTargeting,
    spend: finite(row.spendToDateLineTotal),
    budget: finite(row.totalLineItemBudget),
    burstSpend: burst ? finite(row.spendToDateCurrentBurst) : null,
    burstBudget: burst ? finite(burst.budget) : null,
    burstStart: burst?.startDate ?? null,
    burstEnd: burst?.endDate ?? null,
    yesterday: finite(row.spendYesterday),
    currentBurstIndex: row.currentBurstIndex,
    totalBursts: row.totalBursts,
    hasFactRows: row.impressions > 0 || row.spendToDateLineTotal > 0,
    spendMode: "actual",
    kpiStatus: computeSocialRowKpiStatus(row),
    channel: "social",
    buyType: row.buyType || null,
    ...(row.fixedCostFrom ? { fixedCostFrom: row.fixedCostFrom } : {}),
    impressions: finite(row.impressions),
    clicks: finite(row.clicks),
    ctr: row.ctr,
    conversions: finite(row.results),
    views: finite(row.videoViews),
    remainingBurst: row.spendRemainingCurrentBurst,
    burstDays: row.burstDays,
    planBursts: planBurstsFromNormalised(row.bursts),
    rate: {
      bursts: row.bursts,
      budgetIncludesFees: row.budgetIncludesFees,
      feePct,
      oneNetMedia,
    },
    metrics,
    kpis,
  })
  return finishModel(draft)
}

function programmaticSpendMode(row: ProgrammaticPacingCampaignRow): ChannelSpendMode {
  if (row.spendPacingDeferredToDirect || row.fixedCostMedia) return "reported"
  return "actual"
}

export function lineCardFromProgrammatic(
  row: ProgrammaticPacingCampaignRow,
  asOf: string,
  feePct = 0,
  /** `one_net_media` (M1). Unset reads the browser switch snapshot. */
  oneNetMedia?: boolean,
): LineCardModel {
  const burst = row.currentBurst
  const isVideo = row.videoViews > 0 || row.deliverableMetric === "VIDEO_3S_VIEWS"
  const metrics: LineCardMetric[] = isVideo
    ? [
        { label: "Views", value: formatCount(row.videoViews) },
        { label: "CPV", value: formatRateMoney(row.cpv) },
        { label: "VTR", value: ratioOrDash(row.vtr) },
        { label: "Spend mode", value: programmaticSpendMode(row) },
      ]
    : [
        { label: "Impressions", value: formatCount(row.impressions) },
        { label: "CPM", value: formatRateMoney(row.cpm) },
        { label: "VTR", value: ratioOrDash(row.vtr) },
        { label: "Spend mode", value: programmaticSpendMode(row) },
      ]
  const kpis: LineCardKpi[] = buildProgrammaticKpiComparisons(row).map((cmp) => {
    const delivered =
      cmp.metric === "cpv" ? formatRateMoney(cmp.actual) : ratioOrDash(cmp.actual)
    const target = cmp.metric === "cpv" ? formatRateMoney(cmp.target) : ratioOrDash(cmp.target)
    const label =
      cmp.metric === "conversionRate"
        ? "Conv. rate"
        : cmp.metric === "cpv"
          ? "CPV"
          : cmp.metric === "vtr"
            ? "VTR"
            : "CTR"
    return comparisonToKpi(label, delivered, target, cmp.status)
  })
  const draft = spendDraft({
    client: row.clientName,
    ended: row.campaignEnded === true,
    campaignName: row.campaignName,
    mba: row.mbaNumber,
    lineItemId: row.lineItemId,
    platform: row.platformLabel || row.platform,
    asOf,
    start: row.lineItemStartDate,
    end: row.lineItemEndDate,
    targeting: row.creativeTargeting,
    spend: finite(row.spendToDateLineTotal),
    budget: finite(row.totalLineItemBudget),
    burstSpend: burst ? finite(row.spendToDateCurrentBurst) : null,
    burstBudget: burst ? finite(burst.budget) : null,
    burstStart: burst?.startDate ?? null,
    burstEnd: burst?.endDate ?? null,
    yesterday: finite(row.spendYesterday),
    currentBurstIndex: row.currentBurstIndex,
    totalBursts: row.totalBursts,
    hasFactRows: row.impressions > 0 || row.videoViews > 0 || row.spendToDateLineTotal > 0,
    spendMode: programmaticSpendMode(row),
    kpiStatus: computeProgrammaticRowKpiStatus(row),
    channel: "programmatic",
    buyType: row.buyType || null,
    fixedCost: row.fixedCostMedia === true,
    ...(row.fixedCostFrom ? { fixedCostFrom: row.fixedCostFrom } : {}),
    impressions: finite(row.impressions),
    clicks: finite(row.clicks),
    ctr: row.ctr,
    cpm: row.cpm,
    views: finite(row.videoViews),
    remainingBurst: row.spendRemainingCurrentBurst,
    burstDays: row.burstDays,
    planBursts: planBurstsFromNormalised(row.bursts),
    rate: {
      bursts: row.bursts,
      budgetIncludesFees: row.budgetIncludesFees,
      feePct,
      oneNetMedia,
    },
    metrics,
    kpis,
  })
  return finishModel(draft)
}

/**
 * C-187 (Luke, 29 Nov 2026): the burst a multi-burst ad serving line paces on.
 * The burst holding `asOf`; between bursts the last finished one; before the
 * first burst the first. Null with no bursts.
 */
export function adServingPaceBurstIndex(
  bursts: ReadonlyArray<{ startDate: string; endDate: string }>,
  asOf: string,
): number | null {
  if (bursts.length === 0) return null
  const current = findCurrentBurstIndex([...bursts], asOf)
  if (current != null) return current
  const finished = bursts.findLastIndex((burst) => burst.endDate < asOf)
  return finished >= 0 ? finished : 0
}

export function lineCardFromAdServing(
  row: AdServingPacingCampaignRow,
  asOf: string,
): LineCardModel {
  const start = row.lineItemStartDate
  const end = row.lineItemEndDate
  const timePct = lineTimePct(start, end, asOf)
  // C-187 (1): a CPV line counts views; impressions stay on the card as a metric.
  const counted = (counts: { impressions: number; clicks: number; views?: number }) =>
    row.deliverableKind === "clicks"
      ? counts.clicks
      : row.deliverableKind === "views"
        ? (counts.views ?? 0)
        : counts.impressions
  const delivered = counted({ impressions: row.impressions, clicks: row.clicks, views: row.videoCompletes })
  const planned = row.deliverableTarget
  // C-187 (`burstDelivery` set only with `ad_serving_current_burst_pace` on):
  // a multi-burst line paces on its current burst, with that burst's own delivery.
  const paceIndex =
    row.burstDelivery && row.bursts.length > 1 ? adServingPaceBurstIndex(row.bursts, asOf) : null
  const paceBurst = paceIndex == null ? null : (row.bursts[paceIndex] ?? null)
  const burst = paceBurst ?? row.currentBurst
  const burstDelivered =
    paceIndex == null ? delivered : counted(row.burstDelivery?.[paceIndex] ?? { impressions: 0, clicks: 0, views: 0 })
  // P14: a package line with no unit target has no burst target either.
  const burstTarget = row.noUnitTarget ? null : (burst?.calculatedValue ?? null)
  const burstTimePct = burst ? lineTimePct(burst.startDate, burst.endDate, asOf) : 0
  const burstPct =
    burst && burstTarget != null && burstTarget > 0
      ? spendVsExpectedPct(burstDelivered, burstTarget, burstTimePct)
      : null
  const paceTarget = paceBurst ? Math.max(0, burstTarget ?? 0) : planned
  const paceTimePct = paceBurst ? burstTimePct : timePct
  const linePct = spendVsExpectedPct(burstDelivered, paceTarget, paceTimePct)
  const hasFactRows = row.impressions > 0 || row.clicks > 0
  const pace = resolveLinePace({
    timePct: paceTimePct,
    linePct,
    spend: burstDelivered,
    budget: paceTarget,
    start,
    asOf,
    hasFactRows,
    expected: computeExpectedSpend(paceTarget, paceTimePct / 100),
  })
  const sourceState = resolveSourceState({
    start,
    asOf,
    hasFactRows,
    inFlight: !start || asOf >= start,
  })
  const remainingLine = Math.max(0, planned - delivered)
  // B32: partner-reported counts (Channel Factory) are labelled as such, not CM360 verification.
  const partnerSource = adServingDeliverySourceShort(row.deliverySource)
  const draft: Draft = {
    client: row.clientName,
    ...(row.campaignEnded ? { ended: true } : {}),
    campaignName: row.campaignName,
    mba: row.mbaNumber,
    clientSlug: slugifyPlanClientName(row.clientName),
    lineItemId: row.lineItemId,
    platform: partnerSource ?? (row.platform || "CM360"),
    pace,
    kpiStatus: null,
    timePct,
    linePct,
    expectedToDate: 0,
    burstPct,
    spend: 0,
    budget: 0,
    burstSpend: null,
    burstBudget: null,
    remainingLine,
    perDayLeft: perDayLeftForWindow(remainingLine, start, end, asOf),
    perDayPlan: perDayPlanForWindow(planned, start, end),
    yesterday: 0,
    metrics: [
      { label: partnerSource ? "Impressions" : "Served impressions", value: formatCount(row.impressions) },
      { label: "Clicks", value: formatCount(row.clicks) },
      { label: "CTR", value: ratioOrDash(row.ctr) },
      { label: "Video completes", value: formatCount(row.videoCompletes) },
    ],
    kpis: [
      kpiChip({
        label: partnerSource ? PARTNER_REPORTED : "Verification only",
        delivered: partnerSource ?? "CM360",
        target: "",
        source: null,
        status: null,
      }),
    ],
    bursts: burstStates(row.totalBursts, row.currentBurstIndex),
    lineStart: start,
    lineEnd: end,
    targeting: row.creativeTargeting,
    spendMode: null,
    sourceState,
    burstMonth: burstMonthLabel(burst?.startDate),
    verificationOnly: true,
    channel: "ad-serving",
    buyType: null,
    fixedCost: false,
    impressions: finite(row.impressions),
    clicks: finite(row.clicks),
    ctr: row.ctr,
    cpc: null,
    cpm: null,
    conversions: null,
    views: finite(row.videoCompletes),
    remainingBurst: null,
    burstStart: burst?.startDate ?? null,
    burstEnd: burst?.endDate ?? null,
    burstDays: null,
    planBursts: planBurstsFromNormalised(row.bursts),
    _asOf: asOf,
    _burstEnd: burst?.endDate ?? null,
  }
  return finishModel(draft)
}

function directCurrentBurst(line: DirectLineItemRow): DirectLineItemRow["bursts"][number] | null {
  return (
    line.bursts.find((burst) => burst.status === "in_progress") ??
    line.bursts.find((burst) => burst.status.startsWith("completed")) ??
    null
  )
}

export function lineCardFromDirect(
  group: DirectCampaignGroup,
  line: DirectLineItemRow,
  asOf: string,
): LineCardModel {
  const assumed = lineIsAssumedSpend(line)
  const burst = directCurrentBurst(line)
  const currentIndex = burst ? line.bursts.findIndex((item) => item.burstIndex === burst.burstIndex) : null
  const start = line.bursts[0]?.startDate ?? group.campaignStartDate
  const end = line.bursts.at(-1)?.endDate ?? group.campaignEndDate
  const draft = spendDraft({
    client: group.clientName,
    campaignName: group.campaignName,
    mba: group.mbaNumber,
    lineItemId: line.lineItemId,
    platform: line.buyType || "Direct",
    asOf,
    start,
    end,
    targeting: line.lineItemName,
    spend: finite(line.totalReported),
    budget: finite(line.totalBudget),
    burstSpend: burst ? finite(burst.reportedSpend) : null,
    burstBudget: burst ? finite(burst.budget) : null,
    burstStart: burst?.startDate ?? null,
    burstEnd: burst?.endDate ?? null,
    yesterday: 0,
    currentBurstIndex: currentIndex != null && currentIndex >= 0 ? currentIndex : null,
    totalBursts: line.burstCount || line.bursts.length,
    hasFactRows: assumed
      ? line.daily.length > 0
      : line.totalReported > 0 || line.totalActual > 0,
    spendMode: assumed ? "assumed" : "reported",
    kpiStatus: null,
    channel: "direct",
    buyType: line.buyType || null,
    fixedCost: !assumed,
    remainingBurst: burst ? burst.budget - burst.reportedSpend : null,
    rate: {
      bursts: line.bursts.map((item) => ({
        startDate: item.startDate,
        endDate: item.endDate,
        budget: item.budget,
      })),
      budgetIncludesFees: false,
      feePct: 0,
    },
    planBursts: line.bursts.map((item) => ({
      index: item.burstIndex,
      start: item.startDate,
      end: item.endDate,
      budget: item.budget,
      calculatedValue: item.expectedDeliverables,
      reportedSpend: item.reportedSpend,
    })),
    metrics: [
      { label: assumed ? ASSUMED_SPEND_LABEL : "Reported", value: formatWholeMoney(line.totalReported) },
      { label: "Actual platform", value: formatWholeMoney(line.totalActual) },
      { label: "Buy type", value: line.buyType || "—" },
      { label: "Variance", value: formatWholeMoney(line.variance) },
    ],
    kpis: [],
  })
  return finishModel(draft)
}

export function lineCardsFromDirectGroup(
  group: DirectCampaignGroup,
  asOf: string,
): LineCardModel[] {
  return group.lineItems.map((line) => lineCardFromDirect(group, line, asOf))
}

/** Point a line card at its reconciled dollar expected and refresh the pace percent. */
export function withReconciledLineExpected(
  card: LineCardModel,
  expected: number,
  asOf: string,
): LineCardModel {
  if (card.verificationOnly) return card
  const linePct = expected > 0 ? (card.spend / expected) * 100 : card.spend > 0 ? 100 : 0
  const pace = resolveLinePace({
    timePct: card.timePct,
    linePct,
    spend: card.spend,
    budget: card.budget,
    start: card.lineStart,
    asOf,
    hasFactRows: card.sourceState === "reporting" || card.spend > 0,
    expected,
  })
  const why = card.why.replace(/(\d+)% of expected/g, `${Math.round(linePct)}% of expected`)
  return { ...card, linePct, pace, expectedToDate: expected, why }
}
