/**
 * Q88/Q103: one refresh of the person's suggestions, on their own visit (the
 * first of the day, or Refresh). Their own delegated token, read only. New
 * messages only (already-suggested ones are skipped), one extraction call,
 * then only the suggestions are stored. A source the person hasn't allowed
 * yet is skipped and named, so the page can offer Connect.
 */
import "server-only"

import { getGraphAccessToken } from "@/lib/codex/m365Token"
import { getMelbourneTodayISO, melbourneInstant } from "@/lib/dates/melbourne"
import { getCachedClients } from "@/lib/finance/xanoReferenceCache"
import { M365_FEATURE_SCOPES, type M365Feature } from "@/lib/m365/delegatedAuth"
import { createFetchGraphTransport } from "@/lib/m365/graphTransport"
import { pickClient } from "@/lib/ava/tools/proposeCodexTask"

import type { InboxSource } from "./extract"
import { extractSuggestions } from "./extract.server"
import { readMyMeetings, readRecentChats, readRecentMail, readUpcomingCalendar, type MyMeeting } from "./graphRead"
import { addWorkingDays } from "./myList"
import { expireSuggestions, knownRefs, recordScan, saveSuggestions } from "./repo"

/** Sources that need a Microsoft permission the person hasn't given yet, by Connect feature. */
export type ScanResult = { added: number; needs: M365Feature[]; failed: string[] }

/** Midnight and the last second of a Melbourne civil day, daylight saving included. */
function melbourneDayStart(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number)
  return melbourneInstant(y, m, d)
}
function melbourneDayEnd(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number)
  return melbourneInstant(y, m, d, 23, 59, 59)
}

const MAX_SOURCES = 120

export async function runInboxScan(request: Request, ownerEmail: string, now = new Date()): Promise<ScanResult> {
  const today = getMelbourneTodayISO(now)
  const since = melbourneDayStart(addWorkingDays(today, -3)).toISOString()
  const calendarEnd = melbourneDayEnd(addWorkingDays(today, 5)).toISOString()
  const calendarStart = melbourneDayStart(today).toISOString()
  const transport = createFetchGraphTransport()
  const needs: M365Feature[] = []
  const failed: string[] = []
  let readSomething = false

  const read = async (feature: M365Feature, name: string, fn: (token: string) => Promise<InboxSource[]>) => {
    const token = await getGraphAccessToken(request, [M365_FEATURE_SCOPES[feature]])
    if (!token.ok) {
      if (token.reason !== "not_configured" && token.reason !== "not_signed_in") needs.push(feature)
      return []
    }
    if (token.ownerEmail.toLowerCase() !== ownerEmail) return []
    try {
      const out = await fn(token.accessToken)
      readSomething = true
      return out
    } catch {
      failed.push(name)
      return []
    }
  }

  const [mail, chats, calendar] = await Promise.all([
    read("mail_drafts", "mail", (t) => readRecentMail(transport, t, since)),
    read("teams", "Teams", (t) => readRecentChats(transport, t, since)),
    read("calendar", "calendar", (t) => readUpcomingCalendar(transport, t, calendarStart, calendarEnd)),
  ])
  const known = await knownRefs(ownerEmail)
  // Each kind gets its share, so a busy inbox never pushes the calendar out.
  const isNew = (s: InboxSource) => !known.has(`${s.kind}:${s.ref.slice(0, 512)}`)
  const fresh = [mail, chats, calendar].flatMap((kind) => kind.filter(isNew).slice(0, MAX_SOURCES / 3))

  let added = 0
  try {
    const found = await extractSuggestions(fresh)
    const clients = found.some((s) => s.clientName) ? await getCachedClients() : []
    added = await saveSuggestions(
      ownerEmail,
      found.map((s) => ({ ...s, clientId: s.clientName ? (pickClient(clients, s.clientName, null)?.id ?? null) : null })),
    )
  } catch (error) {
    console.error("[AVA] inbox scan extraction failed", error instanceof Error ? error.name : "error")
    failed.push("reading")
  }
  await expireSuggestions(ownerEmail)
  await recordScan(ownerEmail, failed.length ? `failed: ${failed.join(", ")}` : null, readSomething)
  return { added, needs, failed }
}

/**
 * The home screen's Meetings lane: the person's own calendar from today to 5
 * working days ahead, with their own token, on their visit. Shown only:
 * nothing is stored and nothing goes to AVA. `needs` when they haven't
 * allowed calendar reading (or must connect again).
 */
export async function readMyCalendar(
  request: Request,
  ownerEmail: string,
  now = new Date(),
): Promise<{ meetings: MyMeeting[]; needs?: "calendar"; unavailable?: string }> {
  const token = await getGraphAccessToken(request, [M365_FEATURE_SCOPES.calendar])
  if (!token.ok) {
    return token.reason === "not_configured" ? { meetings: [], unavailable: "Microsoft sign-in isn't set up on this server." } : { meetings: [], needs: "calendar" }
  }
  // The token is the session's own; never show one person another's calendar.
  if (token.ownerEmail.toLowerCase() !== ownerEmail) return { meetings: [], unavailable: "Microsoft is connected for a different sign-in. Connect again from Tasks while signed in as yourself." }
  const today = getMelbourneTodayISO(now)
  const start = melbourneDayStart(today).toISOString()
  const end = melbourneDayEnd(addWorkingDays(today, 5)).toISOString()
  try {
    return { meetings: await readMyMeetings(createFetchGraphTransport(), token.accessToken, start, end, (at) => getMelbourneTodayISO(at)) }
  } catch (error) {
    // Microsoft refused the token or the permission: ask the person to allow it again.
    if (error instanceof Error && /^graph_(401|403)$/.test(error.message)) return { meetings: [], needs: "calendar" }
    throw error
  }
}
