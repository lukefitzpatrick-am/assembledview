/**
 * Q88/Q104: reads the person's own recent mail, Teams chats and calendar
 * through Graph with their own delegated token. Read only. Returns plain
 * sources for the extraction step; nothing here is stored.
 */
import type { GraphTransport } from "@/lib/m365/graphTransport"

import type { InboxSource } from "./extract"
import { MS_GRAPH_BASE_URL } from "@/lib/config/endpoints"

const GRAPH = MS_GRAPH_BASE_URL
const MAX_PER_KIND = 50
const MAX_CHATS = 10
const MAX_PER_CHAT = 10

type Json = Record<string, unknown>
const str = (v: unknown) => (typeof v === "string" ? v : "")
const https = (v: unknown) => (typeof v === "string" && v.startsWith("https://") && v.length <= 2000 ? v : null)

async function getJson(transport: GraphTransport, token: string, url: string, prefer?: string): Promise<Json> {
  const res = await transport({
    method: "GET",
    url,
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(prefer ? { Prefer: prefer } : {}) },
  })
  if (res.status < 200 || res.status >= 300) throw new Error(`graph_${res.status}`)
  return JSON.parse(res.bodyText) as Json
}
const rows = (j: Json) => (Array.isArray(j.value) ? (j.value as Json[]) : [])

/** Inbox and Sent since `sinceIso`, newest first, at most 50 in all. */
export async function readRecentMail(transport: GraphTransport, token: string, sinceIso: string): Promise<InboxSource[]> {
  const text = 'outlook.body-content-type="text"'
  const q = (folder: string, field: string, select: string) =>
    `${GRAPH}/me/mailFolders/${folder}/messages?$filter=${field} ge ${encodeURIComponent(sinceIso)}&$orderby=${field} desc&$top=${MAX_PER_KIND}&$select=${select}`
  const [inbox, sent] = await Promise.all([
    getJson(transport, token, q("inbox", "receivedDateTime", "id,subject,from,receivedDateTime,body,webLink"), text),
    getJson(transport, token, q("sentitems", "sentDateTime", "id,subject,toRecipients,sentDateTime,body,webLink"), text),
  ])
  const name = (r: unknown) => {
    const a = (r as { emailAddress?: { name?: unknown; address?: unknown } } | null)?.emailAddress
    return str(a?.name) || str(a?.address)
  }
  const out: InboxSource[] = [
    ...rows(inbox).map((m) => ({
      kind: "mail" as const,
      ref: str(m.id),
      link: https(m.webLink),
      receivedAt: str(m.receivedDateTime) || null,
      from: name(m.from),
      subject: str(m.subject),
      text: str((m.body as Json | undefined)?.content),
      mine: false,
    })),
    ...rows(sent).map((m) => ({
      kind: "mail" as const,
      ref: str(m.id),
      link: https(m.webLink),
      receivedAt: str(m.sentDateTime) || null,
      from: `the person, to ${(Array.isArray(m.toRecipients) ? m.toRecipients : []).map(name).slice(0, 3).join(", ")}`,
      subject: str(m.subject),
      text: str((m.body as Json | undefined)?.content),
      mine: true,
    })),
  ]
  return out
    .filter((s) => s.ref)
    .sort((a, b) => (b.receivedAt ?? "").localeCompare(a.receivedAt ?? ""))
    .slice(0, MAX_PER_KIND)
}

/** Teams 1:1 and group chats with a message since `sinceIso`: the newest messages, at most 50 in all. */
export async function readRecentChats(transport: GraphTransport, token: string, sinceIso: string): Promise<InboxSource[]> {
  const me = str((await getJson(transport, token, `${GRAPH}/me?$select=id`)).id)
  const chats = rows(await getJson(transport, token, `${GRAPH}/me/chats?$top=50&$expand=lastMessagePreview&$orderby=${encodeURIComponent("lastMessagePreview/createdDateTime desc")}`))
    .filter((c) => str((c.lastMessagePreview as Json | undefined)?.createdDateTime) >= sinceIso)
    .sort((a, b) => str((b.lastMessagePreview as Json).createdDateTime).localeCompare(str((a.lastMessagePreview as Json).createdDateTime)))
    .slice(0, MAX_CHATS)
  const out: InboxSource[] = []
  for (const chat of chats) {
    const msgs = rows(await getJson(transport, token, `${GRAPH}/me/chats/${encodeURIComponent(str(chat.id))}/messages?$top=${MAX_PER_CHAT}`))
    for (const m of msgs) {
      if (str(m.messageType) !== "message" || str(m.createdDateTime) < sinceIso || m.deletedDateTime) continue
      const user = (m.from as { user?: { id?: unknown; displayName?: unknown } } | null)?.user
      out.push({
        kind: "teams",
        ref: `${str(chat.id)}/${str(m.id)}`,
        link: https(m.webUrl) ?? https(chat.webUrl),
        receivedAt: str(m.createdDateTime) || null,
        from: str(user?.displayName),
        subject: str(chat.topic) || "Teams chat",
        text: str((m.body as Json | undefined)?.content),
        mine: Boolean(me) && str(user?.id) === me,
      })
    }
  }
  return out.sort((a, b) => (b.receivedAt ?? "").localeCompare(a.receivedAt ?? "")).slice(0, MAX_PER_KIND)
}

