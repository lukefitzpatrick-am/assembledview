import { format } from "date-fns"

import { billingScheduleFileStem, buildBillingScheduleExcelBlob } from "@/lib/billing/exportBillingScheduleExcel"
import { prepareBillingMonthsForLineItemExport } from "@/lib/billing/prepareBillingMonthsForLineItemExport"
import { billingLinesById, relabelPlaceholderHeaders } from "@/lib/billing/relabelPlaceholderHeaders"
import type { BillingMonth } from "@/lib/billing/types"
import { billingMonthsHaveDetailedLineItems } from "@/lib/mediaplan/partialMba"
import { PLAN_CHANNEL_FORM_FLAG, PLAN_CHANNEL_KEYS, type PlanChannelRecord } from "./planChannels"

/**
 * The billing schedule Excel both plan pages download (S3 batch 4). Months
 * without a line breakdown get one from the containers, for every channel
 * that is on (Production included); placeholder headers take the line names.
 * A plan with no MBA number yet names the file Draft.
 */
export async function buildPlanBillingScheduleExcel(args: {
  months: BillingMonth[]
  channels: PlanChannelRecord<{ mediaLineItems: readonly unknown[] }>
  isChannelOn: (formFlag: string) => boolean
  client: string
  brand: string
  campaignName: string
  mbaNumber: string
  planVersion: string
  start: Date | null | undefined
  end: Date | null | undefined
}): Promise<{ blob: Blob; fileName: string }> {
  const { channels } = args
  let months = args.months
  if (!billingMonthsHaveDetailedLineItems(months)) {
    const mediaTypeMap = Object.fromEntries(
      PLAN_CHANNEL_KEYS.map((key) => [PLAN_CHANNEL_FORM_FLAG[key], { lineItems: [...channels[key].mediaLineItems], key }])
    )
    months = prepareBillingMonthsForLineItemExport(months, mediaTypeMap, args.isChannelOn)
  }
  months = relabelPlaceholderHeaders(months, billingLinesById(PLAN_CHANNEL_KEYS.map((key) => channels[key].mediaLineItems)))
  const blob = await buildBillingScheduleExcelBlob(months, {
    client: args.client,
    brand: args.brand,
    campaignName: args.campaignName,
    mbaNumber: args.mbaNumber,
    planVersion: args.planVersion,
    campaignStartLabel: args.start ? format(args.start, "dd/MM/yyyy") : "",
    campaignEndLabel: args.end ? format(args.end, "dd/MM/yyyy") : "",
  })
  return { blob, fileName: `${billingScheduleFileStem(args.client, args.mbaNumber || "Draft")}.xlsx` }
}
