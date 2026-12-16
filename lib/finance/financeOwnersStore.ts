/**
 * FP-6 store for client_finance_owners (migration 0105). Server only.
 * While 0105 is not applied every call reports not-ready instead of failing
 * the page (C-76: no SELECT may crash against a missing table).
 */

import "server-only"

import { asc, eq, sql } from "drizzle-orm"

import { getDb } from "@/db"
import { clientFinanceOwners, teamMembers } from "@/db/schema"
import {
  FINANCE_OWNERS_NOT_READY_MESSAGE,
  mergeFinanceOwnerRows,
  type FinanceOwnerCandidate,
  type FinanceOwnersPayload,
  touchesBillingProfile,
  type BillingTiming,
  type FinanceOwnerUpdate,
  type InvoiceGrouping,
} from "@/lib/finance/financeOwners"
import { billingProfileReady, loadClientBillingDetails, readPurchaseOrders } from "@/lib/finance/billingProfileStore.server"
import { rowsOf } from "@/lib/xero/dbRows"

export class FinanceOwnersNotReadyError extends Error {
  readonly code = "FINANCE_OWNERS_NOT_READY"
  constructor() {
    super("client_finance_owners does not exist")
    this.name = "FinanceOwnersNotReadyError"
  }
}

function errorBlob(err: unknown): string {
  const parts: string[] = []
  let current: unknown = err
  for (let depth = 0; depth < 4 && current; depth++) {
    if (typeof current === "object" && current) {
      const row = current as { code?: unknown; message?: unknown; cause?: unknown }
      if (row.code != null) parts.push(String(row.code))
      if (row.message != null) parts.push(String(row.message))
      current = row.cause
    } else {
      parts.push(String(current))
      current = null
    }
  }
  return parts.join(" ")
}

export function isMissingFinanceOwnersTable(err: unknown): boolean {
  const blob = errorBlob(err)
  return blob.includes("42P01") || (/client_finance_owners/i.test(blob) && /does not exist/i.test(blob))
}

async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    if (err instanceof FinanceOwnersNotReadyError) throw err
    if (isMissingFinanceOwnersTable(err)) throw new FinanceOwnersNotReadyError()
    throw err
  }
}

type OwnerSql = {
  client_id: number | string
  team_member_id: number | string | null
  owner_name: string | null
  updated_at: string | null
  updated_by_name: string | null
  backup_team_member_id?: number | string | null
  backup_name?: string | null
  po_required?: boolean | null
  invoice_grouping?: string | null
  billing_timing?: string | null
}

type ClientSql = { id: number | string; name: string | null; legalbusinessname: string | null; abn: string | null }

function intOrNull(value: unknown): number | null {
  const n = Number(value)
  return value != null && Number.isFinite(n) && n > 0 ? Math.trunc(n) : null
}

async function readCandidates(): Promise<FinanceOwnerCandidate[]> {
  const db = getDb()
  const rows = await db
    .select({ id: teamMembers.id, name: teamMembers.name, email: teamMembers.email })
    .from(teamMembers)
    .where(eq(teamMembers.active, true))
    .orderBy(asc(teamMembers.name))
  return rows.map((r) => ({ id: r.id, name: r.name, email: r.email }))
}

export async function readFinanceOwners(): Promise<FinanceOwnersPayload> {
  try {
    return await guard(async () => {
      const db = getDb()
      const profileReady = await billingProfileReady()
      const [ownerResult, clientResult, candidates, purchaseOrders] = await Promise.all([
        profileReady
          ? db.execute(sql`
              SELECT o.client_id, o.team_member_id, t.name AS owner_name,
                     o.updated_at::text AS updated_at, o.updated_by_name,
                     o.backup_team_member_id, b.name AS backup_name, o.po_required,
                     o.invoice_grouping, o.billing_timing
              FROM client_finance_owners o
              LEFT JOIN team_members t ON t.id = o.team_member_id
              LEFT JOIN team_members b ON b.id = o.backup_team_member_id
            `)
          : db.execute(sql`
              SELECT o.client_id, o.team_member_id, t.name AS owner_name,
                     o.updated_at::text AS updated_at, o.updated_by_name
              FROM client_finance_owners o
              LEFT JOIN team_members t ON t.id = o.team_member_id
            `),
        db.execute(sql`
          SELECT c.id, c.mp_client_name AS name, c.legalbusinessname, c.abn
          FROM clients c
          WHERE c.id IS NOT NULL
        `),
        readCandidates(),
        profileReady ? readPurchaseOrders() : Promise.resolve(undefined),
      ])
      const owners = rowsOf<OwnerSql>(ownerResult).flatMap((row) => {
        const clientId = intOrNull(row.client_id)
        if (clientId == null) return []
        return [
          {
            clientId,
            teamMemberId: intOrNull(row.team_member_id),
            ownerName: row.owner_name,
            updatedAt: row.updated_at,
            updatedByName: row.updated_by_name,
            backupTeamMemberId: intOrNull(row.backup_team_member_id),
            backupName: row.backup_name ?? null,
            poRequired: row.po_required === true,
            invoiceGrouping: (row.invoice_grouping === "client_month" ? "client_month" : "campaign") as InvoiceGrouping,
            billingTiming: (row.billing_timing ?? null) as BillingTiming | null,
          },
        ]
      })
      const clientSql = rowsOf<ClientSql>(clientResult)
      const clientRows = clientSql.flatMap((row) => {
        const id = intOrNull(row.id)
        return id == null ? [] : [{ id, name: String(row.name ?? "") }]
      })
      const details = new Map(clientSql.map((r) => [Number(r.id), { legalName: r.legalbusinessname, abn: r.abn }]))
      return {
        ready: true as const,
        profileReady,
        rows: mergeFinanceOwnerRows({ clients: clientRows, owners, details, purchaseOrders }),
        candidates,
      }
    })
  } catch (err) {
    if (err instanceof FinanceOwnersNotReadyError) {
      return {
        ready: false,
        reason: "migration_not_applied",
        message: FINANCE_OWNERS_NOT_READY_MESSAGE,
        rows: [],
        candidates: [],
      }
    }
    throw err
  }
}

