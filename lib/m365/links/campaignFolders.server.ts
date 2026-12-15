/**
 * Campaign path phase B (switch m365_campaign_create, provisioning
 * certificate): count a linked campaign's template folders, add the missing
 * ones, and link a channel that already has the campaign's name. Nothing
 * here renames, moves or deletes in Microsoft 365 (renames live only in the
 * Teams audit's Fix, campaignAudit.server.ts); every write is logged to
 * m365_provisioning_log.
 */
import "server-only"

import { and, eq, isNull, sql } from "drizzle-orm"

import { getDb } from "@/db"
import { clients, m365Links, m365ProvisioningLog, mediaPlanMasters } from "@/db/schema"
import { missingTemplateFolders } from "@/lib/m365/links/folderTemplate"
import { LINKS_STATUS_MARKER, missingWriteEnv, provisioningClients } from "@/lib/m365/links/create.server"
import { GraphReadError } from "@/lib/m365/links/graph"
import { sitePathOf } from "@/lib/m365/links/scan"
import { insertLinks } from "@/lib/m365/links/store.server"
import { latestCampaignTemplate } from "@/lib/m365/links/templates.server"
import { campaignChannelName } from "@/lib/m365/links/write"
import { isMarkerApplied } from "@/lib/db/markers"

/** clientCode: the client still needs its Team linked (the picker offers that first). */
export type Fail = { ok: false; status: number; error: string; clientCode?: string }
export const fail = (status: number, error: string): Fail => ({ ok: false, status, error })
const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase()
const active = isNull(m365Links.archivedAt)

export async function log(
  mba: string,
  actor: string,
  action: string,
  outcome: "success" | "failure" | "skipped",
  error?: string,
  entityType: "campaign" | "client" = "campaign",
) {
  try {
    await getDb().insert(m365ProvisioningLog).values({ entityType, entityId: mba, action, actor, outcome, error: error ?? null })
  } catch (err) {
    console.error("[m365 phase B] log write failed", err)
  }
}

export async function preflight(): Promise<Fail | null> {
  const missing = missingWriteEnv()
  if (missing.length) return fail(503, `Microsoft 365 writes need the provisioning certificate. Missing: ${missing.join(", ")}.`)
  if (!(await isMarkerApplied(LINKS_STATUS_MARKER))) return fail(503, "Run SQL 0148 and 0149 first.")
  return null
}

export async function readyCampaignLink(mba: string) {
  const [link] = await getDb()
    .select()
    .from(m365Links)
    .where(and(active, eq(m365Links.recordType, "campaign"), sql`lower(${m365Links.recordKey}) = lower(${mba})`))
    .limit(1)
  const sitePath = sitePathOf(link?.webUrl)
  return link && (link.status ?? "ready") === "ready" && link.itemId && sitePath ? { link, sitePath, itemId: link.itemId } : null
}

export type FolderCheck = { ok: true; total: number; have: number; missing: string[] } | Fail

/** "11 of 13 folders": one Graph list of the campaign folder's children against the latest template. */
export async function campaignFolderCheck(mba: string): Promise<FolderCheck> {
  const pre = await preflight()
  if (pre) return pre
  const template = await latestCampaignTemplate()
  if (!template) return fail(503, "Run SQL 0148 first.")
  const target = await readyCampaignLink(mba)
  if (!target) return fail(409, "This campaign isn't linked to its Teams folder.")
  try {
    const { writer } = provisioningClients()
    const siteId = await writer.siteId(target.sitePath)
    const have = await writer.listChildFolderNames(siteId, target.itemId)
    const missing = missingTemplateFolders(template.folders, have)
    return { ok: true, total: template.folders.length, have: template.folders.length - missing.length, missing }
  } catch (err) {
    return fail(err instanceof GraphReadError && err.status === 429 ? 429 : 502, err instanceof Error ? err.message : "Could not read the folder.")
  }
}

/**
 * Makes the template folders the person saw listed as missing, and only
 * those still missing now. A folder already there is reused, never replaced.
 */
export async function addMissingCampaignFolders(mba: string, names: string[], actor: string): Promise<{ ok: true; made: string[] } | Fail> {
  const check = await campaignFolderCheck(mba)
  if (!check.ok) return check
  const want = new Set(names.map((n) => n.trim().toLowerCase()))
  const todo = check.missing.filter((m) => want.has(m.trim().toLowerCase()))
  if (todo.length === 0) return { ok: true, made: [] }
  const target = await readyCampaignLink(mba)
  if (!target) return fail(409, "This campaign isn't linked to its Teams folder.")
  const { writer } = provisioningClients()
  const made: string[] = []
  try {
    const siteId = await writer.siteId(target.sitePath)
    for (const name of todo) {
      const f = await writer.ensureFolder(siteId, target.itemId, name)
      if (f.made) made.push(name)
    }
    await log(mba, actor, "template_folders_added", "success", made.join(", ") || "none needed")
    return { ok: true, made }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not add the folders."
    await log(mba, actor, "template_folders_added", "failure", `${made.length} made before: ${message}`)
    return fail(err instanceof GraphReadError && err.status === 429 ? 429 : 502, made.length ? `Made ${made.join(", ")}, then: ${message}` : message)
  }
}

