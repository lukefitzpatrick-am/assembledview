/**
 * Q85-87 (roadmap 3.3 Tier B): Ava's edits to a plan's digital lines. Pure.
 *
 * The page sends each line as a compact copy (dates as local YYYY-MM-DD,
 * money as integer cents). Ops change the copy; the card shows before and
 * after; the person's Apply press merges the copy back onto the form's rows
 * and the containers re-hydrate. The form works out fees, media and
 * deliverables (burstAmounts). Ava never does that maths.
 */
import {
  BVOD_BUY_TYPE_OPTIONS,
  DIGIAUDIO_BUY_TYPE_OPTIONS,
  DIGITALDISPLAY_BUY_TYPE_OPTIONS,
  DIGIVIDEO_BUY_TYPE_OPTIONS,
  PROGAUDIO_BID_STRATEGY_OPTIONS,
  PROGAUDIO_BUY_TYPE_OPTIONS,
  PROGBVOD_BID_STRATEGY_OPTIONS,
  PROGBVOD_BUY_TYPE_OPTIONS,
  PROGDISPLAY_BID_STRATEGY_OPTIONS,
  PROGDISPLAY_BUY_TYPE_OPTIONS,
  PROGOOH_BID_STRATEGY_OPTIONS,
  PROGOOH_BUY_TYPE_OPTIONS,
  PROGVIDEO_BID_STRATEGY_OPTIONS,
  PROGVIDEO_BUY_TYPE_OPTIONS,
  SEARCH_BID_STRATEGY_OPTIONS,
  SEARCH_BUY_TYPE_OPTIONS,
  SOCIALMEDIA_BID_STRATEGY_OPTIONS,
  SOCIALMEDIA_BUY_TYPE_OPTIONS,
} from "@/lib/mediaplan/expertGridChannelConfig"
import { formatBurstDateLocal, parseBurstDateLocal } from "@/lib/mediaplan/burstDate"
import { fromCents, toCents } from "@/lib/money/cents"
import { parseMoney } from "@/lib/money"

/**
 * `fields`: the set-up fields a person sees on that channel's lines (the expert grid's shown columns; the
 * digital display, video, audio and BVOD platform is synced from the publisher, so it isn't one).
 *
 * The channels Ava edits: the digital ones, whose bursts are a typed budget
 * (the same set Fill form loads). Broadcast and print bursts are worked out
 * from spots and rates, so a budget set there would not hold.
 */
export const PLAN_EDIT_CHANNELS = {
  search: { label: "Search", buyTypes: SEARCH_BUY_TYPE_OPTIONS, bidStrategies: SEARCH_BID_STRATEGY_OPTIONS, fields: ["platform", "bid_strategy", "creative_targeting", "market", "buying_demo", "creative"] },
  socialMedia: { label: "Social", buyTypes: SOCIALMEDIA_BUY_TYPE_OPTIONS, bidStrategies: SOCIALMEDIA_BID_STRATEGY_OPTIONS, fields: ["platform", "bid_strategy", "creative_targeting", "market", "buying_demo", "creative"] },
  progDisplay: { label: "Programmatic display", buyTypes: PROGDISPLAY_BUY_TYPE_OPTIONS, bidStrategies: PROGDISPLAY_BID_STRATEGY_OPTIONS, fields: ["platform", "site", "placement", "size", "bid_strategy", "creative_targeting", "targeting_attribute", "market", "buying_demo", "creative"] },
  progVideo: { label: "Programmatic video", buyTypes: PROGVIDEO_BUY_TYPE_OPTIONS, bidStrategies: PROGVIDEO_BID_STRATEGY_OPTIONS, fields: ["platform", "site", "bid_strategy", "creative_targeting", "targeting_attribute", "market", "buying_demo", "creative"] },
  progBvod: { label: "Programmatic BVOD", buyTypes: PROGBVOD_BUY_TYPE_OPTIONS, bidStrategies: PROGBVOD_BID_STRATEGY_OPTIONS, fields: ["platform", "bid_strategy", "creative_targeting", "market", "buying_demo", "creative"] },
  progAudio: { label: "Programmatic audio", buyTypes: PROGAUDIO_BUY_TYPE_OPTIONS, bidStrategies: PROGAUDIO_BID_STRATEGY_OPTIONS, fields: ["platform", "site", "placement", "bid_strategy", "creative_targeting", "targeting_attribute", "market", "buying_demo", "creative"] },
  progOoh: { label: "Programmatic OOH", buyTypes: PROGOOH_BUY_TYPE_OPTIONS, bidStrategies: PROGOOH_BID_STRATEGY_OPTIONS, fields: ["platform", "bid_strategy", "creative_targeting", "targeting_attribute", "market", "buying_demo", "creative"] },
  digiDisplay: { label: "Digital display", buyTypes: DIGITALDISPLAY_BUY_TYPE_OPTIONS, bidStrategies: null, fields: ["publisher", "site", "placement", "size", "creative_targeting", "targeting_attribute", "market", "buying_demo", "creative"] },
  digiVideo: { label: "Digital video", buyTypes: DIGIVIDEO_BUY_TYPE_OPTIONS, bidStrategies: null, fields: ["publisher", "site", "creative_targeting", "targeting_attribute", "market", "buying_demo", "creative"] },
  digiAudio: { label: "Digital audio", buyTypes: DIGIAUDIO_BUY_TYPE_OPTIONS, bidStrategies: null, fields: ["publisher", "site", "creative_targeting", "market", "buying_demo", "creative"] },
  bvod: { label: "BVOD", buyTypes: BVOD_BUY_TYPE_OPTIONS, bidStrategies: null, fields: ["publisher", "site", "creative_targeting", "market", "buying_demo", "creative"] },
} as const

