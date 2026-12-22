/**
 * Rebuild generateMediaPlan inputs from a persisted published version.
 * Same hydrate + explode path the edit page uses, without a second bursts parser.
 */

import { readFileSync } from "node:fs"
import { join } from "node:path"
import { format, parseISO } from "date-fns"

import { PersistedDocError } from "@/lib/docs/buildMbaFromPersisted"
import type { MbaGetMediaLineItems } from "@/lib/mediaplan/mbaGetAssemble"
import { MBA_GET_LINE_ITEM_KEYS } from "@/lib/mediaplan/mbaGetAssemble"
import {
  BVOD_CONTAINER_CONFIG,
  CINEMA_CONTAINER_CONFIG,
  DIGITALAUDIO_CONTAINER_CONFIG,
  DIGITALDISPLAY_CONTAINER_CONFIG,
  DIGITALVIDEO_CONTAINER_CONFIG,
  INFLUENCERS_CONTAINER_CONFIG,
  INTEGRATION_CONTAINER_CONFIG,
  MAGAZINES_CONTAINER_CONFIG,
  NEWSPAPER_CONTAINER_CONFIG,
  OOH_CONTAINER_CONFIG,
  PRODUCTION_CONTAINER_CONFIG,
  PROGAUDIO_CONTAINER_CONFIG,
  PROGBVOD_CONTAINER_CONFIG,
  PROGDISPLAY_CONTAINER_CONFIG,
  PROGOOH_CONTAINER_CONFIG,
  PROGVIDEO_CONTAINER_CONFIG,
  RADIO_CONTAINER_CONFIG,
  SEARCH_CONTAINER_CONFIG,
  SOCIALMEDIA_CONTAINER_CONFIG,
  TELEVISION_CONTAINER_CONFIG,
  mapHydrationToForm,
  type ContainerChannelConfig,
} from "@/lib/mediaplan/containerChannelConfig"
import { resolveLineItemBursts } from "@/lib/mediaplan/deriveBursts"
import { formatAUD, roundMoney2 } from "@/lib/format/money"
import {
  buildEditorLineItemInputs,
  buildFeeLoadingFromEditorFees,
  type EditorFeeState,
} from "@/lib/finance/buildEditorLineItemInputs"
import { computeCampaignFinancials } from "@/lib/finance/computeCampaignFinancials"
import { resolveFeePctFromFeeLoading } from "@/lib/finance/computeCampaignFinancials"
import { addGst } from "@/lib/finance/gst"
import {
  attachOverridesToLineInputs,
  type BillingOverrideRow,
} from "@/lib/finance/billingOverrides"
import { fromCents, sumCents } from "@/lib/money/cents"
import {
  feeSnapshotHasRates,
  sumLegacyBillingTotals,
} from "@/lib/docs/legacyBillingTotals"
import type { SeedLineFeesMediaConfig } from "@/lib/billing/seedLineFees"
import { shouldIncludeMediaPlanLineItem } from "@/lib/mediaplan/advertisingAssociatesExcel"
import {
  buildMediaPlanWorkbookMbaData,
  MEDIA_PLAN_WORKBOOK_MEDIA_TYPES,
  type MediaPlanWorkbookMbaData,
} from "@/lib/mediaplan/buildMediaPlanWorkbookMbaData"
import { excludedFromMbaScopeNoteFromLines } from "@/lib/mediaplan/excludedMbaScopeNote"
import type { MediaItems, MediaPlanHeader } from "@/lib/generateMediaPlan"
import { explodeExcelLineItems } from "@/lib/docs/explodeExcelLineItems"
import { filterMediaItemsForMbaScope } from "@/lib/docs/filterMediaItemsForMbaScope"
import {
  adServingDollarsByLineFromApprovedSlice,
  adServingMonthWeightsFromDeliverySchedule,
  feeMonthWeightsFromSchedule,
  firstUsableWeights,
  monthTotalsFromStoredSchedule,
  serviceMonthAmountsFromBillingRows,
  type BillingScheduleServiceRow,
  type ServiceMonthAmounts,
  type ServiceMonthWeights,
} from "@/lib/docs/workbookServiceMonthWeights"
import { orderLinesForExport } from "@/lib/mediaplan/lineItemOrder"
import { isVersionPublished } from "@/lib/mediaplan/versionPublication"
import { applyMbaScopeLineApprovals } from "@/lib/mediaplan/mbaScopeForSave"
import { parsePersistedMbaScope } from "@/lib/mediaplan/mbaScopeClient"
import { extraFeesInput, readExtraFees } from "@/lib/mediaplan/extraFees"
import type { Publisher } from "@/lib/types/publisher"

