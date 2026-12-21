/**
 * Teams audit and link picker (switch m365_campaign_audit, provisioning
 * certificate). Q420 (Luke, 14 Dec 2026): AV shows what it would change and
 * changes nothing until a person ticks it and presses Fix. Fix renames the
 * channel to "Campaign Name - MBA Number", renames near-miss folders to the
 * template name, and adds missing template folders. Nothing is moved or
 * deleted; folders outside the template are listed and left alone. Every
 * change is logged to m365_provisioning_log.
 */
import "server-only"

import { and, eq, isNotNull, isNull, sql } from "drizzle-orm"

import { getDb } from "@/db"
import { m365Links, mediaPlanMasters } from "@/db/schema"
import { auditCampaign, fixesStillValid, type AuditFix, type CampaignAudit } from "@/lib/m365/links/audit"
import { campaignAndClient, fail, log, preflight, readyCampaignLink, type Fail } from "@/lib/m365/links/campaignFolders.server"
import { provisioningClients } from "@/lib/m365/links/create.server"
import { GraphReadError } from "@/lib/m365/links/graph"
import { isSkippedFolder, mbaFromFolderName } from "@/lib/m365/links/match"
import { activeMove } from "@/lib/m365/links/previousCampaigns.server"
import { insertLinks } from "@/lib/m365/links/store.server"
import { latestCampaignTemplate } from "@/lib/m365/links/templates.server"
import { campaignChannelName, isZzName, zzChannelName } from "@/lib/m365/links/write"

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase()
const active = isNull(m365Links.archivedAt)
const graphFail = (err: unknown, fallback: string): Fail => {
  const status = err instanceof GraphReadError ? err.status : 502
  if (status === 403) return fail(403, `${err instanceof Error ? err.message : fallback} The provisioning app may be missing a permission: see the run note.`)
  return fail(status === 429 ? 429 : 502, err instanceof Error ? err.message : fallback)
}

async function campaignName(mba: string): Promise<string> {
  const [m] = await getDb()
    .select({ name: mediaPlanMasters.campaignName })
    .from(mediaPlanMasters)
    .where(sql`lower(${mediaPlanMasters.mbaNumber}) = lower(${mba})`)
    .limit(1)
  return m?.name?.trim() || mba
}

export type AuditOutcome = ({ ok: true; webUrl: string; channelWebUrl: string | null } & CampaignAudit) | Fail

/** One read of the channel and the campaign folder's children, against the standard. */
export async function campaignTeamsAudit(mba: string): Promise<AuditOutcome> {
  const pre = await preflight()
  if (pre) return pre
  const template = await latestCampaignTemplate()
  if (!template) return fail(503, "Run SQL 0148 first.")
  const target = await readyCampaignLink(mba)
  if (!target) return fail(409, "This campaign isn't linked to its Teams folder.")
  // A campaign in zz Previous Campaigns has an archived channel: nothing to rename or add until Move back.
  if (await activeMove(mba)) return fail(409, "This campaign is in zz Previous Campaigns. Move it back first to check it.")
  const { link } = target
  try {
    const { reader, writer } = provisioningClients()
    const siteId = await writer.siteId(target.sitePath)
    const channel = link.teamId && link.channelId ? (await reader.listChannels(link.teamId)).find((c) => c.id === link.channelId) : undefined
    const children = (await writer.listChildren(siteId, target.itemId)).filter((c) => c.isFolder)
    const name = await campaignName(link.recordKey)
    const audit = auditCampaign({
      // A channel the zz rule renamed (3 months after its end, Q911) keeps its "zz - " name: never offer to undo it.
      expectedChannelName: channel && isZzName(channel.displayName) ? zzChannelName(name, link.recordKey) : campaignChannelName(name, link.recordKey),
      currentName: channel?.displayName ?? link.name,
      hasChannel: Boolean(channel),
      template: template.folders,
      children,
    })
    return { ok: true, webUrl: link.webUrl, channelWebUrl: link.channelWebUrl, ...audit }
  } catch (err) {
    return graphFail(err, "Could not read the channel or its folder.")
  }
}

export type FixOutcome = { ok: true; done: string[]; note: string | null } | Fail

/**
 * Applies the ticked changes, and only those a fresh audit still lists.
 * Folders first (they need no new permission), then the channel name.
 */
