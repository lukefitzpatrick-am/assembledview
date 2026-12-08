import { addDaysISO } from "@/lib/dates/civil"

/** Days in a pacing sparkline. */
export const RECENT_DAYS = 14

/**
 * One value per day for the `RECENT_DAYS` days ending on `countTo`, oldest
 * first, summed from fact rows the composer already read (no extra query).
 * A day with no row is 0, and so is a day before `lineStart` (the card
 * counts from the line's own start). Feeds the All live lines sparkline.
 */
export function recentDaily<T extends { DATE_DAY: string }>(
  facts: readonly T[],
  countTo: string,
  value: (fact: T) => number | null | undefined,
  lineStart = "",
): number[] {
  const first = addDaysISO(countTo, 1 - RECENT_DAYS)
  const out = new Array<number>(RECENT_DAYS).fill(0)
  const index = new Map(out.map((_, i) => [addDaysISO(first, i), i]))
  for (const fact of facts) {
    if (fact.DATE_DAY < lineStart) continue
    const i = index.get(fact.DATE_DAY)
    const v = Number(value(fact))
    if (i !== undefined && Number.isFinite(v)) out[i]! += v
  }
  return out
}
