/**
 * Map an ingest proposal onto SavePlanLineItem[] + panel rows.
 * Never mints line_item_id here — assignStableLineItemNumbers stamps them.
 */

import type { LineChannel } from "@/db/schema"
import type { SavePlanLineItem } from "@/lib/data/savePlan"
import { MEDIA_TYPE_ID_CODES } from "@/lib/mediaplan/lineItemIds"
import { assignStableLineItemNumbers } from "@/lib/mediaplan/lineItemOrder"
import { serializeBurstsJson } from "@/lib/mediaplan/serializeBurstsJson"
import type {
  IngestProposal,
  ProposedLineItem,
  ProposedPanel,
} from "@/lib/mediaplans/ingest/proposeLineItems"
import type { GridSemantics } from "@/lib/mediaplans/ingest/publisherProfileConfig"
import { resolveControlledBuyType, resolveControlledFormat } from "@/lib/mediaplans/ingest/resolveControlledOoh"
import type { ResolvedControlledValue } from "@/lib/mediaplans/ingest/templateCoverage"

export type IngestPanelFlightRow = {
  periodStart: string
  periodEnd: string
  isLive: boolean
  isBonus: boolean
  /** Not persisted — review / tests only. */
  periodCount: number
}

export type IngestPanelRow = {
  lineItemId: string
  mbaNumber: string
  buyGranularity: "panel" | "pack"
  latitude: string | null
  longitude: string | null
  publisherFormatName: string | null
  state: string | null
  siteNumber: string | null
  addressOrPackDetails: string | null
  suburb: string | null
  postcode: string | null
  direction: string | null
  geography: string | null
  format: string | null
  size: string | null
  orientation: string | null
  digitalSpec: string | null
  illumination: string | null
  digitalOperatingHours: string | null
  rotationSeconds: string | null
  advertiserShare: string | null
  panelName: string | null
  villageName: string | null
  panelWeight: string | null
  sourcePublisher: string | null
  sourceRowRef: string | null
  /** Unmapped publisher columns — never discarded. */
  rawExtras: Record<string, string>
  flights: IngestPanelFlightRow[]
}

function channelForMediaType(mediaType: string): LineChannel {
  const t = mediaType.trim().toLowerCase()
  if (t === "radio") return "radio"
  return "ooh"
}

type MediaCode = (typeof MEDIA_TYPE_ID_CODES)[keyof typeof MEDIA_TYPE_ID_CODES]

function mediaCodeForChannel(channel: LineChannel): MediaCode {
  if (channel === "radio") return MEDIA_TYPE_ID_CODES.radio
  return MEDIA_TYPE_ID_CODES.ooh
}

function mediaTypeKeyForChannel(channel: LineChannel): "radio" | "ooh" {
  if (channel === "radio") return "radio"
  return "ooh"
}

function str(v: unknown): string | null {
  if (v == null) return null
  const s = String(v).trim()
  return s ? s : null
}

function firstDescriptor(
  item: ProposedLineItem,
  keys: string[],
): string | null {
  for (const k of keys) {
    const fromGroup = str(item.grouping[k])
    if (fromGroup) return fromGroup
  }
  for (const p of item.panels) {
    for (const k of keys) {
      const fromPanel = str(p.descriptors[k])
      if (fromPanel) return fromPanel
    }
  }
  return null
}

function oohTypeForLine(item: ProposedLineItem): string {
  for (const p of item.panels) {
    if (str(p.descriptors.digital_spec) || str(p.descriptors.rotation_seconds)) {
      return "Digital"
    }
  }
  return ""
}

/** Media-type default when the file has no buy-type column. Fallback, not the rule. */
function buyTypeForMedia(mediaType: string): string {
  return mediaType === "radio" ? "spots" : "fixed_cost"
}

function isBonusBookingStatus(status: string): boolean {
  return status === "bonus" || status === "bonus_display"
}

/**
 * When the file supplied no buy type, infer from burst booking_status — never
 * from amount. A paid line at $0 is a money defect, not bonus.
 *
 * Mixed paid + bonus on one source row stay at the media fallback (OOH
 * fixed_cost). Bonus bursts already carry media_amount 0, so the money is
 * right; the line is a paid line that also got bonus weeks. Deliberate, not
 * an oversight.
 */
function buyTypeFromBookingStatus(
  item: ProposedLineItem,
  fallback: string,
): string {
  if (item.bursts.length === 0) return fallback
  const allBonus = item.bursts.every((b) =>
    isBonusBookingStatus(b.booking_status),
  )
  return allBonus ? "bonus" : fallback
}

