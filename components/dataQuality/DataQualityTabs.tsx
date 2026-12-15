import Link from "next/link"

import { navChipClass } from "@/components/layout/navChip"

const TABS = [
  { href: "/data-quality", label: "Queue" },
  { href: "/data-quality/relabel", label: "Relabel" },
] as const

export type DataQualityTab = (typeof TABS)[number]["href"]

/** The Data quality views: the problem queue and relabelling (Q454). */
export function DataQualityTabs({ current }: { current: DataQualityTab }) {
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
