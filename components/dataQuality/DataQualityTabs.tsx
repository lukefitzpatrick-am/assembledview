"use client"

import Link from "next/link"

import { navChipClass } from "@/components/layout/navChip"
import { clientFeatureOn } from "@/lib/features/client"

const TABS = [
  { href: "/data-quality/sources", label: "Sources" },
  { href: "/data-quality/clients", label: "Connected clients" },
  { href: "/data-quality/queue", label: "Queue" },
] as const

export type DataQualityTab = (typeof TABS)[number]["href"]

/**
 * The Data quality views: arrival by source (the default), connected clients
 * (Luke 16 Dec) and the problem queue. Relabel has no tab (Luke 15 Dec), so
 * there no tab is current. Queue shows only with the plan problems list on (Q521).
 */
export function DataQualityTabs({ current }: { current?: DataQualityTab }) {
  const tabs = TABS.filter((t) => t.href !== "/data-quality/queue" || clientFeatureOn("data_quality_plan_list"))
  return (
    <nav aria-label="Data quality views" className="flex flex-wrap gap-2">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} aria-current={t.href === current ? "page" : undefined} className={navChipClass(t.href === current)}>
          {t.label}
        </Link>
      ))}
    </nav>
  )
}
