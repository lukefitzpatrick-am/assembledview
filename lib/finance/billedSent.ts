import { sql, type SQL } from "drizzle-orm"

import { RECORD_XERO_STATUS_SQL } from "@/lib/finance/revisions/loadRevisionContext"

/**
 * C-405 (switch `billed_xero_by_client_month`): a media `xero:` row with no MBA
 * number takes the MBA of its client and billing month when exactly one MBA of
 * that client (`clients_id`) has a billing record in that month. None or
 * several: it stays with no MBA. A `xero:` row an app record matches is left
 * alone: the app record already carries its MBA, so it never counts twice.
 * Nor is a row attributed while that client has a record in that month that
 * is sent or billed but not yet matched: that record already counts as billed
 * and may be this very invoice, so attributing could count it twice.
 * The CTE shadows `finance_billing_records` for the rest of the query, so a
 * caller's scope on `mba_number` sees the attributed MBA. Inside it the name
 * is still the table (a non-recursive CTE cannot see itself). It carries only
 * the columns below; a scope on another column fails loudly.
 */
const ATTRIBUTED_RECORDS_CTE = sql`finance_billing_records AS (
    SELECT f.invoice_key, f.clients_id, f.client_name, f.billing_type, f.billing_month,
      f.matched_xero_invoice_id, f.exported_at, f.billed,
      f.billed_amount_cents, f.approved_amount_cents, f.total,
      CASE WHEN lower(btrim(f.invoice_key)) LIKE 'xero:%'
        AND btrim(coalesce(f.mba_number, '')) = ''
        AND coalesce(f.clients_id, 0) > 0
        AND lower(btrim(coalesce(f.billing_type, ''))) = 'media'
        AND btrim(coalesce(f.billing_month, '')) <> ''
        AND NOT EXISTS (
          SELECT 1 FROM finance_billing_records a
          WHERE lower(btrim(a.invoice_key)) NOT LIKE 'xero:%'
            AND 'xero:' || lower(btrim(a.matched_xero_invoice_id)) = lower(btrim(f.invoice_key))
        )
        AND NOT EXISTS (
          SELECT 1 FROM finance_billing_records u
          WHERE lower(btrim(u.invoice_key)) NOT LIKE 'xero:%'
            AND u.clients_id = f.clients_id
            AND btrim(u.billing_month) = btrim(f.billing_month)
            AND btrim(coalesce(u.matched_xero_invoice_id, '')) = ''
            AND (u.exported_at IS NOT NULL OR u.billed IS TRUE)
        )
      THEN coalesce((
        SELECT min(btrim(c.mba_number)) FROM finance_billing_records c
        WHERE c.clients_id = f.clients_id
          AND btrim(c.billing_month) = btrim(f.billing_month)
          AND btrim(coalesce(c.mba_number, '')) <> ''
        HAVING count(DISTINCT lower(btrim(c.mba_number))) = 1
      ), f.mba_number)
      ELSE f.mba_number END AS mba_number
    FROM finance_billing_records f
  ),
  `

export type BilledSentOptions = {
  /** C-405, switch `billed_xero_by_client_month`. Off: as before. */
  attributeByClientMonth?: boolean
}

/**
 * C-399 "billed means sent", in SQL: one row per billed invoice in `scope` (a
 * condition on unaliased `finance_billing_records`). A `xero:` row is the
 * invoice. An app record counts once sent to accounts, matched to Xero or
 * billed, and not when its matched invoice has a `xero:` row in the same scope,
 * so each invoice counts once. A voided or deleted Xero invoice is not billed.
 * A `xero:` row that an app record in scope matches counts in that record's
 * billing month (the earliest, if several); an unmatched one in its issue month.
 * Callers filter months on the output, not in `scope`.
 * With `attributeByClientMonth`, a media `xero:` row with no MBA number is
 * first given its client and month's only MBA (C-405, above).
 * Columns: `mba_number`, `billing_month` (trimmed), `cents` (billed amount,
 * else approved, else the stored total). Ava's finance summary and the S14
 * above-plan hold read it.
 */
export function billedSentSql(scope: SQL, opts: BilledSentOptions = {}): SQL {
  return sql`WITH ${opts.attributeByClientMonth ? ATTRIBUTED_RECORDS_CTE : sql``}scoped AS (
    SELECT invoice_key, mba_number, billing_month, matched_xero_invoice_id, exported_at, billed,
      coalesce(billed_amount_cents, approved_amount_cents, round(total * 100)::bigint) AS cents,
      ${RECORD_XERO_STATUS_SQL} AS xero_status
    FROM finance_billing_records
    WHERE ${scope}
  )
  SELECT s.mba_number,
    CASE WHEN lower(btrim(s.invoice_key)) LIKE 'xero:%' THEN coalesce((
      SELECT min(btrim(a.billing_month)) FROM scoped a
      WHERE lower(btrim(a.invoice_key)) NOT LIKE 'xero:%'
        AND btrim(coalesce(a.billing_month, '')) <> ''
        AND 'xero:' || lower(btrim(a.matched_xero_invoice_id)) = lower(btrim(s.invoice_key))
    ), btrim(s.billing_month)) ELSE btrim(s.billing_month) END AS billing_month,
    s.cents
  FROM scoped s
  WHERE btrim(coalesce(s.billing_month, '')) <> ''
    AND upper(btrim(coalesce(s.xero_status, ''))) NOT IN ('VOIDED', 'DELETED')
    AND (
      lower(btrim(s.invoice_key)) LIKE 'xero:%'
      OR (
        (s.exported_at IS NOT NULL OR btrim(coalesce(s.matched_xero_invoice_id, '')) <> '' OR s.billed IS TRUE)
        AND NOT EXISTS (
          SELECT 1 FROM scoped x
          WHERE lower(btrim(x.invoice_key)) = 'xero:' || lower(btrim(s.matched_xero_invoice_id))
        )
      )
    )`
}
