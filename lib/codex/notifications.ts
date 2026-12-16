/**
 * Codex notifications (B41, plan 5.3). Pure: client-safe, no database.
 *
 * Events: assigned, reassigned, unassigned, mentioned, comment on a followed
 * task, due date changed, attachment added, added as follower, completed, due
 * tomorrow and overdue (the last two from the daily cron). Followed campaigns
 * (0138, Q133): a task added to the campaign, a task on it completed, and a
 * plan version saved or published (0139; no task, the row names the campaign).
 *
 * Rules (`recipientsFor`):
 * - Never the actor: nobody is told about their own action.
 * - Private projects: only people who can see the project (owner, creator,
 *   members) are notified (`canSee`, the B38 rule).
 * - One notification per person per event; the first kind in the event's
 *   order wins (a mentioned follower gets "mentioned", not also "commented").
 * - Only active roster members, by primary email (`onRoster`, the B36
 *   resolver with aliases off): an address that entered the task some other
 *   way (an assignee or helper stored as sent, an old follower row, someone
 *   who has left) is never notified or emailed.
 *
 * Followers (`effectiveFollowers`): the rows in `task_followers` whose reason
 * is not `unfollowed`, plus the creator and the current assignee unless they
 * unfollowed. So tasks made before B41 still reach their creator and assignee
 * without a backfill.
 *
 * Unfollow stops the follower notices (commented, due date changed,
 * attachment added, completed), for the assignee too. Notices addressed to
 * the person stay: assigned, reassigned, unassigned, mentioned, added as
 * follower, and the due tomorrow and overdue reminders for a task they hold.
 *
 * Email digest: one email a day per person, of the notifications that are
 * still unread and were not in an earlier digest. Never in quiet hours
 * (18:00 to 08:00 Melbourne unless the person's row says otherwise).
 */

import { addDaysISO } from "@/lib/dates/civil"
import { getMelbourneTodayISO, melbourneParts } from "@/lib/dates/melbourne"
import { resolveRosterAddress, type RosterPerson } from "./rosterResolve"

export const NOTIFICATION_KINDS = [
  "assigned",
  "reassigned",
  "unassigned",
  "mentioned",
  "commented",
  "due_changed",
  "attachment_added",
  "follower_added",
  "completed",
  "due_tomorrow",
  "overdue",
  "brief",
  "campaign_task_added",
  "plan_saved",
  "plan_published",
  "work_live",
  "ending_soon",
] as const

export type NotificationKind = (typeof NOTIFICATION_KINDS)[number]

export function isNotificationKind(value: unknown): value is NotificationKind {
  return typeof value === "string" && (NOTIFICATION_KINDS as readonly string[]).includes(value)
}

export const FOLLOW_REASONS = ["creator", "assignee", "mentioned", "commented", "manual", "added", "unfollowed"] as const
export type FollowReason = (typeof FOLLOW_REASONS)[number]

/** Reasons a person follows; `unfollowed` is the row that says they stopped. */
export type FollowRow = { email: string; reason: string | null }

function norm(value: string | null | undefined): string {
  return String(value ?? "").trim().toLowerCase()
}

/**
 * What a follow write does to an existing row: null keeps it. A person who is
 * following keeps their first reason. A person who unfollowed comes back only
 * through something they or a colleague did on purpose (assigned to them,
 * mentioned, their own comment, follow, added); never through `creator`.
 */
export function nextFollowReason(existing: string | null | undefined, incoming: FollowReason): FollowReason | null {
  if (incoming === "unfollowed") return existing === "unfollowed" ? null : "unfollowed"
  if (existing == null) return incoming
  if (existing !== "unfollowed") return null
  return incoming === "creator" ? null : incoming
}

export type FollowerView = { email: string; reason: FollowReason | "implicit_creator" | "implicit_assignee" }

