"use client"

/**
 * One note (Codex phase 3, switch codex_notes): read it, edit it (one editor
 * at a time: taking the lock holds it for 2 minutes and it is renewed every
 * minute while the editor is open; losing it stops Save and keeps the draft
 * on screen; closing the tab lets it go), look back through every saved version
 * and restore one (restoring saves its text as a new version), and comment.
 * A refused save says whose changes to reload. Markdown, with a preview.
 */
import { useCallback, useEffect, useRef, useState } from "react"
import { ArrowLeft, History, Lock, Pencil, Trash2 } from "lucide-react"

import { ChatMarkdownProse } from "@/components/ava/ChatAssistantMarkdown"
import { CommentBody } from "@/components/tasks/CommentBody"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { useToast } from "@/components/ui/use-toast"
import type { CommentMention } from "@/lib/codex/mentions"
import { sendJson, unresolvedText, whenLabel } from "@/components/tasks/scopeApi"

type Version = { version: number; title: string; saved_by_name: string | null; saved_by_email: string; saved_at: string }
export type NoteView = {
  id: number
  title: string
  owner_email: string
  owner_name: string | null
  current_version: number
  version: number
  body: string
  versions: Version[]
  mbas: string[]
  editing_email: string | null
  editing_name: string | null
}
type NoteComment = { id: number; body: string; author_email: string; author_name: string | null; created_at: string; mentions: CommentMention[] }

const RENEW_MS = 60_000

/** The note as read (no editing): heading, who is editing, linked MBAs and the text. */
export function NoteReadView({ note, viewerEmail }: { note: NoteView; viewerEmail: string }) {
  const someoneElse = note.editing_email && note.editing_email !== viewerEmail
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-semibold">{note.title}</h3>
        <span className="text-xs text-muted-foreground">
          Version {note.version}
          {note.version !== note.current_version ? ` of ${note.current_version} (an older version)` : ""}
        </span>
        {someoneElse ? (
          <Badge variant="warning" size="sm">
            <Lock className="mr-1 h-3 w-3" aria-hidden />
            {note.editing_name ?? note.editing_email} is editing
          </Badge>
        ) : null}
      </div>
      {note.mbas.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-muted-foreground">Linked MBAs</span>
          {note.mbas.map((m) => (
            <a key={m} href={`/mediaplans/mba/${encodeURIComponent(m)}/edit`} className="font-medium text-primary underline-offset-4 hover:underline">
              {m}
            </a>
          ))}
        </div>
      ) : null}
      {note.body.trim() ? <ChatMarkdownProse markdown={note.body} /> : <p className="text-sm text-muted-foreground">This note is empty.</p>}
    </div>
  )
}