export { explodeExcelLineItems } from "@/lib/docs/explodeExcelLineItems"

type MbaGetKey = keyof MbaGetMediaLineItems
type MediaItemsKey = keyof MediaItems

const MBA_GET_TO_MEDIA_ITEMS: Record<MbaGetKey, MediaItemsKey> = {
  television: "television",
  radio: "radio",
  newspaper: "newspaper",
  magazines: "magazines",
  ooh: "ooh",
  cinema: "cinema",
  search: "search",
  socialMedia: "socialMedia",
  digitalDisplay: "digiDisplay",
  digitalAudio: "digiAudio",
  digitalVideo: "digiVideo",
  bvod: "bvod",
  integration: "integration",
  progDisplay: "progDisplay",
  progVideo: "progVideo",
  progBvod: "progBvod",
  progAudio: "progAudio",
  progOoh: "progOoh",
  influencers: "influencers",
  production: "production",
}

const CONTAINER_BY_MBA_GET: Record<MbaGetKey, ContainerChannelConfig> = {
  television: TELEVISION_CONTAINER_CONFIG,
  radio: RADIO_CONTAINER_CONFIG,
  newspaper: NEWSPAPER_CONTAINER_CONFIG,
  magazines: MAGAZINES_CONTAINER_CONFIG,
  ooh: OOH_CONTAINER_CONFIG,
  cinema: CINEMA_CONTAINER_CONFIG,
  search: SEARCH_CONTAINER_CONFIG,
  socialMedia: SOCIALMEDIA_CONTAINER_CONFIG,
  digitalDisplay: DIGITALDISPLAY_CONTAINER_CONFIG,
  digitalAudio: DIGITALAUDIO_CONTAINER_CONFIG,
  digitalVideo: DIGITALVIDEO_CONTAINER_CONFIG,
  bvod: BVOD_CONTAINER_CONFIG,
  integration: INTEGRATION_CONTAINER_CONFIG,
  progDisplay: PROGDISPLAY_CONTAINER_CONFIG,
  progVideo: PROGVIDEO_CONTAINER_CONFIG,
  progBvod: PROGBVOD_CONTAINER_CONFIG,
  progAudio: PROGAUDIO_CONTAINER_CONFIG,
  progOoh: PROGOOH_CONTAINER_CONFIG,
  influencers: INFLUENCERS_CONTAINER_CONFIG,
  production: PRODUCTION_CONTAINER_CONFIG,
}

export function emptyMediaItems(): MediaItems {
  return {
    search: [],
    socialMedia: [],
    digiAudio: [],
    digiDisplay: [],
    digiVideo: [],
    bvod: [],
    progDisplay: [],
    progVideo: [],
    progBvod: [],
    progOoh: [],
    progAudio: [],
    newspaper: [],
    magazines: [],
    television: [],
    radio: [],
    ooh: [],
    cinema: [],
    integration: [],
    influencers: [],
    production: [],
  }
}

function formatDateDdMmYyyy(raw: unknown): string {
  if (raw == null || raw === "") return ""
  const s = String(raw).trim()
  try {
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return format(parseISO(s.slice(0, 10)), "dd/MM/yyyy")
    const d = new Date(s)
    if (!Number.isNaN(d.getTime())) return format(d, "dd/MM/yyyy")
  } catch {
    /* fall through */
  }
  return s
}

