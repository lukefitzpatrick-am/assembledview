/**
 * What changed between two saved versions of a media plan (Luke, 1 Dec 2026:
 * step through saved versions only, never unsaved typing). Pure: the caller
 * reads both versions; this compares them. Read-only display, so it sums the
 * burst budgets as entered and does no media or fee split.
 */
import { formatBuyAmount, parseMoneyInput } from "@/lib/format/money"
import { formatBurstDateLocal } from "@/lib/mediaplan/burstDate"
import { parseBurstArray } from "@/lib/mediaplan/deriveBursts"
import { round2 } from "@/lib/money"

export type VersionChangesPlan = {
  campaignName?: string | null
  campaignStatus?: string | null
  campaignStartDate?: string | null
  campaignEndDate?: string | null
  campaignBudgetCents?: number | null
  brand?: string | null
  clientContact?: string | null
  poNumber?: string | null
  fixedFee?: boolean | null
}

export type VersionChangesLine = {
  lineItemId: string
  channel: string
  publisher?: string | null
  platform?: string | null
  market?: string | null
  buyType?: string | null
  bidStrategy?: string | null
  fixedCostMedia?: boolean | null
  fixedCostFrom?: string | null
  clientPaysForMedia?: boolean | null
  budgetIncludesFees?: boolean | null
  noAdserving?: boolean | null
  bursts?: unknown
}

/** Who saved a version and when (published_by is set on publish only). */
export type PlanVersionStamp = {
  versionNumber: number
  createdAt: string
  publishedAt: string | null
  /** Who published it; null for a version saved without publishing. */
  publishedBy: string | null
}

export type FieldChange = { field: string; label: string; before: string; after: string }

export type LineChange =
  | { kind: "added"; lineItemId: string; channel: string; summary: string }
  | { kind: "removed"; lineItemId: string; channel: string; summary: string }
  | { kind: "changed"; lineItemId: string; channel: string; summary: string; fields: FieldChange[] }

export type VersionChanges = {
  plan: FieldChange[]
  lines: LineChange[]
  /** True when nothing a person can see differs. */
  same: boolean
}

const NONE = "none"

const PLAN_FIELDS: Array<[keyof VersionChangesPlan, string]> = [
  ["campaignName", "Campaign name"],
  ["campaignStatus", "Status"],
  ["campaignStartDate", "Start date"],
  ["campaignEndDate", "End date"],
  ["campaignBudgetCents", "Campaign budget"],
  ["brand", "Brand"],
  ["clientContact", "Client contact"],
  ["poNumber", "PO number"],
  ["fixedFee", "Fixed fee"],
]

const LINE_FIELDS: Array<[keyof VersionChangesLine, string]> = [
  ["publisher", "Publisher"],
  ["platform", "Platform"],
  ["market", "Market"],
  ["buyType", "Buy type"],
  ["bidStrategy", "Bid strategy"],
  ["fixedCostMedia", "Fixed cost media"],
  ["fixedCostFrom", "Fixed cost from"],
  ["clientPaysForMedia", "Client pays for media"],
  ["budgetIncludesFees", "Budget includes fees"],
  ["noAdserving", "No ad serving"],
]

const AUD = new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" })
const COUNT = new Intl.NumberFormat("en-AU", { maximumFractionDigits: 2 })

function text(value: unknown): string {
  if (value === null || value === undefined) return NONE
  if (typeof value === "boolean") return value ? "yes" : "no"
  const s = String(value).trim()
  return s === "" ? NONE : s
}

function money(cents: number | null | undefined): string {
  return typeof cents === "number" && Number.isFinite(cents) ? AUD.format(cents / 100) : NONE
}

type BurstSummary = {
  budget: number
  start: string
  end: string
  deliverables: number
  rates: string
  count: number
  /** Each burst's dates and budget, in flight order: catches money moved between bursts. */
  split: string
}

