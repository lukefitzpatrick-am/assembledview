"use client"

import * as React from "react"
import { addMonths, endOfMonth, format, isSameMonth, startOfMonth } from "date-fns"

import { cn } from "@/lib/utils"

/**
 * A row of month buttons above a date picker's calendar (date picker option 2,
 * Q930): one click to any month from a year back to two years ahead. Months
 * that overlap the campaign are underlined. The visible month is pressed and
 * scrolled into view.
 */
export function MonthStrip({
  month,
  onMonthChange,
  campaignStart,
  campaignEnd,
  className,
}: {
  month: Date
  onMonthChange: (month: Date) => void
  campaignStart?: Date | null
  campaignEnd?: Date | null
  className?: string
}) {
  const ref = React.useRef<HTMLDivElement>(null)
  // A year back to two years ahead, stretched to reach an older or later month on show.
  const shown = startOfMonth(month).getTime()
  const months = React.useMemo(() => {
    const now = startOfMonth(new Date())
    const first = new Date(Math.min(addMonths(now, -12).getTime(), shown))
    const last = new Date(Math.max(addMonths(now, 24).getTime(), shown))
    const out: Date[] = []
    for (let m = first; m <= last; m = addMonths(m, 1)) out.push(m)
    return out
  }, [shown])

  React.useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>("[aria-pressed='true']")
    el?.scrollIntoView?.({ block: "nearest", inline: "center" })
  }, [month])

  return (
    <div
      ref={ref}
      role="group"
      aria-label="Jump to month"
      className={cn("scrollbar-thin flex gap-1.5 overflow-x-auto px-3 pb-2 pt-3", className)}
    >
      {months.map((m) => {
        const current = isSameMonth(m, month)
        const inCampaign =
          campaignStart != null &&
          campaignEnd != null &&
          m <= campaignEnd &&
          endOfMonth(m) >= campaignStart
        return (
          <button
            key={m.getTime()}
            type="button"
            aria-pressed={current}
            aria-label={format(m, "MMMM yyyy") + (inCampaign ? ", in campaign" : "")}
            onClick={() => onMonthChange(m)}
            className={cn(
              "interactive-tint shrink-0 whitespace-nowrap rounded-pill border border-border px-2.5 py-1 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              inCampaign && "shadow-[inset_0_-3px_0_hsl(var(--accent))]",
              current && "border-primary bg-primary font-semibold text-primary-foreground"
            )}
          >
            {format(m, "MMM")}
            <span className={cn("ml-0.5", current ? "opacity-80" : "text-muted-foreground")}>
              {format(m, "yy")}
            </span>
          </button>
        )
      })}
    </div>
  )
}
