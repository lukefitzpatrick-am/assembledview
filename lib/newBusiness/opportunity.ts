/**
 * New business (NB1) rules, shared by the pages and the routes. Luke, 14 Dec
 * 2026: stages are Lead, RFP and Pitch, then Won or Lost (Q364, no chance of
 * winning); value is expected total billing, ex GST (Q363), stored in cents.
 */
import type { Tone } from "@/lib/design/status"
import { formatCurrencyAUD } from "@/lib/format/currency"
import { toCents } from "@/lib/money/cents"
import { parseMoney } from "@/lib/money/parse"

export const OPEN_STAGES = ["lead", "rfp", "pitch"] as const
export const STAGES = [...OPEN_STAGES, "won", "lost"] as const
export type Stage = (typeof STAGES)[number]

export const STAGE_LABEL: Record<Stage, string> = { lead: "Lead", rfp: "RFP", pitch: "Pitch", won: "Won", lost: "Lost" }

export const SOURCES = ["referral", "tender", "inbound", "outbound"] as const
export type Source = (typeof SOURCES)[number]
export const SOURCE_LABEL: Record<Source, string> = { referral: "Referral", tender: "Tender", inbound: "Inbound", outbound: "Outbound" }

/** The six folders in each prospect's channel (agreed 9 Dec, Q238). */
export const PITCH_FOLDERS = [
  "01. Brief & RFP",
  "02. Research",
  "03. Strategy & Planning",
  "04. Response & Deck",
  "05. Commercials",
  "06. Contracts & NDA",
] as const

/** Starter tasks on the Codex pitch project (Q365). */
export const PITCH_TASKS = ["Conflict check", "Bid or no-bid", "Pricing approved", "Deck rehearsal", "Win or loss review"] as const

export function isOpen(stage: string): boolean {
  return (OPEN_STAGES as readonly string[]).includes(stage)
}

/** The fields a person can set. `undefined` = not sent (leave as is); `null` = clear. */
export type OpportunityInput = {
  name?: string
  clientId?: number | null
  stage?: Stage
  ownerEmail?: string
  valueCents?: number | null
  source?: Source | null
  nextStep?: string | null
  nextStepDue?: string | null
  nda?: boolean
  notes?: string | null
  lostReason?: string | null
}

type Parsed = { ok: true; value: OpportunityInput } | { ok: false; error: string }

const EMAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/
const YMD = /^\d{4}-\d{2}-\d{2}$/

function text(raw: unknown, max: number, what: string): { v: string | null } | { error: string } {
  if (raw === null || raw === "") return { v: null }
  if (typeof raw !== "string") return { error: `${what} must be text.` }
  const t = raw.trim()
  if (t.length > max) return { error: `${what} is too long (${max} characters at most).` }
  return { v: t || null }
}

/**
 * Checks a create or edit body from the browser. On create the name is
 * required; everything else is optional. Unknown keys are ignored.
 */
