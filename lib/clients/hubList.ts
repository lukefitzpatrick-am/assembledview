/**
 * Clients list (Q636, Q642): each client's status and the counters that
 * filter the list. Pure, so the page and its tests agree.
 */
import type { ClientHubSummary } from "@/lib/types/dashboard"

export type ClientListStatus = "setting_up" | "live" | "between" | "quiet" | "archived"

export type ClientListRow = ClientHubSummary & {
  status: ClientListStatus
  /** Overdue invoices; null when the finance read failed. */
  overdue: number | null
  /** Has an active Microsoft 365 Team link; null when the links read failed or is not set up. */
  teamLinked: boolean | null
  following: boolean
}

export type ClientCounterId = "all" | "following" | "live" | "setting_up" | "starting" | "overdue" | "no_team" | "archived"

export const STARTING_WITHIN_DAYS = 14

export const CLIENT_STATUS_LABEL: Record<ClientListStatus, string> = {
  setting_up: "Setting up",
  live: "Live",
  between: "Between campaigns",
  quiet: "No campaign this FY",
  archived: "Archived",
}

/** Archived wins; then setting up; then live; then anything booked this FY or ahead; else quiet. */
export function clientListStatus(row: ClientHubSummary, settingUp: boolean): ClientListStatus {
  if (row.archivedAt) return "archived"
  if (settingUp) return "setting_up"
  if (row.liveCampaigns > 0) return "live"
  if (row.nextStart || row.totalSpend > 0) return "between"
  return "quiet"
}

function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export function startsSoon(row: Pick<ClientHubSummary, "nextStart">, today: string): boolean {
  return Boolean(row.nextStart && row.nextStart > today && row.nextStart <= addDays(today, STARTING_WITHIN_DAYS))
}

/** Archived clients show only under the Archived counter (Q710). */
export function rowMatchesClientCounter(row: ClientListRow, counter: ClientCounterId, today: string): boolean {
  if (counter === "archived") return row.status === "archived"
  if (row.status === "archived") return false
  switch (counter) {
    case "all":
      return true
    case "following":
      return row.following
    case "live":
      return row.status === "live"
    case "setting_up":
      return row.status === "setting_up"
    case "starting":
      return startsSoon(row, today)
    case "overdue":
      return (row.overdue ?? 0) > 0
    case "no_team":
      return row.teamLinked === false
  }
}
