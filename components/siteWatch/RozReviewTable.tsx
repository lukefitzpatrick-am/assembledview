"use client"

import { ChevronDown, ChevronRight, ExternalLink } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Fragment, useEffect, useMemo, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { StatusPill } from "@/components/ui/status-pill"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ToastAction } from "@/components/ui/toast"
import { useToast } from "@/components/ui/use-toast"
import type { Tone } from "@/lib/design/status"
import { formatDateShort } from "@/lib/format/date"
import { describeChange } from "@/lib/siteWatch/describe"
import type { RozChangeRow } from "@/lib/siteWatch/store"

const TONE: Record<string, Tone> = { critical: "critical", high: "attention", medium: "insight", low: "neutral" }
const STRIP: Record<string, string> = {
  critical: "bg-tone-critical",
  high: "bg-tone-attention",
  medium: "bg-tone-insight",
  low: "bg-tone-neutral",
}
const WORD: Record<string, string> = { critical: "Critical", high: "High", medium: "Medium", low: "Low" }

export type RozStripDay = { day: string; worst: string | null; changes: number; href: string }

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function show(v: unknown): string {
  if (v === null || v === undefined || v === "") return "None"
  return typeof v === "string" ? v : JSON.stringify(v)
}

function lastSeen(c: RozChangeRow): { main: string; sub: string | null } {
  const last = formatDateShort(c.lastSeen)
  const first = formatDateShort(c.firstSeen)
  return { main: last, sub: c.scans > 1 && first !== last ? `${c.scans} scans since ${first}` : null }
}

function where(c: RozChangeRow): string {
  if (c.url === null) return "Whole site"
  if (c.pages > 1) return `${c.pages.toLocaleString("en-AU")} pages`
  try {
    const path = new URL(c.url).pathname
    return path === "/" ? "Home page" : path
  } catch {
    return c.url
  }
}

/** Only an http(s) address scanned from the site is offered as a link. */
function safeUrl(u: string | null): string | null {
  if (!u) return null
  try {
    const p = new URL(u)
    return p.protocol === "http:" || p.protocol === "https:" ? p.toString() : null
  } catch {
    return null
  }
}

function clientText(c: RozChangeRow, siteName: string): string {
  const seen = lastSeen(c)
  return [
    `Website: ${siteName}`,
    `What changed: ${describeChange(c)}`,
    `Where: ${c.url ?? "Whole site"}${c.pages > 1 ? ` and ${c.pages - 1} more pages` : ""}`,
    c.before !== null && c.before !== undefined ? `Before: ${show(c.before)}` : null,
    c.after !== null && c.after !== undefined ? `After: ${show(c.after)}` : null,
    `Last seen: ${seen.main}${seen.sub ? ` (${seen.sub})` : ""}`,
  ]
    .filter(Boolean)
    .join("\n")
}

const rowKey = (c: RozChangeRow) => `${c.siteId}|${c.category}|${c.field}|${c.severity}|${c.key}`

/**
 * Roz review table (Q417 option 1). One grouped change per row, in plain
 * words, with the site's 14-day strip, where, last seen and Mark seen in a
 * fixed last column. A row opens its detail (before, after, pages, Open the
 * page, Copy for the client, Q419). Mark seen hides the row and offers Undo.
 * Keyboard (Q418): up and down move, Enter opens, S marks seen and moves on.
 * `mode` "seen" shows who marked each row instead of the button.
 */
