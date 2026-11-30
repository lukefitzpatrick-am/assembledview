"use client"

/**
 * The work view outside Tasks (decision 3 B: read only, admins only), on the
 * MBA plan page rail and on Client Hub. Reads through codexGet; hidden while
 * loading, and when Codex answers 401, 403 or 404 (not staff, switch off or
 * an unknown MBA). Shown only with codex_work_views on. With codex_notes on
 * (phase 3) the latest notes and decisions in force follow it.
 */
import { useEffect, useState } from "react"

import CodexNotesSummary from "@/components/codex-read/CodexNotesSummary"
import { WorkViewSummary } from "@/components/codex-read/WorkViewSummary"
import { clientFeatureOn } from "@/lib/features/client"
import { codexGet } from "@/lib/codex/readFetch"
import type { WorkLinkedTask, WorkView } from "@/lib/codex/workView"

function CodexWorkPanel({
  kind,
  refValue,
  label,
  showMeetings = true,
  compact = false,
}: {
  kind: "client" | "mba"
  refValue: string | null | undefined
  label: string
  showMeetings?: boolean
  compact?: boolean
}) {
  const on = clientFeatureOn("codex_work_views")
  const linksOn = clientFeatureOn("codex_links")
  const ref = (refValue ?? "").trim()
  const [view, setView] = useState<WorkView | null>(null)
  const [linked, setLinked] = useState<WorkLinkedTask[] | null>(null)

  useEffect(() => {
    if (!on || !ref) return
    let cancelled = false
    const q = `kind=${kind}&ref=${encodeURIComponent(ref)}`
    setView(null)
    setLinked(null)
    void (async () => {
      try {
        const [work, links] = await Promise.all([
          codexGet(`work?${q}`, { cache: "no-store" }).then((r) => (r.ok ? (r.json() as Promise<WorkView>) : null)),
          linksOn
            ? codexGet(`links?${q}`, { cache: "no-store" }).then((r) => (r.ok ? (r.json() as Promise<{ items?: WorkLinkedTask[] }>) : null))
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
  }, [on, linksOn, kind, ref])

  if (!on || !ref || !view) return null
  return (
    <>
      <WorkViewSummary view={view} label={label} linked={linked} showMeetings={showMeetings} showOpenInTasks compact={compact} />
      <CodexNotesSummary kind={kind} refValue={ref} />
    </>
  )
}

export default CodexWorkPanel
