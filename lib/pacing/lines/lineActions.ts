/**
 * Mark as actioned (Q158), the pure half. Client-safe.
 * A mark takes one Today issue off the list for 3 working days (Mon to Fri,
 * no public holidays, the same rule as Codex's recurring tasks) and shows who
 * marked it. A different issue on the same line shows again at once.
 */
import { addDaysISO, daysBetweenISO } from "@/lib/dates/civil"
import type { LineIssueKind } from "@/lib/pacing/lines/lineIssues"

const ACTIONED_WORKING_DAYS = 3

const LINE_ISSUE_KINDS: readonly LineIssueKind[] = ["behind", "over_pacing", "ahead", "kpi_off", "no_delivery"]

export type LineActionMark = {
  id: number
  mbaNumber: string
  lineItemId: string
  issueKind: LineIssueKind
  actionedBy: string
  actionedByName: string | null
  note: string | null
  actionedOn: string
  hiddenUntil: string
}

/** 2024-01-01 was a Monday. 0 = Monday ... 6 = Sunday. */
function weekdayIndex(iso: string): number {
  return (((daysBetweenISO("2024-01-01", iso) % 7) + 7) % 7)
}

/** The day `n` working days (Mon to Fri) after `iso`. */
export function addWorkingDays(iso: string, n: number): string {
  let day = iso
  let left = n
  while (left > 0) {
    day = addDaysISO(day, 1)
    if (weekdayIndex(day) < 5) left -= 1
  }
  return day
}

/** Last day a mark made on `actionedOn` keeps the issue off Today. */
export function hiddenUntilFor(actionedOn: string): string {
  return addWorkingDays(actionedOn, ACTIONED_WORKING_DAYS)
}

export function isLineIssueKind(value: unknown): value is LineIssueKind {
  return typeof value === "string" && (LINE_ISSUE_KINDS as readonly string[]).includes(value)
}

/** The newest mark that hides this line's issue on `viewDay`, or null. */
export function markFor(
  marks: readonly LineActionMark[],
  line: { mba: string; lineItemId: string },
  kind: LineIssueKind,
  viewDay: string,
): LineActionMark | null {
  const id = line.lineItemId.trim().toLowerCase()
  const mba = line.mba.trim().toLowerCase()
  let best: LineActionMark | null = null
  for (const mark of marks) {
    if (mark.lineItemId !== id || mark.mbaNumber.toLowerCase() !== mba || mark.issueKind !== kind) continue
    if (viewDay < mark.actionedOn || viewDay > mark.hiddenUntil) continue
    if (!best || mark.id > best.id) best = mark
  }
  return best
}
