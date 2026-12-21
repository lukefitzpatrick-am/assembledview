/**
 * UX1 (usability review D2 A, D3 A; switch `xero_differs_digest`): on Monday
 * each client's finance owner gets one email listing their clients' Xero
 * invoices that differ from what the app expected (the nightly matcher's open
 * `differs`, nobody adopted or disputed them) and recent Xero invoices that no
 * app billing record matched. The ops list (Luke) gets every row, owned or not.
 * One send per week: the first run claims the Monday in report_digest_sends.
 * Read only: nothing in finance or Xero changes.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb } from "@/db"
import { reportDigestSends } from "@/db/schema"
import { addDaysISO } from "@/lib/dates/civil"
import { melbourneParts } from "@/lib/dates/melbourne"
import { getOpsEmailRecipients, sendHtmlEmail } from "@/lib/email/sendHtmlEmail"
import { resolveInvoiceClients } from "@/lib/finance/invoices/resolveInvoiceClient"
import { arNotCreditNoteSql } from "@/lib/xero/creditNotes"
import { rowsOf } from "@/lib/xero/dbRows"
import { coerceDollars, dollarsToCents } from "@/lib/xero/money"

import { buildXeroDiffersEmails, type DiffersRow, type UnlinkedRow, type XeroDiffersEmail } from "./xeroDiffersDigestEmail"

const KIND = "xero_differs_digest"
/** The first Monday the email may go (Luke, 30 Nov 2026); earlier Mondays skip. */
const FIRST_SEND_MONDAY = "2026-12-07"
/**
 * Q877 (Luke, 21 Dec 2026): paused until the campaign-and-month check ships. The
 * invoice-by-invoice pairing compared most lines against the wrong month, so the
 * email listed matching faults as keying errors. The fix that ships the new check
 * sets this back to false.
 */
const PAUSED = true
/** Unlinked invoices issued in the last 60 days; older ones are history, not a keying check. */
const UNLINKED_DAYS = 60

type RecordSql = {
  xero_invoice_id: string
  invoice_number: string | null
  issue_date: string | null
  sub_total: unknown
  clients_id: number | string | null
  mba_number: string | null
  approved_amount_cents: number | string | null
  total: unknown
  billed_amount_cents: number | string | null
}

type UnlinkedSql = {
  xero_invoice_id: string
  invoice_number: string | null
  issue_date: string | null
  sub_total: unknown
  mba_number: string | null
  xero_contact_id: string | null
  contact_name: string | null
}

function intOrNull(value: unknown): number | null {
  const n = Number(value)
  return value != null && value !== "" && Number.isFinite(n) ? Math.round(n) : null
}

type XeroDiffersData = { differs: DiffersRow[]; unlinked: UnlinkedRow[] }

