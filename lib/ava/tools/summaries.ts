import { cpc, cpm, ctr } from "@/lib/money/rates"
import type { MediaContainerLineItem } from "@/lib/api/media-containers"
import type { PlanningAudienceRow } from "@/lib/planning/audienceTypes"
import type { MediaContainerBestPractice } from "@/lib/types/publisher"
import type { CreativeAsset } from "@/lib/creative/types"
import type { PlanningMethodologyRow } from "@/lib/planning/types"
import { getTemplate } from "@/lib/naming/templates"
import { composeName } from "@/lib/naming/compose"
import { getClientDisplayName, slugifyClientNameForUrl } from "@/lib/clients/slug"
import { PLATFORM_ACCOUNT_PLATFORMS, pickMetaPageId, type PlatformAccountPlatform } from "@/lib/clients/platformAccounts"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { CHANNEL_CLIENT_FEE_FIELDS, clientFeeOnDate, LEGACY_CLIENT_FEE_FIELDS } from "@/lib/finance/clientFeeChannels"
import { asNumber, asString, capList, LIST_CAP, truncateText } from "./helpers"

/** The 8 original fee fields, then the 12 from 0113 (CLIENT_FEE_CHANNELS, B22). */
const FEE_KEYS = [...LEGACY_CLIENT_FEE_FIELDS, ...CHANNEL_CLIENT_FEE_FIELDS]

/** Active client_platform_accounts rows, as listActivePlatformAccounts returns them. */
export type ClientSummaryPlatformAccount = {
  platform: string
  accountRef?: string | null
  active?: boolean | null
}

/** Canonical Ava tool names — keep in sync with registry registration order. */
export const AVA_TOOL_NAMES = [
  "get_media_plan_summary",
  "apply_form_patch",
  "apply_parsed_plan",
  "get_pending_ingest_review",
  "accept_ingest_proposal",
  "load_ingest_into_form",
  "adjust_line_items",
  "calculate_media_math",
  "get_client_details",
  "get_campaign_context",
  "get_saved_audiences",
  "get_best_practice",
  "get_naming_rules",
  "get_creative_assets",
  "get_brand_assets",
  "get_methodology",
  "get_pacing_snapshot",
  "get_delivery_snapshot",
  "get_platform_specs",
  "start_mi_interview",
  "generate_mi_workbook",
  "generate_naming_workbook",
  "load_skill",
  "generate_performance_report",
  "get_client_brain",
  "save_client_brain",
  "get_client_insights",
  "get_campaign_insights",
  "query_campaign_lines",
  "query_schedule_months",
  "search_line_items",
  "query_finance_summary",
  "query_xero_status",
  "run_scenario",
  "preview_billing_revision",
  "query_true_up",
  "query_data",
  "search_client_files",
  "get_client_codex_context",
  "get_pacing_attention",
  "get_my_data_quality_items",
  "get_month_end_status",
  "get_my_priorities",
  "propose_codex_task",
  "propose_mail_draft",
  "draft_plan_outline",
  "propose_plan_edits",
  "get_my_suggestions",
] as const

/**
 * platformIdsPopulated is keyed by platform account type (meta_ads, google_ads, ...)
 * and says whether the client has an active platform account there. The legacy
 * clients.id* columns are not read, except idmeta as the meta_page fallback
 * (same as creative). platformAccountsLoaded is false when the accounts could not be read.
 */
export function summariseClientDetails(
  raw: Record<string, unknown>,
  platformAccounts?: readonly ClientSummaryPlatformAccount[] | null,
  /** Melbourne civil date for the fees (C-384): the dated rate when the row carries `fee_rate_changes`. */
  onDate: string = getMelbourneTodayISO(),
) {
  const name = getClientDisplayName(raw)
  const fees: Record<string, unknown> = {}
  for (const key of FEE_KEYS) {
    const value = clientFeeOnDate(raw, key, onDate)
    if (value != null && value !== "") fees[key] = value
  }
  const linked = new Set<string>()
  for (const row of platformAccounts ?? []) {
    if (row.active === false) continue
    if (String(row.accountRef ?? "").trim() === "") continue
    linked.add(row.platform)
  }
  const platformIds = {} as Record<PlatformAccountPlatform, boolean>
  for (const platform of PLATFORM_ACCOUNT_PLATFORMS) {
    platformIds[platform] = linked.has(platform)
  }
  platformIds.meta_page = pickMetaPageId(platformAccounts ?? null, raw.idmeta) !== ""
  return {
    id: raw.id ?? null,
    name,
    slug: slugifyClientNameForUrl(name) || null,
    brand_colour: asString(raw.brand_colour) ?? null,
    mbaidentifier: asString(raw.mbaidentifier) ?? null,
    fees,
    platformIdsPopulated: platformIds,
    platformAccountsLoaded: Array.isArray(platformAccounts),
  }
}

