/**
 * The one-time "What's new" notice on the first sign-in after a release
 * (Luke, 15 Dec 2026, rollout of 16 Dec). Staff and client logins see
 * different lists: a client is told only what changed on their own pages.
 * Each person sees it once per browser; Help > What's new keeps the staff list.
 * The next release changes RELEASE_NOTICE.id and the lists.
 */

export type ReleaseNoticeItem = {
  text: string
  /** The in-app page the line is about, when there is one. */
  href?: string
}

export type ReleaseNotice = {
  /** Changes for every release; the browser remembers the last id seen. */
  id: string
  /** First and last Sydney day (YYYY-MM-DD) the notice may show. */
  from: string
  until: string
  staff: { title: string; intro: string; items: readonly ReleaseNoticeItem[] }
  client: { title: string; intro: string; items: readonly ReleaseNoticeItem[] }
}

export const RELEASE_NOTICE: ReleaseNotice = {
  id: "2026-12-16",
  from: "2026-12-16",
  until: "2027-01-31",
  staff: {
    title: "What's new in AssembledView",
    intro: "A big update went live today. The biggest change is how AV and Teams work together. Help, top right, keeps this list.",
    items: [
      { text: "AV and Teams now work as one. Create campaign makes the campaign, its Teams channel and the 13 standard folders, and files the brief into 01. Brief.", href: "/mediaplans" },
      { text: "Link a client or campaign to its Team, channel or folder from one picker. Review and fix adds missing folders and tidies the names you tick. A new client's Onboarding tab has a Teams card that files the contract.", href: "/client" },
      { text: "Publishing puts the latest plan at the top of the campaign's Teams files and moves the older one into 06. The MBA goes into 07, and client approvals uploaded in the Review step too." },
      { text: "A new home page with your tasks, meetings, campaigns and pacing in one place. Classic home is one tab away.", href: "/dashboard" },
      { text: "Campaigns opens on Mine, with Open and Download on every row. Follow a campaign with its star to put it first.", href: "/mediaplans" },
      { text: "Pacing opens on Today: what needs you, grouped by channel, with an On target count.", href: "/pacing" },
      { text: "Data quality opens on Sources: what data arrived today and names that match no plan line.", href: "/data-quality" },
      { text: "Roz checks client websites every day and lists what changed.", href: "/site-watch" },
      { text: "Tasks opens on your own open work, sorted by due date, with a Board by client view. Ask Ava sits at the top right.", href: "/tasks" },
    ],
  },
  client: {
    title: "Your campaign pages have a new look",
    intro: "We have made your campaign results easier to read.",
    items: [
      { text: "Channels at a glance are grouped into Search, Social, Programmatic, Direct digital and Traditional. Open a group to see each channel." },
      { text: "Each channel opens to one panel, with related figures side by side." },
      { text: "Search ad groups and social ad sets now show conversions and cost per conversion." },
    ],
  },
}

export type NoticeAudience = "staff" | "client" | null

/** Staff are admins; a client login is a client. Nobody else, and nothing while an admin views as a client. */
export function noticeAudience(a: { isAdmin: boolean; isClient: boolean; viewingAs: boolean }): NoticeAudience {
  if (a.viewingAs) return null
  if (a.isAdmin) return "staff"
  if (a.isClient) return "client"
  return null
}

/** True when the notice should open: inside its dates and not yet seen in this browser. */
export function shouldShowNotice(notice: ReleaseNotice, today: string, seenId: string | null): boolean {
  return today >= notice.from && today <= notice.until && seenId !== notice.id
}
