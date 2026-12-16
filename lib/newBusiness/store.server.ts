/**
 * NB1 store: the only reader and writer of opportunities and
 * opportunity_stage_events. Archive, never delete. Callers are admin-only
 * routes and pages behind the new_business switch.
 */
import "server-only"

import { and, asc, desc, eq, isNull, or, sql } from "drizzle-orm"

import { schema, type Db } from "@/db"
import { loadRosterPeople } from "@/lib/codex/rosterRead"
import { isStaffEmail } from "@/lib/m365/links/write"
import { isOpen, type OpportunityInput, type Stage } from "@/lib/newBusiness/opportunity"

const { opportunities, opportunityStageEvents, clients } = schema

export type OpportunityRow = typeof opportunities.$inferSelect & { clientName: string | null }
export type StageEvent = typeof opportunityStageEvents.$inferSelect

/** Every opportunity still in use, newest first, with its client's name. A small table: pages filter it. */
export async function listOpportunities(db: Db): Promise<OpportunityRow[]> {
  const rows = await db
    .select({ o: opportunities, clientName: clients.mpClientName })
    .from(opportunities)
    .leftJoin(clients, eq(clients.id, opportunities.clientId))
    .where(isNull(opportunities.archivedAt))
    .orderBy(desc(opportunities.updatedAt))
  return rows.map((r) => ({ ...r.o, clientName: r.clientName }))
}

export async function getOpportunity(db: Db, id: number): Promise<{ row: OpportunityRow; events: StageEvent[] } | null> {
  const [r] = await db
    .select({ o: opportunities, clientName: clients.mpClientName })
    .from(opportunities)
    .leftJoin(clients, eq(clients.id, opportunities.clientId))
    .where(and(eq(opportunities.id, id), isNull(opportunities.archivedAt)))
    .limit(1)
  if (!r) return null
  const events = await db.select().from(opportunityStageEvents).where(eq(opportunityStageEvents.opportunityId, id)).orderBy(asc(opportunityStageEvents.changedAt), asc(opportunityStageEvents.id))
  return { row: { ...r.o, clientName: r.clientName }, events }
}

function columns(input: OpportunityInput) {
  const { name, clientId, stage, ownerEmail, valueCents, source, nextStep, nextStepDue, nda, notes, lostReason } = input
  return Object.fromEntries(
    Object.entries({ name, clientId, stage, ownerEmail, valueCents, source, nextStep, nextStepDue, nda, notes, lostReason }).filter(([, v]) => v !== undefined),
  ) as Partial<typeof opportunities.$inferInsert>
}

const closes = (stage: Stage) => (isOpen(stage) ? null : sql`now()`)

export type SaveResult = { ok: true; id: number } | { ok: false; status: number; error: string }

/** A lost opportunity needs a reason (plan section 4). `reason` undefined = not sent, so the saved one stands; null = cleared. */
function lostNeedsReason(stage: string, reason: string | null | undefined, existing: string | null): string | null {
  return stage === "lost" && !(reason !== undefined ? reason : existing) ? "Say why it was lost." : null
}

export async function createOpportunity(db: Db, input: OpportunityInput, actor: string, extra: Partial<typeof opportunities.$inferInsert> = {}): Promise<SaveResult> {
  const stage = input.stage ?? "lead"
  const bad = lostNeedsReason(stage, input.lostReason, null)
  if (bad) return { ok: false, status: 400, error: bad }
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(opportunities)
      .values({ ...columns(input), ...extra, name: input.name!, stage, ownerEmail: input.ownerEmail ?? actor, createdBy: actor, closedAt: closes(stage) } as typeof opportunities.$inferInsert)
      .returning({ id: opportunities.id })
    await tx.insert(opportunityStageEvents).values({ opportunityId: row.id, fromStage: null, toStage: stage, changedBy: actor })
    return { ok: true as const, id: row.id }
  })
}