/** The people following a task (see the module note), sorted by email. */
export function effectiveFollowers(
  rows: readonly FollowRow[],
  task: { created_by_email?: string | null; assignee_email?: string | null },
): FollowerView[] {
  const out = new Map<string, FollowerView>()
  const stopped = new Set<string>()
  for (const r of rows) {
    const email = norm(r.email)
    if (!email) continue
    if (r.reason === "unfollowed") {
      stopped.add(email)
      continue
    }
    const reason = (FOLLOW_REASONS as readonly string[]).includes(String(r.reason)) ? (r.reason as FollowReason) : "manual"
    out.set(email, { email, reason })
  }
  const creator = norm(task.created_by_email)
  if (creator && !stopped.has(creator) && !out.has(creator)) out.set(creator, { email: creator, reason: "implicit_creator" })
  const assignee = norm(task.assignee_email)
  if (assignee && !stopped.has(assignee) && !out.has(assignee)) out.set(assignee, { email: assignee, reason: "implicit_assignee" })
  return [...out.values()].sort((a, b) => a.email.localeCompare(b.email))
}

// ---------------------------------------------------------------------------
// Events and recipients
// ---------------------------------------------------------------------------

export type NotifyEvent =
  | { kind: "assignment"; taskId: number; actor: string | null; from: string | null; to: string | null }
  | { kind: "comment"; taskId: number; actor: string | null; mentioned: readonly string[] }
  | { kind: "due_changed"; taskId: number; actor: string | null }
  | { kind: "attachment_added"; taskId: number; actor: string | null }
  | { kind: "follower_added"; taskId: number; actor: string | null; added: readonly string[] }
  | { kind: "completed"; taskId: number; actor: string | null }
  /** A new task on a campaign: told to the campaign's followers (not the assignee, who is assigned). */
  | { kind: "task_added"; taskId: number; actor: string | null }
  | { kind: "due_tomorrow"; taskId: number; actor: null }
  | { kind: "overdue"; taskId: number; actor: null }

export type NotifyFacts = {
  created_by_email: string | null
  assignee_email: string | null
  /** From effectiveFollowers. */
  followers: readonly string[]
  /** People who follow the task's campaign (0138); empty when it has none. */
  campaignFollowers?: readonly string[]
  /** Can this person see the task's project? Always true with no project or a public one. */
  canSee: (email: string) => boolean
  /** Is this the primary email of an active roster member? (`activeRosterCheck`) */
  onRoster: (email: string) => boolean
}

/**
 * Who may be notified or emailed: the primary email of an active roster
 * member, through the one roster resolver (B36) with aliases off. Inactive
 * people, unknown addresses and aliases are not.
 */
export function activeRosterCheck(roster: readonly RosterPerson[]): (email: string) => boolean {
  return (email) => resolveRosterAddress(email, roster, { aliases: false }).kind === "unique"
}

export type Recipient = { email: string; kind: NotificationKind }

/** Who is told what for one event, before the actor and visibility filters. */
function candidates(event: NotifyEvent, facts: NotifyFacts): Recipient[] {
  // Follower notices: followers only (the assignee follows unless they unfollowed).
  const everyone = (kind: NotificationKind) => facts.followers.map((email) => ({ email, kind }))
  switch (event.kind) {
    case "assignment": {
      const out: Recipient[] = []
      if (event.to) out.push({ email: event.to, kind: "assigned" })
      if (event.from && norm(event.from) !== norm(event.to)) out.push({ email: event.from, kind: event.to ? "reassigned" : "unassigned" })
      return out
    }
    case "comment":
      return [
        ...event.mentioned.map((email) => ({ email, kind: "mentioned" as const })),
        ...facts.followers.map((email) => ({ email, kind: "commented" as const })),
      ]
    case "due_changed":
      return everyone("due_changed")
    case "attachment_added":
      return everyone("attachment_added")
    case "follower_added":
      return event.added.map((email) => ({ email, kind: "follower_added" as const }))
    case "completed":
      return [...everyone("completed"), ...(facts.campaignFollowers ?? []).map((email) => ({ email, kind: "completed" as const }))]
    case "task_added":
      return (facts.campaignFollowers ?? [])
        .filter((email) => norm(email) !== norm(facts.assignee_email))
        .map((email) => ({ email, kind: "campaign_task_added" as const }))
    case "due_tomorrow":
    case "overdue": {
      const who = facts.assignee_email || facts.created_by_email
      return who ? [{ email: who, kind: event.kind }] : []
    }
  }
}

