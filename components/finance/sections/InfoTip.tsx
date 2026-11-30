"use client"

import { Info } from "lucide-react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

/**
 * Compact info icon for finance honesty footnotes (FIN-8). A click toggletip
 * (HELP2), not a hover tooltip, so it opens on touch and from the keyboard.
 */
export function InfoTip({
  label,
  children,
  className,
}: {
  label: string
  children: React.ReactNode
  className?: string
}) {
  return (
    <Popover>
      <PopoverTrigger
        className={
          className ??
          "inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        }
        aria-label={label}
      >
        <Info className="h-3.5 w-3.5" aria-hidden />
      </PopoverTrigger>
      <PopoverContent className="max-w-sm text-xs leading-relaxed" role="note">
        {children}
      </PopoverContent>
    </Popover>
  )
}
