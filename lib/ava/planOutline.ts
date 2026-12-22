/**
 * R7 (switch `ava_plan_drafts`): the outline AVA drafts from a person's plain
 * instruction. Pure: no I/O. The outline is shown on a card; nothing is saved.
 * Money is integer cents. AVA never guesses a rate or works out fees: a
 * fee-inclusive total is the campaign budget as given, a budget without fees
 * leaves the campaign budget for the form and the person.
 */
import { CREATE_MEDIA_TYPE_CATALOG, CREATE_MEDIA_TOGGLE_KEYS, type CreateMediaToggleKey } from "@/lib/mediaplan/createMediaToggleKeys"
import { sumCents, toCentsOrNull } from "@/lib/money/cents"

const YMD = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
const RATE_KEYS = ["cpm", "cpc", "cpv"] as const
type RateKey = (typeof RATE_KEYS)[number]

export const PLAN_OUTLINE_CHANNELS: readonly CreateMediaToggleKey[] = CREATE_MEDIA_TOGGLE_KEYS

/** Channels Fill form makes lines for (digital, on the shared container hydrate). The rest get a target only. */
const OUTLINE_LINE_CHANNELS = [
  "mp_search", "mp_socialmedia", "mp_progdisplay", "mp_progvideo", "mp_progbvod", "mp_progaudio",
  "mp_progooh", "mp_digidisplay", "mp_digivideo", "mp_digiaudio", "mp_bvod",
] as const satisfies readonly CreateMediaToggleKey[]
export type OutlineLineChannelKey = (typeof OUTLINE_LINE_CHANNELS)[number]
export const isOutlineLineChannel = (k: string): k is OutlineLineChannelKey => (OUTLINE_LINE_CHANNELS as readonly string[]).includes(k)

type PlanOutlineLine = {
  mpKey: CreateMediaToggleKey
  label: string
  startDate: string
  endDate: string
  /** Calendar months the line touches, first to last. */
  months: number
  monthlyCents: number | null
  /** null: the budget comes from the attached schedule, or the person fills it. */
  totalCents: number | null
  buyType: string | null
  platform: string | null
  rates: Partial<Record<RateKey, number>>
  /** Where the rates came from: "instruction" or an earlier plan's MBA number. */
  ratesFrom: string | null
  fromFile: boolean
  /** What the person still fills on this line. */
  youFill: string[]
}

export type PlanOutline = {
  clientName: string
  campaignName: string | null
  startDate: string
  endDate: string
  budgetsIncludeFees: boolean
  lines: PlanOutlineLine[]
  /** The sum of line totals when budgets include fees; otherwise null (the form adds fees). */
  campaignBudgetCents: number | null
  /** True when a date does not fall on a month's first or last day. */
  partMonths: boolean
}

type Fail = { ok: false; error: string }

const asText = (v: unknown, max = 200): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null)

function ymd(v: unknown): { y: number; m: number; d: number; iso: string } | null {
  if (typeof v !== "string") return null
  const hit = YMD.exec(v.trim())
  if (!hit) return null
  const [y, m, d] = [Number(hit[1]), Number(hit[2]), Number(hit[3])]
  if (d > daysInMonth(y, m)) return null
  return { y, m, d, iso: v.trim() }
}

function daysInMonth(y: number, m: number): number {
  return [31, y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]
}

const monthsTouched = (a: { y: number; m: number }, b: { y: number; m: number }) => (b.y - a.y) * 12 + (b.m - a.m) + 1

const positiveCents = (v: unknown): number | null => {
  const c = toCentsOrNull(v)
  return c != null && c > 0 ? c : null
}

const labelOf = (key: CreateMediaToggleKey) => CREATE_MEDIA_TYPE_CATALOG.find((e) => e.name === key)?.label ?? key

