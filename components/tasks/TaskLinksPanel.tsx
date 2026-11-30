"use client"

/**
 * Links in the task detail (Codex roadmap phase 1, switch codex_links): what
 * this task is about. Lists the task's links, opens each where the app has a
 * page for it, adds one (kind, reference, optional label) and removes one.
 * With codex_m365 on (phase 2) it also links an email (searched in your own
 * mailbox), a SharePoint or OneDrive file or a Teams message, and opens
 * them through the server; an email or personal file shows only to its
 * owner. `TaskLinksPanelView` draws; `TaskLinksPanel` loads and saves.
 */
import { useCallback, useEffect, useState } from "react"
import { ExternalLink, Link2, Lock, Search, Trash2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useToast } from "@/components/ui/use-toast"
import { clientFeatureOn } from "@/lib/features/client"
import { displayNameFromEmail } from "@/lib/email/address"
import {
  KIND_NOUN,
  LINK_WRITABLE_KINDS,
  type CodexLink,
  type LinkToKind,
  type LinkWritableKind,
  type M365LinkKind,
} from "@/lib/codex/links"

type AddKind = LinkWritableKind | M365LinkKind

const KIND_LABEL: Record<LinkToKind, string> = {
  client: "Client",
  mba: "MBA",
  line: "Plan line",
  billing: "Billing record",
  meeting: "Meeting",
  task: "Task",
  url: "Web link",
  m365_mail: "Email",
  m365_file: "File",
  m365_message: "Teams message",
}

const REF_PLACEHOLDER: Record<AddKind, string> = {
  client: "Client id, e.g. 12",
  mba: "MBA number, e.g. golf025",
  line: "Line id from the plan",
  billing: "Billing record id",
  meeting: "Meeting id",
  task: "Task id",
  url: "Web address",
  m365_mail: "Search your email",
  m365_file: "SharePoint or OneDrive file address or sharing link",
  m365_message: "Teams message link (Copy link)",
}

/** Kinds offered in the add form, Microsoft 365 ones only with codex_m365 on. */
const M365_ADD_KINDS: readonly M365LinkKind[] = ["m365_mail", "m365_file", "m365_message"]

export type MailHit = { id: string; subject: string; from_name: string | null; from_address: string | null; received_at: string | null }
export type MailSearchResult = { ok: true; items: MailHit[] } | { ok: false; message: string; connect_url?: string }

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
export function linkText(link: Pick<CodexLink, "to_kind" | "to_ref" | "label"> & Partial<Pick<CodexLink, "private" | "owner_email">>): string {
  if (link.private) return `${KIND_LABEL[link.to_kind]} (private to ${displayNameFromEmail(link.owner_email)})`
  if (link.label) return link.label
  if (link.to_kind.startsWith("m365_")) return KIND_LABEL[link.to_kind]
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
  onAdd: (kind: AddKind, ref: string, label: string) => Promise<boolean>
  onRemove: (link: CodexLink) => void
  /** Microsoft 365 links on (switch codex_m365). */
  m365?: boolean
  onOpen?: (link: CodexLink) => void
  onSearchMail?: (q: string) => Promise<MailSearchResult>
}

function mailHitText(m: MailHit): string {
  return [m.subject, m.from_name ?? m.from_address, m.received_at?.slice(0, 10)].filter(Boolean).join(" · ")
}

