/**
 * Facts for one row of the Scopes of work home (pack 4, Q200 option 1):
 * stage, value, billed to date, next bill and the one thing to do next.
 */

import { parseScopeJSON } from "@/lib/finance/scopeScheduleExtract"
import { parseBillingScheduleAmount } from "@/lib/finance/utils"
import { addMonthsISO } from "@/lib/dates/civil"
import { formatAUD } from "@/lib/format/money"
import { formatScopeMonth, sumScopeCostItems } from "@/lib/scopes/scopeListHelpers"
import { isClosedStage, resolveScopeStage, scopeMonthBilling, type ScopeStage } from "@/lib/scopes/scopeStage"
import { round2 } from "@/lib/money"

export type ScopeHomeInput = {
  project_status?: string | null
  closed_on?: string | null
  bill_shape?: string | null
  scope_type?: string | null
  cost?: unknown
  billing_schedule?: unknown
  billingSchedule?: unknown
  signed_by_name?: string | null
  signed_on?: string | null
}

type ScopeAction = { text: string; tone: "danger" | "warning" | "neutral" }

export type ScopeHomeFacts = {
  stage: ScopeStage
  closed: boolean
  value: number
  billedToDate: number
  /** Billed to date as 0-100 of the value. */
  billedPct: number
  /** "YYYY-MM" of the next month with an amount, or null. */
  nextBill: string | null
  /** "YYYY-MM" of the last scheduled month, or null. */
  lastMonth: string | null
  /** Live, and the schedule ends within two months: renewal due. */
  endingSoon: boolean
  action: ScopeAction | null
}

/** "2026-11", "2026/1", "2026-11-01", "11/2026" or "November 2026" to "2026-11"; anything else is null. */
export function scheduleMonthKey(label: unknown): string | null {
  const s = String(label ?? "").trim()
  const pad = (y: string, m: string) => (Number(m) >= 1 && Number(m) <= 12 ? `${y}-${m.padStart(2, "0")}` : null)
  const ym = /^(\d{4})[-/](\d{1,2})\b/.exec(s)
  if (ym) return pad(ym[1], ym[2])
  const my = /^(\d{1,2})[-/](\d{4})$/.exec(s)
  if (my) return pad(my[2], my[1])
  const d = new Date(`1 ${s}`)
  return Number.isNaN(d.getTime()) || !/\d{4}/.test(s)
    ? null
    : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
}

function scheduleRows(scope: ScopeHomeInput): Array<{ key: string; amount: number }> {
  const raw = parseScopeJSON(scope.billing_schedule ?? scope.billingSchedule)
  const rows = Array.isArray(raw) ? raw : Array.isArray((raw as { months?: unknown })?.months) ? (raw as { months: unknown[] }).months : []
  return rows
    .map((r) => {
      const o = (r ?? {}) as Record<string, unknown>
      return {
        key: scheduleMonthKey(o.monthYear ?? o.month_year ?? o.month ?? o.month_label),
        amount: parseBillingScheduleAmount((o.cost ?? o.amount ?? 0) as string | number) || 0,
      }
    })
    .filter((r): r is { key: string; amount: number } => r.key != null)
    .sort((a, b) => a.key.localeCompare(b.key))
}

const money = (n: number) => formatAUD(round2(Math.abs(n)))

/**
 * @param nowMonth "YYYY-MM" (Melbourne).
 * @param mediaRetainer the client's monthly media retainer, to flag an "Other"
 *   scope that repeats it (a media retainer is never a scope, Q213).
 */
export function scopeHomeFacts(scope: ScopeHomeInput, nowMonth: string, mediaRetainer = 0): ScopeHomeFacts {
  const known = resolveScopeStage(scope.project_status)
  // An unrecognised status counts as Draft (it never bills) and is flagged, never hidden.
  const stage = known ?? "Draft"
  const closed = isClosedStage(stage)
  const value = sumScopeCostItems(scope.cost)
  const rows = scheduleRows(scope)
  const billing = (key: string) => scopeMonthBilling(scope, Number(key.slice(0, 4)), Number(key.slice(5, 7)))
  const billedToDate = rows.filter((r) => r.key <= nowMonth && billing(r.key) === "booked").reduce((s, r) => s + r.amount, 0)
  const nextBill = rows.find((r) => r.key > nowMonth && r.amount > 0 && billing(r.key) !== "none")?.key ?? null
  const lastMonth = rows.length ? rows[rows.length - 1].key : null
  const scheduled = rows.reduce((s, r) => s + r.amount, 0)
  const endingSoon = stage === "Live" && lastMonth != null && lastMonth >= nowMonth && lastMonth <= addMonthsISO(nowMonth, 2)
  const complimentary = scope.bill_shape === "complimentary"

  let action: ScopeAction | null = null
  if (!known && String(scope.project_status ?? "").trim()) {
    action = { text: `Status "${String(scope.project_status).trim()}" is not a stage. Open it and set the stage.`, tone: "danger" }
  } else if (!closed && scope.scope_type === "other" && mediaRetainer > 0 && rows.some((r) => Math.abs(r.amount - mediaRetainer) < 0.5)) {
    action = { text: "Fees match the client's media retainer. Media management goes on the client record, not here.", tone: "danger" }
  } else if (!closed && !complimentary && scheduled === 0) {
    action = { text: "Add a billing schedule.", tone: "warning" }
  } else if (!closed && !complimentary && value > 0 && Math.abs(scheduled - value) >= 0.5) {
    action = {
      text: `Schedule is ${money(scheduled - value)} ${scheduled < value ? "short of" : "over"} the value.`,
      tone: "danger",
    }
  } else if (stage === "With client") {
    action = { text: "With the client. Follow up, or mark it signed.", tone: "warning" }
  } else if (stage === "Live" && lastMonth != null && lastMonth < nowMonth) {
    action = { text: "The schedule has ended. Close the scope or add months.", tone: "warning" }
  } else if (endingSoon) {
    action = { text: `Ends ${formatScopeMonth(lastMonth)}. Start the renewal.`, tone: "warning" }
  } else if (stage === "Signed") {
    action = { text: `Signed${scope.signed_by_name ? ` by ${scope.signed_by_name}` : ""}. Mark it live when work starts.`, tone: "neutral" }
  }

  const billedPct = value > 0 ? Math.min(100, (billedToDate / value) * 100) : 0
  return { stage, closed, value, billedToDate, billedPct, nextBill, lastMonth, endingSoon, action }
}

/** Shown in the "Needs you" strip. */
export const needsYou = (facts: ScopeHomeFacts) => facts.action != null && facts.action.tone !== "neutral"
