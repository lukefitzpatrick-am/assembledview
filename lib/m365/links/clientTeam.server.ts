/**
 * CC5b server side: make a new client's Team (createClientTeam) and copy a
 * won opportunity's pitch files into it (copyOpportunityFiles). The client
 * set-up thread's Onboarding Teams card calls both through its own route.
 * Copies never move or delete (Q330, Q540). Each run is logged in
 * m365_provisioning_log (entity "client", the client code).
 */
import "server-only"

import { and, desc, eq, isNull, sql } from "drizzle-orm"

import { getDb } from "@/db"
import { clients, m365Links, m365ProvisioningLog, opportunities } from "@/db/schema"
import { SHAREPOINT_HOST } from "@/lib/config/endpoints"
import { fail, log, preflight, type Fail } from "@/lib/m365/links/campaignFolders.server"
import { generalFolder } from "@/lib/m365/links/clientGeneral.server"
import { createClientTeamWith, type ClientTeamInput, type ClientTeamResult, type SiteAccess } from "@/lib/m365/links/clientTeam"
import { provisioningClients } from "@/lib/m365/links/create.server"
import { GraphReadError } from "@/lib/m365/links/graph"
import { insertLinks } from "@/lib/m365/links/store.server"
import { grantSiteWrite } from "@/lib/m365/links/siteGrant.server"
import { NB_SITE_PATH } from "@/lib/newBusiness/teams.server"
import { prospectChannelName } from "@/lib/newBusiness/opportunity"

export type { ClientTeamResult } from "@/lib/m365/links/clientTeam"

const active = isNull(m365Links.archivedAt)
const GROUP_MADE = "client_group_made"

const graphFail = (err: unknown, fallback: string): Fail =>
  fail(err instanceof GraphReadError ? (err.status === 429 ? 429 : err.status === 403 ? 403 : 502) : 502, err instanceof Error ? err.message : fallback)

/** Read the site's library: 403 means it is there but AV has no grant, 404 that Microsoft hasn't made it yet. */
async function readAccess(sitePath: string): Promise<SiteAccess> {
  try {
    await provisioningClients().reader.listRootFolders(sitePath)
    return "ready"
  } catch (err) {
    if (err instanceof GraphReadError && err.status === 403) return "needs_grant"
    if (err instanceof GraphReadError && err.status === 404) return "site_pending"
    throw err
  }
}

/**
 * The site's access. With the Site Grant helper set up (option 2, Luke 22 Dec),
 * a site that is there first gets write (a read-only grant reads fine but
 * can't write, so the helper always checks). Microsoft can take a few seconds
 * to honour a new grant: read again up to 3 times. Without the helper, as before.
 */
async function siteAccess(sitePath: string, code: string, actor: string, grant = true): Promise<SiteAccess> {
  const first = await readAccess(sitePath)
  if (!grant || first === "site_pending") return first
  const granted = await grantSiteWrite(sitePath, code, actor)
  if (granted === null || granted instanceof Error || granted === "already") return first
  for (let i = 0; i < 3; i++) {
    await new Promise((r) => setTimeout(r, GRANT_WAIT_MS))
    if ((await readAccess(sitePath)) === "ready") return "ready"
  }
  return "needs_grant"
}
const GRANT_WAIT_MS = process.env.NODE_ENV === "test" ? 0 : 3000

export async function createClientTeam(input: ClientTeamInput): Promise<ClientTeamResult | Fail> {
  const pre = await preflight()
  if (pre) return pre
  const code = input.code.trim().toLowerCase()
  const db = getDb()
  const [client] = await db.select({ id: clients.id }).from(clients).where(sql`lower(btrim(${clients.mbaidentifier})) = ${code}`).limit(1)
  if (!client) return fail(404, "Unknown client code.")
  const { writer } = provisioningClients()
  try {
    return await createClientTeamWith(
      {
        writer,
        sharepointHost: SHAREPOINT_HOST,
        siteAccess: (p, grant) => siteAccess(p, code, input.actor, grant),
        async existingLink(c) {
          const [l] = await db
            .select({ teamId: m365Links.teamId, webUrl: m365Links.webUrl })
            .from(m365Links)
            .where(and(active, eq(m365Links.recordType, "client"), eq(m365Links.recordKey, c)))
            .limit(1)
          return l?.teamId ? { teamId: l.teamId, webUrl: l.webUrl } : null
        },
        async rememberedGroup(c) {
          const [row] = await db
            .select({ id: m365ProvisioningLog.error })
            .from(m365ProvisioningLog)
            .where(and(eq(m365ProvisioningLog.entityType, "client"), eq(m365ProvisioningLog.entityId, c), eq(m365ProvisioningLog.action, GROUP_MADE), eq(m365ProvisioningLog.outcome, "success")))
            .orderBy(desc(m365ProvisioningLog.createdAt))
            .limit(1)
          return row?.id ?? null
        },
        // Not log(): that one swallows its errors, and this line is what stops a second group.
        async rememberGroup(c, groupId) {
          await db.insert(m365ProvisioningLog).values({ entityType: "client", entityId: c, action: GROUP_MADE, actor: input.actor, outcome: "success", error: groupId })
        },
        async saveLink(c, teamId, name, siteUrl) {
          const n = await insertLinks(
            [{ recordType: "client", recordKey: c, clientCode: c, teamId, channelId: null, driveId: null, itemId: null, name, webUrl: siteUrl, channelWebUrl: null }],
            "person",
            input.actor,
          )
          return (n ?? 0) > 0
        },
        log: (c, action, outcome, detail) => log(c, input.actor, action, outcome, detail, "client"),
        wait: (ms) => new Promise((r) => setTimeout(r, ms)),
      },
      { ...input, code },
    )
  } catch (err) {
    console.warn("[client team] make failed", err)
    await log(code, input.actor, "client_team_made", "failure", err instanceof Error ? err.message : String(err), "client")
    return graphFail(err, "Could not make the Team.")
  }
}