export function summariseLineItem(channel: string, item: MediaContainerLineItem) {
  const budget =
    asNumber(item.totalMedia) ??
    asNumber(item.grossMedia) ??
    asNumber(item.budget) ??
    asNumber(item.spend) ??
    asNumber(item.investment) ??
    null
  return {
    id: item.id ?? null,
    line_item_id: asString(item.line_item_id) ?? asString(item.lineItemId) ?? null,
    channel,
    publisher:
      asString(item.publisher) ??
      asString(item.publisher_name) ??
      asString(item.platform) ??
      null,
    budget,
    name: truncateText(
      asString(item.placement) ?? asString(item.name) ?? asString(item.line_item_name) ?? "",
      120,
    ),
  }
}

export function summariseAudience(row: PlanningAudienceRow) {
  let definitionSummary = ""
  try {
    definitionSummary = truncateText(JSON.stringify(row.definition_json ?? null), 200)
  } catch {
    definitionSummary = "[unserializable]"
  }
  return {
    id: row.id,
    name: truncateText(row.name, 120),
    clients_id: row.clients_id,
    mba_number: row.mba_number ?? null,
    size: row.composed_wc,
    client_visible: row.client_visible,
    definitionSummary,
  }
}

export function summariseBestPractice(row: MediaContainerBestPractice) {
  const sections =
    row.best_practice && Array.isArray(row.best_practice.sections)
      ? row.best_practice.sections.map((s) => ({
          heading: truncateText(s.heading, 80),
          items: (s.items ?? []).slice(0, 8).map((i) => truncateText(i, 160)),
        }))
      : []
  return {
    id: row.id,
    media_container: row.media_container,
    is_active: row.is_active,
    sections,
  }
}

export function summariseNamingRules(
  platform: string,
  level: string,
  values: Record<string, string>,
) {
  const template = getTemplate(platform, level)
  if (!template) {
    return {
      error: `No naming template for platform="${platform}" level="${level}".`,
      elementOrder: [] as string[],
      preview: null as string | null,
    }
  }
  const elementOrder = template.elements.map((el) =>
    el.source === "literal" ? `lit:${el.literal ?? el.key}` : `${el.source}:${el.key}`,
  )
  let preview: string | null = null
  let composeError: string | null = null
  try {
    preview = composeName(template, values)
  } catch (err) {
    composeError = err instanceof Error ? err.message : String(err)
  }
  return {
    platform: template.platform,
    level: template.level,
    elementOrder,
    preview,
    composeError,
    valuesUsed: values,
  }
}

export function summariseCreativeAsset(asset: CreativeAsset) {
  return {
    id: asset.id,
    name: truncateText(asset.asset_name || asset.original_filename, 120),
    mime: asset.mime_type,
    width_px: asset.width_px,
    height_px: asset.height_px,
    line_item_id: asset.line_item_id,
    status: asset.status,
  }
}

export function summariseMethodology(row: PlanningMethodologyRow) {
  return {
    methodology_id: row.methodology_id,
    title: truncateText(row.title, 120),
    formula: truncateText(row.formula_text, 400),
    source: truncateText(row.data_source, 120),
    description: truncateText(row.description, 240),
  }
}

export type CompactPacingRow = {
  channel: string
  mbaNumber: string
  clientName: string
  campaignName: string
  lineItemId: string
  status: string
  spendToDate: number | null
  budget: number | null
  /** Campaign ended before the view day (listed for a week after its end). Spend vs full budget. */
  ended?: boolean
  /**
   * B32: set only on a Direct Booked row whose counts are partner-reported,
   * e.g. "Partner-reported (Channel Factory)", not CM360 verification.
   */
  deliverySource?: string
}

function matchesClientFilter(row: CompactPacingRow, clientSlug?: string): boolean {
  if (!clientSlug) return true
  const want = slugifyClientNameForUrl(clientSlug)
  const got = slugifyClientNameForUrl(row.clientName)
  return Boolean(want && got && want === got)
}

function matchesMbaFilter(row: CompactPacingRow, mba?: string): boolean {
  if (!mba) return true
  return row.mbaNumber.trim().toLowerCase() === mba.trim().toLowerCase()
}

