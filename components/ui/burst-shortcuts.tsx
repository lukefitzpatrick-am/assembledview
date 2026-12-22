"use client"

import { addMonths, endOfMonth, startOfMonth } from "date-fns"

import { formatFieldDate } from "@/lib/dates/typedDate"

/**
 * One-click burst ranges (Q934): Whole campaign (when the campaign has
 * dates), This month, Next month. Burst date fields only.
 */
export function BurstShortcuts({
  campaign,
  onPick,
}: {
  campaign?: { from: Date; to: Date }
  onPick: (start: Date, end: Date) => void
}) {
  const t = new Date(new Date().setHours(0, 0, 0, 0))
  const shortcuts: Array<[string, Date, Date]> = [
    ...(campaign ? [["Whole campaign", campaign.from, campaign.to] as [string, Date, Date]] : []),
    ["This month", startOfMonth(t), endOfMonth(t)],
    ["Next month", startOfMonth(addMonths(t, 1)), endOfMonth(addMonths(t, 1))],
  ]
  return (
    <div className="flex flex-wrap gap-1 border-b border-border px-3 py-2">
      {shortcuts.map(([label, a, b]) => (
        <button
          key={label}
          type="button"
          className="interactive-tint rounded-pill border border-border px-3 py-1 text-xs font-semibold text-primary"
          onClick={() => onPick(a, b)}
        >
          {label}
          <span className="num ml-1 font-normal text-muted-foreground">
            {formatFieldDate(a)} to {formatFieldDate(b)}
          </span>
        </button>
      ))}
    </div>
  )
}
