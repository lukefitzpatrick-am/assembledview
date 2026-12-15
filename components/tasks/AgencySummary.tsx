"use client"

/**
 * Agency summary on Tasks, Looking at Agency (Q670, Q676-677, replaces the
 * Workload panel, Q679): open tasks by client and by person, with estimated
 * hours (an estimate or its type's default, Q673) against each person's task
 * hours a week (Q675). `AgencySummaryView` is presentational (render-tested).
 */
import { useCallback, useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { loadBand, loadPercent, type AgencySummary as Summary, type LoadBand } from "@/lib/codex/agencySummary"
import { formatMinutesAsEstimate } from "@/lib/codex/estimateParse"
import { cn } from "@/lib/utils"

const hours = (minutes: number) => formatMinutesAsEstimate(minutes) ?? "0h"

const BAR: Record<LoadBand, string> = {
  under: "bg-status-good",
  near: "bg-status-attention",
  over: "bg-status-blocking",
}

function Tile({ label, value, hint, alert, onClick }: { label: string; value: string; hint?: string; alert?: boolean; onClick?: () => void }) {
  const body = (
    <>
      <span className="block text-sm text-muted-foreground">{label}</span>
      <span className={cn("num block text-2xl font-semibold", alert && "text-status-critical-fg")}>{value}</span>
      {hint ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}
    </>
  )
  const box = "flex flex-col rounded-card border border-border bg-card px-4 py-3 text-left shadow-e1"
  return onClick ? (
    <button type="button" onClick={onClick} className={cn(box, "interactive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}>
      {body}
    </button>
  ) : (
    <div className={box}>{body}</div>
  )
}

export function AgencySummaryView({
  data,
  clientName,
  inboxCount,
  onClient,
  onPerson,
  onInbox,
}: {
  data: Summary
  clientName: (id: number) => string
  inboxCount: number | null
  onClient: (clientId: string) => void
  onPerson: (email: string) => void
  onInbox: () => void
}) {
  const names = new Map(data.people.map((p) => [p.email, p.name]))
  const who = (email: string | null) => (email ? names.get(email) ?? email : "No one")
  const link = "text-left font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
  const th = "py-2 pr-3 text-xs font-medium uppercase text-muted-foreground"
  const { totals } = data
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Agency summary</h2>
        <p className="text-sm text-muted-foreground">
          Open tasks by client and by person, with estimated hours. Press a client or a person to see their tasks. Only tasks you can see are counted.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Tile label="Open tasks" value={totals.open.toLocaleString("en-AU")} />
        <Tile label="Overdue" value={totals.overdue.toLocaleString("en-AU")} alert={totals.overdue > 0} />
        <Tile label="Estimated hours this week" value={hours(totals.week_minutes)} hint={`of ${hours(totals.team_week_minutes)} team time`} />
        <Tile label="Tasks with no estimate" value={totals.no_estimate.toLocaleString("en-AU")} hint="using a default by type" />
        <Tile label="Inbox to sort" value={inboxCount == null ? "…" : inboxCount.toLocaleString("en-AU")} onClick={onInbox} />
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <section className="space-y-2">
          <h3 className="text-base font-semibold">By client</h3>
          {data.clients.length === 0 ? (
            <p className="text-sm text-muted-foreground">No open tasks.</p>
          ) : (
            <div className="overflow-x-auto rounded-card border border-border bg-card">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left">
                    <th className={cn(th, "pl-3")}>Client</th>
                    <th className={cn(th, "text-right")}>Open</th>
                    <th className={cn(th, "text-right")}>Overdue</th>
                    <th className={cn(th, "text-right")}>Waiting</th>
                    <th className={cn(th, "text-right")}>Hours left</th>
                    <th className={th}>Who has them</th>
                  </tr>
                </thead>
                <tbody>
                  {data.clients.map((c) => (
                    <tr key={c.client_id ?? "none"} className="border-b border-border/60 last:border-0">
                      <td className="py-2 pl-3 pr-3">
                        {c.client_id == null ? (
                          "No client (agency)"
                        ) : (
                          <button type="button" className={link} onClick={() => onClient(String(c.client_id))}>
                            {clientName(c.client_id)}
                          </button>
                        )}
                      </td>
                      <td className="num py-2 pr-3 text-right">{c.open}</td>
                      <td className={cn("num py-2 pr-3 text-right", c.overdue > 0 && "font-semibold text-status-critical-fg")}>{c.overdue}</td>
                      <td className="num py-2 pr-3 text-right">{c.waiting}</td>
                      <td className="num py-2 pr-3 text-right">{hours(c.minutes)}</td>
                      <td className="py-2 pr-3 text-muted-foreground">{c.people.map((p) => `${who(p.email)} ${p.n}`).join(" · ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <section className="space-y-2">
          <h3 className="text-base font-semibold">By person (estimated hours against their week)</h3>
          {data.people.length === 0 ? (
            <p className="text-sm text-muted-foreground">No active people on the team list.</p>
          ) : (
            <div className="overflow-x-auto rounded-card border border-border bg-card">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left">
                    <th className={cn(th, "pl-3")}>Person</th>
                    <th className={cn(th, "text-right")}>Open</th>
                    <th className={cn(th, "text-right")}>Overdue</th>
                    <th className={th}>This week</th>
                    <th className={cn(th, "text-right")}>Next week</th>
                    <th className={cn(th, "text-right")}>Later</th>
                  </tr>
                </thead>
                <tbody>
                  {data.people.map((p) => {
                    const band = loadBand(p.week_minutes, p.hours)
                    return (
                      <tr key={p.email} className="border-b border-border/60 last:border-0">
                        <td className="py-2 pl-3 pr-3">
                          <button type="button" className={link} onClick={() => onPerson(p.email)}>
                            {p.name}
                          </button>
                        </td>
                        <td className="num py-2 pr-3 text-right">{p.open}</td>
                        <td className={cn("num py-2 pr-3 text-right", p.overdue > 0 && "font-semibold text-status-critical-fg")}>{p.overdue}</td>
                        <td className="py-2 pr-3">
                          <div className="flex items-center gap-2">
                            <div className="h-2 w-28 shrink-0 overflow-hidden rounded-pill bg-muted" aria-hidden>
                              <div className={cn("h-full rounded-pill", BAR[band])} style={{ width: `${loadPercent(p.week_minutes, p.hours)}%` }} />
                            </div>
                            <span className="num whitespace-nowrap" data-band={band}>
                              {hours(p.week_minutes)} / {p.hours}h
                              <span className="sr-only">{band === "over" ? ", over their week" : band === "near" ? ", nearly full" : ""}</span>
                            </span>
                          </div>
                        </td>
                        <td className="num py-2 pr-3 text-right">{hours(p.next_minutes)}</td>
                        <td className="num py-2 pr-3 text-right">{hours(p.later_minutes)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            This week counts overdue tasks and tasks due by Sunday. Green is under 80% of their week, amber 80 to 100%, red over. A person&apos;s week is set on the Team tab.
          </p>
        </section>
      </div>
    </div>
  )
}

type LoadState = { kind: "loading" } | { kind: "ready"; data: Summary } | { kind: "error"; message: string }

export function AgencySummary(props: Omit<Parameters<typeof AgencySummaryView>[0], "data"> & { reloadKey?: number }) {
  const { reloadKey, ...view } = props
  const [state, setState] = useState<LoadState>({ kind: "loading" })
  const load = useCallback(async () => {
    setState({ kind: "loading" })
    try {
      const res = await fetch("/api/codex/agency-summary", { cache: "no-store" })
      if (!res.ok) {
        setState({ kind: "error", message: `The agency summary did not load (${res.status}).` })
        return
      }
      setState({ kind: "ready", data: (await res.json()) as Summary })
    } catch {
      setState({ kind: "error", message: "Could not reach the server." })
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load, reloadKey])
  if (state.kind === "loading") return <p className="text-sm text-muted-foreground">Loading the agency summary…</p>
  if (state.kind === "error")
    return (
      <div className="flex items-center gap-3 text-sm">
        <span className="text-destructive">{state.message}</span>
        <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
          Try again
        </Button>
      </div>
    )
  return <AgencySummaryView data={state.data} {...view} />
}
