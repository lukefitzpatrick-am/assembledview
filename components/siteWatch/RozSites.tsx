"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"

import { Button } from "@/components/ui/button"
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
export function RozSites({ sites, clients }: { sites: RozSiteRow[]; clients: { id: number; name: string }[] }) {
  const router = useRouter()
  const { toast } = useToast()
  const [busy, setBusy] = useState<number | "add" | null>(null)
  const [clientId, setClientId] = useState("")
  const [url, setUrl] = useState("")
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
      toast({ title: "Site added", description: "Roz scans it from the next 6am scan." })
      router.refresh()
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">
        Sites ({tracked} tracked{sites.length > tracked ? `, ${sites.length - tracked} not tracked` : ""})
      </h2>
      <p className="text-sm text-muted-foreground">
        A new client website is tracked by itself. Switch a site off to stop scanning it; its history stays.
      </p>

      <form onSubmit={add} className="flex flex-wrap items-end gap-2">
        <label className="space-y-1 text-sm">
          <span className="block">Client</span>
          <Select value={clientId} onValueChange={setClientId}>
            <SelectTrigger className="h-9 w-[240px]" aria-label="Client">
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
        <label className="space-y-1 text-sm">
          <span className="block">Web address</span>
          <Input
            className="h-9 w-[320px]"
            type="url"
            required
            placeholder="https://www.example.com.au/"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        </label>
        <Button type="submit" size="sm" disabled={busy !== null || !clientId || !url.trim()}>
          Add a site
        </Button>
      </form>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Tracked</TableHead>
            <TableHead>Client</TableHead>
            <TableHead>Website</TableHead>
            <TableHead>Last scan</TableHead>
            <TableHead className="text-right">Pages checked</TableHead>
            <TableHead className="text-right">Changed</TableHead>
            <TableHead className="text-right">Failed</TableHead>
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
                {s.status ? (
                  <StatusPill tone={RUN_TONE[s.status] ?? "neutral"} label={`${cap(s.status)} ${formatDateShort(s.scanDate)}`} size="sm" />
                ) : (
                  "Not scanned yet"
                )}
              </TableCell>
              <TableCell className="text-right tabular-nums">{s.pagesChecked ?? "—"}</TableCell>
              <TableCell className="text-right tabular-nums">{s.pagesChanged ?? "—"}</TableCell>
              <TableCell className="text-right tabular-nums">{s.pagesFailed ?? "—"}</TableCell>
              <TableCell className="text-xs">
                {[
                  s.enabled ? null : "Not tracked",
                  s.flags?.includes("blocked") ? "Blocked by bot protection" : null,
                  s.flags?.includes("thin_html") ? "Page is built in the browser, so little text to read" : null,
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
