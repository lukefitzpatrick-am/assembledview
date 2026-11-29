/**
 * get_pacing_attention (switch `ava_helpers`): what needs attention today,
 * from the Pacing Overview's own builder (`buildOverviewPayload`), so AVA's
 * list, order and statuses are the ones the Overview shows. Read only.
 */
import { buildOverviewPayload } from "@/lib/pacing/overview/buildOverviewPayload"
import { resolveAdminPacingDays } from "@/lib/pacing/countTo"
import { OVERVIEW_MAX_PAGE_SIZE } from "@/lib/pacing/overview/resolveOverviewClientScope"
import { slugifyPlanClientName } from "@/lib/pacing/scope/resolveClientSlugs"
import type { OverviewAttentionItem, OverviewPayload } from "@/lib/pacing/overview/types"

import type { AvaEvidence } from "./evidence"
import { asNumber, asRecord, asString, isUnscopedAvaAccess, jsonContent, resolveScopedClientSlug } from "./helpers"
import type AvaTool from "./types"

const DEFAULT_LIMIT = 10

const line = (i: OverviewAttentionItem) => ({
  client: i.clientName,
  campaign: i.campaignName,
  mba: i.mbaNumber,
  line: i.lineItemLabel,
  channel: i.channel,
  status: i.status,
  budget: i.budget,
  spendToDate: i.spendToDate,
  href: i.href,
  ...(i.ended ? { ended: true } : {}),
  ...(i.sourceLabel ? { source: i.sourceLabel } : {}),
})

/** The Overview's two warning lists, worst first as the Overview sorts them, cut to `limit` each. */
export function shapePacingAttention(payload: OverviewPayload, limit: number) {
  const asAt = payload.countToDate ?? payload.asOfDate
  const evidence: AvaEvidence[] = [
    { label: "Lines behind", value: payload.counts.behind, source: "buildOverviewPayload (Pacing Overview)", asAt, href: "/pacing" },
    { label: "Lines over-pacing", value: payload.counts.overPacing, source: "buildOverviewPayload (Pacing Overview)", asAt, href: "/pacing" },
  ]
  return {
    countedTo: asAt,
    counts: payload.counts,
    behind: payload.underperforming.slice(0, limit).map(line),
    overPacing: payload.overPacing.slice(0, limit).map(line),
    moreBehind: Math.max(0, payload.underperforming.length - limit),
    moreOverPacing: Math.max(0, payload.overPacing.length - limit),
    ...(payload.unavailableSources.length ? { unavailableSources: payload.unavailableSources } : {}),
    clientsShown: payload.scope.clientSlugs.length,
    moreClients: payload.scope.hasMore,
    evidence,
  }
}

export const getPacingAttentionTool: AvaTool = {
  definition: {
    name: "get_pacing_attention",
    description:
      "What needs attention in pacing today: lines behind and lines over-pacing, worst first, from the Pacing Overview (same lists, order and statuses). For one client (page context or named) or the whole portfolio. Read only. For options on one line, follow with run_scenario on its MBA where offered.",
    input_schema: {
      type: "object",
      properties: {
        clientSlug: { type: "string", description: "Client slug or name. Defaults to page context; omit for the portfolio." },
        limit: { type: "number", description: "Lines per list, 1 to 25. Default 10." },
      },
      required: [],
      additionalProperties: false,
    },
  },
  async execute(input, context) {
    const args = asRecord(input)
    const scoped = resolveScopedClientSlug(context, asString(args.clientSlug))
    if (!scoped.ok) return { content: scoped.error, isError: true }
    const limit = Math.min(25, Math.max(1, Math.trunc(asNumber(args.limit) ?? DEFAULT_LIMIT)))
    const allowedClientSlugs = isUnscopedAvaAccess(context)
      ? null
      : new Set((context.clientSlugs ?? []).map((s) => slugifyPlanClientName(s)).filter(Boolean))
    try {
      const { asOfDate, countToDate } = resolveAdminPacingDays()
      const payload = await buildOverviewPayload({
        asOfDate,
        countToDate,
        allowedClientSlugs,
        clientSlug: scoped.slug ? slugifyPlanClientName(scoped.slug) : null,
        pageSize: OVERVIEW_MAX_PAGE_SIZE,
      })
      return { content: jsonContent(shapePacingAttention(payload, limit)) }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      return { content: `Failed to load pacing attention: ${message}`, isError: true }
    }
  },
}
