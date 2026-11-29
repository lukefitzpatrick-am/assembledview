/**
 * Codex links (roadmap phase 1, migration 0127): pure rules. A work item
 * links to the things it is about. This module validates what a caller may
 * send; lib/codex/linksRepo.ts checks the target exists and writes.
 *
 * Phase 1 writes the app kinds and url. Phase 2 (switch codex_m365) adds
 * the m365_* kinds: this module only checks their shape; the route checks
 * them against Microsoft (lib/codex/m365Links.ts) and the store sets their
 * owner from the session.
 */

export const LINK_FROM_KINDS = ["task", "note", "decision", "thread"] as const
export type LinkFromKind = (typeof LINK_FROM_KINDS)[number]

export const LINK_TO_KINDS = [
  "client",
  "mba",
  "line",
  "billing",
  "meeting",
  "task",
  "url",
  "m365_mail",
  "m365_message",
  "m365_file",
] as const
export type LinkToKind = (typeof LINK_TO_KINDS)[number]

/** Kinds a person can add in phase 1. */
export const LINK_WRITABLE_KINDS = ["client", "mba", "line", "billing", "meeting", "task", "url"] as const
export type LinkWritableKind = (typeof LINK_WRITABLE_KINDS)[number]

/** Microsoft 365 kinds (phase 2, switch codex_m365). Each carries an owner: the session that added it. */
export const M365_LINK_KINDS = ["m365_mail", "m365_message", "m365_file"] as const
export type M365LinkKind = (typeof M365_LINK_KINDS)[number]

export const LINK_LABEL_MAX = 300
export const LINK_URL_MAX = 2000
/** One item keeps at most this many links. */
export const LINKS_PER_ITEM_MAX = 50

export type LinkInput = { kind: LinkWritableKind | M365LinkKind; ref: string; label: string | null }

export type LinkParse = { ok: true; value: LinkInput } | { ok: false; error: string; message: string }

export type CodexLink = {
  id: number
  from_kind: LinkFromKind
  from_id: number
  to_kind: LinkToKind
  to_ref: string
  label: string | null
  /** For m365_* links: the person whose Microsoft 365 item it is. Null otherwise. */
  owner_email: string | null
  /** True when the item is only the owner's to see (an email, a personal OneDrive file) and the viewer isn't them: ref and label are blank. */
  private?: boolean
  created_by_email: string
  created_at: string
}

const ID_RE = /^[1-9][0-9]{0,15}$/
/** As composeLink: an MBA number as the app stores them, spaces allowed inside. */
const MBA_RE = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,39}$/
/** A plan line id (lib/mediaplan/lineItemIds.ts builds MBA, code, number); no spaces or slashes. */
const LINE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/
const ANGLE_RE = /[<>]/

export function isLinkToKind(value: unknown): value is LinkToKind {
  return typeof value === "string" && (LINK_TO_KINDS as readonly string[]).includes(value)
}

export function isM365LinkKind(value: unknown): value is M365LinkKind {
  return typeof value === "string" && (M365_LINK_KINDS as readonly string[]).includes(value)
}

export function isLinkWritableKind(value: unknown): value is LinkWritableKind {
  return typeof value === "string" && (LINK_WRITABLE_KINDS as readonly string[]).includes(value)
}

/** An http(s) URL with no user or password, else null. Returned normalised. */
export function parseLinkUrl(raw: string): string | null {
  if (raw.length > LINK_URL_MAX) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null
  if (url.username || url.password) return null
  return url.toString()
}

/** The target ref for `kind`, trimmed and checked for shape only (no lookup). */
export function parseLinkRef(kind: LinkWritableKind, raw: unknown): string | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null
  const ref = String(raw).trim()
  if (!ref) return null
  switch (kind) {
    case "client":
    case "billing":
    case "meeting":
    case "task":
      return ID_RE.test(ref) && Number.isSafeInteger(Number(ref)) ? String(Number(ref)) : null
    case "mba":
      return MBA_RE.test(ref) ? ref : null
    case "line":
      return LINE_RE.test(ref) ? ref : null
    case "url":
      return parseLinkUrl(ref)
  }
}

/** A label: one line, trimmed, capped, no angle brackets. Empty is null. */
export function parseLinkLabel(raw: unknown): string | null | undefined {
  if (raw == null) return null
  if (typeof raw !== "string") return undefined
  const label = raw.replace(/\s+/g, " ").trim()
  if (!label) return null
  if (label.length > LINK_LABEL_MAX || ANGLE_RE.test(label)) return undefined
  return label
}

/**
 * A POST body `{ kind, ref, label? }`. Anything about the author or owner is
 * ignored. With `m365` (switch codex_m365 on) the m365_* kinds pass with
 * their raw ref (an email id, a file address, a Teams link), which the
 * route then checks against Microsoft.
 */
export function parseLinkInput(body: unknown, opts: { m365?: boolean } = {}): LinkParse {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "bad_request", message: "Expected an object body." }
  }
  const b = body as Record<string, unknown>
  if (opts.m365 && isM365LinkKind(b.kind)) {
    const ref = typeof b.ref === "string" ? b.ref.trim() : ""
    if (!ref || ref.length > LINK_URL_MAX) return { ok: false, error: "invalid_ref", message: `That is not a valid ${KIND_NOUN[b.kind]}.` }
    const label = parseLinkLabel(b.label)
    if (label === undefined) {
      return { ok: false, error: "invalid_label", message: `A label is one line of up to ${LINK_LABEL_MAX} characters, without < or >.` }
    }
    return { ok: true, value: { kind: b.kind, ref, label } }
  }
  if (!isLinkWritableKind(b.kind)) {
    return { ok: false, error: "invalid_kind", message: "Link to a client, MBA, plan line, billing record, meeting, task or web link." }
  }
  const ref = parseLinkRef(b.kind, b.ref)
  if (ref == null) return { ok: false, error: "invalid_ref", message: `That is not a valid ${KIND_NOUN[b.kind]}.` }
  const label = parseLinkLabel(b.label)
  if (label === undefined) {
    return { ok: false, error: "invalid_label", message: `A label is one line of up to ${LINK_LABEL_MAX} characters, without < or >.` }
  }
  return { ok: true, value: { kind: b.kind, ref, label } }
}

export const KIND_NOUN: Record<LinkToKind, string> = {
  client: "client",
  mba: "MBA number",
  line: "plan line",
  billing: "billing record",
  meeting: "meeting",
  task: "task",
  url: "web link",
  m365_mail: "email",
  m365_message: "Teams message",
  m365_file: "file",
}

/** A target from query params `?kind=&ref=` for the backlinks read. */
export function parseLinkTarget(kind: unknown, ref: unknown): { kind: LinkWritableKind; ref: string } | null {
  if (!isLinkWritableKind(kind) || kind === "url") return null
  const parsed = parseLinkRef(kind, ref)
  return parsed == null ? null : { kind, ref: parsed }
}
