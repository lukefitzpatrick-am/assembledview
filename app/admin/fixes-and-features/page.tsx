"use client"

/**
 * Admin > Fixes and features (Luke, Q595-609, option 3). Tracking rows: what
 * Patch is fixing and what features are coming, each on a six-step track.
 * A Claude run writes the items at about 9:15am and 5:15pm on weekdays;
 * admins can hide or reword an item until its step changes. Admins only.
 */
import { useSearchParams } from "next/navigation"
import { Suspense, useCallback, useEffect, useMemo, useState } from "react"

import { AdminGuard } from "@/components/guards/AdminGuard"
import { PageHeader } from "@/components/layout/PageHeader"
import { PageShell } from "@/components/layout/PageShell"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { StatusPill } from "@/components/ui/status-pill"
import { ErrorState, LoadingState } from "@/components/ui/states"
import { useToast } from "@/components/ui/use-toast"
import { useAuthContext } from "@/contexts/AuthContext"
import { BUSINESS_TZ, getMelbourneTodayISO, melbourneParts } from "@/lib/dates/melbourne"
import { formatDateShort } from "@/lib/format/date"
import { isDone, LIVE_STEP, STEP_LABELS } from "@/lib/workStatus/items"

type Item = {
  key: string
  kind: "fix" | "feature" | "improvement"
  title: string
  summary: string | null
  area: string | null
  step: number
  waitingOn: string | null
  onHold: boolean
  raisedBy: string | null
  raisedByEmails: string[]
  raisedOn: string | null
  nextStep: string | null
  clients: string | null
  history: Array<{ on: string; text: string }>
  changedAt: string
  liveOn: string | null
  hidden: boolean
  titleOverride: string | null
  nextStepOverride: string | null
}

type Payload = { ready: boolean; items: Item[]; lastRun: { ranAt: string; itemCount: number } | null }

const FILTERS = [
  { id: "open", label: "Everything open" },
  { id: "fix", label: "Fixes" },
  { id: "feature", label: "New features" },
  { id: "mine", label: "Raised by me" },
  { id: "waiting", label: "Waiting on someone" },
  { id: "live", label: "Live lately" },
  { id: "done", label: "Done" },
  { id: "hidden", label: "Hidden" },
] as const
type FilterId = (typeof FILTERS)[number]["id"]

const KIND_LABEL = { fix: "Fix", feature: "New feature", improvement: "Improvement" } as const

const WHEN = new Intl.DateTimeFormat("en-AU", { timeZone: BUSINESS_TZ, weekday: "short", hour: "numeric", minute: "2-digit" })

/** The run's next slot: 9:15am or 5:15pm Sydney on a weekday (Q599). Sydney and Melbourne share a clock. */
function nextRunText(now: Date): string {
  const { hour, minute, weekday } = melbourneParts(now)
  const minutes = hour * 60 + minute
  const workday = weekday >= 1 && weekday <= 5
  if (workday && minutes < 9 * 60 + 15) return "about 9:15am"
  if (workday && minutes < 17 * 60 + 15) return "about 5:15pm"
  return weekday >= 5 || weekday === 0 ? "Monday about 9:15am" : "tomorrow about 9:15am"
}

function shownTitle(i: Item) {
  return i.titleOverride ?? i.title
}

function StepTrack({ item }: { item: Item }) {
  return (
    <ol className="flex gap-1" aria-label={`Step ${item.step + 1} of 6: ${STEP_LABELS[item.step]}`}>
      {STEP_LABELS.map((label, n) => (
        <li
          key={label}
          title={label}
          className={`h-1.5 w-6 rounded-full ${n <= item.step ? (item.step === LIVE_STEP ? "bg-am-ink" : "bg-primary") : "bg-[var(--fill-track)]"}`}
        />
      ))}
    </ol>
  )
}

