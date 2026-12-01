/**
 * Unmatched delivery (S5b, C-387) as Data quality findings. Pure: the
 * Relabels > Unmapped queue's rows in, findings out; the daily sweep
 * (`sources.server.ts`) writes them.
 */
import { formatMoney } from "@/lib/format/money"
import type { UnmappedDeliveryRow } from "@/lib/pacing/admin/unmappedDelivery"
import { relabelsHref } from "@/lib/pacing/relabel/shared/relabelPageUrl"

import type { DataQualityFinding } from "./items.server"

/** The plan column of an unmatched delivery item whose suggestion names no plan. */
const NO_PLAN = "No plan"

/**
 * One finding per plan and line where the queue's suggestion names them (a
 * client stem from a campaign prefix is not a plan), else per campaign.
 * Entities that share a key share an item, messages joined.
 *
 * UX2 (D4 A): an item for one entity whose suggestion is a relabel to a
 * published line opens Relabels > New with the entity, channel, plan and line
 * filled in. Any other item, or one several entities share, opens the plan's
 * Unmapped queue.
 */
export function unmatchedDeliveryFindings(
  rows: readonly UnmappedDeliveryRow[],
  noPlanOwner: string | null,
  testClientMbas: ReadonlySet<string>,
): DataQualityFinding[] {
  const byKey = new Map<string, DataQualityFinding>()
  for (const row of rows) {
    const plan = row.suggestion.kind === "rename" ? null : row.suggestion.mba
    if (plan && testClientMbas.has(plan.toLowerCase())) continue // as the publish source skips them
    const campaign = row.campaignName.trim() || `${row.channel} ${row.platformEntityId}`
    const lineItemId = (plan && row.suggestion.lineItemId) || `Campaign: ${campaign}`.slice(0, 200)
    const mbaNumber = plan ?? NO_PLAN
    const message = `${row.channel} ${row.name} (${row.platformEntityId}): ${formatMoney(row.spend)} from ${row.firstDate} to ${row.lastDate} on no plan line. ${row.suggestion.action}`
    const queue = { fixLabel: "Open the unmatched queue", fixHref: relabelsHref({ tab: "unmapped", mba: plan }) }
    const key = `${mbaNumber}|${lineItemId}`
    const found = byKey.get(key)
    if (found) {
      found.message = `${found.message} ${message}`.slice(0, 2000)
      Object.assign(found, queue) // several entities: one prefilled relabel would cover only the first
      continue
    }
    const relabelTo = plan && row.suggestion.kind === "relabel" ? row.suggestion.lineItemId : null
    byKey.set(key, {
      ruleKey: "delivery.unmatched",
      mbaNumber,
      lineItemId,
      message: message.slice(0, 2000),
      ...(relabelTo
        ? {
            fixLabel: "Relabel to this line",
            fixHref: relabelsHref({
              tab: "new",
              mba: plan,
              line: relabelTo,
              channel: row.channel,
              entity: row.platformEntityId,
            }),
          }
        : queue),
      ...(plan ? {} : { ownerEmail: noPlanOwner }),
    })
  }
  return [...byKey.values()]
}