export function TaskLinksPanelView({ links, busy, onAdd, onRemove, m365, onOpen, onSearchMail }: TaskLinksPanelViewProps) {
  const [kind, setKind] = useState<AddKind>("mba")
  const [ref, setRef] = useState("")
  const [label, setLabel] = useState("")
  const [mail, setMail] = useState<MailSearchResult | null>(null)
  const kinds: readonly AddKind[] = m365 ? [...LINK_WRITABLE_KINDS, ...M365_ADD_KINDS] : LINK_WRITABLE_KINDS
  const searching = kind === "m365_mail"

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
            const m365Link = link.to_kind.startsWith("m365_")
            return (
              <li key={link.id} className="flex min-w-0 items-center gap-2 text-sm">
                <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                  {KIND_LABEL[link.to_kind as LinkWritableKind] ?? link.to_kind}
                </span>
                {m365Link && link.private ? (
                  <span className="inline-flex min-w-0 items-center gap-1 truncate text-muted-foreground">
                    <Lock className="h-3 w-3 shrink-0" aria-hidden />
                    {text}
                  </span>
                ) : m365Link ? (
                  <button
                    type="button"
                    className="min-w-0 truncate text-left font-medium text-primary underline-offset-4 hover:underline"
                    onClick={() => onOpen?.(link)}
                  >
                    {text}
                    <ExternalLink className="ml-1 inline h-3 w-3" aria-hidden />
                  </button>
                ) : href ? (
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
          if (searching) {
            void onSearchMail?.(ref.trim()).then(setMail)
            return
          }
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
          <Select
            value={kind}
            onValueChange={(v) => {
              setKind(v as AddKind)
              setMail(null)
            }}
          >
            <SelectTrigger id="task-link-kind" className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {kinds.map((k) => (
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
        {searching ? (
          <div className="space-y-2 sm:col-start-2">
            <Button type="submit" variant="outline" size="sm" className="h-9" disabled={busy || !ref.trim()}>
              <Search className="mr-1 h-3.5 w-3.5" aria-hidden />
              Search my email
            </Button>
            {mail && !mail.ok ? (
              <p className="text-xs text-muted-foreground">
                {mail.message}{" "}
                {mail.connect_url ? (
                  <a href={mail.connect_url} className="font-medium text-primary underline-offset-4 hover:underline">
                    Connect Microsoft 365
                  </a>
                ) : null}
              </p>
            ) : null}
            {mail && mail.ok ? (
              mail.items.length === 0 ? (
                <p className="text-xs text-muted-foreground">No emails found.</p>
              ) : (
                <ul className="space-y-1" aria-label="Emails found">
                  {mail.items.map((m) => (
                    <li key={m.id} className="flex min-w-0 items-center gap-2 text-sm">
                      <span className="min-w-0 truncate">{mailHitText(m)}</span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="ml-auto h-7 shrink-0"
                        disabled={busy}
                        onClick={() => {
                          void onAdd("m365_mail", m.id, "").then((ok) => {
                            if (ok) {
                              setMail(null)
                              setRef("")
                            }
                          })
                        }}
                      >
                        Link
                      </Button>
                    </li>
                  ))}
                </ul>
              )
            ) : null}
            <p className="text-xs text-muted-foreground">Only you see the email&apos;s subject. Others see it is private to you.</p>
          </div>
        ) : (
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
        )}
      </form>
    </section>
  )
}

/** Loads the task's links; hidden when they can't load (switch off or migration not run). */
export function TaskLinksPanel({ taskId, reloadKey }: { taskId: number; reloadKey?: unknown }) {
  const { toast } = useToast()
  const m365 = clientFeatureOn("codex_m365")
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
      m365={m365}
      onOpen={(link) => void openM365Link(taskId, link, (description) => toast({ title: "Can't open it", description, variant: "destructive" }))}
      onSearchMail={searchMyMail}
    />
  )
}

/** Opens a Microsoft 365 link in a new tab once the server says where it is. */
export async function openM365Link(taskId: number, link: CodexLink, fail: (message: string) => void): Promise<void> {
  // Opened now (inside the click) so the browser doesn't block it; pointed at the item once known.
  const tab = window.open("", "_blank")
  try {
    const res = await fetch(`/api/codex/tasks/${taskId}/links/${link.id}/open`, { cache: "no-store" })
    const body = (await res.json().catch(() => null)) as { url?: string; message?: string } | null
    if (res.ok && body?.url && /^https:\/\//.test(body.url)) {
      if (tab) {
        tab.opener = null
        tab.location.href = body.url
      } else window.open(body.url, "_blank", "noopener,noreferrer")
      return
    }
    tab?.close()
    fail(body?.message || "Try again.")
  } catch {
    tab?.close()
    fail("Could not reach the server.")
  }
}

/** Searches the signed-in person's own mailbox through the server. */
export async function searchMyMail(q: string): Promise<MailSearchResult> {
  try {
    const res = await fetch(`/api/codex/m365/mail?q=${encodeURIComponent(q)}`, { cache: "no-store" })
    const body = (await res.json().catch(() => null)) as { items?: MailHit[]; message?: string; connect_url?: string } | null
    if (res.ok && Array.isArray(body?.items)) return { ok: true, items: body.items }
    return { ok: false, message: body?.message || "Email search failed. Try again.", connect_url: body?.connect_url }
  } catch {
    return { ok: false, message: "Could not reach the server." }
  }
}
