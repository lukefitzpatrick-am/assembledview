/**
 * Codex links store (roadmap phase 1, migration 0127). Every caller is
 * behind the switch codex_links, which can't be on before marker
 * 0127_codex_links (registry requiresMarker), so nothing here checks it.
 *
 * Access (after the route's switch, session and staff gates): a link is
 * read and written through its task, so a task in a private project the
 * viewer can't see is answered as missing, and a task target the viewer
 * can't see is refused as not found. There is no FK on the target: the
 * write checks it exists (client, MBA, plan line, billing record, meeting,
 * task) and stores the MBA as media_plan_masters spells it.
 *
 * The author is always the session email passed by the route, never a body
 * field. Each add and remove appends codex_activity in the same transaction.
 */
import "server-only"

import { and, asc, count, desc, eq, isNull, sql } from "drizzle-orm"

import { db, schema, type Db } from "@/db"
import { appendActivity, getLiveTaskRow, type DbExecutor } from "@/lib/codex/repo"
import { codexClientExists } from "@/lib/codex/clientExists"
import { hiddenTaskIds, taskVisibilityCondition } from "@/lib/codex/taskVisibility"
import {
  LINKS_PER_ITEM_MAX,
  type CodexLink,
  type LinkFromKind,
  type LinkInput,
  type LinkToKind,
  type LinkWritableKind,
  type M365LinkKind,
} from "@/lib/codex/links"
import { normaliseEmail } from "@/lib/email/address"

const { codexLinks, tasks, clientNotes, mediaPlanMasters, lineItems, financeBillingRecords } = schema

type Row = typeof codexLinks.$inferSelect

export type LinkAddResult =
  | { ok: true; link: CodexLink; created: boolean }
  | { ok: false; reason: "task_not_found" | "target_not_found" | "self_link" | "limit" }

export type LinkRemoveResult = { ok: true } | { ok: false; reason: "task_not_found" | "not_found" }

export type LinkedTask = {
  id: number
  title: string
  status: string
  assignee_email: string | null
  due_on: string | null
  link_id: number
}

function rowToApi(row: Row): CodexLink {
  return {
    id: Number(row.id),
    from_kind: row.fromKind as LinkFromKind,
    from_id: Number(row.fromId),
    to_kind: row.toKind as LinkToKind,
    to_ref: row.toRef,
    label: row.label,
    owner_email: row.ownerEmail ?? null,
    created_by_email: row.createdByEmail,
    created_at: row.createdAt,
  }
}

/** A live task the viewer may see, else null. */
async function visibleLiveTask(database: DbExecutor, taskId: number, viewerEmail: string) {
  const row = await getLiveTaskRow(database, taskId)
  if (!row) return null
  if ((await hiddenTaskIds(database, [taskId], viewerEmail)).has(taskId)) return null
  return row
}

/**
 * The stored ref for a target that exists, else null. MBA numbers match
 * case-insensitively and come back as the master spells them.
 */
export async function resolveLinkTarget(
  database: DbExecutor,
  kind: LinkWritableKind | M365LinkKind,
  ref: string,
  viewerEmail: string,
): Promise<string | null> {
  switch (kind) {
    case "client":
      return (await codexClientExists(Number(ref), database as Db)) ? ref : null
    case "mba": {
      const [row] = await database
        .select({ mba: mediaPlanMasters.mbaNumber })
        .from(mediaPlanMasters)
        .where(sql`lower(${mediaPlanMasters.mbaNumber}) = ${ref.toLowerCase()}`)
        .limit(1)
      return row?.mba ?? null
    }
    case "line": {
      const [row] = await database
        .select({ id: lineItems.id })
        .from(lineItems)
        .where(eq(lineItems.lineItemId, ref))
        .limit(1)
      return row ? ref : null
    }
    case "billing": {
      const [row] = await database
        .select({ id: financeBillingRecords.id })
        .from(financeBillingRecords)
        .where(eq(financeBillingRecords.id, Number(ref)))
        .limit(1)
      return row ? ref : null
    }
    case "meeting": {
      const [row] = await database
        .select({ id: clientNotes.id })
        .from(clientNotes)
        .where(eq(clientNotes.id, Number(ref)))
        .limit(1)
      return row ? ref : null
    }
    case "task":
      return (await visibleLiveTask(database, Number(ref), viewerEmail)) ? ref : null
    case "url":
      return ref
    // Checked against Microsoft by the route (lib/codex/m365Links.ts) before the store is called.
    case "m365_mail":
    case "m365_message":
    case "m365_file":
      return ref
  }
}