/** Same buyType stampProposalForSave writes — SF-5, never amount. */
export function stampedBuyTypeForProposalLine(
  item: ProposedLineItem,
  mediaType: "radio" | "ooh",
  resolvedControlled?: ResolvedControlledValue[],
): string {
  if (item.package_role) return item.package_role
  const sourcedBuyType = firstDescriptor(item, ["buy_type", "buyType"])
  const { buyType: resolvedBuyType } = resolveLineBuyType(
    item,
    mediaType,
    resolvedControlled,
  )
  return sourcedBuyType
    ? resolvedBuyType
    : buyTypeFromBookingStatus(item, resolvedBuyType)
}

/** SF-5 bonus lines on the staged proposal — not a prompt re-sum. */
export function countBonusLineItemsFromProposal(
  proposal: IngestProposal,
  resolvedControlled?: ResolvedControlledValue[],
): number {
  const mediaType = mediaTypeKeyForChannel(
    channelForMediaType(proposal.media_type),
  )
  let n = 0
  for (const item of proposal.line_items) {
    if (
      stampedBuyTypeForProposalLine(item, mediaType, resolvedControlled) ===
      "bonus"
    ) {
      n++
    }
  }
  return n
}

function resolveLineBuyType(
  item: ProposedLineItem,
  mediaType: "radio" | "ooh",
  resolvedControlled?: ResolvedControlledValue[],
): { buyType: string; unresolvedRaw: string | null } {
  const candidate = firstDescriptor(item, ["buy_type", "buyType"])
  if (!candidate) {
    return { buyType: buyTypeForMedia(mediaType), unresolvedRaw: null }
  }
  const resolved =
    lookupResolvedCanonical(resolvedControlled, "buyType", candidate) ??
    resolveControlledBuyType(candidate)
  if (resolved) {
    return { buyType: resolved, unresolvedRaw: null }
  }
  // Sourced but unresolvable — raise a value card (IG-2/IG-3). Never fall back.
  return { buyType: candidate, unresolvedRaw: candidate }
}

function headerKey(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase()
}

function lookupResolvedCanonical(
  resolved: ResolvedControlledValue[] | undefined,
  fieldId: string,
  raw: string | null,
): string | null {
  if (!raw || !resolved?.length) return null
  const key = headerKey(raw)
  return (
    resolved.find(
      (row) => row.fieldId === fieldId && headerKey(row.raw) === key,
    )?.canonical ?? null
  )
}

function attrsForLine(
  item: ProposedLineItem,
  mediaType: "radio" | "ooh",
  buyGranularity: "panel" | "pack",
  sheetName: string,
  publisherName: string,
  resolvedControlled?: ResolvedControlledValue[],
  unresolvedBuyTypeRaw?: string | null,
): Record<string, unknown> {
  const groupingFormat = str(item.grouping.format)
  const groupingPublisherFormat = str(item.grouping.publisher_format_name)
  const panelPublisherFormat = firstDescriptor(item, ["publisher_format_name"])
  const panelFormat = firstDescriptor(item, ["format"])
  const formatCandidate =
    groupingFormat ?? groupingPublisherFormat ?? panelPublisherFormat ?? panelFormat
  const resolvedFormat =
    lookupResolvedCanonical(resolvedControlled, "format", formatCandidate) ??
    lookupResolvedCanonical(resolvedControlled, "format", groupingFormat) ??
    lookupResolvedCanonical(resolvedControlled, "format", panelFormat) ??
    (formatCandidate
      ? resolveControlledFormat(formatCandidate, publisherName)
      : null)
  const publisherFormatName =
    groupingPublisherFormat ??
    panelPublisherFormat ??
    (formatCandidate && formatCandidate !== resolvedFormat ? formatCandidate : null)
  const network =
    str(item.grouping.network) ??
    firstDescriptor(item, ["network"]) ??
    publisherName
  const attrs: Record<string, unknown> = {
    network,
    ingest_grouping: item.grouping,
    ingest_sheet: sheetName,
    buy_granularity: buyGranularity,
  }
  if (mediaType === "ooh") {
    attrs.format = resolvedFormat
    if (resolvedFormat == null && formatCandidate) {
      attrs.format_unresolved_raw = formatCandidate
    }
    if (publisherFormatName) {
      attrs.publisher_format_name = publisherFormatName
    }
  }
  if (mediaType === "radio") {
    attrs.station = firstDescriptor(item, ["station"])
    attrs.placement = firstDescriptor(item, ["media_description", "daypart"])
    attrs.duration = firstDescriptor(item, ["length", "duration"])
  } else {
    attrs.type = oohTypeForLine(item)
    attrs.placement = firstDescriptor(item, ["placement"])
    attrs.size = firstDescriptor(item, ["size"])
  }
  if (unresolvedBuyTypeRaw) {
    attrs.buyType_unresolved_raw = unresolvedBuyTypeRaw
  }
  const bonusWeeks = item.bursts
    .filter((b) => isBonusBookingStatus(b.booking_status))
    .reduce((s, b) => s + (b.quantity || 0), 0)
  if (bonusWeeks > 0) {
    attrs.bonus_weeks = bonusWeeks
  }
  return attrs
}

