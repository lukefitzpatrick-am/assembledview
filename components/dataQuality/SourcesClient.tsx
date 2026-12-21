"use client"

import Link from "next/link"
import { useEffect, useMemo, useRef, useState } from "react"
import { AlertTriangle, CheckCircle2, ChevronRight, CircleAlert, List, Tag, type LucideIcon } from "lucide-react"

import { DataQualityTabs } from "@/components/dataQuality/DataQualityTabs"
import { LinkNameDialog } from "@/components/dataQuality/LinkNameDialog"
import { RenameSheetSection } from "@/components/dataQuality/RenameSheetSection"
import { PageHeader } from "@/components/layout/PageHeader"
import { PageShell } from "@/components/layout/PageShell"
import { announce } from "@/components/ui/announcer"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states"
import { Textarea } from "@/components/ui/textarea"
import { useFieldErrors } from "@/hooks/use-field-errors"
import type { IgnoredName } from "@/lib/dataQuality/ignoredNames.server"
import {
  ARRIVAL_LABEL,
  SOURCES,
  dayCell,
  judgeSource,
  sourceKeyOf,
  type ArrivalState,
  type DayCell,
  type SourceArrivalRead,
  type SourceDef,
  type SourceKey,
} from "@/lib/dataQuality/sourceArrival"
import { addDaysISO, formatCivilDate } from "@/lib/dates/civil"
import { toMelbourneDateString, type MelbourneParts } from "@/lib/dates/melbourne"
import { formatMoney } from "@/lib/format/money"
import { formatDateShort } from "@/lib/format/date"
import { groupNames } from "@/lib/dataQuality/nameGroups"
import { isRenameSource } from "@/lib/dataQuality/renameSheets"
import type { UnmappedDeliveryRow } from "@/lib/pacing/admin/unmappedDelivery"
import type { StartedStillPlanned } from "@/lib/dataQuality/sources.server"
import { cn } from "@/lib/utils"
import { failureText, readApiError } from "@/lib/http/readApiError"

type Payload = {
  now: MelbourneParts
  sources: SourceArrivalRead[]
  unmatched: UnmappedDeliveryRow[]
  unmatchedError: boolean
  /** Q464: names marked "Not ours", live first, then restored ones as history. */
  ignored: IgnoredName[]
  /** Suggested plan or stem (lower case) → client name, for grouping the names. */
  clientNames?: Record<string, string>
  accountNames?: Record<string, string>
  /** Q563: published plans started but still Planned, so not paced. */
  startedPlanned?: StartedStillPlanned[]
}

type Filter = "all" | "missing" | "look" | "unmatched" | "fine"

type Row = {
  def: SourceDef
  read: SourceArrivalRead
  state: ArrivalState
  rowsYesterday: number
  matchedShare: number | null
  /** Rows on no plan line over the 14 days (counts uncoded Channel Factory file rows too). */
  unmatchedRows: number
  names: UnmappedDeliveryRow[]
}

const numberFmt = new Intl.NumberFormat("en-AU")
/** Q469: the match rate is not final until the source is in. */
const NOT_FINAL: ReadonlySet<ArrivalState> = new Set(["waiting", "missing", "late", "partial"])
const DAYS = 14

const STATE_FILTER: Record<ArrivalState, Exclude<Filter, "all" | "unmatched">> = {
  missing: "missing",
  late: "missing",
  partial: "look",
  no_rows: "look",
  on_time: "fine",
  quiet: "fine",
  waiting: "fine",
  not_expected: "fine",
}

/** Letter on the square so colour is never the only signal. */
const STATE_CELL: Record<ArrivalState, { cls: string; letter: string }> = {
  on_time: { cls: "bg-tone-action text-white", letter: "" },
  late: { cls: "bg-tone-attention text-tone-ink", letter: "L" },
  partial: { cls: "bg-tone-attention-bg text-tone-attention-fg ring-1 ring-tone-attention", letter: "P" },
  no_rows: { cls: "bg-tone-attention-bg text-tone-attention-fg ring-1 ring-tone-attention", letter: "0" },
  missing: { cls: "bg-tone-critical text-white", letter: "!" },
  waiting: { cls: "bg-tone-neutral-bg text-tone-neutral-fg", letter: "…" },
  quiet: { cls: "bg-tone-neutral-bg text-tone-neutral-fg", letter: "–" },
  not_expected: { cls: "bg-tone-neutral-bg text-tone-neutral-fg", letter: "" },
}

