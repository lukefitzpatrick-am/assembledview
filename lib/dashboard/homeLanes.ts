/**
 * Admin home (option 6, 9 Dec): the pure parts. My list split into the Tasks
 * and Activity starting lanes, calendar events into Meetings, line starts
 * grouped by day then campaign, the pacing box summary, the short brief
 * written from those numbers (rules, no AI call), the live and due-to-start
 * campaign lists and the spend by month by client chart.
 */
import { endOfWeek, type MyListBuckets, type MyListItem } from "@/lib/ava/inbox/myList"
import type { MyMeeting } from "@/lib/ava/inbox/graphRead"
import { isCampaignDueToStart, isCampaignLiveOn, type HomeMonthBar } from "@/lib/dashboard/homeBrief"
import { isPlannedBasisCampaignStatus } from "@/lib/dashboard/plannedSpendConsistency"
import { formatWholeMoney } from "@/lib/pacing/channel/lineCardFormat"
import { compareIssues, isLineInFlight, lineIssue, type LineIssue, type LineIssueKind } from "@/lib/pacing/lines/lineIssues"
import { markFor, type LineActionMark } from "@/lib/pacing/lines/lineActions"
import type { LineCardModel } from "@/lib/pacing/channel/lineCardTypes"
import { daysBetweenISO, isCivilDateISO, weekdayISO } from "@/lib/dates/civil"
import { round2, wholePercent } from "@/lib/money"

export type Lane = "tasks" | "starts"

const emptyBuckets = <T>(): { today: T[]; thisWeek: T[]; later: T[] } => ({ today: [], thisWeek: [], later: [] })

/**
 * Line starts go to Activity starting; everything else on My list is
 * something to do (tasks, meeting action items, mail, Teams and calendar
 * suggestions) and goes to Tasks. Meetings come from the calendar itself.
 * `shows` keeps a line start only when its campaign is in view (Mine/All).
 */
export function splitLanes(buckets: MyListBuckets, shows: (mba: string) => boolean = () => true): Record<Lane, MyListBuckets> {
  const out: Record<Lane, MyListBuckets> = { tasks: emptyBuckets(), starts: emptyBuckets() }
  for (const key of ["today", "thisWeek", "later"] as const) {
    for (const item of buckets[key]) {
      if (item.source !== "start") out.tasks[key].push(item)
      else if (!item.start || shows(item.start.mba)) out.starts[key].push(item)
    }
  }
  return out
}

export type MeetingBuckets = { today: MyMeeting[]; thisWeek: MyMeeting[]; later: MyMeeting[] }

/**
 * Calendar events into Today, the rest of this week (to Sunday) and Later.
 * Each day lists all-day events first, then by start time. An all-day event
 * that began earlier and runs into today (leave, a conference) shows today.
 */