/** Validates the model's outline; every error is ready to show the person. */
export function checkPlanOutline(input: unknown, clientName: string): { ok: true; outline: PlanOutline } | Fail {
  const body = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {}
  const start = ymd(body.startDate)
  const end = ymd(body.endDate)
  if (!start || !end) return { ok: false, error: "The plan needs a start and end date as YYYY-MM-DD. Ask the person for the dates." }
  if (end.iso < start.iso) return { ok: false, error: "The end date is before the start date." }
  // Budgets exclude fees unless the person said they include them: no question.
  if (body.budgetsIncludeFees !== undefined && typeof body.budgetsIncludeFees !== "boolean") return { ok: false, error: "budgetsIncludeFees must be true or false." }
  const budgetsIncludeFees = body.budgetsIncludeFees === true
  const rawLines = Array.isArray(body.lines) ? body.lines : []
  if (rawLines.length === 0 || rawLines.length > 20) return { ok: false, error: "Give between 1 and 20 channel lines." }

  const lines: PlanOutlineLine[] = []
  let partMonths = start.d !== 1 || end.d !== daysInMonth(end.y, end.m)
  for (const [i, raw] of rawLines.entries()) {
    const l = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
    const mpKey = PLAN_OUTLINE_CHANNELS.find((k) => k === l.channel)
    if (!mpKey) return { ok: false, error: `Line ${i + 1}: channel must be one of ${PLAN_OUTLINE_CHANNELS.join(", ")}.` }
    const ls = l.startDate == null ? start : ymd(l.startDate)
    const le = l.endDate == null ? end : ymd(l.endDate)
    if (!ls || !le || le.iso < ls.iso) return { ok: false, error: `Line ${i + 1}: give its dates as YYYY-MM-DD, end on or after start.` }
    if (ls.iso < start.iso || le.iso > end.iso) return { ok: false, error: `Line ${i + 1}: its dates must sit inside the campaign dates.` }
    if (ls.d !== 1 || le.d !== daysInMonth(le.y, le.m)) partMonths = true
    const months = monthsTouched(ls, le)
    const fromFile = l.fromFile === true
    const monthlyCents = l.monthlyBudget == null ? null : positiveCents(l.monthlyBudget)
    const givenTotal = l.totalBudget == null ? null : positiveCents(l.totalBudget)
    if ((l.monthlyBudget != null && monthlyCents == null) || (l.totalBudget != null && givenTotal == null)) {
      return { ok: false, error: `Line ${i + 1}: a budget must be a positive dollar amount.` }
    }
    if (monthlyCents != null && givenTotal != null) return { ok: false, error: `Line ${i + 1}: give a monthly budget or a total, not both.` }
    if (monthlyCents == null && givenTotal == null && !fromFile) {
      return { ok: false, error: `Line ${i + 1} (${labelOf(mpKey)}) has no budget. Ask the person how the budget splits.` }
    }
    const rates: Partial<Record<RateKey, number>> = {}
    const rawRates = l.rates && typeof l.rates === "object" && !Array.isArray(l.rates) ? (l.rates as Record<string, unknown>) : {}
    for (const k of RATE_KEYS) {
      const v = rawRates[k]
      if (v == null) continue
      if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return { ok: false, error: `Line ${i + 1}: ${k.toUpperCase()} must be a positive number.` }
      rates[k] = v
    }
    const ratesFrom = asText(l.ratesFrom, 60)
    if (Object.keys(rates).length > 0 && !ratesFrom) return { ok: false, error: `Line ${i + 1}: say where the rates came from (the instruction or the earlier plan's MBA number). Never guess a rate.` }
    const buyType = asText(l.buyType, 60)
    const totalCents = monthlyCents != null ? monthlyCents * months : givenTotal
    const youFill = [
      ...(totalCents == null ? ["budget (from the schedule)"] : []),
      // The platform is picked from the publisher list in the form, never typed in by AVA.
      ...(isOutlineLineChannel(mpKey) ? ["platform"] : []),
      ...(buyType ? [] : ["buy type"]),
      ...(Object.keys(rates).length ? [] : ["rates"]),
    ]
    lines.push({
      mpKey,
      label: labelOf(mpKey),
      startDate: ls.iso,
      endDate: le.iso,
      months,
      monthlyCents,
      totalCents,
      buyType,
      platform: asText(l.platform, 60),
      rates,
      ratesFrom: Object.keys(rates).length ? ratesFrom : null,
      fromFile,
      youFill,
    })
  }

  const totals = lines.map((l) => l.totalCents)
  const allKnown = totals.every((t): t is number => t != null)
  return {
    ok: true,
    outline: {
      clientName,
      campaignName: asText(body.campaignName),
      startDate: start.iso,
      endDate: end.iso,
      budgetsIncludeFees,
      lines,
      campaignBudgetCents: budgetsIncludeFees && allKnown ? sumCents(totals) : null,
      partMonths,
    },
  }
}