/** An owner-only Microsoft 365 item (an email, a personal OneDrive file). */
function ownerOnly(kind: string, ref: string): boolean {
  return kind === "m365_mail" || (kind === "m365_file" && ref.startsWith("me:"))
}

/** What a viewer sees of a link: an owner-only item shows only its kind and owner to anyone else. */
function forViewer(link: CodexLink, viewer: string): CodexLink {
  if (!ownerOnly(link.to_kind, link.to_ref) || link.owner_email === viewer) return link
  return { ...link, to_ref: "", label: null, private: true }
}

/**
 * Links from a task, oldest first. Null when the task is missing or hidden.
 * Microsoft 365 links are listed only with `m365` (switch codex_m365 on),
 * and an owner-only one is blanked for everyone but its owner.
 */
export async function listTaskLinks(
  taskId: number,
  viewerEmail: string,
  database: Db = db,
  opts: { m365?: boolean } = {},
): Promise<CodexLink[] | null> {
  const viewer = normaliseEmail(viewerEmail)
  if (!(await visibleLiveTask(database, taskId, viewer))) return null
  const rows = await database
    .select()
    .from(codexLinks)
    .where(and(eq(codexLinks.fromKind, "task"), eq(codexLinks.fromId, taskId)))
    .orderBy(asc(codexLinks.createdAt), asc(codexLinks.id))
  const shown = opts.m365 ? rows : rows.filter((r) => !r.toKind.startsWith("m365_"))
  // A task target in a private project the viewer can't see is left out (checked on read, not only on add).
  const taskTargets = shown.filter((r) => r.toKind === "task").map((r) => Number(r.toRef))
  const hidden = taskTargets.length ? await hiddenTaskIds(database, taskTargets, viewer) : new Set<number>()
  return shown.filter((r) => !(r.toKind === "task" && hidden.has(Number(r.toRef)))).map((r) => forViewer(rowToApi(r), viewer))
}

/** One link of a task the viewer can see (unblanked; the caller decides what to show). Null when missing or hidden. */
export async function getTaskLink(taskId: number, linkId: number, viewerEmail: string, database: Db = db): Promise<CodexLink | null> {
  if (!(await visibleLiveTask(database, taskId, normaliseEmail(viewerEmail)))) return null
  const [row] = await database
    .select()
    .from(codexLinks)
    .where(and(eq(codexLinks.id, linkId), eq(codexLinks.fromKind, "task"), eq(codexLinks.fromId, taskId)))
    .limit(1)
  return row ? rowToApi(row) : null
}

/** An activity entry for a link: an owner-only item records only its kind. */
function activityLink(link: { link_id: number; kind: string; ref: string; label: string | null }) {
  return ownerOnly(link.kind, link.ref) ? { link_id: link.link_id, kind: link.kind, private: true } : link
}

/** True when `kind`/`ref` is a task the viewer can't see (private project), so its backlinks stay hidden. */
export async function isHiddenTaskTarget(kind: string, ref: string, viewerEmail: string, database: Db = db): Promise<boolean> {
  if (kind !== "task") return false
  const id = Number(ref)
  return (await hiddenTaskIds(database, [id], normaliseEmail(viewerEmail))).has(id)
}

