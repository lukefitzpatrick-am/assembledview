"use client"

import { Button } from "@/components/ui/button"
import { formatMoney } from "@/lib/format/money"
import { fromCents } from "@/lib/money/cents"
import type { AvaPlanOutline } from "@/lib/ava/tools/types"

import type { ChatActionState } from "./ChatActionCard"

const money = (cents: number | null) => (cents == null ? "you fill" : formatMoney(fromCents(cents)))

/** R7: AVA's plan outline. Nothing is saved; Fill form sets the create form for the person to finish. */
export function PlanOutlineCard({
  outline,
  state,
  onFill,
  onDismiss,
}: {
  outline: AvaPlanOutline
  state: ChatActionState
  onFill: () => void
  onDismiss: () => void
}) {
  return (
    <div className="flex w-full min-w-0 flex-col gap-2 rounded-lg border border-border bg-card px-3 py-3 shadow-e1">
      <p className="text-xs text-muted-foreground">Plan outline (nothing saved)</p>
      <p className="text-sm font-medium text-foreground">
        {[outline.clientName, outline.campaignName].filter(Boolean).join(" · ")}
      </p>
      <p className="text-xs text-muted-foreground">
        {outline.startDate} to {outline.endDate} · budgets {outline.budgetsIncludeFees ? "include" : "exclude"} fees
      </p>
      <ul className="space-y-1.5">
        {outline.lines.map((l, i) => (
          <li key={`${l.mpKey}-${i}`} className="text-xs">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-foreground">{l.label}{l.platform ? ` · ${l.platform}` : ""}</span>
              <span className="num tabular-nums text-foreground">
                {l.fromFile && l.totalCents == null ? "from the schedule" : money(l.totalCents)}
              </span>
            </div>
            <p className="text-muted-foreground">
              {[
                l.startDate !== outline.startDate || l.endDate !== outline.endDate ? `${l.startDate} to ${l.endDate}` : null,
                l.monthlyCents != null ? `${formatMoney(fromCents(l.monthlyCents))} a month × ${l.months}` : null,
                l.buyType,
                Object.keys(l.rates).length
                  ? `${Object.entries(l.rates).map(([k, v]) => `${k.toUpperCase()} ${formatMoney(v)}`).join(", ")} (from ${l.ratesFrom})`
                  : null,
                l.youFill.length ? `you fill: ${l.youFill.join(", ")}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </li>
        ))}
      </ul>
      <p className="text-xs text-foreground">
        Campaign budget:{" "}
        {outline.campaignBudgetCents != null ? money(outline.campaignBudgetCents) : "the form adds fees, so you check it"}
      </p>
      {outline.partMonths ? (
        <p className="text-xs text-muted-foreground">A date falls mid-month; monthly amounts count that month in full. Check the bursts.</p>
      ) : null}
      {state === "done" ? (
        <p className="text-xs text-foreground">Filled. Check the lines, add the rest, then press Save draft.</p>
      ) : state === "dismissed" ? (
        <p className="text-xs text-muted-foreground">Not filled.</p>
      ) : (
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" disabled={state === "working"} onClick={onDismiss}>
            Not now
          </Button>
          <Button type="button" size="sm" disabled={state === "working"} onClick={onFill}>
            Fill form
          </Button>
        </div>
      )}
    </div>
  )
}
