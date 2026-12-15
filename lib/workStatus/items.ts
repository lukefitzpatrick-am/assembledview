/**
 * Fixes and features (Luke, Q595-609): the payload the twice-daily run sends
 * and how it merges into stored rows. Pure; the store applies the result.
 */
import { daysBetweenISO } from "@/lib/dates/civil"

export const STEP_LABELS = ["Heard", "Looking into it", "Agreed", "Being built", "In the next update", "Live"] as const
export const LIVE_STEP = 5
export const MAX_ITEMS = 300
/** Live items stay on the open list this long, then move to Done (Q609). */
export const LIVE_DAYS_ON_LIST = 30

export type WorkKind = "fix" | "feature" | "improvement"
export type HistoryEntry = { on: string; text: string }

/** One item as the run sends it. */
export type IncomingItem = {
  key: string
  kind: WorkKind
  title: string
  summary: string | null
  area: string | null
  step: number
  waitingOn: string | null
  onHold: boolean
  raisedBy: string | null
  raisedByEmails: string[]
  raisedOn: string | null
  nextStep: string | null
  clients: string | null
  reference: string | null
  history: HistoryEntry[]
}

/** The stored fields the merge needs to look at. */
export type StoredItem = {
  key: string
  step: number
  liveOn: string | null
  hidden: boolean
  titleOverride: string | null
  nextStepOverride: string | null
}

/** At most 100 characters in all, so a key fits codex_notifications.target_ref (bell notices). */
const KEY_RE = /^[a-z][a-z0-9_-]{0,19}:[A-Za-z0-9._-]{1,79}$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const KINDS: readonly WorkKind[] = ["fix", "feature", "improvement"]

function text(value: unknown, max: number): string | null {
  if (value == null) return null
  if (typeof value !== "string") throw new Error("expected text")
  const s = value.replace(/\s+/g, " ").trim()
  return s ? s.slice(0, max) : null
}

function day(value: unknown): string | null {
  if (value == null || value === "") return null
  if (typeof value !== "string" || !DATE_RE.test(value)) throw new Error("dates are YYYY-MM-DD")
  return value
}

function parseItem(raw: unknown, i: number): IncomingItem {
  const at = `items[${i}]`
  if (!raw || typeof raw !== "object") throw new Error(`${at} is not an object`)
  const r = raw as Record<string, unknown>
  try {
    const key = typeof r.key === "string" ? r.key.trim() : ""
    if (!KEY_RE.test(key)) throw new Error("key must look like source:id")
    if (!KINDS.includes(r.kind as WorkKind)) throw new Error("kind is fix, feature or improvement")
    const title = text(r.title, 140)
    if (!title) throw new Error("title is required")
    const step = r.step
    if (typeof step !== "number" || !Number.isInteger(step) || step < 0 || step > LIVE_STEP) throw new Error("step is 0 to 5")
    const emails = Array.isArray(r.raised_by_emails) ? r.raised_by_emails : []
    const history = Array.isArray(r.history) ? r.history : []
    return {
      key,
      kind: r.kind as WorkKind,
      title,
      summary: text(r.summary, 1000),
      area: text(r.area, 60),
      step,
      waitingOn: text(r.waiting_on, 60),
      onHold: r.on_hold === true,
      raisedBy: text(r.raised_by, 60),
      raisedByEmails: emails
        .filter((e): e is string => typeof e === "string")
        .map((e) => e.trim().toLowerCase())
        .filter((e) => EMAIL_RE.test(e))
        .slice(0, 10),
      raisedOn: day(r.raised_on),
      nextStep: text(r.next_step, 300),
      clients: text(r.clients, 200),
      reference: text(r.reference, 100),
      history: history.slice(-20).map((h) => {
        const e = (h ?? {}) as Record<string, unknown>
        const t = text(e.text, 300)
        if (!t) throw new Error("history text is required")
        return { on: day(e.on) ?? "", text: t }
      }),
    }
  } catch (error) {
    throw new Error(`${at}: ${(error as Error).message}`)
  }
}

/** Validates the run's body `{ items: [...] }`. Throws with a readable message. */
export function parseWorkStatusPayload(body: unknown): IncomingItem[] {
  const items = (body as { items?: unknown } | null)?.items
  if (!Array.isArray(items)) throw new Error("body must be { items: [...] }")
  if (items.length > MAX_ITEMS) throw new Error(`at most ${MAX_ITEMS} items`)
  const parsed = items.map(parseItem)
  const keys = new Set<string>()
  for (const item of parsed) {
    if (keys.has(item.key)) throw new Error(`duplicate key ${item.key}`)
    keys.add(item.key)
  }
  return parsed
}

export type MergedRow = IncomingItem & {
  stepChanged: boolean
  liveOn: string | null
  hidden: boolean
  titleOverride: string | null
  nextStepOverride: string | null
  /** True when an existing row moved to Live in this run (bell notice, What's new). */
  wentLive: boolean
}

/**
 * Merges one incoming item over what is stored (Q600): a step change clears
 * the admin's hide and rewording; Live stamps live_on once. A brand new item
 * arriving already Live gets live_on but no notice (nothing moved).
 */
export function mergeItem(incoming: IncomingItem, stored: StoredItem | undefined, today: string): MergedRow {
  const stepChanged = !stored || stored.step !== incoming.step
  const wasLive = (stored?.step ?? -1) >= LIVE_STEP
  const isLive = incoming.step >= LIVE_STEP
  const keepEdits = stored && !stepChanged
  return {
    ...incoming,
    stepChanged,
    liveOn: isLive ? (wasLive ? (stored?.liveOn ?? today) : today) : null,
    hidden: keepEdits ? stored.hidden : false,
    titleOverride: keepEdits ? stored.titleOverride : null,
    nextStepOverride: keepEdits ? stored.nextStepOverride : null,
    wentLive: !!stored && !wasLive && isLive,
  }
}

/** Which list a stored item sits on (Q609). */
export function isDone(step: number, liveOn: string | null, today: string): boolean {
  if (step < LIVE_STEP || !liveOn) return false
  return daysBetweenISO(liveOn, today) > LIVE_DAYS_ON_LIST
}