export type CopyResult = { ok: true; copied: string[]; byHand: string[]; pending: boolean }

const CONTRACTS = "06. Contracts & NDA"

/**
 * Copies a won opportunity's New Business channel folder into the client's
 * General > 02. Pitch > "<opportunity name>", and its 06. Contracts & NDA into
 * General > 03. Contracts > "<opportunity name> - Contracts & NDA". A copy whose
 * name is already there is skipped, so pressing again is safe (it also means a
 * copy still running counts as there). Microsoft copies in the background.
 */
export async function copyOpportunityFiles(input: { opportunityId: number; code: string; actor: string }): Promise<CopyResult | Fail> {
  const pre = await preflight()
  if (pre) return pre
  const code = input.code.trim().toLowerCase()
  const db = getDb()
  const [o] = await db
    .select({ name: opportunities.name, stage: opportunities.stage, nda: opportunities.nda, folderItemId: opportunities.folderItemId, folderWebUrl: opportunities.folderWebUrl, clientCode: clients.mbaidentifier })
    .from(opportunities)
    .leftJoin(clients, eq(clients.id, opportunities.clientId))
    .where(and(eq(opportunities.id, input.opportunityId), isNull(opportunities.archivedAt)))
    .limit(1)
  if (!o) return fail(404, "Opportunity not found.")
  if ((o.clientCode ?? "").trim().toLowerCase() !== code) return fail(409, "This opportunity isn't linked to this client.")
  if (!o.folderItemId) return { ok: true, copied: [], byHand: [], pending: false }
  if (o.nda) return { ok: true, copied: [], byHand: [`${o.name}: its private NDA channel can't be read by AV. Copy its files by hand from ${o.folderWebUrl ?? "the New Business Team"}.`], pending: false }

  const label = prospectChannelName(o.name) || `Prospect ${input.opportunityId}`
  try {
    const general = await generalFolder(code)
    if (!general.ok) return general
    const { writer } = provisioningClients()
    const [nbSite, driveId] = await Promise.all([writer.siteId(NB_SITE_PATH), writer.driveId(general.siteId)])
    const pitch = await writer.ensureFolder(general.siteId, general.folderId, "02. Pitch")
    const contracts = await writer.ensureFolder(general.siteId, general.folderId, "03. Contracts")
    const nbContracts = (await writer.listChildren(nbSite, o.folderItemId)).find((c) => c.isFolder && c.name.trim().toLowerCase() === CONTRACTS.toLowerCase())
    const jobs: { itemId: string; folderId: string; name: string; where: string }[] = [
      { itemId: o.folderItemId, folderId: pitch.id, name: label, where: "02. Pitch" },
      ...(nbContracts ? [{ itemId: nbContracts.id, folderId: contracts.id, name: `${label} - Contracts & NDA`, where: "03. Contracts" }] : []),
    ]
    const copied: string[] = []
    let pending = false
    for (const j of jobs) {
      const there = (await writer.listChildren(general.siteId, j.folderId)).some((c) => c.name.toLowerCase() === j.name.toLowerCase())
      if (there) {
        copied.push(`${j.where}/${j.name} (already there)`)
        continue
      }
      await writer.copyItem(nbSite, j.itemId, { driveId, folderId: j.folderId }, j.name)
      copied.push(`${j.where}/${j.name}`)
      pending = true
    }
    await log(code, input.actor, "pitch_files_copied", "success", `opportunity ${input.opportunityId}: ${copied.join("; ")}`, "client")
    return { ok: true, copied, byHand: [], pending }
  } catch (err) {
    console.warn("[client team] pitch copy failed", err)
    if (err instanceof GraphReadError && err.status === 403) return fail(403, "AV can't write on this client's site yet. Run the grant line, then press again.")
    await log(code, input.actor, "pitch_files_copied", "failure", err instanceof Error ? err.message : String(err), "client")
    return graphFail(err, "Could not copy the pitch files.")
  }
}
