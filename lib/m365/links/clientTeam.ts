/**
 * CC5b: AV makes a new client's Team (Luke 15 Dec 2026, Q690 to Q693).
 * Pure steps with the Graph and database calls passed in; the wiring is in
 * clientTeam.server.ts. The group is made first with the address cli-<code>
 * so the site is /sites/cli-<code> (a Team made straight from POST /teams
 * takes its address from the display name). Pressing again never makes a
 * second group: an existing link or the group remembered in the log is reused.
 */
import { GraphReadError } from "@/lib/m365/links/graph"
import { isStaffEmail, type GraphWriter } from "@/lib/m365/links/write"

/** ready: AV can write on the site. needs_grant: the site is there, AV has no grant yet. site_pending: Microsoft hasn't made the site yet. */
export type SiteAccess = "ready" | "needs_grant" | "site_pending"

export type Fail = { ok: false; status: number; error: string }
const fail = (status: number, error: string): Fail => ({ ok: false, status, error })

export type ClientTeamResult = {
  ok: true
  teamId: string
  siteUrl: string
  webUrl: string
  already: boolean
  access: SiteAccess
  grantLine: string | null
}

/** The same line the Onboarding Teams card shows: the existing script grants write on every /sites/cli-* site. */
export const GRANT_LINE = ".\\grant-provisioning-sharepoint-write.ps1 -Apply"

export type ClientTeamDeps = {
  writer: Pick<GraphWriter, "createGroup" | "teamFromGroup">
  sharepointHost: string
  /** `grant` false: only look (the "is there a site already?" check must never grant). */
  siteAccess(sitePath: string, grant?: boolean): Promise<SiteAccess>
  existingLink(code: string): Promise<{ teamId: string; webUrl: string } | null>
  /** The group an earlier press made (its id is the detail of the client_group_made log line). */
  rememberedGroup(code: string): Promise<string | null>
  /** Writes that log line. Must throw if it can't save, so a second press never makes a second group. */
  rememberGroup(code: string, groupId: string): Promise<void>
  saveLink(code: string, teamId: string, name: string, siteUrl: string): Promise<boolean>
  log(code: string, action: string, outcome: "success" | "failure", detail: string): Promise<void>
  wait(ms: number): Promise<void>
}

/** isPublic (Q691): every staff member can find and join the Team; off (the default, Q690) is private to the people added. */
export type ClientTeamInput = { code: string; displayName: string; ownerEmails: string[]; memberEmails: string[]; isPublic?: boolean; actor: string }

/** Teams refuses these in a name; a group display name is kept to 120 characters. */
export function cleanTeamName(raw: string): string {
  return raw.replace(/[~#%&*{}+/\\:<>?|'"]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120)
}

const emails = (list: string[]) => [...new Set(list.map((e) => e.trim().toLowerCase()).filter(Boolean))]

/** Microsoft can take minutes before a new group can become a Team: three tries, 10 s apart. */
const TEAM_TRIES = 3
const TEAM_WAIT_MS = 10_000

export async function createClientTeamWith(d: ClientTeamDeps, input: ClientTeamInput): Promise<ClientTeamResult | Fail> {
  const code = input.code.trim().toLowerCase()
  if (!/^[a-z0-9]{2,20}$/.test(code)) return fail(400, "The client code must be 2 to 20 lower case letters or numbers.")
  const name = cleanTeamName(input.displayName)
  if (!name) return fail(400, "Give the Team a name.")
  const owners = emails(input.ownerEmails)
  const members = emails(input.memberEmails).filter((e) => !owners.includes(e))
  if (!owners.length) return fail(400, "A Team needs at least one owner.")
  // Microsoft takes at most 20 owners and members together when it makes a group.
  if (owners.length + members.length > 20) return fail(400, "At most 20 people can be added when the Team is made. Add the rest in Teams afterwards.")
  const outside = [...owners, ...members].filter((e) => !isStaffEmail(e))
  if (outside.length) return fail(400, `Only Assembled Media addresses can join a client Team: ${outside.join(", ")}.`)
  const sitePath = `/sites/cli-${code}`
  const siteUrl = `https://${d.sharepointHost}${sitePath}`
  const done = async (teamId: string, webUrl: string, already: boolean): Promise<ClientTeamResult> => {
    const access = await d.siteAccess(sitePath)
    return { ok: true, teamId, siteUrl: webUrl, webUrl, already, access, grantLine: access === "needs_grant" ? GRANT_LINE : null }
  }

  const link = await d.existingLink(code)
  if (link) return done(link.teamId, link.webUrl, true)

  let groupId = await d.rememberedGroup(code)
  if (!groupId) {
    // A site with this address already belongs to a Team someone made by hand: link that one instead.
    if ((await d.siteAccess(sitePath, false)) !== "site_pending") {
      return fail(409, `${sitePath} already exists, so this client probably has a Team already. Link it with the picker instead.`)
    }
    groupId = await d.writer.createGroup({ displayName: name, mailNickname: `cli-${code}`, description: `Assembled Media client: ${name}`, owners, members, isPublic: input.isPublic === true })
    await d.rememberGroup(code, groupId)
  }

  for (let i = 1; ; i++) {
    try {
      await d.writer.teamFromGroup(groupId)
      break
    } catch (err) {
      // 404 or 400: the new group hasn't reached Teams yet.
      const early = err instanceof GraphReadError && (err.status === 404 || err.status === 400)
      if (!early) throw err
      if (i >= TEAM_TRIES) {
        await d.log(code, "client_team_made", "failure", `group ${groupId} not ready: ${err.message}`)
        return fail(409, "Microsoft is still setting up the group (it can take up to 15 minutes). Press Make the Team again in a few minutes. Nothing is made twice.")
      }
      await d.wait(TEAM_WAIT_MS)
    }
  }
  await d.log(code, "client_team_made", "success", `${name} (${groupId})`)
  if (!(await d.saveLink(code, groupId, name, siteUrl))) {
    const now = await d.existingLink(code)
    if (now) return done(now.teamId, now.webUrl, true)
    return fail(409, "The Team was made but AV couldn't save the link. Refresh the page and link it with the picker.")
  }
  return done(groupId, siteUrl, false)
}
