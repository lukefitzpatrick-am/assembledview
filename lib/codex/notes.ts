/**
 * Codex phase 3 (switch `codex_notes`): the pure rules for notes, decisions
 * and client or MBA threads. No database here; the stores are
 * `notesRepo.ts`, `decisionsRepo.ts` and `threadsRepo.ts`.
 *
 * Everything belongs to one scope: a client (ref: the client id) or an MBA
 * (ref: the MBA number in lower case), the same pair the work view uses.
 */
import { parseLinkTarget } from "@/lib/codex/links"

export type CodexScope = { kind: "client" | "mba"; ref: string }

/** A scope from `?kind=&ref=`; the MBA number is kept in lower case. Null when malformed. */
export function parseScope(kind: unknown, ref: unknown): CodexScope | null {
  const target = parseLinkTarget(kind, ref)
  if (!target || (target.kind !== "client" && target.kind !== "mba")) return null
  return { kind: target.kind, ref: target.kind === "mba" ? target.ref.toLowerCase() : target.ref }
}

// ---------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------

export const NOTE_TITLE_MAX = 200
export const NOTE_BODY_MAX = 100_000
export const COMMENT_BODY_MAX = 10_000
/** How long opening the editor holds the note; typing renews it. */
export const NOTE_LOCK_MS = 2 * 60 * 1000

export const NOTE_TEMPLATES = {
  brief: {
    label: "Campaign brief",
    title: "Campaign brief",
    body: [
      "## Objective",
      "",
      "## Audience",
      "",
      "## Key message",
      "",
      "## Channels and budget",
      "",
      "## Timing",
      "",
      "## Measures of success",
      "",
      "## Mandatories and approvals",
      "",
    ].join("\n"),
  },
  wrap: {
    label: "Wrap report",
    title: "Wrap report",
    body: [
      "## Summary",
      "",
      "## Results against objectives",
      "",
      "## What worked",
      "",
      "## What to change next time",
      "",
      "## Spend and delivery",
      "",
      "## Next steps",
      "",
    ].join("\n"),
  },
  call: {
    label: "Client call notes",
    title: "Client call notes",
    body: ["## Attendees", "", "## Discussed", "", "## Decisions", "", "## Actions", "", "- [ ] ", ""].join("\n"),
  },
} as const

export type NoteTemplateKey = keyof typeof NOTE_TEMPLATES

export function isNoteTemplateKey(value: unknown): value is NoteTemplateKey {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(NOTE_TEMPLATES, value)
}

/** A title: one line, trimmed, 1 to 200 characters. Null when not usable. */
export function parseNoteTitle(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const title = raw.replace(/\s+/g, " ").trim()
  return title && title.length <= NOTE_TITLE_MAX ? title : null
}

/** A body: any text up to 100,000 characters (empty is allowed). Null when not usable. */
export function parseNoteBody(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const body = raw.replace(/\r\n?/g, "\n")
  return body.length <= NOTE_BODY_MAX ? body : null
}

/** A comment or thread message: trimmed, 1 to 10,000 characters. Null when not usable. */
export function parseMessageBody(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const body = raw.replace(/\r\n?/g, "\n").trim()
  return body && body.length <= COMMENT_BODY_MAX ? body : null
}

export type NoteLock = { email: string | null; until: string | null }

/** Who holds the note now, or null when nobody does (no lock or it has lapsed). */
export function activeLockHolder(lock: NoteLock, nowMs: number): string | null {
  if (!lock.email || !lock.until) return null
  const until = Date.parse(lock.until)
  return Number.isFinite(until) && until > nowMs ? lock.email : null
}

/** May `email` take or renew the lock? Yes when nobody holds it or they already do. */
export function canTakeLock(lock: NoteLock, email: string, nowMs: number): boolean {
  const holder = activeLockHolder(lock, nowMs)
  return holder == null || holder === email
}

/** People in `next` who were not in `previous` (new mentions only are told). */
export function newlyMentioned(previous: readonly string[], next: readonly string[]): string[] {
  const before = new Set(previous)
  return [...new Set(next)].filter((e) => !before.has(e))
}

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