function burstBuyAmount(
  b: ProposedLineItem["bursts"][number],
  gridSemantics: GridSemantics | undefined,
  unitRate: number | null | undefined,
): string {
  if (gridSemantics === "count") return String(b.quantity)
  // status_matrix, currency, or missing (never infer from media type).
  if (unitRate != null) return String(unitRate)
  return ""
}

function burstFromProposed(
  b: ProposedLineItem["bursts"][number],
  buyType: string,
  gridSemantics: GridSemantics | undefined,
  unitRate: number | null | undefined,
) {
  const buyAmount = burstBuyAmount(b, gridSemantics, unitRate)
  const burstBuyType = isBonusBookingStatus(b.booking_status) ? "bonus" : buyType
  const paidWeeks = isBonusBookingStatus(b.booking_status) ? 0 : b.quantity
  const [serialized] = serializeBurstsJson({
    bursts: [
      {
        budget: b.media_amount,
        buyAmount,
        startDate: b.start_date ?? "",
        endDate: b.end_date ?? "",
        calculatedValue: paidWeeks,
      },
    ],
    feePct: 0,
    budgetIncludesFees: false,
    clientPaysForMedia: false,
    buyType: burstBuyType,
  })
  return {
    startDate: serialized?.startDate ?? b.start_date ?? "",
    endDate: serialized?.endDate ?? b.end_date ?? "",
    budget: serialized?.budget ?? String(b.media_amount ?? ""),
    buyAmount: serialized?.buyAmount ?? buyAmount,
    calculatedValue: serialized?.calculatedValue ?? paidWeeks,
    mediaAmount: serialized?.mediaAmount,
    feeAmount: serialized?.feeAmount,
    buyType: burstBuyType,
  }
}

function labelForLine(item: ProposedLineItem): string {
  const parts = [
    item.grouping.site_number,
    item.grouping.panel_name,
    item.grouping.station,
    item.grouping.format,
    item.grouping.state,
    item.grouping.market,
    item.grouping.media_description,
    item.grouping.daypart,
  ].filter(Boolean)
  return parts.join(" · ") || "Imported line"
}

function marketForLine(item: ProposedLineItem): string | null {
  return (
    item.grouping.market ||
    item.grouping.state ||
    item.grouping.geography ||
    null
  )
}

function numStr(v: unknown): string | null {
  const s = str(v)
  if (!s) return null
  const n = Number(s.replace(/[^0-9.-]+/g, ""))
  return Number.isFinite(n) ? String(n) : s
}

export function proposedPanelToRow(
  panel: ProposedPanel,
  args: {
    lineItemId: string
    mbaNumber: string
    buyGranularity: "panel" | "pack"
    fallbackPublisherFormatName?: string | null
  },
): IngestPanelRow {
  const d = panel.descriptors
  return {
    lineItemId: args.lineItemId,
    mbaNumber: args.mbaNumber.toLowerCase(),
    buyGranularity: args.buyGranularity,
    latitude: numStr(d.latitude),
    longitude: numStr(d.longitude),
    publisherFormatName:
      str(d.publisher_format_name) ?? str(args.fallbackPublisherFormatName),
    state: str(d.state),
    siteNumber: str(d.site_number),
    addressOrPackDetails: str(d.address_or_pack_details),
    suburb: str(d.suburb),
    postcode: str(d.postcode),
    direction: str(d.direction),
    geography: str(d.geography),
    format: str(d.format),
    size: str(d.size),
    orientation: str(d.orientation),
    digitalSpec: str(d.digital_spec),
    illumination: str(d.illumination),
    digitalOperatingHours: str(d.digital_operating_hours),
    rotationSeconds: numStr(d.rotation_seconds),
    advertiserShare: numStr(d.advertiser_share),
    panelName: str(d.panel_name),
    villageName: str(d.village_name),
    panelWeight: numStr(d.panel_weight),
    sourcePublisher: panel.source_publisher || null,
    sourceRowRef: panel.source_row_ref || null,
    rawExtras: { ...panel.raw_unmapped },
    flights: (panel.flights ?? []).map((f) => ({
      periodStart: f.period_start,
      periodEnd: f.period_end,
      isLive: f.is_live,
      isBonus: f.is_bonus,
      periodCount: f.period_count,
    })),
  }
}

