import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { addDaysISO, isCivilDateISO } from "@/lib/dates/civil"
/**
 * What's new in the Help panel (UX2, Luke said yes 1 Dec 2026, Q71). One plain
 * sentence per change, added by the release pack that ships the change, in
 * the wording Luke approved. Staff only: notes name internal screens.
 * Newest first is not required; `recentNotes` sorts.
 */

export type WhatsNewNote = {
  /** The day the release went live, YYYY-MM-DD. */
  date: string
  text: string
  /** The page the note is about, when there is one. */
  href?: string
}

export const WHATS_NEW: readonly WhatsNewNote[] = [
  {
    date: "2026-12-16",
    text: "AV and Teams now work as one. Create campaign makes the campaign, its Teams channel and the 13 standard folders, and files the brief into 01. Brief.",
    href: "/mediaplans",
  },
  {
    date: "2026-12-16",
    text: "Link a client or campaign to its Team, channel or folder from one picker. Review and fix adds missing folders and tidies the names you tick.",
    href: "/client",
  },
  {
    date: "2026-12-16",
    text: "A new home page with your tasks, meetings, campaigns and pacing in one place. Classic home is one tab away.",
    href: "/dashboard",
  },
  {
    date: "2026-12-16",
    text: "Pacing opens on Today: what needs you, grouped by channel, with an On target count.",
    href: "/pacing",
  },
  {
    date: "2026-12-16",
    text: "Data quality opens on Sources: what data arrived today and names that match no plan line.",
    href: "/data-quality",
  },
  {
    date: "2026-12-16",
    text: "Roz checks client websites every day and lists what changed.",
    href: "/site-watch",
  },
  {
    date: "2026-12-16",
    text: "Each client hub has an Identity panel: where the client is linked in Xero, ad platforms, MyHours and the rest, gaps first, each with a link to fix it.",
    href: "/client",
  },
  {
    date: "2026-12-16",
    text: "Scope of work pages and the client and publisher detail panels now ask before you leave with unsaved changes.",
  },
]

/** Today in Sydney (same day as Melbourne), YYYY-MM-DD: notes are dated by the Australian release day. */
export function sydneyToday(): string {
  return getMelbourneTodayISO()
}

const WINDOW_DAYS = 30
const MAX_NOTES = 5

/** Notes from the last 30 days up to `today` (YYYY-MM-DD), newest first, five at most. */
export function recentNotes(notes: readonly WhatsNewNote[], today: string): WhatsNewNote[] {
  const start = addDaysISO(today, -WINDOW_DAYS)
  return notes
    .filter((n) => isCivilDateISO(n.date) && n.date > start && n.date <= today)
    .toSorted((a, b) => b.date.localeCompare(a.date))
    .slice(0, MAX_NOTES)
}

/** True when a note is newer than the newest one this browser has seen. */
export function hasUnseen(notes: readonly WhatsNewNote[], seenThrough: string | null): boolean {
  return notes.some((n) => !seenThrough || n.date > seenThrough)
}