/** The people to notify and the kind each gets. */
export function recipientsFor(event: NotifyEvent, facts: NotifyFacts): Recipient[] {
  const actor = norm(event.actor)
  const seen = new Set<string>()
  const out: Recipient[] = []
  for (const c of candidates(event, facts)) {
    const email = norm(c.email)
    if (!email || !email.includes("@")) continue
    if (actor && email === actor) continue
    if (seen.has(email)) continue
    seen.add(email)
    if (!facts.onRoster(email)) continue
    if (!facts.canSee(email)) continue
    out.push({ email, kind: c.kind })
  }
  return out
}

/** A task as the change rules see it. `due` is the civil due date (YYYY-MM-DD) or null. */
export type TaskNotifyState = {
  id: number
  status: string
  assignee_email: string | null
  due: string | null
}

/**
 * The events one task write makes. `before` null is a new task: an
 * assignment only (a new task is not "completed" or "due changed").
 */
export function taskChangeEvents(before: TaskNotifyState | null, after: TaskNotifyState, actor: string | null): NotifyEvent[] {
  const out: NotifyEvent[] = []
  const to = norm(after.assignee_email) || null
  if (!before) {
    if (to) out.push({ kind: "assignment", taskId: after.id, actor, from: null, to })
    return out
  }
  const from = norm(before.assignee_email) || null
  if (from !== to) out.push({ kind: "assignment", taskId: after.id, actor, from, to })
  if ((before.due ?? null) !== (after.due ?? null)) out.push({ kind: "due_changed", taskId: after.id, actor })
  if (before.status !== "done" && after.status === "done") out.push({ kind: "completed", taskId: after.id, actor })
  return out
}

// ---------------------------------------------------------------------------
// Words (bell and email)
// ---------------------------------------------------------------------------

const VERB: Record<NotificationKind, string> = {
  assigned: "assigned you",
  reassigned: "reassigned",
  unassigned: "unassigned you from",
  mentioned: "mentioned you on",
  commented: "commented on",
  due_changed: "changed the due date of",
  attachment_added: "added an attachment to",
  follower_added: "added you as a follower on",
  completed: "completed",
  due_tomorrow: "",
  overdue: "",
  brief: "",
  campaign_task_added: "",
  plan_saved: "saved",
  plan_published: "published",
  work_live: "",
  ending_soon: "",
}

/**
 * One line: `Mia Tran mentioned you on "Book OOH"`. Plan notices name the
 * campaign as the title: `Mia Tran published version 12 of "Spring sale"`.
 */
export function notificationText(kind: NotificationKind, actorName: string | null, title: string, versionNumber?: number | null): string {
  const who = actorName?.trim() || "Someone"
  if (kind === "plan_saved" || kind === "plan_published") {
    const version = versionNumber ? `version ${versionNumber}` : "a new version"
    return `${who} ${VERB[kind]} ${version} of "${title || "Untitled campaign"}"`
  }
  const quoted = `"${title || "Untitled task"}"`
  if (kind === "due_tomorrow") return `${quoted} is due tomorrow`
  if (kind === "overdue") return `${quoted} is overdue`
  if (kind === "brief") return `Monday brief for ${title || "a client"} is ready`
  if (kind === "work_live") return `"${title || "A fix you raised"}" is now live`
  if (kind === "ending_soon") return `${title || "A client"}: contract ending soon`
  if (kind === "campaign_task_added") return `${who} added ${quoted} to a campaign you follow`
  if (kind === "assigned") return `${who} assigned you ${quoted}`
  if (kind === "reassigned") return `${who} reassigned ${quoted} to someone else`
  return `${who} ${VERB[kind]} ${quoted}`
}

// ---------------------------------------------------------------------------
// Melbourne clock: quiet hours, reminder dates (the daily job hour is lib/cron/melbourneCrons)
// ---------------------------------------------------------------------------

export const DEFAULT_QUIET_START = "18:00"
export const DEFAULT_QUIET_END = "08:00"