export default function NoteEditor({ noteId, viewerEmail, onBack, onChanged }: { noteId: number; viewerEmail: string; onBack: () => void; onChanged: () => void }) {
  const { toast } = useToast()
  const [note, setNote] = useState<NoteView | null>(null)
  const [version, setVersion] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [draftTitle, setDraftTitle] = useState("")
  const [draftBody, setDraftBody] = useState("")
  const [baseVersion, setBaseVersion] = useState(0)
  const [stale, setStale] = useState<string | null>(null)
  const [lostLock, setLostLock] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [comments, setComments] = useState<NoteComment[]>([])
  const [commentText, setCommentText] = useState("")
  const editingRef = useRef(false)

  const load = useCallback(
    async (v: number | null) => {
      const r = await sendJson<NoteView>(`notes/${noteId}${v ? `?version=${v}` : ""}`)
      if (r.ok) {
        setNote(r.data)
        setError(null)
      } else setError(r.message)
    },
    [noteId],
  )
  const loadComments = useCallback(async () => {
    const r = await sendJson<{ items: NoteComment[] }>(`notes/${noteId}/comments`)
    if (r.ok) setComments(r.data.items)
  }, [noteId])

  useEffect(() => {
    void load(version)
  }, [load, version])
  useEffect(() => {
    void loadComments()
  }, [loadComments])

  const lock = useCallback((action: "take" | "release") => sendJson<{ editing_email: string | null }>(`notes/${noteId}/lock`, "POST", { action }), [noteId])

  // Keep the lock while the editor is open; let it go when it closes.
  useEffect(() => {
    editingRef.current = editing
    if (!editing) return
    const timer = setInterval(() => {
      void lock("take").then((r) => {
        if (!r.ok) setLostLock(`${r.message} Copy your text before you reload: it was not saved.`)
      })
    }, RENEW_MS)
    // Closing the tab lets the note go at once rather than after 2 minutes.
    const leave = () => {
      void fetch(`/api/codex/notes/${noteId}/lock`, { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "release" }) })
    }
    window.addEventListener("pagehide", leave)
    return () => {
      clearInterval(timer)
      window.removeEventListener("pagehide", leave)
    }
  }, [editing, lock, noteId])
  useEffect(
    () => () => {
      if (editingRef.current) void lock("release")
    },
    [lock],
  )

  async function startEditing(from: NoteView) {
    setBusy(true)
    const r = await lock("take")
    setBusy(false)
    if (!r.ok) {
      toast({ title: "Can't edit now", description: r.message, variant: "destructive" })
      void load(version)
      return
    }
    setDraftTitle(from.title)
    setDraftBody(from.body)
    setBaseVersion(from.current_version)
    setStale(null)
    setLostLock(null)
    setEditing(true)
  }

  async function stopEditing() {
    setEditing(false)
    await lock("release")
  }

  async function save() {
    setBusy(true)
    const r = await sendJson<{ version: number }>(`notes/${noteId}`, "PUT", { title: draftTitle, body: draftBody, base_version: baseVersion })
    setBusy(false)
    if (!r.ok) {
      if (r.status === 409) setStale(r.message)
      else toast({ title: "Not saved", description: r.message, variant: "destructive" })
      return
    }
    const unresolved = unresolvedText(r.data)
    if (unresolved) toast({ title: "Saved, with a note", description: unresolved })
    await stopEditing()
    setVersion(null)
    await load(null)
    onChanged()
  }

  async function remove() {
    const r = await sendJson(`notes/${noteId}`, "DELETE")
    if (!r.ok) {
      toast({ title: "Not deleted", description: r.message, variant: "destructive" })
      return
    }
    onChanged()
    onBack()
  }

  async function addComment() {
    const text = commentText.trim()
    if (!text) return
    const r = await sendJson(`notes/${noteId}/comments`, "POST", { body: text })
    if (!r.ok) {
      toast({ title: "Comment not added", description: r.message, variant: "destructive" })
      return
    }
    const unresolved = unresolvedText(r.data)
    if (unresolved) toast({ title: "Comment added, with a note", description: unresolved })
    setCommentText("")
    void loadComments()
  }

  const back = (
    <Button variant="ghost" size="sm" onClick={() => (editing ? void stopEditing().then(onBack) : onBack())}>
      <ArrowLeft className="mr-1 h-4 w-4" aria-hidden />
      All notes
    </Button>
  )
  if (error) return <div className="space-y-2">{back}<p className="text-sm text-destructive">{error}</p></div>
  if (!note) return <div className="space-y-2">{back}<p className="text-sm text-muted-foreground">Loading the note…</p></div>

  const olderVersion = note.version !== note.current_version
  const isOwner = note.owner_email === viewerEmail

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {back}
        {!editing ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <History className="h-3.5 w-3.5" aria-hidden />
              <span className="sr-only">Version</span>
              <select
                className="rounded-input border border-input bg-background px-2 py-1 text-xs"
                value={note.version}
                onChange={(e) => setVersion(Number(e.target.value) === note.current_version ? null : Number(e.target.value))}
              >
                {note.versions.map((v) => (
                  <option key={v.version} value={v.version}>
                    Version {v.version}, {v.saved_by_name ?? v.saved_by_email}, {whenLabel(v.saved_at)}
                  </option>
                ))}
              </select>
            </label>
            {olderVersion ? (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void startEditing({ ...note, current_version: note.current_version })}>
                Restore this version
              </Button>
            ) : (
              <Button size="sm" variant="action" disabled={busy} onClick={() => void startEditing(note)}>
                <Pencil className="mr-1 h-3.5 w-3.5" aria-hidden />
                Edit
              </Button>
            )}
            {isOwner ? (
              confirmDelete ? (
                <Button size="sm" variant="destructive" onClick={() => void remove()}>
                  Delete this note
                </Button>
              ) : (
                <Button size="sm" variant="ghost" aria-label="Delete note" onClick={() => setConfirmDelete(true)}>
                  <Trash2 className="h-4 w-4" aria-hidden />
                </Button>
              )
            ) : null}
          </div>
        ) : null}
      </div>

      {editing ? (
        <div className="space-y-3">
          {stale || lostLock ? (
            <div className="flex flex-wrap items-center gap-2 rounded-input border border-tone-attention bg-tone-attention/10 p-2 text-sm">
              <span>{stale ?? lostLock}</span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  void stopEditing().then(() => {
                    setVersion(null)
                    void load(null)
                  })
                }}
              >
                Reload
              </Button>
            </div>
          ) : null}
          <Input value={draftTitle} onChange={(e) => setDraftTitle(e.target.value)} aria-label="Title" maxLength={200} />
          <Tabs defaultValue="write">
            <TabsList>
              <TabsTrigger value="write">Write</TabsTrigger>
              <TabsTrigger value="preview">Preview</TabsTrigger>
            </TabsList>
            <TabsContent value="write">
              <Textarea
                value={draftBody}
                onChange={(e) => setDraftBody(e.target.value)}
                aria-label="Note text (markdown)"
                rows={16}
                className="font-mono text-sm"
                placeholder="Write in markdown. @name tells a person, @MBA number links the note to that MBA."
              />
            </TabsContent>
            <TabsContent value="preview">
              <div className="min-h-40 rounded-input border border-border p-3">
                {draftBody.trim() ? <ChatMarkdownProse markdown={draftBody} /> : <p className="text-sm text-muted-foreground">Nothing to preview.</p>}
              </div>
            </TabsContent>
          </Tabs>
          <div className="flex gap-2">
            <Button variant="action" disabled={busy || !draftTitle.trim() || lostLock != null} onClick={() => void save()}>
              Save
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => void stopEditing()}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <NoteReadView note={note} viewerEmail={viewerEmail} />
      )}

      <section className="space-y-2 border-t border-border pt-3" aria-label="Comments">
        <h4 className="text-xs font-medium text-muted-foreground">Comments</h4>
        {comments.length === 0 ? <p className="text-sm text-muted-foreground">No comments yet.</p> : null}
        <ul className="space-y-2">
          {comments.map((c) => (
            <li key={c.id} className="space-y-0.5">
              <div className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{c.author_name ?? c.author_email}</span> · {whenLabel(c.created_at)}
              </div>
              <CommentBody body={c.body} mentions={c.mentions} />
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <Textarea value={commentText} onChange={(e) => setCommentText(e.target.value)} rows={2} aria-label="Add a comment" placeholder="Add a comment. @name tells a person." />
          <Button size="sm" variant="outline" disabled={!commentText.trim()} onClick={() => void addComment()}>
            Comment
          </Button>
        </div>
      </section>
    </div>
  )
}
