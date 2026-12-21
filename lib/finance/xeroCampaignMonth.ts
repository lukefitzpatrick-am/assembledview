/**
 * Xero check by campaign and month (Q870-875, Luke, 21 Dec 2026). Pure.
 *
 * Every live Xero invoice and every app billing record is put in a group: one
 * campaign (MBA or scope id, case-insensitive) in one month. The invoice's
 * issue month is its billing month; no month is borrowed (Q871). Records with
 * no MBA (retainers) and invoices with no MBA in the reference group by client
 * and month instead. An invoice a person linked by hand (`matched_by =
 * 'manual'`) joins its record's group, wherever its reference points.
 *
 * Each group adds up both sides and compares within the $1 match tolerance.
 * Two neighbouring months of one campaign whose gaps cancel out (within $1 or
 * 5% of the larger gap) are labelled "billed a month early or late" (Q871).
 * App billing with no invoice is listed only once its month has ended (Q875).
 * The weekly email and Finance > Bill > In Xero both read this.
 */
import { formatMoney } from "@/lib/format/money"
import { fromCents } from "@/lib/money"
import { expectedAmount, XERO_MATCH_TOLERANCE_CENTS } from "@/lib/finance/sections/xeroBillingMatch"

/** The check starts with September 2026, the first month billed in AV (Q872). */
export const XERO_CHECK_FROM_MONTH = "2026-09"
/** Gaps of this size or more lead the email; smaller ones fold below (Q874). */
export const BIG_GAP_CENTS = 100_000
/** Resolutions a person set on a one invoice, one record month (Q878). */
const PERSON_RESOLUTIONS = new Set(["adopted", "disputed"])

export type CmRecord = {
  id?: number
  invoiceKey: string
  clientId: number | null
  mbaNumber: string | null
  billingMonth: string | null
  approvedAmountCents: number | null
  scheduleMonthCents: number | null
  legacyBilledCents: number | null
  resolution: string | null
  matchedBy: string | null
  matchedXeroInvoiceId: string | null
  /** The gap a person's latest Mark explained covered (Q878), when the resolution is `explained`. */
  explainedGapCents?: number | null
}

export type CmInvoice = {
  xeroInvoiceId: string
  invoiceNumber: string | null
  status: string
  issueDate: string | null
  subTotalCents: number
  /** MBA or scope id from the reference, as written; null when there is none. */
  campaign: string | null
  clientId: number | null
  contactName: string | null
}

type CampaignMonthKind = "agrees" | "differs" | "not_in_xero" | "no_av_billing" | "no_campaign"

export type CampaignMonth = {
  key: string
  /** MBA or scope id as written; null for a client-and-month group. */
  campaign: string | null
  clientId: number | null
  contactName: string | null
  month: string
  avCents: number
  xeroCents: number
  /** Xero minus AV. */
  gapCents: number
  records: CmRecord[]
  invoices: CmInvoice[]
  kind: CampaignMonthKind
  /** The neighbouring month this one cancels out with, when billed early or late. */
  pairedMonth: string | null
  /** Every record carries a resolution a person set (adopted, disputed or explained). */
  resolved: boolean
  reason: string
  nextStep: string
}

const LIVE = new Set(["DRAFT", "SUBMITTED", "AUTHORISED", "PAID"])
const MONTH_RE = /^\d{4}-\d{2}$/
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

const norm = (v: string | null | undefined) => (v ?? "").trim().toLowerCase()
const money = (cents: number) => formatMoney(fromCents(cents))
export const signedMoney = (cents: number) => `${cents > 0 ? "+" : cents < 0 ? "-" : ""}${money(Math.abs(cents))}`

/** What AV billed for a record (approved snapshot, else schedule, else legacy); 0 when none. */
export function expectedCents(r: CmRecord): number {
  return expectedAmount(r)?.cents ?? 0
}

export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number)
  return `${MONTH_NAMES[(m ?? 1) - 1] ?? month} ${y}`
}

function nextMonth(month: string): string {
  const [y, m] = month.split("-").map(Number)
  return m === 12 ? `${y! + 1}-01` : `${y}-${String(m! + 1).padStart(2, "0")}`
}

function invoiceRefs(invoices: CmInvoice[]): string {
  const numbers = invoices.map((i) => i.invoiceNumber ?? "no number")
  if (numbers.length <= 3) return numbers.join(", ")
  return `${numbers.length} invoices: ${numbers.slice(0, 2).join(", ")} … ${numbers[numbers.length - 1]}`
}