export const DECISION_TEXT_MAX = 500
export const DECISION_RATIONALE_MAX = 4000
export const DECISION_OPTIONS_MAX = 10
export const DECISION_OPTION_MAX = 200

export type DecisionInput = {
  question: string
  options: string[]
  choice: string
  rationale: string | null
  decided_by_email: string
  decided_on: string
  plan_version_id: number | null
  supersedes_id: number | null
}

const YMD = /^\d{4}-\d{2}-\d{2}$/
const EMAIL = /^[^\s@<>]+@[^\s@<>]+$/

function oneLine(raw: unknown, max: number): string | null {
  if (typeof raw !== "string") return null
  const text = raw.replace(/\s+/g, " ").trim()
  return text && text.length <= max ? text : null
}

function positiveId(raw: unknown): number | null | undefined {
  if (raw == null || raw === "") return null
  const n = Number(raw)
  return Number.isSafeInteger(n) && n > 0 ? n : undefined
}

/**
 * A decision from a POST body, or the reason it is refused. `decided_by`
 * defaults to the author; a date defaults to `today` (Sydney, YYYY-MM-DD).
 * The author is never read from the body.
 */
export function parseDecisionInput(
  raw: unknown,
  author: string,
  today: string,
): { ok: true; value: DecisionInput } | { ok: false; message: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, message: "Expected an object body." }
  const b = raw as Record<string, unknown>
  const question = oneLine(b.question, DECISION_TEXT_MAX)
  if (!question) return { ok: false, message: `Give the question, up to ${DECISION_TEXT_MAX} characters.` }
  const choice = oneLine(b.choice, DECISION_TEXT_MAX)
  if (!choice) return { ok: false, message: `Give the choice made, up to ${DECISION_TEXT_MAX} characters.` }
  const optionsRaw = b.options == null ? [] : b.options
  if (!Array.isArray(optionsRaw) || optionsRaw.length > DECISION_OPTIONS_MAX) {
    return { ok: false, message: `Options are a list of up to ${DECISION_OPTIONS_MAX}.` }
  }
  const options: string[] = []
  for (const o of optionsRaw) {
    const text = oneLine(o, DECISION_OPTION_MAX)
    if (!text) return { ok: false, message: `Each option is one line of up to ${DECISION_OPTION_MAX} characters.` }
    if (!options.includes(text)) options.push(text)
  }
  let rationale: string | null = null
  if (b.rationale != null && b.rationale !== "") {
    if (typeof b.rationale !== "string" || b.rationale.trim().length > DECISION_RATIONALE_MAX) {
      return { ok: false, message: `The reason is up to ${DECISION_RATIONALE_MAX} characters.` }
    }
    rationale = b.rationale.replace(/\r\n?/g, "\n").trim() || null
  }
  const decidedBy = b.decided_by_email == null || b.decided_by_email === "" ? author : String(b.decided_by_email).trim().toLowerCase()
  if (!EMAIL.test(decidedBy) || decidedBy.length > 320) return { ok: false, message: "Who decided must be an email address." }
  const decidedOn = b.decided_on == null || b.decided_on === "" ? today : String(b.decided_on)
  if (!YMD.test(decidedOn) || Number.isNaN(Date.parse(`${decidedOn}T00:00:00Z`))) return { ok: false, message: "The date must be YYYY-MM-DD." }
  if (decidedOn > today) return { ok: false, message: "A decision can't be dated in the future." }
  const planVersionId = positiveId(b.plan_version_id)
  if (planVersionId === undefined) return { ok: false, message: "plan_version_id must be a version id." }
  const supersedesId = positiveId(b.supersedes_id)
  if (supersedesId === undefined) return { ok: false, message: "supersedes_id must be a decision id." }
  return {
    ok: true,
    value: { question, options, choice, rationale, decided_by_email: decidedBy, decided_on: decidedOn, plan_version_id: planVersionId, supersedes_id: supersedesId },
  }
}
