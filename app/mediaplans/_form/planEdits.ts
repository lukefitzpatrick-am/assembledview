import { useCallback, useLayoutEffect, useRef } from "react"

import type { AvaPlanEdits } from "@/lib/ava/tools/types"
import { formatBurstDateLocal, parseBurstDateLocal } from "@/lib/mediaplan/burstDate"
import {
  compactPlanLines,
  mergePlanEditLine,
  newPlanEditRow,
  planEditFingerprint,
  PLAN_EDIT_CHANNEL_KEYS,
  PLAN_EDIT_CHANNELS,
  isPlanEditChannel,
  type PlanCampaignDates,
  type PlanEditChannel,
  type PlanEditLine,
} from "@/lib/ava/lineItems/planEditOps"

import { PLAN_CHANNEL_FORM_FLAG, type PlanChannelKey, type PlanChannelRecord } from "./planChannels"

type Rows = Record<string, unknown>[]
const CARD_LIFETIME_MS = 30 * 60 * 1000
const LANDING_WAIT_MS = 5000

/**
 * Q85-86: Ava's edit card on both plan pages. Pure: the rows each changed
 * channel should hydrate with and the channels to switch on, or an Error
 * saying why the card can't apply (too old, a channel switched off with lines
 * on it, or lines that changed after it was drawn). A channel that is off and
 * empty is switched on for the lines Ava adds (Q777).
 */
export function planEditRows(
  edits: AvaPlanEdits,
  rowsOf: (key: PlanEditChannel) => Rows,
  isOn: (key: PlanEditChannel) => boolean,
  now = Date.now(),
): { rows: Map<PlanEditChannel, Rows>; switchOn: PlanEditChannel[] } {
  if (!(now - edits.createdAt < CARD_LIFETIME_MS)) throw new Error("This card is more than 30 minutes old. Ask me again for a fresh one.")
  const out = new Map<PlanEditChannel, Rows>()
  const switchOn: PlanEditChannel[] = []
  for (const [channel, fingerprint] of Object.entries(edits.fingerprints)) {
    if (!isPlanEditChannel(channel)) throw new Error("This card names a channel the form doesn't have.")
    const name = PLAN_EDIT_CHANNELS[channel].label
    const rows = isOn(channel) ? rowsOf(channel) : []
    if (!isOn(channel)) {
      const addsOnly = edits.changes.every((c) => c.channel !== channel || c.before.bursts.length === 0)
      if (!addsOnly || rowsOf(channel).length > 0) throw new Error(`${name} is switched off now. Switch it on, or ask me again.`)
      switchOn.push(channel)
    }
    if (planEditFingerprint(compactPlanLines(channel, rows)) !== fingerprint) {
      throw new Error(`The ${name} lines changed after I drew this card. Ask me again so the card matches the form.`)
    }
    out.set(channel, [...rows])
  }
  for (const c of edits.changes) {
    const rows = out.get(c.channel)
    if (!rows) throw new Error("This card doesn't match the form. Ask me again.")
    if (c.before.bursts.length === 0 && c.after.added) {
      // A line Ava adds goes after the lines already there (never over one); the fingerprint already matched them.
      rows.push(newPlanEditRow(c.after))
      continue
    }
    if (!rows[c.n - 1]) throw new Error("This card doesn't match the form. Ask me again.")
    rows[c.n - 1] = mergePlanEditLine(rows[c.n - 1], c.before, c.after)
  }
  return { rows: out, switchOn }
}

