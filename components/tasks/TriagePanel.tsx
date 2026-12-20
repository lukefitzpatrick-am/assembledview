"use client"

/**
 * Triage tab (Codex roadmap phase 1, P1-5, switch codex_triage): open meeting
 * actions grouped by person and meeting. Select by hand or every task with no
 * activity for N days (the count shows before selecting), then close,
 * reassign or set a suggested MBA. Every change asks to confirm with its
 * count and goes through the bulk route in batches of 200. A suggestion is
 * only applied when someone presses it. `TriageView` draws; `TriagePanel`
 * loads and saves. Lazy-loaded by the Tasks page.
 */
import { useCallback, useEffect, useMemo, useState } from "react"
import { ChevronDown, ChevronRight, ClipboardList } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useToast } from "@/components/ui/use-toast"
import {
  TRIAGE_STALE_DAYS_DEFAULT,
  bulkBatches,
  parseStaleDays,
  staleIds,
  type TriageGroup,
  type TriageMeeting,
  type TriagePlan,
  type TriageTask,
} from "@/lib/codex/triage"
import { BUSINESS_TZ } from "@/lib/dates/melbourne"

export type TriageData = { groups: TriageGroup[]; total: number; truncated: boolean }
export type TriagePerson = { email: string; name: string }

/** A change waiting for the person to confirm. */
export type TriagePending =
  | { kind: "close"; ids: number[] }
  | { kind: "reassign"; ids: number[]; person: TriagePerson }
  | { kind: "mba"; ids: number[]; plan: TriagePlan }

function dayLabel(iso: string | null): string {
  if (!iso) return "No date"
  const d = new Date(iso)
  return Number.isNaN(d.getTime())
    ? "No date"
    : d.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: BUSINESS_TZ })
}

function ageDays(iso: string, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - Date.parse(iso)) / 86_400_000))
}

function pendingText(p: TriagePending): string {
  const n = `${p.ids.length} task${p.ids.length === 1 ? "" : "s"}`
  if (p.kind === "close") return `Close ${n}?`
  if (p.kind === "reassign") return `Reassign ${n} to ${p.person.name}?`
  return `Set MBA ${p.plan.mba_number} on ${n}?`
}

function allTasks(groups: readonly TriageGroup[]): TriageTask[] {
  return groups.flatMap((g) => g.meetings.flatMap((m) => m.tasks))
}

export type TriageViewProps = {
  data: TriageData
  people: readonly TriagePerson[]
  now: Date
  busy?: boolean
  selected: ReadonlySet<number>
  onSelect: (ids: readonly number[], on: boolean) => void
  onClear: () => void
  pending: TriagePending | null
  onPropose: (p: TriagePending) => void
  onConfirm: () => void
  onCancel: () => void
}

