import type { FeePctsByVersionId } from "@/lib/delivery/directDigitalFeeLookup"
import {
  expectedForWindow,
  impressionsNotTracked,
  NO_IMPRESSION_TRACKING,
  plannedTotal,
  sumInWindow,
  type NetSpendBasis,
  type PacingWindow,
} from "@/lib/pacing/expectedForWindow"

/** Optional pacing inputs every spend channel adapter accepts. */
export type ChannelPacingInputs = {
  /** Fee percents by version id, for netting fee-inclusive spend goals. */
  feePctsByVersionId?: FeePctsByVersionId
  /** Version id used when a line carries none. */
  estimateVersionId?: number | null
  /** Override "to date" (defaults to Melbourne yesterday, capped at campaign end). Tests pass a fixed day. */
  pacingAsAtISO?: string
  /**
   * B23: REPORTED_SPEND by line then day. Social sections read it only for a
   * fixed-cost line with a fixed cost from date (switch on).
   */
  reportedSpendByLineDate?: Map<string, Map<string, number>>
  /** B23 (`fixed_cost_from_date` with `fixed_cost_report_net`). Unset reads the browser switch snapshot. */
  fixedCostFromDate?: boolean
  /** B23fix P14 (`expert_package_quantity`). Unset reads the browser switch snapshot. */
  packageNoUnitTarget?: boolean
}

export type PaceFigures = {
  delivered: number
  /** Expected for the selected window. */
  expected: number
  /** Expected campaign start to as at, no filter. */
  expectedToDate: number
  planned: number
}

export type LinePace = {
  spend: PaceFigures
  deliverables: PaceFigures & {
    /**
     * False when the line has clicks but no impressions across its whole
     * delivery ("No impression tracking", REP-5). Falls back to the window
     * when the caller has no whole-delivery figures.
     */
    tracked: boolean
  }
}

export type LinePaceDay = {
  date: string
  spend: number
  deliverable: number
  impressions?: number
  clicks?: number
}

/**
 * One line's delivered and expected figures for the window.
 * A line whose deliverable is impressions and that has clicks but no
 * impressions across its whole delivery has no impression tracking, decided
 * by impressionsNotTracked exactly as Direct Booked Digital does (REP-5;
 * Luke, 29 Oct 2026). It is left out of expected impressions, the channel's
 * planned impressions (sumLinePaces) and CPM (the adapters), and the card and
 * line read "No impression tracking". `wholeDelivery` carries the line's
 * impressions and clicks over every row fetched for the campaign; without it
 * the window decides.
 */
export function computeLinePace(input: {
  rawBursts: unknown
  daily: readonly LinePaceDay[]
  window: PacingWindow
  toDate: PacingWindow
  basis?: NetSpendBasis | null
  deliverableIsImpressions: boolean
  /** Impressions and clicks across the line's whole delivery (REP-5). */
  wholeDelivery?: { impressions: number; clicks: number } | null
  /**
   * B23fix P14: a package line with `expert_package_quantity` on has no unit
   * target, so no expected or planned deliverables. Unset: as before.
   */
  noUnitTarget?: boolean
}): LinePace {
  const { rawBursts, daily, window, toDate, basis, deliverableIsImpressions, wholeDelivery } = input
  const noUnitTarget = input.noUnitTarget === true
  const deliveredSpend = sumInWindow(daily, window, (d) => d.spend)
  const deliveredDeliverables = sumInWindow(daily, window, (d) => d.deliverable)
  const tracked = deliverableIsImpressions
    ? !impressionsNotTracked(
        wholeDelivery ?? {
          impressions: sumInWindow(daily, window, (d) => d.impressions ?? d.deliverable),
          clicks: sumInWindow(daily, window, (d) => d.clicks ?? 0),
        },
      )
    : true
  return {
    spend: {
      delivered: deliveredSpend,
      expected: expectedForWindow(rawBursts, "spend", window, basis),
      expectedToDate: expectedForWindow(rawBursts, "spend", toDate, basis),
      planned: plannedTotal(rawBursts, "spend", basis),
    },
    deliverables: {
      delivered: deliveredDeliverables,
      expected: tracked && !noUnitTarget ? expectedForWindow(rawBursts, "deliverables", window) : 0,
      expectedToDate: tracked && !noUnitTarget ? expectedForWindow(rawBursts, "deliverables", toDate) : 0,
      planned: noUnitTarget ? 0 : plannedTotal(rawBursts, "deliverables"),
      tracked,
    },
  }
}

function addFigures(a: PaceFigures, b: PaceFigures): PaceFigures {
  return {
    delivered: a.delivered + b.delivered,
    expected: a.expected + b.expected,
    expectedToDate: a.expectedToDate + b.expectedToDate,
    planned: a.planned + b.planned,
  }
}

const ZERO: PaceFigures = { delivered: 0, expected: 0, expectedToDate: 0, planned: 0 }

/**
 * Channel totals: the sum of its lines. Lines with no impression tracking
 * stay out of planned deliverables, as on Direct Booked Digital (REP-5),
 * unless every line is untracked: then the card shows the full plan.
 */
export function sumLinePaces(paces: readonly LinePace[]): LinePace {
  const total = paces.reduce<LinePace>(
    (acc, p) => ({
      spend: addFigures(acc.spend, p.spend),
      deliverables: {
        ...addFigures(acc.deliverables, p.deliverables),
        tracked: acc.deliverables.tracked && p.deliverables.tracked,
      },
    }),
    { spend: { ...ZERO }, deliverables: { ...ZERO, tracked: true } },
  )
  const trackedLines = paces.filter((p) => p.deliverables.tracked)
  if (trackedLines.length > 0 && trackedLines.length < paces.length) {
    total.deliverables.planned = trackedLines.reduce((sum, p) => sum + p.deliverables.planned, 0)
  }
  return total
}

/**
 * C-41: line indexes grouped by deliverable unit, in first-seen order. More
 * than one group means the channel mixes units, so it gets one deliverable
 * card per unit instead of one card summing clicks with impressions.
 */
export function linesByDeliverableUnit<K>(units: readonly K[]): Array<{ unit: K; indexes: number[] }> {
  const groups = new Map<K, number[]>()
  units.forEach((unit, index) => {
    const list = groups.get(unit)
    if (list) list.push(index)
    else groups.set(unit, [index])
  })
  return [...groups.entries()].map(([unit, indexes]) => ({ unit, indexes }))
}

/** True when the line's spend should count towards CPM (it has impression tracking). */
export function countsTowardsCpm(pace: LinePace): boolean {
  return pace.deliverables.tracked
}

/** Card note when some lines have no impression tracking. */
export function untrackedNote(paces: readonly LinePace[]): string | null {
  const n = paces.filter((p) => !p.deliverables.tracked).length
  if (n === 0) return null
  return `${NO_IMPRESSION_TRACKING} on ${n} ${n === 1 ? "line" : "lines"}`
}

/** Line note for a line with no impression tracking. */
export function untrackedLineNote(pace: LinePace): string | null {
  return pace.deliverables.tracked ? null : NO_IMPRESSION_TRACKING
}