export type PlanEditChannel = keyof typeof PLAN_EDIT_CHANNELS

/** The `line_items.channel` value of each edit channel (Q776: the usual set-up is read from published plans). */
export const PLAN_EDIT_LINE_CHANNEL = {
  search: "search",
  socialMedia: "social",
  progDisplay: "prog_display",
  progVideo: "prog_video",
  progBvod: "prog_bvod",
  progAudio: "prog_audio",
  progOoh: "prog_ooh",
  digiDisplay: "digi_display",
  digiVideo: "digi_video",
  digiAudio: "digi_audio",
  bvod: "digi_bvod",
} as const satisfies Record<keyof typeof PLAN_EDIT_CHANNELS, string>

/**
 * A line's set-up (Q776, "same targeting as normal"): who it runs on and how it
 * is targeted, never money. Buy type and rate travel separately; fees, client
 * pays and fixed cost are left to the person.
 */
const PLAN_SETUP_KEYS = [
  "platform", "publisher", "site", "placement", "size", "bid_strategy", "buying_demo",
  "market", "creative", "creative_targeting", "targeting_attribute", "no_adserving",
] as const
export type PlanLineSetup = Partial<Record<(typeof PLAN_SETUP_KEYS)[number], string | boolean>>
type PlanSetupKey = (typeof PLAN_SETUP_KEYS)[number]

/** What each set-up field is called on the form (the expert grid's column names). */
export const PLAN_SETUP_LABELS: Record<PlanSetupKey, string> = {
  platform: "Platform", publisher: "Publisher", site: "Site", placement: "Placement", size: "Size",
  bid_strategy: "Bid strategy", buying_demo: "Buying demo", market: "Market", creative: "Creative",
  creative_targeting: "Targeting", targeting_attribute: "Targeting attribute", no_adserving: "No ad serving",
}

/**
 * A set-up the person gave in words: text only (never a money flag), and only the fields this channel's lines have.
 * "" is kept: the person said leave it blank, which wins over a copied value (blanks are dropped at the row).
 */
export function setupFromWords(channel: PlanEditChannel, raw: unknown): PlanLineSetup {
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const out: PlanLineSetup = {}
  for (const k of PLAN_EDIT_CHANNELS[channel].fields as readonly PlanSetupKey[]) {
    const v = r[k]
    if (typeof v === "string") out[k] = v.trim().slice(0, 200)
  }
  return out
}

