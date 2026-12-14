"use client"

import { segmentChipClass } from "@/components/layout/navChip"
import { cn } from "@/lib/utils"

/** Mine or All: My campaigns (followed plus owned, Q152, plus the rest of those clients' campaigns) or every campaign. Two buttons, the pressed one shows the view. */
export function MyCampaignsToggle({
  on,
  count,
  onChange,
}: {
  on: boolean
  count: number
  onChange: (next: "mine" | "all") => void
}) {
  const chip = (pressed: boolean) => cn("min-h-9", segmentChipClass(pressed))
  return (
    <div
      role="group"
      aria-label="Which campaigns: mine (followed or owned) or all"
      className="inline-flex gap-1 rounded-pill border border-border bg-card p-0.5"
    >
      <button
        type="button"
        aria-pressed={on}
        className={chip(on)}
        onClick={() => onChange("mine")}
      >
        Mine ({count})
      </button>
      <button
        type="button"
        aria-pressed={!on}
        className={chip(!on)}
        onClick={() => onChange("all")}
      >
        All
      </button>
    </div>
  )
}
