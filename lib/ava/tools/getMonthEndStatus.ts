/**
 * get_month_end_status (switch `ava_helpers`): what Send to accounts would do
 * for a month, read through `loadAccountsPack` (the S14 choke point, the same
 * read the Send to accounts preview makes) after the same admin check. Answers
 * "is month end ready to send?" and "why is this invoice held?". Read only:
 * never sends, never stores an above-plan reason, never touches Xero.
 */
import { roundMoney2 } from "@/lib/money/cents"
import type { AbovePlanHold } from "@/lib/finance/abovePlan"
import { loadAccountsPack } from "@/lib/finance/loadAccountsPack"
import { previewAccountsPack, type AccountsPackRow, type PackInXero } from "@/lib/finance/sendToAccounts"
import { getMelbourneMonthISO, getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { isFeatureOn } from "@/lib/features/server"

import type { AvaEvidence } from "./evidence"
import { asRecord, asString, jsonContent } from "./helpers"
import type AvaTool from "./types"

const MAX_LIST = 25
const dollars = (cents: number) => Math.round(cents) / 100

export type MonthEndFilter = { mba?: string; client?: string }

function matches(row: { mbaNumber: string; clientName: string }, f: MonthEndFilter): boolean {
  if (f.mba && row.mbaNumber.toLowerCase() !== f.mba) return false
  if (f.client && !row.clientName.toLowerCase().includes(f.client)) return false
  return true
}

export function shapeMonthEndStatus(
  month: string,
  pack: { rows: AccountsPackRow[]; held: AbovePlanHold[]; inXero: PackInXero[] },
  filter: MonthEndFilter,
  holdSwitchOn: boolean,
  now: Date,
  accountsEmailSet = true,
) {
  const rows = pack.rows.filter((r) => matches(r, filter))
  const held = pack.held.filter((h) => matches(h, filter))
  const inXero = pack.inXero.filter((x) => matches(x, filter))
  const preview = previewAccountsPack(month, rows)
  const asAt = getMelbourneTodayISO(now)
  const href = "/finance/invoicing"
  const evidence: AvaEvidence[] = [
    { label: `Ready to send (${preview.monthLabel})`, value: preview.invoiceCount, source: "loadAccountsPack (Send to accounts preview)", asAt, href },
    { label: "Ready total ex GST", value: roundMoney2(preview.totalExGst), source: "previewAccountsPack", asAt, href },
    { label: "Held above plan", value: held.length, source: holdSwitchOn ? "splitAbovePlanHolds (S14)" : "S14 hold is off", asAt, href },
    { label: "Already in Xero", value: inXero.length, source: "leaveOutRowsInXero (C-402)", asAt, href },
  ]
  return {
    month,
    monthLabel: preview.monthLabel,
    ready: {
      invoices: preview.invoiceCount,
      totalExGst: roundMoney2(preview.totalExGst),
      byType: Object.fromEntries(
        Object.entries(preview.totalsByType).map(([type, t]) => [type, { count: t.count, total: roundMoney2(t.total) }]),
      ),
      withBlockers: preview.blockers.slice(0, MAX_LIST).map((r) => ({ mba: r.mbaNumber, client: r.clientName, blockers: r.blockers })),
    },
    holdCheck: holdSwitchOn ? "on" : "off: nothing is held above plan",
    ...(accountsEmailSet ? {} : { sendBlocked: "Send to accounts is not set up on this deployment (no accounts email), so nothing can be sent yet." }),
    held: held.slice(0, MAX_LIST).map((h) => ({
      mba: h.mbaNumber,
      client: h.clientName,
      toBill: dollars(h.toBillCents),
      planThisMonth: dollars(h.planMonthCents),
      billedThisMonth: dollars(h.billedMonthCents),
      planTotal: dollars(h.planTotalCents),
      billedAllMonths: dollars(h.billedTotalCents),
      abovePlan: dollars(h.abovePlanCents),
      why: "Billed plus this invoice is over the plan by more than $1, this month or in total, and no finance reason covers the amount above plan.",
      // The reason text is left out: staff free text on /finance, where write tools are offered (C-372).
      latestReason: h.reason ? { covers: dollars(h.reason.coversCents), by: h.reason.byName, at: h.reason.at } : null,
      fix: "A finance admin records a reason covering the amount on Clients billing, or the plan is changed.",
    })),
    moreHeld: Math.max(0, held.length - MAX_LIST),
    alreadyInXero: inXero.slice(0, MAX_LIST).map((x) => ({ mba: x.mbaNumber, client: x.clientName, xeroInvoice: x.xeroInvoiceNumber })),
    evidence,
  }
}

export const getMonthEndStatusTool: AvaTool = {
  definition: {
    name: "get_month_end_status",
    description:
      "Month end, read only: what Send to accounts would send for a month (count and total ex GST by type, rows with blockers), which media invoices are held above plan and why (plan, billed, amount above plan, how much the latest reason covers and who gave it; the reason text itself is on Clients billing), and which are already in Xero. Filter by MBA or client to answer \"why is this invoice held?\". Never sends, never records a reason.",
    input_schema: {
      type: "object",
      properties: {
        month: { type: "string", description: "Billing month YYYY-MM. Default: this month in Melbourne." },
        mba: { type: "string", description: "Only this plan." },
        client: { type: "string", description: "Only clients whose name contains this." },
      },
      required: [],
      additionalProperties: false,
    },
  },
  async execute(input, context) {
    // Same check as the Send to accounts route (requireFinanceAdmin is admin).
    if (!context.roles.includes("admin")) return { content: "Month end is for finance admins only.", isError: true }
    const args = asRecord(input)
    const month = asString(args.month)?.trim() || getMelbourneMonthISO()
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { content: "Give the month as YYYY-MM.", isError: true }
    try {
      const [loaded, holdSwitchOn] = await Promise.all([loadAccountsPack(month), isFeatureOn("billing_above_plan_hold")])
      if ("ok" in loaded) return { content: `Month end could not load: ${loaded.error}`, isError: true }
      const filter = { mba: asString(args.mba)?.trim().toLowerCase(), client: asString(args.client)?.trim().toLowerCase() }
      const accountsEmailSet = Boolean(process.env.ACCOUNTS_NOTIFY_EMAIL?.trim())
      return { content: jsonContent(shapeMonthEndStatus(month, loaded, filter, holdSwitchOn, new Date(), accountsEmailSet)) }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      return { content: `Failed to load month end: ${message}`, isError: true }
    }
  },
}
