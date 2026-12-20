import "server-only"

import { and, asc, eq, ne, sql } from "drizzle-orm"

import { getDb, schema } from "@/db"
import { mapScopeOfWorkFromPostgres } from "@/lib/data/readFinance"
import { isUniqueViolation } from "@/lib/db/pgError"
import { resolveScopeStage, type ScopeStagePatch } from "@/lib/scopes/scopeStage"
import { isBillShape, isScopeType } from "@/lib/scopes/scopeTemplates"
import { toCents } from "@/lib/money"

export type ScopeOfWorkWritable = {
  client_name: string
  contact_name: string
  contact_email: string
  scope_date: string
  project_name: string
  project_status: string
  project_overview?: string
  deliverables?: string
  tasks_steps?: string
  timelines?: string
  responsibilities?: string
  requirements?: string
  assumptions?: string
  exclusions?: string
  cost?: unknown
  payment_terms_and_conditions?: string
  billing_schedule?: unknown
  scope_id?: string
  scope_type?: unknown
  bill_shape?: unknown
  /** Dollars ex GST, kept only for complimentary scopes. */
  valued_at?: unknown
}

function toInsertValues(body: ScopeOfWorkWritable) {
  let billingSchedule = body.billing_schedule ?? null
  if (typeof billingSchedule === "string" && billingSchedule.trim()) {
    try {
      billingSchedule = JSON.parse(billingSchedule)
    } catch {
      // keep string
    }
  }
  return {
    clientName: body.client_name,
    contactName: body.contact_name,
    contactEmail: body.contact_email,
    scopeDate: body.scope_date,
    projectName: body.project_name,
    projectOverview: body.project_overview || "",
    deliverables: body.deliverables || "",
    tasksSteps: body.tasks_steps || "",
    timelines: body.timelines || "",
    responsibilities: body.responsibilities || "",
    requirements: body.requirements || "",
    assumptions: body.assumptions || "",
    exclusions: body.exclusions || "",
    cost: body.cost ?? [],
    paymentTermsAndConditions: body.payment_terms_and_conditions || "",
    billingSchedule,
    scopeId: body.scope_id || "",
    scopeType: isScopeType(body.scope_type) ? body.scope_type : null,
    billShape: isBillShape(body.bill_shape) ? body.bill_shape : null,
    valuedAtCents: body.bill_shape === "complimentary" ? valuedAtCents(body.valued_at) : null,
  }
}

function valuedAtCents(v: unknown): number | null {
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? toCents(n) : null
}

export async function fetchScopeOfWorkByIdFromPostgres(
  id: number
): Promise<Record<string, unknown> | null> {
  const db = getDb()
  const [row] = await db
    .select()
    .from(schema.scopeOfWork)
    .where(eq(schema.scopeOfWork.id, id))
    .limit(1)
  if (!row) return null
  return mapScopeOfWorkFromPostgres(row as Record<string, unknown>)
}

/** JSON with sorted keys: jsonb does not keep key order. */
function stable(value: unknown): string {
  return JSON.stringify(value ?? null, (_k, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  )
}

/** True when saving `next` would change nothing the client sees. */
function sameContent(current: Record<string, unknown>, next: ReturnType<typeof toInsertValues>): boolean {
  // Missing stored values read as the form's empty value ("" or []).
  // shortcut: older rows with extra keys or string amounts in cost/billing still count as changed once (an extra kept version, nothing lost).
  return Object.entries(next).every(
    ([k, v]) => stable(current[k] ?? (typeof v === "string" ? "" : Array.isArray(v) ? [] : null)) === stable(v),
  )
}

/** Another scope already uses this scope ID (case and outer spaces ignored). The route answers 409. */
export class ScopeIdTakenError extends Error {
  constructor(scopeId: string) {
    super(`Scope ID ${scopeId} is already used by another scope`)
    this.name = "ScopeIdTakenError"
  }
}

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0]

async function assertScopeIdFree(tx: Tx, scopeId: string, selfId: number | null) {
  const id = scopeId.trim()
  if (!id) return
  const same = sql`lower(btrim(${schema.scopeOfWork.scopeId})) = lower(${id})`
  const [hit] = await tx
    .select({ id: schema.scopeOfWork.id })
    .from(schema.scopeOfWork)
    .where(selfId == null ? same : and(same, ne(schema.scopeOfWork.id, selfId)))
    .limit(1)
  if (hit) throw new ScopeIdTakenError(id)
}

/** The client whose name matches exactly (case and outer spaces ignored), when only one does. */
async function clientIdForName(tx: Tx, name: string): Promise<number | null> {
  const k = name.trim().toLowerCase()
  if (!k) return null
  const rows = await tx
    .select({ id: schema.clients.id })
    .from(schema.clients)
    .where(sql`lower(btrim(${schema.clients.mpClientName})) = ${k}`)
    .limit(2)
  return rows.length === 1 ? rows[0]!.id : null
}

async function withScopeIdGuard<T>(scopeId: string | undefined, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (isUniqueViolation(error, "scope_of_work_scope_id_unique_idx")) throw new ScopeIdTakenError(scopeId ?? "")
    throw error
  }
}