export function bucketMeetings(meetings: readonly MyMeeting[], today: string): MeetingBuckets {
  const weekEnd = endOfWeek(today)
  const out = emptyBuckets<MyMeeting>()
  // An all-day event's end is the next midnight, so its last day is before the end date.
  const runsToday = (m: MyMeeting) => m.allDay && m.endsAt != null && m.endsAt.slice(0, 10) > today
  const order = (a: MyMeeting, b: MyMeeting) => a.day.localeCompare(b.day) || Number(b.allDay) - Number(a.allDay) || a.startsAt.localeCompare(b.startsAt)
  for (const m of [...meetings].sort(order)) {
    if (m.day < today && !runsToday(m)) continue
    if (m.day <= today) out.today.push(m)
    else if (m.day <= weekEnd) out.thisWeek.push(m)
    else out.later.push(m)
  }
  return out
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** "Thu 10 Dec" from YYYY-MM-DD; anything else as given. */
export function homeDayLabel(iso: string): string {
  if (!isCivilDateISO(iso)) return iso
  return `${DAYS[weekdayISO(iso)]} ${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`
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
    out.push([`${input.meetingsToday === 1 ? "One meeting" : `${spell(input.meetingsToday)} meetings`} on your calendar today.`])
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
  const changePct = before && before.planned > 0 ? wholePercent((bars[i]!.planned - before.planned) / before.planned) : null
  return { now: bars[i]!, before, changePct }
}

/** Up to six months of this financial year, ending with the month in progress (the Planned this month trend), each with its height as a share of the tallest. */
export function trendBars(bars: readonly HomeMonthBar[]): Array<HomeMonthBar & { height: number }> {
  const i = bars.findIndex((b) => b.inProgress)
  const shown = i < 0 ? [] : bars.slice(Math.max(0, i - 5), i + 1)
  const max = Math.max(...shown.map((b) => b.planned), 1)
  return shown.map((b) => ({ ...b, height: Math.max(0, b.planned) / max }))
}

/** How far through its dates a campaign is on `today` (0 to 1, both ends counted as whole days); null without valid dates. */
export function campaignElapsed(start: string, end: string, today: string): number | null {
  if (!isCivilDateISO(start) || !isCivilDateISO(end) || !isCivilDateISO(today)) return null
  const span = daysBetweenISO(start, end)
  if (span < 0) return null
  return Math.min(1, Math.max(0, (daysBetweenISO(start, today) + 1) / (span + 1)))
}

/** One row of `GET /api/media_plans` (latest version per plan), the fields the home lists use. */
export type HomePlanRow = {
  mba_number?: string | null
  campaign_name?: string | null
  mp_client_name?: string | null
  campaign_status?: string | null
  campaign_start_date?: string | null
  campaign_end_date?: string | null
  version_number?: number | string | null
  published_version_id?: number | string | null
}
export type HomeCampaign = { mba: string; client: string; campaign: string; start: string; end: string; status: string; href: string }

/**
 * Live campaigns (booked, approved or completed, or published with a newer
 * draft on top, live today) and campaigns due to start in the next 10 days
 * (not cancelled, not already live): `isCampaignLiveOn`, `isCampaignDueToStart`.
 * The list holds one row per plan (its latest version), so dates come from it.
 * Sorted by end day and start day. `shows` applies Mine/All.
 */
export function homeCampaignLists(rows: readonly HomePlanRow[], today: string, shows: (mba: string) => boolean = () => true): { live: HomeCampaign[]; dueToStart: HomeCampaign[] } {
  const live: HomeCampaign[] = []
  const dueToStart: HomeCampaign[] = []
  for (const r of rows) {
    const mba = (r.mba_number ?? "").trim()
    if (!mba || !shows(mba)) continue
    const status = (r.campaign_status ?? "").trim()
    const c: HomeCampaign = {
      mba,
      client: (r.mp_client_name ?? "").trim(),
      campaign: (r.campaign_name ?? "").trim() || mba,
      start: (r.campaign_start_date ?? "").slice(0, 10),
      end: (r.campaign_end_date ?? "").slice(0, 10),
      status,
      href: `/mediaplans/mba/${encodeURIComponent(mba)}/edit?version=${encodeURIComponent(String(r.version_number ?? ""))}`,
    }
    const published = r.published_version_id != null && r.published_version_id !== ""
    const counts = isPlannedBasisCampaignStatus(status) || (published && status.toLowerCase() !== "cancelled")
    const isLive = counts && isCampaignLiveOn(c.start, c.end, today)
    if (isLive) live.push(c)
    else if (status.toLowerCase() !== "cancelled" && isCampaignDueToStart(c.start, today, 10, false)) dueToStart.push(c)
  }
  live.sort((a, b) => a.end.localeCompare(b.end) || a.campaign.localeCompare(b.campaign))
  dueToStart.sort((a, b) => a.start.localeCompare(b.start) || a.campaign.localeCompare(b.campaign))
  return { live, dueToStart }
}

/** Most clients the chart names; the rest stack as "Other clients". */
const CHART_CLIENTS = 7
export const OTHER_CLIENTS = "Other clients"

/**
 * Spend by month by client for the stacked chart, from
 * `GET /api/dashboard/global-monthly-client-spend` (financial year, July
 * first). The biggest clients over the year get their own series (keys c0,
 * c1, ... so a client name never becomes a CSS name), the rest stack as one.
 * `keep` (Mine) leaves out clients with none of your campaigns (lower case).
 */
export function clientSpendChart(
  rows: ReadonlyArray<{ month?: string | null; data?: ReadonlyArray<{ client?: string | null; amount?: number | null }> | null }>,
  keep: ReadonlySet<string> | null,
  limit = CHART_CLIENTS,
): { data: Array<Record<string, number | string>>; series: Array<{ key: string; label: string }>; total: number } {
  const totals = new Map<string, number>()
  const months = rows.map((row) => {
    const byClient = new Map<string, number>()
    for (const d of row.data ?? []) {
      const client = (d.client ?? "").trim() || "Unspecified"
      const amount = typeof d.amount === "number" && Number.isFinite(d.amount) ? d.amount : 0
      if (amount <= 0 || (keep && !keep.has(client.toLowerCase()))) continue
      byClient.set(client, (byClient.get(client) ?? 0) + amount)
      totals.set(client, (totals.get(client) ?? 0) + amount)
    }
    return { month: (row.month ?? "").trim(), byClient }
  })
  const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([c]) => c)
  const named = ranked.length > limit + 1 ? ranked.slice(0, limit) : ranked
  const labels = ranked.length > named.length ? [...named, OTHER_CLIENTS] : named
  const series = labels.map((label, i) => ({ key: `c${i}`, label }))
  const keyOf = (client: string) => `c${named.includes(client) ? named.indexOf(client) : named.length}`
  const data = months
    .filter((m) => m.month)
    .map((m) => {
      const row: Record<string, number | string> = { month: m.month }
      for (const s of series) row[s.key] = 0
      for (const [client, amount] of m.byClient) row[keyOf(client)] = (row[keyOf(client)] as number) + amount
      return row
    })
  return { data, series, total: [...totals.values()].reduce((a, b) => a + b, 0) }
}

/**
 * The chart's download: one row per month, a column for every client (no
 * "Other clients" bucket) and a total, in dollars ex GST. Same filter as the chart.
 */
export function clientSpendCsvRows(
  rows: Parameters<typeof clientSpendChart>[0],
  keep: ReadonlySet<string> | null,
): { rows: Array<Record<string, string | number>>; columns: string[] } {
  const all = clientSpendChart(rows, keep, Number.POSITIVE_INFINITY)
  const columns = ["Month", ...all.series.map((s) => s.label), "Total"]
  return {
    columns,
    rows: all.data.map((d) => {
      const row: Record<string, string | number> = { Month: String(d.month) }
      let total = 0
      for (const s of all.series) {
        const v = round2(Number(d[s.key]))
        row[s.label] = v
        total += v
      }
      row.Total = round2(total)
      return row
    }),
  }
}