/** "18:00", "08:00:00" to minutes after midnight; null when it does not parse. */
export function parseClock(value: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(String(value ?? "").trim())
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  return h * 60 + min
}

/**
 * Is `now` inside the quiet window on the Melbourne clock? The window may
 * cross midnight (18:00 to 08:00). Start equal to end means no quiet hours.
 * A value that does not parse falls back to the default for that end.
 */
export function isQuietHours(now: Date, quietStart?: string | null, quietEnd?: string | null): boolean {
  const start = parseClock(quietStart) ?? parseClock(DEFAULT_QUIET_START)!
  const end = parseClock(quietEnd) ?? parseClock(DEFAULT_QUIET_END)!
  if (start === end) return false
  const { hour, minute } = melbourneParts(now)
  const m = hour * 60 + minute
  return start > end ? m >= start || m < end : m >= start && m < end
}

/** Overdue reminders look back this many days, so an old overdue task is not announced once 0118 runs. */
export const OVERDUE_LOOKBACK_DAYS = 7

export type ReminderDates = { today: string; tomorrow: string; overdueFrom: string; overdueTo: string }

/** Due tomorrow: due on `tomorrow`. Overdue: due on `overdueFrom`..`overdueTo` (the 7 days before today). */
export function reminderDates(now: Date): ReminderDates {
  const today = getMelbourneTodayISO(now)
  return { today, tomorrow: addDaysISO(today, 1), overdueFrom: addDaysISO(today, -OVERDUE_LOOKBACK_DAYS), overdueTo: addDaysISO(today, -1) }
}

/** Which reminder a live, not done task gets today, if any. */
export function dueReminderKind(dueOn: string | null | undefined, now: Date): "due_tomorrow" | "overdue" | null {
  if (!dueOn || !/^\d{4}-\d{2}-\d{2}$/.test(dueOn)) return null
  const d = reminderDates(now)
  if (dueOn === d.tomorrow) return "due_tomorrow"
  if (dueOn >= d.overdueFrom && dueOn <= d.overdueTo) return "overdue"
  return null
}

// ---------------------------------------------------------------------------
// Digest
// ---------------------------------------------------------------------------

export type DigestRow = {
  id: number
  recipient_email: string
  kind: NotificationKind
  /** 0 for a note or thread notification (phase 3), which has `path` instead; null on a plan notice (0139), which names the campaign instead. */
  task_id: number | null
  /** The task's title, or the campaign's name on a plan notice. */
  task_title: string
  mba_number?: string | null
  version_number?: number | null
  actor_name: string | null
  created_at: string
  /** Phase 3: where a note or thread notification opens (`targetPath`). */
  path?: string
}

/**
 * Phase 3: where a notification about a note or a thread opens: Tasks
 * filtered to its client or MBA, with the note or the thread open. Null for
 * a target that can't be placed.
 */
export function targetPath(targetKind: string, targetRef: string, scopeKind: string | null, scopeRef: string | null): string | null {
  // 0179: an ending-soon notice opens the client's Onboarding tab (contract card); scopeRef is the client's slug.
  if (targetKind === "client") return scopeRef ? `/client/${encodeURIComponent(scopeRef)}?tab=onboarding` : null
  if (targetKind === "work_status") return `/admin/fixes-and-features?item=${encodeURIComponent(targetRef)}`
  if (targetKind === "brief") {
    // Phase 4 (0133): target_ref is client:<client id>:<brief id>.
    const m = /^client:([1-9]\d{0,18}):([1-9]\d{0,18})$/.exec(targetRef)
    return m ? `/tasks?client=${m[1]}&brief=${m[2]}` : null
  }
  const kind = targetKind === "thread" ? targetRef.split(":")[0] : scopeKind
  const ref = targetKind === "thread" ? targetRef.slice(targetRef.indexOf(":") + 1) : scopeRef
  if ((kind !== "client" && kind !== "mba") || !ref) return null
  const where = `/tasks?${kind}=${encodeURIComponent(ref)}`
  if (targetKind === "note") return /^[1-9]\d*$/.test(targetRef) ? `${where}&note=${targetRef}` : null
  return targetKind === "thread" ? `${where}&thread=1` : null
}
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const dayText = (iso: string) => `${Number(iso.slice(8, 10))} ${SHORT_MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`