/** Calendar entries from `startIso` to `endIso` (not cancelled), at most 50. */
export async function readUpcomingCalendar(transport: GraphTransport, token: string, startIso: string, endIso: string): Promise<InboxSource[]> {
  const url = `${GRAPH}/me/calendarView?startDateTime=${encodeURIComponent(startIso)}&endDateTime=${encodeURIComponent(endIso)}&$top=${MAX_PER_KIND}&$orderby=start/dateTime&$select=id,subject,start,organizer,bodyPreview,webLink,isCancelled`
  const events = rows(await getJson(transport, token, url, 'outlook.timezone="UTC"'))
  return events
    .filter((e) => e.isCancelled !== true && str(e.id))
    .map((e) => ({
      kind: "calendar" as const,
      ref: str(e.id),
      link: https(e.webLink),
      // UTC without an offset (Prefer above): mark it so the instant is right on any server.
      receivedAt: str((e.start as Json | undefined)?.dateTime) ? `${str((e.start as Json).dateTime).replace(/Z$/, "")}Z` : null,
      from: str((e.organizer as { emailAddress?: { name?: unknown } } | undefined)?.emailAddress?.name),
      subject: str(e.subject),
      text: str(e.bodyPreview),
      mine: false,
    }))
}

/** One of the person's own calendar events, for the home screen's Meetings lane. Shown, never stored or sent to AVA. */
export type MyMeeting = {
  title: string
  /** ISO instants (UTC). */
  startsAt: string
  endsAt: string | null
  /** Melbourne day of the start, YYYY-MM-DD. */
  day: string
  allDay: boolean
  online: boolean
  organizer: string
  link: string | null
}

/** The person's events from `startIso` to `endIso`: not cancelled, not declined, at most 50, soonest first. */
export async function readMyMeetings(
  transport: GraphTransport,
  token: string,
  startIso: string,
  endIso: string,
  melbourneDay: (at: Date) => string,
): Promise<MyMeeting[]> {
  const select = "subject,start,end,isAllDay,isCancelled,isOnlineMeeting,responseStatus,organizer,webLink"
  const url = `${GRAPH}/me/calendarView?startDateTime=${encodeURIComponent(startIso)}&endDateTime=${encodeURIComponent(endIso)}&$top=${MAX_PER_KIND}&$orderby=start/dateTime&$select=${select}`
  const utc = (v: unknown) => {
    const t = str((v as Json | undefined)?.dateTime)
    return t ? `${t.replace(/Z$/, "")}Z` : ""
  }
  const out: MyMeeting[] = []
  for (const e of rows(await getJson(transport, token, url, 'outlook.timezone="UTC"'))) {
    const startsAt = utc(e.start)
    if (e.isCancelled === true || !startsAt || Number.isNaN(Date.parse(startsAt))) continue
    if (str((e.responseStatus as Json | undefined)?.response) === "declined") continue
    const allDay = e.isAllDay === true
    out.push({
      title: str(e.subject) || "(no title)",
      startsAt,
      endsAt: utc(e.end) || null,
      // An all-day event has no time of day: its date is the day.
      day: allDay ? startsAt.slice(0, 10) : melbourneDay(new Date(startsAt)),
      allDay,
      online: e.isOnlineMeeting === true,
      organizer: str((e.organizer as { emailAddress?: { name?: unknown } } | undefined)?.emailAddress?.name),
      link: https(e.webLink),
    })
  }
  return out
}