export function RozReviewTable({
  rows,
  siteNames,
  strips,
  mode,
}: {
  rows: RozChangeRow[]
  siteNames: Record<number, string>
  strips: Record<number, RozStripDay[]>
  mode: "review" | "seen"
}) {
  const router = useRouter()
  const { toast } = useToast()
  const [hidden, setHidden] = useState<Set<string>>(() => new Set())
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>())

  useEffect(() => setHidden(new Set()), [rows])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rows.filter((c) => !hidden.has(rowKey(c)) && (!q || (siteNames[c.siteId] ?? c.site).toLowerCase().includes(q)))
  }, [rows, hidden, query, siteNames])

  function focusRow(i: number) {
    const target = shown[Math.max(0, Math.min(shown.length - 1, i))]
    if (target) rowRefs.current.get(rowKey(target))?.focus()
  }

  async function post(path: string, body: unknown): Promise<{ ids?: number[] } | null> {
    const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
    return res.ok ? ((await res.json().catch(() => ({}))) as { ids?: number[] }) : null
  }

  async function markSeen(c: RozChangeRow) {
    const k = rowKey(c)
    const index = shown.findIndex((r) => rowKey(r) === k)
    setBusy(k)
    try {
      const out = await post("/api/site-watch/changes/seen", {
        siteId: c.siteId, category: c.category, field: c.field, severity: c.severity, key: c.key, upTo: c.lastSeen,
      })
      if (!out) {
        toast({ title: "Not marked seen", description: "Try again.", variant: "destructive" })
        return
      }
      setHidden((h) => new Set(h).add(k))
      if (open === k) setOpen(null)
      const ids = out.ids ?? []
      toast({
        title: "Marked seen",
        description: `${siteNames[c.siteId] ?? c.site}. It comes back if it changes again.`,
        action: (
          <ToastAction
            altText="Undo mark seen"
            onClick={() =>
              void post("/api/site-watch/changes/unseen", { ids }).then((back) => {
                if (!back) toast({ title: "Undo failed", description: "Try again from the Seen tab.", variant: "destructive" })
                setHidden((h) => {
                  const next = new Set(h)
                  next.delete(k)
                  return next
                })
                router.refresh()
              })
            }
          >
            Undo
          </ToastAction>
        ),
      })
      // Keep the keyboard on the list: the row that moves into this place.
      requestAnimationFrame(() => focusRow(index))
      router.refresh()
    } finally {
      setBusy(null)
    }
  }

  async function copy(c: RozChangeRow) {
    try {
      await navigator.clipboard.writeText(clientText(c, siteNames[c.siteId] ?? c.site))
      toast({ title: "Copied", description: "Paste it into an email or Teams message." })
    } catch {
      toast({ title: "Could not copy", description: "Your browser blocked the clipboard.", variant: "destructive" })
    }
  }

  function onKey(e: React.KeyboardEvent<HTMLTableRowElement>, c: RozChangeRow, i: number) {
    if (e.target !== e.currentTarget) return
    if (e.key === "ArrowDown") {
      e.preventDefault()
      focusRow(i + 1)
    } else if (e.key === "ArrowUp") {
      e.preventDefault()
      focusRow(i - 1)
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault()
      setOpen((o) => (o === rowKey(c) ? null : rowKey(c)))
    } else if ((e.key === "s" || e.key === "S") && !e.ctrlKey && !e.metaKey && !e.altKey && mode === "review" && !busy) {
      e.preventDefault()
      void markSeen(c)
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <p className="text-xs text-muted-foreground">
          {mode === "review" ? "Keyboard: ↑ ↓ move, Enter opens, S marks seen and moves on." : "Changes someone has marked seen. They come back to To review if they happen again."}
        </p>
        <Input
          className="h-9 w-[240px] bg-card"
          type="search"
          placeholder="Search sites"
          aria-label="Search sites"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {shown.length === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-muted-foreground">
          {query ? "No site matches that search." : mode === "review" ? "Nothing to review. Roz found nothing new in this period." : "Nothing marked seen in this period."}
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10"><span className="sr-only">Details</span></TableHead>
              <TableHead className="w-24">Severity</TableHead>
              <TableHead className="w-52">Site</TableHead>
              <TableHead>What changed</TableHead>
              <TableHead className="w-32">Where</TableHead>
              <TableHead className="w-40">Last seen</TableHead>
              <TableHead className="w-44 text-right"><span className="sr-only">Action</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((c, i) => {
              const k = rowKey(c)
              const isOpen = open === k
              const seen = lastSeen(c)
              const words = describeChange(c)
              const name = siteNames[c.siteId] ?? c.site
              const pageUrl = safeUrl(c.url)
              return (
                <Fragment key={k}>
                  <TableRow
                    ref={(el) => {
                      if (el) rowRefs.current.set(k, el)
                      else rowRefs.current.delete(k)
                    }}
                    tabIndex={0}
                    aria-label={`${WORD[c.severity] ?? c.severity}, ${name}: ${words}`}
                    onKeyDown={(e) => onKey(e, c, i)}
                    onClick={() => setOpen(isOpen ? null : k)}
                    className="cursor-pointer align-top focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                    data-state={isOpen ? "selected" : undefined}
                  >
                    <TableCell className="pr-0">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        aria-label={isOpen ? "Hide details" : "Show details"}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-muted"
                        onClick={(e) => {
                          e.stopPropagation()
                          setOpen(isOpen ? null : k)
                        }}
                      >
                        {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                      </button>
                    </TableCell>
                    <TableCell>
                      <StatusPill tone={TONE[c.severity] ?? "neutral"} label={cap(c.severity)} size="sm" />
                    </TableCell>
                    <TableCell>
                      <div>{name}</div>
                      <div className="mt-1 flex gap-[3px]" onClick={(e) => e.stopPropagation()}>
                        {(strips[c.siteId] ?? []).map((d) =>
                          d.worst ? (
                            <Link
                              key={d.day}
                              href={d.href}
                              title={`${formatDateShort(d.day)}: ${d.changes} change${d.changes === 1 ? "" : "s"}, worst ${WORD[d.worst]}`}
                              aria-label={`${name}, ${formatDateShort(d.day)}: ${d.changes} changes, worst ${WORD[d.worst]}`}
                              className={`h-4 w-2.5 rounded-sm ${STRIP[d.worst] ?? "bg-tone-neutral"} hover:outline hover:outline-2 hover:outline-foreground`}
                            />
                          ) : (
                            <span key={d.day} title={`${formatDateShort(d.day)}: no changes`} className="h-4 w-2.5 rounded-sm bg-tone-neutral-bg" />
                          ),
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <p className="font-medium">{words}</p>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{where(c)}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div>{seen.main}</div>
                      {seen.sub ? <div className="text-xs text-muted-foreground">{seen.sub}</div> : null}
                    </TableCell>
                    <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                      {mode === "review" ? (
                        <Button type="button" size="sm" variant="outline" className="min-w-[7rem]" disabled={busy === k} onClick={() => void markSeen(c)}>
                          Mark seen
                        </Button>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          Seen by {c.seenBy ?? "staff"}
                          {c.seenAt ? ` on ${formatDateShort(c.seenAt)}` : ""}
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                  {isOpen ? (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={7} className="bg-row-hover px-6 py-4">
                        <div className="grid gap-3 md:grid-cols-2">
                          {[["Before", c.before], ["After", c.after]].map(([label, v]) =>
                            v !== null && v !== undefined ? (
                              <div key={label as string} className="rounded-md border bg-card px-3 py-2 text-sm">
                                <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label as string}</div>
                                <div className="break-all">{show(v)}</div>
                              </div>
                            ) : null,
                          )}
                        </div>
                        {c.diff?.lines?.length ? (
                          <pre className="mt-3 whitespace-pre-wrap rounded-md border bg-card px-3 py-2 font-mono text-xs">{c.diff.lines.join("\n")}</pre>
                        ) : null}
                        {c.pages > 1 ? (
                          <p className="mt-3 break-all text-xs">
                            <span className="font-semibold">Pages: </span>
                            {c.pageList.join(", ")}
                            {c.pages > c.pageList.length ? ` and ${c.pages - c.pageList.length} more` : ""}
                          </p>
                        ) : null}
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          {pageUrl ? (
                            <Button asChild size="sm" variant="ghost">
                              <a href={pageUrl} target="_blank" rel="noopener noreferrer">
                                Open the page <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                              </a>
                            </Button>
                          ) : null}
                          <Button type="button" size="sm" variant="ghost" onClick={() => void copy(c)}>
                            Copy for the client
                          </Button>
                          <span className="ml-auto text-xs text-muted-foreground">
                            Field: {c.field} ({c.category})
                          </span>
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : null}
                </Fragment>
              )
            })}
          </TableBody>
        </Table>
      )}
    </div>
  )
}
