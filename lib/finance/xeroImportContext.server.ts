/**
 * FIN3: what the Xero import file needs from Xero's own history, read from
 * the synced tables (SELECT only). Nothing here is configured by hand: the
 * contact name, account code per item code and tracking options are the ones
 * the accounts team already uses in Xero.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb } from "@/db"
import { loadClientMonthGroupingIds } from "@/lib/finance/billingProfileStore.server"
import { rowsOf } from "@/lib/xero/dbRows"

import type { XeroImportContext } from "./xeroImportCsv"

const LIVE = sql`coalesce(i.raw_json->>'Type', 'ACCREC') = 'ACCREC' AND i.status NOT IN ('DELETED', 'VOIDED')`

export async function loadXeroImportContext(): Promise<XeroImportContext> {
  const db = getDb()
  const [contacts, accounts, tracking, last] = await Promise.all([
    // Linked contact first (xero_contact_links), else the contact on the client's latest invoice.
    db.execute(sql`
      SELECT DISTINCT ON (client_id) client_id, name FROM (
        SELECT l.client_id, c.name, 0 AS rank, l.updated_at AS issued
        FROM xero_contact_links l JOIN xero_contacts c ON c.xero_contact_id = l.xero_contact_key
        UNION ALL
        SELECT m.client_id, c.name, 1, i.issue_date::timestamptz
        FROM xero_ar_invoices i
        JOIN media_plan_masters m ON lower(m.mba_number) = lower(i.mba_number)
        JOIN xero_contacts c ON c.xero_contact_id = i.xero_contact_id
        WHERE ${LIVE} AND m.client_id IS NOT NULL
      ) x
      WHERE client_id IS NOT NULL AND nullif(btrim(name), '') IS NOT NULL
      ORDER BY client_id, rank, issued DESC, name
    `),
    // The account the accounts team used the last time each item code was invoiced (practice changes win).
    db.execute(sql`
      SELECT DISTINCT ON (l->>'ItemCode') l->>'ItemCode' AS item, l->>'AccountCode' AS account
      FROM xero_ar_invoices i, jsonb_array_elements(i.line_items_json) l
      WHERE ${LIVE} AND i.issue_date >= current_date - interval '12 months'
        AND nullif(l->>'ItemCode', '') IS NOT NULL AND nullif(l->>'AccountCode', '') IS NOT NULL
      ORDER BY l->>'ItemCode', i.issue_date DESC, i.invoice_number DESC
    `),
    db.execute(sql`
      SELECT DISTINCT ON (kind, key) kind, key, option FROM (
        SELECT t->>'Name' AS kind,
               CASE WHEN t->>'Name' = 'Client/Campaign' THEN lower(btrim(i.mba_number)) ELSE t->>'Option' END AS key,
               t->>'Option' AS option, i.issue_date
        FROM xero_ar_invoices i, jsonb_array_elements(i.line_items_json) l,
             jsonb_array_elements(coalesce(l->'Tracking', '[]'::jsonb)) t
        WHERE ${LIVE} AND i.issue_date >= current_date - interval '12 months'
          AND t->>'Name' IN ('Client/Campaign', 'Media')
      ) x WHERE nullif(key, '') IS NOT NULL
      ORDER BY kind, key, issue_date DESC
    `),
    db.execute(sql`
      SELECT max(substring(invoice_number FROM '^INV-(\\d+)$')::int) AS n
      FROM xero_ar_invoices WHERE invoice_number ~ '^INV-\\d+$'
    `),
  ])

  const clientMonthGrouping = await loadClientMonthGroupingIds()
  const trackingRows = rowsOf<{ kind: string; key: string; option: string }>(tracking)
  return {
    contactByClientId: new Map(rowsOf<{ client_id: unknown; name: string }>(contacts).map((r) => [Number(r.client_id), r.name])),
    accountByItemCode: new Map(rowsOf<{ item: string; account: string }>(accounts).map((r) => [r.item, r.account])),
    campaignTrackingByMba: new Map(trackingRows.filter((r) => r.kind === "Client/Campaign").map((r) => [r.key, r.option])),
    mediaOptions: new Set(trackingRows.filter((r) => r.kind === "Media").map((r) => r.option)),
    lastInvoiceNumber: Number(rowsOf<{ n: unknown }>(last)[0]?.n ?? 0) || 0,
    clientMonthGrouping,
  }
}
