import type { BillingLineItem, BillingRecord } from "@/lib/types/financeBilling"
import { invoiceDraftAliasDuplicates } from "@/lib/billing/billingAliasGhostFinanceGuard"
import { extractReportLinesFromBillingSchedule } from "@/lib/finance/extractReportLinesFromBillingSchedule"
import { monthExGstFromScheduleEntry } from "@/lib/finance/computeBillableAlignedMbaTotal"
import {
  computeCampaignFinancialsFromVersion,
  findScheduleMonthForCalendar,
} from "@/lib/finance/computeCampaignFinancialsFromVersion"
import { getBillingSchedule } from "@/lib/finance/normalizeFields"
import {
  buildPlanLineItemMediaDetailLookup,
  compactMediaDetailSlice,
  lookupMediaDetailSlice,
  type PlanLineItemMediaDetailLookup,
} from "@/lib/finance/planLineItemEnrichment"
import {
  getFinancePlanLinesById,
  relabelFinanceBillingMonth,
} from "@/lib/finance/financeScheduleHeaders"
import { overlayClientPaysFromPlanLines } from "@/lib/finance/planLineClientPays"
import {
  getFinanceProductionLines,
  productionPlanLinesFromBillingMonth,
  productionServiceRowsForMonth,
} from "@/lib/finance/financeExportProductionRows"
import { classifyBillingAgency } from "@/lib/finance/billingAgency"
import {
  financeMediaLinesFromBillingMonth,
  serviceAmountsFromBillingMonth,
} from "@/lib/finance/scheduleMonthFinanceExtract"
import {
  formatInvoiceDate,
  getMediaTypeKeyFromDisplayName,
  mergeFinanceLineItems,
  type FinanceLineItem,
} from "@/lib/finance/utils"
import { roundMoney2 } from "@/lib/format/money"
import { resolveFinanceCampaignStatus, isFinanceIncludedCampaignStatus } from "@/lib/finance/sections/financeCampaignStatus"
import type { PublisherLookup } from "@/lib/publisher/resolvePublisherName"

function financeMediaLineToBillingLine(
  li: FinanceLineItem,
  idx: number,
  lookup: PlanLineItemMediaDetailLookup
): BillingLineItem {
  const mediaKey = getMediaTypeKeyFromDisplayName(li.mediaType)
  const slice = lookupMediaDetailSlice(lookup, mediaKey, li.planLineItemId ?? null)
  const extras = slice ? compactMediaDetailSlice(slice) : {}
  return {
    id: 0,
    finance_billing_records_id: 0,
    item_code: li.itemCode,
    line_type: "media",
    media_type: li.mediaType || null,
    description: li.description || null,
    publisher_name: li.publisherName?.trim() || null,
    amount: li.amount,
    client_pays_media: li.clientPaysMedia === true,
    sort_order: idx,
    schedule_line_item_id: li.planLineItemId ?? null,
    billing_mode: li.billingMode ?? null,
    ...extras,
    ...(li.supplier != null ? { invoice_supplier: li.supplier } : {}),
    ...(li.detail != null ? { invoice_detail: li.detail } : {}),
    ...(li.targeting ? { invoice_targeting: li.targeting } : {}),
  }
}

export type ClientMbaIdentifierEntry = { mbaidentifier: string; id: number; name: string }

function hashClientNameToId(name: string): number {
  let h = 5381
  for (let i = 0; i < name.length; i++) {
    h = ((h << 5) + h) ^ name.charCodeAt(i)
  }
  return (Math.abs(h) % 900_000) + 100_000
}

function resolveClientIdByMbaPrefix(
  mbaNumber: string,
  mbaIdentifiers: ClientMbaIdentifierEntry[]
): ClientMbaIdentifierEntry | null {
  const mba = (mbaNumber ?? "").trim().toUpperCase()
  if (!mba) return null
  for (const entry of mbaIdentifiers) {
    const id = entry.mbaidentifier.trim().toUpperCase()
    if (id && mba.startsWith(id)) return entry
  }
  return null
}

function buildClientResolution(
  version: Record<string, unknown>,
  clientMap: Map<string, unknown>,
  mbaIdentifiers: ClientMbaIdentifierEntry[]
): { clients_id: number; client_name: string } {
  const numeric =
    Number(version.clients_id ?? version.mp_clients_id ?? version.client_id ?? 0) || 0
  const clientName = String(
    version.mp_client_name ?? version.client_name ?? version.campaign_name ?? "Unknown"
  ).trim()
  if (numeric) return { clients_id: numeric, client_name: clientName || "Unknown" }
  const rec = (clientName ? clientMap.get(clientName) : undefined) as Record<string, unknown> | undefined
  const id = rec?.id != null ? Number(rec.id) || 0 : 0
  if (id !== 0) return { clients_id: id, client_name: clientName || "Unknown" }

  const mbaNumber = String(version.mba_number ?? "").trim()
  const byMba = resolveClientIdByMbaPrefix(mbaNumber, mbaIdentifiers)
  if (byMba) {
    return { clients_id: byMba.id, client_name: byMba.name || clientName || "Unknown" }
  }

  console.warn(
    "[finance-derive] client id resolved via hash fallback (no FK, no name match, no mbaidentifier prefix)",
    { clientName, mbaNumber }
  )
  return { clients_id: hashClientNameToId(clientName), client_name: clientName }
}

