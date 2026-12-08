"use client"

import { useEffect, type ReactNode } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { segmentChipClass } from "@/components/layout/navChip"
import { PacingCalculateLink } from "@/components/pacing/PacingCalculateLink"
import { pacingPageFromPath } from "@/lib/pacing/pacingPages"
import { cn } from "@/lib/utils"
import { PageHeader } from "@/components/layout/PageHeader"
import { AvaPacingCommentaryAction } from "@/components/ava/AvaSkillActionSets"
import { PacingFilterToolbar } from "@/components/pacing/PacingFilterToolbar"

// Q151, Q156: Today is home; the five channel tabs and Overview became one
// grid with a Channel filter. Old links redirect (lib/pacing/lines/oldPacingRoutes.ts).
const baseTabs = [
  { href: "/pacing/today", label: "Today" },
  { href: "/pacing/lines", label: "All live lines" },
  { href: "/pacing/campaigns", label: "Campaigns" },
] as const

interface PacingShellProps {
  children: ReactNode
  canRelabel?: boolean
}

export function PacingShell({ children, canRelabel = false }: PacingShellProps) {
  const pathname = usePathname() ?? ""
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
  const tabs = [
    ...baseTabs,
    // Same staff rule as Relabels and the Data issues page (admin, never client; C-455).
    ...(canRelabel ? [{ href: "/pacing/data-issues", label: "Data issues" as const }] : []),
    ...(canRelabel ? [{ href: "/pacing/admin/relabels", label: "Relabels" as const }] : []),
  ]

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-4 px-4 pb-12 pt-4 md:px-6">
      {/* Sticky filter toolbar */}
      <div className="sticky top-0 z-20 -mx-4 border-b border-border/50 bg-background/95 px-4 py-2 backdrop-blur supports-[backdrop-filter]:bg-background/80 md:-mx-6 md:px-6">
        <PacingFilterToolbar />
      </div>

      <PageHeader
        title="Pacing"
        lede={
          <>
            What needs you today, then every live line against its plan and KPIs. Behind is under 90% of
            expected, ahead is over 110%, over pacing is 115% and above.{" "}
            <PacingCalculateLink />
          </>
        }
        actions={<AvaPacingCommentaryAction />}
      />

      {/* Top tabs */}
      <nav
        role="tablist"
        aria-label="Pacing sections"
        className="flex flex-wrap gap-2"
      >
        {tabs.map(({ href, label }) => {
          const active =
            pathname === href || pathname.startsWith(`${href}/`)
          return (
            <Link
              key={href}
              href={href}
              role="tab"
              aria-selected={active}
              className={cn("inline-flex items-center", segmentChipClass(active))}
            >
              {label}
            </Link>
          )
        })}
      </nav>

      {/* Tab content */}
      <div className="mt-4">{children}</div>
    </div>
  )
}
