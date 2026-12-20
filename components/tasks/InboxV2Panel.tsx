"use client"

/**
 * For you (Codex roadmap phase 1, P1-6, switch codex_inbox_v2): one list of
 * AVA suggestions, your unread notifications and the open meeting actions
 * assigned to you, newest first, run from the keyboard (j / k move, Enter
 * opens, e done, a accept, x dismiss). Rules in lib/codex/inboxV2.ts.
 * `InboxV2View` draws; `InboxV2Panel` loads and acts. Lazy-loaded by Tasks.
 */
import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Check, Inbox, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { ToastAction } from "@/components/ui/toast"
import { useToast } from "@/components/ui/use-toast"
import { clientFeatureOn } from "@/lib/features/client"
import {
  INBOX_KIND_LABEL,
  fromBell,
  fromMeetingActions,
  fromProposals,
  inboxKeyAction,
  isTypingTarget,
  mergeInbox,
  moveCursor,
  type InboxAction,
  type InboxBellInput,
  type InboxEntry,
  type InboxProposalGroupInput,
  type InboxTaskInput,
} from "@/lib/codex/inboxV2"
import { BUSINESS_TZ } from "@/lib/dates/melbourne"

function whenLabel(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: BUSINESS_TZ })
}

export type InboxV2ViewProps = {
  entries: readonly InboxEntry[]
  cursor: number
  busyKey?: string | null
  onPick: (index: number) => void
  onAct: (entry: InboxEntry, action: InboxAction) => void
}

export function InboxV2View({ entries, cursor, busyKey, onPick, onAct }: InboxV2ViewProps) {
  if (entries.length === 0) {
    return <p className="text-sm text-muted-foreground">Nothing needs you right now.</p>
  }
  return (
    <ul className="divide-y divide-border rounded-card border border-border bg-card shadow-e0" role="listbox" aria-label="For you">
      {entries.map((e, i) => {
        const active = i === cursor
        const busy = busyKey === e.key
        return (
          <li
            key={e.key}
            id={`inbox-v2-${e.key}`}
            role="option"
            aria-selected={active}
            className={`flex min-w-0 items-center gap-3 px-3 py-2 text-sm ${active ? "bg-muted" : ""}`}
            onClick={() => onPick(i)}
          >
            <span className="w-28 shrink-0 text-xs text-muted-foreground">{INBOX_KIND_LABEL[e.kind]}</span>
            <span className="min-w-0 flex-1">
              <span className={`block truncate ${e.unread ? "font-semibold" : ""}`}>
                {e.href ? (
                  <a href={e.href} className="underline-offset-4 hover:underline">
                    {e.title}
                  </a>
                ) : (
                  e.title
                )}
              </span>
              {e.detail ? <span className="block truncate text-xs text-muted-foreground">{e.detail}</span> : null}
            </span>
            <span className="num shrink-0 text-xs text-muted-foreground">{whenLabel(e.at)}</span>
            {e.kind === "proposal" ? (
              <span className="flex shrink-0 gap-1">
                <Button type="button" size="sm" variant="outline" className="h-7" disabled={busy} onClick={() => onAct(e, "accept")}>
                  Accept
                </Button>
                <Button type="button" size="icon" variant="ghost" className="h-7 w-7" disabled={busy} aria-label={`Dismiss ${e.title}`} onClick={() => onAct(e, "dismiss")}>
                  <X className="h-3.5 w-3.5" aria-hidden />
                </Button>
              </span>
            ) : (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-7 w-7 shrink-0"
                disabled={busy}
                aria-label={e.kind === "notification" ? `Mark read: ${e.title}` : `Complete ${e.title}`}
                onClick={() => onAct(e, "done")}
              >
                <Check className="h-3.5 w-3.5" aria-hidden />
              </Button>
            )}
          </li>
        )
      })}
    </ul>
  )
}

type LoadState = { kind: "loading" } | { kind: "ready" } | { kind: "error"; message: string }

async function getJson<T>(url: string): Promise<T | null> {
  const res = await fetch(url, { cache: "no-store" })
  return res.ok ? ((await res.json()) as T) : null
}

