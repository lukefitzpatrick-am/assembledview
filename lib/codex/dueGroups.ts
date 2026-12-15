/**
 * Focus list groups on Tasks (Codex redesign, Q615 option 1): each task sits
 * under one heading by its due date, relative to the Melbourne day. Pure.
 */
import { toSydneyCivilYmd } from "@/lib/codex/dueDate"
import { addDaysISO } from "@/lib/dates/civil"

export type DueGroup = "overdue" | "today" | "week" | "later" | "none"

export const DUE_GROUP_LABELS: Record<DueGroup, string> = {
  overdue: "Overdue",
  today: "Today",
  week: "Next 7 days",
  later: "Later",
  none: "No due date",
}

/** The heading a task sits under. Done tasks are never overdue. */
export function dueGroupFor(due: string | null | undefined, status: string | null | undefined, todayYmd: string): DueGroup {
  const ymd = toSydneyCivilYmd(due)
  if (!ymd) return "none"
  if (ymd < todayYmd) return status === "done" ? "later" : "overdue"
  if (ymd === todayYmd) return "today"
  return ymd <= addDaysISO(todayYmd, 7) ? "week" : "later"
}

/** Rows with a heading before each new group, in the order given (the list is already sorted by due date). */
export function withDueHeadings<T>(
  rows: readonly T[],
  groupOf: (row: T) => DueGroup,
  /** Minutes a row counts for (Q673), summed per heading. */
  minutesOf: (row: T) => number = () => 0,
): Array<{ heading: DueGroup; count: number; minutes: number } | { row: T }> {
  const out: Array<{ heading: DueGroup; count: number; minutes: number } | { row: T }> = []
  let current: { heading: DueGroup; count: number; minutes: number } | null = null
  for (const row of rows) {
    const group = groupOf(row)
    if (!current || current.heading !== group) {
      current = { heading: group, count: 0, minutes: 0 }
      out.push(current)
    }
    current.count += 1
    current.minutes += minutesOf(row)
    out.push({ row })
  }
  return out
}