function FixesAndFeaturesPage() {
  const { toast } = useToast()
  const { user } = useAuthContext()
  const focusKey = useSearchParams()?.get("item") ?? null
  const myEmail = String((user as { email?: string } | null)?.email ?? "").toLowerCase()
  const [data, setData] = useState<Payload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<FilterId>("open")
  const [area, setArea] = useState("")
  const [query, setQuery] = useState("")
  const [openKey, setOpenKey] = useState<string | null>(focusKey)
  const [editing, setEditing] = useState<{ key: string; title: string; next: string; was: { title: string; next: string } } | null>(null)
  const [busy, setBusy] = useState(false)
  const [runKey, setRunKey] = useState<string | null>(null)
  const today = getMelbourneTodayISO()

  const load = useCallback(async () => {
    setError(null)
    try {
      const res = await fetch("/api/admin/work-status", { cache: "no-store" })
      const body = (await res.json().catch(() => null)) as (Payload & { message?: string; error?: string }) | null
      if (!res.ok || !body?.items) {
        setError(body?.message || body?.error || "Could not load the list.")
        return
      }
      setData(body)
    } catch {
      setError("Could not load the list.")
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  // An item opened from a link (bell, What's new) shows on whichever list holds it.
  useEffect(() => {
    if (!focusKey || !data) return
    const item = data.items.find((i) => i.key === focusKey)
    if (!item) return
    setFilter(item.hidden ? "hidden" : isDone(item.step, item.liveOn, today) ? "done" : "open")
    requestAnimationFrame(() => document.getElementById(`item-${focusKey}`)?.scrollIntoView({ block: "center" }))
  }, [focusKey, data, today])

  const items = useMemo(() => data?.items ?? [], [data])
  const areas = useMemo(() => [...new Set(items.map((i) => i.area).filter((a): a is string => !!a))].sort(), [items])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return items.filter((i) => {
      const done = isDone(i.step, i.liveOn, today)
      if (filter === "hidden") {
        if (!i.hidden) return false
      } else {
        if (i.hidden) return false
        if (filter === "done" ? !done : done) return false
        if (filter === "fix" && i.kind !== "fix") return false
        if (filter === "feature" && i.kind === "fix") return false
        if (filter === "mine" && !i.raisedByEmails.includes(myEmail)) return false
        if (filter === "waiting" && !i.waitingOn) return false
        if (filter === "live" && i.step !== LIVE_STEP) return false
      }
      if (area && i.area !== area) return false
      if (q && !`${shownTitle(i)} ${i.summary ?? ""} ${i.clients ?? ""} ${i.raisedBy ?? ""}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [items, filter, area, query, myEmail, today])

  const visible = items.filter((i) => !i.hidden && !isDone(i.step, i.liveOn, today))
  const nextUpdate = visible.filter((i) => i.step === 4).length
  const stats = [
    { label: "Being looked at", value: visible.filter((i) => i.step <= 2).length },
    { label: "Being built", value: visible.filter((i) => i.step === 3).length },
    { label: "In the next update", value: nextUpdate },
    { label: "Live in the last 30 days", value: visible.filter((i) => i.step === LIVE_STEP).length },
  ]

  async function save(key: string, patch: Record<string, unknown>, done: string) {
    setBusy(true)
    try {
      const res = await fetch(`/api/admin/work-status/${encodeURIComponent(key)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      })
      const body = (await res.json().catch(() => null)) as { message?: string; error?: string } | null
      if (!res.ok) {
        toast({ title: "Not saved", description: body?.message || body?.error || "Try again.", variant: "destructive" })
        return
      }
      toast({ title: done, description: "This stays until the item moves to its next step." })
      setEditing(null)
      await load()
    } finally {
      setBusy(false)
    }
  }

  async function showKey() {
    const res = await fetch("/api/admin/work-status/key", { cache: "no-store" })
    const body = (await res.json().catch(() => null)) as { key?: string; message?: string } | null
    if (!res.ok || !body?.key) {
      toast({ title: "Key unavailable", description: body?.message || "Try again.", variant: "destructive" })
      return
    }
    setRunKey(body.key)
  }

  const lastRun = data?.lastRun ? WHEN.format(Date.parse(data.lastRun.ranAt)) : null

  return (
    <PageShell>
      <PageHeader
        title="Fixes and features"
        lede="What is being fixed and what is being added, and where each one is up to. Updated twice a day on weekdays. Dates are when things happened, never promises."
        meta={
          <span className="text-xs text-muted-foreground">
            {lastRun ? `Updated ${lastRun}` : "Not updated yet"}, next update {nextRunText(new Date())}.
          </span>
        }
      />
      {error ? <ErrorState title="List unavailable" message={error} onRetry={() => void load()} /> : null}
      {!data && !error ? <LoadingState /> : null}
      {data && !data.ready ? (
        <p className="rounded-card bg-am-sand p-4 text-sm">This list starts once SQL 0171 has been run in Supabase.</p>
      ) : null}
      {data?.ready ? (
        <>
          {nextUpdate > 0 ? (
            <p className="rounded-card bg-am-sand p-4 text-sm font-medium">
              {nextUpdate === 1 ? "1 fix or feature is" : `${nextUpdate} fixes and features are`} in the next update.
            </p>
          ) : null}
          <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {stats.map((s) => (
              <div key={s.label} className="rounded-card border p-3">
                <dt className="text-xs text-muted-foreground">{s.label}</dt>
                <dd className="text-2xl font-extrabold tabular-nums">{s.value}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Show">
            {FILTERS.map((f) => (
              <Button key={f.id} size="sm" variant={filter === f.id ? "default" : "outline"} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                {f.label}
              </Button>
            ))}
          </div>
          <div className="mt-3 flex flex-col gap-3 sm:flex-row">
            <label className="flex flex-1 flex-col gap-1 text-sm font-medium">
              Search
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Title, client or person" />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Area
              <select value={area} onChange={(e) => setArea(e.target.value)} className="h-10 rounded-input border border-input bg-background px-3 text-sm">
                <option value="">All areas</option>
                {areas.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {shown.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">Nothing here.</p> : null}
          <ul className="mt-4 divide-y rounded-md border">
            {shown.map((i) => {
              const open = openKey === i.key
              const next = i.nextStepOverride ?? i.nextStep
              return (
                <li key={i.key} id={`item-${i.key}`} className={`p-3 ${focusKey === i.key ? "bg-am-sand" : ""}`}>
                  <button
                    type="button"
                    className="flex w-full flex-col gap-2 text-left sm:flex-row sm:items-center sm:justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-expanded={open}
                    onClick={() => setOpenKey(open ? null : i.key)}
                  >
                    <span className="min-w-0 space-y-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{shownTitle(i)}</span>
                        <StatusPill tone={i.kind === "fix" ? "action" : "insight"} label={KIND_LABEL[i.kind]} size="sm" />
                        {i.waitingOn ? <StatusPill tone="attention" label={`Waiting on ${i.waitingOn}`} size="sm" /> : null}
                        {i.onHold ? <StatusPill tone="neutral" label="On hold" size="sm" /> : null}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {[i.area, i.raisedBy ? `Raised by ${i.raisedBy}` : null, i.raisedOn ? formatDateShort(i.raisedOn) : null]
                          .filter(Boolean)
                          .join(" · ")}
                        {next ? ` · Next: ${next}` : ""}
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
                      <StepTrack item={i} />
                      <span className="text-xs font-medium">
                        {STEP_LABELS[i.step]}
                        {i.step === LIVE_STEP && i.liveOn ? ` ${formatDateShort(i.liveOn)}` : ""}
                      </span>
                    </span>
                  </button>
                  {open ? (
                    <div className="mt-3 space-y-3 text-sm">
                      {i.summary ? <p>{i.summary}</p> : null}
                      {i.clients ? <p className="text-muted-foreground">Clients: {i.clients}</p> : null}
                      {i.history.length ? (
                        <ol className="space-y-1 border-l pl-3">
                          {i.history.map((h, n) => (
                            <li key={n}>
                              <span className="text-xs text-muted-foreground">{h.on ? formatDateShort(h.on) : ""}</span> {h.text}
                            </li>
                          ))}
                        </ol>
                      ) : null}
                      {editing?.key === i.key ? (
                        <form
                          className="space-y-2 rounded-card bg-am-sand p-3"
                          onSubmit={(e) => {
                            e.preventDefault()
                            // Only what changed: a field left alone keeps following the update.
                            const patch: Record<string, string> = {}
                            if (editing.title.trim() !== editing.was.title) patch.title = editing.title
                            if (editing.next.trim() !== editing.was.next) patch.next_step = editing.next
                            if (Object.keys(patch).length) void save(i.key, patch, "Reworded")
                            else setEditing(null)
                          }}
                        >
                          <label className="flex flex-col gap-1 font-medium">
                            Title
                            <Input value={editing.title} maxLength={140} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
                          </label>
                          <label className="flex flex-col gap-1 font-medium">
                            Next step
                            <Input value={editing.next} maxLength={300} onChange={(e) => setEditing({ ...editing, next: e.target.value })} />
                          </label>
                          <div className="flex gap-2">
                            <Button type="submit" size="sm" disabled={busy}>
                              Save
                            </Button>
                            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>
                              Cancel
                            </Button>
                          </div>
                        </form>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          <Button size="sm" variant="outline" onClick={() => setEditing({ key: i.key, title: shownTitle(i), next: next ?? "", was: { title: shownTitle(i), next: next ?? "" } })}>
                            Reword
                          </Button>
                          {i.titleOverride || i.nextStepOverride ? (
                            <Button size="sm" variant="outline" disabled={busy} onClick={() => void save(i.key, { title: null, next_step: null }, "Wording reset")}>
                              Use the update&apos;s wording
                            </Button>
                          ) : null}
                          <Button size="sm" variant="outline" disabled={busy} onClick={() => void save(i.key, { hidden: !i.hidden }, i.hidden ? "Shown" : "Hidden")}>
                            {i.hidden ? "Show" : "Hide"}
                          </Button>
                        </div>
                      )}
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        </>
      ) : null}
      <section className="mt-8 space-y-2 rounded-card bg-am-sand p-4 text-sm">
        <h2 className="text-base font-extrabold">Key for the twice-daily update.</h2>
        <p className="text-muted-foreground">
          The update run sends the list with this key in the x-work-status-key header. It only opens this list. Set it once in the
          run&apos;s network secret.
        </p>
        {runKey ? (
          <code className="block break-all rounded bg-background p-2 text-xs">{runKey}</code>
        ) : (
          <Button size="sm" variant="outline" onClick={() => void showKey()}>
            Show key
          </Button>
        )}
      </section>
    </PageShell>
  )
}

export default function Page() {
  return (
    <AdminGuard>
      <Suspense fallback={<LoadingState />}>
        <FixesAndFeaturesPage />
      </Suspense>
    </AdminGuard>
  )
}