export function summarisePacingSnapshot(args: {
  asOfDate: string
  /** Last day counted (P1). Spend and status stop here. */
  countToDate?: string
  planSummary: string
  rows: CompactPacingRow[]
  clientSlug?: string
  mbaNumber?: string
}) {
  const filtered = args.rows.filter(
    (r) => matchesClientFilter(r, args.clientSlug) && matchesMbaFilter(r, args.mbaNumber),
  )
  const { items, truncated } = capList(filtered, 40)
  const byStatus: Record<string, number> = {}
  for (const r of filtered) {
    byStatus[r.status] = (byStatus[r.status] ?? 0) + 1
  }
  return {
    asOfDate: args.asOfDate,
    ...(args.countToDate ? { countedTo: args.countToDate } : {}),
    clientSlug: args.clientSlug ?? null,
    mbaNumber: args.mbaNumber ?? null,
    planSummary: truncateText(args.planSummary, 1200),
    rowCount: filtered.length,
    truncated,
    statusCounts: byStatus,
    rows: items,
  }
}

export type DeliveryLineSnapshot = {
  lineItemId: string
  name: string
  plannedBudget: number | null
  plannedUnits: number | null
  /** Plan deliverables. The AVA summary strips these before it returns a line. */
  plannedImpressions?: number | null
  plannedClicks?: number | null
  plannedViews?: number | null
  /** Plan buy type, trimmed and lowercased. The AVA summary strips this. */
  buyType?: string | null
  /**
   * Plan buy rate: burst `buyAmount`, weighted by burst media. On a CPV buy
   * this is the plan CPV (the CPV target). The AVA summary strips this.
   */
  planBuyRate?: number | null
  /** Client label from the plan line. The AVA summary strips this. `name` stays the line id. */
  label?: string | null
  startDate: string | null
  endDate: string | null
  spendToDate: number
  impressions: number
  clicks: number
  results: number
  video3sViews: number
  cpm: number | null
  ctr: number | null
  cpc: number | null
  expectedSpendToDate?: number | null
  /**
   * Channel delivery-schedule slice allocated by `lineExpectedNetToDate`
   * (planned media when that sum is 0). The weight is the burst figure at the
   * window end, minus the day before the window start.
   */
  expectedNetToDate?: number | null
  noDeliveryRows: boolean
  deliveryState: "reported" | "no_rows_yet" | "no_source" | "spend_only" | "assumed"
  /**
   * How `spendToDate` was derived. UI labels come from this flag.
   * Omitted when the line has no dollar.
   */
  spendMode?: "estimated" | "actual" | "reported" | "assumed"
}

export type DeliveryChannelGroup = {
  group: string
  lines: DeliveryLineSnapshot[]
  totals: {
    spendToDate: number
    impressions: number
    clicks: number
    results: number
    video3sViews: number
    plannedBudget: number | null
    cpm: number | null
    ctr: number | null
    cpc: number | null
  }
}

export const DELIVERY_SNAPSHOT_TOTALS_NOTE =
  "Copy expectedSpendToDate, behindBy, daysElapsed and daysInCampaign — they are the Where we are strip figures. Delivered and expected both run to deliveredThrough (Melbourne yesterday, capped at the campaign end); say delivery is to that day. Do not recompute as budget × elapsed. Delivered spend includes reported spend, spend_only spend, and assumed spend. Assumed spend is booked media assumed delivered to plan, not reported. CPM, CPC and CTR use reported or estimated delivery spend only."

function deliveryStateNote(
  state: DeliveryLineSnapshot["deliveryState"],
): string | undefined {
  if (state === "no_source") return "has no delivery reporting connected yet"
  if (state === "no_rows_yet") return "has not reported yet"
  if (state === "spend_only") {
    return "spend is fixed-cost accrual; no delivery reporting connected"
  }
  if (state === "assumed") {
    return "assumed spend is booked media assumed delivered to plan, not reported"
  }
  return undefined
}

function countsTowardDeliveredSpend(state: DeliveryLineSnapshot["deliveryState"]): boolean {
  return state === "reported" || state === "spend_only"
}

function lineForSummary(line: DeliveryLineSnapshot): DeliveryLineSnapshot {
  const {
    plannedImpressions: _impressions,
    plannedClicks: _clicks,
    plannedViews: _views,
    buyType: _buyType,
    planBuyRate: _planBuyRate,
    label: _label,
    ...rest
  } = line
  return rest
}

