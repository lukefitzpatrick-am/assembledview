"use client"

import { cn } from "@/lib/utils"

/**
 * A counter that is also a filter (client hub Overview, Publishers and Clients
 * lists). Pressed shows the filter in use. Leave `pressed` undefined for a
 * counter that opens something else, and say what in `srHint`.
 */
export function CounterTile({
  label,
  count,
  detail,
  pressed,
  onClick,
  srHint,
}: {
  label: string
  count: number | string | null
  detail: string
  pressed?: boolean
  onClick: () => void
  srHint?: string
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "min-h-11 rounded-card border bg-card p-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        pressed ? "border-foreground ring-1 ring-foreground" : "border-border",
      )}
    >
      <span className="block text-2xl font-semibold tabular-nums">{count ?? "—"}</span>
      <span className="block text-xs font-medium">
        {label}
        {srHint ? <span className="sr-only"> ({srHint})</span> : null}
      </span>
      <span className="block text-xs tabular-nums text-muted-foreground">{detail}</span>
    </button>
  )
}
