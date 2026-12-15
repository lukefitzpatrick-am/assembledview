/**
 * Month-end step rail and tiles (Q645 option 1 rail on Month-end, Q653 tiles).
 * Pure: everything comes from the MonthEndView the page already loads, plus
 * the Melbourne business date (same clock as Sydney). A step the app cannot check is shown by its date only,
 * never as done. Roles only, never names (Q437).
 */
import { addMonthsISO } from "@/lib/dates/civil"
import type { MonthEndView } from "@/lib/finance/monthEnd/model"

export type MonthEndStepId = "po" | "lock" | "pack" | "proforma" | "approve" | "send" | "drafts" | "issue" | "close"
export type MonthEndStepState = "done" | "due" | "upcoming" | "date_only_past" | "date_only"

export type MonthEndStep = {
  id: MonthEndStepId
  /** Short date, e.g. "10th", "5th business day". */
  when: string
  label: string
  /** Who does it, as a role. */
  who: string
  href: string
  state: MonthEndStepState
  /** "3 of 5 plans" etc. Empty when the app cannot check this step. */
  detail: string
}

type StepDef = {
  id: MonthEndStepId
  day: number | "close"
  when: string
  label: string
  who: string
  href: string
}

export const MONTH_END_STEP_DEFS: readonly StepDef[] = [
  { id: "po", day: 10, when: "10th", label: "Client POs on plans", who: "Plan owner", href: "/mediaplans" },
  { id: "lock", day: 15, when: "15th", label: "Month locked (soft)", who: "Finance lead", href: "/finance/periods" },
  { id: "pack", day: 17, when: "16th to 17th", label: "Billing partner pack sent", who: "Finance lead", href: "/finance/billing-partner" },
  { id: "proforma", day: 24, when: "24th", label: "Pro formas checked", who: "Client finance owner", href: "/finance/invoicing" },
  { id: "approve", day: 25, when: "25th", label: "Invoices approved", who: "Client finance owner", href: "/finance/invoicing" },
  { id: "send", day: 26, when: "26th", label: "Sent to accounts", who: "Finance lead", href: "/finance/invoicing" },
  { id: "drafts", day: 27, when: "27th", label: "Drafts in Xero", who: "Accounts team", href: "/finance/in-xero" },
  { id: "issue", day: 28, when: "28th", label: "Issued, dated month end", who: "Accounts team", href: "/finance/in-xero" },
  { id: "close", day: "close", when: "5th business day", label: "Reconciled and signed off", who: "Owner, then finance lead", href: "/finance/reports/true-up" },
] as const

/** YYYY-MM-DD of the nth Monday-to-Friday of a month (public holidays not counted). */
export function nthBusinessDay(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number]
  let count = 0
  for (let d = 1; d <= 31; d++) {
    const date = new Date(Date.UTC(y, m - 1, d))
    if (date.getUTCMonth() !== m - 1) break
    const wd = date.getUTCDay()
    if (wd !== 0 && wd !== 6) count++
    if (count === n) return `${month}-${String(d).padStart(2, "0")}`
  }
  return `${month}-28`
}

function dueDate(month: string, day: StepDef["day"]): string {
  return day === "close" ? nthBusinessDay(addMonthsISO(month, 1), 5) : `${month}-${String(day).padStart(2, "0")}`
}

type Check = { done: boolean; detail: string } | null

function checkStep(id: MonthEndStepId, view: MonthEndView): Check {
  const sum = (pick: (r: MonthEndView["rows"][number]) => number) => view.rows.reduce((t, r) => t + pick(r), 0)
  const plans = sum((r) => r.plansInMonth)
  const billing = sum((r) => r.billing.total)
  const of = (n: number, total: number, noun: string) => ({ done: total > 0 && n === total, detail: `${n} of ${total} ${noun}` })
  switch (id) {
    case "po":
      return plans === 0 ? null : of(sum((r) => r.plansWithPo), plans, "plans")
    case "pack":
      return view.pack
        ? { done: view.pack.status === "sent", detail: view.pack.status === "sent" ? "Sent" : "Built, not sent" }
        : { done: false, detail: "Not built" }
    case "approve":
      return billing === 0 ? null : of(sum((r) => r.billing.approved), billing, "invoices")
    case "send":
      return billing === 0 ? null : of(sum((r) => r.billing.sent), billing, "invoices")
    case "drafts":
      return billing === 0 ? null : of(sum((r) => r.billing.inXero), billing, "invoices")
    case "close":
      return view.totals.clients === 0
        ? null
        : of(view.totals.signedByBoth, view.totals.clients, "clients signed off")
    default:
      // Lock (FIN7 not built), pro forma check and issue have no record in the app yet.
      return null
  }
}

/** The nine steps for a month, given today's business date (YYYY-MM-DD, `getMelbourneTodayISO`). */
export function buildMonthEndSteps(view: MonthEndView, todayISO: string): MonthEndStep[] {
  return MONTH_END_STEP_DEFS.map((def) => {
    const passed = todayISO > dueDate(view.month, def.day)
    const check = checkStep(def.id, view)
    const state: MonthEndStepState = check
      ? check.done
        ? "done"
        : passed
          ? "due"
          : "upcoming"
      : passed
        ? "date_only_past"
        : "date_only"
    return { id: def.id, when: def.when, label: def.label, who: def.who, href: def.href, state, detail: check?.detail ?? "" }
  })
}

export type MonthEndTiles = {
  stepsDone: number
  stepsChecked: number
  readyToApprove: number
  gapsWithoutCause: number
  clientsReconciled: number
  clients: number
}

/** Q653: the four numbers above the board. */
export function buildMonthEndTiles(view: MonthEndView, steps: readonly MonthEndStep[]): MonthEndTiles {
  const checked = steps.filter((s) => s.state === "done" || s.state === "due" || s.state === "upcoming")
  return {
    stepsDone: checked.filter((s) => s.state === "done").length,
    stepsChecked: checked.length,
    readyToApprove: view.rows.reduce((t, r) => t + Math.max(0, r.billing.total - r.billing.approved), 0),
    gapsWithoutCause: view.totals.campaignsToFix,
    clientsReconciled: view.totals.reconciled,
    clients: view.totals.clients,
  }
}

/** Q652: the board's Show filter starts on Mine (once) when the viewer is finance owner of any row. */
export function startsOnMine(view: Pick<MonthEndView, "rows">): boolean {
  return view.rows.some((r) => r.mine)
}