export function parseOpportunityInput(body: unknown, mode: "create" | "update"): Parsed {
  if (!body || typeof body !== "object") return { ok: false, error: "Nothing was sent." }
  const b = body as Record<string, unknown>
  const out: OpportunityInput = {}

  if (b.name !== undefined || mode === "create") {
    const n = typeof b.name === "string" ? b.name.trim().replace(/\s+/g, " ") : ""
    if (!n) return { ok: false, error: "Give the opportunity a name." }
    if (n.length > 120) return { ok: false, error: "The name is too long (120 characters at most)." }
    out.name = n
  }
  if (b.clientId !== undefined) {
    if (b.clientId === null || b.clientId === "") out.clientId = null
    else {
      const id = Number(b.clientId)
      if (!Number.isSafeInteger(id) || id <= 0) return { ok: false, error: "Pick a client from the list." }
      out.clientId = id
    }
  }
  if (b.stage !== undefined) {
    if (!(STAGES as readonly unknown[]).includes(b.stage)) return { ok: false, error: "Pick a stage." }
    out.stage = b.stage as Stage
  }
  if (b.ownerEmail !== undefined) {
    const e = typeof b.ownerEmail === "string" ? b.ownerEmail.trim().toLowerCase() : ""
    if (!EMAIL.test(e) || e.length > 320) return { ok: false, error: "The owner must be an email address." }
    out.ownerEmail = e
  }
  if (b.value !== undefined) {
    if (b.value === null || b.value === "") out.valueCents = null
    else {
      const dollars = parseMoney(b.value)
      if (dollars === null || dollars < 0 || dollars > 1e10) return { ok: false, error: "Total billing must be a dollar amount, 0 or more." }
      out.valueCents = toCents(dollars)
    }
  }
  if (b.source !== undefined) {
    if (b.source === null || b.source === "") out.source = null
    else if ((SOURCES as readonly unknown[]).includes(b.source)) out.source = b.source as Source
    else return { ok: false, error: "Pick a source." }
  }
  if (b.nextStepDue !== undefined) {
    if (b.nextStepDue === null || b.nextStepDue === "") out.nextStepDue = null
    else if (typeof b.nextStepDue === "string" && YMD.test(b.nextStepDue) && !Number.isNaN(Date.parse(b.nextStepDue))) out.nextStepDue = b.nextStepDue
    else return { ok: false, error: "The next step date must be a date." }
  }
  if (b.nda !== undefined) {
    // It decides the kind of Teams channel, so it is set once, at create.
    if (mode === "update") return { ok: false, error: "NDA can't be changed after the opportunity is made." }
    if (typeof b.nda !== "boolean") return { ok: false, error: "NDA must be ticked or not." }
    out.nda = b.nda
  }
  for (const [key, max, what] of [
    ["nextStep", 300, "The next step"],
    ["notes", 4000, "Notes"],
    ["lostReason", 500, "The lost reason"],
  ] as const) {
    if (b[key] === undefined) continue
    const r = text(b[key], max, what)
    if ("error" in r) return { ok: false, error: r.error }
    out[key] = r.v
  }
  return { ok: true, value: out }
}

const TEAMS_BAD = /[~#%&*{}+/\\:<>?|'",]/g

/** Teams channel name for a prospect: its name without the characters Teams refuses, at most 50 characters. */
/** Names compared the way people read them: case, spacing and ends ignored. */
export function sameNameKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase()
}

export function prospectChannelName(name: string): string {
  const clean = name.replace(TEAMS_BAD, " ").replace(/\s+/g, " ").trim().replace(/^[._\s]+/, "")
  return clean.slice(0, 50).trim().replace(/\.+$/, "")
}

/** 1 July on or before a Melbourne date (YYYY-MM-DD): the start of its financial year. */
export function financialYearStart(todayISO: string): string {
  const [y, m] = todayISO.split("-").map(Number)
  return `${m >= 7 ? y : y - 1}-07-01`
}

/** What the pages pass to the browser (a store row fits it). */
export type OpportunityView = {
  id: number
  name: string
  clientId: number | null
  clientName: string | null
  stage: string
  ownerEmail: string
  valueCents: number | null
  source: string | null
  nextStep: string | null
  nextStepDue: string | null
  nda: boolean
  notes: string | null
  lostReason: string | null
  codexProjectId: number | null
  teamsStatus: string
  teamsError: string | null
  channelWebUrl: string | null
  folderWebUrl: string | null
  createdAt: string
  updatedAt: string
}

/** Dollars from stored cents, for a form field ("" when not set). */
export function centsToDollarsText(cents: number | null): string {
  return cents === null ? "" : (cents / 100).toFixed(2).replace(/\.00$/, "")
}

export const STAGE_TONE: Record<string, Tone> = { lead: "neutral", rfp: "insight", pitch: "action", won: "outcome", lost: "cancelled" }

/** Stored cents as dollars for display. Lives here, not in the "use client" file, because server pages call it too. */
export function money(cents: number | null): string {
  return cents === null ? "Not set" : formatCurrencyAUD(cents / 100)
}
