/**
 * Link a client to its Team from either side, with the shared picker
 * (switch m365_link_picker). From the client: every Team, the one whose
 * name ends in the client's code (or shares its name) first. From a Team:
 * every AV client, the same match first. The site is the client's standard
 * library (/sites/cli-<code>) unless a person gives another site address.
 * Nothing is made or changed in Microsoft 365.
 */
import "server-only"

import { and, eq, isNull, sql } from "drizzle-orm"

import { getDb } from "@/db"
import { clients, m365Links } from "@/db/schema"
import { SHAREPOINT_HOST } from "@/lib/config/endpoints"
import { fail, preflight, type Fail } from "@/lib/m365/links/campaignFolders.server"
import { provisioningClients } from "@/lib/m365/links/create.server"
import { GraphReadError } from "@/lib/m365/links/graph"
import { teamMatchesClient } from "@/lib/m365/links/clientMatch"
import { sitePathOf } from "@/lib/m365/links/scan"
import { insertLinks } from "@/lib/m365/links/store.server"
import { siteUrlForClient } from "@/lib/m365/siteUrlForClient"

const active = isNull(m365Links.archivedAt)
async function avClients(): Promise<{ code: string; name: string }[]> {
  const rows = await getDb().select({ code: clients.mbaidentifier, name: clients.mpClientName }).from(clients)
  const seen = new Map<string, string>()
  for (const r of rows) {
    const code = (r.code ?? "").trim().toLowerCase()
    if (code && !seen.has(code)) seen.set(code, (r.name ?? "").trim() || code)
  }
  return [...seen].map(([code, name]) => ({ code, name }))
}

async function clientLinks() {
  return getDb()
    .select({ recordType: m365Links.recordType, recordKey: m365Links.recordKey, teamId: m365Links.teamId, name: m365Links.name, webUrl: m365Links.webUrl })
    .from(m365Links)
    .where(and(active, sql`${m365Links.recordType} IN ('client', 'not_a_client')`))
}

const graphFail = (err: unknown, fallback: string): Fail =>
  fail(err instanceof GraphReadError && err.status === 429 ? 429 : 502, err instanceof Error ? err.message : fallback)

export type TeamChoice = { id: string; name: string; best: boolean; linkedTo: string | null }

/** Every Team, for linking one client. Teams already linked say to what. */
export async function teamsForClient(codeInput: string): Promise<{ ok: true; code: string; teams: TeamChoice[] } | Fail> {
  const pre = await preflight()
  if (pre) return pre
  const code = codeInput.trim().toLowerCase()
  const client = (await avClients()).find((c) => c.code === code)
  if (!client) return fail(404, "Unknown client code.")
  try {
    const [teams, links] = await Promise.all([provisioningClients().reader.listTeams(), clientLinks()])
    const taken = new Map(links.map((l) => [l.teamId, l.recordType === "client" ? l.recordKey : "Not a client"]))
    return {
      ok: true,
      code,
      teams: teams.map((t) => ({ id: t.id, name: t.displayName, best: teamMatchesClient(t.displayName, code, client.name), linkedTo: taken.get(t.id) ?? null })),
    }
  } catch (err) {
    return graphFail(err, "Could not read the Teams.")
  }
}

export type ClientChoice = { code: string; name: string; best: boolean; linkedTo: string | null }

/** Every AV client, for linking one Team. Clients already linked say to which Team. */
export async function clientsForTeam(teamName: string): Promise<{ ok: true; clients: ClientChoice[] } | Fail> {
  const [all, links] = await Promise.all([avClients(), clientLinks()])
  const linked = new Map(links.filter((l) => l.recordType === "client").map((l) => [l.recordKey.toLowerCase(), l.name]))
  return {
    ok: true,
    clients: all.map((c) => ({ ...c, best: teamMatchesClient(teamName, c.code, c.name), linkedTo: linked.get(c.code) ?? null })),
  }
}

/**
 * Links a client to a Team. The Team is read again from Microsoft (a made-up
 * id is refused) and must not be linked to anything. The site is checked by
 * reading its library, so a wrong address is refused before anything is saved.
 */
export async function linkClientTeam(codeInput: string, teamId: string, actor: string, siteAddress?: string): Promise<{ ok: true; name: string } | (Fail & { needsSite?: boolean })> {
  const pre = await preflight()
  if (pre) return pre
  const code = codeInput.trim().toLowerCase()
  if (!(await avClients()).some((c) => c.code === code)) return fail(404, "Unknown client code.")
  const links = await clientLinks()
  if (links.some((l) => l.recordType === "client" && l.recordKey.toLowerCase() === code)) return fail(409, "This client already has a Team. Unlink it first.")
  if (links.some((l) => l.teamId === teamId)) return fail(409, "That Team is already linked. Unlink it first.")
  let sitePath = siteUrlForClient(code)
  if (siteAddress) {
    const m = /^https:\/\/([^/]+)(\/sites\/[A-Za-z0-9._-]+)(?:\/|$)/i.exec(siteAddress.trim())
    if (!m || m[1].toLowerCase() !== SHAREPOINT_HOST.toLowerCase()) return fail(400, `Paste the site address from https://${SHAREPOINT_HOST}/sites/...`)
    sitePath = m[2]
  }
  // One site per client: a site another client is linked to is never taken.
  const siteKey = sitePath!.toLowerCase()
  const owner = links.find((l) => l.recordType === "client" && sitePathOf(l.webUrl)?.toLowerCase() === siteKey)
  if (owner) return fail(409, `${sitePath} is already linked to ${owner.recordKey}. Unlink it first.`)
  try {
    const { reader } = provisioningClients()
    const team = (await reader.listTeams()).find((t) => t.id === teamId)
    if (!team) return fail(404, "That Team isn't in Microsoft 365 any more. Refresh the list.")
    let siteUrl: string
    try {
      siteUrl = (await reader.listRootFolders(sitePath!)).siteUrl
    } catch {
      return {
        ...fail(409, `AV can't open ${sitePath}. Paste the Team's SharePoint site address (open the Team's Files, then Open in SharePoint) and press Link again.`),
        needsSite: true,
      }
    }
    const stored = await insertLinks(
      [{ recordType: "client", recordKey: code, clientCode: code, teamId: team.id, channelId: null, driveId: null, itemId: null, name: team.displayName, webUrl: siteUrl, channelWebUrl: null }],
      "person",
      actor,
    )
    if (!stored) return fail(409, "This client already has a Team. Refresh the page.")
    return { ok: true, name: team.displayName }
  } catch (err) {
    return graphFail(err, "Could not link the Team.")
  }
}
