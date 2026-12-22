"use client"

import { Button } from "@/components/ui/button"
import { formatMoney } from "@/lib/format/money"
import { fromCents } from "@/lib/money/cents"
import { lineTotalCents, PLAN_EDIT_CHANNELS, PLAN_SETUP_LABELS, type PlanEditLine } from "@/lib/ava/lineItems/planEditOps"
import type { AvaPlanEdits } from "@/lib/ava/tools/types"

import type { ChatActionState } from "./ChatActionCard"

const money = (cents: number | undefined) => (cents == null ? "none" : formatMoney(fromCents(cents)))

/** A new line's set-up: what's filled, and the channel's fields left blank. */
function setupSummary(line: PlanEditLine): { filled: string; blank: string } {
  const setup = (line.added?.setup ?? {}) as Record<string, unknown>
  const fields = PLAN_EDIT_CHANNELS[line.channel].fields as readonly (keyof typeof PLAN_SETUP_LABELS)[]
  const bids = PLAN_EDIT_CHANNELS[line.channel].bidStrategies as readonly { value: string; label: string }[] | null
  const shown = (k: string) => (k === "bid_strategy" && bids ? (bids.find((o) => o.value === setup[k])?.label ?? String(setup[k])) : String(setup[k]))
  const filled = fields.filter((k) => typeof setup[k] === "string" && setup[k] !== "").map((k) => `${PLAN_SETUP_LABELS[k]}: ${shown(k)}`)
  const blank = fields.filter((k) => !(typeof setup[k] === "string" && setup[k] !== "")).map((k) => PLAN_SETUP_LABELS[k])
  return { filled: filled.join(" · "), blank: blank.join(", ") }
}

/** The bursts that differ, by their dates: a re-dated burst shows as one gone and one added. */
function burstRows(before: PlanEditLine, after: PlanEditLine) {
  const key = (b: { start: string; end: string }) => `${b.start} to ${b.end}`
  const was = new Map(before.bursts.map((b) => [key(b), b.cents]))
  const now = new Map(after.bursts.map((b) => [key(b), b.cents]))
  return [...new Set([...was.keys(), ...now.keys()])]
    .sort()
    .filter((k) => was.get(k) !== now.get(k))
    .map((k) => ({ dates: k, was: was.get(k), now: now.get(k) }))
}

/** Q85: Ava's edits to the plan's lines. Nothing changes until Apply; the person then saves. */
export function PlanEditCard({
  edits,
  state,
  onApply,
  onDismiss,
}: {
  edits: AvaPlanEdits
  state: ChatActionState
  onApply: () => void
  onDismiss: () => void
}) {
  return (
    <div className="flex w-full min-w-0 flex-col gap-2 rounded-lg border border-border bg-card px-3 py-3 shadow-e1">
      <p className="text-xs text-muted-foreground">Plan changes (not applied yet)</p>
      {edits.campaign ? (
        <p className="text-xs text-foreground">
          Campaign dates: {edits.campaign.was ? `${edits.campaign.was.start} to ${edits.campaign.was.end}` : "not set"} →{" "}
          {edits.campaign.start} to {edits.campaign.end}
        </p>
      ) : null}
      <ul className="space-y-2">
        {edits.changes.map((c) => (
          <li key={`${c.channel}-${c.n}`} className="text-xs">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-medium text-foreground">
                {c.after.added ? "New " : ""}
                {PLAN_EDIT_CHANNELS[c.channel].label} line {c.n}
                {c.label || c.after.label ? ` · ${c.label || c.after.label}` : ""}
              </span>
              <span className="num tabular-nums text-foreground">
                {money(lineTotalCents(c.before))} → {money(lineTotalCents(c.after))}
              </span>
            </div>
            {c.after.added ? (
              <>
                <p className="text-muted-foreground">
                  {c.after.added.includesFees ? "Budgets include fees" : "Budgets exclude fees"}
                  {c.after.added.setupFrom ? ` · set-up copied from ${c.after.added.setupFrom}` : ""}
                  {c.after.buyType ? ` · ${c.after.buyType}` : ""}
                  {c.after.rate ? ` at ${c.after.rate}` : ""}
                </p>
                {setupSummary(c.after).filled ? <p className="text-muted-foreground">{setupSummary(c.after).filled}</p> : null}
                {setupSummary(c.after).blank ? <p className="text-muted-foreground">Left blank: {setupSummary(c.after).blank}</p> : null}
              </>
            ) : c.before.buyType !== c.after.buyType || c.before.rate !== c.after.rate ? (
              <p className="text-muted-foreground">
                Buy type {c.before.buyType || "none"}
                {c.before.rate ? ` at ${c.before.rate}` : ""} → {c.after.buyType}
                {c.after.rate ? ` at ${c.after.rate}` : ""}
              </p>
            ) : null}
            {burstRows(c.before, c.after).map((r) => (
              <div key={r.dates} className="flex items-baseline justify-between gap-3 text-muted-foreground">
                <span>{r.dates}</span>
                <span className="num tabular-nums">
                  {money(r.was)} → {money(r.now)}
                </span>
              </div>
            ))}
          </li>
        ))}
      </ul>
      {edits.refusals.length ? (
        <div className="text-xs text-muted-foreground">
          <p className="text-foreground">Not included:</p>
          <ul className="list-disc pl-4">
            {edits.refusals.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="text-xs text-muted-foreground">Apply changes the form only. The form works out fees and deliverables; you check them and save.</p>
      {state === "done" ? (
        <p className="text-xs text-foreground">Applied. Check the lines, then save.</p>
      ) : state === "dismissed" ? (
        <p className="text-xs text-muted-foreground">Not applied.</p>
      ) : (
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" disabled={state === "working"} onClick={onDismiss}>
            Not now
          </Button>
          <Button type="button" size="sm" disabled={state === "working"} onClick={onApply}>
            Apply
          </Button>
        </div>
      )}
    </div>
  )
}
