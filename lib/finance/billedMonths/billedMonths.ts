/**
 * Billed months at publish (decision S2 A): which months are invoiced, what a
 * new version changes in them, and the `keep` splice. Pure: no database, no
 * clock. The choice and the decision are in `./choice` (browser safe).
 *
 * A month is invoiced when a finance record says it was sent or billed:
 * exported to accounts, matched to a Xero invoice, legacy billed, a `xero:`
 * row for the MBA and month, or a closed finance period (FINANCE_PERIODS on).
 * Approved and not sent is not invoiced.
 *
 * `keep` (V48 A) leaves those months as billed and carries each line's
 * difference to its next open months as billing overrides (`carryKeptMonths`).
 * `credit` (S11, switch `billing_credits`) carries the same way, and the part
 * of a cut that open months can't absorb comes off the invoiced months and is
 * owed back on a credit note (`CreditLine`).
 */
import { toBillingOverrideLineItemId } from "@/lib/finance/manualBillingOverridesUi"
import { centsLabel, monthShort } from "@/lib/finance/revisions/panelModel"
import { monthLockReasons, type ResolveMonthLocksInput } from "@/lib/finance/revisions/resolveMonthLocks"
import type { LockReason, MonthKey } from "@/lib/finance/revisions/types"
import { explodeScheduleToMonthRows } from "@/scripts/migration/_scheduleTransform"

import type { BilledMonth, BilledMonthLine, BilledMonthsCheck } from "./choice"

const INVOICED_REASONS: ReadonlySet<LockReason> = new Set<LockReason>([
  "sent_to_accounts",
  "xero_matched",
  "xero_outside_av",
  "legacy_billed",
  "finance_period_locked",
])

export type InvoicedMonth = { month: MonthKey; reasons: LockReason[] }

/** The invoiced months among month locks (a revision context already has them). */
export function invoicedMonthsFromLocks(
  locks: ReadonlyArray<{ month: MonthKey; reasons: Iterable<LockReason> }>,
): InvoicedMonth[] {
  const out: InvoicedMonth[] = []
  for (const { month, reasons: all } of locks) {
    const reasons = [...all].filter((r) => INVOICED_REASONS.has(r)).sort()
    if (reasons.length > 0) out.push({ month, reasons })
  }
  return out.sort((a, b) => a.month.localeCompare(b.month))
}

export function invoicedMonths(
  input: Pick<ResolveMonthLocksInput, "mbaNumber" | "records" | "periods" | "financePeriodsLockEnforced">,
): InvoicedMonth[] {
  return invoicedMonthsFromLocks([...monthLockReasons(input)].map(([month, reasons]) => ({ month, reasons })))
}

/** One billing cell. `month` is `YYYY-MM` or `YYYY-MM-01`. */
export type BillingCell = { lineItemId: string; component: string; month: string; amountCents: number }

function cellMap(cells: readonly BillingCell[], month: MonthKey): Map<string, number> {
  const out = new Map<string, number>()
  for (const c of cells) {
    if (String(c.month).slice(0, 7) !== month) continue
    const key = `${toBillingOverrideLineItemId(c.lineItemId)}|${c.component}`
    out.set(key, (out.get(key) ?? 0) + (Number(c.amountCents) || 0))
  }
  return out
}

/**
 * Per invoiced month: what the published tip bills (`base`) against what the
 * new version would bill (`candidate`). Line ids compare bare, so a
 * `billing-ooh::` decoration is not a change.
 */
export function checkBilledMonths(args: {
  invoiced: readonly InvoicedMonth[]
  base: readonly BillingCell[]
  candidate: readonly BillingCell[]
}): BilledMonthsCheck {
  const months = args.invoiced.map(({ month, reasons }) => {
    const before = cellMap(args.base, month)
    const after = cellMap(args.candidate, month)
    const lines: BilledMonthLine[] = []
    for (const key of [...new Set([...before.keys(), ...after.keys()])].sort()) {
      const baseCents = before.get(key) ?? 0
      const candidateCents = after.get(key) ?? 0
      if (baseCents === candidateCents) continue
      const [lineItemId, component] = key.split("|") as [string, string]
      lines.push({ lineItemId, component, baseCents, candidateCents })
    }
    const sum = (m: Map<string, number>) => [...m.values()].reduce((s, v) => s + v, 0)
    const baseCents = sum(before)
    const candidateCents = sum(after)
    return {
      month,
      reasons,
      baseCents,
      candidateCents,
      deltaCents: candidateCents - baseCents,
      changed: lines.length > 0,
      lines,
    }
  })
  return { months, changedMonths: months.filter((m) => m.changed).map((m) => m.month) }
}

