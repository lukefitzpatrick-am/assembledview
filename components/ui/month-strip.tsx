"use client"

import * as React from "react"
import { addMonths, endOfMonth, format, isSameMonth, startOfMonth } from "date-fns"
import { ChevronLeft, ChevronRight } from "lucide-react"

import { cn } from "@/lib/utils"

/**
 * A row of month buttons above a date picker's calendar (date picker option 2,
 * Q930): one click to any month from a year back to two years ahead. Months
 * that overlap the campaign are underlined. The visible month is pressed and
 * scrolled into view. One row with arrows and no scroll bar (Q950 A, Q952);
 * it takes the popup's width from the calendar, never widens it.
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

  const arrow =
    "interactive-tint grid h-7 w-7 shrink-0 place-items-center rounded-md border border-border text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
  return (
    <div className={cn("flex w-0 min-w-full items-center gap-1.5 px-3 pb-1 pt-3", className)}>
      <button type="button" aria-label="Previous month" className={arrow} onClick={() => onMonthChange(addMonths(month, -1))}>
        <ChevronLeft className="h-4 w-4" aria-hidden />
      </button>
      <div
        ref={ref}
        role="group"
        aria-label="Jump to month"
        className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto py-0.5 scrollbar-none"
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
      <button type="button" aria-label="Next month" className={arrow} onClick={() => onMonthChange(addMonths(month, 1))}>
        <ChevronRight className="h-4 w-4" aria-hidden />
      </button>
    </div>
  )
}
