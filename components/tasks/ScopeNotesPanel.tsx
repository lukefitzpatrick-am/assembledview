"use client"

/**
 * Notes, decisions and the thread on a client or MBA (Codex phase 3, switch
 * codex_notes), under the work view in Tasks. `?note=<id>` opens a note and
 * `?thread=1` opens the thread (where a notification links). Lazy-loaded by
 * the Tasks page. `NoteList` draws the list of notes.
 */
import { useCallback, useEffect, useState } from "react"
import { FileText, Lock, Plus } from "lucide-react"

import NoteEditor from "@/components/tasks/NoteEditor"
import ScopeDecisions from "@/components/tasks/ScopeDecisions"
import ScopeThread from "@/components/tasks/ScopeThread"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useToast } from "@/components/ui/use-toast"
import { scopeQuery, sendJson, whenLabel, type ScopeRef } from "@/components/tasks/scopeApi"

export type NoteListItem = {
  id: number
  title: string
  owner_email: string
  owner_name: string | null
  current_version: number
  updated_at: string
  editing_email: string | null
  editing_name: string | null
}

const TEMPLATES = [
  { key: "", label: "Blank note" },
  { key: "brief", label: "Campaign brief" },
  { key: "wrap", label: "Wrap report" },
  { key: "call", label: "Client call notes" },
] as const

export function NoteList({ items, onOpen }: { items: readonly NoteListItem[]; onOpen: (id: number) => void }) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">No notes yet. Start one from a template.</p>
  return (
    <ul className="divide-y divide-border">
      {items.map((n) => (
        <li key={n.id}>
          <button type="button" className="flex w-full flex-wrap items-center gap-x-3 gap-y-0.5 py-2 text-left hover:bg-muted/50" onClick={() => onOpen(n.id)}>
            <FileText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{n.title}</span>
            {n.editing_email ? (
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <Lock className="h-3 w-3" aria-hidden />
                {n.editing_name ?? n.editing_email} is editing
              </span>
            ) : null}
            <span className="text-xs text-muted-foreground">
              {n.owner_name ?? n.owner_email} · {whenLabel(n.updated_at)} · v{n.current_version}
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

export default function ScopeNotesPanel({
  kind,
  refValue,
  label,
  viewerEmail,
  initialNoteId = null,
  initialThread = false,
}: {
  kind: "client" | "mba"
  refValue: string
  label: string
  viewerEmail: string
  initialNoteId?: number | null
  initialThread?: boolean
}) {
  const { toast } = useToast()
  const [scope, setScope] = useState<ScopeRef>({ kind, ref: refValue })
  const [notes, setNotes] = useState<NoteListItem[] | null>(null)
  const [openId, setOpenId] = useState<number | null>(initialNoteId)
  const [tab, setTab] = useState(initialThread ? "thread" : "notes")
  const [template, setTemplate] = useState<string>("")
  const [busy, setBusy] = useState(false)
  const viewer = viewerEmail.trim().toLowerCase()

  useEffect(() => {
    setScope((s) => (s.kind === kind && s.ref === refValue ? s : { kind, ref: refValue }))
  }, [kind, refValue])

  const load = useCallback(async () => {
    const r = await sendJson<{ items: NoteListItem[] }>(`notes?${scopeQuery(scope)}`)
    setNotes(r.ok ? r.data.items : [])
  }, [scope])
  useEffect(() => {
    void load()
  }, [load])

  async function create() {
    setBusy(true)
    const body = template ? { template } : { title: "Untitled note", body: "" }
    const r = await sendJson<{ note: NoteListItem }>(`notes?${scopeQuery(scope)}`, "POST", body)
    setBusy(false)
    if (!r.ok) {
      toast({ title: "Note not created", description: r.message, variant: "destructive" })
      return
    }
    await load()
    setOpenId(r.data.note.id)
  }

  return (
    <section className="space-y-3 rounded-card border border-border bg-card p-4 shadow-e1" aria-label={`Notes, decisions and thread on ${label}`}>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="notes">Notes</TabsTrigger>
          <TabsTrigger value="decisions">Decisions</TabsTrigger>
          <TabsTrigger value="thread">Thread</TabsTrigger>
        </TabsList>
        <TabsContent value="notes" className="mt-3 space-y-3">
          {openId ? (
            <NoteEditor key={openId} noteId={openId} viewerEmail={viewer} onBack={() => setOpenId(null)} onChanged={() => void load()} />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Start from"
                  className="rounded-input border border-input bg-background px-2 py-1.5 text-sm"
                  value={template}
                  onChange={(e) => setTemplate(e.target.value)}
                >
                  {TEMPLATES.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.label}
                    </option>
                  ))}
                </select>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => void create()}>
                  <Plus className="mr-1 h-3.5 w-3.5" aria-hidden />
                  New note
                </Button>
                <span className="text-xs text-muted-foreground">Long files stay in SharePoint: link them from a task.</span>
              </div>
              {notes == null ? <p className="text-sm text-muted-foreground">Loading notes…</p> : <NoteList items={notes} onOpen={setOpenId} />}
            </>
          )}
        </TabsContent>
        <TabsContent value="decisions" className="mt-3">
          <ScopeDecisions scope={scope} />
        </TabsContent>
        <TabsContent value="thread" className="mt-3">
          <ScopeThread scope={scope} viewerEmail={viewer} />
        </TabsContent>
      </Tabs>
    </section>
  )
}