function blankUnreportedLine(line: DeliveryLineSnapshot) {
  const name = truncateText(line.name, 80)
  const publicLine = lineForSummary(line)
  if (line.deliveryState === "reported") {
    return { ...publicLine, name }
  }
  if (line.deliveryState === "spend_only" || line.deliveryState === "assumed") {
    return {
      ...publicLine,
      name,
      impressions: null,
      clicks: null,
      results: null,
      video3sViews: null,
      cpm: null,
      ctr: null,
      cpc: null,
      deliveryNote: deliveryStateNote(line.deliveryState),
    }
  }
  return {
    ...publicLine,
    name,
    spendToDate: null,
    impressions: null,
    clicks: null,
    results: null,
    video3sViews: null,
    cpm: null,
    ctr: null,
    cpc: null,
    deliveryNote: deliveryStateNote(line.deliveryState),
  }
}

function positiveSpend(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0
}

function sumReportedTotals(lines: DeliveryLineSnapshot[]) {
  const totals = {
    spendToDate: 0,
    assumedSpend: 0,
    impressions: 0,
    clicks: 0,
    results: 0,
    video3sViews: 0,
    plannedBudget: null as number | null,
    cpm: null as number | null,
    ctr: null as number | null,
    cpc: null as number | null,
  }
  let planned = 0
  let hasBudget = false
  let rateSpend = 0
  for (const line of lines) {
    if (line.deliveryState === "assumed") {
      const spend = positiveSpend(line.spendToDate)
      totals.assumedSpend += spend
      totals.spendToDate += spend
      if (typeof line.plannedBudget === "number") {
        planned += line.plannedBudget
        hasBudget = true
      }
      continue
    }
    if (!countsTowardDeliveredSpend(line.deliveryState)) continue
    const spend = positiveSpend(line.spendToDate)
    totals.spendToDate += spend
    rateSpend += spend
    if (line.deliveryState === "reported") {
      totals.impressions += line.impressions
      totals.clicks += line.clicks
      totals.results += line.results
      totals.video3sViews += line.video3sViews
    }
    if (typeof line.plannedBudget === "number") {
      planned += line.plannedBudget
      hasBudget = true
    }
  }
  totals.plannedBudget = hasBudget ? planned : null
  if (totals.impressions > 0) {
    totals.cpm = cpm(rateSpend, totals.impressions)
    totals.ctr = ctr(totals.clicks, totals.impressions)
  }
  if (totals.clicks > 0) {
    totals.cpc = cpc(rateSpend, totals.clicks)
  }
  return totals
}

export function summariseDeliverySnapshot(args: {
  asOf: string
  window: { startDate: string | null; endDate: string | null }
  mbaNumber: string
  versionNumber: number | null
  channels: DeliveryChannelGroup[]
  planTotals: DeliveryChannelGroup["totals"]
  expectedSpendToDate?: number
  behindBy?: number
  daysElapsed?: number
  daysInCampaign?: number
  daysRemaining?: number
}) {
  const allLines = args.channels.flatMap((ch) => ch.lines)
  const reportedTotals = sumReportedTotals(allLines)
  const channels = args.channels.map((ch) => {
    const { items, truncated } = capList(ch.lines, LIST_CAP)
    return {
      group: ch.group,
      lineCount: ch.lines.length,
      truncated,
      totals: sumReportedTotals(ch.lines),
      lines: items.map(blankUnreportedLine),
    }
  })
  return {
    asOf: args.asOf,
    window: args.window,
    mbaNumber: args.mbaNumber,
    versionNumber: args.versionNumber,
    channels,
    planTotals: {
      ...args.planTotals,
      spendToDate: reportedTotals.spendToDate,
      impressions: reportedTotals.impressions,
      clicks: reportedTotals.clicks,
      results: reportedTotals.results,
      video3sViews: reportedTotals.video3sViews,
      cpm: reportedTotals.cpm,
      ctr: reportedTotals.ctr,
      cpc: reportedTotals.cpc,
      assumedSpend: reportedTotals.assumedSpend,
    },
    reportedTotals,
    liveLineBudgetTotal: args.planTotals.plannedBudget,
    liveLineBudgetNote: "sum of live line budgets — use this in What was planned, not the MBA booked total",
    expectedSpendToDate: args.expectedSpendToDate ?? null,
    behindBy: args.behindBy ?? null,
    daysElapsed: args.daysElapsed ?? null,
    daysInCampaign: args.daysInCampaign ?? null,
    daysRemaining: args.daysRemaining ?? null,
    reportedTotalsNote: DELIVERY_SNAPSHOT_TOTALS_NOTE,
  }
}
