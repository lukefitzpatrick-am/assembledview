import Link from "next/link"

import { navChipClass } from "@/components/layout/navChip"

const TABS = [
  { href: "/data-quality/sources", label: "Sources" },
  { href: "/data-quality/queue", label: "Queue" },
] as const

export type DataQualityTab = (typeof TABS)[number]["href"]

/** The Data quality views: arrival by source (the default) and the problem queue. Relabel has no tab (Luke 15 Dec). */
export function DataQualityTabs({ current }: { current?: DataQualityTab }) {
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