function hydrateFormLine(
  config: ContainerChannelConfig,
  apiItem: Record<string, unknown>,
  mediaItemsKey: MediaItemsKey,
): Record<string, unknown> {
  const form = mapHydrationToForm(config.fieldMap, apiItem) as Record<string, unknown>
  const bursts = resolveLineItemBursts(apiItem)
  const lineId = String(apiItem.line_item_id ?? apiItem.lineItemId ?? form.lineItemId ?? "")
  const lineNo = apiItem.line_item ?? apiItem.lineItem ?? form.line_item ?? form.lineItem
  const buyTypeRaw = String(
    apiItem.buy_type ?? apiItem.buyType ?? form.buyType ?? "",
  )
  const buyType =
    mediaItemsKey === "production" && !buyTypeRaw.trim() ? "production" : buyTypeRaw
  return {
    ...form,
    bursts,
    line_item_id: lineId,
    lineItemId: lineId,
    line_item: lineNo,
    lineItem: lineNo,
    buyType,
    clientPaysForMedia: Boolean(
      apiItem.client_pays_for_media ?? apiItem.clientPaysForMedia ?? form.clientPaysForMedia,
    ),
    budgetIncludesFees: Boolean(
      apiItem.budget_includes_fees ?? apiItem.budgetIncludesFees ?? form.budgetIncludesFees,
    ),
    noAdserving: Boolean(apiItem.no_adserving ?? apiItem.noAdserving ?? form.noAdserving),
  }
}

export type BuildMediaItemsFromPlanDetailArgs = {
  versionData: Record<string, unknown>
  clientName: string
  lineItems: MbaGetMediaLineItems
  feeSnapshot: EditorFeeState | Record<string, unknown>
  publishers: Publisher[]
  logoBase64: string
  /** Frozen publish slice. Ad serving on the workbook comes from here, not live rates. */
  approvedSlice?: unknown
  /** Persisted billing_overrides for this version (media and fee only). */
  billingOverrideRows?: BillingOverrideRow[]
  /**
   * DOC-1: this version's billing-basis `schedule_months` fee and adserving
   * rows. The workbook Service Fee and Ad Serving month cells are these.
   */
  billingScheduleServiceRows?: BillingScheduleServiceRow[]
  /**
   * S4, switch client_fee_rate_history: the fallback Service Fee and Ad Serving
   * months follow the billing schedule (C-386). Off or absent: the delivery
   * schedule (22 Oct 2026).
   */
  feeMonthsFollowBilling?: boolean
  /** `one_net_media` for planned deliverables (C-417). Unset reads the switch snapshot (off on the server). */
  oneNetMedia?: boolean
}

/**
 * Sum per-line adservingCents on a frozen approved slice.
 * Null when the slice has no ad serving fields, so the legacy billing blob can stand.
 */
export function adServingDollarsFromApprovedSlice(slice: unknown): number | null {
  if (!slice || typeof slice !== "object") return null
  const lines = (slice as { lines?: unknown }).lines
  if (!Array.isArray(lines)) return null
  const cents: number[] = []
  for (const line of lines) {
    if (!line || typeof line !== "object") continue
    const record = line as { adservingCents?: unknown; adserving_cents?: unknown }
    if (!("adservingCents" in record) && !("adserving_cents" in record)) continue
    const raw = Number(record.adservingCents ?? record.adserving_cents)
    cents.push(Number.isFinite(raw) ? Math.trunc(raw) : 0)
  }
  if (cents.length === 0) return null
  return fromCents(sumCents(cents))
}

export type BuildMediaItemsFromPlanDetailResult = {
  header: MediaPlanHeader
  mediaItems: MediaItems
  mbaData: MediaPlanWorkbookMbaData
  publishers: Publisher[]
  /** Fallback delivery-month weights for the standard workbook Service Fee and Ad Serving rows. */
  serviceMonthWeights: ServiceMonthWeights
  /** DOC-1: exact billing-schedule month amounts for those rows (wins over the weights). */
  serviceMonthAmounts: ServiceMonthAmounts
}

