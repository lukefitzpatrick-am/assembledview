"use client"

import { addMonths, endOfMonth, startOfMonth } from "date-fns"

import { formatFieldDate } from "@/lib/dates/typedDate"

export type DateShortcut = [label: string, start: Date, end: Date]

/**
 * The burst shortcuts (Q934): Whole campaign (when the campaign has dates),
 * This month, Next month.
 */
export function burstShortcutItems(campaign?: { from: Date; to: Date }): DateShortcut[] {
  const t = new Date(new Date().setHours(0, 0, 0, 0))
  return [
    ...(campaign ? [["Whole campaign", campaign.from, campaign.to] as DateShortcut] : []),
    ["This month", startOfMonth(t), endOfMonth(t)],
    ["Next month", startOfMonth(addMonths(t, 1)), endOfMonth(addMonths(t, 1))],
  ]
}

/** Shortcuts as links in a date popup's footer (Q950 A); each one's dates show on hover and are read out. */
export function ShortcutLinks({
  items,
  onPick,
}: {
  items: readonly DateShortcut[]
  onPick: (start: Date, end: Date) => void
}) {
  return (
    <span className="flex flex-wrap gap-x-1">
      {items.map(([label, a, b]) => {
        const dates = `${formatFieldDate(a)} to ${formatFieldDate(b)}`
        return (
          <button
            key={label}
            type="button"
            title={dates}
            aria-label={`${label}, ${dates}`}
            className="interactive-tint rounded-md px-1.5 py-1 text-xs font-semibold text-primary"
            onClick={() => onPick(a, b)}
          >
            {label}
          </button>
        )
      })}
    </span>
  )
}
