"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { ChevronDown } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { AvaPacingCommentaryAction } from "@/components/ava/AvaSkillActionSets"
import { clientFeatureOn } from "@/lib/features/client"
import type { UnmappedDeliveryRow } from "@/lib/pacing/admin/unmappedDelivery"
import { pacingHref } from "@/lib/pacing/pacingHref"
import { portfolioLegendItems } from "@/lib/pacing/portfolio/portfolioPresentation"
import { usePacingFilterStore } from "@/lib/pacing/usePacingFilterStore"

/** Delivery not on a line, counted when the menu first opens (admin only, and only while the switch is on). */
function useUnmatchedCount(enabled: boolean): number | null {
  const [count, setCount] = useState<number | null>(null)
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    fetch("/api/admin/unmapped-delivery", { credentials: "include" })
      .then(async (r) => (r.ok ? ((await r.json()) as { rows: UnmappedDeliveryRow[] }).rows.length : null))
      .then((next) => {
        if (!cancelled) setCount(next)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [enabled])
  return count
}

const ITEM = "flex min-h-9 items-center justify-between rounded-md px-2 text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

/**
 * Top option 2: what used to sit in the page heading and the extra tabs.
 * Data issues and Relabels (staff), AVA's commentary and scenario (admin),
 * and How we calculate.
 */
export function PacingMoreMenu({ canRelabel }: { canRelabel: boolean }) {
  const [opened, setOpened] = useState(false)
  const filters = usePacingFilterStore((s) => s.filters)
  const unmatched = useUnmatchedCount(opened && canRelabel && clientFeatureOn("unmapped_delivery"))
  return (
    <Popover onOpenChange={(open) => open && setOpened(true)}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="ml-auto h-9 gap-1">
          More
          <ChevronDown aria-hidden className="h-4 w-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-2 rounded-card p-2 shadow-e2">
        {canRelabel ? (
          <nav aria-label="Pacing tools" className="space-y-0.5">
            <Link href={pacingHref("/pacing/data-issues", filters)} className={ITEM}>
              Data issues
              <span className="text-xs text-muted-foreground">
                {unmatched ? `${unmatched} not on a line` : "Not on a line, orphans"}
              </span>
            </Link>
            <Link href={pacingHref("/pacing/admin/relabels", filters)} className={ITEM}>
              Relabels
            </Link>
          </nav>
        ) : null}
        <div className="flex flex-wrap gap-2 px-2 empty:hidden">
          <AvaPacingCommentaryAction />
        </div>
        <details className="rounded-md px-2 py-1">
          <summary className="min-h-9 cursor-pointer py-2 text-sm font-semibold">How we calculate</summary>
          <ul className="space-y-2 pb-2 text-xs leading-snug">
            <li className="text-muted-foreground">
              Behind is under 90% of expected, ahead is over 110%, over pacing is 115% and above.
            </li>
            {portfolioLegendItems().map((item) => (
              <li key={item.status}>
                <span className="font-semibold text-foreground">{item.label}.</span>{" "}
                <span className="text-muted-foreground">{item.definition}</span>
              </li>
            ))}
          </ul>
        </details>
      </PopoverContent>
    </Popover>
  )
}
