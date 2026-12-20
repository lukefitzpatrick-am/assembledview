/**
 * m365_links (migration 0143): AV records linked to Microsoft 365. Admins
 * only: no client route may call these. Until 0143 runs every read returns
 * null and callers show nothing. Unlink archives the row, never deletes.
 */
import "server-only"

import { and, asc, desc, eq, isNull, notExists, sql } from "drizzle-orm"

import { getDb } from "@/db"
import { clients, m365Links, mediaPlanMasters } from "@/db/schema"
import { isMarkerApplied } from "@/lib/db/markers"
import { isMissingRelation } from "@/lib/db/pgError"
import type { ActiveLink, NewLink } from "@/lib/m365/links/scan"
import { TEAMS_WEB_ORIGIN } from "@/lib/config/endpoints"

const M365_LINKS_MARKER = "0143_m365_links"
/** 0147 lets a Team be marked "not a client" (client_code null). */
const NOT_A_CLIENT_MARKER = "0147_m365_links_not_a_client"

export type M365LinkRow = typeof m365Links.$inferSelect

async function ready(): Promise<boolean> {
  return isMarkerApplied(M365_LINKS_MARKER)
}

async function guard<T>(run: () => Promise<T>): Promise<T | null> {
  if (!(await ready())) return null
  try {
    return await run()
  } catch (err) {
    if (isMissingRelation(err)) return null
    throw err
  }
}

const active = isNull(m365Links.archivedAt)

/** Every active link, oldest first. */
export function listActiveLinks(): Promise<M365LinkRow[] | null> {
  return guard(() => getDb().select().from(m365Links).where(active).orderBy(asc(m365Links.clientCode), asc(m365Links.name)))
}

/** The client's own link plus its campaign links. */
export function linksForClient(code: string): Promise<M365LinkRow[] | null> {
  const c = code.trim().toLowerCase()
  return guard(() =>
    getDb()
      .select()
      .from(m365Links)
      .where(and(active, eq(m365Links.clientCode, c)))
      .orderBy(asc(m365Links.recordType), asc(m365Links.name)),
  )
}

/** The campaign's link, matched without regard to case. */
export async function linkForCampaign(mba: string): Promise<M365LinkRow | null | undefined> {
  const rows = await guard(() =>
    getDb()
      .select()
      .from(m365Links)
      .where(and(active, eq(m365Links.recordType, "campaign"), sql`lower(${m365Links.recordKey}) = lower(${mba})`))
      .limit(1),
  )
  return rows === null ? null : rows[0]
}

/** Lower client codes and MBA numbers AV knows. */
export async function loadAvKeys(): Promise<{ codes: string[]; mbas: string[] }> {
  const db = getDb()
  const [clientRows, masterRows] = await Promise.all([
    db.select({ code: clients.mbaidentifier }).from(clients),
    db.select({ mba: mediaPlanMasters.mbaNumber }).from(mediaPlanMasters),
  ])
  const codes = [...new Set(clientRows.map((r) => (r.code ?? "").trim().toLowerCase()).filter(Boolean))]
  const mbas = masterRows.map((r) => r.mba).filter((m): m is string => Boolean(m && m.trim()))
  return { codes, mbas }
}

export function toActive(rows: M365LinkRow[]): ActiveLink[] {
  return rows.map((r) => ({
    recordType: r.recordType as ActiveLink["recordType"],
    recordKey: r.recordKey,
    itemId: r.itemId,
    teamId: r.teamId,
    webUrl: r.webUrl,
  }))
}

/** Stores scan or person links. A record that already has an active link is skipped. Returns how many were stored. */
export async function insertLinks(links: NewLink[], linkedBy: "matched" | "person", actorEmail: string): Promise<number | null> {
  if (links.length === 0) return (await ready()) ? 0 : null
  return insertRows(links.map((l) => ({ ...l, clientCode: l.clientCode.toLowerCase(), linkedBy, createdByEmail: actorEmail })))
}

/** "Not a client": the scan stops listing this Team. Needs 0147; null before it. */
export async function hideTeam(teamId: string, name: string, actorEmail: string): Promise<number | null> {
  if (!(await isMarkerApplied(NOT_A_CLIENT_MARKER))) return null
  return insertRows([
    {
      recordType: "not_a_client",
      recordKey: teamId,
      clientCode: null,
      teamId,
      name,
      webUrl: `${TEAMS_WEB_ORIGIN}/`,
      linkedBy: "person",
      createdByEmail: actorEmail,
    },
  ])
}

async function insertRows(values: (typeof m365Links.$inferInsert)[]): Promise<number | null> {
  const rows = await guard(() => getDb().insert(m365Links).values(values).onConflictDoNothing().returning({ id: m365Links.id }))
  return rows === null ? null : rows.length
}

/** Archives one link. False when there is no such active link. */
export async function archiveLink(id: number, actorEmail: string): Promise<boolean | null> {
  const rows = await guard(() =>
    getDb()
      .update(m365Links)
      .set({ archivedAt: sql`now()`, archivedByEmail: actorEmail })
      .where(and(active, eq(m365Links.id, id)))
      .returning({ id: m365Links.id }),
  )
  return rows === null ? null : rows.length === 1
}

/**
 * A client's AV campaigns with no active campaign link, newest first (shells
 * included, cancelled left out): the "Link to a campaign" picker. Null before 0143.
 */
export function unlinkedCampaignsFor(code: string): Promise<{ mba: string; name: string }[] | null> {
  const c = code.trim().toLowerCase()
  const db = getDb()
  return guard(async () => {
    const rows = await db
      .select({ mba: mediaPlanMasters.mbaNumber, name: mediaPlanMasters.campaignName, status: mediaPlanMasters.campaignStatus })
      .from(mediaPlanMasters)
      .innerJoin(clients, eq(clients.id, mediaPlanMasters.clientId))
      .where(
        and(
          sql`lower(trim(${clients.mbaidentifier})) = ${c}`,
          notExists(
            db
              .select({ one: sql`1` })
              .from(m365Links)
              .where(and(active, eq(m365Links.recordType, "campaign"), sql`lower(${m365Links.recordKey}) = lower(${mediaPlanMasters.mbaNumber})`)),
          ),
        ),
      )
      .orderBy(desc(mediaPlanMasters.id))
      .limit(200)
    return rows
      .filter((r) => r.mba && (r.status ?? "").toLowerCase() !== "cancelled")
      .map((r) => ({ mba: r.mba, name: (r.name ?? "").trim() || r.mba }))
  })
}