export function buildCampaignMonths(input: {
  records: readonly CmRecord[]
  invoices: readonly CmInvoice[]
  todayYmd: string
  fromMonth?: string
}): CampaignMonth[] {
  const from = input.fromMonth ?? XERO_CHECK_FROM_MONTH
  const thisMonth = input.todayYmd.slice(0, 7)
  const groups = new Map<string, CampaignMonth>()

  const group = (key: string, base: Pick<CampaignMonth, "campaign" | "clientId" | "contactName" | "month">) => {
    let g = groups.get(key)
    if (!g) {
      g = { key, ...base, avCents: 0, xeroCents: 0, gapCents: 0, records: [], invoices: [], kind: "agrees", pairedMonth: null, resolved: false, reason: "", nextStep: "" }
      groups.set(key, g)
    }
    return g
  }

  const manualGroup = new Map<string, string>()
  for (const r of input.records) {
    const month = (r.billingMonth ?? "").slice(0, 7)
    if (!MONTH_RE.test(month) || month < from) continue
    const campaign = r.mbaNumber?.trim() || null
    const key = campaign ? `c:${norm(campaign)}|${month}` : r.clientId != null ? `k:${r.clientId}|${month}` : `r:${r.invoiceKey}`
    const g = group(key, { campaign, clientId: r.clientId, contactName: null, month })
    if (g.clientId == null) g.clientId = r.clientId
    g.records.push(r)
    g.avCents += expectedCents(r)
    if (norm(r.matchedBy) === "manual" && r.matchedXeroInvoiceId) manualGroup.set(r.matchedXeroInvoiceId, key)
  }

  for (const inv of input.invoices) {
    if (!LIVE.has(inv.status.trim().toUpperCase()) || inv.subTotalCents === 0) continue
    const month = (inv.issueDate ?? "").slice(0, 7)
    const manual = manualGroup.get(inv.xeroInvoiceId)
    // A hand link counts wherever the invoice's date falls.
    if (!manual && (!MONTH_RE.test(month) || month < from)) continue
    const campaign = inv.campaign?.trim() || null
    const key =
      manual ??
      (campaign
        ? `c:${norm(campaign)}|${month}`
        : inv.clientId != null
          ? `k:${inv.clientId}|${month}`
          : `x:${norm(inv.contactName) || inv.xeroInvoiceId}|${month}`)
    const g = group(key, { campaign, clientId: inv.clientId, contactName: inv.contactName, month })
    if (g.clientId == null) g.clientId = inv.clientId
    if (g.contactName == null) g.contactName = inv.contactName
    g.invoices.push(inv)
    g.xeroCents += inv.subTotalCents
  }

  for (const g of groups.values()) {
    g.gapCents = g.xeroCents - g.avCents
    if (g.records.length > 0 && g.invoices.length > 0) {
      g.kind = Math.abs(g.gapCents) <= XERO_MATCH_TOLERANCE_CENTS ? "agrees" : "differs"
    } else if (g.records.length > 0) {
      g.kind = "not_in_xero"
    } else {
      g.kind = g.campaign ? "no_av_billing" : "no_campaign"
    }
    // Explained holds only while the gap stays within $1 of the gap it explained.
    g.resolved =
      g.records.length > 0 &&
      g.records.every((r) =>
        norm(r.resolution) === "explained"
          ? r.explainedGapCents != null && Math.abs(r.explainedGapCents - g.gapCents) <= XERO_MATCH_TOLERANCE_CENTS
          : PERSON_RESOLUTIONS.has(norm(r.resolution)) && norm(r.matchedBy) === "manual",
      )
  }

  for (const g of groups.values()) {
    g.invoices.sort((a, b) => (a.invoiceNumber ?? "").localeCompare(b.invoiceNumber ?? "", "en", { numeric: true }))
  }
  pairEarlyLate(groups)

  const out = [...groups.values()].filter(
    (g) => !(g.kind === "not_in_xero" && g.month >= thisMonth && g.pairedMonth == null) && !(g.kind === "not_in_xero" && g.avCents === 0),
  )
  for (const g of out) Object.assign(g, describe(g, groups))
  return out.sort((a, b) => Math.abs(b.gapCents) - Math.abs(a.gapCents) || a.key.localeCompare(b.key))
}

/** Neighbouring months of one campaign (or client) whose gaps cancel out. */
function pairEarlyLate(groups: Map<string, CampaignMonth>): void {
  const months = [...groups.values()]
    .filter((g) => g.kind !== "agrees" && !g.key.startsWith("r:"))
    .sort((a, b) => a.key.localeCompare(b.key))
  for (const a of months) {
    if (a.pairedMonth) continue
    const base = a.key.slice(0, a.key.lastIndexOf("|"))
    const b = groups.get(`${base}|${nextMonth(a.month)}`)
    if (!b || b.kind === "agrees" || b.pairedMonth) continue
    if (Math.sign(a.gapCents) === Math.sign(b.gapCents)) continue
    const larger = Math.max(Math.abs(a.gapCents), Math.abs(b.gapCents))
    if (Math.abs(a.gapCents + b.gapCents) > Math.max(XERO_MATCH_TOLERANCE_CENTS, Math.round(larger * 0.05))) continue
    a.pairedMonth = b.month
    b.pairedMonth = a.month
  }
}

