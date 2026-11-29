"use client"

/**
 * Links in the task detail (Codex roadmap phase 1, switch codex_links): what
 * this task is about. Lists the task's links, opens each where the app has a
 * page for it, adds one (kind, reference, optional label) and removes one.
 * `TaskLinksPanelView` draws; `TaskLinksPanel` loads and saves.
 */
import { useCallback, useEffect, useState } from "react"
import { ExternalLink, Link2, Trash2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useToast } from "@/components/ui/use-toast"
import { KIND_NOUN, LINK_WRITABLE_KINDS, type CodexLink, type LinkWritableKind } from "@/lib/codex/links"

const KIND_LABEL: Record<LinkWritableKind, string> = {
  client: "Client",
  mba: "MBA",
  line: "Plan line",
  billing: "Billing record",
  meeting: "Meeting",
  task: "Task",
  url: "Web link",
}

const REF_PLACEHOLDER: Record<LinkWritableKind, string> = {
  client: "Client id, e.g. 12",
  mba: "MBA number, e.g. golf025",
  line: "Line id from the plan",
  billing: "Billing record id",
  meeting: "Meeting id",
  task: "Task id",
  url: "https://…",
}

/** Where a link opens inside the app, or the URL itself; null when there is no page for it. */
export function linkHref(link: Pick<CodexLink, "to_kind" | "to_ref">): string | null {
  const ref = encodeURIComponent(link.to_ref)
  switch (link.to_kind) {
    case "client":
      return `/tasks?client=${ref}`
    case "mba":
      return `/mediaplans/mba/${ref}/edit`
    case "task":
      return `/tasks/${ref}`
    case "url":
      return link.to_ref
    default:
      return null
  }
}

/** The text shown for a link: its label, else the kind and reference. */
export function linkText(link: Pick<CodexLink, "to_kind" | "to_ref" | "label">): string {
  if (link.label) return link.label
  if (link.to_kind === "url") {
    try {
      return new URL(link.to_ref).host
    } catch {
      return link.to_ref
    }
  }
  const noun = KIND_NOUN[link.to_kind]
  return `${noun.charAt(0).toUpperCase()}${noun.slice(1)} ${link.to_ref}`
}

export type TaskLinksPanelViewProps = {
  links: readonly CodexLink[]
  busy?: boolean
  onAdd: (kind: LinkWritableKind, ref: string, label: string) => Promise<boolean>
  onRemove: (link: CodexLink) => void
}

export function TaskLinksPanelView({ links, busy, onAdd, onRemove }: TaskLinksPanelViewProps) {
  const [kind, setKind] = useState<LinkWritableKind>("mba")
  const [ref, setRef] = useState("")
  const [label, setLabel] = useState("")

  return (
    <section className="space-y-3 rounded-card border border-border bg-card p-4 shadow-e1" aria-label="Links">
      <h2 className="inline-flex items-center gap-2 text-sm font-semibold">
        <Link2 className="h-4 w-4" aria-hidden />
        Links
        {links.length > 0 ? <span className="text-xs font-normal text-muted-foreground">{links.length}</span> : null}
      </h2>
      {links.length === 0 ? (
        <p className="text-sm text-muted-foreground">Link the client, MBA, plan line, meeting or file this task is about.</p>
      ) : (
        <ul className="space-y-1.5">
          {links.map((link) => {
            const href = linkHref(link)
            const text = linkText(link)
            const external = link.to_kind === "url"
            return (
              <li key={link.id} className="flex min-w-0 items-center gap-2 text-sm">
                <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                  {KIND_LABEL[link.to_kind as LinkWritableKind] ?? link.to_kind}
                </span>
                {href ? (
                  <a
                    href={href}
                    className="min-w-0 truncate font-medium text-primary underline-offset-4 hover:underline"
                    {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                  >
                    {text}
                    {external ? <ExternalLink className="ml-1 inline h-3 w-3" aria-hidden /> : null}
                  </a>
                ) : (
                  <span className="min-w-0 truncate">{text}</span>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="ml-auto h-7 w-7 shrink-0"
                  aria-label={`Remove link ${text}`}
                  disabled={busy}
                  onClick={() => onRemove(link)}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                </Button>
              </li>
            )
          })}
        </ul>
      )}
      <form
        className="grid gap-2 sm:grid-cols-[9rem_1fr]"
        onSubmit={(e) => {
          e.preventDefault()
          if (!ref.trim()) return
          void onAdd(kind, ref.trim(), label.trim()).then((ok) => {
            if (ok) {
              setRef("")
              setLabel("")
            }
          })
        }}
      >
        <div className="space-y-1">
          <Label htmlFor="task-link-kind" className="text-xs">
            Link to
          </Label>
          <Select value={kind} onValueChange={(v) => setKind(v as LinkWritableKind)}>
            <SelectTrigger id="task-link-kind" className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LINK_WRITABLE_KINDS.map((k) => (
                <SelectItem key={k} value={k}>
                  {KIND_LABEL[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="task-link-ref" className="text-xs">
            {KIND_LABEL[kind]}
          </Label>
          <Input
            id="task-link-ref"
            className="h-9"
            value={ref}
            onChange={(e) => setRef(e.target.value)}
            placeholder={REF_PLACEHOLDER[kind]}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <div className="space-y-1 sm:col-start-2">
          <Label htmlFor="task-link-label" className="text-xs">
            Label (optional)
          </Label>
          <div className="flex gap-2">
            <Input
              id="task-link-label"
              className="h-9"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Signed IO"
              maxLength={300}
            />
            <Button type="submit" variant="outline" size="sm" className="h-9" disabled={busy || !ref.trim()}>
              Add link
            </Button>
          </div>
        </div>
      </form>
    </section>
  )
}

/** Loads the task's links; hidden when they can't load (switch off or migration not run). */
export function TaskLinksPanel({ taskId, reloadKey }: { taskId: number; reloadKey?: unknown }) {
  const { toast } = useToast()
  const [links, setLinks] = useState<CodexLink[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const res = await fetch(`/api/codex/tasks/${taskId}/links`, { cache: "no-store" })
        const body = res.ok ? ((await res.json()) as { items?: CodexLink[] }) : null
        if (!cancelled) setLinks(body && Array.isArray(body.items) ? body.items : null)
      } catch {
        if (!cancelled) setLinks(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [taskId, tick, reloadKey])

  const send = useCallback(
    async (url: string, init: RequestInit, failTitle: string): Promise<boolean> => {
      setBusy(true)
      try {
        const res = await fetch(url, init)
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { message?: string } | null
          toast({ title: failTitle, description: body?.message || "Try again.", variant: "destructive" })
          return false
        }
        setTick((n) => n + 1)
        return true
      } catch {
        toast({ title: failTitle, description: "Could not reach the server.", variant: "destructive" })
        return false
      } finally {
        setBusy(false)
      }
    },
    [toast],
  )

  if (!links) return null
  return (
    <TaskLinksPanelView
      links={links}
      busy={busy}
      onAdd={(kind, ref, label) =>
        send(
          `/api/codex/tasks/${taskId}/links`,
          { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, ref, label: label || null }) },
          "Link not added",
        )
      }
      onRemove={(link) => void send(`/api/codex/tasks/${taskId}/links/${link.id}`, { method: "DELETE" }, "Link not removed")}
    />
  )
}
