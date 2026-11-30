/**
 * Codex phase 3 (P3-3, switch `codex_notes`, migration 0129): decisions on a
 * client or MBA. A decision is never updated or deleted (the app has no
 * path and a trigger refuses); a later decision supersedes one, and both
 * stay listed with the older marked superseded. A plan version can be named
 * only on an MBA's decision and must be a version of that MBA.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { db, type Db } from "@/db"
import { executeRows } from "@/lib/codex/estimatedMinutesColumn"
import type { CodexScope, DecisionInput } from "@/lib/codex/notes"
import { appendActivity } from "@/lib/codex/repo"
import { nameFor, rosterNameMap, scopeExists } from "@/lib/codex/scopeRepo"
import { isUniqueViolation } from "@/lib/db/pgError"
import { normaliseEmail } from "@/lib/email/address"

export type CodexDecision = {
  id: number
  scope_kind: "client" | "mba"
  scope_ref: string
  question: string
  options: string[]
  choice: string
  rationale: string | null
  decided_by_email: string
  decided_by_name: string | null
  decided_on: string
  plan_version_id: number | null
  plan_version_number: number | null
  supersedes_id: number | null
  /** The decision that replaced this one, if any. */
  superseded_by_id: number | null
  created_by_email: string
  created_at: string
}

export type DecisionFailure = { ok: false; reason: "scope_not_found" | "invalid_plan_version" | "invalid_supersedes" | "already_superseded"; message: string }

const DECISIONS_MAX = 200

const COLUMNS = sql`d.id, d.scope_kind, d.scope_ref, d.question, d.options, d.choice, d.rationale, d.decided_by_email,
  d.decided_on::text AS decided_on, d.plan_version_id, v.version_number AS plan_version_number, d.supersedes_id,
  (SELECT s.id FROM public.codex_decisions s WHERE s.supersedes_id = d.id) AS superseded_by_id,
  d.created_by_email, d.created_at::text AS created_at`

function fromRow(r: Record<string, unknown>, names: ReadonlyMap<string, string>): CodexDecision {
  const num = (v: unknown) => (v == null ? null : Number(v))
  return {
    id: Number(r.id),
    scope_kind: r.scope_kind as "client" | "mba",
    scope_ref: String(r.scope_ref),
    question: String(r.question),
    options: Array.isArray(r.options) ? (r.options as unknown[]).map(String) : [],
    choice: String(r.choice),
    rationale: (r.rationale as string | null) ?? null,
    decided_by_email: String(r.decided_by_email),
    decided_by_name: nameFor(names, r.decided_by_email as string),
    decided_on: String(r.decided_on),
    plan_version_id: num(r.plan_version_id),
    plan_version_number: num(r.plan_version_number),
    supersedes_id: num(r.supersedes_id),
    superseded_by_id: num(r.superseded_by_id),
    created_by_email: String(r.created_by_email),
    created_at: String(r.created_at),
  }
}

/** Every decision on the scope, newest decided first; superseded ones included and marked. */
export async function listDecisions(scope: CodexScope, database: Db = db): Promise<CodexDecision[]> {
  const rows = executeRows(
    await database.execute(sql`
      SELECT ${COLUMNS} FROM public.codex_decisions d
      LEFT JOIN public.media_plan_versions v ON v.id = d.plan_version_id
      WHERE d.scope_kind = ${scope.kind} AND d.scope_ref = ${scope.ref}
      ORDER BY d.decided_on DESC, d.id DESC LIMIT ${DECISIONS_MAX}`),
  )
  const names = await rosterNameMap(database)
  return rows.map((r) => fromRow(r, names))
}

export type CreateDecisionResult = { ok: true; decision: CodexDecision } | DecisionFailure

/** A new decision; two people superseding the same one at once: the second is refused. */
export async function createDecision(scope: CodexScope, input: DecisionInput, actorRaw: string, database: Db = db): Promise<CreateDecisionResult> {
  try {
    return await insertDecision(scope, input, actorRaw, database)
  } catch (error) {
    if (isUniqueViolation(error, "codex_decisions_supersedes_unique")) {
      return { ok: false, reason: "already_superseded", message: "That decision has already been superseded. Supersede the newer one." }
    }
    throw error
  }
}

async function insertDecision(scope: CodexScope, input: DecisionInput, actorRaw: string, database: Db): Promise<CreateDecisionResult> {
  const actor = normaliseEmail(actorRaw)
  return database.transaction(async (tx): Promise<CreateDecisionResult> => {
    if (!(await scopeExists(tx, scope))) return { ok: false, reason: "scope_not_found", message: scope.kind === "mba" ? "That MBA was not found." : "That client was not found." }
    if (input.plan_version_id != null) {
      const [v] =
        scope.kind === "mba"
          ? executeRows(
              await tx.execute(sql`
                SELECT 1 FROM public.media_plan_versions v
                WHERE v.id = ${input.plan_version_id}::bigint AND lower(btrim(v.mba_number)) = ${scope.ref}`),
            )
          : []
      if (!v) return { ok: false, reason: "invalid_plan_version", message: "That plan version is not a version of this MBA." }
    }
    if (input.supersedes_id != null) {
      const [old] = executeRows(
        await tx.execute(sql`
          SELECT d.id, (SELECT s.id FROM public.codex_decisions s WHERE s.supersedes_id = d.id) AS superseded_by_id
          FROM public.codex_decisions d
          WHERE d.id = ${input.supersedes_id}::bigint AND d.scope_kind = ${scope.kind} AND d.scope_ref = ${scope.ref}
          FOR UPDATE OF d`),
      )
      if (!old) return { ok: false, reason: "invalid_supersedes", message: "The decision to supersede is not on this client or MBA." }
      if (old.superseded_by_id != null) return { ok: false, reason: "already_superseded", message: "That decision has already been superseded. Supersede the newer one." }
    }
    const [row] = executeRows(
      await tx.execute(sql`
        INSERT INTO public.codex_decisions (scope_kind, scope_ref, question, options, choice, rationale, decided_by_email, decided_on,
          plan_version_id, supersedes_id, created_by_email)
        VALUES (${scope.kind}, ${scope.ref}, ${input.question}, ${JSON.stringify(input.options)}::jsonb, ${input.choice}, ${input.rationale},
          ${input.decided_by_email}, ${input.decided_on}::date, ${input.plan_version_id}, ${input.supersedes_id}, ${actor})
        RETURNING id`),
    )
    const id = Number(row?.id)
    await appendActivity(tx, { entityType: "decision", entityId: id, actorEmail: actor, action: "create", after: { scope, supersedes_id: input.supersedes_id } })
    const [full] = executeRows(
      await tx.execute(sql`SELECT ${COLUMNS} FROM public.codex_decisions d LEFT JOIN public.media_plan_versions v ON v.id = d.plan_version_id WHERE d.id = ${id}::bigint`),
    )
    return { ok: true, decision: fromRow(full ?? {}, await rosterNameMap(tx)) }
  })
}
