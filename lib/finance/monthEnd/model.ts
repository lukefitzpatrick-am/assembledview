/**
 * Month-end and reconciliation page (FIN2, Q451). Pure view model: one row per
 * client with the month's steps and the reconciliation to date. The numbers
 * come from the true-up report (buildTrueUpReport), so the page and the
 * True-up report can never disagree. Reconciled = every campaign within $1, or
 * explained on the True-up ledger (Q440).
 */
import {
  needsAction,
  TRUE_UP_COMPONENTS,
  TRUE_UP_STATUS_LABELS,
  type TrueUpMbaRow,
  type TrueUpReport,
  type TrueUpStatus,
} from "@/lib/finance/trueUp/compute"

/** Reconciliation starts here (Q439: from 1 July 2026). */
export const MONTH_END_FIRST_MONTH = "2026-07"

export const SIGNOFF_ROLES = ["owner", "finance_lead"] as const
export type SignoffRole = (typeof SIGNOFF_ROLES)[number]
export const SIGNOFF_ROLE_LABELS: Record<SignoffRole, string> = {
  owner: "Finance owner",
  finance_lead: "Finance lead",
}

export type MonthEndOwner = { clientId: number; ownerName: string | null; ownerEmail: string | null }
export type MonthEndBilling = { total: number; approved: number; sent: number; inXero: number }
export type MonthEndPack = { status: "draft" | "sent"; sentAt: string | null } | null
export type MonthEndSignoff = {
  clientId: number
  throughMonth: string
  role: SignoffRole
  signedByEmail: string
  signedByName: string | null
  signedAt: string
}

export type MonthEndInput = {
  month: string
  report: Pick<TrueUpReport, "rows" | "fromMonth" | "asOfMonth">
  owners: MonthEndOwner[]
  /** media_plan_versions.id -> the version has a client purchase order number. */
  versionHasPo: Map<number, boolean>
  /** clients.id -> open Data quality flags. */
  openFlags: Map<number, number>
  /** clients.id -> billing records for the month. */
  billing: Map<number, MonthEndBilling>
  /** clients.id -> client name, for clients with billing but no plan in the report. */
  clientNames: Map<number, string>
  /** lower(mba_number) -> supplier bills matched to the plan's lines, to date. */
  supplierCents: Map<string, number>
  signoffs: MonthEndSignoff[]
  pack: MonthEndPack
  accountsEmailSet: boolean
  viewerEmail: string | null
}

export type MonthEndCampaign = {
  mbaNumber: string
  campaignName: string
  status: TrueUpStatus
  statusLabel: string
  needsAction: boolean
  bookedCents: number
  billedCents: number
  /** Null when no supplier bill is matched to this plan yet. */
  supplierCents: number | null
  /** The written cause (ledger note) or the report's suggested fix. */
  cause: string
}

export type MonthEndClientRow = {
  clientId: number
  clientName: string
  ownerName: string | null
  mine: boolean
  plansInMonth: number
  plansWithPo: number
  openFlags: number
  billing: MonthEndBilling
  bookedCents: number
  billedCents: number
  campaignsToFix: number
  reconciled: boolean
  campaigns: MonthEndCampaign[]
  signoffs: Partial<Record<SignoffRole, MonthEndSignoff>>
}

export type MonthEndView = {
  month: string
  fromMonth: string
  pack: MonthEndPack
  accountsEmailSet: boolean
  rows: MonthEndClientRow[]
  totals: { clients: number; reconciled: number; signedByBoth: number; campaignsToFix: number }
}

const EMPTY_BILLING: MonthEndBilling = { total: 0, approved: 0, sent: 0, inXero: 0 }

function sum(row: TrueUpMbaRow, key: "scheduledToDate" | "invoicedToDate"): number {
  return TRUE_UP_COMPONENTS.reduce((t, c) => t + row.components[c][key], 0)
}

function activeInMonth(row: TrueUpMbaRow, month: string): boolean {
  const m = row.months.find((x) => x.month === month)
  return !!m && TRUE_UP_COMPONENTS.some((c) => m.components[c].scheduled !== 0)
}

function causeOf(row: TrueUpMbaRow): string {
  const note = row.actions.find((a) => a.action === "explained" && a.note)?.note
  if (note) return note
  const off = TRUE_UP_COMPONENTS.map((c) => row.components[c]).find((c) => c.status !== "matches" && c.suggestion)
  return off?.suggestion ?? ""
}

