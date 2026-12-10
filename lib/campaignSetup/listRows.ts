/**
 * Campaign shells (phase A) on the Campaigns list. The list is built from plan
 * versions joined to masters, so a shell (no version) is invisible there; the
 * list page adds these rows itself from GET /api/campaigns/setup. The version
 * readers are not changed. Pure, browser safe.
 */
export type ShellApiRow = {
  masterId: number
  mba: string
  clientName: string
  campaignName: string
  status: string
  start: string | null
  end: string | null
  budgetCents: number | null
  createdAt: string
  responseDue?: string
}

export type ShellListRow = {
  id: number
  mp_client_name: string
  mba_number: string
  mp_campaignname: string
  campaign_name: string
  version_number: number
  campaign_status: string
  campaign_start_date: string
  campaign_end_date: string
  mp_campaignbudget: number
  published_version_id: null
  created_at: number
  is_shell: true
}

/** The campaign page for a shell (the list row and home card link here). */
export const shellPageHref = (mba: string) => `/mediaplans/mba/${encodeURIComponent(mba)}`

/** Shell rows for the list. Ids are negative so they never clash with version rows; an MBA the list already has is skipped. */
export function shellListRows(shells: readonly ShellApiRow[], existingMbas: ReadonlySet<string>): ShellListRow[] {
  return shells
    .filter((s) => !existingMbas.has(s.mba.toLowerCase()))
    .map((s) => ({
      id: -Math.abs(s.masterId),
      mp_client_name: s.clientName,
      mba_number: s.mba,
      mp_campaignname: s.campaignName,
      campaign_name: s.campaignName,
      version_number: 0,
      campaign_status: (s.status || "planned").toLowerCase(),
      campaign_start_date: s.start ?? "",
      campaign_end_date: s.end ?? "",
      mp_campaignbudget: s.budgetCents == null ? 0 : s.budgetCents / 100,
      published_version_id: null,
      created_at: Date.parse(s.createdAt) || 0,
      is_shell: true,
    }))
}

/** Where the Create buttons go: the Create campaign screen with the switch on, the plan form otherwise. */
export function createCampaignHref(shellCreateOn: boolean): string {
  return shellCreateOn ? "/mediaplans/new" : "/mediaplans/create"
}

/** Days with no plan after which a shell goes on the "needs you" list (Q297). */
export const SHELL_NEEDS_YOU_DAYS = 30

/** Home: campaigns made by Create campaign with no plan yet, newest first. `shows` applies Mine/All. Pure. */
export function homeShellCampaigns(
  shells: readonly ShellApiRow[],
  nowMs: number,
  shows: (mba: string) => boolean = () => true,
): { mba: string; client: string; campaign: string; start: string; end: string; status: string; href: string; responseDue: string }[] {
  return shells
    .filter((s) => shows(s.mba) && (s.status || "planned").toLowerCase() !== "cancelled")
    .map((s) => {
      const days = Math.floor((nowMs - (Date.parse(s.createdAt) || nowMs)) / 86_400_000)
      return {
        mba: s.mba,
        client: s.clientName,
        campaign: s.campaignName || s.mba,
        start: (s.start ?? "").slice(0, 10),
        end: (s.end ?? "").slice(0, 10),
        status: days >= SHELL_NEEDS_YOU_DAYS ? `No plan after ${days} days` : "Planned · No plan yet",
        href: shellPageHref(s.mba),
        responseDue: s.responseDue ?? "",
      }
    })
}

/** A campaign link as GET /api/admin/m365-links lists it (the fields the list needs). */
export type ListLink = { recordType: string; recordKey: string; status?: string; lastError?: string | null; webUrl: string; channelWebUrl: string | null; name?: string }
export type TeamsState = "ready" | "pending" | "failed" | "none"

/** Campaign links by lower MBA, from one read of every active link (phase B: no read per row). */
export function campaignLinksByMba(links: ListLink[]): Map<string, ListLink> {
  const out = new Map<string, ListLink>()
  for (const l of links) if (l.recordType === "campaign" && l.recordKey) out.set(l.recordKey.trim().toLowerCase(), l)
  return out
}

export function teamsStateOf(byMba: Map<string, ListLink>, mba: string | null | undefined): TeamsState {
  const l = byMba.get(String(mba ?? "").trim().toLowerCase())
  if (!l) return "none"
  const s = (l.status ?? "ready").toLowerCase()
  return s === "failed" ? "failed" : s === "pending" ? "pending" : "ready"
}

export const TEAMS_STATE_LABEL: Record<Exclude<TeamsState, "ready">, string> = {
  none: "Not in Teams",
  pending: "Teams pending",
  failed: "Teams failed",
}