export async function updateOpportunity(db: Db, id: number, input: OpportunityInput, actor: string): Promise<SaveResult> {
  return db.transaction(async (tx) => {
    const [cur] = await tx.select().from(opportunities).where(and(eq(opportunities.id, id), isNull(opportunities.archivedAt))).for("update").limit(1)
    if (!cur) return { ok: false as const, status: 404, error: "Opportunity not found." }
    const bad = lostNeedsReason(input.stage ?? cur.stage, input.lostReason, cur.lostReason)
    if (bad) return { ok: false as const, status: 400, error: bad }
    const moved = input.stage !== undefined && input.stage !== cur.stage
    await tx
      .update(opportunities)
      .set({ ...columns(input), ...(moved ? { closedAt: closes(input.stage!) } : {}), updatedAt: sql`now()` })
      .where(eq(opportunities.id, id))
    if (moved) await tx.insert(opportunityStageEvents).values({ opportunityId: id, fromStage: cur.stage, toStage: input.stage!, changedBy: actor })
    return { ok: true as const, id }
  })
}

/** CC2: name of an opportunity still in use, for the client set-up's link back. */
export async function opportunityLink(db: Db, id: number): Promise<{ id: number; name: string } | null> {
  const [r] = await db
    .select({ id: opportunities.id, name: opportunities.name })
    .from(opportunities)
    .where(and(eq(opportunities.id, id), isNull(opportunities.archivedAt)))
    .limit(1)
  return r ?? null
}

/** CC2: the client set up from a won opportunity. Never replaces a client someone set meanwhile; false if it did not link. */
export async function linkOpportunityClient(db: Db, id: number, clientId: number): Promise<boolean> {
  const rows = await db
    .update(opportunities)
    .set({ clientId, updatedAt: sql`now()` })
    .where(and(eq(opportunities.id, id), isNull(opportunities.clientId)))
    .returning({ id: opportunities.id })
  return rows.length > 0
}

export async function setOpportunityTeams(db: Db, id: number, values: Partial<typeof opportunities.$inferInsert>): Promise<void> {
  await db.update(opportunities).set({ ...values, updatedAt: sql`now()` }).where(eq(opportunities.id, id))
}

/**
 * Claims the Teams set-up for one run: none or failed, or pending left by a run
 * that stopped over 2 minutes ago. False = another run has it, or it is done.
 */
export async function claimTeamsRun(db: Db, id: number): Promise<boolean> {
  const rows = await db
    .update(opportunities)
    .set({ teamsStatus: "pending", updatedAt: sql`now()` })
    .where(
      and(
        eq(opportunities.id, id),
        sql`(${opportunities.teamsStatus} IN ('none', 'failed') OR (${opportunities.teamsStatus} = 'pending' AND ${opportunities.updatedAt} < now() - interval '2 minutes'))`,
      ),
    )
    .returning({ id: opportunities.id })
  return rows.length === 1
}

/** Ends a claimed run: only while it is still pending, so a late failure never overwrites a finished run. */
export async function finishTeamsRun(db: Db, id: number, values: Partial<typeof opportunities.$inferInsert>): Promise<void> {
  await db.update(opportunities).set({ ...values, updatedAt: sql`now()` }).where(and(eq(opportunities.id, id), eq(opportunities.teamsStatus, "pending")))
}

/** Channel ids already on an opportunity (archived ones too, so an archived prospect's channel is not offered again). */
export async function linkedChannelIds(db: Db): Promise<Set<string>> {
  const rows = await db.select({ c: opportunities.channelId }).from(opportunities).where(sql`${opportunities.channelId} IS NOT NULL`)
  return new Set(rows.map((r) => r.c!))
}

/** Clients for the "Existing client" picker, by name. Archived clients left out, except `keepId` (the one already linked). */
export async function listClientOptions(db: Db, keepId?: number | null): Promise<{ id: number; name: string }[]> {
  const rows = await db
    .select({ id: clients.id, name: clients.mpClientName })
    .from(clients)
    .where(keepId ? or(isNull(clients.archivedAt), eq(clients.id, keepId)) : isNull(clients.archivedAt))
    .orderBy(asc(clients.mpClientName))
  return rows.filter((r) => r.name?.trim()).map((r) => ({ id: r.id, name: r.name!.trim() }))
}

/** Active Assembled Media staff on the Codex roster, for owner names and the owner picker. A failed read is an empty list: emails show instead. */
export async function listStaff(): Promise<{ email: string; name: string }[]> {
  return loadRosterPeople()
    .then((rows) =>
      rows
        .filter((m) => m.active !== false && isStaffEmail(m.email))
        .map((m) => ({ email: m.email.toLowerCase(), name: m.name?.trim() || m.email }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    )
    .catch(() => [])
}