export function TriageView({
  data,
  people,
  now,
  busy,
  selected,
  onSelect,
  onClear,
  pending,
  onPropose,
  onConfirm,
  onCancel,
}: TriageViewProps) {
  const [daysText, setDaysText] = useState(String(TRIAGE_STALE_DAYS_DEFAULT))
  const [reassignTo, setReassignTo] = useState("")
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set())
  const days = parseStaleDays(daysText)
  const tasks = useMemo(() => allTasks(data.groups), [data.groups])
  const stale = useMemo(() => staleIds(tasks, days, now), [tasks, days, now])
  const ids = [...selected]
  const person = people.find((p) => p.email === reassignTo)

  const toggleOpen = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  if (data.total === 0) {
    return <p className="text-sm text-muted-foreground">No open meeting actions. Nothing to triage.</p>
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label htmlFor="triage-days" className="text-xs">
            No activity for (days)
          </Label>
          <Input
            id="triage-days"
            className="h-9 w-24"
            inputMode="numeric"
            value={daysText}
            onChange={(e) => setDaysText(e.target.value)}
          />
        </div>
        <Button type="button" size="sm" variant="outline" className="h-9" disabled={busy || stale.length === 0} onClick={() => onSelect(stale, true)}>
          Select {stale.length} older than {days} days
        </Button>
        {selected.size > 0 ? (
          <Button type="button" size="sm" variant="ghost" className="h-9" onClick={onClear}>
            Clear selection
          </Button>
        ) : null}
      </div>

      {selected.size > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-card border border-border bg-muted/40 p-3" role="group" aria-label="Selected tasks">
          <span className="text-sm font-medium">{selected.size} selected</span>
          <Button type="button" size="sm" variant="outline" disabled={busy || !!pending} onClick={() => onPropose({ kind: "close", ids })}>
            Close
          </Button>
          <Select value={reassignTo} onValueChange={setReassignTo}>
            <SelectTrigger className="h-8 w-48" aria-label="Reassign to">
              <SelectValue placeholder="Reassign to…" />
            </SelectTrigger>
            <SelectContent>
              {people.map((p) => (
                <SelectItem key={p.email} value={p.email}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy || !!pending || !person}
            onClick={() => person && onPropose({ kind: "reassign", ids, person })}
          >
            Reassign
          </Button>
        </div>
      ) : null}

      {pending ? (
        <div className="flex flex-wrap items-center gap-2 rounded-card border border-primary/40 bg-primary/5 p-3" role="alert">
          <span className="text-sm font-medium">{pendingText(pending)}</span>
          <Button type="button" size="sm" disabled={busy} onClick={onConfirm}>
            Confirm
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
        </div>
      ) : null}

      {data.truncated ? (
        <p className="text-xs text-muted-foreground">Showing the oldest {data.total}. Triage these and refresh for the rest.</p>
      ) : null}

      <ul className="space-y-2">
        {data.groups.map((g) => {
          const key = g.assignee_email ?? "unassigned"
          const groupIds = g.meetings.flatMap((m) => m.tasks.map((t) => t.id))
          const all = groupIds.every((id) => selected.has(id))
          const isOpen = open.has(key)
          return (
            <li key={key} className="rounded-card border border-border bg-card shadow-e0">
              <div className="flex items-center gap-2 p-3">
                <Checkbox
                  checked={all}
                  onCheckedChange={(v) => onSelect(groupIds, v === true)}
                  aria-label={`Select all for ${g.assignee_name ?? g.assignee_email ?? "Unassigned"}`}
                />
                <button
                  type="button"
                  className="inline-flex min-w-0 flex-1 items-center gap-1.5 text-left text-sm font-semibold"
                  aria-expanded={isOpen}
                  onClick={() => toggleOpen(key)}
                >
                  {isOpen ? <ChevronDown className="h-4 w-4 shrink-0" aria-hidden /> : <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />}
                  <span className="truncate">{g.assignee_name ?? g.assignee_email ?? "Unassigned"}</span>
                  <span className="num text-xs font-normal text-muted-foreground">
                    {g.count} in {g.meetings.length} meeting{g.meetings.length === 1 ? "" : "s"}
                  </span>
                </button>
              </div>
              {isOpen ? (
                <div className="space-y-3 border-t border-border p-3">
                  {g.meetings.map((m) => (
                    <TriageMeetingBlock
                      key={m.note_id ?? "none"}
                      meeting={m}
                      now={now}
                      busy={busy || !!pending}
                      selected={selected}
                      onSelect={onSelect}
                      onSetMba={(plan) => onPropose({ kind: "mba", ids: m.tasks.map((t) => t.id), plan })}
                    />
                  ))}
                </div>
              ) : null}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function TriageMeetingBlock({
  meeting,
  now,
  busy,
  selected,
  onSelect,
  onSetMba,
}: {
  meeting: TriageMeeting
  now: Date
  busy?: boolean
  selected: ReadonlySet<number>
  onSelect: (ids: readonly number[], on: boolean) => void
  onSetMba: (plan: TriagePlan) => void
}) {
  const ids = meeting.tasks.map((t) => t.id)
  return (
    <section className="space-y-1.5" aria-label={meeting.title ?? "Meeting"}>
      <div className="flex flex-wrap items-center gap-2">
        <Checkbox
          checked={ids.every((id) => selected.has(id))}
          onCheckedChange={(v) => onSelect(ids, v === true)}
          aria-label={`Select all from ${meeting.title ?? "this meeting"}`}
        />
        <span className="text-sm font-medium">{meeting.title ?? "No meeting"}</span>
        <span className="text-xs text-muted-foreground">{dayLabel(meeting.meeting_date)}</span>
        {meeting.suggested.length > 0 ? (
          <span className="inline-flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
            Suggested MBA:
            {meeting.suggested.map((p) => (
              <Button
                key={p.mba_number}
                type="button"
                size="sm"
                variant="outline"
                className="h-6 px-2 text-xs"
                disabled={busy}
                title={`Set ${p.mba_number} on this meeting's ${ids.length} task${ids.length === 1 ? "" : "s"}`}
                onClick={() => onSetMba(p)}
              >
                {p.mba_number}
                {p.campaign_name ? ` · ${p.campaign_name}` : ""}
              </Button>
            ))}
          </span>
        ) : null}
      </div>
      <ul className="space-y-1 pl-6">
        {meeting.tasks.map((t) => (
          <li key={t.id} className="flex min-w-0 items-center gap-2 text-sm">
            <Checkbox checked={selected.has(t.id)} onCheckedChange={(v) => onSelect([t.id], v === true)} aria-label={`Select ${t.title}`} />
            <a href={`/tasks/${t.id}`} className="min-w-0 truncate underline-offset-4 hover:underline">
              {t.title}
            </a>
            {t.mba_number ? <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{t.mba_number}</span> : null}
            <span className="num ml-auto shrink-0 text-xs text-muted-foreground">{ageDays(t.last_activity_at, now)}d</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

type LoadState = { kind: "loading" } | { kind: "ready"; data: TriageData } | { kind: "error"; message: string }

function TriagePanel({
  active,
  people,
  onChanged,
}: {
  active: boolean
  people: readonly TriagePerson[]
  onChanged?: () => void
}) {
  const { toast } = useToast()
  const [state, setState] = useState<LoadState>({ kind: "loading" })
  const [selected, setSelected] = useState<ReadonlySet<number>>(() => new Set())
  const [pending, setPending] = useState<TriagePending | null>(null)
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(() => new Date())

  const load = useCallback(async () => {
    setState({ kind: "loading" })
    try {
      const res = await fetch("/api/codex/triage", { cache: "no-store" })
      if (!res.ok) {
        setState({ kind: "error", message: `Triage did not load (${res.status}).` })
        return
      }
      const data = (await res.json()) as TriageData
      const listed = new Set(allTasks(data.groups).map((t) => t.id))
      // Keep only selected tasks still listed (a closed or reassigned one is never acted on again unseen).
      setSelected((prev) => new Set([...prev].filter((id) => listed.has(id))))
      setNow(new Date())
      setState({ kind: "ready", data })
    } catch {
      setState({ kind: "error", message: "Could not reach the server." })
    }
  }, [])

  useEffect(() => {
    if (active) void load()
  }, [active, load])

  const onSelect = useCallback((ids: readonly number[], on: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev)
      for (const id of ids) {
        if (on) next.add(id)
        else next.delete(id)
      }
      return next
    })
  }, [])

  const confirm = useCallback(async () => {
    if (!pending) return
    const patch =
      pending.kind === "close"
        ? { status: "done" }
        : pending.kind === "reassign"
          ? { assignee_email: pending.person.email, assignee_name: pending.person.name }
          : { mba_number: pending.plan.mba_number }
    setBusy(true)
    let done = 0
    try {
      for (const batch of bulkBatches(pending.ids)) {
        const res = await fetch("/api/codex/tasks/bulk", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: batch, patch }),
        })
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { message?: string } | null
          toast({
            title: done ? `${done} changed, then it stopped` : "Nothing changed",
            description: body?.message || "Try again.",
            variant: "destructive",
          })
          return
        }
        done += batch.length
      }
      toast({ title: `${done} task${done === 1 ? "" : "s"} updated` })
      setSelected(new Set())
    } catch {
      toast({ title: done ? `${done} changed, then it stopped` : "Nothing changed", description: "Could not reach the server.", variant: "destructive" })
    } finally {
      setBusy(false)
      setPending(null)
      if (done) {
        onChanged?.()
        void load()
      }
    }
  }, [pending, toast, onChanged, load])

  return (
    <div className="space-y-3 rounded-card border border-border bg-surface-panel p-4 shadow-e0">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="inline-flex items-center gap-2 text-sm font-semibold">
            <ClipboardList className="h-4 w-4" aria-hidden />
            Triage meeting actions
            {state.kind === "ready" ? <span className="num text-xs font-normal text-muted-foreground">{state.data.total}</span> : null}
          </h2>
          <p className="text-xs text-muted-foreground">Open tasks from meetings, by person and meeting. Only tasks you can see are listed.</p>
        </div>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void load()}>
          Refresh
        </Button>
      </div>
      {state.kind === "loading" ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
      {state.kind === "error" ? <p className="text-sm text-destructive">{state.message}</p> : null}
      {state.kind === "ready" ? (
        <TriageView
          data={state.data}
          people={people}
          now={now}
          busy={busy}
          selected={selected}
          onSelect={onSelect}
          onClear={() => setSelected(new Set())}
          pending={pending}
          onPropose={setPending}
          onConfirm={() => void confirm()}
          onCancel={() => setPending(null)}
        />
      ) : null}
    </div>
  )
}

export default TriagePanel
