-- C-405 part (1): sizing SELECT for Luke (read only), before turning on
-- billed_xero_by_client_month. Supabase project slpdibnxtpdlttbbczvg. Run in
-- the SQL Editor.
--
-- The rule (lib/finance/billedSent.ts, ATTRIBUTED_RECORDS_CTE): a media
-- `xero:` row with no MBA number, a client (clients_id above 0) and a billing
-- month takes an MBA when exactly one MBA of that client has a
-- finance_billing_records row in that billing month. A `xero:` row an app
-- record is matched to is left alone (the record carries its MBA).
-- Voided and deleted invoices are not billed, so they are left out here.
--
-- outcome
--   attributed     exactly one MBA: counts for that MBA with the switch on
--   several MBAs   two or more: stays with no MBA
--   no MBA         the client has no MBA billing that month: stays
--   no client      clients_id 0 or empty: stays
--   matched        an app record is matched to it: stays (already counted there)
-- Compare with the C-405 row (24 Nov 2026): 235 rows, $4,456,048.25; FY27
-- (2026-07 on) 15 rows, $285,994.91.

WITH target AS (
  SELECT f.invoice_key, f.clients_id, btrim(f.billing_month) AS billing_month,
    coalesce(f.billed_amount_cents, f.approved_amount_cents, round(f.total * 100)::bigint) AS cents,
    EXISTS (
      SELECT 1 FROM finance_billing_records a
      WHERE lower(btrim(a.invoice_key)) NOT LIKE 'xero:%'
        AND 'xero:' || lower(btrim(a.matched_xero_invoice_id)) = lower(btrim(f.invoice_key))
    ) AS matched,
    (
      SELECT count(DISTINCT lower(btrim(c.mba_number))) FROM finance_billing_records c
      WHERE c.clients_id = f.clients_id
        AND btrim(c.billing_month) = btrim(f.billing_month)
        AND btrim(coalesce(c.mba_number, '')) <> ''
    ) AS mbas
  FROM finance_billing_records f
  LEFT JOIN xero_ar_invoices x ON x.xero_invoice_id = substr(f.invoice_key, 6)
  WHERE lower(btrim(f.invoice_key)) LIKE 'xero:%'
    AND btrim(coalesce(f.mba_number, '')) = ''
    AND lower(btrim(coalesce(f.billing_type, ''))) = 'media'
    AND btrim(coalesce(f.billing_month, '')) <> ''
    AND upper(btrim(coalesce(x.status, ''))) NOT IN ('VOIDED', 'DELETED')
),
sized AS (
  SELECT *,
    CASE
      WHEN coalesce(clients_id, 0) <= 0 THEN 'no client'
      WHEN matched THEN 'matched'
      WHEN mbas = 1 THEN 'attributed'
      WHEN mbas = 0 THEN 'no MBA'
      ELSE 'several MBAs'
    END AS outcome
  FROM target
)
SELECT outcome,
  count(*) AS rows_all, round(sum(cents) / 100.0, 2) AS dollars_all,
  count(*) FILTER (WHERE billing_month >= '2026-07') AS rows_fy27,
  round(coalesce(sum(cents) FILTER (WHERE billing_month >= '2026-07'), 0) / 100.0, 2) AS dollars_fy27
FROM sized
GROUP BY outcome
ORDER BY outcome;
