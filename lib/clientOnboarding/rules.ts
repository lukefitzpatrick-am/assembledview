/**
 * The client Onboarding tab's rules (Luke Q570 to Q579, 15 Dec 2026). Pure.
 * Items a person changed are stored; items AV can see evidence for tick
 * themselves at read time and are never stored as done.
 */
import { addDaysISO, daysBetweenISO } from "@/lib/dates/civil"
import { sydneyBusinessDaysUntil } from "@/lib/specs/sydneyBusinessDays"

import { PHASES, TEMPLATE_DAYS, type AutoRule, type OnboardingTemplate, type Required, type TemplateItem } from "./template"

export const ITEM_STATES = ["todo", "waiting", "done", "not_needed"] as const
export type ItemState = (typeof ITEM_STATES)[number]
export const STATE_LABEL: Record<ItemState, string> = {
  todo: "To do",
  waiting: "Waiting on client",
  done: "Done",
  not_needed: "Not needed",
}

export function isItemState(v: unknown): v is ItemState {
  return typeof v === "string" && (ITEM_STATES as readonly string[]).includes(v)
}

export type SetupStatus = "setting_up" | "active" | "archived"

export type StoredItem = {
  key: string
  state: ItemState
  note: string | null
  ownerEmail: string | null
  waitingSince: string | null
  doneBy: string | null
  doneAt: string | null
}

/** Amber after 3 business days over (or waiting), red after 10 (CS-04 timings). */
export type Lateness = "none" | "over" | "amber" | "red"
export function latenessFor(businessDays: number): Lateness {
  if (businessDays >= 10) return "red"
  if (businessDays >= 3) return "amber"
  if (businessDays > 0) return "over"
  return "none"
}

export type ItemView = {
  key: string
  /** What a person saved (todo when nothing): a change to the note or owner keeps it, so an auto tick is never stored. */
  storedState: ItemState
  label: string
  ownerRole: string
  how: string
  required: Required
  auto: AutoRule | null
  dueDate: string
  state: ItemState
  /** AV saw the evidence; the person can't untick it. */
  autoDone: boolean
  note: string | null
  ownerEmail: string | null
  waitingSince: string | null
  doneBy: string | null
  doneAt: string | null
  lateness: Lateness
  /** Business days over the due date, or waiting on the client. */
  lateDays: number
}

type PhaseView = { phase: number; label: string; items: ItemView[]; done: number }

export type OnboardingView = {
  template: OnboardingTemplate
  startDate: string
  day: number
  totalDays: number
  phases: PhaseView[]
  done: number
  total: number
  /** R items still open: the client is Ready when this is empty. */
  readyLeft: ItemView[]
  /** R and D30 items still open (except 5.3): onboarding can close when this is empty. */
  closeLeft: ItemView[]
  amber: number
  red: number
}

/** 5.3 "Onboarding closed" is ticked by Close onboarding itself, so it never blocks the close. */
export const CLOSE_ITEM_KEY = "5.3"

const closed = (s: ItemState) => s === "done" || s === "not_needed"

export function buildOnboardingView(input: {
  template: OnboardingTemplate
  startDate: string
  leadEmail: string | null
  items: readonly TemplateItem[]
  stored: readonly StoredItem[]
  /** Auto rules whose evidence AV found. "start" and "owners" are worked out here. */
  evidence: ReadonlySet<AutoRule>
  today: string
}): OnboardingView {
  const stored = new Map(input.stored.map((s) => [s.key, s]))
  const base = input.items.map((t) => {
    const s = stored.get(t.key)
    const ownerEmail = s?.ownerEmail ?? (/account lead/i.test(t.ownerRole) ? input.leadEmail : null)
    return { t, s, ownerEmail }
  })
  const seesEvidence = (rule: AutoRule | null) => rule === "start" || (rule !== null && rule !== "owners" && input.evidence.has(rule))
  // 5.1: every other item still open (not stored closed, not ticked by AV) has an owner.
  const ownersOk = base.every(
    ({ t, s, ownerEmail }) => t.auto === "owners" || closed(s?.state ?? "todo") || seesEvidence(t.auto) || Boolean(ownerEmail),
  )
  const sees = (rule: AutoRule | null) => (rule === "owners" ? ownersOk : seesEvidence(rule))

  const views: ItemView[] = base.map(({ t, s, ownerEmail }) => {
    const autoDone = sees(t.auto) && s?.state !== "not_needed"
    const state: ItemState = autoDone ? "done" : (s?.state ?? "todo")
    const dueDate = addDaysISO(input.startDate, t.dueDay)
    let lateDays = 0
    if (state === "waiting" && s?.waitingSince) lateDays = sydneyBusinessDaysUntil(s.waitingSince, input.today)
    else if (state === "todo") lateDays = Math.max(0, sydneyBusinessDaysUntil(dueDate, input.today))
    return {
      key: t.key,
      storedState: s?.state ?? "todo",
      label: t.label,
      ownerRole: t.ownerRole,
      how: t.how,
      required: t.required,
      auto: t.auto,
      dueDate,
      state,
      autoDone,
      note: s?.note ?? null,
      ownerEmail,
      waitingSince: s?.waitingSince ?? null,
      doneBy: autoDone ? "AV" : (s?.doneBy ?? null),
      doneAt: autoDone ? null : (s?.doneAt ?? null),
      lateness: closed(state) ? "none" : latenessFor(lateDays),
      lateDays,
    }
  })

  const phases = PHASES.map(({ phase, label }) => {
    const items = views.filter((_, i) => input.items[i].phase === phase)
    return { phase, label, items, done: items.filter((v) => closed(v.state)).length }
  }).filter((p) => p.items.length > 0)
  const open = views.filter((v) => !closed(v.state))
  const totalDays = TEMPLATE_DAYS[input.template]
  return {
    template: input.template,
    startDate: input.startDate,
    day: Math.min(totalDays, Math.max(1, daysBetween(input.startDate, input.today) + 1)),
    totalDays,
    phases,
    done: views.length - open.length,
    total: views.length,
    readyLeft: open.filter((v) => v.required === "R"),
    closeLeft: open.filter((v) => v.key !== CLOSE_ITEM_KEY),
    amber: open.filter((v) => v.lateness === "amber").length,
    red: open.filter((v) => v.lateness === "red").length,
  }
}

/** NaN when either date is malformed, as before. */
function daysBetween(from: string, to: string): number {
  try {
    return daysBetweenISO(from, to)
  } catch {
    return Number.NaN
  }
}

/** "Not needed" asks for a short reason; nothing else does. */
export function itemChangeProblem(state: ItemState, note: string | null): string | null {
  if (state === "not_needed" && !note?.trim()) return "Say why it is not needed."
  return null
}
