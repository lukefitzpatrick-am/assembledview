/**
 * Admin home (option 6, 9 Dec): the pure parts. My list split into three
 * lanes, line starts grouped by day then campaign, the pacing box summary,
 * and the short brief written from those numbers (rules, no AI call).
 */
import type { MyListBuckets, MyListItem } from "@/lib/ava/inbox/myList"
import type { HomeMonthBar } from "@/lib/dashboard/homeBrief"
import { formatWholeMoney } from "@/lib/pacing/channel/lineCardFormat"
import { compareIssues, isLineInFlight, lineIssue, type LineIssue, type LineIssueKind } from "@/lib/pacing/lines/lineIssues"
import { markFor, type LineActionMark } from "@/lib/pacing/lines/lineActions"
import type { LineCardModel } from "@/lib/pacing/channel/lineCardTypes"

export type Lane = "tasks" | "meetings" | "starts"

/** Tasks and mail or Teams asks go to Tasks; calendar prep and meeting follow-ups to Meetings; line starts to Activity starting. */
function laneOf(item: MyListItem): Lane {
  if (item.source === "start") return "starts"
  if (item.source === "calendar" || item.source === "meeting") return "meetings"
  return "tasks"
}

export function splitLanes(buckets: MyListBuckets): Record<Lane, MyListBuckets> {
  const empty = (): MyListBuckets => ({ today: [], thisWeek: [], later: [] })
  const out: Record<Lane, MyListBuckets> = { tasks: empty(), meetings: empty(), starts: empty() }
  for (const key of ["today", "thisWeek", "later"] as const) {
    for (const item of buckets[key]) out[laneOf(item)][key].push(item)
  }
  return out
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** "Thu 10 Dec" from YYYY-MM-DD; anything else as given. */
export function homeDayLabel(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso
  const d = new Date(`${iso}T00:00:00Z`)
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`
}

type StartCampaign = { key: string; label: string; followed: boolean; items: MyListItem[] }
export type StartDay = { day: string; lines: number; campaigns: StartCampaign[] }

/** Line starts by day (earliest first), then campaign (followed first, then most lines). */
export function groupStarts(items: readonly MyListItem[]): StartDay[] {
  const days = new Map<string, Map<string, StartCampaign>>()
  for (const item of items) {
    if (item.source !== "start") continue
    const day = item.date ?? ""
    const mba = item.start?.mba ?? item.href ?? item.key
    const campaigns = days.get(day) ?? new Map<string, StartCampaign>()
    days.set(day, campaigns)
    const group = campaigns.get(mba) ?? {
      key: `${day}:${mba}`,
      label: [item.client, item.start?.campaign ?? item.start?.mba].filter(Boolean).join(" · ") || item.title,
      followed: false,
      items: [],
    }
    group.followed ||= Boolean(item.followed)
    group.items.push(item)
    campaigns.set(mba, group)
  }
  return [...days.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, campaigns]) => {
      const list = [...campaigns.values()].sort(
        (a, b) => Number(b.followed) - Number(a.followed) || b.items.length - a.items.length || a.label.localeCompare(b.label),
      )
      return { day, lines: list.reduce((n, c) => n + c.items.length, 0), campaigns: list }
    })
}

type PacingItem = { line: LineCardModel; issue: LineIssue }
export type HomePacing = {
  /** Lines in flight on the last counted day. */
  inFlight: number
  /** Issues not marked as actioned, worst first: what Pacing Today lists. */
  open: PacingItem[]
  /** Money at stake on the open issues, either way. */
  atStake: number
  /** Every issue, marked or not, for the health bar. */
  counts: Record<LineIssueKind, number>
}

/** The pacing box: the same rules and marks as Pacing Today (lineIssue, markFor). */
export function summarisePacing(
  lines: readonly LineCardModel[],
  countTo: string,
  marks: readonly LineActionMark[],
  viewDay: string,
): HomePacing {
  const counts: Record<LineIssueKind, number> = { behind: 0, over_pacing: 0, ahead: 0, kpi_off: 0, no_delivery: 0 }
  const open: PacingItem[] = []
  let inFlight = 0
  for (const line of lines) {
    if (!isLineInFlight(line, countTo)) continue
    inFlight++
    const issue = lineIssue(line, countTo)
    if (!issue) continue
    counts[issue.kind]++
    if (!markFor(marks, line, issue.kind, viewDay)) open.push({ line, issue })
  }
  open.sort((a, b) => compareIssues(a.issue, b.issue))
  const atStake = open.reduce((sum, { issue }) => sum + Math.abs(issue.moneyAtStake ?? 0), 0)
  return { inFlight, open, atStake, counts }
}

/** A brief sentence: plain text with linked parts. */
export type BriefPart = string | { text: string; href: string }

const ISSUE_WORDS: Record<LineIssueKind, string> = {
  behind: "is behind",
  over_pacing: "is over pacing",
  ahead: "is ahead of plan",
  kpi_off: "is off a KPI target",
  no_delivery: "has no delivery yet",
}

/**
 * Two or three sentences for the top of the home screen, from the same
 * numbers the page shows. Rules only: names the worst pacing lines, overdue
 * tasks, and the busiest start day. Empty parts are left out.
 */
export function homeBrief(input: {
  pacing: HomePacing | null
  overdue: readonly MyListItem[]
  meetingsToday: number
  startDays: readonly StartDay[]
  lineHref: (line: LineCardModel) => string
}): BriefPart[][] {
  const out: BriefPart[][] = []
  const top = input.pacing?.open.slice(0, 2) ?? []
  const open = input.pacing?.open.length ?? 0
  const things = open + input.overdue.length
  if (things > 0) {
    const s: BriefPart[] = [`${things === 1 ? "One thing needs" : `${spell(things)} things need`} you today. `]
    for (const { line, issue } of top) {
      s.push({ text: `${line.platform} on ${line.campaignName}`, href: input.lineHref(line) })
      const stake = issue.moneyAtStake
      s.push(` ${ISSUE_WORDS[issue.kind]}${stake ? `, with about ${formatWholeMoney(Math.abs(stake))} at stake` : ""}. `)
    }
    if (open > top.length) s.push({ text: `${spell(open - top.length)} more pacing line${open - top.length === 1 ? "" : "s"}`, href: "/pacing" }, ` also need${open - top.length === 1 ? "s" : ""} action. `)
    if (input.overdue.length === 1) {
      const t = input.overdue[0]!
      s.push(t.href ? { text: t.title, href: t.href } : t.title, " is overdue.")
    } else if (input.overdue.length > 1) {
      s.push(`${spell(input.overdue.length)} tasks are overdue.`)
    }
    out.push(trimLast(s))
  } else if (input.pacing) {
    out.push(["Nothing is overdue and no pacing needs action."])
  }
  if (input.meetingsToday > 0) {
    out.push([`${input.meetingsToday === 1 ? "One meeting" : `${spell(input.meetingsToday)} meetings`} to prepare for today.`])
  }
  const busiest = [...input.startDays].sort((a, b) => b.lines - a.lines || a.day.localeCompare(b.day))[0]
  if (busiest && busiest.lines >= 5) {
    const lead = busiest.campaigns[0]!
    out.push([
      `${homeDayLabel(busiest.day)} is busiest for starts: ${busiest.lines} lines, ${lead.items.length} on `,
      lead.items[0]?.href ? { text: lead.label, href: lead.items[0].href } : lead.label,
      ".",
    ])
  }
  return out
}

const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"]
const spell = (n: number) => WORDS[n] ?? String(n)
const trimLast = (parts: BriefPart[]): BriefPart[] => {
  const last = parts[parts.length - 1]
  if (typeof last === "string") parts[parts.length - 1] = last.trimEnd()
  return parts
}

/** The month in progress, the month before it in this financial year (none in July), and the whole-percent change. */
export function plannedThisMonth(bars: readonly HomeMonthBar[]): { now: HomeMonthBar; before: HomeMonthBar | null; changePct: number | null } | null {
  const i = bars.findIndex((b) => b.inProgress)
  if (i < 0) return null
  const before = i > 0 ? bars[i - 1]! : null
  const changePct = before && before.planned > 0 ? Math.round(((bars[i]!.planned - before.planned) / before.planned) * 100) : null
  return { now: bars[i]!, before, changePct }
}