function InboxV2Panel({ active, onChanged }: { active: boolean; onChanged?: () => void }) {
  const { toast } = useToast()
  const router = useRouter()
  const bellOn = clientFeatureOn("codex_notifications")
  const [entries, setEntries] = useState<InboxEntry[]>([])
  const [state, setState] = useState<LoadState>({ kind: "loading" })
  const [cursor, setCursor] = useState(-1)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const loadSeq = useRef(0)

  const load = useCallback(async () => {
    const seq = ++loadSeq.current
    setState({ kind: "loading" })
    try {
      const [proposals, bell, mine] = await Promise.all([
        getJson<{ groups?: InboxProposalGroupInput[] }>("/api/codex/proposals?per_page=50"),
        bellOn ? getJson<{ items?: InboxBellInput[] }>("/api/codex/notifications?limit=100") : Promise.resolve(null),
        getJson<{ items?: InboxTaskInput[] }>("/api/codex/tasks?mine=1&source=ava&status=backlog,todo,in_progress,waiting&per_page=100"),
      ])
      if (seq !== loadSeq.current) return
      if (!proposals && !mine) {
        setState({ kind: "error", message: "Your inbox did not load." })
        return
      }
      const merged = mergeInbox(
        fromProposals(proposals?.groups ?? []),
        fromBell((bell?.items ?? []).filter((n) => n.read_at == null)),
        fromMeetingActions(mine?.items ?? []),
      )
      setEntries(merged)
      setCursor((c) => (merged.length ? Math.min(Math.max(c, 0), merged.length - 1) : -1))
      setState({ kind: "ready" })
    } catch {
      if (seq === loadSeq.current) setState({ kind: "error", message: "Could not reach the server." })
    }
  }, [bellOn])

  useEffect(() => {
    if (active) void load()
  }, [active, load])

  const drop = useCallback(
    (key: string) => {
      const at = entries.findIndex((e) => e.key === key)
      if (at < 0) return
      const next = entries.filter((e) => e.key !== key)
      setEntries(next)
      // Keep the highlight on the same row: a row removed above it moves it up one.
      setCursor((c) => moveCursor(at < c ? c - 1 : Math.min(c, next.length - 1), 0, next.length))
    },
    [entries],
  )

  const post = useCallback(async (url: string, init: RequestInit): Promise<boolean> => {
    try {
      const res = await fetch(url, init)
      return res.ok
    } catch {
      return false
    }
  }, [])

  const act = useCallback(
    async (entry: InboxEntry, action: InboxAction) => {
      if (action === "open") {
        if (entry.href) router.push(entry.href)
        return
      }
      if (action === "next" || action === "prev") return
      setBusyKey(entry.key)
      try {
        let ok = false
        if (action === "accept") {
          ok = await post(`/api/codex/proposals/${entry.id}/accept`, { method: "POST" })
          toast(ok ? { title: "Task created" } : { title: "Not accepted", description: "Try again.", variant: "destructive" })
        } else if (action === "dismiss") {
          ok = await post(`/api/codex/proposals/${entry.id}/dismiss`, { method: "POST" })
          toast(ok ? { title: "Suggestion dismissed" } : { title: "Not dismissed", description: "Try again.", variant: "destructive" })
        } else if (entry.kind === "notification") {
          ok = await post("/api/codex/notifications/read", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ids: [entry.id] }),
          })
          if (!ok) toast({ title: "Not marked read", description: "Try again.", variant: "destructive" })
        } else {
          const patch = (status: string) =>
            post(`/api/codex/tasks/${entry.id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ status }),
            })
          ok = await patch("done")
          toast(
            ok
              ? {
                  title: "Completed",
                  description: entry.title,
                  action: (
                    <ToastAction
                      altText="Undo"
                      onClick={() =>
                        void patch(entry.status ?? "todo").then((back) => {
                          if (back) void load()
                        })
                      }
                    >
                      Undo
                    </ToastAction>
                  ),
                }
              : { title: "Not completed", description: "Try again.", variant: "destructive" },
          )
        }
        if (ok) {
          drop(entry.key)
          if (action !== "done" || entry.kind !== "notification") onChanged?.()
        }
      } finally {
        setBusyKey(null)
      }
    },
    [drop, load, onChanged, post, router, toast],
  )

  useEffect(() => {
    if (!active) return
    const onKey = (ev: KeyboardEvent) => {
      if (isTypingTarget(ev.target as HTMLElement | null)) return
      if (document.querySelector('[role="dialog"]')) return
      const entry = cursor >= 0 ? entries[cursor] : undefined
      const action = inboxKeyAction(ev.key, entry?.kind ?? null, { ctrl: ev.ctrlKey, meta: ev.metaKey, alt: ev.altKey })
      if (!action) return
      ev.preventDefault()
      if (action === "next" || action === "prev") {
        const next = moveCursor(cursor, action === "next" ? 1 : -1, entries.length)
        setCursor(next)
        const e = entries[next]
        if (e) document.getElementById(`inbox-v2-${e.key}`)?.scrollIntoView({ block: "nearest" })
        return
      }
      if (entry && busyKey == null) void act(entry, action)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [active, act, busyKey, cursor, entries])

  return (
    <div className="space-y-3 rounded-card border border-border bg-surface-panel p-4 shadow-e0">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="inline-flex items-center gap-2 text-sm font-semibold">
            <Inbox className="h-4 w-4" aria-hidden />
            For you
            {state.kind === "ready" ? <span className="num text-xs font-normal text-muted-foreground">{entries.length}</span> : null}
          </h2>
          <p className="text-xs text-muted-foreground">
            j and k to move, Enter to open, e when done, a to accept and x to dismiss a suggestion.
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
          Refresh
        </Button>
      </div>
      {state.kind === "loading" ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
      {state.kind === "error" ? <p className="text-sm text-destructive">{state.message}</p> : null}
      {state.kind === "ready" ? (
        <InboxV2View entries={entries} cursor={cursor} busyKey={busyKey} onPick={setCursor} onAct={(e, a) => void act(e, a)} />
      ) : null}
    </div>
  )
}

export default InboxV2Panel
