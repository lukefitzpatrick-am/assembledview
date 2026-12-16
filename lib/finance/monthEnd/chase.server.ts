/**
 * FIN5 loader for the month-end "To chase" card. SELECTs only. Gathers the
 * facts `buildChaseList` needs: FIN4 PO flags and missing client details,
 * started-but-Planned flags, invoices not yet approved, above-plan holds and
 * last month's owner sign-off, plus who the chaser email goes to.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb } from "@/db"
import { addMonthsISO } from "@/lib/dates/civil"
import { isMarkerApplied } from "@/lib/db/markers"
import type { DataQualityRuleKey } from "@/lib/dataQuality/rules"
import { poFlagByClient } from "@/lib/finance/financeOwners"
import { readFinanceOwners } from "@/lib/finance/financeOwnersStore"
import { loadAccountsPack } from "@/lib/finance/loadAccountsPack"
import { rowsOf } from "@/lib/xero/dbRows"

import { approveDueOn, buildChaseList, isMine, type ChaseInput, type ChaseView } from "./chase"
import { SIGNOFFS_MARKER } from "./load.server"
import { MONTH_END_FIRST_MONTH } from "./model"

const n = (v: unknown) => Number(v ?? 0) || 0
const lower = (v: string | null | undefined) => (v ?? "").trim().toLowerCase() || null

const STARTED_PLANNED_RULE: DataQualityRuleKey = "status.started_still_planned"

export async function loadChaseList(args: { month: string; todayIso: string; viewerEmail?: string | null }): Promise<ChaseView> {
  const db = getDb()
  const { month, todayIso } = args
  const approveDue = todayIso >= approveDueOn(month)
  const lastMonth = addMonthsISO(month, -1)
  const [owners, signoffsReady] = await Promise.all([readFinanceOwners(), isMarkerApplied(SIGNOFFS_MARKER)])
  if (!owners.ready) return { month, clients: [], abovePlanFailed: false }

  const [billed, flagged, notApproved, notSigned] = await Promise.all([
    db.execute(sql`
      SELECT DISTINCT clients_id, lower(btrim(mba_number)) AS mba
      FROM finance_billing_records
      WHERE left(billing_month, 7) = ${month} AND clients_id IS NOT NULL
    `),
    db.execute(sql`
      SELECT DISTINCT d.client_id, d.mba_number, m.campaign_name
      FROM data_quality_items d
      LEFT JOIN media_plan_masters m ON lower(m.mba_number) = lower(d.mba_number)
      WHERE d.status = 'open' AND d.rule_key = ${STARTED_PLANNED_RULE}
        AND d.client_id IS NOT NULL AND d.mba_number IS NOT NULL
    `),
    // Saved records only, the same count the Month-end steps show.
    approveDue
      ? db.execute(sql`
          SELECT clients_id, coalesce(btrim(mba_number), '') AS mba, campaign_name, total
          FROM finance_billing_records
          WHERE left(billing_month, 7) = ${month} AND clients_id IS NOT NULL
            AND approved_at IS NULL AND exported_at IS NULL AND coalesce(total, 0) <> 0
            -- Rows read in from Xero, matched to a Xero invoice or billed the old way are already issued.
            AND coalesce(invoice_key, '') NOT LIKE 'xero:%' AND matched_xero_invoice_id IS NULL
            AND coalesce(billed, false) = false
          ORDER BY 2
        `)
      : Promise.resolve([]),
    // A client with no plan is never reconciled (FIN2), so only plan billing counts here.
    signoffsReady && lastMonth >= MONTH_END_FIRST_MONTH
      ? db.execute(sql`
          SELECT DISTINCT r.clients_id
          FROM finance_billing_records r
          WHERE left(r.billing_month, 7) = ${lastMonth} AND r.clients_id IS NOT NULL
            AND nullif(btrim(r.mba_number), '') IS NOT NULL
            AND NOT EXISTS (
              SELECT 1 FROM finance_reconciliation_signoffs s
              WHERE s.client_id = r.clients_id AND s.through_month = ${`${lastMonth}-01`}::date AND s.role = 'owner'
            )
        `)
      : Promise.resolve([]),
  ])

  let abovePlan: ChaseInput["abovePlan"] = []
  let abovePlanFailed = false
  if (approveDue) {
    try {
      const pack = await loadAccountsPack(month)
      if ("ok" in pack) throw new Error(pack.error)
      const ids = pack.held.map((h) => h.persistedId).filter((id) => Number.isFinite(id))
      const clientOf = new Map(
        ids.length
          ? rowsOf<{ id: unknown; clients_id: unknown }>(
              await db.execute(sql`
                SELECT id, clients_id FROM finance_billing_records
                WHERE id IN (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})
              `),
            ).map((r) => [n(r.id), n(r.clients_id)])
          : [],
      )
      abovePlan = pack.held.flatMap((h) => {
        const clientId = clientOf.get(h.persistedId)
        return clientId ? [{ clientId, mbaNumber: h.mbaNumber, aboveCents: h.abovePlanCents }] : []
      })
    } catch (error) {
      abovePlanFailed = true
      console.error("[finance] chase list: above-plan check failed", { message: error instanceof Error ? error.message : String(error) })
    }
  }

  const billedRows = rowsOf<{ clients_id: unknown; mba: string | null }>(billed)
  const billedClients = new Set(billedRows.map((r) => n(r.clients_id)))
  const emailById = new Map(owners.candidates.map((c) => [c.id, lower(c.email)]))
  const startedPlanned = rowsOf<{ client_id: unknown; mba_number: string; campaign_name: string | null }>(flagged).map((r) => ({
    clientId: n(r.client_id),
    mbaNumber: r.mba_number.trim(),
    campaignName: r.campaign_name,
  }))
  const notApprovedRows = rowsOf<{ clients_id: unknown; mba: string; campaign_name: string | null; total: unknown }>(notApproved).map((r) => ({
    clientId: n(r.clients_id),
    mbaNumber: r.mba,
    campaignName: r.campaign_name,
    total: n(r.total),
  }))

  // Who the email goes to: the account lead and the publisher of each plan in play this month.
  const mbasByClient = new Map<number, Set<string>>()
  const addMba = (clientId: number, mba: string | null | undefined) => {
    const key = lower(mba)
    if (!key) return
    mbasByClient.set(clientId, (mbasByClient.get(clientId) ?? new Set()).add(key))
  }
  for (const r of billedRows) addMba(n(r.clients_id), r.mba)
  for (const r of [...startedPlanned, ...notApprovedRows, ...abovePlan]) addMba(r.clientId, r.mbaNumber)
  const allMbas = [...new Set([...mbasByClient.values()].flatMap((s) => [...s]))]
  const recipients = new Map<number, string[]>()
  if (allMbas.length) {
    const people = rowsOf<{ mba: string; lead: string | null; publisher: string | null }>(
      await db.execute(sql`
        SELECT lower(m.mba_number) AS mba, lower(l.email) AS lead, lower(t.email) AS publisher
        FROM media_plan_masters m
        LEFT JOIN campaign_setups s ON s.master_id = m.id AND s.archived_at IS NULL
        LEFT JOIN team_members l ON lower(l.email) = lower(s.account_lead_email) AND l.active
        LEFT JOIN media_plan_versions v ON v.id = m.published_version_id
        LEFT JOIN team_members t ON lower(t.email) = lower(v.published_by) AND t.active
        WHERE lower(m.mba_number) IN (${sql.join(allMbas.map((m) => sql`${m}`), sql`, `)})
      `),
    )
    const byMba = new Map<string, string[]>()
    for (const p of people) {
      byMba.set(p.mba, [...(byMba.get(p.mba) ?? []), ...[p.lead, p.publisher].filter((e): e is string => Boolean(e))])
    }
    for (const [clientId, mbas] of mbasByClient) {
      recipients.set(clientId, [...new Set([...mbas].flatMap((m) => byMba.get(m) ?? []))])
    }
  }

  const input: ChaseInput = {
    month,
    todayIso,
    clients: owners.rows.map((r) => ({
      id: r.clientId,
      name: r.clientName,
      ownerName: r.ownerName,
      ownerEmail: r.teamMemberId != null ? (emailById.get(r.teamMemberId) ?? null) : null,
      backupEmail: r.backupTeamMemberId != null ? (emailById.get(r.backupTeamMemberId) ?? null) : null,
    })),
    poFlags: poFlagByClient(owners.rows, todayIso),
    // Only clients billing this month: an idle client's missing ABN can wait.
    missingDetails: new Map(owners.rows.filter((r) => billedClients.has(r.clientId)).map((r) => [r.clientId, r.missingDetails])),
    startedPlanned,
    notApproved: notApprovedRows,
    abovePlan,
    notSignedLastMonth: new Set(rowsOf<{ clients_id: unknown }>(notSigned).map((r) => n(r.clients_id))),
    recipients,
  }
  const clients = buildChaseList(input).map((c) => ({ ...c, mine: isMine(c, args.viewerEmail) }))
  return { month, clients, abovePlanFailed }
}
