/**
 * Phase 1: make a campaign's Teams channel, its folder and the template
 * folders inside it, then add the campaign team. Pure orchestration: Graph
 * calls, saving and logging are injected, so tests never reach Microsoft.
 *
 * Rules (plan section 6.2): never rename, move or delete anything; a channel
 * with the same name already in the Team stops the run before anything is
 * made ("link it instead"); a half-made campaign finishes on retry from the
 * ids already saved, never making a second channel.
 */
import type { GraphChannel } from "@/lib/m365/links/match"
import { campaignChannelName, type GraphWriter, type MadeFolder } from "@/lib/m365/links/write"

export type CampaignLinkState = {
  channelId: string | null
  channelWebUrl: string | null
  itemId: string | null
  driveId: string | null
  webUrl: string | null
  name: string
}

export type ProvisionInput = {
  mba: string
  campaignName: string
  client: { code: string; teamId: string; sitePath: string }
  folders: string[]
  /** Staff emails, already checked. */
  people: string[]
  /** What an earlier run saved, when retrying. */
  existing: CampaignLinkState | null
}

export type ProvisionDeps = {
  writer: GraphWriter
  listChannels(teamId: string): Promise<GraphChannel[]>
  /** Saves progress (status pending) after each thing is made. */
  saveProgress(state: CampaignLinkState): Promise<void>
  follow(email: string): Promise<void>
  log(action: string, outcome: "success" | "failure" | "skipped", error?: string): Promise<void>
}

export class ChannelClashError extends Error {}

export type ProvisionResult = { state: CampaignLinkState; madeFolders: number; reusedFolders: number; peopleAdded: string[]; peopleFailed: { email: string; error: string }[] }

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase()

export async function provisionCampaign(input: ProvisionInput, deps: ProvisionDeps): Promise<ProvisionResult> {
  const name = input.existing?.name || campaignChannelName(input.campaignName, input.mba)
  const state: CampaignLinkState = input.existing ?? { channelId: null, channelWebUrl: null, itemId: null, driveId: null, webUrl: null, name }

  // 1. The channel (only once). The pending row is saved BEFORE the channel
  // is made, so a run that dies between the two leaves a row to resume from.
  if (!state.channelId) {
    const clash = (await deps.listChannels(input.client.teamId)).find((c) => norm(c.displayName) === norm(name))
    // A fresh run only claims its row once it knows the name is free, so a
    // channel someone made by hand is never adopted later.
    if (!clash && !input.existing) await deps.saveProgress(state)
    if (clash && input.existing) {
      // Our own earlier run made it (same name, which ends in the MBA) but stopped before saving its id: adopt it.
      state.channelId = clash.id
      state.channelWebUrl = clash.webUrl
      await deps.saveProgress(state)
      await deps.log("channel_create", "skipped", "made by an earlier run, adopted")
    } else if (clash) {
      await deps.log("channel_clash", "skipped", name)
      throw new ChannelClashError(`A channel called "${clash.displayName}" is already in this client's Team. Link it on Admin > M365 reconciliation instead.`)
    } else {
      const ch = await deps.writer.createChannel(input.client.teamId, name, `${input.campaignName} (${input.mba}), made by AssembledView`)
      state.channelId = ch.id
      state.channelWebUrl = ch.webUrl
      await deps.saveProgress(state)
      await deps.log("channel_create", "success")
    }
  }

  // 2. The channel's folder at the library root (Teams keeps channel files in a folder of the same name).
  const siteId = await deps.writer.siteId(input.client.sitePath)
  let root: MadeFolder
  if (!state.itemId) {
    const f = await deps.writer.ensureFolder(siteId, "root", name)
    root = f
    state.itemId = f.id
    state.driveId = f.driveId || null
    state.webUrl = f.webUrl
    await deps.saveProgress(state)
    await deps.log("channel_folder", f.made ? "success" : "skipped", f.made ? undefined : "already there, reused")
  } else {
    root = { id: state.itemId, name, webUrl: state.webUrl ?? "", driveId: state.driveId ?? "" }
  }

  // 3. The template folders inside it. Existing ones are reused, never replaced.
  let madeFolders = 0
  let reusedFolders = 0
  for (const folder of input.folders) {
    const f = await deps.writer.ensureFolder(siteId, root.id, folder)
    if (f.made) madeFolders++
    else reusedFolders++
  }
  await deps.log("template_folders", "success", `${madeFolders} made, ${reusedFolders} already there`)

  // 4. The campaign team: into the client's Team, and following the campaign in AV. One failure does not stop the rest.
  const peopleAdded: string[] = []
  const peopleFailed: { email: string; error: string }[] = []
  for (const email of input.people) {
    try {
      await deps.writer.addMember(input.client.teamId, email)
      await deps.follow(email)
      peopleAdded.push(email)
    } catch (err) {
      const error = err instanceof Error ? err.message : "Could not add."
      peopleFailed.push({ email, error })
      await deps.log("team_member", "failure", `${email}: ${error}`)
    }
  }
  return { state, madeFolders, reusedFolders, peopleAdded, peopleFailed }
}