/** The field a channel's publisher list fills: the publisher on digital display, video, audio and BVOD, else the platform. */
export const publisherFieldOf = (channel: PlanEditChannel): "platform" | "publisher" =>
  (PLAN_EDIT_CHANNELS[channel].fields as readonly string[]).includes("publisher") ? "publisher" : "platform"

/** A bid strategy as the channel's option value, by value or label, either spelling of -ise/-ize; null when it has none. */
export function matchBidStrategy(raw: string, options: readonly { value: string; label: string }[]): string | null {
  const norm = (x: string) => x.trim().toLowerCase().replace(/[\s_]+/g, " ").replace(/ise\b/g, "ize")
  const want = norm(raw)
  return options.find((o) => norm(o.value) === want || norm(o.label) === want)?.value ?? null
}

/** The set-up fields of a saved line (legacy row shape), blanks left out. */
export function setupFromRow(row: Record<string, unknown>): PlanLineSetup {
  const out: PlanLineSetup = {}
  for (const k of PLAN_SETUP_KEYS) {
    const v = row[k]
    if (typeof v === "boolean") out[k] = v
    else if (typeof v === "string" && v.trim() !== "") out[k] = v.trim().slice(0, 200)
  }
  return out
}
export const PLAN_EDIT_CHANNEL_KEYS = Object.keys(PLAN_EDIT_CHANNELS) as PlanEditChannel[]
export const isPlanEditChannel = (v: unknown): v is PlanEditChannel =>
  typeof v === "string" && Object.prototype.hasOwnProperty.call(PLAN_EDIT_CHANNELS, v)

/** One burst. `src` is its index in the form's line (null: a new burst copied from the last). */
type PlanEditBurst = { start: string; end: string; cents: number; src: number | null }
/** One line as the page sends it. `n` is its 1-based position in the channel. */
export type PlanEditLine = {
  channel: PlanEditChannel
  n: number
  label: string
  buyType: string
  rate: string
  bursts: PlanEditBurst[]
  /** A line Ava adds (Q777): whether its budgets include fees, its set-up and the plan it was copied from. */
  added?: { includesFees: boolean; setup: PlanLineSetup; setupFrom: string | null }
}

type LineRef = { channel: string; line: number; month: string }
export type PlanEditOp =
  | ({ type: "set_month_budget"; cents: number } & LineRef)
  | { type: "move_budget"; from: LineRef; to: LineRef; cents: number }
  | { type: "set_line_end"; channel: string; line: number; end: string }
  | ({ type: "set_burst_dates"; start: string; end: string } & LineRef)
  | { type: "set_buy_type"; channel: string; line: number; buyType: string; rate?: number }
  | {
      type: "add_line"
      channel: string
      /** First and last month, YYYY-MM: one whole-month burst each at `cents`. */
      startMonth?: string
      endMonth?: string
      cents?: number
      /** Or a budget per month (the person's own month-by-month figures): one whole-month burst each. */
      months?: { month: string; cents: number }[]
      /** Absent means the budget excludes fees: Ava doesn't ask unless the person says otherwise. */
      includesFees?: boolean
      buyType?: string
      rate?: number
      setup?: PlanLineSetup
      setupFrom?: string | null
    }

type PlanEditChange = {
  channel: PlanEditChannel
  n: number
  label: string
  before: PlanEditLine
  after: PlanEditLine
}

/** Campaign dates, YYYY-MM-DD. */
export type PlanCampaignDates = { start: string; end: string }

export type PlanEditResult = {
  changes: PlanEditChange[]
  refusals: string[]
  /** Q778: new campaign dates when the edited lines run outside the old ones (or the form had none). */
  campaign: (PlanCampaignDates & { was: PlanCampaignDates | null }) | null
}

