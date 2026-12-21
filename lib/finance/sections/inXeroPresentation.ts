/**
 * In Xero page presentation (Q876). The check itself lives in
 * `lib/finance/xeroCampaignMonth.ts`; this file only decides sections, their
 * order, client cards and which actions a row offers.
 */

import { INVOICING_CLIENT_GRID_CLASS } from "@/lib/finance/sections/invoicingRowPresentation"
import type { InXeroRow, XeroCheckStatus } from "@/lib/finance/xeroCampaignMonth"

/** Same two-column client grid as invoicing (CB-8b). */
export const IN_XERO_CLIENT_GRID_CLASS = INVOICING_CLIENT_GRID_CLASS

export type InXeroSection = {
  id: string
  title: string
  statuses: readonly XeroCheckStatus[]
  /** Folded by default: small gaps, early or late, and agreeing months (Q874). */
  collapsed: boolean
}

/** What to act on first, agreement last. */
export const IN_XERO_SECTIONS: readonly InXeroSection[] = [
  { id: "differs", title: "Amount differs", statuses: ["differs", "no_av_billing"], collapsed: false },
  { id: "not_in_xero", title: "Not in Xero yet (months that have ended)", statuses: ["not_in_xero"], collapsed: false },
  { id: "no_campaign", title: "In Xero, no campaign", statuses: ["no_campaign"], collapsed: false },
  { id: "early_late", title: "Billed a month early or late", statuses: ["early_late"], collapsed: true },
  { id: "small_gap", title: "Small gaps (under $1,000)", statuses: ["small_gap"], collapsed: true },
  { id: "agrees", title: "Agrees or explained", statuses: ["agrees", "resolved"], collapsed: true },
]

export function rowsInSection(rows: readonly InXeroRow[], section: InXeroSection): InXeroRow[] {
  return rows.filter((r) => section.statuses.includes(r.status))
}

export type InXeroClientCard = { clientKey: string; clientName: string; rows: InXeroRow[] }

/** One card per client, biggest gap first, clients in first-seen order. */
export function groupInXeroRowsByClient(rows: readonly InXeroRow[]): InXeroClientCard[] {
  const cards = new Map<string, InXeroClientCard>()
  for (const row of [...rows].sort((a, b) => Math.abs(b.gapCents) - Math.abs(a.gapCents))) {
    const clientKey = row.clientId != null ? String(row.clientId) : row.clientName.trim().toLowerCase()
    const card = cards.get(clientKey)
    if (card) card.rows.push(row)
    else cards.set(clientKey, { clientKey, clientName: row.clientName, rows: [row] })
  }
  return [...cards.values()]
}

export type InXeroActions = { adopt: boolean; dispute: boolean; explain: boolean; assign: boolean }

/**
 * Adopt and Dispute need one invoice against one record (Q878). Mark explained
 * covers any open month with AV billing. Assign is for invoices that found no
 * AV billing.
 */
export function inXeroActions(row: InXeroRow): InXeroActions {
  const open = row.status !== "agrees" && row.status !== "resolved"
  return {
    adopt: open && row.canAdopt,
    dispute: open && row.canAdopt,
    explain: open && row.recordKeys.length > 0,
    assign: row.status === "no_campaign" || row.status === "no_av_billing",
  }
}
