"use client"

/**
 * Admin > Wall screen links (wall screen D6). Make, copy and revoke the
 * signed device links that open the office wall screen with no sign-in.
 */
import { useCallback, useEffect, useState } from "react"

import { AdminGuard } from "@/components/guards/AdminGuard"
import { PageHeader } from "@/components/layout/PageHeader"
import { PageShell } from "@/components/layout/PageShell"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { StatusPill } from "@/components/ui/status-pill"
import { ErrorState, LoadingState } from "@/components/ui/states"
import { useToast } from "@/components/ui/use-toast"
import { BUSINESS_TZ } from "@/lib/dates/melbourne"

type LinkRow = {
  id: number
  label: string
  createdAt: string
  createdBy: string
  expiresAt: string | null
  revokedAt: string | null
  lastSeenAt: string | null
  state: "active" | "expired" | "revoked"
  path: string | null
}

const EXPIRY_OPTIONS = [
  { value: "", label: "No expiry" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "365", label: "1 year" },
]

const STATE_PILL = {
  active: { tone: "outcome", label: "Active" },
  expired: { tone: "neutral", label: "Expired" },
  revoked: { tone: "cancelled", label: "Revoked" },
} as const

const WHEN = new Intl.DateTimeFormat("en-AU", {
  timeZone: BUSINESS_TZ,
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
})

function when(value: string | null): string {
  const t = value ? Date.parse(value) : NaN
  return Number.isFinite(t) ? WHEN.format(t) : "Never"
}

function ScreenLinksPage() {
  const { toast } = useToast()
  const [links, setLinks] = useState<LinkRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [label, setLabel] = useState("")
  const [expiry, setExpiry] = useState("")
  const [busy, setBusy] = useState(false)
  const [confirmId, setConfirmId] = useState<number | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const res = await fetch("/api/admin/screen-links", { cache: "no-store" })
      const body = (await res.json().catch(() => null)) as { links?: LinkRow[]; message?: string; error?: string } | null
      if (!res.ok || !body?.links) {
        setError(body?.message || body?.error || "Could not load the links.")
        return
      }
      setLinks(body.links)
    } catch {
      setError("Could not load the links.")
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function create(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      const res = await fetch("/api/admin/screen-links", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ label, expiresInDays: expiry ? Number(expiry) : null }),
      })
      const body = (await res.json().catch(() => null)) as { message?: string; error?: string } | null
      if (!res.ok) {
        toast({ title: "Link not made", description: body?.message || body?.error || "Try again.", variant: "destructive" })
        return
      }
      setLabel("")
      setExpiry("")
      toast({ title: "Link made", description: "Copy it and open it on the screen." })
      await load()
    } finally {
      setBusy(false)
    }
  }

  async function copy(path: string) {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}`)
      toast({ title: "Link copied" })
    } catch {
      toast({ title: "Could not copy", description: `${window.location.origin}${path}`, variant: "destructive" })
    }
  }

  async function revoke(id: number) {
    setBusy(true)
    try {
      const res = await fetch(`/api/admin/screen-links/${id}/revoke`, { method: "POST" })
      const body = (await res.json().catch(() => null)) as { message?: string; error?: string } | null
      if (!res.ok) {
        toast({ title: "Link not revoked", description: body?.message || body?.error || "Try again.", variant: "destructive" })
        return
      }
      toast({ title: "Link revoked", description: "The screen shows a closed notice at its next check, within five minutes." })
      setConfirmId(null)
      await load()
    } finally {
      setBusy(false)
    }
  }

  return (
    <PageShell>
      <PageHeader
        title="Wall screen links"
        lede="Each link opens the office wall screen with no sign-in. Anyone with a link can see client names and campaign counts, never dollar amounts. Revoke a link the moment a device is lost."
      />
      <form onSubmit={create} className="flex flex-col gap-3 rounded-card bg-am-sand p-4 sm:flex-row sm:items-end">
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm font-medium">
          Name
          <Input value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} placeholder="Office TV, Melbourne" required />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Expires
          <select
            value={expiry}
            onChange={(e) => setExpiry(e.target.value)}
            className="h-10 rounded-input border border-input bg-background px-3 text-sm"
          >
            {EXPIRY_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" disabled={busy || label.trim().length === 0}>
          Make link
        </Button>
      </form>
      {error ? <ErrorState title="Links unavailable" message={error} onRetry={() => void load()} /> : null}
      {!links && !error ? <LoadingState /> : null}
      {links && links.length === 0 ? <p className="text-sm text-muted-foreground">No links yet.</p> : null}
      {links && links.length > 0 ? (
        <ul className="divide-y rounded-md border">
          {links.map((l) => (
            <li key={l.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{l.label}</span>
                  <StatusPill tone={STATE_PILL[l.state].tone} label={STATE_PILL[l.state].label} size="sm" />
                </div>
                <p className="text-xs text-muted-foreground">
                  Made {when(l.createdAt)} by {l.createdBy} · Expires {l.expiresAt ? when(l.expiresAt) : "never"} · Last seen {when(l.lastSeenAt)}
                </p>
              </div>
              {l.state === "active" ? (
                <div className="flex shrink-0 gap-2">
                  {l.path ? (
                    <Button size="sm" variant="outline" onClick={() => void copy(l.path!)}>
                      Copy link
                    </Button>
                  ) : (
                    <span className="text-xs text-muted-foreground">Signing key missing</span>
                  )}
                  {confirmId === l.id ? (
                    <>
                      <Button size="sm" variant="destructive" disabled={busy} onClick={() => void revoke(l.id)}>
                        Confirm revoke
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirmId(null)}>
                        Keep
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => setConfirmId(l.id)}>
                      Revoke
                    </Button>
                  )}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      <OptimisationsImport />
    </PageShell>
  )
}

/**
 * Imports a wall screen optimisations file (D4): daily counts of changes made
 * by people in Google Ads and Meta, pulled through the Claude connectors until
 * Ava reads the change logs itself.
 */
function OptimisationsImport() {
  const { toast } = useToast()
  const [busy, setBusy] = useState(false)

  async function upload(file: File) {
    setBusy(true)
    try {
      const res = await fetch("/api/admin/screen-optimisations/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: await file.text(),
      })
      const body = (await res.json().catch(() => null)) as { written?: number; days?: number; message?: string; error?: string } | null
      if (!res.ok) {
        toast({ title: "Import failed", description: body?.message || body?.error || "Try again.", variant: "destructive" })
        return
      }
      toast({
        title: "Optimisations imported",
        description: `${body?.written ?? 0} rows over ${body?.days ?? 0} days. The screen picks them up at its next build, within 15 minutes.`,
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mt-8 space-y-3 rounded-card bg-am-sand p-4">
      <h2 className="text-base font-extrabold">Optimisations import.</h2>
      <p className="text-sm text-muted-foreground">
        Load a wall screen optimisations file: changes made by people in Google Ads and Meta, per day and ad account. A day already
        imported for an account is replaced.
      </p>
      <Input
        type="file"
        accept="application/json,.json"
        disabled={busy}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ""
          if (file) void upload(file)
        }}
      />
    </section>
  )
}

export default function Page() {
  return (
    <AdminGuard>
      <ScreenLinksPage />
    </AdminGuard>
  )
}
