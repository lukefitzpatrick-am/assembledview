"use client"

/**
 * The one discussion thread on a client or MBA (Codex phase 3, switch
 * codex_notes). Posting or being mentioned follows it; Follow and Unfollow
 * set it by hand. Only the author edits or removes a message.
 * `ThreadMessages` draws.
 */
import { useCallback, useEffect, useState } from "react"
import { Bell, BellOff } from "lucide-react"

import { CommentBody } from "@/components/tasks/CommentBody"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { useToast } from "@/components/ui/use-toast"
import type { CommentMention } from "@/lib/codex/mentions"
import { scopeQuery, sendJson, unresolvedText, whenLabel, type ScopeRef } from "@/components/tasks/scopeApi"

export type ThreadItem = {
  id: number
  body: string | null
  mentions: CommentMention[]
  author_email: string
  author_name: string | null
  created_at: string
  edited_at: string | null
  deleted: boolean
}
type ThreadData = { messages: ThreadItem[]; following: boolean; followers: number; has_more: boolean }

export function ThreadMessages({
  messages,
  viewerEmail,
  onEdit,
  onDelete,
}: {
  messages: readonly ThreadItem[]
  viewerEmail: string
  onEdit?: (m: ThreadItem) => void
  onDelete?: (m: ThreadItem) => void
}) {
  if (messages.length === 0) return <p className="text-sm text-muted-foreground">No messages yet. Start the conversation.</p>
  return (
    <ul className="space-y-3">
      {messages.map((m) => (
        <li key={m.id} className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{m.author_name ?? m.author_email}</span>
            <span>{whenLabel(m.created_at)}</span>
            {m.edited_at && !m.deleted ? <span>(edited)</span> : null}
            {!m.deleted && m.author_email === viewerEmail && onEdit && onDelete ? (
              <span className="ml-auto inline-flex gap-2">
                <button type="button" className="text-primary underline-offset-4 hover:underline" onClick={() => onEdit(m)}>
                  Edit
                </button>
                <button type="button" className="text-destructive underline-offset-4 hover:underline" onClick={() => onDelete(m)}>
                  Remove
                </button>
              </span>
            ) : null}
          </div>
          {m.deleted ? <p className="text-sm italic text-muted-foreground">Message removed.</p> : <CommentBody body={m.body ?? ""} mentions={m.mentions} />}
        </li>
      ))}
    </ul>
  )
}

export default function ScopeThread({ scope, viewerEmail }: { scope: ScopeRef; viewerEmail: string }) {
  const { toast } = useToast()
  const [data, setData] = useState<ThreadData | null>(null)
  const [older, setOlder] = useState<ThreadItem[]>([])
  const [text, setText] = useState("")
  const [editingId, setEditingId] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const r = await sendJson<ThreadData>(`threads?${scopeQuery(scope)}`)
    if (r.ok) {
      setData(r.data)
      setOlder([])
    }
  }, [scope])
  useEffect(() => {
    void load()
  }, [load])

  const messages = [...older, ...(data?.messages ?? [])]

  async function loadOlder() {
    const first = messages[0]
    if (!first) return
    const r = await sendJson<ThreadData>(`threads?${scopeQuery(scope)}&before=${first.id}`)
    if (!r.ok) return
    setOlder((o) => [...r.data.messages, ...o])
    setData((d) => (d ? { ...d, has_more: r.data.has_more } : d))
  }

  async function send() {
    const body = text.trim()
    if (!body) return
    setBusy(true)
    const r = editingId ? await sendJson(`threads/messages/${editingId}`, "PATCH", { body }) : await sendJson(`threads?${scopeQuery(scope)}`, "POST", { body })
    setBusy(false)
    if (!r.ok) {
      toast({ title: "Not sent", description: r.message, variant: "destructive" })
      return
    }
    const unresolved = unresolvedText(r.data)
    if (unresolved) toast({ title: "Sent, with a note", description: unresolved })
    setText("")
    setEditingId(null)
    void load()
  }

  async function remove(m: ThreadItem) {
    const r = await sendJson(`threads/messages/${m.id}`, "DELETE")
    if (!r.ok) toast({ title: "Not removed", description: r.message, variant: "destructive" })
    else void load()
  }

  async function toggleFollow() {
    if (!data) return
    const r = await sendJson<{ following: boolean }>(`threads/follow?${scopeQuery(scope)}`, "POST", { follow: !data.following })
    if (r.ok) setData({ ...data, following: r.data.following, followers: data.followers + (r.data.following ? 1 : -1) })
  }

  if (!data) return <p className="text-sm text-muted-foreground">Loading the thread…</p>
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {data.followers} following
        </span>
        <Button size="sm" variant="outline" onClick={() => void toggleFollow()}>
          {data.following ? <BellOff className="mr-1 h-3.5 w-3.5" aria-hidden /> : <Bell className="mr-1 h-3.5 w-3.5" aria-hidden />}
          {data.following ? "Unfollow" : "Follow"}
        </Button>
      </div>
      {data.has_more ? (
        <Button size="sm" variant="link" className="h-auto p-0 text-xs" onClick={() => void loadOlder()}>
          Show earlier messages
        </Button>
      ) : null}
      <ThreadMessages
        messages={messages}
        viewerEmail={viewerEmail}
        onEdit={(m) => {
          setEditingId(m.id)
          setText(m.body ?? "")
        }}
        onDelete={(m) => void remove(m)}
      />
      <div className="space-y-2">
        <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} aria-label={editingId ? "Edit your message" : "Write a message"} placeholder="Write a message. @name tells a person." />
        <div className="flex gap-2">
          <Button size="sm" variant="action" disabled={busy || !text.trim()} onClick={() => void send()}>
            {editingId ? "Save" : "Send"}
          </Button>
          {editingId ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setEditingId(null)
                setText("")
              }}
            >
              Cancel
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  )
}
