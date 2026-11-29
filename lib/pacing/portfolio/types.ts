import type { AssumedExpectedLine } from "@/lib/spend/assumedSpend"

export type PortfolioPace =
  | "behind"
  | "on_track"
  | "ahead"
  | "no_delivery"
  | "no_source"
  | "not_started"

export type ChannelSpendMode = "actual" | "reported" | "modelled" | "estimated" | "assumed"

export type ChannelSourceState = "reporting" | "connecting" | "not_started" | "no_source"

export type ChannelPacingRow = {
  channelKey: string
  label: string
  spendToDate: number
  budget: number
  expectedToDate: number
  spendPct: number
  pace: PortfolioPace
  spendMode: ChannelSpendMode
  deliverable: { unit: string; delivered: number; planned: number } | null
  sourceState: ChannelSourceState
  lineItemIds: string[]
}

export type CampaignPacingRow = {
  mbaNumber: string
  versionNumber: number
  clientName: string
  clientSlug: string
  campaignName: string
  status: string
  startDate: string
  endDate: string
  daysElapsed: number
  daysTotal: number
  daysLeft: number
  timePct: number
  /** With `pacing_paced_lines_basis` (S8): the budget of the channels that report spend; else the plan budget. */
  budget: number
  /** S8: the plan budget, set only when `budget` is the paced budget. */
  planBudget?: number
  spendToDate: number
  expectedToDate: number
  spendPct: number
  pace: PortfolioPace
  projectedFinish: number | null
  spendYesterday: number
  dailyRateActual: number
  dailyRatePlan: number
  kpi: { tracked: number; total: number } | null
  moneyAtRisk: number
  why: string
  channels: ChannelPacingRow[]
  /**
   * Last day counted (P1). Set on rows built since admin pacing counts to
   * Melbourne yesterday. A stored row without it was counted to its as-of day.
   */
  countToDate?: string
  /**
   * Campaign ended before the view day. Listed for ENDED_CAMPAIGN_LISTED_DAYS
   * after its end (`lib/pacing/endedCampaigns.ts`); expected is the full flight.
   */
  ended?: boolean
}

export type PortfolioPacingCounts = {
  live: number
  behind: number
  on_track: number
  ahead: number
  over_pacing: number
  attention: number
}

export type CampaignScheduleInput = {
  billingSchedule?: unknown
  deliverySchedule?: unknown
  monthlySpend?: unknown
  campaignBudget?: number
  /** Plan lines paced as assumed spend. Expected and, when Snowflake has no rows, delivered follow their bursts. */
  assumedLines?: AssumedExpectedLine[]
  /** S7 part 2: lines marked Not tracked (their plan). Their expected leaves the channel's slice. */
  notTrackedLines?: AssumedExpectedLine[]
  /**
   * Step-3 fallback for `resolveCampaignExpectedSpendToDate`, the same figure
   * the campaign page passes as `metrics.expectedSpendToDate`. Not stored on
   * the portfolio snapshot row.
   */
  metricsExpectedSpendToDate?: number
}