function describe(g: CampaignMonth, groups: Map<string, CampaignMonth>): Pick<CampaignMonth, "reason" | "nextStep"> {
  const month = monthLabel(g.month)
  const n = g.invoices.length
  const refs = invoiceRefs(g.invoices)
  if (g.pairedMonth) {
    const base = g.key.slice(0, g.key.lastIndexOf("|"))
    const other = groups.get(`${base}|${g.pairedMonth}`)
    const [first, second] = g.month < g.pairedMonth ? [g.month, g.pairedMonth] : [g.pairedMonth, g.month]
    const across = g.gapCents + (other?.gapCents ?? 0)
    return {
      reason: `Looks like ${monthLabel(first)} and ${monthLabel(second)} were billed together. Gap across both months: ${signedMoney(across)}.`,
      nextStep: Math.abs(across) <= XERO_MATCH_TOLERANCE_CENTS ? "Nothing to fix: the two months agree together." : "Check the gap across both months.",
    }
  }
  switch (g.kind) {
    case "agrees":
      return { reason: n > 1 ? `Agrees across ${n} invoices.` : "Agrees.", nextStep: "" }
    case "differs": {
      const side = g.gapCents < 0 ? "under" : "over"
      const lead = n === 1 ? `One invoice (${refs}), ${money(Math.abs(g.gapCents))} ${side}.` : `${refs}, ${money(Math.abs(g.gapCents))} ${side} in total.`
      return {
        reason: lead,
        nextStep:
          g.gapCents < 0
            ? `More to invoice in Xero, or the plan's ${month} billing is high.`
            : `Check ${n === 1 ? refs : "the invoices"} against the plan's ${month} billing.`,
      }
    }
    case "not_in_xero":
      return {
        reason: g.campaign ? "No Xero invoice with this MBA." : "No Xero invoice for this client's billing with no MBA.",
        nextStep: "Raise the invoice, or add the MBA to the invoice reference in Xero.",
      }
    case "no_av_billing":
      return {
        reason: `This MBA has no AV billing in ${month} (${refs}).`,
        nextStep: "Check the invoice date in Xero, or the plan's billing months.",
      }
    case "no_campaign":
      return {
        reason: `No MBA in the reference (${refs}).`,
        nextStep: "Add the MBA in Xero or assign it in AV.",
      }
  }
}

/** True for a group the check asks someone to act on: not agreeing and not resolved by a person. */
export function needsAction(g: CampaignMonth): boolean {
  return g.kind !== "agrees" && !g.resolved
}

/** The status a person sees on Finance > Bill > In Xero (Q876). */
export type XeroCheckStatus = "agrees" | "resolved" | "early_late" | "differs" | "small_gap" | "not_in_xero" | "no_av_billing" | "no_campaign"

export function checkStatus(g: CampaignMonth): XeroCheckStatus {
  if (g.kind === "agrees") return "agrees"
  if (g.resolved) return "resolved"
  if (g.pairedMonth) return "early_late"
  if (g.kind === "differs") return Math.abs(g.gapCents) < BIG_GAP_CENTS ? "small_gap" : "differs"
  return g.kind
}

/** Adopt the Xero figure only when one invoice stands against one record (Q878); otherwise Mark explained. */
export function canAdoptXeroFigure(g: CampaignMonth): boolean {
  return g.kind === "differs" && g.records.length === 1 && g.invoices.length === 1 && !g.resolved
}

export type InXeroInvoice = {
  xeroInvoiceId: string
  invoiceNumber: string | null
  status: string
  issueDate: string | null
  subTotalCents: number
  xeroUrl: string | null
}

/** One row on Finance > Bill > In Xero: one campaign in one month. */
export type InXeroRow = {
  key: string
  campaign: string | null
  clientId: number | null
  clientName: string
  month: string
  avCents: number
  xeroCents: number
  gapCents: number
  status: XeroCheckStatus
  reason: string
  nextStep: string
  canAdopt: boolean
  recordKeys: string[]
  invoices: InXeroInvoice[]
}

/** An AV billing record an unmatched invoice can be assigned to. */
export type InXeroCandidate = {
  invoiceKey: string
  clientId: number | null
  campaign: string | null
  month: string
  avCents: number
}

export type InXeroPayload = {
  rows: InXeroRow[]
  candidates: InXeroCandidate[]
  lastNightlySyncAt: string | null
  lastPulledAt: string | null
}
