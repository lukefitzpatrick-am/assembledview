"use client"

import { useEffect, type ReactNode } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { segmentChipClass } from "@/components/layout/navChip"
import { PacingFilterToolbar } from "@/components/pacing/PacingFilterToolbar"
import { PacingMoreMenu } from "@/components/pacing/PacingMoreMenu"
import { MyCampaignsToggle } from "@/components/pacing/lines/MyCampaignsToggle"
import { useMyCampaigns } from "@/components/pacing/lines/useMyCampaigns"
import { pacingHref } from "@/lib/pacing/pacingHref"
import { pacingPageFromPath } from "@/lib/pacing/pacingPages"
import { usePacingFilterStore } from "@/lib/pacing/usePacingFilterStore"
import { cn } from "@/lib/utils"

// Top option 2 (Q180): one bar. Today is home (Q151); By channel is one table per channel.
const VIEWS = [
  { href: "/pacing/today", label: "Today" },
  { href: "/pacing/lines", label: "All lines" },
  { href: "/pacing/channels", label: "By channel" },
  { href: "/pacing/campaigns", label: "Campaigns" },
] as const

/** Mine or All applies to these views. */
const MINE_VIEWS = ["/pacing/today", "/pacing/lines", "/pacing/channels", "/pacing/campaigns"]

interface PacingShellProps {
  children: ReactNode
  canRelabel?: boolean
}

export function PacingShell({ children, canRelabel = false }: PacingShellProps) {
  const pathname = usePathname() ?? ""
  const filters = usePacingFilterStore((s) => s.filters)
  const mine = useMyCampaigns(canRelabel)
  // Q161: count each open of a Pacing page, staff only, in our own database. Never blocks the page.
  useEffect(() => {
    const page = pacingPageFromPath(pathname)
    if (!canRelabel || !page) return
    fetch("/api/pacing/page-opens", {
      method: "POST",
      credentials: "include",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ page }),
    }).catch(() => undefined)
  }, [pathname, canRelabel])

  const isToday = pathname === "/pacing/today"

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-4 px-4 pb-12 pt-4 md:px-6">
      {/* Same sand as the page (the shell's main), so the bar floats on it like the cards below. */}
      <div className="sticky top-0 z-20 -mx-4 bg-surface-muted px-4 py-2 md:-mx-6 md:px-6">
        <div className="flex flex-wrap items-center gap-2 rounded-card border border-border bg-card px-3 py-2">
          <h1 className="mr-1 text-lg font-semibold">Pacing</h1>
          {/* Today's counter cards are its status filter, so the Status menu sits out there. */}
          <PacingFilterToolbar showStatus={!isToday} />
          <nav aria-label="Pacing views" className="inline-flex gap-1 rounded-pill border border-border bg-muted/40 p-0.5">
            {VIEWS.map(({ href, label }) => {
              const active = pathname === href || pathname.startsWith(`${href}/`)
              return (
                <Link
                  key={href}
                  href={pacingHref(href, filters)}
                  aria-current={active ? "page" : undefined}
                  className={cn("inline-flex min-h-9 items-center", segmentChipClass(active))}
                >
                  {label}
                </Link>
              )
            })}
          </nav>
          {MINE_VIEWS.includes(pathname) ? (
            mine.available ? (
              <MyCampaignsToggle on={mine.on} count={mine.count} onChange={mine.set} />
            ) : mine.empty ? (
              <span className="text-xs text-muted-foreground" title="Follow a campaign from its plan page to see Mine here">
                Showing all: you follow or own no campaign yet
              </span>
            ) : null
          ) : null}
          <PacingMoreMenu canRelabel={canRelabel} />
        </div>
      </div>
      <div>{children}</div>
    </div>
  )
}
