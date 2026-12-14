/**
 * NB1: make a prospect's channel in the New Business Team and its pitch
 * folders (Q366, Luke 14 Dec: "folders and teams are key for a pitch").
 * Pure orchestration like provisionCampaign: Graph calls and saving are
 * injected, so tests never reach Microsoft.
 *
 * Rules: only ever make things, never rename, move or delete; a channel with
 * the same name already in the Team stops a first run ("link it instead");
 * a retry finishes from the ids already saved and adopts its own channel.
 * NDA prospects get a private channel holding only the people named. Its
 * files live on a separate SharePoint site AV has no grant for, so AV makes
 * no folders there (Q381).
 */
import type { GraphChannel } from "@/lib/m365/links/match"
import type { GraphWriter } from "@/lib/m365/links/write"
import { PITCH_FOLDERS } from "@/lib/newBusiness/opportunity"

export type ProspectTeamsState = {
  channelId: string | null
  channelWebUrl: string | null
  folderItemId: string | null
  folderWebUrl: string | null
}

export type ProspectInput = {
  channelName: string
  description: string
  teamId: string
  sitePath: string
  nda: boolean
  /** Staff emails, already checked. The first is the private channel's owner. */
  people: string[]
  /** What an earlier run saved; null on a first run. */
  existing: ProspectTeamsState | null
}

export type ProspectDeps = {
  writer: GraphWriter
  listChannels(teamId: string): Promise<GraphChannel[]>
  /** Saves progress (status pending). Called before the channel is made. */
  saveProgress(state: ProspectTeamsState): Promise<void>
}

export class ProspectChannelClashError extends Error {}

export type ProspectResult = {
  state: ProspectTeamsState
  madeFolders: number
  reusedFolders: number
  peopleFailed: { email: string; error: string }[]
}

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase()

export async function provisionProspect(input: ProspectInput, deps: ProspectDeps): Promise<ProspectResult> {
  const state: ProspectTeamsState = input.existing ?? { channelId: null, channelWebUrl: null, folderItemId: null, folderWebUrl: null }

  // 1. People into the Team first: a private channel can only hold Team members.
  const peopleFailed: ProspectResult["peopleFailed"] = []
  for (const email of input.people) {
    try {
      await deps.writer.addMember(input.teamId, email)
    } catch (err) {
      peopleFailed.push({ email, error: err instanceof Error ? err.message : "Could not add." })
    }
  }

  // 2. The channel, once.
  if (!state.channelId) {
    const clash = (await deps.listChannels(input.teamId)).find((c) => norm(c.displayName) === norm(input.channelName))
    if (clash && !input.existing) {
      throw new ProspectChannelClashError(`A channel called "${clash.displayName}" is already in the New Business Team. Use "Channels not in AV" on New business home to link it instead.`)
    }
    await deps.saveProgress(state)
    if (clash) {
      // Our own earlier run made it but stopped before saving its id.
      state.channelId = clash.id
      state.channelWebUrl = clash.webUrl
    } else {
      const added = input.people.filter((e) => !peopleFailed.some((f) => f.email === e))
      if (input.nda && !added.length) throw new Error("Nobody could be added to the New Business Team, so the private channel was not made.")
      const ch = await deps.writer.createChannel(
        input.teamId,
        input.channelName,
        `${input.channelName}, new business, made by AssembledView`,
        input.nda ? { privateMembers: added } : undefined,
      )
      state.channelId = ch.id
      state.channelWebUrl = ch.webUrl
    }
    await deps.saveProgress(state)
  }

  // 3. Folders, standard channels only: the channel's folder at the library root, then the pitch folders in it.
  let madeFolders = 0
  let reusedFolders = 0
  if (!input.nda) {
    const siteId = await deps.writer.siteId(input.sitePath)
    if (!state.folderItemId) {
      const f = await deps.writer.ensureFolder(siteId, "root", input.channelName)
      state.folderItemId = f.id
      state.folderWebUrl = f.webUrl
      await deps.saveProgress(state)
    }
    for (const name of PITCH_FOLDERS) {
      const f = await deps.writer.ensureFolder(siteId, state.folderItemId, name)
      if (f.made) madeFolders++
      else reusedFolders++
    }
  }
  return { state, madeFolders, reusedFolders, peopleFailed }
}
