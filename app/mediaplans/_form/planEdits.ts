import { useCallback, useLayoutEffect, useRef } from "react"

import type { AvaPlanEdits } from "@/lib/ava/tools/types"
import {
  compactPlanLines,
  mergePlanEditLine,
  planEditFingerprint,
  PLAN_EDIT_CHANNEL_KEYS,
  PLAN_EDIT_CHANNELS,
  isPlanEditChannel,
  type PlanEditChannel,
  type PlanEditLine,
} from "@/lib/ava/lineItems/planEditOps"

import type { PlanChannelKey, PlanChannelRecord } from "./planChannels"

type Rows = Record<string, unknown>[]
const CARD_LIFETIME_MS = 30 * 60 * 1000

/**
 * Q85-86: Ava's edit card on both plan pages. Pure: the rows each changed
 * channel should hydrate with, or an Error saying why the card can't apply
 * (too old, a channel switched off, or lines that changed after it was drawn).
 */
export function planEditRows(
  edits: AvaPlanEdits,
  rowsOf: (key: PlanEditChannel) => Rows,
  isOn: (key: PlanEditChannel) => boolean,
  now = Date.now(),
): Map<PlanEditChannel, Rows> {
  if (!(now - edits.createdAt < CARD_LIFETIME_MS)) throw new Error("This card is more than 30 minutes old. Ask me again for a fresh one.")
  const out = new Map<PlanEditChannel, Rows>()
  for (const [channel, fingerprint] of Object.entries(edits.fingerprints)) {
    if (!isPlanEditChannel(channel)) throw new Error("This card names a channel the form doesn't have.")
    const name = PLAN_EDIT_CHANNELS[channel].label
    if (!isOn(channel)) throw new Error(`${name} is switched off now. Switch it on, or ask me again.`)
    const rows = rowsOf(channel)
    if (planEditFingerprint(compactPlanLines(channel, rows)) !== fingerprint) {
      throw new Error(`The ${name} lines changed after I drew this card. Ask me again so the card matches the form.`)
    }
    out.set(channel, [...rows])
  }
  for (const c of edits.changes) {
    const rows = out.get(c.channel)
    if (!rows || !rows[c.n - 1]) throw new Error("This card doesn't match the form. Ask me again.")
    rows[c.n - 1] = mergePlanEditLine(rows[c.n - 1], c.before, c.after)
  }
  return out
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

  const applyPlanEdits = useCallback((edits: AvaPlanEdits): string => {
    const next = planEditRows(edits, rowsOf, (k) => latest.current.isOn(k))
    for (const [key, rows] of next) latest.current.hydrate(key, rows)
    const n = edits.changes.length
    return `Changed ${n} line${n === 1 ? "" : "s"} on the form. Check the months and fees, then press Save.`
  }, [])

  return { getPlanLines, applyPlanEdits }
}
