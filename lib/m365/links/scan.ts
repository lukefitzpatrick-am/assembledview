/**
 * Phase 0 scan: reads Microsoft 365 (read only), matches it to AV and returns
 * the new links to store plus a to-do list for a person. Never touches a
 * link that already exists, whoever made it. No database access here: the
 * route loads AV data and existing links, and stores `inserts`.
 */
import { GraphReadError, type GraphReader } from "@/lib/m365/links/graph"
import { siteUrlForClient } from "@/lib/m365/siteUrlForClient"
import {
  clientMatchFor,
  matchCampaignFolders,
  splitTeams,
  type GraphTeam,
  type UnmatchedFolder,
} from "@/lib/m365/links/match"

export type LinkRecordType = "client" | "campaign" | "not_a_campaign" | "not_a_client"

export type ActiveLink = {
  recordType: LinkRecordType
  recordKey: string
  itemId: string | null
  teamId?: string | null
  webUrl?: string
}

export type NewLink = {
  recordType: LinkRecordType
  recordKey: string
  clientCode: string
  teamId: string | null
  channelId: string | null
  driveId: string | null
  itemId: string | null
  name: string
  webUrl: string
  channelWebUrl: string | null
}

export type ScanReport = {
  teamsSeen: number
  newClientLinks: number
  newCampaignLinks: number
  unmatchedTeams: GraphTeam[]
  unmatchedFolders: UnmatchedFolder[]
  avClientsWithoutTeam: string[]
  errors: { code: string; teamName: string; message: string }[]
}

export async function scanM365(input: {
  reader: GraphReader
  /** Lower client codes in AV. */
  avCodes: string[]
  /** Every AV MBA number, as AV spells it. */
  avMbas: string[]
  existing: ActiveLink[]
}): Promise<{ inserts: NewLink[]; report: ScanReport }> {
  const lowerMbas = new Map(input.avMbas.map((m) => [m.trim().toLowerCase(), m]))
  const linked = (type: LinkRecordType) =>
    new Set(input.existing.filter((l) => l.recordType === type).map((l) => l.recordKey.toLowerCase()))
  const linkedClients = linked("client")
  const linkedCampaigns = linked("campaign")
  const skipItemIds = new Set(
    input.existing.filter((l) => l.recordType !== "client" && l.itemId).map((l) => l.itemId as string),
  )

  const teams = await input.reader.listTeams()
  const split = splitTeams(teams, input.avCodes)
  // A Team a person linked to a client is read through its stored site address.
  const personTeams = new Map<string, { code: string; sitePath: string }>()
  for (const l of input.existing) {
    const sitePath = l.recordType === "client" && l.teamId ? sitePathOf(l.webUrl) : null
    if (sitePath && l.teamId) personTeams.set(l.teamId, { code: l.recordKey.toLowerCase(), sitePath })
  }
  // Matched Teams keep being read on every scan; a stored link's code and site win.
  const matched = [
    ...split.matched.map((m) => {
      const p = personTeams.get(m.team.id)
      return { code: p?.code ?? m.code, team: m.team, sitePath: p?.sitePath ?? (siteUrlForClient(m.code) as string) }
    }),
    ...split.unmatched.flatMap((team) => {
      const p = personTeams.get(team.id)
      return p ? [{ code: p.code, team, sitePath: p.sitePath }] : []
    }),
  ]
  // Teams a person marked "not a client" (Assembled Media, New Business ...) leave the to-do list.
  const hidden = new Set(input.existing.filter((l) => l.recordType === "not_a_client").map((l) => l.recordKey))
  const unmatched = split.unmatched.filter((t) => !personTeams.has(t.id) && !hidden.has(t.id))
  const inserts: NewLink[] = []
  const unmatchedFolders: UnmatchedFolder[] = []
  const errors: ScanReport["errors"] = []

  const readTeam = async ({ code, team, sitePath }: (typeof matched)[number]) => {
    try {
      const [channels, root] = await Promise.all([input.reader.listChannels(team.id), input.reader.listRootFolders(sitePath)])
      const contents = { code, team, siteUrl: root.siteUrl, channels, folders: root.folders }
      if (!linkedClients.has(code)) {
        const c = clientMatchFor(contents)
        inserts.push({
          recordType: "client",
          recordKey: code,
          clientCode: code,
          teamId: c.teamId,
          channelId: null,
          driveId: c.driveId,
          itemId: null,
          name: c.teamName,
          webUrl: c.siteUrl,
          channelWebUrl: c.generalChannelUrl,
        })
      }
      const result = matchCampaignFolders(contents, lowerMbas, skipItemIds, linkedCampaigns)
      for (const m of result.matched) {
        inserts.push({
          recordType: "campaign",
          recordKey: m.mba,
          clientCode: code,
          teamId: m.teamId,
          channelId: m.channel?.id ?? null,
          driveId: m.folder.driveId || null,
          itemId: m.folder.id,
          name: m.folder.name,
          webUrl: m.folder.webUrl,
          channelWebUrl: m.channel?.webUrl ?? null,
        })
      }
      unmatchedFolders.push(...result.unmatched)
    } catch (err) {
      if (err instanceof GraphReadError && err.status === 429) throw err
      errors.push({ code, teamName: team.displayName, message: err instanceof Error ? err.message : "Read failed." })
    }
  }

  // A few Teams at a time: quicker than one by one, gentle on Microsoft's limits.
  for (let i = 0; i < matched.length; i += 5) await Promise.all(matched.slice(i, i + 5).map(readTeam))

  const teamCodes = new Set(matched.map((m) => m.code))
  // Addresses from Microsoft are shown as links: keep https only.
  const safeInserts = inserts
    .filter((l) => httpsOrNull(l.webUrl))
    .map((l) => ({ ...l, channelWebUrl: httpsOrNull(l.channelWebUrl) }))
  return {
    inserts: safeInserts,
    report: {
      teamsSeen: teams.length,
      newClientLinks: safeInserts.filter((i) => i.recordType === "client").length,
      newCampaignLinks: safeInserts.filter((i) => i.recordType === "campaign").length,
      unmatchedTeams: unmatched,
      unmatchedFolders,
      avClientsWithoutTeam: input.avCodes.filter((c) => !teamCodes.has(c) && !linkedClients.has(c)).sort(),
      errors,
    },
  }
}

function httpsOrNull(url: string | null | undefined): string | null {
  try {
    return url && new URL(url).protocol === "https:" ? url : null
  } catch {
    return null
  }
}

/** "/sites/cli-golf" from "https://host/sites/cli-golf/..." (or a bare path). Null when it is not a site address. */
export function sitePathOf(url: string | null | undefined): string | null {
  const m = /^(?:https:\/\/[^/]+)?(\/sites\/[A-Za-z0-9._-]+)(?:\/|$)/.exec(String(url ?? "").trim())
  return m ? m[1] : null
}