export const BILLING_PROFILE_NOT_READY_MESSAGE =
  "Billing profiles need migration 0183 (client billing profile) to be run first."

export type SaveFinanceOwnerResult =
  | { ok: true }
  | { ok: false; status: 404 | 409; error: "client_not_found" | "team_member_not_found" | "not_ready" | "same_person"; message: string }

/**
 * Set any of one client's owner, backup and FIN4 profile fields. Only the fields
 * sent change. Clearing the owner keeps the row, so the profile stays.
 */
export async function saveFinanceOwner(
  update: FinanceOwnerUpdate,
  actor: { id: number | null; name: string | null },
): Promise<SaveFinanceOwnerResult> {
  try {
    return await guard(async () => {
      const db = getDb()
      if (touchesBillingProfile(update) && !(await billingProfileReady())) {
        return { ok: false as const, status: 409 as const, error: "not_ready" as const, message: BILLING_PROFILE_NOT_READY_MESSAGE }
      }
      const clientHit = rowsOf<{ id: number }>(
        await db.execute(sql`SELECT id FROM clients WHERE id = ${update.clientId} LIMIT 1`),
      )
      if (clientHit.length === 0) {
        return { ok: false as const, status: 404 as const, error: "client_not_found" as const, message: "No client with that id." }
      }
      for (const memberId of [update.teamMemberId, update.backupTeamMemberId]) {
        if (memberId == null) continue
        const member = await db
          .select({ id: teamMembers.id, active: teamMembers.active })
          .from(teamMembers)
          .where(eq(teamMembers.id, memberId))
          .limit(1)
        if (member.length === 0 || member[0]!.active !== true) {
          return {
            ok: false as const,
            status: 404 as const,
            error: "team_member_not_found" as const,
            message: "No active team member with that id.",
          }
        }
      }
      // The backup column exists only after 0183; before it there is no backup to clash with.
      if ((update.teamMemberId != null || update.backupTeamMemberId != null) && (await billingProfileReady())) {
        const current = rowsOf<{ team_member_id: unknown; backup_team_member_id: unknown }>(
          await db.execute(
            sql`SELECT team_member_id, backup_team_member_id FROM client_finance_owners WHERE client_id = ${update.clientId}`,
          ),
        )[0]
        const owner = update.teamMemberId !== undefined ? update.teamMemberId : intOrNull(current?.team_member_id)
        const backup = update.backupTeamMemberId !== undefined ? update.backupTeamMemberId : intOrNull(current?.backup_team_member_id)
        if (owner != null && owner === backup) {
          return {
            ok: false as const,
            status: 409 as const,
            error: "same_person" as const,
            message: "The backup must be a different person from the finance owner.",
          }
        }
      }
      const now = new Date().toISOString()
      const set = {
        updatedAt: now,
        updatedBy: actor.id,
        updatedByName: actor.name,
        ...(update.teamMemberId !== undefined ? { teamMemberId: update.teamMemberId } : {}),
        ...(update.backupTeamMemberId !== undefined ? { backupTeamMemberId: update.backupTeamMemberId } : {}),
        ...(update.poRequired !== undefined ? { poRequired: update.poRequired } : {}),
        ...(update.invoiceGrouping !== undefined
          ? { invoiceGrouping: update.invoiceGrouping === "client_month" ? "client_month" : null }
          : {}),
        // Same as the true-up: same month is stored as null.
        ...(update.billingTiming !== undefined
          ? { billingTiming: update.billingTiming === "same_month" ? null : update.billingTiming }
          : {}),
      }
      // Before 0183 the insert must not name the new columns (poRequired has a schema default).
      if (!touchesBillingProfile(update)) {
        await db.execute(sql`
          INSERT INTO client_finance_owners (client_id, team_member_id, updated_at, updated_by, updated_by_name)
          VALUES (${update.clientId}, ${update.teamMemberId ?? null}, ${now}, ${actor.id}, ${actor.name})
          ON CONFLICT (client_id) DO UPDATE SET team_member_id = EXCLUDED.team_member_id,
            updated_at = EXCLUDED.updated_at, updated_by = EXCLUDED.updated_by, updated_by_name = EXCLUDED.updated_by_name
        `)
        return { ok: true as const }
      }
      await db
        .insert(clientFinanceOwners)
        .values({ clientId: update.clientId, ...set })
        .onConflictDoUpdate({ target: clientFinanceOwners.clientId, set })
      return { ok: true as const }
    })
  } catch (err) {
    if (err instanceof FinanceOwnersNotReadyError) {
      return { ok: false, status: 409, error: "not_ready", message: FINANCE_OWNERS_NOT_READY_MESSAGE }
    }
    throw err
  }
}
