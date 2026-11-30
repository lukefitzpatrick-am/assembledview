"use client"

import { ChevronRight } from "lucide-react"

import { cn } from "@/lib/utils"

/**
 * UX2: the expand control on a pacing table row. The row stays clickable for
 * the mouse; this button gives keyboard and screen reader users the same
 * toggle (Tab to it, Enter or Space, announced as expanded or collapsed).
 */
export function RowExpandButton({
  expanded,
  onToggle,
  label,
}: {
  expanded: boolean
  onToggle: () => void
  /** What the row opens, e.g. "campaigns"; read as "Show campaigns". */
  label: string
}) {
  return (
    <button
      type="button"
      aria-expanded={expanded}
      aria-label={`${expanded ? "Hide" : "Show"} ${label}`}
      onClick={(event) => {
        event.stopPropagation()
        onToggle()
      }}
      className="interactive-tint inline-flex rounded-input p-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <ChevronRight className={cn("h-3 w-3 transition-transform", expanded && "rotate-90")} aria-hidden />
    </button>
  )
}
