/**
 * Codex phase 4 one search (switch codex_search_all): clients, MBAs and
 * plans by number and name, billing records (the route passes admins only)
 * (SharePoint files are lib/codex/searchFiles.ts).
 * Clients and plans are what every staff member already sees in the app.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { db, type Db } from "@/db"
import { executeRows } from "@/lib/codex/estimatedMinutesColumn"
import {
  billingHitHref,
  clientHitHref,
  codexSearchLikePattern,
  planHitHref,
  takeSearchGroup,
  type CodexSearchGroup,
  type CodexSearchLinkHit,
} from "@/lib/codex/search"

const text = (v: unknown) => (v == null ? "" : String(v).trim())
const join = (...parts: unknown[]) => parts.map(text).filter(Boolean).join(" · ") || null

export async function searchClients(q: string, limit: number, database: Db = db): Promise<CodexSearchGroup<CodexSearchLinkHit>> {
  const p = codexSearchLikePattern(q)
  const rows = executeRows(
    await database.execute(sql`
      SELECT id, mp_client_name, mbaidentifier FROM public.clients
       WHERE mp_client_name ILIKE ${p} OR mbaidentifier ILIKE ${p} OR legalbusinessname ILIKE ${p}
       ORDER BY (mp_client_name ILIKE ${p}) DESC, mp_client_name, id
       LIMIT ${limit + 1}`),
  )
  return takeSearchGroup(
    rows.map((r) => ({ id: String(r.id), title: text(r.mp_client_name) || `Client ${r.id}`, snippet: join(r.mbaidentifier), href: clientHitHref(Number(r.id)) })),
    limit,
  )
}

export async function searchPlans(q: string, limit: number, database: Db = db): Promise<CodexSearchGroup<CodexSearchLinkHit>> {
  const p = codexSearchLikePattern(q)
  const rows = executeRows(
    await database.execute(sql`
      SELECT mba_number, campaign_name, mp_client_name, campaign_status FROM public.media_plan_masters
       WHERE mba_number ILIKE ${p} OR campaign_name ILIKE ${p} OR mp_client_name ILIKE ${p}
       ORDER BY (mba_number ILIKE ${p}) DESC, created_at DESC, id DESC
       LIMIT ${limit + 1}`),
  )
  return takeSearchGroup(
    rows.map((r) => ({
      id: text(r.mba_number),
      title: join(r.mba_number, r.campaign_name) ?? text(r.mba_number),
      snippet: join(r.mp_client_name, r.campaign_status),
      href: planHitHref(text(r.mba_number)),
    })),
    limit,
  )
}

/** Admins only: the route checks the role before calling. */
export async function searchBillingRecords(q: string, limit: number, database: Db = db): Promise<CodexSearchGroup<CodexSearchLinkHit>> {
  const p = codexSearchLikePattern(q)
  const rows = executeRows(
    await database.execute(sql`
      SELECT id, clients_id, client_name, mba_number, campaign_name, billing_month, invoice_key, po_number, status
        FROM public.finance_billing_records
       WHERE mba_number ILIKE ${p} OR campaign_name ILIKE ${p} OR client_name ILIKE ${p}
          OR invoice_key ILIKE ${p} OR po_number ILIKE ${p}
       ORDER BY billing_month DESC NULLS LAST, id DESC
       LIMIT ${limit + 1}`),
  )
  return takeSearchGroup(
    rows.map((r) => ({
      id: String(r.id),
      title: join(r.mba_number, r.campaign_name, r.billing_month) ?? `Billing record ${r.id}`,
      snippet: join(r.client_name, r.invoice_key, r.po_number && `PO ${text(r.po_number)}`, r.status),
      href: billingHitHref(r.clients_id == null ? null : Number(r.clients_id), r.billing_month == null ? null : text(r.billing_month)),
    })),
    limit,
  )
}