const DAY_CELL: Record<DayCell, { cls: string; letter: string; label: string }> = {
  delivered: { cls: "bg-tone-action", letter: "", label: "rows in" },
  partial: { cls: "bg-tone-attention-bg ring-1 ring-tone-attention text-tone-attention-fg", letter: "P", label: "fewer rows than usual" },
  none: { cls: "bg-tone-neutral-bg", letter: "", label: "no rows" },
}

function dayLabel(iso: string): string {
  return formatCivilDate(iso, { day: "numeric", month: "short" })
}

/** Month spans for the grid header, so the day numbers read with their month (Luke 15 Dec). */
function monthSpans(days: readonly string[]): { key: string; label: string; span: number }[] {
  const out: { key: string; label: string; span: number }[] = []
  for (const d of days) {
    const key = d.slice(0, 7)
    const last = out.at(-1)
    if (last?.key === key) last.span++
    else out.push({ key, label: formatCivilDate(d, { month: "long", year: "numeric" }), span: 1 })
  }
  return out
}

function buildRows(data: Payload): Row[] {
  return SOURCES.map((def) => {
    const read = data.sources.find((s) => s.key === def.key) ?? { key: def.key, days: [], syncedAt: null, liveLines: 0, lastFile: null }
    const judged = judgeSource(def, read, data.now)
    const rows = read.days.reduce((n, d) => n + d.rows, 0)
    const matched = read.days.reduce((n, d) => n + d.matchedRows, 0)
    return {
      def,
      read,
      state: judged.state,
      rowsYesterday: judged.rowsYesterday,
      matchedShare: rows > 0 ? matched / rows : null,
      unmatchedRows: rows - matched,
      names: data.unmatched.filter((u) => sourceKeyOf(u.channel, u.platformEntityId) === def.key),
    }
  })
}

function Counter({
  label, count, note, pressed, onClick, tone, icon: Icon,
}: {
  label: string; count: number; note: string; pressed: boolean; onClick: () => void
  tone?: "attention" | "critical"; icon: LucideIcon
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "min-h-11 rounded-card border bg-card p-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        pressed ? "border-foreground ring-1 ring-foreground" : "border-border",
      )}
    >
      <span className={cn("flex items-center gap-1 text-xs font-medium", tone === "attention" && "text-tone-attention-fg", tone === "critical" && "text-tone-critical-fg")}>
        <Icon aria-hidden className="h-3.5 w-3.5" />
        {label}
      </span>
      <span className="block text-2xl font-semibold tabular-nums">{count}</span>
      <span className="block text-xs text-muted-foreground">{note}</span>
    </button>
  )
}

