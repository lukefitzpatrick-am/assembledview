"use client"

import Link from "next/link"

import { navChipClass } from "@/components/layout/navChip"
import { clientFeatureOn } from "@/lib/features/client"

const TABS = [
  { href: "/data-quality/sources", label: "Sources" },
  { href: "/data-quality/queue", label: "Queue" },
] as const

export type DataQualityTab = (typeof TABS)[number]["href"]

/**
 * The Data quality views: arrival by source (the default) and the problem queue. Relabel has no tab (Luke 15 Dec).
 * With the plan problems list off (Q521) Sources is the only view: no tabs, and the relabel page links back to it.
 */
export function DataQualityTabs({ current }: { current?: DataQualityTab }) {
  if (!clientFeatureOn("data_quality_plan_list")) {
    return current === "/data-quality/sources" ? null : (
      <Link href="/data-quality/sources" className="text-sm font-medium underline underline-offset-2">
        Back to Sources
      </Link>
    )
  }
  return (
    <nav aria-label="Data quality views" className="flex flex-wrap gap-2">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} aria-current={t.href === current ? "page" : undefined} className={navChipClass(t.href === current)}>
          {t.label}
        </Link>
      ))}
    </nav>
  )
}