/** The campaign, its client's Team link and site, and a refusal when it already has a link. */
export async function campaignAndClient(mbaInput: string): Promise<
  | { ok: true; mba: string; campaignName: string; code: string; teamId: string; sitePath: string }
  | Fail
> {
  const pre = await preflight()
  if (pre) return pre
  const db = getDb()
  const [master] = await db
    .select({ mba: mediaPlanMasters.mbaNumber, campaignName: mediaPlanMasters.campaignName, code: clients.mbaidentifier })
    .from(mediaPlanMasters)
    .leftJoin(clients, eq(clients.id, mediaPlanMasters.clientId))
    .where(sql`lower(${mediaPlanMasters.mbaNumber}) = lower(${mbaInput})`)
    .limit(1)
  if (!master) return fail(404, "Campaign not found.")
  const mba = master.mba
  const code = (master.code ?? "").trim().toLowerCase()
  const [clientLink] = code
    ? await db.select().from(m365Links).where(and(active, eq(m365Links.recordType, "client"), eq(m365Links.recordKey, code))).limit(1)
    : []
  const sitePath = sitePathOf(clientLink?.webUrl)
  if (!code || !clientLink?.teamId || !sitePath) {
    // clientCode only when there is no client link at all: a link with a bad address needs fixing on Admin > M365 reconciliation.
    return {
      ...fail(409, "This client isn't linked to its Team yet. Link it on the client page or on Admin > M365 reconciliation first."),
      clientCode: code && !clientLink ? code : undefined,
    }
  }
  const [existing] = await db
    .select({ id: m365Links.id })
    .from(m365Links)
    .where(and(active, eq(m365Links.recordType, "campaign"), sql`lower(${m365Links.recordKey}) = lower(${mba})`))
    .limit(1)
  if (existing) return fail(409, "This campaign already has a link. Unlink it on Admin > M365 reconciliation first.")
  return { ok: true, mba, campaignName: master.campaignName?.trim() || mba, code, teamId: clientLink.teamId, sitePath }
}

export type ChannelChoice = { id: string; name: string }
export type LinkExistingOutcome = { ok: true; name: string } | (Fail & { choices?: ChannelChoice[] })

/**
 * "Link this channel instead": after Set up in Teams found a channel with the
 * campaign's name already in the client's Team, link that channel and its
 * folder to the campaign (linked by a person, ready). Nothing is made.
 */
export async function linkExistingChannel(mbaInput: string, actor: string, channelId?: string): Promise<LinkExistingOutcome> {
  const c = await campaignAndClient(mbaInput)
  if (!c.ok) return c
  const { mba, code, sitePath } = c
  const db = getDb()

  const name = campaignChannelName(c.campaignName, mba)
  try {
    const { reader } = provisioningClients()
    const matches = (await reader.listChannels(c.teamId)).filter((ch) => norm(ch.displayName) === norm(name))
    if (matches.length === 0) return fail(404, `No channel called "${name}" in this client's Team.`)
    const channel = channelId ? matches.find((ch) => ch.id === channelId) : matches.length === 1 ? matches[0] : null
    if (!channel) return { ...fail(409, "More than one channel has this name. Pick one."), choices: matches.map((ch) => ({ id: ch.id, name: ch.displayName })) }
    const root = await reader.listRootFolders(sitePath)
    const folder = root.folders.find((f) => norm(f.name) === norm(channel.displayName))
    if (!folder) return fail(409, "The channel's folder isn't in the library yet. Open the channel's Files tab in Teams once, then try again.")
    const [taken] = await db.select({ id: m365Links.id }).from(m365Links).where(and(active, eq(m365Links.itemId, folder.id))).limit(1)
    if (taken) return fail(409, "That channel's folder is already linked to something else. Unlink it first.")
    const stored = await insertLinks(
      [
        {
          recordType: "campaign",
          recordKey: mba,
          clientCode: code,
          teamId: c.teamId,
          channelId: channel.id,
          driveId: folder.driveId || null,
          itemId: folder.id,
          name: folder.name,
          webUrl: folder.webUrl,
          channelWebUrl: channel.webUrl,
        },
      ],
      "person",
      actor,
    )
    if (!stored) return fail(409, "This campaign already has a link. Refresh the page.")
    await log(mba, actor, "channel_linked", "success", channel.displayName)
    return { ok: true, name: channel.displayName }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not link the channel."
    await log(mba, actor, "channel_linked", "failure", message)
    return fail(err instanceof GraphReadError && err.status === 429 ? 429 : 502, message)
  }
}