/** The form's campaign dates as local YYYY-MM-DD, or null when either is missing. */
function planCampaignFromForm(start: unknown, end: unknown): PlanCampaignDates | null {
  if (!(start instanceof Date) || !(end instanceof Date) || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null
  const dates = { start: formatBurstDateLocal(start), end: formatBurstDateLocal(end) }
  // As the server reads them (coercePlanCampaign): an end before the start counts as no dates.
  return dates.start <= dates.end ? dates : null
}

/**
 * The bridge actions both pages register: `getPlanLines` (the digital lines
 * the chat sends) and `applyPlanEdits` (the card's Apply press). Each page
 * passes its own `hydrate`: create sets the line resume, edit sets the loaded
 * line state, and the container re-hydrates as on a load. Saves nothing.
 */
export function usePlanEditBridge(args: {
  channels: PlanChannelRecord<{ mediaLineItems: unknown[] }>
  isOn: (key: PlanChannelKey) => boolean
  hydrate: (key: PlanEditChannel, rows: Rows) => void
  /** Q777: switch a channel on for the lines Ava adds. */
  switchOn: (key: PlanEditChannel) => void
  /** The form's campaign dates (Date values), and the Q778 setter. */
  getCampaignDates: () => { start: unknown; end: unknown }
  setCampaignDates: (start: Date, end: Date) => void
}) {
  const latest = useRef(args)
  useLayoutEffect(() => {
    latest.current = args
  })
  const rowsOf = (key: PlanEditChannel) => (latest.current.channels[key].mediaLineItems ?? []) as Rows

  const getPlanLines = useCallback(
    (): PlanEditLine[] =>
      PLAN_EDIT_CHANNEL_KEYS.filter((k) => latest.current.isOn(k)).flatMap((k) => compactPlanLines(k, rowsOf(k))),
    [],
  )

  const getPlanCampaign = useCallback((): PlanCampaignDates | null => {
    const { start, end } = latest.current.getCampaignDates()
    return planCampaignFromForm(start, end)
  }, [])

  const applyPlanEdits = useCallback(async (edits: AvaPlanEdits): Promise<string> => {
    const { rows: next, switchOn } = planEditRows(edits, rowsOf, (k) => latest.current.isOn(k))
    const dates = edits.campaign
    if (dates) {
      // The card was drawn for these dates: refuse when the person changed them since.
      const now = getPlanCampaign()
      if (JSON.stringify(now) !== JSON.stringify(dates.was)) throw new Error("The campaign dates changed after I drew this card. Ask me again.")
      latest.current.setCampaignDates(parseBurstDateLocal(dates.start), parseBurstDateLocal(dates.end))
    }
    for (const key of switchOn) latest.current.switchOn(key)
    for (const [key, rows] of next) latest.current.hydrate(key, rows)
    // Say "added" only once the form shows the lines: read them back as the chat would.
    const want = [...next].map(([key, rows]) => [key, compactPlanLines(key, rows).length] as const)
    const landed = () => want.every(([key, n]) => latest.current.isOn(key) && compactPlanLines(key, rowsOf(key)).length >= n)
    for (let waited = 0; !landed() && waited < LANDING_WAIT_MS; waited += 100) await new Promise((r) => setTimeout(r, 100))
    await new Promise((r) => setTimeout(r, 300)) // a late re-hydrate would empty them again: look once more
    const missing = want.filter(([key, n]) => !latest.current.isOn(key) || compactPlanLines(key, rowsOf(key)).length < n)
    const first = want[0]?.[0]
    if (first && typeof document !== "undefined") {
      document.getElementById(`media-section-${PLAN_CHANNEL_FORM_FLAG[first]}`)?.scrollIntoView({ behavior: "smooth", block: "start" })
    }
    if (missing.length > 0) {
      const names = missing.map(([key]) => PLAN_EDIT_CHANNELS[key].label).join(" and ")
      return `I applied the card, but the ${names} lines aren't showing on the form yet. Nothing is saved. Scroll to that section: if they still aren't there, ask me again (don't reload, it drops unsaved changes).`
    }
    const added = edits.changes.filter((c) => c.before.bursts.length === 0).length
    const changed = edits.changes.length - added
    const parts = [
      ...(added ? [`added ${added} line${added === 1 ? "" : "s"}`] : []),
      ...(changed ? [`changed ${changed} line${changed === 1 ? "" : "s"}`] : []),
      ...(dates ? [`set the campaign to ${dates.start} to ${dates.end}`] : []),
    ]
    const said = parts.join(", ")
    return `${said.charAt(0).toUpperCase()}${said.slice(1)} on the form. Check the lines and fees, then press Save.`
  }, [getPlanCampaign])

  return { getPlanLines, getPlanCampaign, applyPlanEdits }
}