const YMD = /^\d{4}-\d{2}-\d{2}$/
const isYmd = (s: unknown): s is string => {
  if (typeof s !== "string" || !YMD.test(s)) return false
  const [y, m, d] = s.split("-").map(Number)
  return m >= 1 && m <= 12 && d >= 1 && d <= lastDay(y, m)
}
const isCents = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0
const pad = (n: number) => String(n).padStart(2, "0")
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()
const monthEnd = (ym: string) => `${ym}-${pad(lastDay(Number(ym.slice(0, 4)), Number(ym.slice(5, 7))))}`
const nextMonth = (ym: string) => {
  const [y, m] = [Number(ym.slice(0, 4)), Number(ym.slice(5, 7))]
  return m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`
}
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
const monthName = (ym: string) => `${MONTH_NAMES[Number(ym.slice(5, 7)) - 1] ?? ym} ${ym.slice(0, 4)}`

/** Every calendar month a date range touches. */
function monthsOf(start: string, end: string): string[] {
  const out: string[] = []
  for (let ym = start.slice(0, 7), guard = 0; ym <= end.slice(0, 7) && guard < 120; ym = nextMonth(ym), guard++) out.push(ym)
  return out
}

const MAX_EXTEND_MONTHS = 24

const lineName = (l: PlanEditLine) => `${PLAN_EDIT_CHANNELS[l.channel].label} line ${l.n}${l.label ? ` (${l.label})` : ""}`

/**
 * Apply ops in order to a copy of the lines. An op is all or nothing: one
 * that can't be done exactly, or touches an invoiced month, is refused with
 * a plain reason and the next op goes on.
 */
export function applyPlanEditOps(
  lines: readonly PlanEditLine[],
  ops: readonly PlanEditOp[],
  invoicedMonths: ReadonlySet<string> = new Set(),
  campaign: PlanCampaignDates | null = null,
): PlanEditResult {
  const work = new Map(lines.map((l) => [`${l.channel}:${l.n}`, structuredClone(l)]))
  const addedKeys: string[] = []
  const refusals: string[] = []

  const find = (channel: string, n: number): PlanEditLine | string => {
    if (!isPlanEditChannel(channel)) return `Ava only edits digital lines (search, social, programmatic, digital display, video, audio and BVOD), not ${channel}.`
    return work.get(`${channel}:${n}`) ?? `There's no ${PLAN_EDIT_CHANNELS[channel].label} line ${n} switched on in this plan.`
  }
  const burstIn = (l: PlanEditLine, month: string): number | string => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month))) return "A month must be written YYYY-MM."
    const hits = l.bursts.flatMap((b, i) => (b.start.slice(0, 7) === month && b.end.slice(0, 7) === month ? [i] : []))
    if (hits.length === 1) return hits[0]
    return hits.length === 0
      ? `${lineName(l)} has no burst inside ${monthName(month)}.`
      : `${lineName(l)} has more than one burst in ${monthName(month)}. Say which dates, or edit it by hand.`
  }
  const invoiced = (months: string[]) => {
    const hit = months.find((m) => invoicedMonths.has(m))
    return hit
      ? `${monthName(hit)} is already invoiced or closed on this plan, so Ava won't change it. You can edit it by hand; publish then asks you to keep or credit it.`
      : null
  }

  for (const op of ops) {
    let refusal: string | null
    try {
      refusal = applyOne(op)
    } catch {
      // A half-formed op from the model (a missing line or month) is refused, never guessed.
      refusal = "One edit was missing its line, month or amount, so Ava left it out."
    }
    if (refusal) refusals.push(refusal)
  }

  function applyOne(op: PlanEditOp): string | null {
    switch (op.type) {
      case "set_month_budget": {
        if (!isCents(op.cents)) return "A budget must be a whole number of cents, zero or more."
        const l = find(op.channel, op.line)
        if (typeof l === "string") return l
        const i = burstIn(l, op.month)
        if (typeof i === "string") return i
        const stop = invoiced([op.month])
        if (stop) return stop
        l.bursts[i].cents = op.cents
        return null
      }
      case "move_budget": {
        if (!isCents(op.cents) || op.cents === 0) return "An amount to move must be more than zero cents."
        const from = find(op.from.channel, op.from.line)
        if (typeof from === "string") return from
        const to = find(op.to.channel, op.to.line)
        if (typeof to === "string") return to
        const fi = burstIn(from, op.from.month)
        if (typeof fi === "string") return fi
        const ti = burstIn(to, op.to.month)
        if (typeof ti === "string") return ti
        if (from === to && fi === ti) return "That moves money onto the same burst."
        if (from.bursts[fi].cents < op.cents) {
          return `${lineName(from)} has ${fmt(from.bursts[fi].cents)} in ${monthName(op.from.month)}, so moving ${fmt(op.cents)} would leave it negative.`
        }
        const stop = invoiced([op.from.month, op.to.month])
        if (stop) return stop
        from.bursts[fi].cents -= op.cents
        to.bursts[ti].cents += op.cents
        return null
      }
      case "set_line_end": {
        if (!isYmd(op.end)) return "An end date must be a real date (YYYY-MM-DD)."
        const l = find(op.channel, op.line)
        if (typeof l === "string") return l
        const sorted = [...l.bursts].sort((a, b) => a.start.localeCompare(b.start))
        const last = sorted[sorted.length - 1]
        if (!last) return `${lineName(l)} has no bursts.`
        if (op.end === last.end) return null
        if (op.end > last.end) {
          const wholeMonth = last.start.endsWith("-01") && last.end === monthEnd(last.end.slice(0, 7)) && last.start.slice(0, 7) === last.end.slice(0, 7)
          if (!wholeMonth) return `${lineName(l)} doesn't end on a whole-month burst, so Ava can't tell what each added month should cost. Add those bursts by hand.`
          if (op.end !== monthEnd(op.end.slice(0, 7))) return "Ava extends a line by whole months, so the new end must be the last day of a month."
          if (monthsOf(last.end, op.end).length > MAX_EXTEND_MONTHS + 1) {
            return `Ava extends a line by at most ${MAX_EXTEND_MONTHS} months at a time.`
          }
          const added: PlanEditBurst[] = []
          for (let ym = nextMonth(last.end.slice(0, 7)); ym <= op.end.slice(0, 7); ym = nextMonth(ym)) {
            added.push({ start: `${ym}-01`, end: monthEnd(ym), cents: last.cents, src: last.src })
          }
          const stop = invoiced(added.map((b) => b.start.slice(0, 7)))
          if (stop) return stop
          l.bursts = [...sorted, ...added]
          return null
        }
        const straddle = sorted.find((b) => b.start <= op.end && b.end > op.end)
        if (straddle) return `A burst on ${lineName(l)} runs ${straddle.start} to ${straddle.end}, past ${op.end}. Ava shortens by whole bursts only; change that one by hand.`
        const kept = sorted.filter((b) => b.end <= op.end)
        if (kept.length === 0) return `That would remove every burst on ${lineName(l)}. Ava doesn't delete lines.`
        const stop = invoiced(sorted.filter((b) => b.start > op.end).flatMap((b) => monthsOf(b.start, b.end)))
        if (stop) return stop
        l.bursts = kept
        return null
      }
      case "set_burst_dates": {
        if (!isYmd(op.start) || !isYmd(op.end) || op.start > op.end) return "Burst dates must be real dates (YYYY-MM-DD), start on or before end."
        const l = find(op.channel, op.line)
        if (typeof l === "string") return l
        const i = burstIn(l, op.month)
        if (typeof i === "string") return i
        const b = l.bursts[i]
        const stop = invoiced([...monthsOf(b.start, b.end), ...monthsOf(op.start, op.end)])
        if (stop) return stop
        l.bursts[i] = { ...b, start: op.start, end: op.end }
        return null
      }
      case "set_buy_type": {
        const l = find(op.channel, op.line)
        if (typeof l === "string") return l
        const want = String(op.buyType ?? "").trim().toLowerCase().replace(/\s+/g, "_")
        const options = PLAN_EDIT_CHANNELS[l.channel].buyTypes as readonly { value: string; label?: string }[]
        if (!options.some((o) => o.value === want)) {
          return `${want || "That"} isn't a ${PLAN_EDIT_CHANNELS[l.channel].label} buy type. Use one of: ${options.map((o) => o.value).join(", ")}.`
        }
        if (op.rate !== undefined && !(typeof op.rate === "number" && Number.isFinite(op.rate) && op.rate > 0 && op.rate < 1_000_000)) {
          return "A rate must be a number above zero."
        }
        // The buy type and rate change every burst's split and deliverables.
        const stop = invoiced(l.bursts.flatMap((b) => monthsOf(b.start, b.end)))
        if (stop) return stop
        l.buyType = want
        if (op.rate !== undefined) l.rate = String(op.rate)
        return null
      }
      case "add_line": {
        if (!isPlanEditChannel(op.channel)) {
          return `Ava only adds digital lines (search, social, programmatic, digital display, video, audio and BVOD), not ${op.channel}.`
        }
        const ym = /^\d{4}-(0[1-9]|1[0-2])$/
        let plan: { month: string; cents: number }[]
        if (op.months !== undefined) {
          if (!Array.isArray(op.months) || op.months.length === 0) return "A new line needs at least one month."
          plan = op.months.map((m) => ({ month: String(m?.month ?? ""), cents: m?.cents as number }))
          if (plan.some((m) => !ym.test(m.month))) return "Each month on a new line must be written YYYY-MM."
          if (plan.some((m) => !isCents(m.cents) || m.cents === 0)) return "Each month on a new line needs a budget above zero."
          plan.sort((a, b) => a.month.localeCompare(b.month))
          if (plan.some((m, i) => i > 0 && plan[i - 1].month === m.month)) return "A month appears twice on one new line."
          if (monthsOf(`${plan[0].month}-01`, `${plan[plan.length - 1].month}-01`).length > MAX_EXTEND_MONTHS) {
            return `Ava adds at most ${MAX_EXTEND_MONTHS} months on a new line.`
          }
        } else {
          if (!ym.test(String(op.startMonth)) || !ym.test(String(op.endMonth)) || op.endMonth! < op.startMonth!) {
            return "A new line needs a first and last month (YYYY-MM), last on or after first."
          }
          const span = monthsOf(`${op.startMonth}-01`, `${op.endMonth}-01`)
          if (span.length > MAX_EXTEND_MONTHS) return `Ava adds at most ${MAX_EXTEND_MONTHS} months on a new line.`
          if (!isCents(op.cents) || op.cents === 0) return "A new line needs a monthly budget above zero."
          plan = span.map((month) => ({ month, cents: op.cents! }))
        }
        const months = plan.map((m) => m.month)
        if (op.includesFees !== undefined && typeof op.includesFees !== "boolean") return "Say whether the new line's budget includes fees."
        const channel = op.channel
        const options = PLAN_EDIT_CHANNELS[channel].buyTypes as readonly { value: string }[]
        const buyType = String(op.buyType ?? "").trim().toLowerCase().replace(/\s+/g, "_")
        if (buyType && !options.some((o) => o.value === buyType)) {
          return `${buyType} isn't a ${PLAN_EDIT_CHANNELS[channel].label} buy type. Use one of: ${options.map((o) => o.value).join(", ")}.`
        }
        if (op.rate !== undefined && !(typeof op.rate === "number" && Number.isFinite(op.rate) && op.rate > 0 && op.rate < 1_000_000)) {
          return "A rate must be a number above zero."
        }
        const stop = invoiced(months)
        if (stop) return stop
        const n = Math.max(0, ...[...work.values()].filter((l) => l.channel === channel).map((l) => l.n)) + 1
        // Only this channel's set-up keys reach the form row (never money flags or ids), whoever built the op.
        const setup = setupFromRow((op.setup ?? {}) as Record<string, unknown>)
        for (const k of Object.keys(setup) as PlanSetupKey[]) {
          if (k !== "no_adserving" && !(PLAN_EDIT_CHANNELS[channel].fields as readonly string[]).includes(k)) delete setup[k]
        }
        const bids = PLAN_EDIT_CHANNELS[channel].bidStrategies
        if (bids && typeof setup.bid_strategy === "string") {
          const v = matchBidStrategy(setup.bid_strategy, bids)
          if (v) setup.bid_strategy = v
          else {
            refusals.push(
              `"${setup.bid_strategy}" isn't a ${PLAN_EDIT_CHANNELS[channel].label} bid strategy, so it's left blank on the new line. The choices are: ${bids.map((o) => o.label).join(", ")}.`,
            )
            delete setup.bid_strategy
          }
        }
        const label = [setup.platform, setup.publisher, setup.site, setup.market]
          .filter((v): v is string => typeof v === "string" && v !== "")
          .slice(0, 3)
          .join(", ")
          .slice(0, 120)
        work.set(`${channel}:${n}`, {
          channel,
          n,
          label,
          buyType,
          rate: op.rate === undefined ? "" : String(op.rate),
          bursts: plan.map((m) => ({ start: `${m.month}-01`, end: monthEnd(m.month), cents: m.cents, src: null })),
          added: { includesFees: op.includesFees === true, setup, setupFrom: op.setupFrom ?? null },
        })
        addedKeys.push(`${channel}:${n}`)
        return null
      }
      default:
        return "Ava doesn't know that kind of edit."
    }
  }

  const changes: PlanEditChange[] = lines.flatMap((before) => {
    const after = work.get(`${before.channel}:${before.n}`)!
    return JSON.stringify(after) === JSON.stringify(before)
      ? []
      : [{ channel: before.channel, n: before.n, label: before.label, before, after }]
  })
  for (const key of addedKeys) {
    const after = work.get(key)!
    const { added: _added, ...rest } = after
    changes.push({ channel: after.channel, n: after.n, label: after.label, before: { ...rest, bursts: [] }, after })
  }
  return { changes, refusals, campaign: campaignAfter(changes, campaign) }
}

