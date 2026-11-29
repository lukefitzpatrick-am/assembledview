"use client"

/**
 * Microsoft 365 in Tasks (Codex roadmap phase 2, switch codex_m365): a
 * header button that opens the person's own connection. Connect (Microsoft
 * sign-in for the signed-in person only), allow email or OneDrive files the
 * first time they're wanted, Disconnect (deletes the stored token at once;
 * consent is removed in My Apps), and search your email to start a task
 * from one (title from the subject, the email linked). Shows the sign-in
 * outcome when Microsoft sends the person back (`?m365=`).
 * `M365PanelView` draws; `M365Panel` loads. Lazy-loaded by the Tasks page.
 */
import { useCallback, useEffect, useState } from "react"
import { Mail, PlugZap, Search } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { useToast } from "@/components/ui/use-toast"
import { searchMyMail, type MailHit, type MailSearchResult } from "@/components/tasks/TaskLinksPanel"

export type M365Status = {
  configured: boolean
  connected: boolean
  account: string | null
  features: { mail: boolean; files: boolean }
}

/** What the person is told after Microsoft sends them back. */
export const M365_OUTCOME_TEXT: Record<string, { title: string; description: string; bad?: boolean }> = {
  connected: { title: "Microsoft 365 connected", description: "You can now link your emails and files to tasks." },
  wrong_account: { title: "Not connected", description: "That Microsoft account isn't yours in AssembledView. Sign in to Microsoft with your work account.", bad: true },
  expired: { title: "Not connected", description: "The sign-in took too long or was started in another window. Try again.", bad: true },
  declined: { title: "Not connected", description: "Microsoft sign-in was cancelled.", bad: true },
  failed: { title: "Not connected", description: "Microsoft didn't finish the sign-in. Try again.", bad: true },
  not_configured: { title: "Not connected", description: "Microsoft 365 isn't set up for this app yet.", bad: true },
  no_refresh_token: { title: "Not connected", description: "Microsoft didn't allow a lasting connection. Try again.", bad: true },
}

const CONNECT = "/api/codex/m365/connect"