/**
 * Convert proposal → SavePlanLineItem[] with stable IDs, plus panel rows
 * keyed by those IDs. Does not call savePlanVersion.
 */
export function stampProposalForSave(
  proposal: IngestProposal,
  mbaNumber: string,
  resolvedControlled?: ResolvedControlledValue[],
  /** Plan line id floors (code -> highest number any version used). */
  lineIdFloors?: Record<string, number> | null,
): {
  lineItems: SavePlanLineItem[]
  panels: IngestPanelRow[]
} {
  const channel = channelForMediaType(proposal.media_type)
  const mediaType = mediaTypeKeyForChannel(channel)
  const code = mediaCodeForChannel(channel)

  const stubs = proposal.line_items.map((item, index) => {
    const { unresolvedRaw } = resolveLineBuyType(
      item,
      mediaType,
      resolvedControlled,
    )
    // File-supplied buy type (IG-4) wins. Otherwise all-bonus / all
    // bonus_display stamps bonus; mixed and paid keep the media fallback.
    const buyType = stampedBuyTypeForProposalLine(
      item,
      mediaType,
      resolvedControlled,
    )
    const mediaSum = item.bursts.reduce((s, b) => s + (b.media_amount || 0), 0)
    const buyGranularity: "panel" | "pack" =
      item.panels.length > 1 ? "pack" : "panel"
    const boughtRate = item.bought_rate
    const attrs = attrsForLine(
      item,
      mediaType,
      buyGranularity,
      proposal.sheet_name,
      proposal.publisher_name,
      resolvedControlled,
      unresolvedRaw,
    )
    if (boughtRate != null) {
      attrs.unitRate = String(boughtRate)
    }
    const line: SavePlanLineItem & {
      line_item_id?: string
      lineItemId?: string
      line_item?: number
    } = {
      lineItemId: "", // stamped below
      channel,
      mediaType,
      market: marketForLine(item),
      buyingDemo: firstDescriptor(item, ["buying_demo", "buyingDemo"]),
      publisher: proposal.publisher_name,
      buyType,
      rate: boughtRate ?? 0,
      enteredAmount: mediaSum,
      budgetIncludesFees: false,
      clientPaysForMedia: false,
      noAdserving: true,
      feePct: 0,
      approval: "approved",
      label: labelForLine(item),
      position: index + 1,
      bursts: item.bursts.map((b) =>
        burstFromProposed(b, buyType, proposal.grid_semantics, boughtRate),
      ),
      attrs,
    }
    return line
  })

  // Number above every id any version of the plan used (never reuse).
  const stamped = assignStableLineItemNumbers(stubs, mbaNumber, code, {
    floor: lineIdFloors?.[code] ?? 0,
  })

  const panels: IngestPanelRow[] = []
  for (let i = 0; i < proposal.line_items.length; i++) {
    const item = proposal.line_items[i]!
    const lineItemId = String(stamped[i]!.lineItemId)
    const buyGranularity: "panel" | "pack" =
      item.panels.length > 1 ? "pack" : "panel"
    const groupingFormat = str(item.grouping.format)
    const groupingPublisherFormat = str(item.grouping.publisher_format_name)
    const resolvedGrouping =
      lookupResolvedCanonical(resolvedControlled, "format", groupingFormat) ??
      (groupingFormat
        ? resolveControlledFormat(groupingFormat, proposal.publisher_name)
        : null)
    const fallbackPublisherFormatName =
      groupingPublisherFormat ??
      (groupingFormat && groupingFormat !== resolvedGrouping
        ? groupingFormat
        : null)
    for (const p of item.panels) {
      panels.push(
        proposedPanelToRow(p, {
          lineItemId,
          mbaNumber,
          buyGranularity,
          fallbackPublisherFormatName,
        }),
      )
    }
  }

  return {
    lineItems: stamped.map((s) => ({
      lineItemId: String(s.lineItemId),
      channel: s.channel,
      mediaType: s.mediaType,
      market: s.market,
      buyingDemo: s.buyingDemo,
      publisher: s.publisher,
      buyType: s.buyType,
      rate: s.rate,
      enteredAmount: s.enteredAmount,
      budgetIncludesFees: s.budgetIncludesFees,
      clientPaysForMedia: s.clientPaysForMedia,
      noAdserving: s.noAdserving,
      feePct: s.feePct,
      approval: s.approval,
      label: s.label,
      position: s.position,
      bursts: s.bursts,
      attrs: s.attrs,
    })),
    panels,
  }
}
