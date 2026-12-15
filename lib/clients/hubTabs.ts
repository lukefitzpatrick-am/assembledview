/**
 * Client hub tabs (Q370/Q375, Luke 14 Dec 2026): one staff page per client at
 * /client/[slug] with Overview, Campaigns, Web & search, Creative, Invoices,
 * Work, Brain, Onboarding (CC1, Q570) and Setup. Staff only for now (Q374): clients keep /dashboard/[slug].
 */
import { campaignOverviewSummary } from "@/lib/pacing/lines/campaignOverview"
import type { PacingLine } from "@/lib/pacing/lines/types"
import { statusFromExpectedPct, type ExpectedPaceBand } from "@/lib/pacing/status"

export const HUB_TABS = [
  { id: "overview", label: "Overview" },
  { id: "campaigns", label: "Campaigns" },
  { id: "web", label: "Web & search" },
  { id: "creative", label: "Creative" },
  { id: "invoices", label: "Invoices" },
  { id: "work", label: "Work" },
  { id: "brain", label: "Brain" },
  { id: "onboarding", label: "Onboarding" },
  { id: "setup", label: "Setup" },
] as const

export type HubTab = (typeof HUB_TABS)[number]["id"]

/** Tabs after the client-facing ones, shown after a "Staff only" divider (Q638). */
export const STAFF_ONLY_FROM: HubTab = "work"

/**
 * The tab bar for a client (Q640): Onboarding comes first while the client is
 * setting up, and leaves the bar once onboarding closes (Setup links to it as
 * Onboarding history; ?tab=onboarding still opens it).
 */
export function hubTabsFor(settingUp: boolean): (typeof HUB_TABS)[number][] {
  const rest = HUB_TABS.filter((t) => t.id !== "onboarding")
  return settingUp ? [HUB_TABS.find((t) => t.id === "onboarding")!, ...rest] : rest
}

/** An unknown or missing ?tab= opens the first tab: Overview, or Onboarding while setting up (Q640). */
export function parseHubTab(value: string | string[] | null | undefined, settingUp = false): HubTab {
  const raw = Array.isArray(value) ? value[0] : value
  return HUB_TABS.find((tab) => tab.id === raw)?.id ?? (settingUp ? "onboarding" : "overview")
}

/**
 * The hub URL for a tab. Keeps the date range (fy, startDate, endDate); drops everything else.
 * Overview has no ?tab=, except while setting up, when a bare URL opens Onboarding.
 */
export function hubTabHref(slug: string, tab: HubTab, current?: URLSearchParams | null, settingUp = false): string {
  const next = new URLSearchParams()
  for (const key of ["fy", "startDate", "endDate"]) {
    const value = current?.get(key)
    if (value) next.set(key, value)
  }
  if (tab !== "overview" || settingUp) next.set("tab", tab)
  const query = next.toString()
  return `/client/${encodeURIComponent(slug)}${query ? `?${query}` : ""}`
}

export type CampaignPace = {
  /** Percent of expected spend to date. NaN when nothing is expected yet. */
  pct: number
  band: ExpectedPaceBand
  /** Projected finish minus booked, whole dollars. Negative is short. */
  atStake: number
  booked: number
  spent: number
  expected: number
}

/**
 * Pace per campaign from Pacing's stored lines, keyed by lower-case MBA. The
 * same rollup as Pacing's campaign overview, so the two pages agree.
 */
export function paceByMba(lines: readonly PacingLine[], countTo: string, mbas?: ReadonlySet<string>): Map<string, CampaignPace> {
  const groups = new Map<string, PacingLine[]>()
  for (const line of lines) {
    const key = (line.mba ?? "").trim().toLowerCase()
    if (!key || (mbas && !mbas.has(key))) continue
    const list = groups.get(key)
    if (list) list.push(line)
    else groups.set(key, [line])
  }
  const out = new Map<string, CampaignPace>()
  for (const [mba, group] of groups) {
    const summary = campaignOverviewSummary(group, countTo)
    if (summary.countsOnly) continue
    out.set(mba, {
      pct: summary.pctOfExpected,
      band: statusFromExpectedPct(summary.pctOfExpected),
      atStake: summary.atStake,
      booked: summary.booked,
      spent: summary.spent,
      expected: summary.expected,
    })
  }
  return out
}

export type HubCounterId = "all" | "live" | "behind" | "starting" | "overdue"

export type HubCampaignRow = {
  mbaNumber: string
  /** live | planned | completed | paused, as the hub buckets them. */
  status: string
  startDate?: string
  isDueToStart: boolean
}

/** Does a campaign row pass the Overview counter filter? Invoices overdue filters no campaigns. */
export function rowMatchesCounter(row: HubCampaignRow, counter: HubCounterId, pace: ReadonlyMap<string, CampaignPace>): boolean {
  if (counter === "all" || counter === "overdue") return true
  if (counter === "live") return row.status === "live"
  if (counter === "starting") return row.isDueToStart
  const band = pace.get(row.mbaNumber.trim().toLowerCase())?.band
  return band === "behind"
}

/** Behind campaigns and the dollars short on them (negative at stake only). */
export function behindSummary(rows: readonly HubCampaignRow[], pace: ReadonlyMap<string, CampaignPace>): { count: number; short: number } {
  let count = 0
  let short = 0
  for (const row of rows) {
    const item = pace.get(row.mbaNumber.trim().toLowerCase())
    if (item?.band !== "behind") continue
    count += 1
    if (item.atStake < 0) short += -item.atStake
  }
  return { count, short }
}
