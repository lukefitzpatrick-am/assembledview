/**
 * Codex work view (billing option A, switch `codex_work_views`, admins only):
 * for one MBA, sent invoices so far (`billedSentSql`, C-399) against what the
 * published plan bills in total (`planBillingTotalCents`). The published plan
 * is `media_plan_masters.published_version_id`, never the highest version.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb } from "@/db"
import { readPlanMasterByMba, readPlanVersionsByMba } from "@/lib/data/readMediaPlans"
import { invoicedOfPlan, planBillingTotalCents, type MbaInvoicedView } from "@/lib/finance/abovePlan"
import { billedSentSql } from "@/lib/finance/billedSent"
import { rowsOf } from "@/lib/xero/dbRows"

/** Null for an unknown MBA. */
export async function readMbaInvoiced(mbaNumber: string, opts: { attributeByClientMonth?: boolean } = {}): Promise<MbaInvoicedView | null> {
  const master = await readPlanMasterByMba(mbaNumber)
  if (!master) return null
  const mba = String(master.mba_number ?? mbaNumber).trim()
  const publishedId = Number(master.published_version_id)
  if (master.published_version_id == null || !Number.isFinite(publishedId)) return { mba_number: mba, published: false }
  const version = (await readPlanVersionsByMba(mba)).find((v) => Number(v.id) === publishedId)
  if (!version) return { mba_number: mba, published: false }
  const key = mba.toLowerCase()
  const rows = rowsOf<{ cents: string | number | null }>(
    await getDb().execute(sql`
      SELECT sum(b.cents) AS cents
      FROM (${billedSentSql(sql`lower(btrim(finance_billing_records.mba_number)) = ${key}`, { attributeByClientMonth: opts.attributeByClientMonth })}) b`),
  )
  const invoicedCents = Number(rows[0]?.cents ?? 0) || 0
  return { mba_number: mba, published: true, ...invoicedOfPlan(invoicedCents, planBillingTotalCents(version)) }
}
