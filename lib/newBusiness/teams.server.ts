/**
 * NB1 server side of a prospect's Teams channel: finds the New Business Team,
 * runs provisionProspect with real Graph calls on the provisioning
 * certificate, and keeps the opportunity's teams_* columns up to date. Also
 * lists New Business channels not yet in AV and links one (read only in
 * Microsoft 365). Never renames, moves or deletes anything there.
 */
import "server-only"

import { getDb } from "@/db"
import { isUniqueViolation } from "@/lib/db/pgError"
import { missingWriteEnv, provisioningClients } from "@/lib/m365/links/create.server"
import { GraphReadError } from "@/lib/m365/links/graph"
import type { GraphChannel } from "@/lib/m365/links/match"
import type { DriveChild } from "@/lib/m365/links/write"
import { prospectChannelName, sameNameKey } from "@/lib/newBusiness/opportunity"
import { claimTeamsRun, createOpportunity, finishTeamsRun, getOpportunity, linkedChannelIds, setOpportunityTeams } from "@/lib/newBusiness/store.server"
import { ProspectChannelClashError, provisionProspect, type ProspectTeamsState } from "@/lib/newBusiness/teams"

/** The New Business Team (M365 check, 9 Dec). */
export const NB_TEAM_NAME = "New Business"
export const NB_SITE_PATH = "/sites/NewBusiness"

type Fail = { ok: false; status: number; error: string }

function envFail(): Fail | null {
  const missing = missingWriteEnv()
  return missing.length ? { ok: false, status: 503, error: `Microsoft 365 needs the provisioning certificate. Missing: ${missing.join(", ")}.` } : null
}

async function nbTeam(reader: ReturnType<typeof provisioningClients>["reader"]): Promise<{ id: string; displayName: string } | Fail> {
  const team = (await reader.listTeams()).find((t) => t.displayName.trim().toLowerCase() === NB_TEAM_NAME.toLowerCase())
  return team ?? { ok: false, status: 409, error: `No Team called "${NB_TEAM_NAME}" was found.` }
}

function graphFail(err: unknown, fallback: string): Fail {
  const message = err instanceof Error ? err.message : fallback
  if (err instanceof ProspectChannelClashError) return { ok: false, status: 409, error: message }
  if (err instanceof GraphReadError) return { ok: false, status: err.status === 429 ? 429 : 502, error: message }
  console.error("[new business teams]", err)
  return { ok: false, status: 500, error: message }
}

export type TeamsOutcome = { ok: true; madeFolders: number; reusedFolders: number; peopleFailed: { email: string; error: string }[] } | Fail

/** Makes (or finishes) the opportunity's channel and folders. people = staff emails, already checked. */
export async function setUpProspectInTeams(id: number, people: string[]): Promise<TeamsOutcome> {
  const db = getDb()
  const found = await getOpportunity(db, id)
  if (!found) return { ok: false, status: 404, error: "Opportunity not found." }
  const o = found.row
  if (o.teamsStatus === "ready" || o.teamsStatus === "linked") return { ok: false, status: 409, error: "This opportunity already has its channel." }
  const bad = envFail()
  if (bad) return bad
  if (!(await claimTeamsRun(db, id))) return { ok: false, status: 409, error: "The channel is being set up already. Refresh in a minute." }

  // team_id is written only by saveProgress, just before the channel is made: with it set, an earlier
  // run reached that point, so a same-named channel is ours to adopt. Without it, a clash stops.
  const existing: ProspectTeamsState | null = o.teamId
    ? { channelId: o.channelId, channelWebUrl: o.channelWebUrl, folderItemId: o.folderItemId, folderWebUrl: o.folderWebUrl }
    : null
  let saved = existing !== null
  try {
    const { reader, writer } = provisioningClients()
    let teamId = o.teamId
    if (!teamId) {
      const team = await nbTeam(reader)
      if ("ok" in team) {
        await finishTeamsRun(db, id, { teamsStatus: "none", teamsError: team.error })
        return team
      }
      teamId = team.id
    }
    const result = await provisionProspect(
      { channelName: prospectChannelName(o.name) || `Prospect ${id}`, teamId, sitePath: NB_SITE_PATH, nda: o.nda, people, existing },
      {
        writer,
        listChannels: (t) => reader.listChannels(t),
        saveProgress: async (st) => {
          await setOpportunityTeams(db, id, { ...st, teamId, teamsStatus: "pending", teamsError: null })
          saved = true
        },
      },
    )
    await finishTeamsRun(db, id, { teamsStatus: "ready", teamsError: null })
    return { ok: true, madeFolders: result.madeFolders, reusedFolders: result.reusedFolders, peopleFailed: result.peopleFailed }
  } catch (err) {
    const fail = isUniqueViolation(err, "opportunities_channel_uq")
      ? { ok: false as const, status: 409, error: "That channel is already linked to another opportunity." }
      : graphFail(err, "The set-up failed.")
    // Nothing saved yet (a clash, or Microsoft failed before the channel step): back to none, so a retry starts fresh.
    await finishTeamsRun(db, id, { teamsStatus: saved ? "failed" : "none", teamsError: fail.error.slice(0, 1000) })
    return fail
  }
}

/**
 * Links a New Business channel that is already there to this opportunity, and its folder if
 * there is one: the picked channel, or (no channelId) the one with the opportunity's name.
 * Reads Microsoft 365 only.
 */
