"use client"

import { useEffect, useState } from "react"
import { Trash2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { orderSavedChats } from "@/lib/ava/chats/transcript"

export type RecentChat = {
  conversationId: string
  title: string
  route: string | null
  clientName: string | null
  mbaNumber: string | null
  tainted: boolean
  updatedAt: string
}

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-AU", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })

/**
 * Q798: Recent chats in the AVA panel. The person's own saved chats (Q794),
 * the plan or client on screen first. Opening one carries on from where it
 * stopped; Delete removes it for good.
 */
export function AvaRecentChats({
  here,
  currentId,
  onOpen,
}: {
  here: { mbaNumber?: string | null; clientName?: string | null }
  currentId: string
  onOpen: (conversationId: string) => void
}) {
  const [chats, setChats] = useState<RecentChat[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    fetch("/api/ava/chats", { cache: "no-store" })
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as { chats?: RecentChat[]; error?: string }
        if (!res.ok) throw new Error(body.error || "Your chats could not be loaded.")
        if (live) setChats(body.chats ?? [])
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : "Your chats could not be loaded."))
    return () => {
      live = false
    }
  }, [])

  const remove = async (id: string) => {
    const res = await fetch(`/api/ava/chats/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null)
    if (res?.ok) setChats((prev) => (prev ?? []).filter((c) => c.conversationId !== id))
    else setError("That chat could not be deleted. Try again.")
  }

  const list = chats ? orderSavedChats(chats, here) : null
  return (
    <div className="flex max-h-80 shrink-0 flex-col gap-1 overflow-y-auto border-b px-4 py-3" aria-label="Recent chats">
      <p className="text-xs font-medium text-foreground">Recent chats</p>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      {!list && !error ? <p className="text-xs text-muted-foreground">Loading…</p> : null}
      {list && list.length === 0 ? <p className="text-xs text-muted-foreground">No saved chats yet. Chats are kept for 90 days.</p> : null}
      {list?.map((c) => (
        <div key={c.conversationId} className="flex items-center gap-1">
          <button
            type="button"
            className="min-w-0 flex-1 rounded-md px-2 py-1.5 text-left hover:bg-muted disabled:opacity-60"
            disabled={c.conversationId === currentId}
            onClick={() => onOpen(c.conversationId)}
          >
            <span className="block truncate text-xs text-foreground">{c.title}</span>
            <span className="block truncate text-[11px] text-muted-foreground">
              {[c.mbaNumber ?? c.clientName, when(c.updatedAt), c.tainted ? "read only" : null, c.conversationId === currentId ? "open now" : null]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </button>
          <Button type="button" variant="ghost" size="icon" aria-label={`Delete chat: ${c.title}`} title="Delete" onClick={() => void remove(c.conversationId)}>
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      ))}
    </div>
  )
}
