/**
 * Wall screen results (discovery section 7, option A): the biggest ROAS
 * lifts week on week, from the same numbers the campaign report uses. Pure:
 * the windows and the pick. Shows ROAS as a ratio and its change, never the
 * revenue or spend behind it (D1).
 */
import { addDaysISO } from "@/lib/dates/civil"
import type { ScreenResult } from "@/lib/screen/types"

const SHOWN = 3
/** A lift under this (percent) is noise, not a result. */
const MIN_LIFT_PCT = 1
/** Both weeks need at least this ROAS, so a near-empty week can't read as a 2,000% lift. */
const MIN_ROAS = 0.5

export type ResultWindows = { last: { from: string; to: string }; prior: { from: string; to: string } }

/**
 * The 7 days to Melbourne yesterday and the 7 before. Null unless the
 * campaign ran through both whole weeks, so a launch week never reads as a lift.
 */
export function resultWindows(yesterday: string, campaignStart: string | null, campaignEnd: string | null): ResultWindows | null {
  const priorFrom = addDaysISO(yesterday, -13)
  if (!campaignStart || !campaignEnd || campaignStart > priorFrom || campaignEnd < yesterday) return null
  return {
    last: { from: addDaysISO(yesterday, -6), to: yesterday },
    prior: { from: priorFrom, to: addDaysISO(yesterday, -7) },
  }
}

/** The three biggest lifts, ROAS to two places, change to the nearest percent. */
export function pickResults(
  candidates: readonly { client: string; campaign: string; roas: number | null; roasBefore: number | null }[],
): ScreenResult[] {
  const out: ScreenResult[] = []
  for (const c of candidates) {
    if (c.roas == null || c.roasBefore == null || !Number.isFinite(c.roas) || !Number.isFinite(c.roasBefore)) continue
    if (c.roas < MIN_ROAS || c.roasBefore < MIN_ROAS) continue
    const changePct = ((c.roas - c.roasBefore) / c.roasBefore) * 100
    if (changePct < MIN_LIFT_PCT) continue
    out.push({
      client: c.client,
      campaign: c.campaign,
      roas: Number(c.roas.toFixed(2)),
      roasBefore: Number(c.roasBefore.toFixed(2)),
      changePct: Number(changePct.toFixed(0)),
    })
  }
  return out.sort((a, b) => b.changePct - a.changePct || a.client.localeCompare(b.client, "en-AU")).slice(0, SHOWN)
}

/**
 * Results and creative are worked out once a day, when none are stored for
 * yesterday and it is 10am Melbourne or later (after the pacing and partner
 * ingest crons have landed yesterday's data). `?force=1` skips the hour.
 */
export const DAILY_PASS_FIRST_HOUR = 10

/** True when none are stored for yesterday. */
export function resultsAreDue(stored: { asOfDate: string } | null | undefined, yesterday: string): boolean {
  return !stored || stored.asOfDate !== yesterday
}
