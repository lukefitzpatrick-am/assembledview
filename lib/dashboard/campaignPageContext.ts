import type { PageContext } from "@/lib/ava/types"
import type { CampaignKPI } from "@/lib/kpi/types"
import { paceVsExpected } from "@/lib/pacing/expectedForWindow"

const CHANNEL_SNAPSHOT_CAP = 15

function roundPct(n: number): number {
  return Math.round(n * 10) / 10
}

function channelLinesFromSpend(spendByChannel: unknown): Array<{
  name: string
  channel: string
  planned: number
}> {
  const lines: Array<{ name: string; channel: string; planned: number }> = []
  if (Array.isArray(spendByChannel)) {
    for (const entry of spendByChannel) {
      if (!entry || typeof entry !== "object") continue
      const name = String(
        (entry as any).mediaType ??
          (entry as any).channel ??
          (entry as any).media_type ??
          (entry as any).name ??
          "",
      ).trim()
      if (!name) continue
      const planned = Number((entry as any).amount ?? (entry as any).spend ?? 0)
      lines.push({
        name,
        channel: name,
        planned: Number.isFinite(planned) ? planned : 0,
      })
      if (lines.length >= CHANNEL_SNAPSHOT_CAP) break
    }
    return lines
  }
  if (spendByChannel && typeof spendByChannel === "object") {
    for (const [name, amount] of Object.entries(spendByChannel as Record<string, unknown>)) {
      const planned = Number(amount)
      lines.push({
        name,
        channel: name,
        planned: Number.isFinite(planned) ? planned : 0,
      })
      if (lines.length >= CHANNEL_SNAPSHOT_CAP) break
    }
  }
  return lines
}

function kpiTargetsSnapshot(rows: CampaignKPI[]): Record<string, number | null> | undefined {
  if (!rows.length) return undefined
  let ctr: number | null = null
  let cvr: number | null = null
  let vtr: number | null = null
  let frequency: number | null = null
  for (const row of rows) {
    if (ctr == null && row.ctr != null && Number.isFinite(Number(row.ctr))) ctr = Number(row.ctr)
    if (cvr == null && row.conversion_rate != null && Number.isFinite(Number(row.conversion_rate))) {
      cvr = Number(row.conversion_rate)
    }
    if (vtr == null && row.vtr != null && Number.isFinite(Number(row.vtr))) vtr = Number(row.vtr)
    if (frequency == null && row.frequency != null && Number.isFinite(Number(row.frequency))) {
      frequency = Number(row.frequency)
    }
  }
  const out: Record<string, number | null> = {}
  if (ctr != null) out.ctrTarget = ctr
  if (cvr != null) out.cvrTarget = cvr
  if (vtr != null) out.vtrTarget = vtr
  if (frequency != null) out.frequencyTarget = frequency
  return Object.keys(out).length ? out : undefined
}

export type CampaignPageContextInput = {
  pathname: string | null
  clientSlug: string
  clientName: string
  mbaNumber: string
  campaignName: string
  currentVersion: number
  /** Real delivered spend only; unset means no delivery reported. */
  actualSpend?: number
  /** Schedule expected spend for the window on screen. */
  expectedSpend: number
  flightStart: string | null
  flightEnd: string | null
  timeMetrics: { timeElapsedPct: number; daysElapsed: number; daysRemaining: number }
  isUnfiltered: boolean
  selectedStartYmd: string
  selectedEndYmd: string
  spendByChannel: unknown
  savedCampaignKPIs: CampaignKPI[]
}

/**
 * Ava page context for the campaign MBA dashboard.
 * `pacePct` is delivered ÷ expected (`paceVsExpected`, same as the strip), one decimal.
 */
export function buildCampaignPageContext(input: CampaignPageContextInput): PageContext {
  const { actualSpend, expectedSpend } = input
  const hasDelivered = typeof actualSpend === "number" && Number.isFinite(actualSpend)
  const pace = hasDelivered ? paceVsExpected(actualSpend, expectedSpend).pct : undefined
  const pacePct = pace === undefined ? undefined : roundPct(pace)

  const channels = channelLinesFromSpend(input.spendByChannel)
  const kpis = kpiTargetsSnapshot(input.savedCampaignKPIs)

  const state: Record<string, unknown> = {
    surface: "campaign-dashboard",
    version: input.currentVersion,
    flightDates: { start: input.flightStart, end: input.flightEnd },
    spend: {
      // Only set when real delivery is known. Do not mirror plan as delivered.
      ...(hasDelivered ? { delivered: actualSpend } : {}),
      plannedToDate: Number.isFinite(expectedSpend) ? expectedSpend : undefined,
      ...(pacePct !== undefined ? { pacePct } : {}),
    },
    time: {
      elapsedPct: input.timeMetrics.timeElapsedPct,
      daysElapsed: input.timeMetrics.daysElapsed,
      daysRemaining: input.timeMetrics.daysRemaining,
    },
  }

  if (!input.isUnfiltered) {
    state.selectedDateRange = {
      start: input.selectedStartYmd || null,
      end: input.selectedEndYmd || null,
    }
  }

  if (kpis) state.kpis = kpis
  if (channels.length) state.channels = channels

  return {
    route: {
      pathname: input.pathname || `/dashboard/${input.clientSlug}/${input.mbaNumber}`,
      clientSlug: input.clientSlug,
      mbaSlug: input.mbaNumber,
    },
    entities: {
      clientSlug: input.clientSlug,
      clientName: input.clientName,
      mbaNumber: input.mbaNumber,
      campaignName: input.campaignName,
      versionNumber: input.currentVersion,
    },
    generatedAt: new Date().toISOString(),
    state,
  }
}
