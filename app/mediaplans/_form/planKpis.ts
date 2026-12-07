import { buildCampaignKpiSavePayload, type CampaignKpiSaveIdentity } from "@/lib/kpi/buildCampaignKpiSavePayload"
import type { KpiLineItemsPair } from "@/lib/kpi/lineItemsForFanOut"
import { saveCampaignKpisFromRows, type CampaignKpiSaveResult } from "@/lib/kpi/saveCampaignKpis"
import type { CampaignKPI, ResolvedKPIRow } from "@/lib/kpi/types"
import { PLAN_CHANNEL_KEYS, type PlanChannelRecord } from "./planChannels"
import type { PlanToast } from "./planFileDownloads"

/**
 * The KPI writes both plan pages make (S3 batch 5): every channel's media
 * lines paired with its export items, by billing key.
 */
export function planKpiMediaPairs(
  media: PlanChannelRecord<readonly unknown[] | null | undefined>,
  channels: PlanChannelRecord<{ items: readonly unknown[] }>
): Record<string, KpiLineItemsPair> {
  return Object.fromEntries(PLAN_CHANNEL_KEYS.map((key) => [key, { media: media[key], export: channels[key].items }]))
}

/**
 * The KPI modal's save. No identity (no MBA number or version yet) refuses
 * with the same message the pages gave; success hands the saved rows back.
 */
export async function persistPlanKpis(args: {
  rows: ResolvedKPIRow[]
  identity: CampaignKpiSaveIdentity | null
  channels: PlanChannelRecord<{ items: readonly unknown[]; mediaLineItems: readonly unknown[] }>
  toast: PlanToast
  onSaved: (payload: CampaignKPI[]) => void
}): Promise<CampaignKpiSaveResult> {
  const { rows, identity, channels, toast } = args
  if (!identity) {
    const result: CampaignKpiSaveResult = {
      status: "error",
      message: "Could not match KPI rows to line items. Save line items first, then retry.",
    }
    toast({ variant: "destructive", title: "Could not save KPIs", description: result.message })
    return result
  }
  const media = Object.fromEntries(PLAN_CHANNEL_KEYS.map((key) => [key, channels[key].mediaLineItems])) as PlanChannelRecord<
    readonly unknown[]
  >
  const kpiPayload = buildCampaignKpiSavePayload({ kpiRows: rows, identity, mediaPairs: planKpiMediaPairs(media, channels) })
  const result = await saveCampaignKpisFromRows(rows, kpiPayload)
  if (result.status === "success") {
    args.onSaved(kpiPayload)
    toast({ title: "KPIs saved" })
  } else if (result.status === "error") {
    toast({ variant: "destructive", title: "Could not save KPIs", description: result.message })
  }
  return result
}
