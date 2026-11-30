"use client"

import { useState } from "react"
import { Sparkles } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"

const KINDS = [
  { value: "update", label: "Status update" },
  { value: "summary", label: "Summary" },
  { value: "recommendation", label: "Recommendation" },
] as const

type Kind = (typeof KINDS)[number]["value"]

/**
 * Codex phase 4 Ask AVA for a draft (switch codex_ava_drafts). The draft is
 * held only in this browser tab: only the person who asked sees it. Post
 * makes it their own comment (edited or not); Discard drops it.
 */
export function AskAvaDraft({ taskId, onPost }: { taskId: number | string; onPost: (text: string) => Promise<boolean> }) {
  const [kind, setKind] = useState<Kind>("update")
  const [busy, setBusy] = useState(false)
  const [posting, setPosting] = useState(false)
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function ask() {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/codex/tasks/${taskId}/ava-draft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind }),
      })
      const body = (await res.json().catch(() => null)) as { draft?: string; message?: string } | null
      if (!res.ok || typeof body?.draft !== "string") {
        // Refusals (cap, internal meeting, busy) carry our own words; a server failure never shows its raw text.
        setError(res.status < 500 && body?.message ? body.message : "AVA couldn't write a draft. Try again.")
        return
      }
      setDraft(body.draft)
    } catch {
      setError("AVA couldn't write a draft. Try again.")
    } finally {
      setBusy(false)
    }
  }

  async function post() {
    if (!draft?.trim()) return
    setPosting(true)
    try {
      if (await onPost(draft)) setDraft(null)
    } finally {
      setPosting(false)
    }
  }

  if (draft != null) {
    return (
      <div className="space-y-2 rounded-input border border-dashed border-border bg-muted/20 p-3" aria-label="AVA draft">
        <p className="text-xs text-muted-foreground">AVA draft. Only you can see this until you post it. Check it before you post.</p>
        <Textarea rows={6} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="AVA draft text" />
        <div className="flex gap-2">
          <Button type="button" size="sm" onClick={() => void post()} disabled={posting || !draft.trim()}>
            Post as my comment
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(null)} disabled={posting}>
            Discard
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        aria-label="What AVA should draft"
        className="h-8 rounded-input border border-border bg-background px-2 text-sm"
        value={kind}
        onChange={(e) => setKind(e.target.value as Kind)}
        disabled={busy}
      >
        {KINDS.map((k) => (
          <option key={k.value} value={k.value}>
            {k.label}
          </option>
        ))}
      </select>
      <Button type="button" size="sm" variant="outline" onClick={() => void ask()} disabled={busy}>
        <Sparkles className="mr-1.5 h-3.5 w-3.5" aria-hidden />
        {busy ? "AVA is reading the task…" : "Ask AVA for a draft"}
      </Button>
      {error ? <p className="w-full text-xs text-destructive">{error}</p> : null}
    </div>
  )
}
