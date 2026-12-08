/**
 * R7: what Fill form on AVA's outline card sets on the create form. Pure. The
 * create page applies it with the same setters as the planner prefill. Digital
 * lines (search, social, programmatic, display, video, audio, BVOD) go in as
 * loaded lines (the container's own hydrate path):
 * one burst per month at the monthly budget, or one burst for a total, with
 * the outline's fees flag; the form works out fees, media and deliverables.
 * Other channels get a target only.
 */
import type { AvaPlanOutline } from "@/lib/ava/tools/types"
import { parsePrefillYmd } from "@/lib/mediaplan/createPrefill"
import {
  BVOD_BUY_TYPE_OPTIONS,
  DIGIAUDIO_BUY_TYPE_OPTIONS,
  DIGITALDISPLAY_BUY_TYPE_OPTIONS,
  DIGIVIDEO_BUY_TYPE_OPTIONS,
  PROGAUDIO_BUY_TYPE_OPTIONS,
  PROGBVOD_BUY_TYPE_OPTIONS,
  PROGDISPLAY_BUY_TYPE_OPTIONS,
  PROGOOH_BUY_TYPE_OPTIONS,
  PROGVIDEO_BUY_TYPE_OPTIONS,
  SEARCH_BUY_TYPE_OPTIONS,
  SOCIALMEDIA_BUY_TYPE_OPTIONS,
} from "@/lib/mediaplan/expertGridChannelConfig"
import { isEmptyLineItem } from "@/lib/mediaplan/stripEmptyLineItems"
import { isOutlineLineChannel, type OutlineLineChannelKey } from "@/lib/ava/planOutline"
import { fromCents } from "@/lib/money/cents"
import type { CreateTargetRow } from "@/lib/planning/mapEngineSplitToCreateTargets"

export type PlanOutlineFill = {
  clientId: string
  campaignName: string | null
  start: Date
  end: Date
  /** Dollars; null leaves the campaign budget as it is (budgets without fees). */
  budgetDollars: number | null
  toggles: string[]
  targets: CreateTargetRow[]
  /** Loaded-line shape for the create page's line resume, keyed as it is ("search", "social"). */
  lines: Partial<Record<LineChannel, Record<string, unknown>[]>>
}

/**
 * Why Fill form must not run, or null. It runs once per form (an outline or a
 * planner prefill), before the plan is saved, for the client already picked
 * (or none), never over a name, date or budget the person typed and never over
 * lines on any channel but radio and OOH. Radio and OOH lines loaded from a
 * schedule through the ingest review are kept, so the file and the outline can
 * come in either order.
 */
export function planOutlineFillRefusal(args: {
  saved: boolean
  earlierFill: boolean
  selectedClientId: string
  outlineClientId: string
  /** The person typed the campaign name, a date or the budget. */
  typedCampaignFields: boolean
  /** Lines on every channel except radio and OOH. */
  otherLines: readonly Record<string, unknown>[]
}): string | null {
  if (args.saved) return "This plan is already saved, so its client is fixed. Start a new plan to use the outline."
  if (args.earlierFill) return "This form was already filled from an outline or the planner. Start a new plan to use the outline."
  if (args.selectedClientId && args.selectedClientId !== args.outlineClientId) {
    return "This form is for another client. Start a new plan to use the outline."
  }
  if (args.typedCampaignFields) {
    return "You've already typed the campaign name, dates or budget. Start a new plan to fill it from the outline."
  }
  // A picked platform counts as work too, though isEmptyLineItem ignores it.
  if (args.otherLines.some((l) => !isEmptyLineItem(l) || (typeof l.platform === "string" && l.platform.trim() !== ""))) {
    return "This form already has lines. Start a new plan to fill it from the outline."
  }
  return null
}

type OutlineLine = AvaPlanOutline["lines"][number]
type LineChannel = (typeof LINE_CHANNEL)[OutlineLineChannelKey]["key"]
/** Digital channels on the shared container hydrate, keyed as the create page's line resume. */
const LINE_CHANNEL = {
  mp_search: { key: "search", buyTypes: SEARCH_BUY_TYPE_OPTIONS },
  mp_socialmedia: { key: "social", buyTypes: SOCIALMEDIA_BUY_TYPE_OPTIONS },
  mp_progdisplay: { key: "progDisplay", buyTypes: PROGDISPLAY_BUY_TYPE_OPTIONS },
  mp_progvideo: { key: "progVideo", buyTypes: PROGVIDEO_BUY_TYPE_OPTIONS },
  mp_progbvod: { key: "progBvod", buyTypes: PROGBVOD_BUY_TYPE_OPTIONS },
  mp_progaudio: { key: "progAudio", buyTypes: PROGAUDIO_BUY_TYPE_OPTIONS },
  mp_progooh: { key: "progOoh", buyTypes: PROGOOH_BUY_TYPE_OPTIONS },
  mp_digidisplay: { key: "digiDisplay", buyTypes: DIGITALDISPLAY_BUY_TYPE_OPTIONS },
  mp_digivideo: { key: "digiVideo", buyTypes: DIGIVIDEO_BUY_TYPE_OPTIONS },
  mp_digiaudio: { key: "digiAudio", buyTypes: DIGIAUDIO_BUY_TYPE_OPTIONS },
  mp_bvod: { key: "bvod", buyTypes: BVOD_BUY_TYPE_OPTIONS },
} as const satisfies Record<OutlineLineChannelKey, { key: string; buyTypes: readonly { value: string }[] }>