/**
 * Synthetic receivable rows for one calendar month.
 *
 * Month amounts come from {@link computeCampaignFinancialsFromVersion} billing
 * schedule (core) — not from re-extracting/renormalising persisted mediaTypes JSON.
 */
export function derivePlanReceivableBillingRecordsForMonth(
  relevantVersions: Record<string, unknown>[],
  year: number,
  month: number,
  publisherMap: PublisherLookup<unknown>,
  clientMap: Map<string, unknown>,
  mbaIdentifiers: ClientMbaIdentifierEntry[],
  options: {
    includeNonBookedCampaigns: boolean
    /**
     * Production publisher to "bills via AA" for the G./D. production split.
     * Compose passes the shared AA resolver (`createBillsViaAdvertisingAssociates`,
     * name, alias, publisherid). Default: the trimmed name in `publisherMap`.
     */
    billsViaAdvertisingAssociates?: (publisher: string) => boolean
    /**
     * B35 (MB-37, switch `billing_ghost_row_finance_guard`): name the lines the
     * month counts twice (an old id beside its current id) on the record.
     * Nothing is dropped. Off or unset: no field, as before.
     */
    flagBillingAliasDuplicates?: boolean
  }
): BillingRecord[] {
  console.log("[finance-derive] mbaIdentifiers triage", {
    count: mbaIdentifiers.length,
    sample: mbaIdentifiers.slice(0, 5),
  })
  const billingMonthKey = `${year}-${String(month).padStart(2, "0")}`
  const billsViaAdvertisingAssociates =
    options.billsViaAdvertisingAssociates ??
    ((publisher: string) =>
      classifyBillingAgency(
        (publisherMap.get(publisher.trim()) as { billingagency?: string | null } | undefined)
          ?.billingagency
      ) === "AA")
  const out: BillingRecord[] = []
  let syntheticId = 1

  for (const version of relevantVersions) {
    const campaignStatus = resolveFinanceCampaignStatus(version)
    if (
      !isFinanceIncludedCampaignStatus(campaignStatus) &&
      !options.includeNonBookedCampaigns
    ) {
      continue
    }

    const financials = computeCampaignFinancialsFromVersion(version)
    if (!financials) continue

    const coreBillingMonth = findScheduleMonthForCalendar(
      financials.billingSchedule,
      year,
      month
    )
    if (!coreBillingMonth) continue

    const { clients_id, client_name } = buildClientResolution(version, clientMap, mbaIdentifiers)
    const mba = String(version.mba_number ?? "").trim()
    const campaign = String(version.campaign_name ?? "").trim() || mba || "Campaign"

    const planLookup = buildPlanLineItemMediaDetailLookup(version as Record<string, unknown>)

    const planLinesById = getFinancePlanLinesById(version)
    const mergedMediaLines = mergeFinanceLineItems(
      financeMediaLinesFromBillingMonth(
        // Placeholder headers only (media key / line id) take the plan line's
        // publisher or platform before the agency lookup. Real names stay.
        relabelFinanceBillingMonth(coreBillingMonth, planLinesById),
        publisherMap as PublisherLookup<{ billingagency?: string | null }>,
        // FB-2: descriptions from the plan line (same as the hub export).
        planLinesById
      )
    )
    overlayClientPaysFromPlanLines(mergedMediaLines, version)
    // C-95: refuse the media component only. Assembled fee stays on the month
    // header (`serviceAmounts.assembledFee`) and is never dropped with the row.
    const droppedClientPays = mergedMediaLines.filter((li) => li.clientPaysMedia === true)
    const financeMediaLines = mergedMediaLines.filter((li) => li.clientPaysMedia !== true)
    if (droppedClientPays.length > 0) {
      const droppedSum = roundMoney2(droppedClientPays.reduce((s, li) => s + li.amount, 0))
      console.log(
        `[finance-derive] ${mba || "?"} ${billingMonthKey}: dropped ${droppedClientPays.length} client-pays media lines ($${droppedSum})`
      )
    }
    const serviceAmounts = serviceAmountsFromBillingMonth(coreBillingMonth)

    const totalLineItemsAmount = financeMediaLines.reduce((s, li) => s + li.amount, 0)
    const totalServicesAmount =
      serviceAmounts.adservingTechFees + serviceAmounts.production + serviceAmounts.assembledFee
    if (totalLineItemsAmount + totalServicesAmount <= 0) continue

    const clientRow = (client_name ? clientMap.get(client_name) : undefined) as Record<string, unknown> | undefined
    const paymentDays = Number(clientRow?.payment_days) || 30
    const paymentTerms = String(clientRow?.payment_terms ?? "Net 30 days")

    const invoiceDate = formatInvoiceDate(year, month)
    const rawVersionId = version.id
    const media_plan_version_id =
      rawVersionId != null && String(rawVersionId).trim() !== ""
        ? typeof rawVersionId === "string"
          ? parseInt(rawVersionId, 10)
          : Number(rawVersionId)
        : NaN
    const media_plan_version_number = Number(version.version_number)
    const recordStatus: BillingRecord["status"] =
      campaignStatus === "completed" || campaignStatus === "approved" || campaignStatus === "booked"
        ? "booked"
        : "draft"

    const mediaLines = financeMediaLines.map((li, i) => financeMediaLineToBillingLine(li, i, planLookup))
    // Report enrichment only when the persisted schedule already carries enriched
    // mediaAmount/feeAmount fields (legacy schedules stay without report_lines).
    const reportLines = extractReportLinesFromBillingSchedule(
      getBillingSchedule(version),
      billingMonthKey
    )
    const feeLines: BillingLineItem[] = []
    let order = mediaLines.length
    const pushFee = (item_code: string, description: string, amount: number) => {
      if (amount <= 0) return
      feeLines.push({
        id: 0,
        finance_billing_records_id: 0,
        item_code,
        line_type: "service",
        media_type: null,
        description,
        publisher_name: null,
        amount: roundMoney2(amount),
        client_pays_media: false,
        sort_order: order++,
      })
    }

    pushFee("T.Adserving", "Adserving and Tech Fees", serviceAmounts.adservingTechFees)
    // Production bills once (month header), as G./D.Production by the same
    // rule as the hub Excel (`productionServiceRowsForMonth`).
    if (serviceAmounts.production > 0) {
      const productionRows = productionServiceRowsForMonth({
        production: serviceAmounts.production,
        mediaItemCodes: financeMediaLines.map((li) => li.itemCode),
        billingSchedule: financials.billingSchedule,
        year,
        month,
        lines:
          getFinanceProductionLines(version) ??
          productionPlanLinesFromBillingMonth(financials.billingSchedule, year, month),
        billsViaAdvertisingAssociates,
      }).filter((row) => row.amount > 0)
      const split = productionRows.length > 1
      for (const row of productionRows) {
        const before = feeLines.length
        pushFee(row.itemCode, row.service, row.amount)
        if (split && feeLines.length > before) feeLines[feeLines.length - 1]!.production_split = true
      }
    }
    pushFee("Service", "Assembled Fee", serviceAmounts.assembledFee)

    const line_items = [...mediaLines, ...feeLines]
    if (line_items.length > 0) {
      // Authoritative campaign monthly receivable = core billing schedule month ex-GST.
      const total = monthExGstFromScheduleEntry(
        coreBillingMonth as unknown as Record<string, unknown>
      )
      const record: BillingRecord = {
        id: syntheticId++,
        billing_type: "media",
        clients_id,
        client_name,
        mba_number: mba || null,
        media_plan_version_id: Number.isFinite(media_plan_version_id) ? media_plan_version_id : null,
        media_plan_version_number: Number.isFinite(media_plan_version_number)
          ? media_plan_version_number
          : null,
        campaign_name: campaign,
        po_number: version.po_number != null ? String(version.po_number) : null,
        billing_month: billingMonthKey,
        invoice_date: invoiceDate,
        payment_days: paymentDays,
        payment_terms: paymentTerms,
        status: recordStatus,
        line_items,
        total,
        has_pending_edits: false,
        source_billing_schedule_id: null,
        ...(reportLines.length > 0 ? { report_lines: reportLines } : {}),
      }
      if (options.flagBillingAliasDuplicates) {
        const duplicates = invoiceDraftAliasDuplicates(coreBillingMonth, mba)
        if (duplicates.length > 0) {
          record.billing_alias_duplicates = duplicates
          console.warn(
            `[finance-derive] ${mba || "?"} ${billingMonthKey}: ${duplicates.length} line(s) counted twice (old id beside current id)`
          )
        }
      }
      out.push(record)
    }
  }

  return out
}

/**
 * Stable merge key: one persisted or synthetic row per client × MBA × billing type.
 * Retainers often share empty MBA; disambiguate with campaign + id when present.
 */
export function receivableMergeKey(r: BillingRecord): string {
  const mba = (r.mba_number ?? "").trim()
  if (r.billing_type === "retainer") {
    const camp = (r.campaign_name ?? "").trim()
    return `${r.clients_id}\u001f${mba}\u001fretainer\u001f${camp}\u001f${r.id}`
  }
  return `${r.clients_id}\u001f${mba}\u001f${r.billing_type}`
}