export function M365PanelView({
  status,
  busy,
  disconnected,
  onDisconnect,
  onSearch,
  onNewTask,
}: {
  status: M365Status | null
  busy?: boolean
  /** Set after Disconnect: the My Apps link for removing consent. */
  disconnected?: string | null
  onDisconnect: () => void
  onSearch: (q: string) => Promise<MailSearchResult>
  onNewTask: (hit: MailHit) => void
}) {
  const [q, setQ] = useState("")
  const [result, setResult] = useState<MailSearchResult | null>(null)

  if (!status) return <p className="text-sm text-muted-foreground">Loading…</p>
  if (!status.configured) return <p className="text-sm text-muted-foreground">Microsoft 365 isn&apos;t set up for this app yet.</p>
  if (!status.connected) {
    return (
      <div className="space-y-3 text-sm">
        {disconnected ? (
          <p className="text-muted-foreground">
            Disconnected. To remove Codex&apos;s permission too, open{" "}
            <a href={disconnected} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline-offset-4 hover:underline">
              My Apps
            </a>
            .
          </p>
        ) : null}
        <p>Connect your own Microsoft 365 account to link your emails, OneDrive files and Teams messages to tasks. Only you see your emails.</p>
        <Button asChild>
          <a href={CONNECT}>
            <PlugZap className="mr-2 h-4 w-4" aria-hidden />
            Connect Microsoft 365
          </a>
        </Button>
      </div>
    )
  }
  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span>
          Connected as <span className="font-medium">{status.account}</span>
        </span>
        <Button type="button" variant="outline" size="sm" className="ml-auto" disabled={busy} onClick={onDisconnect}>
          Disconnect
        </Button>
      </div>
      <ul className="space-y-1.5">
        <li className="flex items-center gap-2">
          <span>Email</span>
          {status.features.mail ? (
            <span className="text-xs text-muted-foreground">allowed (subject, sender and date only)</span>
          ) : (
            <a href={`${CONNECT}?feature=mail`} className="ml-auto text-xs font-medium text-primary underline-offset-4 hover:underline">
              Allow email
            </a>
          )}
        </li>
        <li className="flex items-center gap-2">
          <span>OneDrive files</span>
          {status.features.files ? (
            <span className="text-xs text-muted-foreground">allowed (your own files)</span>
          ) : (
            <a href={`${CONNECT}?feature=files`} className="ml-auto text-xs font-medium text-primary underline-offset-4 hover:underline">
              Allow OneDrive files
            </a>
          )}
        </li>
        <li className="text-xs text-muted-foreground">Client SharePoint files and Teams message links need nothing more.</li>
      </ul>
      {status.features.mail ? (
        <section className="space-y-2" aria-label="New task from email">
          <h3 className="inline-flex items-center gap-1.5 font-semibold">
            <Mail className="h-4 w-4" aria-hidden />
            New task from an email
          </h3>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (q.trim()) void onSearch(q.trim()).then(setResult)
            }}
          >
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your email" className="h-9" aria-label="Search your email" />
            <Button type="submit" variant="outline" size="sm" className="h-9" disabled={busy || !q.trim()}>
              <Search className="mr-1 h-3.5 w-3.5" aria-hidden />
              Search
            </Button>
          </form>
          {result && !result.ok ? <p className="text-xs text-muted-foreground">{result.message}</p> : null}
          {result && result.ok && result.items.length === 0 ? <p className="text-xs text-muted-foreground">No emails found.</p> : null}
          {result && result.ok && result.items.length > 0 ? (
            <ul className="space-y-1" aria-label="Emails found">
              {result.items.map((m) => (
                <li key={m.id} className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 truncate">
                    <span className="font-medium">{m.subject}</span>
                    <span className="text-muted-foreground"> · {m.from_name ?? m.from_address ?? ""} · {m.received_at?.slice(0, 10) ?? ""}</span>
                  </span>
                  <Button type="button" size="sm" className="ml-auto h-7 shrink-0" onClick={() => onNewTask(m)}>
                    New task
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
    </div>
  )
}

/** The header button and dialog. `onNewTaskFromEmail` opens the new-task form for that email. */
export function M365Panel({ onNewTaskFromEmail }: { onNewTaskFromEmail: (hit: MailHit) => void }) {
  const { toast } = useToast()
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<M365Status | null>(null)
  const [busy, setBusy] = useState(false)
  const [disconnected, setDisconnected] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/codex/m365/status", { cache: "no-store" })
      setStatus(res.ok ? ((await res.json()) as M365Status) : null)
    } catch {
      setStatus(null)
    }
  }, [])

  // The sign-in outcome Microsoft sent the person back with: say it once, then drop it from the address.
  useEffect(() => {
    const url = new URL(window.location.href)
    const outcome = url.searchParams.get("m365")
    if (!outcome) return
    const text = M365_OUTCOME_TEXT[outcome]
    if (text) toast({ title: text.title, description: text.description, variant: text.bad ? "destructive" : undefined })
    url.searchParams.delete("m365")
    window.history.replaceState(window.history.state, "", url.toString())
    setOpen(true)
  }, [toast])

  useEffect(() => {
    if (open) void load()
  }, [open, load])

  const disconnect = async () => {
    setBusy(true)
    try {
      const res = await fetch("/api/codex/m365/disconnect", { method: "POST" })
      const body = (await res.json().catch(() => null)) as { consent_url?: string } | null
      if (!res.ok) throw new Error()
      setDisconnected(body?.consent_url ?? null)
      await load()
    } catch {
      toast({ title: "Not disconnected", description: "Try again.", variant: "destructive" })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        <PlugZap className="mr-2 h-4 w-4" aria-hidden />
        Microsoft 365
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Microsoft 365</DialogTitle>
            <DialogDescription>Your own account. Nobody else can use your connection.</DialogDescription>
          </DialogHeader>
          <M365PanelView
            status={status}
            busy={busy}
            disconnected={disconnected}
            onDisconnect={() => void disconnect()}
            onSearch={searchMyMail}
            onNewTask={(hit) => {
              setOpen(false)
              onNewTaskFromEmail(hit)
            }}
          />
        </DialogContent>
      </Dialog>
    </>
  )
}

export default M365Panel