export function buildMonthEndView(input: MonthEndInput): MonthEndView {
  const owners = new Map(input.owners.map((o) => [o.clientId, o]))
  const viewer = input.viewerEmail?.trim().toLowerCase() || null
  const byClient = new Map<number, TrueUpMbaRow[]>()
  for (const row of input.report.rows) {
    if (row.clientsId == null) continue
    byClient.set(row.clientsId, [...(byClient.get(row.clientsId) ?? []), row])
  }
  const clientIds = new Set<number>([...byClient.keys(), ...input.billing.keys()])
  const rows: MonthEndClientRow[] = []
  for (const clientId of clientIds) {
    const plans = byClient.get(clientId) ?? []
    const inMonth = plans.filter((p) => activeInMonth(p, input.month))
    const campaigns = plans.map<MonthEndCampaign>((p) => ({
      mbaNumber: p.mbaNumber,
      campaignName: p.campaignName,
      status: p.status,
      statusLabel: TRUE_UP_STATUS_LABELS[p.status],
      needsAction: needsAction(p.status),
      bookedCents: sum(p, "scheduledToDate"),
      billedCents: sum(p, "invoicedToDate"),
      supplierCents: input.supplierCents.get(p.mbaNumber.trim().toLowerCase()) ?? null,
      cause: causeOf(p),
    }))
    campaigns.sort((a, b) => Number(b.needsAction) - Number(a.needsAction) || a.mbaNumber.localeCompare(b.mbaNumber))
    const owner = owners.get(clientId)
    const signoffs: Partial<Record<SignoffRole, MonthEndSignoff>> = {}
    // One sign-off per role and month (unique in 0164); newest wins if ever more.
    for (const s of input.signoffs) {
      if (s.clientId !== clientId || s.throughMonth !== input.month) continue
      const prev = signoffs[s.role]
      if (!prev || s.signedAt > prev.signedAt) signoffs[s.role] = s
    }
    const campaignsToFix = campaigns.filter((c) => c.needsAction).length
    rows.push({
      clientId,
      clientName: plans[0]?.clientName || input.clientNames.get(clientId) || `Client ${clientId}`,
      ownerName: owner?.ownerName ?? null,
      mine: !!viewer && owner?.ownerEmail?.trim().toLowerCase() === viewer,
      plansInMonth: inMonth.length,
      plansWithPo: inMonth.filter((p) => input.versionHasPo.get(p.versionId) === true).length,
      openFlags: input.openFlags.get(clientId) ?? 0,
      billing: input.billing.get(clientId) ?? EMPTY_BILLING,
      bookedCents: campaigns.reduce((t, c) => t + c.bookedCents, 0),
      billedCents: campaigns.reduce((t, c) => t + c.billedCents, 0),
      campaignsToFix,
      // A client with billing but no published plan has nothing to reconcile against, so it is never signed off.
      reconciled: campaigns.length > 0 && campaignsToFix === 0,
      campaigns,
      signoffs,
    })
  }
  rows.sort(
    (a, b) => Number(b.mine) - Number(a.mine) || b.campaignsToFix - a.campaignsToFix || a.clientName.localeCompare(b.clientName, "en-AU"),
  )
  return {
    month: input.month,
    fromMonth: input.report.fromMonth,
    pack: input.pack,
    accountsEmailSet: input.accountsEmailSet,
    rows,
    totals: {
      clients: rows.length,
      reconciled: rows.filter((r) => r.reconciled).length,
      signedByBoth: rows.filter((r) => r.signoffs.owner && r.signoffs.finance_lead).length,
      campaignsToFix: rows.reduce((t, r) => t + r.campaignsToFix, 0),
    },
  }
}

export type SignoffCheck = { ok: true } | { ok: false; message: string }

/**
 * Who may sign. A client signs off only when reconciled (Q440). The finance
 * owner signs first; the finance lead signs second and must be a different
 * person (two people check every client).
 */
export function checkSignoff(row: MonthEndClientRow | undefined, role: SignoffRole, signerEmail: string): SignoffCheck {
  if (!row) return { ok: false, message: "This client has nothing to reconcile for that month." }
  if (row.campaigns.length === 0) return { ok: false, message: "This client has billing but no published plan to reconcile against." }
  if (row.signoffs[role]) return { ok: false, message: `${SIGNOFF_ROLE_LABELS[role]} has already signed off this month.` }
  if (!row.reconciled) {
    return { ok: false, message: `${row.campaignsToFix} campaign(s) still need a fix or a written cause on the True-up report.` }
  }
  const me = signerEmail.trim().toLowerCase()
  if (role === "finance_lead") {
    const owner = row.signoffs.owner
    if (!owner) return { ok: false, message: "The finance owner signs first." }
    if (owner.signedByEmail.toLowerCase() === me) {
      return { ok: false, message: "The finance lead sign-off must be a different person from the owner sign-off." }
    }
  }
  return { ok: true }
}

export function isMonthEndMonth(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && value >= MONTH_END_FIRST_MONTH
}