function explodeCells(schedule: unknown): BillingCell[] | null {
  const out = explodeScheduleToMonthRows(0, "billing", schedule)
  return out.failureReason ? null : out.rows
}

/** Billing cells a schedule blob bills, or null when it cannot be read. */
export function billingCellsOf(schedule: unknown): BillingCell[] | null {
  return explodeCells(schedule)
}

/** A billing override `keep` writes for one line and component (V48 A). Amounts in dollars, as override rows store them. */
export type CarryOverride = {
  lineItemId: string
  component: "media" | "fee"
  months: Array<{ month: MonthKey; amount: number }>
  reason: string
}

/** S11: cents owed back for one line and component, against one invoiced month. Always positive. */
export type CreditLine = { lineItemId: string; component: "media" | "fee"; month: MonthKey; cents: number }

export type CarryResult =
  | { ok: true; overrides: CarryOverride[]; credits: CreditLine[] }
  | { ok: false; code: "BILLED_MONTHS_NO_OPEN_MONTH" | "BILLED_MONTHS_KEEP_FAILED"; message: string }

function cellsByMonth(cells: readonly BillingCell[], key: string): Map<MonthKey, number> {
  const out = new Map<MonthKey, number>()
  for (const c of cells) {
    if (`${toBillingOverrideLineItemId(c.lineItemId)}|${c.component}` !== key) continue
    const m = String(c.month).slice(0, 7)
    out.set(m, (out.get(m) ?? 0) + (Number(c.amountCents) || 0))
  }
  return out
}

const sumOf = (m: Map<MonthKey, number>) => [...m.values()].reduce((s, v) => s + v, 0)

/**
 * V48 A, keep as a true-up carry. For each line and component that changes in
 * an invoiced month: every invoiced month bills what the published tip billed,
 * the other months bill the new version, and the difference to the new
 * version's line total goes to the first open month (a reduction comes off the
 * open months in order, down to $0). With `credit` (S11), a cut the open
 * months can't absorb comes off the invoiced months, first down to what the
 * new version bills there, latest month first, then down to $0, and each
 * amount taken is a credit line. Without it, that cut is refused. A change to
 * ad serving in an invoiced month is refused: there is no ad serving override
 * to carry it with (C-444).
 */
