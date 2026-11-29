"use client"

/**
 * Work view (Codex roadmap phase 1, P1-7, switch codex_work_views): above the
 * Tasks list when it is filtered to one client or MBA. Recent meetings with
 * their open actions, plans live now or next with open task counts, and the
 * tasks linked to it (with codex_links on). Read only. `WorkViewCardView`
 * draws; `WorkViewCard` loads. Lazy-loaded by the Tasks page.
 */
import { useEffect, useState } from "react"

import { WorkViewSummary } from "@/components/codex-read/WorkViewSummary"
import type { WorkLinkedTask, WorkView } from "@/lib/codex/workView"

export type { WorkLinkedTask }

/** The shared drawing (also on the plan page and Client Hub). */
export function WorkViewCardView({ view, label, linked }: { view: WorkView; label: string; linked: readonly WorkLinkedTask[] | null }) {
  return <WorkViewSummary view={view} label={label} linked={linked} />
}

/** Hidden while loading and when the read fails (switch off or unknown MBA). */
export function WorkViewCard({
  kind,
  refValue,
  label,
  linksOn,
}: {
  kind: "client" | "mba"
  refValue: string
  label: string
  linksOn: boolean
}) {
  const [view, setView] = useState<WorkView | null>(null)
  const [linked, setLinked] = useState<WorkLinkedTask[] | null>(null)

  useEffect(() => {
    let cancelled = false
    const q = `kind=${kind}&ref=${encodeURIComponent(refValue)}`
    setView(null)
    setLinked(null)
    void (async () => {
      try {
        const [work, links] = await Promise.all([
          fetch(`/api/codex/work?${q}`, { cache: "no-store" }).then((r) => (r.ok ? (r.json() as Promise<WorkView>) : null)),
          linksOn
            ? fetch(`/api/codex/links?${q}`, { cache: "no-store" }).then((r) =>
                r.ok ? (r.json() as Promise<{ items?: WorkLinkedTask[] }>) : null,
              )
            : Promise.resolve(null),
        ])
        if (cancelled) return
        setView(work)
        setLinked(links && Array.isArray(links.items) ? links.items : null)
      } catch {
        if (!cancelled) setView(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [kind, refValue, linksOn])

  if (!view) return null
  return <WorkViewCardView view={view} label={label} linked={linked} />
}

export default WorkViewCard
