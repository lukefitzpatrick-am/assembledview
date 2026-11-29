/**
 * C-405 (switch `billed_xero_by_client_month`): a media `xero:` row with no MBA
 * takes its client and month's only MBA, inside `billedSentSql`. Scratch
 * database only: set BILLED_MONTHS_IT_DATABASE_URL. TEMP tables in a
 * transaction that rolls back.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { sql, type SQL } from "drizzle-orm"
import { drizzle } from "drizzle-orm/postgres-js"
import postgres from "postgres"

import { billedSentSql } from "../billedSent"

const url = process.env.BILLED_MONTHS_IT_DATABASE_URL?.trim()
const skip = url ? false : "scratch DB only (BILLED_MONTHS_IT_DATABASE_URL)"

class Rollback extends Error {}

const TABLES = sql`
  CREATE TEMP TABLE finance_billing_records (
    invoice_key text, clients_id bigint, billing_type text, mba_number text, client_name text,
    billing_month text, matched_xero_invoice_id text, exported_at timestamptz, billed boolean,
    billed_amount_cents bigint, approved_amount_cents bigint, total numeric
  );
  CREATE TEMP TABLE xero_ar_invoices (xero_invoice_id text, status text);
`

// Client 1 has one MBA (AC001) in 2026-05 and two (AC001, AC002) in 2026-06.
// Client 2's only 2026-05 record (BB001) is sent to accounts but not yet matched.
const ROWS = sql`
  INSERT INTO finance_billing_records VALUES
    ('media:AC001:2026-05', 1, 'media', 'AC001', 'Acme', '2026-05', NULL, NULL, false, NULL, 100, NULL),
    ('media:AC001:2026-06', 1, 'media', 'AC001', 'Acme', '2026-06', NULL, NULL, false, NULL, 100, NULL),
    ('media:ac002:2026-06', 1, 'media', 'ac002', 'Acme', '2026-06', NULL, NULL, false, NULL, 100, NULL),
    ('media:AC001:2026-07', 1, 'media', ' ac001 ', 'Acme', '2026-07', NULL, NULL, false, NULL, 100, NULL),
    ('media:AC001:2026-08', 1, 'media', 'AC001', 'Acme', '2026-08', 'INV-M', NULL, false, NULL, 9000, NULL),
    ('xero:INV-A', 1, 'media', '', 'Acme', '2026-05', NULL, NULL, true, 1000, NULL, NULL),
    ('xero:INV-B', 1, 'media', NULL, 'Acme', '2026-06', NULL, NULL, true, 2000, NULL, NULL),
    ('xero:INV-C', 1, 'media', '', 'Acme', '2026-04', NULL, NULL, true, 3000, NULL, NULL),
    ('xero:INV-D', 0, 'media', '', 'Unknown', '2026-05', NULL, NULL, true, 4000, NULL, NULL),
    ('xero:INV-E', 1, 'retainer', '', 'Acme', '2026-05', NULL, NULL, true, 5000, NULL, NULL),
    ('xero:INV-F', 1, 'media', '', 'Acme', '2026-05', NULL, NULL, true, 6000, NULL, NULL),
    ('xero:INV-G', 1, 'media', '', 'Acme', ' 2026-07', NULL, NULL, true, 7000, NULL, NULL),
    ('xero:INV-M', 1, 'media', '', 'Acme', '2026-05', NULL, NULL, true, 8000, NULL, NULL),
    ('media:BB001:2026-05', 2, 'media', 'BB001', 'Beta', '2026-05', NULL, '2026-05-31', false, NULL, 1500, NULL),
    ('xero:INV-H', 2, 'media', '', 'Beta', '2026-05', NULL, NULL, true, 1100, NULL, NULL);
  INSERT INTO xero_ar_invoices VALUES
    ('INV-A', 'PAID'), ('INV-B', 'PAID'), ('INV-C', 'PAID'), ('INV-D', 'PAID'),
    ('INV-E', 'PAID'), ('INV-F', 'VOIDED'), ('INV-G', 'AUTHORISED'), ('INV-M', 'PAID'), ('INV-H', 'PAID');
`

async function billed(scope: SQL, attributeByClientMonth: boolean) {
  const client = postgres(url!, { max: 1, onnotice: () => undefined })
  const db = drizzle(client)
  let out: Array<[string | null, string, number]> = []
  try {
    await db.transaction(async (tx) => {
      await tx.execute(TABLES)
      await tx.execute(ROWS)
      const rows = (await tx.execute(
        sql`SELECT mba_number, billing_month, cents FROM (${billedSentSql(scope, { attributeByClientMonth })}) b
            WHERE b.cents >= 1000 ORDER BY billing_month, cents`,
      )) as unknown as Array<{ mba_number: string | null; billing_month: string; cents: string | number }>
      out = rows.map((r) => [r.mba_number, r.billing_month, Number(r.cents)])
      throw new Rollback()
    })
  } catch (e) {
    if (!(e instanceof Rollback)) throw e
  } finally {
    await client.end()
  }
  return out
}

const AC001 = sql`lower(btrim(finance_billing_records.mba_number)) = 'ac001'`

test("C-405 on: a no-MBA media invoice counts for its client and month's only MBA", { skip }, async () => {
  assert.deepEqual(await billed(AC001, true), [
    // INV-A: AC001 is client 1's only MBA in 2026-05.
    ["AC001", "2026-05", 1000],
    // INV-G: the months are trimmed and MBAs compared case-blind; the record's spelling is kept.
    ["ac001", "2026-07", 7000],
    // INV-M is matched by AC001's 2026-08 record: the record counts, once, at its own amount.
    ["AC001", "2026-08", 9000],
  ])
})

test("C-405 on: several MBAs, none, no client, not media, matched or voided stay unattributed", { skip }, async () => {
  const all = await billed(sql`true`, true)
  const blank = all.filter(([mba]) => (mba ?? "").trim() === "").map(([, , cents]) => cents)
  // INV-B: two MBAs in 2026-06. INV-C: none in 2026-04. INV-D: no client. INV-E: retainer.
  // INV-M: matched, so left alone; unscoped, its `xero:` row is the invoice (in its record's
  // month) and the record drops out, as before. INV-F: voided, not billed. INV-H: client 2
  // has a sent, unmatched record that month.
  assert.deepEqual(blank, [3000, 1100, 4000, 5000, 2000, 8000])
  // Each invoice still counts once in total.
  assert.equal(all.reduce((s, [, , c]) => s + c, 0), 1000 + 1100 + 1500 + 2000 + 3000 + 4000 + 5000 + 7000 + 8000)
})

test("C-405 off: a no-MBA invoice counts for no MBA, as before", { skip }, async () => {
  assert.deepEqual(await billed(AC001, false), [["AC001", "2026-08", 9000]])
})

test("C-405 on: no attribution while the client has a sent but unmatched record that month", { skip }, async () => {
  // BB001's sent record may be INV-H itself, so INV-H stays with no MBA: BB001 counts once.
  assert.deepEqual(await billed(sql`lower(btrim(finance_billing_records.mba_number)) = 'bb001'`, true), [
    ["BB001", "2026-05", 1500],
  ])
})
