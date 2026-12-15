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
    date: "2026-12-08",
    text: "Each client hub has an Identity panel: where the client is linked in Xero, ad platforms, MyHours and the rest, gaps first, each with a link to fix it.",
    href: "/client",
  },
  {
    date: "2026-12-08",
    text: "Scope of work pages and the client and publisher detail panels now ask before you leave with unsaved changes.",
  },
  {
    date: "2026-12-08",
    text: "Schedule ingest has moved from Admin to Plan in the sidebar.",
    href: "/admin/schedule-ingest",
  },
  {
    date: "2026-12-08",
    text: "Data quality now lists delivery that matches no plan line, every morning, across all channels. A simple fix opens the relabel form filled in.",
    href: "/data-quality/queue",
  },
]

const WINDOW_DAYS = 30
const MAX_NOTES = 5

/** Notes from the last 30 days up to `today` (YYYY-MM-DD), newest first, five at most. */
export function recentNotes(notes: readonly WhatsNewNote[], today: string): WhatsNewNote[] {
  const end = Date.parse(`${today}T00:00:00Z`)
  const start = end - WINDOW_DAYS * 86_400_000
  return notes
    .filter((n) => {
      const t = Date.parse(`${n.date}T00:00:00Z`)
      return t > start && t <= end
    })
    .toSorted((a, b) => b.date.localeCompare(a.date))
    .slice(0, MAX_NOTES)
}

/** True when a note is newer than the newest one this browser has seen. */
export function hasUnseen(notes: readonly WhatsNewNote[], seenThrough: string | null): boolean {
  return notes.some((n) => !seenThrough || n.date > seenThrough)
}