/** Budget, flight, deliverables and rates of a line's stored bursts. */
export function summariseBursts(bursts: unknown): BurstSummary {
  const list = parseBurstArray(bursts) as Array<Record<string, unknown>>
  let budget = 0
  let deliverables = 0
  const starts: string[] = []
  const ends: string[] = []
  const rates = new Map<number, string>()
  const parts: string[] = []
  for (const b of list) {
    const amount = parseMoneyInput(b.budget as string | number | null | undefined) ?? 0
    budget += amount
    const value = Number(b.calculatedValue)
    if (Number.isFinite(value)) deliverables += value
    // Melbourne civil day, so an old UTC timestamp and a date-only string agree.
    const start = typeof b.startDate === "string" ? formatBurstDateLocal(b.startDate) : ""
    const end = typeof b.endDate === "string" ? formatBurstDateLocal(b.endDate) : ""
    if (start) starts.push(start)
    if (end) ends.push(end)
    parts.push(`${start || NONE} to ${end || NONE}: ${AUD.format(amount)}`)
    const rate = parseMoneyInput(b.buyAmount as string | number | null | undefined)
    if (rate != null) rates.set(rate, formatBuyAmount(rate))
  }
  parts.sort()
  starts.sort()
  ends.sort()
  return {
    budget: round2(budget),
    start: starts[0] ?? NONE,
    end: ends[ends.length - 1] ?? NONE,
    deliverables: round2(deliverables),
    rates: rates.size ? [...rates.entries()].sort((x, y) => x[0] - y[0]).map(([, r]) => r).join(", ") : NONE,
    count: list.length,
    split: parts.length ? parts.join("; ") : NONE,
  }
}

function lineSummary(line: VersionChangesLine): string {
  const b = summariseBursts(line.bursts)
  const who = text(line.publisher) === NONE ? line.channel : `${line.channel}, ${text(line.publisher)}`
  return `${who}: ${AUD.format(b.budget)}, ${b.start} to ${b.end}`
}

function changed(field: string, label: string, before: string, after: string, out: FieldChange[]) {
  if (before !== after) out.push({ field, label, before, after })
}

/** What changed from `before` (the earlier saved version) to `after`. */
export function diffPlanVersions(
  before: { plan: VersionChangesPlan; lines: VersionChangesLine[] },
  after: { plan: VersionChangesPlan; lines: VersionChangesLine[] },
): VersionChanges {
  const plan: FieldChange[] = []
  for (const [field, label] of PLAN_FIELDS) {
    const fmt = field === "campaignBudgetCents" ? money : text
    changed(field, label, fmt(before.plan[field] as never), fmt(after.plan[field] as never), plan)
  }

  const was = new Map(before.lines.map((l) => [l.lineItemId, l]))
  const now = new Map(after.lines.map((l) => [l.lineItemId, l]))
  const lines: LineChange[] = []
  for (const line of after.lines) {
    const old = was.get(line.lineItemId)
    if (!old) {
      lines.push({ kind: "added", lineItemId: line.lineItemId, channel: line.channel, summary: lineSummary(line) })
      continue
    }
    const fields: FieldChange[] = []
    changed("channel", "Channel", text(old.channel), text(line.channel), fields)
    for (const [field, label] of LINE_FIELDS) changed(field, label, text(old[field]), text(line[field]), fields)
    const a = summariseBursts(old.bursts)
    const b = summariseBursts(line.bursts)
    changed("budget", "Budget", AUD.format(a.budget), AUD.format(b.budget), fields)
    changed("start", "Start", a.start, b.start, fields)
    changed("end", "End", a.end, b.end, fields)
    changed("bursts", "Bursts", String(a.count), String(b.count), fields)
    // Same totals and flight, but money or dates moved between bursts.
    // One burst: budget, start and end already say it all.
    if (a.count === b.count && b.count > 1) changed("split", "Bursts", a.split, b.split, fields)
    changed("rate", "Rate", a.rates, b.rates, fields)
    changed("deliverables", "Deliverables", COUNT.format(a.deliverables), COUNT.format(b.deliverables), fields)
    if (fields.length) {
      lines.push({ kind: "changed", lineItemId: line.lineItemId, channel: line.channel, summary: lineSummary(line), fields })
    }
  }
  for (const line of before.lines) {
    if (!now.has(line.lineItemId)) {
      lines.push({ kind: "removed", lineItemId: line.lineItemId, channel: line.channel, summary: lineSummary(line) })
    }
  }
  return { plan, lines, same: plan.length === 0 && lines.length === 0 }
}
