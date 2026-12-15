"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { StatusPill } from "@/components/ui/status-pill"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useToast } from "@/components/ui/use-toast"
import type { Tone } from "@/lib/design/status"
import { formatDateShort } from "@/lib/format/date"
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
    <section className="overflow-hidden rounded-frame border bg-card">
      <div className="flex flex-wrap items-center gap-3 border-b px-5 py-4">
        <div className="mr-auto">
          <h2 className="text-base font-semibold">Sites Roz tracks</h2>
          <p className="text-xs text-muted-foreground">
            {tracked} tracked{sites.length > tracked ? `, ${sites.length - tracked} off` : ""}. New client websites are added by
            themselves. Switch a site off to stop scanning it; its history stays.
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
            <TableHead>Last scan</TableHead>
            <TableHead className="text-right">Pages checked</TableHead>
            <TableHead className="text-right">Open changes</TableHead>
            <TableHead>Notes</TableHead>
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
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  )
}
