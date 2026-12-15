"use client"

import { ChevronDown, ChevronRight, ExternalLink } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Fragment, useEffect, useMemo, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Combobox } from "@/components/ui/combobox"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { StatusPill } from "@/components/ui/status-pill"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ToastAction } from "@/components/ui/toast"
import { useToast } from "@/components/ui/use-toast"
import type { Tone } from "@/lib/design/status"
import { formatDateShort } from "@/lib/format/date"
import { CHANGE_KINDS, changeKind, describeChange, type ChangeKind } from "@/lib/siteWatch/describe"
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
const RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 }

type ClientGroup = { name: string; rows: RozChangeRow[]; siteIds: number[] }

/** Rows by client, worst first, then most changes, then name (Luke 15 Dec: collapse clients). */
function byClient(rows: RozChangeRow[], siteNames: Record<number, string>): ClientGroup[] {
  const map = new Map<string, ClientGroup>()
  for (const c of rows) {
    const name = siteNames[c.siteId] ?? c.site
    const g = map.get(name) ?? { name, rows: [], siteIds: [] }
    g.rows.push(c)
    if (!g.siteIds.includes(c.siteId)) g.siteIds.push(c.siteId)
    map.set(name, g)
  }
  const worst = (g: ClientGroup) => Math.min(...g.rows.map((r) => RANK[r.severity] ?? 9))
  return [...map.values()].sort((a, b) => worst(a) - worst(b) || b.rows.length - a.rows.length || a.name.localeCompare(b.name))
}

