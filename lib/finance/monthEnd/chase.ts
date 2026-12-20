import { toCentsOrNull } from "@/lib/money"
/**
 * FIN5 (Q771-774): the month-end "To chase" list and the chaser email for one
 * client. Pure, no I/O. The server loader gathers the facts; the person saves
 * the email as a draft in their own Outlook and sends it themselves.
 */

export type ChaseKind = "po" | "details" | "started_planned" | "not_approved" | "above_plan" | "not_signed"

export const CHASE_KIND_LABEL: Record<ChaseKind, string> = {
  po: "PO",
  details: "Client details",
  started_planned: "Started but still Planned",
  not_approved: "Not yet approved",
  above_plan: "Above plan, no reason",
  not_signed: "Last month not signed off",
}

type ChaseItem = { kind: ChaseKind; text: string; mbaNumber?: string }

export type ChaseClient = {
  clientId: number
  clientName: string
  ownerName: string | null
  /** Lower-case emails. Owner or backup see the client under Mine. */
  ownerEmail: string | null
  backupEmail: string | null
  items: ChaseItem[]
  to: string[]
  cc: string[]
}

/** What GET /api/finance/month-end/chase returns. */
export type ChaseView = { month: string; clients: Array<ChaseClient & { mine: boolean }>; abovePlanFailed: boolean }

export type ChaseInput = {
  month: string
  todayIso: string
  clients: ReadonlyArray<{
    id: number
    name: string
    ownerName: string | null
    ownerEmail: string | null
    backupEmail: string | null
  }>
  poFlags: ReadonlyMap<number, string>
  missingDetails: ReadonlyMap<number, string[]>
  startedPlanned: ReadonlyArray<{ clientId: number; mbaNumber: string; campaignName: string | null }>
  notApproved: ReadonlyArray<{ clientId: number; mbaNumber: string; campaignName: string | null; total: number }>
  abovePlan: ReadonlyArray<{ clientId: number; mbaNumber: string; aboveCents: number }>
  notSignedLastMonth: ReadonlySet<number>
  /** Account leads and plan owners per client for this month's campaigns (lower-case emails). */
  recipients: ReadonlyMap<number, readonly string[]>
}

const ITEM_ORDER: ChaseKind[] = ["details", "po", "started_planned", "not_approved", "above_plan", "not_signed"]

/** The day items start showing (Q774): the 10th, PO check day. Earlier, only last month's sign-off. */
export function chaseOpensOn(month: string): string {
  return `${month}-10`
}

/** Approve is due from the 25th (process day); not-approved invoices are chased from then. */
export function approveDueOn(month: string): string {
  return `${month}-25`
}

const dollars = (cents: number) =>
  `$${(cents / 100).toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

function campaign(mba: string, name: string | null): string {
  const n = name?.trim()
  if (!mba) return n || "An invoice with no MBA"
  return n ? `${n} (${mba})` : mba
}

function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number)
  return new Date(Date.UTC(y!, m! - 1, 1)).toLocaleString("en-AU", { month: "long", year: "numeric", timeZone: "UTC" })
}

/** One row per client with something to chase, sorted by client name. */
export function buildChaseList(input: ChaseInput): ChaseClient[] {
  const open = input.todayIso >= chaseOpensOn(input.month)
  const approveDue = input.todayIso >= approveDueOn(input.month)
  const items = new Map<number, ChaseItem[]>()
  const add = (clientId: number, item: ChaseItem) => items.set(clientId, [...(items.get(clientId) ?? []), item])

  if (open) {
    for (const [clientId, missing] of input.missingDetails) {
      if (missing.length) add(clientId, { kind: "details", text: `No ${missing.join(" or ")} on the client, so its invoices can't be approved` })
    }
    for (const [clientId, flag] of input.poFlags) add(clientId, { kind: "po", text: `${flag}: please send the client's PO` })
    for (const p of input.startedPlanned) {
      add(p.clientId, {
        kind: "started_planned",
        mbaNumber: p.mbaNumber,
        text: `${campaign(p.mbaNumber, p.campaignName)} has started but the plan is still Planned`,
      })
    }
    if (approveDue) {
      for (const r of input.notApproved) {
        add(r.clientId, {
          kind: "not_approved",
          mbaNumber: r.mbaNumber,
          text: `${campaign(r.mbaNumber, r.campaignName)}: ${monthLabel(input.month)} invoice of ${dollars(toCentsOrNull(r.total) ?? 0)} ex GST not yet approved`,
        })
      }
      for (const h of input.abovePlan) {
        add(h.clientId, {
          kind: "above_plan",
          mbaNumber: h.mbaNumber,
          text: `${h.mbaNumber}: ${dollars(h.aboveCents)} ex GST above plan with no reason`,
        })
      }
    }
  }
  for (const clientId of input.notSignedLastMonth) {
    add(clientId, { kind: "not_signed", text: "Last month's reconciliation is not signed off yet" })
  }

  const out: ChaseClient[] = []
  for (const c of input.clients) {
    const list = items.get(c.id)
    if (!list?.length) continue
    const cc = [...new Set([c.ownerEmail, c.backupEmail].filter((e): e is string => Boolean(e)))]
    let to = [...new Set(input.recipients.get(c.id) ?? [])].filter((e) => !cc.includes(e))
    if (to.length === 0 && cc.length) to = [cc.shift()!]
    out.push({
      clientId: c.id,
      clientName: c.name,
      ownerName: c.ownerName,
      ownerEmail: c.ownerEmail,
      backupEmail: c.backupEmail,
      items: list.toSorted((a, b) => ITEM_ORDER.indexOf(a.kind) - ITEM_ORDER.indexOf(b.kind)),
      to,
      cc,
    })
  }
  return out.sort((a, b) => a.clientName.localeCompare(b.clientName, "en-AU", { sensitivity: "base" }))
}

/** Q771: Mine = clients the person owns or backs up. */
export function isMine(client: Pick<ChaseClient, "ownerEmail" | "backupEmail">, email: string | null | undefined): boolean {
  const me = (email ?? "").trim().toLowerCase()
  return Boolean(me) && (client.ownerEmail === me || client.backupEmail === me)
}

/** Q772: one plain email per client, listing every open item. The person sends it from Outlook. */
export function chaseEmail(client: ChaseClient, month: string): { subject: string; body: string } {
  const label = monthLabel(month)
  const lines = [
    "Hi,",
    "",
    `For ${client.clientName}'s ${label} month-end, can you please help with the following:`,
    "",
    ...client.items.map((i) => `- ${CHASE_KIND_LABEL[i.kind]}: ${i.text}`),
    "",
    `Invoices go out dated the end of the month, so the sooner these are sorted the better. Approve day is ${approveDueOn(month).slice(8)} ${label}.`,
    "",
    "Thanks",
  ]
  return { subject: `${client.clientName}: ${label} month-end, a few things to sort`, body: lines.join("\n") }
}