export async function fixCampaignTeams(mba: string, picked: AuditFix, actor: string): Promise<FixOutcome> {
  const audit = await campaignTeamsAudit(mba)
  if (!audit.ok) return audit
  const todo = fixesStillValid(audit, picked)
  const target = await readyCampaignLink(mba)
  if (!target) return fail(409, "This campaign isn't linked to its Teams folder.")
  const { link } = target
  const { writer } = provisioningClients()
  const done: string[] = []
  let step = ""
  try {
    const siteId = await writer.siteId(target.sitePath)
    for (const r of todo.renames) {
      step = `renaming "${r.from}"`
      await writer.renameItem(siteId, r.fromId, r.name)
      done.push(`Renamed "${r.from}" to "${r.name}"`)
      await log(link.recordKey, actor, "audit_folder_renamed", "success", `${r.from} -> ${r.name}`)
    }
    for (const name of todo.adds) {
      step = `adding "${name}"`
      const f = await writer.ensureFolder(siteId, target.itemId, name)
      if (f.made) {
        done.push(`Added "${name}"`)
        await log(link.recordKey, actor, "audit_folder_added", "success", name)
      }
    }
    let note: string | null = null
    if (todo.renameChannel && link.teamId && link.channelId) {
      step = "renaming the channel"
      await writer.renameChannel(link.teamId, link.channelId, audit.channel.expected)
      done.push(`Renamed the channel "${audit.channel.current}" to "${audit.channel.expected}"`)
      await log(link.recordKey, actor, "audit_channel_renamed", "success", `${audit.channel.current} -> ${audit.channel.expected}`)
      // Teams renames the channel's folder itself, usually within a minute. Keep AV's copy of the
      // folder's name and address in step with whatever Microsoft shows now.
      const item = await writer.getItem(siteId, target.itemId).catch(() => null)
      const { reader } = provisioningClients()
      const renamed = await reader
        .listChannels(link.teamId)
        .then((all) => all.find((ch) => ch.id === link.channelId))
        .catch(() => undefined)
      await getDb()
        .update(m365Links)
        .set({
          name: item?.name || audit.channel.expected,
          ...(item?.webUrl ? { webUrl: item.webUrl } : {}),
          ...(renamed?.webUrl ? { channelWebUrl: renamed.webUrl } : {}),
          updatedAt: sql`now()`,
        })
        .where(eq(m365Links.id, link.id))
      if (item && norm(item.name) !== norm(audit.channel.expected)) note = "Teams renames the channel's folder a little after the channel. Open the audit again in a minute to see it."
    }
    return { ok: true, done, note }
  } catch (err) {
    const out = graphFail(err, "Could not finish the fix.")
    await log(link.recordKey, actor, "audit_fix", "failure", `${done.length} done before ${step}: ${out.error}`)
    return { ...out, error: done.length ? `${done.join("; ")}. Then, ${step}: ${out.error}` : `While ${step}: ${out.error}` }
  }
}

export type LinkCandidate = { itemId: string; name: string; webUrl: string; channelId: string | null; mbaMatch: boolean; linkedTo: string | null }

async function readCandidates(mbaInput: string) {
  const c = await campaignAndClient(mbaInput)
  if (!c.ok) return c
  const { reader } = provisioningClients()
  const [channels, root] = await Promise.all([reader.listChannels(c.teamId), reader.listRootFolders(c.sitePath)])
  // Any active link on any record, so a folder two client codes share is never offered twice.
  const rows = await getDb()
    .select({ itemId: m365Links.itemId, recordType: m365Links.recordType, recordKey: m365Links.recordKey })
    .from(m365Links)
    .where(and(active, isNotNull(m365Links.itemId)))
  const linked = new Map(rows.map((r) => [r.itemId, r.recordType === "campaign" ? r.recordKey : r.recordType === "client" ? "the client" : "Not a campaign"]))
  const mba = c.mba.toLowerCase()
  const pairs = root.folders
    .filter((f) => !isSkippedFolder(f.name))
    .map((folder) => {
      const named = mbaFromFolderName(folder.name)
      // Already linked, or named for another campaign's MBA (that campaign's folder): shown, never offered.
      const blocked = linked.get(folder.id) ?? (named && named !== mba ? `${named} (by its name)` : null)
      return { folder, channel: channels.find((ch) => norm(ch.displayName) === norm(folder.name)), blocked }
    })
  return { ...c, pairs }
}

/** The client's top folders, each with the channel of the same name if there is one. Linked ones say what they link to; MBA matches first. */
export async function linkCandidates(mbaInput: string): Promise<{ ok: true; mba: string; candidates: LinkCandidate[] } | Fail> {
  try {
    const r = await readCandidates(mbaInput)
    if (!r.ok) return r
    const standard = norm(campaignChannelName(r.campaignName, r.mba))
    const candidates = r.pairs
      .map(({ folder, channel, blocked }) => ({
        itemId: folder.id,
        name: folder.name,
        webUrl: folder.webUrl,
        channelId: channel?.id ?? null,
        mbaMatch: mbaFromFolderName(folder.name) === r.mba.toLowerCase() || norm(folder.name) === standard,
        linkedTo: blocked,
      }))
      .sort((a, b) => Number(b.mbaMatch) - Number(a.mbaMatch) || a.name.localeCompare(b.name))
    return { ok: true, mba: r.mba, candidates }
  } catch (err) {
    return graphFail(err, "Could not read the client's Team.")
  }
}

/**
 * Links the picked folder (and its channel, when one has the same name) to
 * the campaign. The pick is looked up in a fresh read of the client's own
 * site, so only a free folder there can be linked. Nothing is made or changed
 * in Microsoft 365.
 */
export async function linkPickedFolder(mbaInput: string, itemId: string, actor: string): Promise<{ ok: true; name: string } | Fail> {
  let mba = mbaInput
  try {
    const r = await readCandidates(mbaInput)
    if (!r.ok) return r
    mba = r.mba
    const pick = r.pairs.find((p) => p.folder.id === itemId && !p.blocked)
    if (!pick) return fail(409, "That folder is no longer free to link. Refresh the list.")
    const { folder, channel } = pick
    const stored = await insertLinks(
      [
        {
          recordType: "campaign",
          recordKey: r.mba,
          clientCode: r.code,
          teamId: r.teamId,
          channelId: channel?.id ?? null,
          driveId: folder.driveId || null,
          itemId: folder.id,
          name: folder.name,
          webUrl: folder.webUrl,
          channelWebUrl: channel?.webUrl ?? null,
        },
      ],
      "person",
      actor,
    )
    if (!stored) return fail(409, "This campaign already has a link. Refresh the page.")
    await log(r.mba, actor, "folder_linked", "success", channel ? `${folder.name} (with its channel)` : `${folder.name} (folder only)`)
    return { ok: true, name: folder.name }
  } catch (err) {
    const out = graphFail(err, "Could not link the folder.")
    await log(mba, actor, "folder_linked", "failure", out.error)
    return out
  }
}