/**
 * 0179 (Q746 to Q749): the bell line for an ending-soon notice. target_ref is
 * client:<id>:<contract|retainer>:<end>[:<notice by>] (`endingRef`).
 */
export function endingSoonText(clientName: string, targetRef: string): string {
  const [, , what, end, by] = targetRef.split(":")
  const name = clientName || "A client"
  const thing = what === "retainer" ? "media retainer" : "contract"
  if (!/^\d{4}-\d{2}-\d{2}$/.test(end ?? "")) return `${name}: ${thing} ending soon`
  const notice = by && /^\d{4}-\d{2}-\d{2}$/.test(by) ? `, give notice by ${dayText(by)}` : ""
  return `${name}: ${thing} ends ${dayText(end)}${notice}`
}

/** The app path a notice opens: its note or thread (phase 3 `path`), its task, or the campaign's plan for a plan notice. */
export function notificationPath(r: { task_id: number | null; mba_number?: string | null; path?: string }): string {
  if (r.path) return r.path
  if (r.task_id != null) return `/tasks/${r.task_id}`
  return `/mediaplans/mba/${encodeURIComponent(r.mba_number ?? "")}/edit`
}

/** One heading in the digest: a task, or a campaign for its plan notices (`task_id` null). */
export type DigestTask = { task_id: number | null; path: string; title: string; lines: string[]; latest: string }
export type DigestEmail = {
  email: string
  notificationIds: number[]
  tasks: DigestTask[]
  total: number
  /** "2 tasks and 1 campaign" (`digestScope`), for the email's summary line. */
  scope: string
}

/** Per person, per task: the lines in time order, tasks with the newest first. */
export function groupDigest(rows: readonly DigestRow[]): DigestEmail[] {
  const byPerson = new Map<string, DigestRow[]>()
  for (const r of rows) {
    const email = norm(r.recipient_email)
    if (!email) continue
    const list = byPerson.get(email) ?? []
    list.push(r)
    byPerson.set(email, list)
  }
  const out: DigestEmail[] = []
  for (const [email, list] of [...byPerson.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const sorted = [...list].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id)
    const tasks = new Map<string, DigestTask>()
    for (const r of sorted) {
      const path = notificationPath(r)
      const t = tasks.get(path) ?? { task_id: r.task_id, path, title: r.task_title, lines: [], latest: r.created_at }
      t.lines.push(notificationText(r.kind, r.actor_name, r.task_title, r.version_number))
      t.latest = r.created_at
      tasks.set(path, t)
    }
    const headings = [...tasks.values()].sort((a, b) => b.latest.localeCompare(a.latest) || a.path.localeCompare(b.path))
    out.push({
      email,
      notificationIds: sorted.map((r) => r.id),
      tasks: headings,
      total: sorted.length,
      scope: digestScope({ tasks: headings }),
    })
  }
  return out
}

/** "2 tasks", "1 campaign", "2 tasks and 1 campaign". */
function digestScope(d: Pick<DigestEmail, "tasks">): string {
  const t = d.tasks.filter((x) => x.task_id != null).length
  const c = d.tasks.length - t
  const tasks = `${t} ${t === 1 ? "task" : "tasks"}`
  const campaigns = `${c} ${c === 1 ? "campaign" : "campaigns"}`
  if (c === 0) return tasks
  return t === 0 ? campaigns : `${tasks} and ${campaigns}`
}

export function digestSubject(d: Pick<DigestEmail, "total" | "tasks">): string {
  const n = d.total
  return `Codex: ${n} ${n === 1 ? "update" : "updates"} on ${digestScope(d)}`
}

/** The person's digest switch from `codex_notification_prefs.prefs` (default on). */
export function digestEnabled(prefs: unknown): boolean {
  if (!prefs || typeof prefs !== "object") return true
  return (prefs as Record<string, unknown>).email_digest !== false
}