export function SourcesClient() {
  const [data, setData] = useState<Payload | null>(null)
  const [error, setError] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [filter, setFilter] = useState<Filter>("all")
  const [chosen, setChosen] = useState<SourceKey | null>(null)
  const panelRef = useRef<HTMLElement>(null)
  const [ignoring, setIgnoring] = useState<UnmappedDeliveryRow | null>(null)
  const [linking, setLinking] = useState<UnmappedDeliveryRow | null>(null)
  const [renameKey, setRenameKey] = useState(0)
  const [reason, setReason] = useState("")
  const [busy, setBusy] = useState(false)
  const reasonErrors = useFieldErrors({ reason: "Reason" })

  useEffect(() => {
    let live = true
    setError(false)
    fetch("/api/data-quality/sources", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((json: Payload) => live && setData(json))
      .catch(() => live && setError(true))
    return () => {
      live = false
    }
  }, [reloadKey])

  const rows = useMemo(() => (data ? buildRows(data) : []), [data])
  const days = useMemo(
    () => (data ? Array.from({ length: DAYS }, (_, i) => addDaysISO(data.now.ymd, i - DAYS)) : []),
    [data],
  )
  const shown = rows.filter((r) =>
    filter === "all" ? true : filter === "unmatched" ? r.unmatchedRows > 0 : STATE_FILTER[r.state] === filter,
  )
  const count = (f: Filter) => rows.filter((r) => (f === "unmatched" ? r.unmatchedRows > 0 : STATE_FILTER[r.state] === f)).length
  const picked = rows.find((r) => r.def.key === chosen) ?? null

  useEffect(() => {
    if (picked) panelRef.current?.focus()
  }, [picked])

  function pick(f: Filter) {
    const next = filter === f ? "all" : f
    setFilter(next)
    announce(next === "all" ? "Showing all sources" : `Showing ${rows.filter((r) => next === "unmatched" ? r.unmatchedRows > 0 : STATE_FILTER[r.state] === next).length} sources`)
  }

  const yesterday = data ? addDaysISO(data.now.ymd, -1) : ""
  const missingNames = rows.filter((r) => r.state === "missing" || r.state === "late").map((r) => r.def.label)

  const nameOf = (n: { name: string | null; platformEntityId: string }) => n.name || n.platformEntityId

  const openIgnore = (n: UnmappedDeliveryRow) => {
    setReason("")
    reasonErrors.clear("reason")
    setIgnoring(n)
  }

  const saveIgnore = async () => {
    if (!ignoring) return
    const text = reason.trim()
    if (!reasonErrors.check({ reason: text ? undefined : "Say why this name is not ours" })) return
    setBusy(true)
    try {
      const res = await fetch("/api/data-quality/ignored", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ channel: ignoring.channel, platformEntityId: ignoring.platformEntityId, name: ignoring.name || null, reason: text }),
      })
      if (!res.ok) throw new Error(failureText(await readApiError(res, "This couldn't load. Try again.")))
      const { ignored } = (await res.json()) as { ignored: IgnoredName | null }
      const same = (u: UnmappedDeliveryRow) => u.channel === ignoring.channel && u.platformEntityId === ignoring.platformEntityId
      setData((prev) => prev && { ...prev, unmatched: prev.unmatched.filter((u) => !same(u)), ignored: ignored ? [ignored, ...prev.ignored] : prev.ignored })
      announce(`Ignored ${nameOf(ignoring)}.`)
      setIgnoring(null)
    } catch {
      announce(`Could not ignore ${nameOf(ignoring)}. Try again.`, "assertive")
    } finally {
      setBusy(false)
    }
  }

  const linked = (n: UnmappedDeliveryRow, lineItemId: string) => {
    const same = (u: UnmappedDeliveryRow) => u.channel === n.channel && u.platformEntityId === n.platformEntityId
    setData((prev) => prev && { ...prev, unmatched: prev.unmatched.filter((u) => !same(u)) })
    // A linked name now shows in the rename sheet until its platform name carries the id.
    setRenameKey((k) => k + 1)
    announce(`Linked ${nameOf(n)} to ${lineItemId}.`)
    setLinking(null)
  }

  const restore = async (item: IgnoredName) => {
    setBusy(true)
    try {
      const res = await fetch(`/api/data-quality/ignored?id=${item.id}`, { method: "DELETE" })
      // 404: someone already restored it.
      if (!res.ok && res.status !== 404) throw new Error(failureText(await readApiError(res, "This couldn't load. Try again.")))
      setData((prev) => prev && { ...prev, ignored: prev.ignored.map((i) => (i.id === item.id ? { ...i, restoredAt: new Date().toISOString(), restoredBy: "you" } : i)) })
      announce(`Restored ${nameOf(item)}. It shows again when the page next loads.`)
    } catch {
      announce(`Could not restore ${nameOf(item)}. Try again.`, "assertive")
    } finally {
      setBusy(false)
    }
  }

  return (
    <PageShell>
      <PageHeader
        title="Data quality"
        lede={
          data
            ? `Incoming delivery by source for ${dayLabel(yesterday)}. Checked at ${String(data.now.hour).padStart(2, "0")}:${String(data.now.minute).padStart(2, "0")}.`
            : "Incoming delivery by source."
        }
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <DataQualityTabs current="/data-quality/sources" />
        <Link href="/data-quality/relabel?tab=log" className="text-sm font-medium underline underline-offset-2">
          Past relabels and undo
        </Link>
      </div>

      {error ? (
        <ErrorState title="Couldn't read the sources from Snowflake" onRetry={() => setReloadKey((k) => k + 1)} />
      ) : !data ? (
        <LoadingState rows={8} />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" role="group" aria-label="Filter sources">
            <Counter icon={List} label="All sources" count={rows.length} note="delivery sources" pressed={filter === "all"} onClick={() => pick("all")} />
            <Counter icon={CircleAlert} tone="critical" label="Missing or late" count={count("missing")} note={missingNames.join(", ") || "none"} pressed={filter === "missing"} onClick={() => pick("missing")} />
            <Counter icon={AlertTriangle} tone="attention" label="Partial or no delivery" count={count("look")} note="synced, fewer rows than usual" pressed={filter === "look"} onClick={() => pick("look")} />
            <Counter icon={Tag} tone="attention" label="Unmatched" count={count("unmatched")} note="sources with rows on no plan line" pressed={filter === "unmatched"} onClick={() => pick("unmatched")} />
            <Counter icon={CheckCircle2} label="All fine" count={count("fine")} note="on time, quiet or not due" pressed={filter === "fine"} onClick={() => pick("fine")} />
          </div>

          <div className="overflow-x-auto rounded-card border border-border bg-card">
            <table className="w-full min-w-[1100px] text-sm">
              <caption className="sr-only">{`Delivery by source, last ${DAYS} days, today's state and match rate`}</caption>
              <thead className="text-xs uppercase text-muted-foreground">
                <tr>
                  <th scope="col" rowSpan={2} className="border-b border-border px-3 py-2 text-left align-bottom font-medium">Source</th>
                  {monthSpans(days).map((m, i) => (
                    <th key={m.key} scope="col" colSpan={m.span} className={cn("px-1 pt-2 text-left font-semibold normal-case text-foreground", i > 0 && "border-l border-border")}>
                      {m.label}
                    </th>
                  ))}
                  <th scope="col" rowSpan={2} className="border-b border-border px-3 py-2 text-left align-bottom font-medium">Today</th>
                  <th scope="col" rowSpan={2} className="border-b border-border px-3 py-2 text-left align-bottom font-medium">Matched</th>
                  <th scope="col" rowSpan={2} className="border-b border-border px-3 py-2 text-right align-bottom font-medium">Unmatched</th>
                </tr>
                <tr className="border-b border-border">
                  {days.map((d) => (
                    <th
                      key={d}
                      scope="col"
                      className={cn("w-8 px-0.5 pb-2 text-center font-medium normal-case", d.endsWith("-01") && "border-l border-border", d === yesterday && "text-foreground")}
                    >
                      <abbr title={dayLabel(d)} className="block no-underline">
                        <span className="block text-[10px]">{formatCivilDate(d, { weekday: "narrow" })}</span>
                        <span className={cn("block", d === yesterday && "rounded bg-tone-ink px-0.5 text-tone-ink-fg")}>{Number(d.slice(8))}</span>
                      </abbr>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const cells = new Map(r.read.days.map((d) => [d.date, d]))
                  const avg = r.read.days.length ? r.read.days.reduce((n, d) => n + d.rows, 0) / DAYS : 0
                  const today = STATE_CELL[r.state]
                  return (
                    <tr key={r.def.key} className={cn("border-b border-border last:border-0", chosen === r.def.key && "bg-muted/40")}>
                      <th scope="row" className="px-3 py-2 text-left font-normal">
                        <button
                          type="button"
                          onClick={() => setChosen(r.def.key)}
                          aria-expanded={chosen === r.def.key}
                          className="flex items-center gap-2 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span aria-hidden className="inline-flex h-7 w-7 items-center justify-center rounded bg-tone-ink text-[11px] font-semibold text-tone-ink-fg">{r.def.short}</span>
                          <span>
                            <span className="block font-medium underline-offset-2 hover:underline">{r.def.label}</span>
                            <span className="block text-xs text-muted-foreground">{r.def.via}</span>
                          </span>
                        </button>
                      </th>
                      {days.map((d) => {
                        if (d === yesterday) {
                          return (
                            <td key={d} className="px-0.5 py-2 text-center">
                              <span className={cn("inline-flex h-6 w-6 items-center justify-center rounded text-[11px] font-bold", today.cls)} title={ARRIVAL_LABEL[r.state]}>
                                {today.letter}
                                <span className="sr-only">{`${dayLabel(d)}: ${ARRIVAL_LABEL[r.state]}`}</span>
                              </span>
                            </td>
                          )
                        }
                        const c = DAY_CELL[dayCell(cells.get(d)?.rows ?? 0, avg)]
                        return (
                          <td key={d} className={cn("px-0.5 py-2 text-center", d.endsWith("-01") && "border-l border-border")}>
                            <span className={cn("inline-flex h-6 w-6 items-center justify-center rounded text-[11px] font-bold", c.cls)} title={`${dayLabel(d)}: ${c.label}`}>
                              {c.letter}
                              <span className="sr-only">{`${dayLabel(d)}: ${c.label}`}</span>
                            </span>
                          </td>
                        )
                      })}
                      <td className="px-3 py-2">
                        <span className={cn("block font-medium", r.state === "missing" && "text-tone-critical-fg", (r.state === "late" || r.state === "partial" || r.state === "no_rows") && "text-tone-attention-fg")}>
                          {ARRIVAL_LABEL[r.state]}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {r.read.syncedAt ? `Synced ${r.read.syncedAt.slice(0, 10) === data.now.ymd ? r.read.syncedAt.slice(11) : dayLabel(r.read.syncedAt.slice(0, 10))}` : "No sync seen"}
                          {` · ${r.read.liveLines} live line${r.read.liveLines === 1 ? "" : "s"}`}
                        </span>
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {r.matchedShare == null ? <span className="text-muted-foreground">no rows</span> : `${(r.matchedShare * 100).toFixed(1)}%`}
                        {NOT_FINAL.has(r.state) ? <span className="block text-xs text-muted-foreground">not final</span> : null}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {r.names.length > 0 ? `${r.names.length} name${r.names.length === 1 ? "" : "s"}` : r.unmatchedRows > 0 ? `${numberFmt.format(r.unmatchedRows)} rows` : "0"}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <p className="flex flex-wrap gap-4 border-t border-border px-3 py-2 text-xs text-muted-foreground">
              <span>Past days: dark green rows in, P fewer than usual, sand no rows.</span>
              <span>Yesterday (dark date): ! missing, L late, P partial, 0 synced with no delivery, – synced with nothing running, … not due yet.</span>
            </p>
          </div>

          {picked ? <SourcePanel row={picked} clientNames={data.clientNames ?? {}} accountNames={data.accountNames ?? {}} unmatchedError={data.unmatchedError} panelRef={panelRef} onIgnore={openIgnore} onLink={setLinking} renameKey={renameKey} /> : null}

          {data.startedPlanned?.length ? <StartedPlannedList items={data.startedPlanned} /> : null}

          {data.ignored?.length ? <IgnoredList items={data.ignored} busy={busy} onRestore={(i) => void restore(i)} /> : null}
        </>
      )}

      <LinkNameDialog name={linking} onClose={() => setLinking(null)} onLinked={linked} />

      <Dialog open={ignoring != null} onOpenChange={(open) => (open ? null : setIgnoring(null))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Not ours, ignore</DialogTitle>
            <DialogDescription>
              {ignoring ? `${nameOf(ignoring)} (${ignoring.channel}). ` : ""}It is hidden here and from the Data quality queue until someone restores it.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void saveIgnore()
            }}
            noValidate
            className="space-y-2"
          >
            <Label htmlFor={reasonErrors.control("reason").id}>Reason</Label>
            <Textarea
              {...reasonErrors.control("reason")}
              value={reason}
              maxLength={1000}
              onChange={(e) => {
                reasonErrors.clear("reason")
                setReason(e.target.value)
              }}
            />
            {reasonErrors.message("reason")}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setIgnoring(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="action" disabled={busy}>
                Ignore
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </PageShell>
  )
}

function SourcePanel({
  row, clientNames, accountNames, unmatchedError, panelRef, onIgnore, onLink, renameKey,
}: {
  row: Row; clientNames: Record<string, string>; accountNames: Record<string, string>; unmatchedError: boolean; panelRef: React.RefObject<HTMLElement | null>
  onIgnore: (n: UnmappedDeliveryRow) => void; onLink: (n: UnmappedDeliveryRow) => void; renameKey: number
}) {
  const groups = groupNames(row.names, clientNames, accountNames)
  const settling = NOT_FINAL.has(row.state)
  const uncoded = row.def.key === "channel_factory" ? row.unmatchedRows : 0
  return (
    <section ref={panelRef} tabIndex={-1} aria-labelledby="dq-source-panel" className="space-y-3 rounded-card border border-border bg-card p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <h2 id="dq-source-panel" className="text-base font-semibold">
        {row.def.label}: {row.names.length} unmatched name{row.names.length === 1 ? "" : "s"}
      </h2>
      <p className="text-sm text-muted-foreground">
        {ARRIVAL_LABEL[row.state]}.{" "}
        {row.read.lastFile ? `Newest file ${row.read.lastFile.name} (${row.read.lastFile.status}). ` : ""}
        {row.rowsYesterday} rows for yesterday, {row.read.liveLines} plan line{row.read.liveLines === 1 ? "" : "s"} live.
      </p>
      {settling ? (
        <p role="note" className="rounded-input bg-tone-attention-bg px-3 py-2 text-sm text-tone-attention-fg">
          Today&apos;s data from this source has not fully landed. Relabel after it arrives, so later rows are not missed.
        </p>
      ) : null}
      {uncoded > 0 && row.names.length === 0 ? (
        <p role="note" className="text-sm text-muted-foreground">
          {numberFmt.format(uncoded)} file rows carry no plan line code. They can be relabelled once the partner view change in this release is run in Snowflake.
        </p>
      ) : null}
      {unmatchedError ? <ErrorState title="Couldn't read the unmatched names" /> : null}
      {row.names.length === 0 && !unmatchedError ? (
        <EmptyState title="Every name from this source matches a plan line" />
      ) : (
        <div className="space-y-2">
          {groups.map((g) => (
            // Collapsed when there is more than one group, so the list scans by client (Luke 15 Dec).
            <details key={g.label} open={groups.length === 1} className="group rounded-input border border-border">
              <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <ChevronRight aria-hidden className="h-4 w-4 transition-transform group-open:rotate-90" />
                <span className="font-medium">{g.label}</span>
                <span className="text-sm text-muted-foreground">
                  {g.names.length} name{g.names.length === 1 ? "" : "s"} · {numberFmt.format(g.impressions)} imps{g.spend ? ` · ${formatMoney(g.spend)}` : ""}
                </span>
              </summary>
              <ul className="divide-y divide-border border-t border-border px-3">
                {g.names.map((n) => (
                  <li key={`${n.channel}|${n.platformEntityId}`} className="grid gap-3 py-3 md:grid-cols-[1fr_auto_1fr_auto_auto] md:items-center">
                    <div>
                      <p className="text-xs font-medium uppercase text-muted-foreground">What arrived</p>
                      <p className="break-all font-mono text-sm">{n.name || n.platformEntityId}</p>
                      <p className="text-xs text-muted-foreground">
                        {n.campaignName} · {n.firstDate} to {n.lastDate} · {numberFmt.format(n.impressions)} imps
                        {n.spend ? ` · ${formatMoney(n.spend)}` : ""}
                      </p>
                    </div>
                    <span aria-hidden className="hidden text-muted-foreground md:block">→</span>
                    <div>
                      <p className="text-xs font-medium uppercase text-muted-foreground">Plan line</p>
                      <p className="font-mono text-sm">{n.suggestion.lineItemId ?? n.suggestion.mba ?? "No suggestion"}</p>
                      <p className="text-xs text-muted-foreground">{n.suggestion.action}</p>
                    </div>
                    <Button type="button" variant="action" className="min-h-10" onClick={() => onLink(n)}>
                      Link to plan line<span className="sr-only">{` ${n.name || n.platformEntityId}`}</span>
                    </Button>
                    <Button type="button" variant="outline" className="min-h-10" onClick={() => onIgnore(n)}>
                      Not ours, ignore<span className="sr-only">{` ${n.name || n.platformEntityId}`}</span>
                    </Button>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      )}
      {isRenameSource(row.def.key) ? <RenameSheetSection source={row.def.key} reloadKey={renameKey} /> : null}
    </section>
  )
}

/** Q563: started but still Planned, so no pacing, spend or delivery. Read only: the fix is on the plan. */
function StartedPlannedList({ items }: { items: StartedStillPlanned[] }) {
  return (
    <section aria-labelledby="dq-started-planned" className="space-y-2 rounded-card border border-border bg-card p-4">
      <h2 id="dq-started-planned" className="text-base font-semibold">Started but still Planned</h2>
      <p className="text-sm text-muted-foreground">
        These published plans have started but are still marked Planned, so they get no pacing, spend or delivery. If one is running, set it to Booked or Approved and publish.
      </p>
      <ul className="divide-y divide-border">
        {items.map((p) => (
          <li key={p.mbaNumber} className="flex flex-wrap items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="text-sm font-medium">{[p.clientName, p.campaignName].filter(Boolean).join(" · ") || p.mbaNumber}</p>
              <p className="text-xs text-muted-foreground">
                {p.mbaNumber} · started {formatDateShort(p.startDate)}
              </p>
            </div>
            <Link href={`/mediaplans/mba/${encodeURIComponent(p.mbaNumber)}/edit`} className="text-sm font-medium underline underline-offset-2">
              Open the plan<span className="sr-only">{` ${p.mbaNumber}`}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Q464: ignored names with Restore, then restored ones as history. */
function IgnoredList({ items, busy, onRestore }: { items: IgnoredName[]; busy: boolean; onRestore: (i: IgnoredName) => void }) {
  // Stamps come back in the database zone (UTC); show the Melbourne day.
  const day = (stamp: string) => {
    const at = new Date(stamp.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00"))
    return Number.isNaN(at.getTime()) ? stamp.slice(0, 10) : toMelbourneDateString(at)
  }
  return (
    <section aria-labelledby="dq-ignored" className="space-y-2 rounded-card border border-border bg-card p-4">
      <h2 id="dq-ignored" className="text-base font-semibold">Ignored names</h2>
      <ul className="divide-y divide-border">
        {items.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="break-all font-mono text-sm">{i.name || i.platformEntityId}</p>
              <p className="text-xs text-muted-foreground">
                {i.channel} · {i.reason} · ignored by {i.ignoredBy} on {day(i.ignoredAt)}
                {i.restoredAt ? ` · restored by ${i.restoredBy ?? "someone"} on ${day(i.restoredAt)}` : ""}
              </p>
            </div>
            {i.restoredAt ? null : (
              <Button type="button" variant="outline" className="min-h-10" disabled={busy} onClick={() => onRestore(i)}>
                Restore<span className="sr-only">{` ${i.name || i.platformEntityId}`}</span>
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
