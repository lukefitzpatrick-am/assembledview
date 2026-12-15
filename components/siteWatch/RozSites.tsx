"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { StatusPill } from "@/components/ui/status-pill"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useToast } from "@/components/ui/use-toast"
import type { Tone } from "@/lib/design/status"
import { formatDateShort } from "@/lib/format/date"
import { CHANGE_KINDS } from "@/lib/siteWatch/describe"
import type { RozSiteRow } from "@/lib/siteWatch/store"

const RUN_TONE: Record<string, Tone> = { done: "outcome", running: "action", queued: "neutral", failed: "critical" }

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/**
 * Roz's sites with a Tracked switch each, and a form to add a site for a
 * client (Q415). A site switched off keeps its history and is not scanned
 * from the next morning. Admins only (the page and the routes check).
 */
export function RozSites({
  sites,
  clients,
  openChanges,
}: {
  sites: RozSiteRow[]
  clients: { id: number; name: string }[]
  /** Unseen grouped changes per site id. */
  openChanges: Record<number, number>
}) {
  const router = useRouter()
  const { toast } = useToast()
  const [busy, setBusy] = useState<number | "add" | null>(null)
  const [clientId, setClientId] = useState("")
  const [url, setUrl] = useState("")
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<RozSiteRow | null>(null)
  const [keyText, setKeyText] = useState("")
  const [limit, setLimit] = useState("100")
  const [watchText, setWatchText] = useState(true)
  const [watchVisual, setWatchVisual] = useState(true)
  const tracked = sites.filter((s) => s.enabled).length

  async function send(path: string, method: string, body: unknown): Promise<{ message?: string; error?: string } | null> {
    const res = await fetch(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
    const json = (await res.json().catch(() => null)) as { message?: string; error?: string } | null
    return res.ok ? null : (json ?? { error: `Error ${res.status}` })
  }

  async function toggle(site: RozSiteRow, enabled: boolean) {
    setBusy(site.id)
    try {
      const err = await send(`/api/site-watch/sites/${site.id}`, "PATCH", { enabled })
      if (err) toast({ title: "Not changed", description: err.message || err.error || "Try again.", variant: "destructive" })
      else toast({ title: enabled ? `Roz tracks ${site.label} again` : `Roz stops tracking ${site.label}`, description: "From the next 6am scan. Its history stays." })
      router.refresh()
    } finally {
      setBusy(null)
    }
  }

  function startEdit(site: RozSiteRow) {
    setEditing(site)
    setKeyText((site.keyUrls ?? []).join("\n"))
    setLimit(String(site.pageLimit ?? 100))
    setWatchText(site.watchText !== false)
    setWatchVisual(site.watchVisual !== false)
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault()
    if (!editing) return
    setBusy(editing.id)
    try {
      const err = await send(`/api/site-watch/sites/${editing.id}`, "PATCH", {
        keyUrls: keyText.split("\n").map((l) => l.trim()).filter(Boolean),
        pageLimit: Number(limit),
        watchText,
        watchVisual,
      })
      if (err) {
        toast({ title: "Not saved", description: err.message || err.error || "Try again.", variant: "destructive" })
        return
      }
      setEditing(null)
      toast({ title: `Saved what Roz checks on ${editing.label}`, description: "From the next 6am scan." })
      router.refresh()
    } finally {
      setBusy(null)
    }
  }

  async function add(e: React.FormEvent) {
    e.preventDefault()
    setBusy("add")
    try {
      const err = await send("/api/site-watch/sites", "POST", { clientId: Number(clientId), url })
      if (err) {
        toast({ title: "Site not added", description: err.message || err.error || "Try again.", variant: "destructive" })
        return
      }
      setUrl("")
      setClientId("")
      setAdding(false)
      toast({ title: "Site added", description: "Roz scans it from the next 6am scan." })
      router.refresh()
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-4">
    <section className="rounded-frame border bg-card px-5 py-4">
      <h2 className="text-base font-semibold">What Roz checks</h2>
      <p className="text-sm text-muted-foreground">
        Every morning at 6am Roz opens each tracked site: its home page, its key pages, then pages from its sitemap up to the
        site&apos;s page limit. On each page it compares today with the last scan and notes:
      </p>
      <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm md:grid-cols-2">
        {CHANGE_KINDS.map((k) => (
          <div key={k.id}>
            <dt className="font-semibold">{k.label}</dt>
            <dd className="text-muted-foreground">{k.checks}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-muted-foreground">
        Key pages are checked every scan and their changes are rated higher (a key page failing to load is Critical).
        Roz only reads public pages. It never logs in or fills in forms.
      </p>
    </section>
    <section className="overflow-hidden rounded-frame border bg-card">
      <div className="flex flex-wrap items-center gap-3 border-b px-5 py-4">
        <div className="mr-auto">
          <h2 className="text-base font-semibold">Clients and sites Roz tracks</h2>
          <p className="text-xs text-muted-foreground">
            {tracked} tracked{sites.length > tracked ? `, ${sites.length - tracked} off` : ""}. New client websites are added by
            themselves. Switch a site off to stop scanning it; its history stays. Press Edit to change its key pages, page limit
            and checks.
          </p>
        </div>
        <Button type="button" variant="action" onClick={() => setAdding(true)}>
          Add a site
        </Button>
      </div>

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent>
          <form onSubmit={add} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Add a site</DialogTitle>
              <DialogDescription>Roz scans it from the next 6am scan.</DialogDescription>
            </DialogHeader>
            <label className="block space-y-1 text-sm font-medium">
              <span>Client</span>
              <Select value={clientId} onValueChange={setClientId}>
                <SelectTrigger className="h-10" aria-label="Client">
                  <SelectValue placeholder="Pick a client" />
                </SelectTrigger>
                <SelectContent>
                  {clients.map((c) => (
                    <SelectItem key={c.id} value={String(c.id)}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className="block space-y-1 text-sm font-medium">
              <span>Web address</span>
              <Input
                className="h-10"
                type="url"
                required
                placeholder="https://www.example.com.au/"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            </label>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAdding(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="action" disabled={busy !== null || !clientId || !url.trim()}>
                Add site
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-24">Tracked</TableHead>
            <TableHead>Client</TableHead>
            <TableHead>Website</TableHead>
            <TableHead>What&apos;s checked</TableHead>
            <TableHead>Last scan</TableHead>
            <TableHead className="text-right">Pages checked</TableHead>
            <TableHead className="text-right">Open changes</TableHead>
            <TableHead>Notes</TableHead>
            <TableHead className="w-24"><span className="sr-only">Edit</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sites.map((s) => (
            <TableRow key={s.id} className={s.enabled ? undefined : "text-muted-foreground"}>
              <TableCell>
                <Switch
                  checked={s.enabled}
                  disabled={busy !== null}
                  onCheckedChange={(on) => void toggle(s, on)}
                  aria-label={`Track ${s.baseUrl}`}
                />
              </TableCell>
              <TableCell>{s.clientName ?? s.label}</TableCell>
              <TableCell className="break-all text-xs">{s.baseUrl}</TableCell>
              <TableCell className="text-xs">
                <div>
                  Up to {s.pageLimit} pages
                  {s.watchText === false ? ", no copy" : ""}
                  {s.watchVisual === false ? ", no look and layout" : ""}
                </div>
                <div className="text-muted-foreground">
                  {s.keyUrls?.length ? `${s.keyUrls.length} key page${s.keyUrls.length === 1 ? "" : "s"}` : "Home page is the key page"}
                </div>
              </TableCell>
              <TableCell className="whitespace-nowrap">
                {!s.enabled ? (
                  "Off"
                ) : s.status ? (
                  <StatusPill tone={RUN_TONE[s.status] ?? "neutral"} label={`${cap(s.status)} ${formatDateShort(s.scanDate)}`} size="sm" />
                ) : (
                  "Not scanned yet"
                )}
              </TableCell>
              <TableCell className="text-right tabular-nums">{s.pagesChecked ?? "–"}</TableCell>
              <TableCell className="text-right tabular-nums">{openChanges[s.id] ?? 0}</TableCell>
              <TableCell className="text-xs">
                {[
                  s.flags?.includes("blocked") ? "Blocked by bot protection" : null,
                  s.flags?.includes("thin_html") ? "Page is built in the browser, so little text to read" : null,
                  s.pagesFailed ? `${s.pagesFailed} page${s.pagesFailed === 1 ? "" : "s"} failed to load` : null,
                  s.error,
                ]
                  .filter(Boolean)
                  .join(". ")}
              </TableCell>
              <TableCell className="text-right">
                <Button type="button" size="sm" variant="outline" disabled={busy !== null} onClick={() => startEdit(s)} aria-label={`Edit what Roz checks on ${s.baseUrl}`}>
                  Edit
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>

      <Dialog open={editing !== null} onOpenChange={(o) => (o ? null : setEditing(null))}>
        <DialogContent>
          <form onSubmit={saveEdit} className="space-y-4">
            <DialogHeader>
              <DialogTitle>What Roz checks on {editing?.clientName ?? editing?.label}</DialogTitle>
              <DialogDescription className="break-all">{editing?.baseUrl}. Changes apply from the next 6am scan.</DialogDescription>
            </DialogHeader>
            <label className="block space-y-1 text-sm font-medium">
              <span>Key pages, one per line</span>
              <Textarea
                rows={5}
                value={keyText}
                onChange={(e) => setKeyText(e.target.value)}
                placeholder={"/\n/contact\n/products"}
              />
              <span className="block text-xs font-normal text-muted-foreground">
                Paths or full addresses on this site, up to 20. The home page is always checked.
              </span>
            </label>
            <label className="block space-y-1 text-sm font-medium">
              <span>Pages to check each scan</span>
              <Input className="h-10 w-32" type="number" min={1} max={500} required value={limit} onChange={(e) => setLimit(e.target.value)} />
            </label>
            <div className="flex items-center justify-between gap-4 text-sm">
              <span id="roz-watch-text">Check the words on each page</span>
              <Switch checked={watchText} onCheckedChange={setWatchText} aria-labelledby="roz-watch-text" />
            </div>
            <div className="flex items-center justify-between gap-4 text-sm">
              <span id="roz-watch-visual">Check look and layout</span>
              <Switch checked={watchVisual} onCheckedChange={setWatchVisual} aria-labelledby="roz-watch-visual" />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="action" disabled={busy !== null}>
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
