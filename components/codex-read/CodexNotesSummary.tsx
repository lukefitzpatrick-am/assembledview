"use client"

/**
 * Phase 3 (switch codex_notes) outside Tasks, read only: the latest notes and
 * the decisions in force on a client or MBA, each opening in Tasks where
 * they are written. Reads through codexGet; hidden while loading, when the
 * switch is off and when there is nothing yet.
 */
import { useEffect, useState } from "react"
import { FileText, Gavel } from "lucide-react"

import { clientFeatureOn } from "@/lib/features/client"
import { codexGet } from "@/lib/codex/readFetch"
import { workTasksHref } from "@/lib/codex/workView"

type NoteItem = { id: number; title: string }
type DecisionItem = { id: number; question: string; choice: string; superseded_by_id: number | null }

const SHOWN = 5

export function CodexNotesSummaryView({
  kind,
  refValue,
  notes,
  decisions,
}: {
  kind: "client" | "mba"
  refValue: string
  notes: readonly NoteItem[]
  decisions: readonly DecisionItem[]
}) {
  const inForce = decisions.filter((d) => d.superseded_by_id == null).slice(0, SHOWN)
  const where = workTasksHref(kind, refValue)
  if (notes.length === 0 && inForce.length === 0) return null
  return (
    <section className="space-y-3 rounded-card border border-border bg-card p-4 shadow-e1" aria-label="Notes and decisions">
      {notes.length > 0 ? (
        <div className="space-y-1">
          <h3 className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <FileText className="h-3.5 w-3.5" aria-hidden />
            Notes
          </h3>
          <ul className="space-y-1 text-sm">
            {notes.slice(0, SHOWN).map((n) => (
              <li key={n.id} className="truncate">
                <a href={`${where}&note=${n.id}`} className="text-primary underline-offset-4 hover:underline">
                  {n.title}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {inForce.length > 0 ? (
        <div className="space-y-1">
          <h3 className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Gavel className="h-3.5 w-3.5" aria-hidden />
            Decisions in force
          </h3>
          <ul className="space-y-1.5 text-sm">
            {inForce.map((d) => (
              <li key={d.id}>
                <span className="text-muted-foreground">{d.question}: </span>
                <span className="font-medium">{d.choice}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <a href={`${where}&thread=1`} className="text-xs font-medium text-primary underline-offset-4 hover:underline">
        Open the thread in Tasks
      </a>
    </section>
  )
}

function CodexNotesSummary({ kind, refValue }: { kind: "client" | "mba"; refValue: string | null | undefined }) {
  const on = clientFeatureOn("codex_notes")
  const ref = (refValue ?? "").trim()
  const [data, setData] = useState<{ notes: NoteItem[]; decisions: DecisionItem[] } | null>(null)

  useEffect(() => {
    if (!on || !ref) return
    let cancelled = false
    const q = `kind=${kind}&ref=${encodeURIComponent(ref)}`
    setData(null)
    void (async () => {
      try {
        const [notes, decisions] = await Promise.all([
          codexGet(`notes?${q}`, { cache: "no-store" }).then((r) => (r.ok ? (r.json() as Promise<{ items?: NoteItem[] }>) : null)),
          codexGet(`decisions?${q}`, { cache: "no-store" }).then((r) => (r.ok ? (r.json() as Promise<{ items?: DecisionItem[] }>) : null)),
        ])
        if (!cancelled && notes && decisions) setData({ notes: notes.items ?? [], decisions: decisions.items ?? [] })
      } catch {
        if (!cancelled) setData(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [on, kind, ref])

  if (!on || !ref || !data) return null
  return <CodexNotesSummaryView kind={kind} refValue={ref} notes={data.notes} decisions={data.decisions} />
}

export default CodexNotesSummary
