/**
 * Agency summary (Q670, Q675-677): open tasks by client and by person, with
 * estimated hours (a task's estimate or its type's default, Q673). Pure, so
 * the store and the screen share it.
 */
import { addDaysISO } from "@/lib/dates/civil"
import { melbourneParts } from "@/lib/dates/melbourne"
import { wholePercent } from "@/lib/money"

/** When a task is due, from today (Sydney civil date). */
export type DueBucket = "overdue" | "week" | "next" | "later" | "none"

/** One grouped row from the store: open tasks for a client, person, status and due bucket. */
export type AgencyRow = {
  client_id: number | null
  email: string | null
  status: string
  bucket: DueBucket
  n: number
  minutes: number
  /** Tasks counted at a default estimate. */
  no_estimate: number
}

type AgencyClient = {
  client_id: number | null
  open: number
  overdue: number
  waiting: number
  minutes: number
  /** Who has them, most first. Null email: no one. */
  people: Array<{ email: string | null; n: number }>
}

type AgencyPerson = {
  email: string
  name: string
  /** Hours a week for tasks (0173, default 30). */
  hours: number
  open: number
  overdue: number
  /** Overdue plus due by Sunday: the work this week. */
  week_minutes: number
  next_minutes: number
  /** Due after next week, or with no due date. */
  later_minutes: number
}

export type AgencySummary = {
  today: string
  week_end: string
  totals: {
    open: number
    overdue: number
    unassigned: number
    no_estimate: number
    week_minutes: number
    /** The active team's task hours a week, in minutes. */
    team_week_minutes: number
  }
  clients: AgencyClient[]
  people: AgencyPerson[]
}

/** Today, this Sunday and next Sunday (Sydney civil dates). */
export function agencyWeek(now: Date): { today: string; weekEnd: string; nextEnd: string } {
  const p = melbourneParts(now)
  const toSunday = p.weekday === 0 ? 0 : 7 - p.weekday
  const weekEnd = addDaysISO(p.ymd, toSunday)
  return { today: p.ymd, weekEnd, nextEnd: addDaysISO(weekEnd, 7) }
}

export function buildAgencySummary(
  rows: readonly AgencyRow[],
  people: ReadonlyArray<{ email: string; name: string; hours: number }>,
  today: string,
  weekEnd: string
): AgencySummary {
  const totals = { open: 0, overdue: 0, unassigned: 0, no_estimate: 0, week_minutes: 0, team_week_minutes: 0 }
  const clients = new Map<string, AgencyClient & { who: Map<string, number> }>()
  const byEmail = new Map<string, AgencyPerson>()
  const outPeople = people.map((p) => {
    const row: AgencyPerson = {
      email: p.email.toLowerCase(),
      name: p.name,
      hours: p.hours,
      open: 0,
      overdue: 0,
      week_minutes: 0,
      next_minutes: 0,
      later_minutes: 0,
    }
    byEmail.set(row.email, row)
    totals.team_week_minutes += Math.round(p.hours * 60)
    return row
  })

  for (const r of rows) {
    const n = Number(r.n) || 0
    const minutes = Number(r.minutes) || 0
    const overdue = r.bucket === "overdue"
    const thisWeek = overdue || r.bucket === "week"
    totals.open += n
    if (overdue) totals.overdue += n
    if (!r.email) totals.unassigned += n
    totals.no_estimate += Number(r.no_estimate) || 0
    if (thisWeek) totals.week_minutes += minutes

    const key = r.client_id == null ? "none" : String(r.client_id)
    const client =
      clients.get(key) ??
      { client_id: r.client_id, open: 0, overdue: 0, waiting: 0, minutes: 0, people: [], who: new Map<string, number>() }
    clients.set(key, client)
    client.open += n
    if (overdue) client.overdue += n
    if (r.status === "waiting") client.waiting += n
    client.minutes += minutes
    const who = r.email ?? ""
    client.who.set(who, (client.who.get(who) ?? 0) + n)

    const person = r.email ? byEmail.get(r.email.toLowerCase()) : undefined
    if (!person) continue
    person.open += n
    if (overdue) person.overdue += n
    if (thisWeek) person.week_minutes += minutes
    else if (r.bucket === "next") person.next_minutes += minutes
    else person.later_minutes += minutes
  }

  const clientList = [...clients.values()]
    .map(({ who, ...c }) => ({
      ...c,
      people: [...who].map(([email, n]) => ({ email: email || null, n })).sort((a, b) => b.n - a.n),
    }))
    // Most overdue first, then most hours; tasks with no client last.
    .sort((a, b) => Number(a.client_id == null) - Number(b.client_id == null) || b.overdue - a.overdue || b.minutes - a.minutes)

  return { today, week_end: weekEnd, totals, clients: clientList, people: outPeople }
}

/** Q677: green under 80% of a person's week, amber 80 to 100%, red over. */
export type LoadBand = "under" | "near" | "over"

export function loadBand(minutes: number, hours: number): LoadBand {
  const week = hours * 60
  if (week <= 0) return minutes > 0 ? "over" : "under"
  if (minutes > week) return "over"
  return minutes >= week * 0.8 ? "near" : "under"
}

/** Width of a person's bar, 0 to 100. */
export function loadPercent(minutes: number, hours: number): number {
  const week = hours * 60
  if (week <= 0) return minutes > 0 ? 100 : 0
  return Math.min(100, wholePercent(minutes / week))
}
