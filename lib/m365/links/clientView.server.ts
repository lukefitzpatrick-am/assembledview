import "server-only"

/**
 * Admin > Microsoft 365, one client at a time (Luke Q590-Q594): every AV
 * campaign of the client with its Teams link and what the zz Previous
 * Campaigns rule does with it, and for one campaign what Microsoft says now.
 * Reads only. The rule's own logic (dueToMove) decides "will move".
 */
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm"

import { getDb } from "@/db"
import { m365CampaignMoves, m365Links, m365ProvisioningLog, mediaPlanMasters, mediaPlanVersions } from "@/db/schema"
import { missingWriteEnv, provisioningClients } from "@/lib/m365/links/create.server"
import { dueToMove, rolloutClients } from "@/lib/m365/links/previousCampaigns.server"
import { REASON_TEXT } from "@/lib/m365/links/previousCampaigns"
import type { ClientCampaign, ClientView, LiveState } from "@/lib/m365/links/clientView"
import { sitePathOf } from "@/lib/m365/links/scan"

export async function clientView(codeInput: string): Promise<ClientView> {
  const code = codeInput.trim().toLowerCase()
  if (!/^[a-z0-9]{2,20}$/.test(code)) throw new Error("Not a client code.")
  const db = getDb()
  const [links, masters, rollout, plan] = await Promise.all([
    db.select().from(m365Links).where(and(isNull(m365Links.archivedAt), eq(m365Links.clientCode, code))),
    db
      .select({
        mba: mediaPlanMasters.mbaNumber,
        name: mediaPlanMasters.campaignName,
        status: mediaPlanMasters.campaignStatus,
        publishedEnd: mediaPlanVersions.campaignEndDate,
      })
      .from(mediaPlanMasters)
      .leftJoin(mediaPlanVersions, eq(mediaPlanVersions.id, mediaPlanMasters.publishedVersionId))
      // A campaign's MBA starts with its client code (the link route enforces it).
      .where(sql`${mediaPlanMasters.mbaNumber} ~* ${`^${code}[0-9]`}`),
    rolloutClients(),
    dueToMove([code]).catch((err: unknown): Awaited<ReturnType<typeof dueToMove>> => {
      console.error("[m365 clientView] dueToMove", err)
      return { due: [], held: [] }
    }),
  ])
  const client = links.find((l) => l.recordType === "client")
  const byMba = new Map(links.filter((l) => l.recordType === "campaign").map((l) => [l.recordKey.toLowerCase(), l]))
  const mbas = masters.map((m) => m.mba.toLowerCase())
  const moves = mbas.length && rollout
    ? await db
        .select()
        .from(m365CampaignMoves)
        .where(and(inArray(sql`lower(${m365CampaignMoves.mbaNumber})`, mbas), isNull(m365CampaignMoves.undoneAt)))
    : []
  const moved = new Map(moves.map((m) => [m.mbaNumber.toLowerCase(), m]))
  const due = new Map(plan.due.map((d) => [d.mba.toLowerCase(), d]))
  const held = new Map(plan.held.map((h) => [h.mba.toLowerCase(), h]))
  const ruleOn = rollout ? rollout.some((r) => r.code === code) : null

  const campaigns = masters.map((m): ClientCampaign => {
    const key = m.mba.toLowerCase()
    const link = byMba.get(key)
    const mv = moved.get(key)
    const d = due.get(key)
    const h = held.get(key)
    const [rule, ruleText] = mv
      ? (["moved", `Moved to zz Previous Campaigns / ${mv.fy} on ${mv.movedAt.slice(0, 10)}`] as const)
      : !link
        ? (["not_linked", "Not linked, so the rule skips it"] as const)
        : d
          ? (["moves", `${REASON_TEXT[d.reason]}: ${ruleOn ? "moves" : "would move (rule off for this client)"} to ${d.fy ?? "(no start date)"}`] as const)
          : h
            ? (["held", h.why] as const)
            : (["stays", "Stays"] as const)
    return {
      mba: m.mba,
      name: (m.name ?? "").trim() || m.mba,
      status: m.status,
      publishedEnd: m.publishedEnd,
      linked: Boolean(link),
      linkStatus: link?.status ?? null,
      lastError: link?.lastError ?? null,
      webUrl: link?.webUrl ?? null,
      channelWebUrl: link?.channelWebUrl ?? null,
      rule,
      ruleText,
    }
  })
  const order = { moves: 0, moved: 1, held: 2, not_linked: 3, stays: 4 }
  campaigns.sort((a, b) => order[a.rule] - order[b.rule] || b.mba.localeCompare(a.mba, undefined, { numeric: true }))
  return { code, link: client ? { name: client.name, webUrl: client.webUrl, teamId: client.teamId } : null, ruleOn, campaigns }
}

const errorOf = (err: unknown) => ({ error: err instanceof Error ? err.message : "Microsoft didn't answer." })

/** What Microsoft says now about one campaign's folder and channel, with AV's move rows and log. Reads only. */
export async function campaignLiveState(mba: string): Promise<LiveState> {
  const db = getDb()
  const key = mba.trim().toLowerCase()
  const [[link], moves, log] = await Promise.all([
    db
      .select()
      .from(m365Links)
      .where(and(isNull(m365Links.archivedAt), eq(m365Links.recordType, "campaign"), sql`lower(${m365Links.recordKey}) = ${key}`))
      .limit(1),
    db.select().from(m365CampaignMoves).where(sql`lower(${m365CampaignMoves.mbaNumber}) = ${key}`).orderBy(desc(m365CampaignMoves.id)).catch(() => []),
    db
      .select()
      .from(m365ProvisioningLog)
      .where(and(eq(m365ProvisioningLog.entityType, "campaign"), sql`lower(${m365ProvisioningLog.entityId}) = ${key}`))
      .orderBy(desc(m365ProvisioningLog.id))
      .limit(10),
  ])
  const out: LiveState = {
    folder: null,
    channel: null,
    moves: moves.map((m) => ({
      fy: m.fy,
      movedAt: m.movedAt,
      movedBy: m.movedBy,
      undoneAt: m.undoneAt,
      undoneBy: m.undoneByEmail,
      channelArchived: m.channelArchived,
      lastError: m.lastError,
    })),
    log: log.map((l) => ({ at: l.createdAt, action: l.action, outcome: l.outcome, actor: l.actor, error: l.error })),
  }
  if (!link) return out
  const missing = missingWriteEnv()
  if (missing.length) {
    const needs = { error: `Needs the provisioning certificate: ${missing.join(", ")}.` }
    return { ...out, folder: needs, channel: needs }
  }
  const { writer } = provisioningClients()
  const sitePath = sitePathOf(link.webUrl)
  const [folder, channel] = await Promise.all([
    sitePath && link.itemId
      ? writer
          .siteId(sitePath)
          .then((siteId) => writer.getItemPlace(siteId, link.itemId!))
          .then((p) => ({ name: p.name, where: p.parentPath.replace(/^\/drive\/root:?/, "") || "Top of the library", webUrl: p.webUrl }))
          .catch(errorOf)
      : null,
    link.teamId && link.channelId
      ? writer
          .getChannel(link.teamId, link.channelId)
          .then((c) => ({ name: c.displayName, archived: c.isArchived, description: c.description }))
          .catch(errorOf)
      : null,
  ])
  return { ...out, folder, channel }
}
