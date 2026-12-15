"use client"

import { Fragment } from "react"
import { STAFF_ONLY_FROM, hubTabHref, hubTabsFor, type HubTab } from "@/lib/clients/hubTabs"
import { cn } from "@/lib/utils"

/**
 * Client hub tabs (Q375). Switching a tab stays on the page: the URL gets
 * ?tab= for sharing and reload, without a server round trip. Onboarding is
 * first while the client is setting up, and off the bar after (Q640).
 */
export function HubTabBar({
  slug,
  tab,
  onChange,
  campaignCount,
  settingUp = false,
}: {
  slug: string
  tab: HubTab
  onChange: (tab: HubTab) => void
  campaignCount: number
  settingUp?: boolean
}) {
  const tabs = hubTabsFor(settingUp)
  // Onboarding history is reached from Setup, so Setup stays marked while it is open.
  const marked = tabs.some((t) => t.id === tab) ? tab : "setup"
  return (
    <nav aria-label="Client sections" className="-mb-px flex items-end gap-1 overflow-x-auto border-b border-border">
      {tabs.map((item) => {
        const current = item.id === marked
        return (
          <Fragment key={item.id}>
            {item.id === STAFF_ONLY_FROM ? (
              <span className="ml-2 self-center whitespace-nowrap border-l border-border pl-3 text-xs text-muted-foreground">Staff only</span>
            ) : null}
            <a
              href={hubTabHref(slug, item.id, null, settingUp)}
              aria-current={current ? "page" : undefined}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
                event.preventDefault()
                const href = hubTabHref(slug, item.id, new URLSearchParams(window.location.search), settingUp)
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
          </Fragment>
        )
      })}
    </nav>
  )
}
