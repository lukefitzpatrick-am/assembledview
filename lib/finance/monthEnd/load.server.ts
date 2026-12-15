/**
 * Month-end and reconciliation page loader (FIN2). SELECTs only, except
 * insertSignoff, the one write (finance_reconciliation_signoffs, 0164).
 * The reconciliation is the true-up report from the financial year start
 * (never before July 2026) to the chosen month.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb } from "@/db"
import { isMarkerApplied } from "@/lib/db/markers"
import { financialYearStart } from "@/lib/finance/trueUp/compute"
import { loadTrueUp } from "@/lib/finance/trueUp/load"
import { rowsOf } from "@/lib/xero/dbRows"

import {
  buildMonthEndView,
  MONTH_END_FIRST_MONTH,
  type MonthEndBilling,
  type MonthEndPack,
  type MonthEndSignoff,
  type MonthEndView,
  type SignoffRole,
} from "./model"

export const SIGNOFFS_MARKER = "0164_finance_reconciliation_signoffs"
const AP_MATCHES_MARKER = "0107_ap_bill_line_matches"

const n = (v: unknown) => Number(v ?? 0) || 0

export async function loadMonthEnd(args: { month: string; viewerEmail: string | null }): Promise<MonthEndView & { signoffsReady: boolean }> {
  const db = getDb()
  const { month } = args
  const fy = financialYearStart(month)
  const fromMonth = fy < MONTH_END_FIRST_MONTH ? MONTH_END_FIRST_MONTH : fy
  const [signoffsReady, apReady] = await Promise.all([isMarkerApplied(SIGNOFFS_MARKER), isMarkerApplied(AP_MATCHES_MARKER)])

  const [report, owners, po, flags, billing, packs, supplier, signoffs] = await Promise.all([
    loadTrueUp({ asOfMonth: month, fromMonth }),
    db.execute(sql`
      SELECT c.id AS client_id, c.mp_client_name AS client_name, t.name AS owner_name, lower(t.email) AS owner_email
      FROM clients c
      LEFT JOIN client_finance_owners o ON o.client_id = c.id
      LEFT JOIN team_members t ON t.id = o.team_member_id
    `),
    db.execute(sql`
      SELECT v.id, (nullif(btrim(v.po_number), '') IS NOT NULL) AS has_po
      FROM media_plan_masters m JOIN media_plan_versions v ON v.id = m.published_version_id
    `),
    db.execute(sql`SELECT client_id, count(*) AS n FROM data_quality_items WHERE status = 'open' AND client_id IS NOT NULL GROUP BY client_id`),
    db.execute(sql`
      SELECT clients_id,
             count(*) AS total,
             count(approved_at) AS approved,
             count(exported_at) AS sent,
             count(matched_xero_invoice_id) AS in_xero
      FROM finance_billing_records
      WHERE left(billing_month, 7) = ${month} AND clients_id IS NOT NULL
      GROUP BY clients_id
    `),
    db.execute(sql`
      SELECT status, sent_at::text AS sent_at FROM billing_partner_packs
      WHERE billing_month = ${`${month}-01`}::date
      ORDER BY (status = 'sent') DESC, created_at DESC LIMIT 1
    `),
    apReady
      ? db.execute(sql`
          SELECT lower(btrim(mba_number)) AS mba, sum(amount_cents) AS cents
          FROM ap_bill_line_matches WHERE month >= ${`${fromMonth}-01`}::date AND month <= ${`${month}-01`}::date
          GROUP BY 1
        `)
      : Promise.resolve([]),
    signoffsReady
      ? db.execute(sql`
          SELECT client_id, to_char(through_month, 'YYYY-MM') AS through_month, role, signed_by_email, signed_by_name, signed_at::text AS signed_at
          FROM finance_reconciliation_signoffs WHERE through_month = ${`${month}-01`}::date
        `)
      : Promise.resolve([]),
  ])

  type OwnerSql = { client_id: unknown; client_name: string | null; owner_name: string | null; owner_email: string | null }
  const ownerRows = rowsOf<OwnerSql>(owners)
  const pack = rowsOf<{ status: string; sent_at: string | null }>(packs)[0]
  return {
    signoffsReady,
    ...buildMonthEndView({
      month,
      report,
      owners: ownerRows.map((r) => ({ clientId: n(r.client_id), ownerName: r.owner_name, ownerEmail: r.owner_email })),
      clientNames: new Map(ownerRows.map((r) => [n(r.client_id), String(r.client_name ?? "")])),
      versionHasPo: new Map(rowsOf<{ id: unknown; has_po: boolean }>(po).map((r) => [n(r.id), r.has_po === true])),
      openFlags: new Map(rowsOf<{ client_id: unknown; n: unknown }>(flags).map((r) => [n(r.client_id), n(r.n)])),
      billing: new Map(
        rowsOf<{ clients_id: unknown; total: unknown; approved: unknown; sent: unknown; in_xero: unknown }>(billing).map((r) => [
          n(r.clients_id),
          { total: n(r.total), approved: n(r.approved), sent: n(r.sent), inXero: n(r.in_xero) } satisfies MonthEndBilling,
        ]),
      ),
      supplierCents: new Map(rowsOf<{ mba: string; cents: unknown }>(supplier).map((r) => [r.mba, n(r.cents)])),
      signoffs: rowsOf<{ client_id: unknown; through_month: string; role: SignoffRole; signed_by_email: string; signed_by_name: string | null; signed_at: string }>(
        signoffs,
      ).map<MonthEndSignoff>((r) => ({
        clientId: n(r.client_id),
        throughMonth: r.through_month,
        role: r.role,
        signedByEmail: r.signed_by_email,
        signedByName: r.signed_by_name,
        signedAt: r.signed_at,
      })),
      pack: pack ? ({ status: pack.status === "sent" ? "sent" : "draft", sentAt: pack.sent_at } satisfies NonNullable<MonthEndPack>) : null,
      accountsEmailSet: Boolean(process.env.ACCOUNTS_NOTIFY_EMAIL?.trim()),
      viewerEmail: args.viewerEmail,
    }),
  }
}

/** Insert-only: the table refuses edits and deletes (0164 trigger) and a second sign-off for the same role (unique). */
export async function insertSignoff(args: {
  clientId: number
  month: string
  fromMonth: string
  role: SignoffRole
  signerEmail: string
  signerName: string | null
  bookedCents: number
  billedCents: number
}): Promise<void> {
  await getDb().execute(sql`
    INSERT INTO finance_reconciliation_signoffs
      (client_id, from_month, through_month, role, signed_by_email, signed_by_name, booked_cents, billed_cents)
    VALUES (${args.clientId}, ${`${args.fromMonth}-01`}::date, ${`${args.month}-01`}::date, ${args.role},
            ${args.signerEmail.trim().toLowerCase()}, ${args.signerName}, ${args.bookedCents}, ${args.billedCents})
  `)
}