/** Add a link from a task. An existing identical link is returned, not duplicated. */
export async function addTaskLink(
  taskId: number,
  input: LinkInput,
  actorEmail: string,
  database: Db = db,
): Promise<LinkAddResult> {
  const actor = normaliseEmail(actorEmail)
  if (input.kind === "task" && Number(input.ref) === taskId) return { ok: false, reason: "self_link" }
  return database.transaction(async (tx) => {
    if (!(await visibleLiveTask(tx, taskId, actor))) return { ok: false, reason: "task_not_found" }
    const ref = await resolveLinkTarget(tx, input.kind, input.ref, actor)
    if (ref == null) return { ok: false, reason: "target_not_found" }

    const mine = and(eq(codexLinks.fromKind, "task"), eq(codexLinks.fromId, taskId))
    const [existing] = await tx
      .select()
      .from(codexLinks)
      .where(and(mine, eq(codexLinks.toKind, input.kind), eq(codexLinks.toRef, ref)))
      .limit(1)
    if (existing) return { ok: true, link: forViewer(rowToApi(existing), actor), created: false }

    const [{ n }] = await tx.select({ n: count() }).from(codexLinks).where(mine)
    if (Number(n) >= LINKS_PER_ITEM_MAX) return { ok: false, reason: "limit" }

    const [row] = await tx
      .insert(codexLinks)
      .values({
        fromKind: "task",
        fromId: taskId,
        toKind: input.kind,
        toRef: ref,
        label: input.label,
        ownerEmail: input.kind.startsWith("m365_") ? actor : null,
        createdByEmail: actor,
      })
      .onConflictDoNothing()
      .returning()
    if (!row) {
      // The same link was added at the same moment (another tab): answer with that one.
      const [same] = await tx
        .select()
        .from(codexLinks)
        .where(and(mine, eq(codexLinks.toKind, input.kind), eq(codexLinks.toRef, ref)))
        .limit(1)
      if (same) return { ok: true, link: forViewer(rowToApi(same), actor), created: false }
      throw new Error("codex link insert conflicted without a matching row")
    }
    const link = rowToApi(row)
    await appendActivity(tx, {
      entityType: "task",
      entityId: taskId,
      actorEmail: actor,
      action: "link_add",
      after: activityLink({ link_id: link.id, kind: link.to_kind, ref: link.to_ref, label: link.label }),
    })
    return { ok: true, link, created: true }
  })
}

/** Remove one link from a task (any staff member who can see the task may). */
export async function removeTaskLink(
  taskId: number,
  linkId: number,
  actorEmail: string,
  database: Db = db,
): Promise<LinkRemoveResult> {
  const actor = normaliseEmail(actorEmail)
  return database.transaction(async (tx) => {
    if (!(await visibleLiveTask(tx, taskId, actor))) return { ok: false, reason: "task_not_found" }
    const [row] = await tx
      .delete(codexLinks)
      .where(and(eq(codexLinks.id, linkId), eq(codexLinks.fromKind, "task"), eq(codexLinks.fromId, taskId)))
      .returning()
    if (!row) return { ok: false, reason: "not_found" }
    await appendActivity(tx, {
      entityType: "task",
      entityId: taskId,
      actorEmail: actor,
      action: "link_remove",
      before: activityLink({ link_id: Number(row.id), kind: row.toKind, ref: row.toRef, label: row.label }),
    })
    return { ok: true }
  })
}

/**
 * Live tasks linked to a target that the viewer can see, newest link first,
 * at most `limit`. An MBA matches however it was cased.
 */
export async function listTasksLinkedTo(
  kind: Exclude<LinkWritableKind, "url">,
  ref: string,
  viewerEmail: string,
  limit = 100,
  database: Db = db,
): Promise<LinkedTask[]> {
  const viewer = normaliseEmail(viewerEmail)
  const target =
    kind === "mba"
      ? and(eq(codexLinks.toKind, "mba"), sql`lower(${codexLinks.toRef}) = ${ref.toLowerCase()}`)
      : and(eq(codexLinks.toKind, kind), eq(codexLinks.toRef, ref))
  const visible = await taskVisibilityCondition(database, viewer)
  const rows = await database
    .select({
      id: tasks.id,
      title: tasks.title,
      status: tasks.status,
      assigneeEmail: tasks.assigneeEmail,
      dueOn: tasks.dueOn,
      linkId: codexLinks.id,
    })
    .from(codexLinks)
    .innerJoin(tasks, and(eq(codexLinks.fromKind, "task"), eq(tasks.id, codexLinks.fromId)))
    .where(and(target, isNull(tasks.deletedAt), visible))
    .orderBy(desc(codexLinks.createdAt), desc(codexLinks.id))
    .limit(Math.min(Math.max(limit, 1), 200))
  return rows.map((r) => ({
    id: Number(r.id),
    title: r.title,
    status: r.status,
    assignee_email: r.assigneeEmail,
    due_on: r.dueOn,
    link_id: Number(r.linkId),
  }))
}
