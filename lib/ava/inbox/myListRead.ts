/**
 * Q88/Q104/Q107: the reads behind the person's one list. App data (all their
 * open tasks, dated or not; meeting action items for them, upcoming line and burst starts) plus
 * their own mail, Teams and calendar suggestions. Owner only; read only.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb } from "@/db"
import { listMyOpenTasks } from "@/lib/codex/myOpenTasks"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { getCachedClients } from "@/lib/finance/xanoReferenceCache"
import { getClientDisplayName } from "@/lib/clients/slug"
import { rowsOf } from "@/lib/xero/dbRows"

import { addWorkingDays, bucketMyList, parsePgTime, type MyListBuckets, type MyListItem } from "./myList"
import { lastScan, listSuggestions, type InboxSuggestionRow } from "./repo"
import { readUpcomingStarts } from "./upcomingStarts"

export const UPCOMING_WORKING_DAYS = 10

export type MyList = {
  today: string
  buckets: MyListBuckets
  /** Suggestions decided in the last 7 days ("closed since"). */
  closed: MyListItem[]
  lastScan: { scannedAt: string; lastError: string | null } | null
  /** True when the list has not been refreshed today (the page refreshes it once). */
  stale: boolean
  clients: { id: number; name: string }[]
  /** Parts that could not be read, in plain words. */
  missing: string[]
}

function suggestionItem(s: InboxSuggestionRow, clientName: (id: number | null) => string | null): MyListItem {
  const at = s.receivedAt ? parsePgTime(s.receivedAt) : null
  const received = at && !Number.isNaN(at.getTime()) ? getMelbourneTodayISO(at) : null
  return {
    key: `suggestion:${s.id}`,
    source: s.sourceKind,
    title: s.title,
    note: s.note,
    // A meeting sits on its day; anything else on its due date, else this week.
    date: s.dueDate ?? (s.sourceKind === "calendar" ? received : null),
    client: clientName(s.clientId),
    href: s.sourceLink,
    suggestionId: s.status === "proposed" ? s.id : undefined,
  }
}

export async function readMyList(ownerEmail: string, opts: { followedMbas?: ReadonlySet<string>; now?: Date } = {}): Promise<MyList> {
  const now = opts.now ?? new Date()
  const today = getMelbourneTodayISO(now)
  const missing: string[] = []
  const part = async <T>(name: string, fn: () => Promise<T>, empty: T): Promise<T> => {
    try {
      return await fn()
    } catch (error) {
      console.error(`[AVA] my list ${name} failed`, error instanceof Error ? error.name : "error")
      missing.push(name)
      return empty
    }
  }

  const [tasks, meetings, starts, suggestions, scan, clientRows] = await Promise.all([
    part("your tasks", () => listMyOpenTasks(ownerEmail), []),
    part("meeting suggestions", () => readMyMeetingSuggestions(ownerEmail), []),
    part("upcoming starts", () => readUpcomingStarts(today, addWorkingDays(today, UPCOMING_WORKING_DAYS), opts.followedMbas), []),
    part("mail and Teams suggestions", () => listSuggestions(ownerEmail), []),
    part("last refresh", () => lastScan(ownerEmail), null),
    part("clients", () => getCachedClients(), [] as Record<string, unknown>[]),
  ])
  const clients = clientRows
    .map((c) => ({ id: Number(c.id), name: getClientDisplayName(c) }))
    .filter((c) => Number.isInteger(c.id) && c.id > 0)
  const byId = new Map(clients.map((c) => [c.id, c.name]))
  const clientName = (id: number | null) => (id == null ? null : (byId.get(id) ?? null))

  // Tasks (codex_v2) switched off: say so rather than show an empty lane.
  if (tasks === null) missing.push("your tasks (Tasks is switched off)")
  const open: MyListItem[] = [
    ...(tasks ?? []).map((t) => ({
      key: `task:${t.id}`,
      source: "task" as const,
      title: t.title,
      note: [t.mba_number, t.due_on ? null : "No due date"].filter(Boolean).join(" · ") || null,
      date: t.due_on,
      client: null,
      href: `/tasks/${t.id}`,
    })),
    ...meetings,
    ...starts,
    ...suggestions.filter((s) => s.status === "proposed").map((s) => suggestionItem(s, clientName)),
  ]
  return {
    today,
    buckets: bucketMyList(open, today),
    closed: suggestions.filter((s) => s.status !== "proposed").map((s) => suggestionItem(s, clientName)),
    lastScan: scan && { ...scan, scannedAt: parsePgTime(scan.scannedAt).toISOString() },
    stale: !scan || getMelbourneTodayISO(parsePgTime(scan.scannedAt)) !== today,
    clients,
    missing,
  }
}

/** Meeting suggestions (Fireflies, Tasks Inbox) proposed for this person, still open. */
async function readMyMeetingSuggestions(ownerEmail: string): Promise<MyListItem[]> {
  const rows = rowsOf<{ id: number; title: string; due: string | null; mba: string | null; meeting: string | null; client: string | null }>(
    await getDb().execute(sql`
      SELECT p.id, p.proposed_title AS title, (p.proposed_due_date AT TIME ZONE 'Australia/Sydney')::date::text AS due,
             p.proposed_mba_number AS mba, n.title AS meeting, NULL::text AS client
      FROM ava_task_proposals p
      LEFT JOIN client_notes n ON n.id = p.source_note_id
      WHERE p.status = 'proposed' AND lower(p.proposed_assignee_email) = ${ownerEmail}
      ORDER BY p.created_at DESC
      LIMIT 50
    `),
  )
  return rows.map((r) => ({
    key: `meeting:${r.id}`,
    source: "meeting" as const,
    title: r.title,
    note: [r.meeting, r.mba].filter(Boolean).join(" · ") || null,
    date: r.due,
    client: r.client,
    href: "/tasks?tab=inbox",
  }))
}
