/**
 * Codex Inbox v2 (roadmap phase 1, P1-6, switch codex_inbox_v2): pure rules
 * for one list of what needs you. It merges three reads that already exist:
 * AVA proposals waiting for a decision (/api/codex/proposals), your
 * notifications (assignments, mentions and the rest; /api/codex/notifications,
 * only with codex_notifications on) and the open meeting actions assigned to
 * you or created by you (/api/codex/tasks?mine=1&source=ava). Keys: j and k move, Enter opens,
 * e is done (a notification is marked read, a meeting action completed),
 * a accepts and x dismisses a proposal.
 */

export type InboxEntryKind = "proposal" | "notification" | "meeting_action"

export type InboxEntry = {
  /** Unique across kinds, e.g. "proposal:12". */
  key: string
  kind: InboxEntryKind
  id: number
  task_id: number | null
  title: string
  detail: string
  at: string
  href: string | null
  unread: boolean
  /** A meeting action's status, so Undo can put it back. */
  status?: string
}

type InboxProposalInput = {
  id: number
  proposed_title: string
  proposed_assignee_email: string | null
  proposed_mba_number: string | null
  possible_duplicate: boolean
  created_at: string
}
export type InboxProposalGroupInput = { note_id: number; meeting_title: string | null; proposals: InboxProposalInput[] }
export type InboxBellInput = { id: number; task_id: number; task_title: string; text: string; created_at: string; read_at: string | null; href?: string }
export type InboxTaskInput = { id: number; title: string; created_at: string; status?: string; mba_number?: string | null }

export const INBOX_KIND_LABEL: Record<InboxEntryKind, string> = {
  proposal: "AVA suggestion",
  notification: "For you",
  meeting_action: "Meeting action",
}

function joinDetail(parts: Array<string | null | undefined>): string {
  return parts.filter((p): p is string => !!p && p.trim() !== "").join(" · ")
}

export function fromProposals(groups: readonly InboxProposalGroupInput[]): InboxEntry[] {
  return groups.flatMap((g) =>
    g.proposals.map((p) => ({
      key: `proposal:${p.id}`,
      kind: "proposal" as const,
      id: p.id,
      task_id: null,
      title: p.proposed_title,
      detail: joinDetail([
        g.meeting_title?.trim() || "Untitled meeting",
        p.proposed_assignee_email,
        p.proposed_mba_number,
        p.possible_duplicate ? "Possible duplicate" : null,
      ]),
      at: p.created_at,
      href: null,
      unread: true,
    })),
  )
}

export function fromBell(items: readonly InboxBellInput[]): InboxEntry[] {
  return items.map((n) => ({
    key: `notification:${n.id}`,
    kind: "notification" as const,
    id: n.id,
    task_id: n.task_id,
    title: n.text,
    detail: n.task_title,
    at: n.created_at,
    // Phase 3 note and thread rows carry their own link (no task).
    href: n.href ?? `/tasks/${n.task_id}`,
    unread: n.read_at == null,
  }))
}

export function fromMeetingActions(tasks: readonly InboxTaskInput[]): InboxEntry[] {
  return tasks.map((t) => ({
    key: `meeting_action:${t.id}`,
    kind: "meeting_action" as const,
    id: t.id,
    task_id: t.id,
    title: t.title,
    detail: joinDetail(["From a meeting", t.mba_number ?? null]),
    at: t.created_at,
    href: `/tasks/${t.id}`,
    unread: false,
    status: t.status,
  }))
}

/** One list, newest first; unread notifications before read ones at the same time. */
export function mergeInbox(...lists: ReadonlyArray<readonly InboxEntry[]>): InboxEntry[] {
  const seen = new Set<string>()
  const out: InboxEntry[] = []
  for (const list of lists) {
    for (const e of list) {
      if (seen.has(e.key)) continue
      seen.add(e.key)
      out.push(e)
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at) || Number(b.unread) - Number(a.unread) || a.key.localeCompare(b.key))
}

export type InboxAction = "next" | "prev" | "open" | "done" | "accept" | "dismiss"

/** What a key does on an entry of `kind`, or null (ignored). */
export function inboxKeyAction(
  key: string,
  kind: InboxEntryKind | null,
  mods: { ctrl?: boolean; meta?: boolean; alt?: boolean } = {},
): InboxAction | null {
  if (mods.ctrl || mods.meta || mods.alt) return null
  if (key === "j") return "next"
  if (key === "k") return "prev"
  if (!kind) return null
  if (key === "Enter" || key === "o") return kind === "proposal" ? null : "open"
  if (key === "e") return kind === "proposal" ? null : "done"
  if (key === "a") return kind === "proposal" ? "accept" : null
  if (key === "x") return kind === "proposal" ? "dismiss" : null
  return null
}

/** The cursor after moving by `delta`, kept inside the list (-1 when empty). */
export function moveCursor(index: number, delta: number, length: number): number {
  if (length <= 0) return -1
  if (index < 0) return delta > 0 ? 0 : length - 1
  return Math.min(length - 1, Math.max(0, index + delta))
}

/**
 * True when a key event comes from something that handles keys itself: a
 * field the person is typing in, or a focused button, link or tab (Enter on
 * those must keep doing what it does).
 */
export function isTypingTarget(target: { tagName?: string; isContentEditable?: boolean; getAttribute?: (n: string) => string | null } | null): boolean {
  if (!target) return false
  if (target.isContentEditable) return true
  const tag = (target.tagName ?? "").toUpperCase()
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON" || tag === "A") return true
  const role = target.getAttribute?.("role")
  return role === "button" || role === "link" || role === "tab" || role === "menuitem" || role === "combobox"
}