export function carryKeptMonths(args: {
  /** Every invoiced month of the MBA. */
  invoiced: readonly MonthKey[]
  /** The changed invoiced months from `checkBilledMonths`. */
  changed: readonly BilledMonth[]
  base: readonly BillingCell[]
  candidate: readonly BillingCell[]
  /** Months that may take a carry, ascending: not invoiced, not locked, not past. */
  openMonths: readonly MonthKey[]
  /** A partial MBA's selected months (`YYYY-MM`), or null for the whole plan. */
  scopeMonths: readonly MonthKey[] | null
  /** S11: the planner chose "Adjust with a credit" and `billing_credits` is on. */
  credit?: boolean
  /** S11: `billing_credits` is on (only the refusal's wording reads it). */
  creditsOn?: boolean
}): CarryResult {
  const fail = (code: "BILLED_MONTHS_NO_OPEN_MONTH" | "BILLED_MONTHS_KEEP_FAILED", message: string): CarryResult => ({
    ok: false,
    code,
    message: `${message} Nothing was saved.`,
  })
  const outOfScope = args.scopeMonths ? args.changed.filter((m) => !args.scopeMonths!.includes(m.month)) : []
  if (outOfScope.length > 0) {
    return fail(
      "BILLED_MONTHS_KEEP_FAILED",
      `Invoiced months ${outOfScope.map((m) => monthShort(m.month)).join(", ")} are outside this MBA's months. Add them to the MBA months to keep their billed rows.`,
    )
  }
  const monthsByKey = new Map<string, MonthKey[]>()
  for (const m of args.changed) {
    for (const l of m.lines) {
      const key = `${l.lineItemId}|${l.component}`
      monthsByKey.set(key, [...(monthsByKey.get(key) ?? []), m.month])
    }
  }
  const header = [...monthsByKey.keys()].filter((k) => k.startsWith("__service__"))
  if (header.length > 0) {
    return fail(
      "BILLED_MONTHS_KEEP_FAILED",
      "An invoiced month bills fees or media as one campaign row, not by line, so keep can't carry it by line.",
    )
  }

  const adServing = [...monthsByKey.keys()].filter((k) => k.endsWith("|adserving"))
  if (adServing.length > 0) {
    return fail(
      "BILLED_MONTHS_KEEP_FAILED",
      `Ad serving changes in an invoiced month for ${adServing.map((k) => k.split("|")[0]).join(", ")}, and keep can't carry ad serving yet. Keep this line's dates in the invoiced months, or wait for credits.`,
    )
  }

  const invoiced = new Set(args.invoiced)
  const overrides: CarryOverride[] = []
  const credits: CreditLine[] = []
  for (const [key, changedMonths] of [...monthsByKey.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const [lineItemId, component] = key.split("|") as [string, string]
    if (component !== "media" && component !== "fee") continue
    const candidate = cellsByMonth(args.candidate, key)
    const base = cellsByMonth(args.base, key)
    const months = new Map(candidate)
    for (const m of invoiced) {
      const kept = base.get(m) ?? 0
      if (kept !== 0 || months.has(m)) months.set(m, kept)
    }
    let diff = sumOf(candidate) - sumOf(months)
    const open = args.openMonths.filter((m) => !invoiced.has(m))
    // A cut with credit on needs no open month: the invoiced months take it.
    if (open.length === 0 && (diff > 0 || (diff < 0 && !args.credit))) {
      return fail("BILLED_MONTHS_NO_OPEN_MONTH", `Line ${lineItemId} (${component}) has no open month left to carry ${centsLabel(Math.abs(diff))} into.`)
    }
    if (diff > 0) months.set(open[0]!, (months.get(open[0]!) ?? 0) + diff)
    for (const m of open) {
      if (diff >= 0) break
      const take = Math.min(months.get(m) ?? 0, -diff)
      if (take > 0) months.set(m, (months.get(m) ?? 0) - take)
      diff += take
    }
    // S11: what open months can't absorb comes off the invoiced months and is credited.
    const invoicedDesc = [...invoiced].filter((m) => months.has(m)).sort().reverse()
    for (const floor of [(m: MonthKey) => Math.max(0, candidate.get(m) ?? 0), () => 0]) {
      for (const m of invoicedDesc) {
        if (diff >= 0 || !args.credit) break
        const take = Math.min(Math.max(0, (months.get(m) ?? 0) - floor(m)), -diff)
        if (take <= 0) continue
        months.set(m, (months.get(m) ?? 0) - take)
        const prior = credits.find((c) => c.lineItemId === lineItemId && c.component === component && c.month === m)
        if (prior) prior.cents += take
        else credits.push({ lineItemId, component, month: m, cents: take })
        diff += take
      }
    }
    // An override covers the whole plan but a partial MBA's sum rule checks only its months: refuse rather than drop or double the rest.
    if (args.scopeMonths && [...months].some(([m, cents]) => cents !== 0 && !args.scopeMonths!.includes(m))) {
      return fail(
        "BILLED_MONTHS_KEEP_FAILED",
        `Line ${lineItemId} also bills outside this MBA's months, and keep can't carry a partial MBA line yet. Publish the MBA with all the line's months to keep its billed rows.`,
      )
    }
    if (diff < 0) {
      return fail(
        "BILLED_MONTHS_KEEP_FAILED",
        `Line ${lineItemId} (${component}) comes to ${centsLabel(-diff)} less than its invoiced months and open months can absorb. ${
          args.creditsOn ? "That needs a credit: publish again and choose Adjust with a credit." : "That needs a credit, which is not switched on yet (S11)."
        }`,
      )
    }
    const credited = credits.filter((c) => c.lineItemId === lineItemId && c.component === component).map((c) => c.month)
    overrides.push({
      lineItemId,
      component,
      months: [...months.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, cents]) => ({ month, amount: cents / 100 })),
      reason:
        `V48 carry from ${[...new Set(changedMonths)].sort().map(monthShort).join(", ")}` +
        (credited.length > 0 ? `, credit against ${credited.sort().map(monthShort).join(", ")}` : ""),
    })
  }
  return { ok: true, overrides, credits }
}

/** Read-back for a carry: each carried line and component bills the tip's cells, less any credit, in every invoiced month. */
export function carryHolds(args: {
  overrides: readonly CarryOverride[]
  invoiced: readonly MonthKey[]
  base: readonly BillingCell[]
  after: readonly BillingCell[]
  credits?: readonly CreditLine[]
}): boolean {
  return args.overrides.every((o) => {
    const key = `${o.lineItemId}|${o.component}`
    const base = cellsByMonth(args.base, key)
    const after = cellsByMonth(args.after, key)
    const credited = (m: MonthKey) =>
      (args.credits ?? []).filter((c) => c.lineItemId === o.lineItemId && c.component === o.component && c.month === m).reduce((s, c) => s + c.cents, 0)
    return args.invoiced.every((m) => (base.get(m) ?? 0) - credited(m) === (after.get(m) ?? 0))
  })
}