export async function linkChannel(id: number, channelId?: string): Promise<{ ok: true; name: string } | Fail> {
  const db = getDb()
  const found = await getOpportunity(db, id)
  if (!found) return { ok: false, status: 404, error: "Opportunity not found." }
  const o = found.row
  if (o.teamsStatus === "ready" || o.teamsStatus === "linked") return { ok: false, status: 409, error: "This opportunity already has its channel." }
  const list = await listUnlinkedChannels()
  if (!list.ok) return list
  const want = sameNameKey(prospectChannelName(o.name) || o.name)
  const ch = channelId ? list.channels.find((c) => c.id === channelId) : list.channels.find((c) => sameNameKey(c.displayName) === want)
  if (!ch) {
    return channelId
      ? { ok: false, status: 404, error: "That channel is not free to link any more. Refresh the page." }
      : { ok: false, status: 404, error: `No channel called "${o.name}" in the New Business Team is free to link.` }
  }
  if (!(await claimTeamsRun(db, id))) return { ok: false, status: 409, error: "The channel is being set up already. Refresh in a minute." }
  try {
    const { reader } = provisioningClients()
    const team = await nbTeam(reader)
    if ("ok" in team) {
      await finishTeamsRun(db, id, { teamsStatus: o.teamsStatus, teamsError: team.error })
      return team
    }
    const { folders } = await reader.listRootFolders(NB_SITE_PATH)
    const folder = folders.find((f) => sameNameKey(f.name) === sameNameKey(ch.displayName))
    await finishTeamsRun(db, id, {
      teamsStatus: "linked",
      teamsError: null,
      teamId: team.id,
      channelId: ch.id,
      channelWebUrl: ch.webUrl,
      folderItemId: folder?.id ?? null,
      folderWebUrl: folder?.webUrl ?? null,
    })
    return { ok: true, name: ch.displayName }
  } catch (err) {
    const fail = isUniqueViolation(err, "opportunities_channel_uq")
      ? { ok: false as const, status: 409, error: "That channel is already linked to another opportunity." }
      : graphFail(err, "Could not link the channel.")
    await finishTeamsRun(db, id, { teamsStatus: o.teamsStatus, teamsError: fail.error.slice(0, 1000) })
    return fail
  }
}

export type ChannelFiles =
  | { ok: true; items: { id: string; name: string; isFolder: boolean; size: number; webUrl: string; modified: string | null; children: DriveChild[] | null }[] }
  | Fail

/** The opportunity's folder: what is in it, and one level into each subfolder (up to 12). Reads only. */
export async function listChannelFiles(folderItemId: string): Promise<ChannelFiles> {
  const bad = envFail()
  if (bad) return bad
  try {
    const { writer } = provisioningClients()
    const siteId = await writer.siteId(NB_SITE_PATH)
    const top = (await writer.listChildren(siteId, folderItemId)).sort((a, b) => Number(b.isFolder) - Number(a.isFolder) || a.name.localeCompare(b.name))
    const inside = await Promise.all(
      top.map((c, i) => (c.isFolder && i < 12 ? writer.listChildren(siteId, c.id).then((k) => k.sort((a, b) => a.name.localeCompare(b.name))) : Promise.resolve(null))),
    )
    return { ok: true, items: top.map((c, i) => ({ id: c.id, name: c.name, isFolder: c.isFolder, size: c.size, webUrl: c.webUrl, modified: c.modified, children: inside[i] })) }
  } catch (err) {
    return graphFail(err, "Could not read the folder.")
  }
}

const SKIP = /^(general|zz)/i

/** New Business channels with no opportunity in AV (not General, not the Team's own renamed General, not zz archive channels). */
export async function listUnlinkedChannels(): Promise<{ ok: true; channels: GraphChannel[] } | Fail> {
  const bad = envFail()
  if (bad) return bad
  try {
    const { reader } = provisioningClients()
    const team = await nbTeam(reader)
    if ("ok" in team) return team
    const linked = await linkedChannelIds(getDb())
    const channels = (await reader.listChannels(team.id)).filter(
      (c) => !linked.has(c.id) && !SKIP.test(c.displayName.trim()) && c.displayName.trim().toLowerCase() !== team.displayName.trim().toLowerCase(),
    )
    return { ok: true, channels: channels.sort((a, b) => a.displayName.localeCompare(b.displayName)) }
  } catch (err) {
    return graphFail(err, "Could not read the New Business Team.")
  }
}

/** "Create opportunity from this channel": a Lead named after the channel, linked to it and its folder. Reads Microsoft 365 only. */
export async function createFromChannel(channelId: string, actor: string): Promise<{ ok: true; id: number } | Fail> {
  const list = await listUnlinkedChannels()
  if (!list.ok) return list
  const ch = list.channels.find((c) => c.id === channelId)
  if (!ch) return { ok: false, status: 404, error: "That channel is not in the list any more. Refresh the page." }
  try {
    const { reader } = provisioningClients()
    const team = await nbTeam(reader)
    if ("ok" in team) return team
    const { folders } = await reader.listRootFolders(NB_SITE_PATH)
    const folder = folders.find((f) => sameNameKey(f.name) === sameNameKey(ch.displayName))
    const name = ch.displayName.trim().slice(0, 120)
    const saved = await createOpportunity(getDb(), { name }, actor, {
      teamsStatus: "linked",
      teamId: team.id,
      channelId: ch.id,
      channelWebUrl: ch.webUrl,
      folderItemId: folder?.id ?? null,
      folderWebUrl: folder?.webUrl ?? null,
    })
    return saved
  } catch (err) {
    if (isUniqueViolation(err, "opportunities_channel_uq")) return { ok: false, status: 409, error: "That channel was just linked. Refresh the page." }
    return graphFail(err, "Could not link the channel.")
  }
}
