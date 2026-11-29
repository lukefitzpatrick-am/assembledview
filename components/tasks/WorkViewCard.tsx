"use client"

/**
 * Work view (Codex roadmap phase 1, P1-7, switch codex_work_views): above the
 * Tasks list when it is filtered to one client or MBA. Recent meetings with
 * their open actions, plans live now or next with open task counts, and the
 * tasks linked to it (with codex_links on). Read only. `WorkViewCardView`
 * draws; `WorkViewCard` loads. Lazy-loaded by the Tasks page.
 */
import { useEffect, useState } from "react"
import { Briefcase } from "lucide-react"

import type { WorkView } from "@/lib/codex/workViewRepo"

export type WorkLinkedTask = { id: number; title: string; status: string }

function dayLabel(iso: string | null): string {
  if (!iso) return "No date"
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00+10:00` : iso)
  return Number.isNaN(d.getTime())
    ? "No date"
    : d.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Sydney" })
}

export function WorkViewCardView({
  view,
  label,
  linked,
}: {
  view: WorkView
  label: string
  linked: readonly WorkLinkedTask[] | null
}) {
  return (
    <section className="space-y-4 rounded-card border border-border bg-card p-4 shadow-e1" aria-label={`Work on ${label}`}>
      <h2 className="inline-flex items-center gap-2 text-sm font-semibold">
        <Briefcase className="h-4 w-4" aria-hidden />
        {label}
      </h2>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-1.5">
          <h3 className="text-xs font-medium text-muted-foreground">{view.kind === "mba" ? "Plan" : "Plans live now or next"}</h3>
          {view.plans.length === 0 ? (
            <p className="text-sm text-muted-foreground">No current plans.</p>
          ) : (
            <ul className="space-y-1">
              {view.plans.map((p) => (
                <li key={p.mba_number} className="flex min-w-0 items-center gap-2 text-sm">
                  <a href={`/mediaplans/mba/${encodeURIComponent(p.mba_number)}/edit`} className="shrink-0 font-medium text-primary underline-offset-4 hover:underline">
                    {p.mba_number}
                  </a>
                  <span className="min-w-0 truncate text-muted-foreground">{p.campaign_name ?? ""}</span>
                  <span className="num ml-auto shrink-0 text-xs text-muted-foreground">
                    {dayLabel(p.start_date)} to {p.end_date ? dayLabel(p.end_date) : "open"} · {p.open_tasks} open
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="space-y-1.5">
          <h3 className="text-xs font-medium text-muted-foreground">Recent meetings</h3>
          {view.meetings.length === 0 ? (
            <p className="text-sm text-muted-foreground">No meetings yet.</p>
          ) : (
            <ul className="space-y-1">
              {view.meetings.map((m) => (
                <li key={m.id} className="flex min-w-0 items-center gap-2 text-sm">
                  <span className="min-w-0 truncate">
                    {m.transcript_url ? (
                      <a href={m.transcript_url} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:underline">
                        {m.title ?? "Untitled meeting"}
                      </a>
                    ) : (
                      (m.title ?? "Untitled meeting")
                    )}
                  </span>
                  <span className="num ml-auto shrink-0 text-xs text-muted-foreground">
                    {dayLabel(m.meeting_date)} · {m.open_actions} open
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {linked && linked.length > 0 ? (
        <div className="space-y-1.5">
          <h3 className="text-xs font-medium text-muted-foreground">Linked tasks</h3>
          <ul className="flex flex-wrap gap-2">
            {linked.map((t) => (
              <li key={t.id}>
                <a href={`/tasks/${t.id}`} className="rounded-full bg-muted px-2 py-0.5 text-xs underline-offset-4 hover:underline">
                  {t.title}
                  {t.status === "done" ? " (done)" : ""}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  )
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