function Strip({ days, name }: { days: RozStripDay[]; name: string }) {
  return (
    <span className="inline-flex gap-[3px] align-middle" onClick={(e) => e.stopPropagation()}>
      {days.map((d) =>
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
    </span>
  )
}

/**
 * Roz review table (Q417 option 1, Luke 15 Dec). Changes are grouped by
 * client in collapsible groups (closed at first, worst client on top), each
 * with its severity counts, 14-day strip and Mark all seen. A kind filter
 * narrows to one kind of change. Inside a group, one grouped change per
 * row in plain words, with where, last seen and Mark seen in a fixed last
 * column. A row opens its detail (before, after, Open the page, Copy for
 * the client, Q419). Mark seen hides the row and offers Undo. Keyboard
 * (Q418): up and down move between open rows, Enter opens, S marks seen.
 * `mode` "seen" shows who marked each row instead of the buttons.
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
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [busy, setBusy] = useState<string | null>(null)
  const [client, setClient] = useState("all")
  const [kind, setKind] = useState<ChangeKind | "all">("all")
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>())

  useEffect(() => setHidden(new Set()), [rows])

  const clientOptions = useMemo(() => {
    const n = new Map<string, number>()
    for (const c of rows) if (!hidden.has(rowKey(c))) n.set(siteNames[c.siteId] ?? c.site, (n.get(siteNames[c.siteId] ?? c.site) ?? 0) + 1)
    const names = [...n.keys()].sort((a, b) => a.localeCompare(b))
    return [{ value: "all", label: "All clients" }, ...names.map((name) => ({ value: name, label: `${name} (${n.get(name)})` }))]
  }, [rows, hidden, siteNames])
  useEffect(() => {
    if (!clientOptions.some((o) => o.value === client)) setClient("all")
  }, [clientOptions, client])
  const live = useMemo(
    () => rows.filter((c) => !hidden.has(rowKey(c)) && (client === "all" || (siteNames[c.siteId] ?? c.site) === client)),
    [rows, hidden, client, siteNames],
  )
  const kindCounts = useMemo(() => {
    const n: Record<string, number> = {}
    for (const c of live) n[changeKind(c.field)] = (n[changeKind(c.field)] ?? 0) + 1
    return n
  }, [live])
  const shown = useMemo(() => (kind === "all" ? live : live.filter((c) => changeKind(c.field) === kind)), [live, kind])
  const groups = useMemo(() => byClient(shown, siteNames), [shown, siteNames])
  // A search or a kind filter that leaves one client opens it.
  const isOpenGroup = (name: string) => expanded.has(name) || groups.length === 1
  const visible = groups.flatMap((g) => (isOpenGroup(g.name) ? g.rows : []))

  function toggleGroup(name: string) {
    setExpanded((e) => {
      const next = new Set(e)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  function focusRow(i: number) {
    const target = visible[Math.max(0, Math.min(visible.length - 1, i))]
    if (target) rowRefs.current.get(rowKey(target))?.focus()
  }

  async function post(path: string, body: unknown): Promise<{ ids?: number[] } | null> {
    const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
    return res.ok ? ((await res.json().catch(() => ({}))) as { ids?: number[] }) : null
  }

  function undoToast(title: string, description: string, ids: number[], keys: string[]) {
    toast({
      title,
      description,
      action: (
        <ToastAction
          altText="Undo mark seen"
          onClick={() =>
            void post("/api/site-watch/changes/unseen", { ids }).then((back) => {
              if (!back) toast({ title: "Undo failed", description: "Try again from the Seen tab.", variant: "destructive" })
              setHidden((h) => {
                const next = new Set(h)
                for (const k of keys) next.delete(k)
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
  }

  /** Marks the rows seen one group at a time; returns the change ids and row keys stamped. */
  async function markRows(list: RozChangeRow[]): Promise<{ ids: number[]; keys: string[]; failed: number }> {
    const ids: number[] = []
    const keys: string[] = []
    let failed = 0
    for (const c of list) {
      const out = await post("/api/site-watch/changes/seen", {
        siteId: c.siteId, category: c.category, field: c.field, severity: c.severity, key: c.key, upTo: c.lastSeen,
      })
      if (!out) {
        failed++
        continue
      }
      ids.push(...(out.ids ?? []))
      keys.push(rowKey(c))
    }
    setHidden((h) => new Set([...h, ...keys]))
    return { ids, keys, failed }
  }

  async function markSeen(c: RozChangeRow) {
    const k = rowKey(c)
    const index = visible.findIndex((r) => rowKey(r) === k)
    setBusy(k)
    try {
      const { ids, keys, failed } = await markRows([c])
      if (failed) {
        toast({ title: "Not marked seen", description: "Try again.", variant: "destructive" })
        return
      }
      if (open === k) setOpen(null)
      undoToast("Marked seen", `${siteNames[c.siteId] ?? c.site}. It comes back if it changes again.`, ids, keys)
      // Keep the keyboard on the list: the row that moves into this place.
      requestAnimationFrame(() => focusRow(index))
      router.refresh()
    } finally {
      setBusy(null)
    }
  }

  async function markGroup(g: ClientGroup) {
    setBusy(`group:${g.name}`)
    try {
      const { ids, keys, failed } = await markRows(g.rows)
      if (failed) toast({ title: `${failed} not marked seen`, description: "Try again.", variant: "destructive" })
      if (keys.length) undoToast(`Marked ${keys.length} seen`, `${g.name}. They come back if they change again.`, ids, keys)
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

  function onKey(e: React.KeyboardEvent<HTMLTableRowElement>, c: RozChangeRow) {
    if (e.target !== e.currentTarget) return
    const i = visible.findIndex((r) => rowKey(r) === rowKey(c))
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

  const allOpen = groups.length > 0 && groups.every((g) => expanded.has(g.name))

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
        <Select value={kind} onValueChange={(v) => setKind(v as ChangeKind | "all")}>
          <SelectTrigger className="h-9 w-[260px] bg-card" aria-label="Kind of change">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All kinds of change ({live.length})</SelectItem>
            {CHANGE_KINDS.map((k) => (
              <SelectItem key={k.id} value={k.id} disabled={!kindCounts[k.id]}>
                {k.label} ({kindCounts[k.id] ?? 0})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="w-[260px]">
          <Combobox
            options={clientOptions}
            value={client}
            onValueChange={setClient}
            preserveOrder
            searchPlaceholder="Type a client name"
            emptyText="No client with changes here."
            buttonClassName="h-9 bg-card"
          />
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="ml-auto"
          disabled={!groups.length}
          onClick={() => setExpanded(allOpen ? new Set() : new Set(groups.map((g) => g.name)))}
        >
          {allOpen ? "Collapse all" : "Expand all"}
        </Button>
      </div>
      <p className="border-b px-4 py-2 text-xs text-muted-foreground">
        {mode === "review"
          ? "Open a client to see its changes. Keyboard: ↑ ↓ move, Enter opens, S marks seen and moves on."
          : "Changes someone has marked seen. They come back to To review if they happen again."}
      </p>
      {groups.length === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-muted-foreground">
          {client !== "all" || kind !== "all"
            ? "Nothing matches that client or kind."
            : mode === "review"
              ? "Nothing to review. Roz found nothing new in this period."
              : "Nothing marked seen in this period."}
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10"><span className="sr-only">Open</span></TableHead>
              <TableHead className="w-24">Severity</TableHead>
              <TableHead>What changed</TableHead>
              <TableHead className="w-40">Where</TableHead>
              <TableHead className="w-40">Last seen</TableHead>
              <TableHead className="w-44 text-right"><span className="sr-only">Action</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {groups.map((g) => {
              const groupOpen = isOpenGroup(g.name)
              const per = ["critical", "high", "medium", "low"]
                .map((s) => [s, g.rows.filter((r) => r.severity === s).length] as const)
                .filter(([, n]) => n)
              return (
                <Fragment key={g.name}>
                  <TableRow className="cursor-pointer bg-muted/60 hover:bg-muted" onClick={() => toggleGroup(g.name)}>
                    <TableCell className="pr-0">
                      <button
                        type="button"
                        aria-expanded={groupOpen}
                        aria-label={`${groupOpen ? "Close" : "Open"} ${g.name}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-card"
                        onClick={(e) => {
                          e.stopPropagation()
                          toggleGroup(g.name)
                        }}
                      >
                        {groupOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                      </button>
                    </TableCell>
                    <TableCell colSpan={4}>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        <span className="font-semibold">{g.name}</span>
                        <span className="text-sm text-muted-foreground">
                          {g.rows.length} change{g.rows.length === 1 ? "" : "s"}
                        </span>
                        <span className="flex gap-1">
                          {per.map(([s, n]) => (
                            <StatusPill key={s} tone={TONE[s] ?? "neutral"} label={`${n} ${cap(s)}`} size="sm" />
                          ))}
                        </span>
                        {g.siteIds.map((id) => (strips[id] ? <Strip key={id} days={strips[id]!} name={g.name} /> : null))}
                      </div>
                    </TableCell>
                    <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                      {mode === "review" ? (
                        <Button type="button" size="sm" variant="outline" className="min-w-[7rem]" disabled={busy !== null} onClick={() => void markGroup(g)}>
                          Mark all seen
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                  {groupOpen
                    ? g.rows.map((c) => {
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
                              onKeyDown={(e) => onKey(e, c)}
                              onClick={() => setOpen(isOpen ? null : k)}
                              className="cursor-pointer align-top focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                              data-state={isOpen ? "selected" : undefined}
                            >
                              <TableCell className="pr-0">
                                <button
                                  type="button"
                                  aria-expanded={isOpen}
                                  aria-label={isOpen ? "Hide details" : "Show details"}
                                  className="ml-4 inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-muted"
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
                                <p className="font-medium">{words}</p>
                                <p className="text-xs text-muted-foreground">{CHANGE_KINDS.find((x) => x.id === changeKind(c.field))?.label}</p>
                              </TableCell>
                              <TableCell className="break-all">{where(c)}</TableCell>
                              <TableCell className="whitespace-nowrap">
                                <div>{seen.main}</div>
                                {seen.sub ? <div className="text-xs text-muted-foreground">{seen.sub}</div> : null}
                              </TableCell>
                              <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                                {mode === "review" ? (
                                  <Button type="button" size="sm" variant="outline" className="min-w-[7rem]" disabled={busy !== null} onClick={() => void markSeen(c)}>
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
                                <TableCell colSpan={6} className="bg-row-hover px-6 py-4">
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
                      })
                    : null}
                </Fragment>
              )
            })}
          </TableBody>
        </Table>
      )}
    </div>
  )
}