async function loadXeroDiffersData(todayYmd: string): Promise<XeroDiffersData> {
  const db = getDb()
  const [recordRows, unlinkedRows, ownerRows, clientRows] = await Promise.all([
    db.execute(sql`
      SELECT r.matched_xero_invoice_id AS xero_invoice_id, i.invoice_number, i.issue_date::text AS issue_date,
             i.sub_total, r.clients_id, r.mba_number, r.approved_amount_cents, r.total, r.billed_amount_cents
      FROM finance_billing_records r
      JOIN xero_ar_invoices i ON i.xero_invoice_id = r.matched_xero_invoice_id
      WHERE r.xero_match_resolution = 'differs'
        AND r.invoice_key NOT LIKE 'xero:%'
        AND upper(btrim(i.status)) IN ('DRAFT', 'SUBMITTED', 'AUTHORISED', 'PAID')
    `),
    db.execute(sql`
      SELECT i.xero_invoice_id, i.invoice_number, i.issue_date::text AS issue_date, i.sub_total,
             i.mba_number, i.xero_contact_id, c.name AS contact_name
      FROM xero_ar_invoices i
      LEFT JOIN xero_contacts c ON c.xero_contact_id = i.xero_contact_id
      WHERE upper(btrim(i.status)) IN ('DRAFT', 'SUBMITTED', 'AUTHORISED', 'PAID')
        AND ${sql.raw(arNotCreditNoteSql("i"))}
        AND i.issue_date >= ${addDaysISO(todayYmd, -UNLINKED_DAYS)}::date
        AND coalesce(i.sub_total, 0) > 0
        AND NOT EXISTS (
          SELECT 1 FROM finance_billing_records r
          WHERE r.matched_xero_invoice_id = i.xero_invoice_id AND r.invoice_key NOT LIKE 'xero:%'
        )
    `),
    db.execute(sql`
      SELECT f.client_id, lower(t.email) AS email
      FROM client_finance_owners f
      JOIN team_members t ON t.id = f.team_member_id AND t.active
    `),
    db.execute(sql`SELECT id, mp_client_name FROM clients`),
  ])

  const owners = new Map(
    rowsOf<{ client_id: number | string; email: string | null }>(ownerRows).map((r) => [Number(r.client_id), r.email]),
  )
  const names = new Map(
    rowsOf<{ id: number | string; mp_client_name: string | null }>(clientRows).map((r) => [Number(r.id), r.mp_client_name]),
  )
  const who = (clientId: number | null) => ({
    clientId,
    clientName: clientId == null ? null : names.get(clientId) ?? null,
    ownerEmail: clientId == null ? null : owners.get(clientId) ?? null,
  })

  const differs = rowsOf<RecordSql>(recordRows).map((r) => ({
    xeroInvoiceId: r.xero_invoice_id,
    invoiceNumber: r.invoice_number,
    issueDate: r.issue_date?.slice(0, 10) ?? null,
    xeroCents: dollarsToCents(coerceDollars(r.sub_total)),
    mbaNumber: r.mba_number,
    approvedAmountCents: intOrNull(r.approved_amount_cents),
    scheduleMonthCents: r.total == null ? null : dollarsToCents(coerceDollars(r.total)),
    legacyBilledCents: intOrNull(r.billed_amount_cents),
    ...who(intOrNull(r.clients_id)),
  }))

  const unlinkedSource = rowsOf<UnlinkedSql>(unlinkedRows)
  const resolved = await resolveInvoiceClients(
    unlinkedSource.map((r) => ({ contactName: r.contact_name, xeroContactId: r.xero_contact_id, mbaNumber: r.mba_number })),
    // Strict: a loose name match must not send one client's invoice to another client's owner; ops still sees every row.
    { mode: "strict" },
  )
  const unlinked = unlinkedSource.map((r, i) => ({
    xeroInvoiceId: r.xero_invoice_id,
    invoiceNumber: r.invoice_number,
    issueDate: r.issue_date?.slice(0, 10) ?? null,
    xeroCents: dollarsToCents(coerceDollars(r.sub_total)),
    mbaNumber: r.mba_number,
    contactName: r.contact_name,
    ...who(resolved[i]?.clientId ?? null),
  }))

  return { differs, unlinked }
}

type Io = {
  paused?: boolean
  now?: Date
  load?: (todayYmd: string) => Promise<XeroDiffersData>
  opsRecipients?: string[]
  baseUrl?: string
  claimWeek?: (monday: string, recipients: string[]) => Promise<boolean>
  send?: (email: XeroDiffersEmail) => Promise<void>
}

export type XeroDiffersRunResult =
  | { skipped: "paused" | "not Monday" | "before first send" | "nothing to report" | "already sent" }
  | { sent: number; failed: number }

export async function runXeroDiffersDigest(io: Io = {}): Promise<XeroDiffersRunResult> {
  if (io.paused ?? PAUSED) return { skipped: "paused" }
  const parts = melbourneParts(io.now ?? new Date())
  if (parts.weekday !== 1) return { skipped: "not Monday" }
  if (parts.ymd < FIRST_SEND_MONDAY) return { skipped: "before first send" }
  const data = await (io.load ?? loadXeroDiffersData)(parts.ymd)
  const emails = buildXeroDiffersEmails({
    ...data,
    opsRecipients: io.opsRecipients ?? getOpsEmailRecipients(),
    baseUrl: io.baseUrl ?? process.env.APP_BASE_URL ?? "",
  })
  if (emails.length === 0) return { skipped: "nothing to report" }
  if (!(await (io.claimWeek ?? claimWeek)(parts.ymd, emails.map((e) => e.to)))) return { skipped: "already sent" }
  const send = io.send ?? ((e: XeroDiffersEmail) => sendHtmlEmail({ to: e.to, subject: e.subject, html: e.html, text: e.text }))
  let sent = 0
  let failed = 0
  for (const email of emails) {
    try {
      await send(email)
      sent += 1
    } catch (err) {
      failed += 1
      console.error("[xero-differs-digest] email failed", { to: email.to, err })
    }
  }
  if (sent === 0) console.error("[xero-differs-digest] every email failed; this week is claimed and will not retry", { failed })
  return { sent, failed }
}

async function claimWeek(monday: string, recipients: string[]): Promise<boolean> {
  const rows = await getDb()
    .insert(reportDigestSends)
    .values({ kind: KIND, periodStart: monday, recipients, runCount: recipients.length })
    .onConflictDoNothing()
    .returning({ kind: reportDigestSends.kind })
  return rows.length > 0
}