export function buildMediaItemsFromPlanDetail(
  args: BuildMediaItemsFromPlanDetailArgs,
): BuildMediaItemsFromPlanDetailResult {
  if (!isVersionPublished(args.versionData)) {
    throw new PersistedDocError(
      "NOT_APPROVED",
      "Document render requires a published version (published_at set)",
    )
  }

  const feeLoading = buildFeeLoadingFromEditorFees(args.feeSnapshot as EditorFeeState)
  const campaignStartRaw =
    args.versionData.campaign_start_date ?? args.versionData.mp_campaigndates_start
  const campaignEndRaw =
    args.versionData.campaign_end_date ?? args.versionData.mp_campaigndates_end
  const exploded = emptyMediaItems()
  const seedConfigs: SeedLineFeesMediaConfig[] = []

  for (const mbaKey of MBA_GET_LINE_ITEM_KEYS) {
    const apiRows = args.lineItems[mbaKey] ?? []
    if (!Array.isArray(apiRows) || apiRows.length === 0) continue
    const mediaItemsKey = MBA_GET_TO_MEDIA_ITEMS[mbaKey]
    const config = CONTAINER_BY_MBA_GET[mbaKey]
    const hydrated = apiRows.map((raw) =>
      hydrateFormLine(config, (raw ?? {}) as Record<string, unknown>, mediaItemsKey),
    )
    const formLines = orderLinesForExport(hydrated)
    const feePct = resolveFeePctFromFeeLoading(mediaItemsKey, feeLoading)
    const excelRows = formLines.flatMap((formLine, lineIndex) =>
      explodeExcelLineItems(mediaItemsKey, formLine, feePct, lineIndex, {
        campaignStart: campaignStartRaw,
        campaignEnd: campaignEndRaw,
        oneNetMedia: args.oneNetMedia,
      }),
    )
    exploded[mediaItemsKey] = excelRows.filter(shouldIncludeMediaPlanLineItem)
    seedConfigs.push({
      billingKey: mediaItemsKey,
      lineItems: formLines,
      containerBursts: [],
    })
  }

  const persistedScope = parsePersistedMbaScope(
    args.versionData.mba_scope ?? args.versionData.mbaScope,
  )
  const mediaItems = filterMediaItemsForMbaScope(exploded, persistedScope)
  const unscopedInputs = buildEditorLineItemInputs(seedConfigs)
  const scopedInputs = persistedScope
    ? applyMbaScopeLineApprovals(unscopedInputs, persistedScope.lineItemIds)
    : unscopedInputs
  const lineInputs = attachOverridesToLineInputs(
    scopedInputs,
    (args.billingOverrideRows ?? []).filter((row) => {
      const component = String(row.component ?? "media").trim().toLowerCase()
      return component === "media" || component === "fee"
    }),
  )
  const campaignStart = campaignStartRaw
    ? new Date(String(campaignStartRaw).slice(0, 10) + "T00:00:00")
    : undefined
  const campaignEnd = campaignEndRaw
    ? new Date(String(campaignEndRaw).slice(0, 10) + "T00:00:00")
    : undefined
  const financials = computeCampaignFinancials(lineInputs, { feeLoading }, {
    campaignStart:
      campaignStart && !Number.isNaN(campaignStart.getTime()) ? campaignStart : undefined,
    campaignEnd: campaignEnd && !Number.isNaN(campaignEnd.getTime()) ? campaignEnd : undefined,
    selectedMonthYears: persistedScope?.monthYears ?? undefined,
    oneNetMedia: args.oneNetMedia,
    extraFees: extraFeesInput(
      readExtraFees(args.versionData.extra_fees ?? args.versionData.extraFees),
      campaignStartRaw == null ? null : String(campaignStartRaw),
      campaignEndRaw == null ? null : String(campaignEndRaw)
    ),
  })
  const mediaByKey: Record<string, number> = {}
  for (const line of financials.perLine) {
    if (line.flags.excluded) continue
    mediaByKey[line.mediaType] = (mediaByKey[line.mediaType] ?? 0) + line.media
  }

  let mbaData = buildMediaPlanWorkbookMbaData({
    mediaTypes: MEDIA_PLAN_WORKBOOK_MEDIA_TYPES,
    formFlags: args.versionData,
    campaignFinancialsMediaByKey: mediaByKey,
    mbaScopeTotals: financials.mbaScopeTotals,
    excludedFromMbaScopeNote: excludedFromMbaScopeNoteFromLines(financials.perLine),
  })

  // Historic published cuts often have no mba_fee_snapshots row. Explode still
  // uses burstAmounts (gross media). Totals fee/adserving come from the frozen
  // billing blob so regenerated Excel matches the Xano-era workbook.
  let adServingSource: "approved_slice" | "legacy_billing_blob" | "none" = "none"
  if (!feeSnapshotHasRates(args.feeSnapshot)) {
    const blob = sumLegacyBillingTotals(args.versionData.billingSchedule)
    if (blob.fee !== 0 || blob.adserving !== 0) {
      const exGst = roundMoney2(
        mbaData.totals.gross_media +
          blob.fee +
          mbaData.totals.production +
          blob.adserving,
      )
      mbaData = {
        ...mbaData,
        totals: {
          ...mbaData.totals,
          service_fee: blob.fee,
          adserving: blob.adserving,
          totals_ex_gst: exGst,
          total_inc_gst: addGst(exGst),
        },
      }
      adServingSource = "legacy_billing_blob"
    }
  }

  const persistedAdServing = adServingDollarsFromApprovedSlice(args.approvedSlice)
  if (persistedAdServing != null) {
    const delta = roundMoney2(persistedAdServing - mbaData.totals.adserving)
    const exGst = roundMoney2(mbaData.totals.totals_ex_gst + delta)
    mbaData = {
      ...mbaData,
      totals: {
        ...mbaData.totals,
        adserving: persistedAdServing,
        totals_ex_gst: exGst,
        total_inc_gst: addGst(exGst),
      },
    }
    adServingSource = "approved_slice"
  }
  if (adServingSource !== "none") {
    console.info(`[media-plan] published ad serving source=${adServingSource}`)
  }

  // Service Fee and Ad Serving month cells: the billing schedule (DOC-1,
  // serviceMonthAmounts below). The delivery-month weights are the fallback
  // for a component the billing schedule has no rows for (fee and ad serving
  // months follow billing instead with client_fee_rate_history on, S4, C-386).
  const excludedLineIds = new Set(
    financials.perLine
      .filter((line) => line.flags.excluded)
      .map((line) => String(line.lineItemId)),
  )
  const includeLine = (lineItemId: string) => !excludedLineIds.has(lineItemId)
  const scopeMonths = persistedScope?.monthYears ?? null
  const storedDelivery =
    args.versionData.deliverySchedule ?? args.versionData.delivery_schedule ?? null
  // S4 (switch on): the fallback fee and ad serving months follow billing. Off: delivery.
  const followBilling = args.feeMonthsFollowBilling === true
  const storedBilling =
    args.versionData.billingSchedule ?? args.versionData.billing_schedule ?? null
  const computedFeeWeights = feeMonthWeightsFromSchedule({
    schedule: followBilling ? financials.billingSchedule : financials.deliverySchedule,
    includeLine,
    selectedMonthYears: scopeMonths,
  })
  const storedFeeWeights = monthTotalsFromStoredSchedule(
    followBilling ? storedBilling : storedDelivery,
    "feeTotal",
  )
  const feeWeights =
    mbaData.totals.service_fee > 0
      ? feeSnapshotHasRates(args.feeSnapshot)
        ? firstUsableWeights(computedFeeWeights, storedFeeWeights)
        : firstUsableWeights(storedFeeWeights, computedFeeWeights)
      : undefined
  let adServingWeights: Record<string, number> | undefined
  if (mbaData.totals.adserving > 0) {
    const sliceAdServing = adServingDollarsByLineFromApprovedSlice(args.approvedSlice)
    if (sliceAdServing && sliceAdServing.size > 0) {
      // Rate-free delivery shape: a flat rate per line keeps each line's
      // impressions by month; the frozen slice amount sets the size.
      const shape = computeCampaignFinancials(lineInputs, { feeLoading }, {
        campaignStart:
          campaignStart && !Number.isNaN(campaignStart.getTime()) ? campaignStart : undefined,
        campaignEnd: campaignEnd && !Number.isNaN(campaignEnd.getTime()) ? campaignEnd : undefined,
        getRateForMediaType: () => 1000,
        adservaudio: 1000,
        oneNetMedia: args.oneNetMedia,
      })
      adServingWeights = firstUsableWeights(
        adServingMonthWeightsFromDeliverySchedule({
          deliverySchedule: followBilling ? shape.billingSchedule : shape.deliverySchedule,
          includeLine,
          targetDollarsByLine: sliceAdServing,
          selectedMonthYears: scopeMonths,
        }),
      )
    }
    if (!adServingWeights) {
      adServingWeights = firstUsableWeights(
        monthTotalsFromStoredSchedule(
          followBilling ? storedBilling : storedDelivery,
          "adservingTechFees",
        ),
      )
    }
  }
  const serviceMonthWeights: ServiceMonthWeights = {
    ...(feeWeights ? { fee: feeWeights } : {}),
    ...(adServingWeights ? { adServing: adServingWeights } : {}),
  }
  const billingAmounts = serviceMonthAmountsFromBillingRows({
    rows: args.billingScheduleServiceRows ?? [],
    includeLine,
    selectedMonthYears: scopeMonths,
  })
  // A row with no total is not drawn, so its billing months are not passed.
  const serviceMonthAmounts: ServiceMonthAmounts = {
    ...(mbaData.totals.service_fee > 0 && billingAmounts.fee ? { fee: billingAmounts.fee } : {}),
    ...(mbaData.totals.adserving > 0 && billingAmounts.adServing
      ? { adServing: billingAmounts.adServing }
      : {}),
  }

  const budgetRaw = args.versionData.mp_campaignbudget
  const header: MediaPlanHeader = {
    logoBase64: args.logoBase64,
    logoWidth: 457,
    logoHeight: 71,
    client: args.clientName,
    brand: String(args.versionData.brand ?? ""),
    campaignName: String(args.versionData.campaign_name ?? ""),
    mbaNumber: String(args.versionData.mba_number ?? args.versionData.mbaNumber ?? ""),
    clientContact: String(args.versionData.client_contact ?? ""),
    planVersion: String(args.versionData.version_number ?? args.versionData.versionNumber ?? ""),
    poNumber: String(args.versionData.po_number ?? ""),
    campaignBudget: formatAUD(budgetRaw as string | number | null | undefined),
    campaignStatus: String(args.versionData.campaign_status ?? ""),
    campaignStart: formatDateDdMmYyyy(campaignStartRaw),
    campaignEnd: formatDateDdMmYyyy(campaignEndRaw),
  }

  return {
    header,
    mediaItems,
    mbaData,
    publishers: args.publishers,
    serviceMonthWeights,
    serviceMonthAmounts,
  }
}

