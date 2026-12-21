/**
 * Phase 0 matcher (pure): pairs what is already in Microsoft 365 with AV.
 *
 * - A client Team is named "<Client name>-<code>" and its site is
 *   /sites/cli-<code>. The code is the part after the last hyphen.
 * - A campaign is a folder at the root of the client's library whose name
 *   ends with the MBA number ("GIG July-August FY27 - golf024"), any case.
 *   Its channel is the channel with the same name.
 * - General, "zz ..." folders and folders a person marked "not a campaign"
 *   are left out of the to-do list. Two folders ending with the same MBA are
 *   never linked automatically: a person picks.
 *
 * Nothing here calls Microsoft or the database.
 */

export type GraphTeam = { id: string; displayName: string }
export type GraphChannel = { id: string; displayName: string; webUrl: string | null }
export type GraphFolder = { id: string; name: string; webUrl: string; driveId: string }

export type TeamContents = {
  code: string
  team: GraphTeam
  siteUrl: string
  channels: GraphChannel[]
  folders: GraphFolder[]
}

export type ClientMatch = {
  code: string
  teamId: string
  teamName: string
  siteUrl: string
  driveId: string | null
  generalChannelUrl: string | null
}

export type CampaignMatch = {
  mba: string
  code: string
  teamId: string
  folder: GraphFolder
  channel: GraphChannel | null
}

export type UnmatchedFolder = {
  code: string
  teamId: string
  folder: GraphFolder
  channel: GraphChannel | null
  /** The MBA-like ending of the name, when there is one. */
  mbaInName: string | null
  reason: "no_mba_in_name" | "mba_not_in_av" | "same_mba_twice" | "campaign_already_linked"
}

/** Code at the end of a Team name: "Golf Australia-golf" gives "golf". Lower case letters only. */
export function codeFromTeamName(displayName: string): string | null {
  const m = /-\s*([A-Za-z]{2,12})\s*$/.exec(displayName)
  return m ? m[1].toLowerCase() : null
}

/** MBA-like ending of a folder name: "Social Boosting - BICAU003" gives "bicau003". */
export function mbaFromFolderName(name: string): string | null {
  const m = /(?:^|[\s\-_])([A-Za-z]{2,}\d{3,})\s*$/.exec(name)
  return m ? m[1].toLowerCase() : null
}

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase()

export function isSkippedFolder(name: string): boolean {
  const n = norm(name)
  // zz Previous Campaigns, zz Legacy and the like; a campaign's own "zz - <name> - <mba>" folder (Q911) is still a campaign.
  return n === "general" || (n.startsWith("zz") && !/^zz\s*-\s/.test(n))
}

/** Teams whose name ends with a code AV knows, and the rest. */
export function splitTeams(teams: GraphTeam[], avCodes: Iterable<string>) {
  const codes = new Set(Array.from(avCodes, (c) => c.trim().toLowerCase()))
  const byCode = new Map<string, GraphTeam[]>()
  const unmatched: GraphTeam[] = []
  for (const t of teams) {
    const code = codeFromTeamName(t.displayName)
    if (code && codes.has(code)) byCode.set(code, [...(byCode.get(code) ?? []), t])
    else unmatched.push(t)
  }
  const matched: { code: string; team: GraphTeam }[] = []
  for (const [code, list] of byCode) {
    // Two Teams claiming one code: a person decides.
    if (list.length === 1) matched.push({ code, team: list[0] })
    else unmatched.push(...list)
  }
  return { matched, unmatched }
}

/**
 * Campaign folders in one client's library against AV's MBA numbers.
 * `avMbas` maps lower MBA to AV's own spelling. `skipItemIds` are folders a
 * person marked "not a campaign"; `linkedMbas` are campaigns already linked
 * (lower), which are never matched again.
 */
export function matchCampaignFolders(
  contents: TeamContents,
  avMbas: Map<string, string>,
  skipItemIds: Set<string> = new Set(),
  linkedMbas: Set<string> = new Set(),
): { matched: CampaignMatch[]; unmatched: UnmatchedFolder[] } {
  const channelByName = new Map(contents.channels.map((c) => [norm(c.displayName), c]))
  const candidates = contents.folders.filter((f) => !isSkippedFolder(f.name) && !skipItemIds.has(f.id))
  const count = new Map<string, number>()
  for (const f of candidates) {
    const mba = mbaFromFolderName(f.name)
    if (mba) count.set(mba, (count.get(mba) ?? 0) + 1)
  }

  const matched: CampaignMatch[] = []
  const unmatched: UnmatchedFolder[] = []
  for (const folder of candidates) {
    const channel = channelByName.get(norm(folder.name)) ?? null
    const mbaInName = mbaFromFolderName(folder.name)
    const base = { code: contents.code, teamId: contents.team.id, folder, channel, mbaInName }
    if (!mbaInName) unmatched.push({ ...base, reason: "no_mba_in_name" })
    else if (!avMbas.has(mbaInName)) unmatched.push({ ...base, reason: "mba_not_in_av" })
    else if ((count.get(mbaInName) ?? 0) > 1) unmatched.push({ ...base, reason: "same_mba_twice" })
    else if (linkedMbas.has(mbaInName)) unmatched.push({ ...base, reason: "campaign_already_linked" })
    else matched.push({ mba: avMbas.get(mbaInName)!, code: contents.code, teamId: contents.team.id, folder, channel })
  }
  // A folder already linked to its own campaign is not a to-do.
  return { matched, unmatched: unmatched.filter((u) => u.reason !== "campaign_already_linked") }
}

export function clientMatchFor(contents: TeamContents): ClientMatch {
  const general = contents.channels.find((c) => norm(c.displayName) === "general") ?? null
  return {
    code: contents.code,
    teamId: contents.team.id,
    teamName: contents.team.displayName,
    siteUrl: contents.siteUrl,
    driveId: contents.folders[0]?.driveId ?? null,
    generalChannelUrl: general?.webUrl ?? null,
  }
}
