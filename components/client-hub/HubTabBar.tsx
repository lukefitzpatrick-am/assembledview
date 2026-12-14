"use client"

import { HUB_TABS, hubTabHref, type HubTab } from "@/lib/clients/hubTabs"
import { cn } from "@/lib/utils"

/**
 * Client hub tabs (Q375). Switching a tab stays on the page: the URL gets
 * ?tab= for sharing and reload, without a server round trip.
 */
export function HubTabBar({
  slug,
  tab,
  onChange,
  campaignCount,
}: {
  slug: string
  tab: HubTab
  onChange: (tab: HubTab) => void
  campaignCount: number
}) {
  return (
    <nav aria-label="Client sections" className="-mb-px flex gap-1 overflow-x-auto border-b border-border">
      {HUB_TABS.map((item) => {
        const current = item.id === tab
        return (
          <a
            key={item.id}
            href={hubTabHref(slug, item.id)}
            aria-current={current ? "page" : undefined}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
              event.preventDefault()
              const href = hubTabHref(slug, item.id, new URLSearchParams(window.location.search))
              window.history.pushState(null, "", href)
              onChange(item.id)
            }}
            className={cn(
              "whitespace-nowrap border-b-2 px-3 py-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              current
                ? "border-primary font-semibold text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {item.label}
            {item.id === "campaigns" ? (
              <span className="ml-1.5 rounded-full border border-border bg-card px-1.5 text-xs tabular-nums">{campaignCount}</span>
            ) : null}
          </a>
        )
      })}
    </nav>
  )
}