function readAssembledLogoBase64(): string {
  return readFileSync(join(process.cwd(), "public/brand/logo-full-colour.png")).toString("base64")
}

export async function buildMediaItemsFromPersisted(args: {
  mbaNumber: string
  versionNumber: number
}): Promise<BuildMediaItemsFromPlanDetailResult> {
  const { readMbaPlanDetailFromPostgres } = await import("@/lib/data/readMbaPlanDetail")
  const { fetchPublishersFromPostgres } = await import("@/lib/data/readPublishers")
  const { getDb, schema } = await import("@/db")
  const { and, eq, inArray } = await import("drizzle-orm")

  const result = await readMbaPlanDetailFromPostgres({
    mbaNumber: args.mbaNumber,
    requestedVersionNumber: args.versionNumber,
    // Default assemble trims billing months to campaign dates. Overlay needs
    // the frozen blob in full (PENFOLD001 v16 December fee sits before start).
    billingScheduleFull: true,
  })
  if (!result.ok) {
    throw new PersistedDocError("NOT_FOUND", result.error)
  }
  const data = result.data
  if (!isVersionPublished(data)) {
    throw new PersistedDocError(
      "NOT_APPROVED",
      "Document render requires a published version (published_at set)",
    )
  }

  const versionId = Number(data.id)
  let feeSnapshot: Record<string, unknown> = {}
  let approvedSlice: unknown = null
  let billingOverrideRows: BillingOverrideRow[] = []
  let billingScheduleServiceRows: BillingScheduleServiceRow[] = []
  if (Number.isFinite(versionId) && versionId > 0) {
    const db = getDb()
    const [snap] = await db
      .select({ fees: schema.mbaFeeSnapshots.fees })
      .from(schema.mbaFeeSnapshots)
      .where(eq(schema.mbaFeeSnapshots.versionId, versionId))
      .limit(1)
    if (snap?.fees && typeof snap.fees === "object") {
      feeSnapshot = snap.fees as Record<string, unknown>
    }
    const [versionRow] = await db
      .select({ approvedSlice: schema.mediaPlanVersions.approvedSlice })
      .from(schema.mediaPlanVersions)
      .where(eq(schema.mediaPlanVersions.id, versionId))
      .limit(1)
    approvedSlice = versionRow?.approvedSlice ?? null
    const overrideRows = await db
      .select({
        lineItemId: schema.billingOverrides.lineItemId,
        component: schema.billingOverrides.component,
        mode: schema.billingOverrides.mode,
        reason: schema.billingOverrides.reason,
        months: schema.billingOverrides.months,
        dateBasis: schema.billingOverrides.dateBasis,
      })
      .from(schema.billingOverrides)
      .where(eq(schema.billingOverrides.versionId, versionId))
    billingOverrideRows = overrideRows.map((row) => ({
      line_item_id: row.lineItemId,
      component: row.component,
      mode: row.mode,
      reason: row.reason,
      months: row.months as BillingOverrideRow["months"],
      date_basis: row.dateBasis,
    }))
    // DOC-1: fee and ad serving months on the billing schedule of this version.
    const scheduleRows = await db
      .select({
        lineItemId: schema.scheduleMonths.lineItemId,
        component: schema.scheduleMonths.component,
        month: schema.scheduleMonths.month,
        amountCents: schema.scheduleMonths.amountCents,
      })
      .from(schema.scheduleMonths)
      .where(
        and(
          eq(schema.scheduleMonths.versionId, versionId),
          eq(schema.scheduleMonths.basis, "billing"),
          inArray(schema.scheduleMonths.component, ["fee", "adserving"]),
        ),
      )
    billingScheduleServiceRows = scheduleRows.map((row) => ({
      lineItemId: String(row.lineItemId),
      component: String(row.component),
      month: String(row.month).slice(0, 10),
      amountCents: Number(row.amountCents) || 0,
    }))
  }

  const publishers = (await fetchPublishersFromPostgres()) as unknown as Publisher[]
  const { isFeatureOn } = await import("@/lib/features/server")
  const feeMonthsFollowBilling = await isFeatureOn("client_fee_rate_history")
  const { readDeliveryFlags } = await import("@/lib/delivery/deliveryFlags.server")
  const { oneNetMedia } = await readDeliveryFlags()
  const lineItems = (data.lineItems ?? {}) as MbaGetMediaLineItems
  const clientName = String(
    data.mp_client_name ?? data.mpClientName ?? "",
  )

  return buildMediaItemsFromPlanDetail({
    versionData: data,
    clientName,
    lineItems,
    feeSnapshot,
    publishers,
    logoBase64: readAssembledLogoBase64(),
    approvedSlice,
    billingOverrideRows,
    billingScheduleServiceRows,
    feeMonthsFollowBilling,
    oneNetMedia,
  })
}
