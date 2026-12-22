"use client"

/**
 * Decisions on a client or MBA (Codex phase 3, switch codex_notes). A
 * decision is never changed: "Supersede" records a newer one that replaces
 * it, and both stay listed with the older marked. `DecisionList` draws.
 */
import { useCallback, useEffect, useState } from "react"
import { Gavel } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { DateInput } from "@/components/ui/date-input"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { useToast } from "@/components/ui/use-toast"
import { scopeQuery, sendJson, whenLabel, type ScopeRef } from "@/components/tasks/scopeApi"

export type DecisionRow = {
  id: number
  question: string
  options: string[]
  choice: string
  rationale: string | null
  decided_by_email: string
  decided_by_name: string | null
  decided_on: string
  plan_version_number: number | null
  supersedes_id: number | null
  superseded_by_id: number | null
}

export function DecisionList({ items, onSupersede }: { items: readonly DecisionRow[]; onSupersede?: (d: DecisionRow) => void }) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">No decisions recorded yet.</p>
  return (
    <ul className="space-y-3">
      {items.map((d) => (
        <li key={d.id} className={`space-y-1 rounded-input border border-border p-3 ${d.superseded_by_id ? "opacity-60" : ""}`}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">{d.question}</span>
            {d.superseded_by_id ? (
              <Badge variant="neutral" size="sm">
                Superseded
              </Badge>
            ) : null}
            {d.plan_version_number != null ? (
              <Badge variant="info" size="sm">
                Plan version {d.plan_version_number}
              </Badge>
            ) : null}
          </div>
          <p className="text-sm">
            <span className="text-muted-foreground">Decided: </span>
            <span className="font-medium">{d.choice}</span>
          </p>
          {d.options.length > 0 ? <p className="text-xs text-muted-foreground">Options weighed: {d.options.join(" · ")}</p> : null}
          {d.rationale ? <p className="whitespace-pre-wrap text-sm text-muted-foreground">{d.rationale}</p> : null}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              {d.decided_by_name ?? d.decided_by_email}, {whenLabel(d.decided_on)}
              {d.supersedes_id ? " · replaces an earlier decision" : ""}
            </span>
            {onSupersede && !d.superseded_by_id ? (
              <Button size="sm" variant="link" className="h-auto p-0 text-xs" onClick={() => onSupersede(d)}>
                Supersede
              </Button>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  )
}

const EMPTY = { question: "", options: "", choice: "", rationale: "", decided_on: "" }

export default function ScopeDecisions({ scope }: { scope: ScopeRef }) {
  const { toast } = useToast()
  const [items, setItems] = useState<DecisionRow[] | null>(null)
  const [form, setForm] = useState<typeof EMPTY | null>(null)
  const [supersedes, setSupersedes] = useState<DecisionRow | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const r = await sendJson<{ items: DecisionRow[] }>(`decisions?${scopeQuery(scope)}`)
    setItems(r.ok ? r.data.items : [])
  }, [scope])
  useEffect(() => {
    void load()
  }, [load])

  function open(from: DecisionRow | null) {
    setSupersedes(from)
    setForm(from ? { ...EMPTY, question: from.question, options: from.options.join("\n") } : EMPTY)
  }

  async function save() {
    if (!form) return
    setBusy(true)
    const r = await sendJson(`decisions?${scopeQuery(scope)}`, "POST", {
      question: form.question,
      choice: form.choice,
      options: form.options.split("\n").map((o) => o.trim()).filter(Boolean),
      rationale: form.rationale,
      decided_on: form.decided_on || undefined,
      supersedes_id: supersedes?.id,
    })
    setBusy(false)
    if (!r.ok) {
      toast({ title: "Decision not saved", description: r.message, variant: "destructive" })
      return
    }
    setForm(null)
    setSupersedes(null)
    void load()
  }

  const set = (key: keyof typeof EMPTY) => (e: { target: { value: string } }) => setForm((f) => (f ? { ...f, [key]: e.target.value } : f))

  return (
    <div className="space-y-3">
      {form ? (
        <div className="space-y-2 rounded-input border border-border p-3">
          <h4 className="text-sm font-medium">{supersedes ? "A newer decision that replaces this one" : "Record a decision"}</h4>
          <Label className="block space-y-1 text-xs">
            <span>Question</span>
            <Input value={form.question} onChange={set("question")} maxLength={500} />
          </Label>
          <Label className="block space-y-1 text-xs">
            <span>Options weighed (one a line, optional)</span>
            <Textarea value={form.options} onChange={set("options")} rows={3} />
          </Label>
          <Label className="block space-y-1 text-xs">
            <span>What was decided</span>
            <Input value={form.choice} onChange={set("choice")} maxLength={500} />
          </Label>
          <Label className="block space-y-1 text-xs">
            <span>Why (optional)</span>
            <Textarea value={form.rationale} onChange={set("rationale")} rows={3} maxLength={4000} />
          </Label>
          <Label className="block space-y-1 text-xs">
            <span>Decided on (blank is today)</span>
            <DateInput aria-label="Decided on (blank is today)" value={form.decided_on} onValueChange={(v) => set("decided_on")({ target: { value: v } })} className="w-44" />
          </Label>
          <p className="text-xs text-muted-foreground">A decision cannot be changed once saved. A later decision can replace it.</p>
          <div className="flex gap-2">
            <Button variant="action" size="sm" disabled={busy || !form.question.trim() || !form.choice.trim()} onClick={() => void save()}>
              Save decision
            </Button>
            <Button variant="outline" size="sm" onClick={() => setForm(null)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Button size="sm" variant="outline" onClick={() => open(null)}>
          <Gavel className="mr-1 h-3.5 w-3.5" aria-hidden />
          Record a decision
        </Button>
      )}
      {items == null ? <p className="text-sm text-muted-foreground">Loading decisions…</p> : <DecisionList items={items} onSupersede={(d) => open(d)} />}
    </div>
  )
}