/** New scope: version 1, in the stage given (the route allows Draft or With client). */
export async function createScopeOfWork(
  body: ScopeOfWorkWritable
): Promise<Record<string, unknown>> {
  return withScopeIdGuard(body.scope_id, () =>
    getDb().transaction(async (tx) => {
      await assertScopeIdFree(tx, body.scope_id ?? "", null)
      const [row] = await tx
        .insert(schema.scopeOfWork)
        .values({
          ...toInsertValues(body),
          projectStatus: resolveScopeStage(body.project_status) ?? "Draft",
          scopeVersion: 1,
          clientId: await clientIdForName(tx, body.client_name ?? ""),
        })
        .returning()
      if (!row) throw new Error("scope_of_work insert returned no row")
      return mapScopeOfWorkFromPostgres(row as Record<string, unknown>)
    }),
  )
}

/**
 * Save the scope's content. The stage, version and sign-off are kept.
 * A Draft is changed in place. Past Draft (sent, signed, live or closed), the
 * current version is first copied to scope_of_work_versions and the version
 * goes up by one, so the copy the client saw is never lost.
 */
export async function updateScopeOfWork(
  id: number,
  body: ScopeOfWorkWritable,
  actorEmail: string | null,
): Promise<Record<string, unknown> | null> {
  return withScopeIdGuard(body.scope_id, () =>
    getDb().transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(schema.scopeOfWork)
        .where(eq(schema.scopeOfWork.id, id))
        .for("update")
      if (!current) return null
      await assertScopeIdFree(tx, body.scope_id ?? "", id)

      const next = toInsertValues(body)
      let version = Number(current.scopeVersion) || 1
      const stage = resolveScopeStage(current.projectStatus)
      if (stage && stage !== "Draft" && !sameContent(current, next)) {
        await tx.insert(schema.scopeOfWorkVersions).values({
          scopeOfWorkId: id,
          version,
          snapshot: mapScopeOfWorkFromPostgres(current as Record<string, unknown>),
          createdBy: actorEmail,
        })
        version += 1
      }

      const [row] = await tx
        .update(schema.scopeOfWork)
        .set({
          ...next,
          // A stored scope ID never changes (finance rows are keyed on it); only a blank one is filled.
          scopeId: String(current.scopeId ?? "").trim() || next.scopeId,
          scopeVersion: version,
          // A name that matches no client keeps the link unless the client itself changed.
          clientId:
            (await clientIdForName(tx, body.client_name ?? "")) ??
            (next.clientName === current.clientName ? current.clientId : null),
        })
        .where(eq(schema.scopeOfWork.id, id))
        .returning()
      return mapScopeOfWorkFromPostgres(row as Record<string, unknown>)
    }),
  )
}

/** Write a checked stage move (see planScopeStageMove). The content and version are unchanged. */
export async function setScopeOfWorkStage(
  id: number,
  expectedStatus: string | null,
  patch: ScopeStagePatch,
): Promise<Record<string, unknown> | null> {
  const [row] = await getDb()
    .update(schema.scopeOfWork)
    .set({
      projectStatus: patch.project_status,
      ...(patch.signed_by_name !== undefined && {
        signedByName: patch.signed_by_name,
        signedOn: patch.signed_on,
        signedFileUrl: patch.signed_file_url,
        signedMarkedBy: patch.signed_marked_by,
      }),
      ...(patch.closed_reason !== undefined && { closedOn: patch.closed_on ?? null, closedReason: patch.closed_reason }),
    })
    // Only if nobody moved it since it was read.
    .where(
      and(
        eq(schema.scopeOfWork.id, id),
        expectedStatus == null
          ? sql`${schema.scopeOfWork.projectStatus} IS NULL`
          : eq(schema.scopeOfWork.projectStatus, expectedStatus),
      ),
    )
    .returning()
  return row ? mapScopeOfWorkFromPostgres(row as Record<string, unknown>) : null
}

/** Earlier versions of a scope, oldest first, without their content. */
export async function listScopeOfWorkVersions(
  id: number,
): Promise<Array<{ version: number; created_at: string; created_by: string | null }>> {
  return getDb()
    .select({
      version: schema.scopeOfWorkVersions.version,
      created_at: schema.scopeOfWorkVersions.createdAt,
      created_by: schema.scopeOfWorkVersions.createdBy,
    })
    .from(schema.scopeOfWorkVersions)
    .where(eq(schema.scopeOfWorkVersions.scopeOfWorkId, id))
    .orderBy(asc(schema.scopeOfWorkVersions.version))
}

/** One earlier version, as the API returned the scope at the time. */
export async function fetchScopeOfWorkVersion(
  id: number,
  version: number,
): Promise<Record<string, unknown> | null> {
  const [row] = await getDb()
    .select({ snapshot: schema.scopeOfWorkVersions.snapshot })
    .from(schema.scopeOfWorkVersions)
    .where(and(eq(schema.scopeOfWorkVersions.scopeOfWorkId, id), eq(schema.scopeOfWorkVersions.version, version)))
    .limit(1)
  return (row?.snapshot as Record<string, unknown> | undefined) ?? null
}