const PAID_BUY_TYPES = new Set(["cpc", "cpm", "cpv", "fixed_cost"])
const pad = (n: number) => String(n).padStart(2, "0")
const lastDay = (y: number, m: number) => [31, y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]

/** Calendar months of a line, clipped to its dates (YYYY-MM-DD strings, no Date maths). */
function monthSpans(start: string, end: string): { startDate: string; endDate: string }[] {
  const out: { startDate: string; endDate: string }[] = []
  let [y, m] = [Number(start.slice(0, 4)), Number(start.slice(5, 7))]
  for (let guard = 0; guard < 120; guard++) {
    const first = `${y}-${pad(m)}-01`
    if (first > end) break
    const last = `${y}-${pad(m)}-${pad(lastDay(y, m))}`
    out.push({ startDate: first < start ? start : first, endDate: last > end ? end : last })
    ;[y, m] = m === 12 ? [y + 1, 1] : [y, m + 1]
  }
  return out
}

function loadedLine(l: OutlineLine, buyTypes: readonly { value: string }[], includesFees: boolean): Record<string, unknown> | null {
  if (l.totalCents == null) return null
  const want = (l.buyType ?? "").trim().toLowerCase().replace(/\s+/g, "_")
  // Paid buy types only: bonus and package lines carry no burst money (burstAmounts), so a budget there would vanish.
  const buyType = PAID_BUY_TYPES.has(want) && buyTypes.some((o) => o.value === want) ? want : ""
  // A rate fills the burst only when it matches the buy type (a CPM rate on a CPM line).
  const rate = buyType && buyType in l.rates ? l.rates[buyType as keyof typeof l.rates] : undefined
  const buyAmount = rate == null ? "" : String(rate)
  const bursts =
    l.monthlyCents != null
      ? monthSpans(l.startDate, l.endDate).map((span) => ({ ...span, budget: String(fromCents(l.monthlyCents!)), buyAmount }))
      : [{ startDate: l.startDate, endDate: l.endDate, budget: String(fromCents(l.totalCents)), buyAmount }]
  return { buy_type: buyType, budget_includes_fees: includesFees, bursts }
}

export function planOutlineFill(outline: AvaPlanOutline, knownKeys: ReadonlySet<string>): PlanOutlineFill {
  const start = parsePrefillYmd(outline.startDate)
  const end = parsePrefillYmd(outline.endDate)
  if (!start || !end) throw new Error("The outline's dates are not valid.")
  const lines = outline.lines.filter((l) => knownKeys.has(l.mpKey))
  // One target per channel: two lines on one channel add up.
  const byKey = new Map<string, number>()
  for (const l of lines) if (l.totalCents != null) byKey.set(l.mpKey, (byKey.get(l.mpKey) ?? 0) + l.totalCents)
  const sum = [...byKey.values()].reduce((a, b) => a + b, 0)
  return {
    clientId: String(outline.clientId),
    campaignName: outline.campaignName,
    start,
    end,
    // A channel this form lacks drops its line, so its money must not stay in the budget.
    budgetDollars:
      outline.campaignBudgetCents == null || lines.length !== outline.lines.length ? null : fromCents(outline.campaignBudgetCents),
    toggles: [...new Set(lines.map((l) => l.mpKey))],
    targets: [...byKey].map(([mp_key, cents]) => ({ mp_key, dollars: fromCents(cents), pct: sum > 0 ? (cents / sum) * 100 : 0 })),
    lines: lines.reduce<PlanOutlineFill["lines"]>((acc, l) => {
      const ch = isOutlineLineChannel(l.mpKey) ? LINE_CHANNEL[l.mpKey] : undefined
      const item = ch ? loadedLine(l, ch.buyTypes, outline.budgetsIncludeFees) : null
      if (ch && item) acc[ch.key] = [...(acc[ch.key] ?? []), item]
      return acc
    }, {}),
  }
}
