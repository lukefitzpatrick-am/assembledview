"use client"

/**
 * The client or MBA work view (Codex roadmap phase 1, P1-7), read only and
 * drawn the same in Tasks, on the MBA plan page and on Client Hub: plans live
 * now or next with open task counts, live pacing and billing (admins) on demand, recent meetings
 * with their open actions, and the tasks linked to it. Presentational; the
 * loaders are `components/tasks/WorkViewCard.tsx` (in Tasks) and
 * `CodexWorkPanel.tsx` (outside Tasks, through codexGet).
 */
import { Briefcase } from "lucide-react"

import { MbaBillingChip } from "@/components/codex-read/MbaBillingChip"
import { MbaPacingChip } from "@/components/codex-read/MbaPacingChip"
import { workTasksHref, type WorkLinkedTask, type WorkView } from "@/lib/codex/workView"
import { formatCivilDate, isCivilDateISO } from "@/lib/dates/civil"
import { BUSINESS_TZ } from "@/lib/dates/melbourne"

function dayLabel(iso: string | null): string {
  if (!iso) return "No date"
  const opts = { day: "numeric", month: "short", year: "numeric" } as const
  if (iso.length === 10) return isCivilDateISO(iso) ? formatCivilDate(iso, opts) : "No date"
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? "No date" : d.toLocaleDateString("en-AU", { ...opts, timeZone: BUSINESS_TZ })
}

export function WorkViewSummary({
  view,
  label,
  linked,
  showMeetings = true,
  showOpenInTasks = false,
  compact = false,
}: {
  view: WorkView
  label: string
  linked: readonly WorkLinkedTask[] | null
  showMeetings?: boolean
  showOpenInTasks?: boolean
  /** One column, for a side rail. */
  compact?: boolean
}) {
  return (
    <section className="space-y-4 rounded-card border border-border bg-card p-4 shadow-e1" aria-label={`Work on ${label}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="inline-flex items-center gap-2 text-sm font-semibold">
          <Briefcase className="h-4 w-4" aria-hidden />
          {label}
        </h2>
        {showOpenInTasks ? (
          <a href={workTasksHref(view.kind, view.ref)} className="text-xs font-medium text-primary underline-offset-4 hover:underline">
            Open in Tasks
          </a>
        ) : null}
      </div>
      <div className={compact || !showMeetings ? "space-y-4" : "grid gap-4 md:grid-cols-2"}>
        <div className="space-y-1.5">
          <h3 className="text-xs font-medium text-muted-foreground">{view.kind === "mba" ? "Plan" : "Plans live now or next"}</h3>
          {view.plans.length === 0 ? (
            <p className="text-sm text-muted-foreground">No current plans.</p>
          ) : (
            <ul className="space-y-2">
              {view.plans.map((p) => (
                <li key={p.mba_number} className="space-y-0.5 text-sm">
                  <div className="flex min-w-0 items-center gap-2">
                    <a href={`/mediaplans/mba/${encodeURIComponent(p.mba_number)}/edit`} className="shrink-0 font-medium text-primary underline-offset-4 hover:underline">
                      {p.mba_number}
                    </a>
                    <span className="min-w-0 truncate text-muted-foreground">{p.campaign_name ?? ""}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="num text-xs text-muted-foreground">
                      {dayLabel(p.start_date)} to {p.end_date ? dayLabel(p.end_date) : "open"} · {p.open_tasks} open
                    </span>
                    <MbaPacingChip mbaNumber={p.mba_number} />
                    <MbaBillingChip mbaNumber={p.mba_number} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        {showMeetings ? (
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
        ) : null}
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
