/**
 * Q88/Q107: the person's one list, as on their morning board: today, the
 * rest of this week, next week on. Pure. AssembledView items (tasks,
 * upcoming line and burst starts, meeting suggestions) and the mail, Teams
 * and calendar suggestions go into the same three buckets.
 */
import { addDaysISO } from "@/lib/dates/civil"

export type MyListSource = "task" | "start" | "meeting" | "mail" | "teams" | "calendar"
export type MyListItem = {
  key: string
  source: MyListSource
  title: string
  note: string | null
  /** YYYY-MM-DD: the due, start or meeting day; null puts a suggestion in this week and a task in Later. */
  date: string | null
  client: string | null
  href: string | null
  /** A mail, Teams or calendar suggestion the person can accept or dismiss. */
  suggestionId?: number
  overdue?: boolean
  /** A campaign the person follows: first in its bucket. */
  followed?: boolean
  /** Line starts only: the plan, campaign, line id and "Meta Social, burst 2 of 3", so the home screen can group by campaign. */
  start?: { mba: string; campaign: string | null; line: string; what: string }
}
export type MyListBuckets = { today: MyListItem[]; thisWeek: MyListItem[]; later: MyListItem[] }

const dow = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay()

/** A Postgres timestamptz as text ("2026-12-10 01:00:00.5+00") or ISO, as a Date; invalid stays invalid. */
export function parsePgTime(text: string): Date {
  return new Date(text.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00"))
}

/** The date `n` working days (Mon to Fri) after `iso`; negative counts back. */
export function addWorkingDays(iso: string, n: number): string {
  let d = iso
  for (let left = Math.abs(n); left > 0; ) {
    d = addDaysISO(d, n > 0 ? 1 : -1)
    if (dow(d) !== 0 && dow(d) !== 6) left--
  }
  return d
}

/** Sunday of the week holding `iso` (weeks run Monday to Sunday). */
export function endOfWeek(iso: string): string {
  return addDaysISO(iso, (7 - dow(iso)) % 7)
}

export function bucketMyList(items: readonly MyListItem[], today: string): MyListBuckets {
  const weekEnd = endOfWeek(today)
  const out: MyListBuckets = { today: [], thisWeek: [], later: [] }
  const order = (a: MyListItem, b: MyListItem) => Number(!a.followed) - Number(!b.followed) || (a.date ?? "9999").localeCompare(b.date ?? "9999") || a.title.localeCompare(b.title)
  for (const item of [...items].sort(order)) {
    if (item.date != null && item.date <= today) out.today.push({ ...item, overdue: item.date < today })
    else if (item.date == null ? item.source !== "task" : item.date <= weekEnd) out.thisWeek.push(item)
    else out.later.push(item)
  }
  return out
}