/** Q778: the campaign widened to every burst the card touches; null when the old dates already hold them. */
function campaignAfter(changes: readonly PlanEditChange[], was: PlanCampaignDates | null): PlanEditResult["campaign"] {
  const bursts = changes.flatMap((c) => c.after.bursts)
  if (bursts.length === 0) return null
  const first = bursts.reduce((a, b) => (b.start < a ? b.start : a), bursts[0].start)
  const last = bursts.reduce((a, b) => (b.end > a ? b.end : a), bursts[0].end)
  if (was && first >= was.start && last <= was.end) return null
  return {
    start: was && was.start < first ? was.start : first,
    end: was && was.end > last ? was.end : last,
    was,
  }
}

export const lineTotalCents = (l: PlanEditLine) => l.bursts.reduce((n, b) => n + b.cents, 0)
const fmt = (cents: number) => `$${fromCents(cents).toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
export const formatPlanEditCents = fmt

/** One channel's lines as a short stable hash: Apply refuses when the form changed after the card was drawn. */
export function planEditFingerprint(lines: readonly PlanEditLine[]): string {
  const s = JSON.stringify(lines)
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0
  return `${s.length.toString(36)}.${h.toString(36)}`
}

const DESCRIPTOR_KEYS = ["platform", "network", "publisher", "site", "placement", "targeting", "creative_targeting", "creative", "market", "format", "bid_strategy"]
const dollarsOf = (v: unknown) => parseMoney(v) ?? 0

/** The page side: a channel's form rows as compact lines (client only: dates are read as local days). */
export function compactPlanLines(channel: PlanEditChannel, rows: readonly Record<string, unknown>[]): PlanEditLine[] {
  return rows.flatMap((row, i) => {
    const bursts = Array.isArray(row.bursts) ? (row.bursts as Record<string, unknown>[]) : []
    const label = DESCRIPTOR_KEYS.map((k) => row[k])
      .filter((v): v is string => typeof v === "string" && v.trim() !== "")
      .slice(0, 3)
      .join(", ")
      .slice(0, 120)
    const compact = bursts.map((b, src) => ({
      start: b.startDate ? formatBurstDateLocal(b.startDate as Date | string) : "",
      end: b.endDate ? formatBurstDateLocal(b.endDate as Date | string) : "",
      cents: toCents(dollarsOf(b.budget)),
      src,
    }))
    // A line with a burst Ava can't read whole (no dates, a negative budget) is left out, so Apply never drops that burst.
    if (compact.some((b) => !isYmd(b.start) || !isYmd(b.end) || !isCents(b.cents))) return []
    return [{ channel, n: i + 1, label, buyType: String(row.buy_type ?? row.buyType ?? ""), rate: String(bursts[0]?.buyAmount ?? ""), bursts: compact }]
  })
}

/** The page side, on Apply: the edited line's bursts, budget, buy type and rate on a copy of its form row. */
export function mergePlanEditLine(row: Record<string, unknown>, before: PlanEditLine, after: PlanEditLine): Record<string, unknown> {
  const old = Array.isArray(row.bursts) ? (row.bursts as Record<string, unknown>[]) : []
  const rateChanged = after.rate !== before.rate
  const used = new Set<number>()
  const bursts = after.bursts.map((b) => {
    // The first burst with a src is that form burst; later ones (an extension) are copies.
    const own = b.src != null && !used.has(b.src) ? old[b.src] : undefined
    if (b.src != null) used.add(b.src)
    const base = (b.src != null ? old[b.src] : undefined) ?? old[old.length - 1] ?? {}
    // An untouched budget keeps the person's own figure (the grid can hold more than cents).
    const same = own != null && toCents(dollarsOf(own.budget)) === b.cents
    return {
      ...base,
      startDate: parseBurstDateLocal(b.start),
      endDate: parseBurstDateLocal(b.end),
      budget: same ? own.budget : String(fromCents(b.cents)),
      ...(rateChanged ? { buyAmount: after.rate } : {}),
    }
  })
  const next: Record<string, unknown> = { ...row, bursts }
  if (after.buyType !== before.buyType) {
    next.buy_type = after.buyType
    if ("buyType" in row) next.buyType = after.buyType
  }
  return next
}

/** The page side, on Apply: a new form row for a line Ava added (Q777). The container gives it its line id. */
export function newPlanEditRow(after: PlanEditLine): Record<string, unknown> {
  const added = after.added ?? { includesFees: false, setup: {}, setupFrom: null }
  return {
    ...added.setup,
    buy_type: after.buyType,
    budget_includes_fees: added.includesFees,
    bursts: after.bursts.map((b) => ({
      startDate: parseBurstDateLocal(b.start),
      endDate: parseBurstDateLocal(b.end),
      budget: String(fromCents(b.cents)),
      buyAmount: after.rate,
    })),
  }
}

/** The server side: the page's campaign dates, checked. */
export function coercePlanCampaign(raw: unknown): PlanCampaignDates | null {
  const r = (raw ?? {}) as Record<string, unknown>
  return isYmd(r.start) && isYmd(r.end) && r.start <= r.end ? { start: r.start, end: r.end } : null
}

/** The server side: the page's lines, checked at the trust boundary. Bad rows are dropped. */
export function coercePlanEditLines(raw: unknown): PlanEditLine[] | null {
  if (!Array.isArray(raw)) return null
  const out: PlanEditLine[] = []
  for (const r of raw.slice(0, 300)) {
    if (!r || typeof r !== "object") continue
    const l = r as Record<string, unknown>
    if (!isPlanEditChannel(l.channel) || !Number.isSafeInteger(l.n) || (l.n as number) < 1 || !Array.isArray(l.bursts)) continue
    const bursts = (l.bursts as unknown[]).slice(0, 60).flatMap((b) => {
      const x = (b ?? {}) as Record<string, unknown>
      const src = x.src === null ? null : Number.isSafeInteger(x.src) && (x.src as number) >= 0 ? (x.src as number) : undefined
      return isYmd(x.start) && isYmd(x.end) && isCents(x.cents) && src !== undefined ? [{ start: x.start, end: x.end, cents: x.cents, src }] : []
    })
    out.push({
      channel: l.channel,
      n: l.n as number,
      label: String(l.label ?? "").slice(0, 120),
      buyType: String(l.buyType ?? "").slice(0, 40),
      rate: String(l.rate ?? "").slice(0, 20),
      bursts,
    })
  }
  return out
}

/** The server side: ops from the model, checked. A malformed op becomes a refusal, never a guess. */
export function parsePlanEditOps(raw: unknown): PlanEditOp[] | null {
  if (!Array.isArray(raw) || raw.length > 40) return null
  return raw.filter((o): o is PlanEditOp => !!o && typeof o === "object" && typeof (o as { type?: unknown }).type === "string")
}
