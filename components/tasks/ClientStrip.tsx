"use client"

/**
 * Looking at one client (Q670): open and overdue counts for everyone's tasks
 * on that client, and the campaigns those tasks sit on as filters.
 */
import { useEffect, useState } from "react"

import { buildTasksFetchParams } from "@/lib/codex/queryHelpers"
import { OPEN_STATUSES } from "@/lib/codex/focusTiles"
import type { CodexTask } from "@/lib/codex/types"
import { cn } from "@/lib/utils"

type Strip = { open: number; overdue: number; campaigns: Array<{ mba: string; count: number }> }

function params(clientId: string, overdue: boolean, perPage: number): string {
  return buildTasksFetchParams({
    page: 1,
    perPage,
    sort: "due_asc",
    clientId,
    statuses: overdue ? [] : OPEN_STATUSES,
    overdue,
    mine: false,
    myWeek: false,
  }).toString()
}

/** Campaigns on the loaded open tasks, most tasks first. */
export function campaignsOf(tasks: readonly CodexTask[]): Strip["campaigns"] {
  const counts = new Map<string, number>()
  for (const task of tasks) {
    const mba = String(task.mba_number ?? "").trim()
    if (mba) counts.set(mba, (counts.get(mba) ?? 0) + 1)
  }
  return [...counts].map(([mba, count]) => ({ mba, count })).sort((a, b) => b.count - a.count || a.mba.localeCompare(b.mba))
}

function Figure({ label, value, alert }: { label: string; value: number | null; alert?: boolean }) {
  return (
    <div className="rounded-card border border-border bg-card px-4 py-3 shadow-e1">
      <span className="block text-sm font-semibold text-foreground">{label}</span>
      <span className={cn("num block text-2xl font-extrabold", alert && value != null && value > 0 && "text-destructive")}>
        {value == null ? "–" : value.toLocaleString("en-AU")}
      </span>
    </div>
  )
}

export function ClientStrip({
  clientId,
  reloadKey,
  todayYmd,
  mbaNumber,
  onMba,
}: {
  clientId: string
  reloadKey: number
  todayYmd: string
  mbaNumber: string
  onMba: (mba: string) => void
}) {
  const [strip, setStrip] = useState<Strip | null>(null)

  useEffect(() => {
    if (!clientId) return
    const controller = new AbortController()
    const read = (qs: string) =>
      fetch(`/api/codex/tasks?${qs}`, { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null) as Promise<{ itemsTotal?: number; items?: CodexTask[] } | null>
    void Promise.all([read(params(clientId, false, 100)), read(params(clientId, true, 1))]).then(([open, late]) => {
      if (controller.signal.aborted) return
      setStrip({
        open: typeof open?.itemsTotal === "number" ? open.itemsTotal : 0,
        overdue: typeof late?.itemsTotal === "number" ? late.itemsTotal : 0,
        campaigns: campaignsOf(open?.items ?? []),
      })
    })
    return () => controller.abort()
  }, [clientId, reloadKey, todayYmd])

  return (
    <div className="grid gap-3 sm:grid-cols-[repeat(2,minmax(9rem,12rem))_1fr]" role="group" aria-label="This client at a glance">
      <Figure label="Open tasks" value={strip?.open ?? null} />
      <Figure label="Overdue" value={strip?.overdue ?? null} alert />
      <div className="rounded-card border border-border bg-card px-4 py-3 shadow-e1">
        <span className="block text-sm font-semibold text-foreground">Campaigns with open tasks</span>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {(strip?.campaigns ?? []).length === 0 ? (
            <span className="text-xs text-muted-foreground">None</span>
          ) : null}
          {(strip?.campaigns ?? []).slice(0, 12).map((c) => (
            <button
              key={c.mba}
              type="button"
              aria-pressed={mbaNumber === c.mba}
              onClick={() => onMba(mbaNumber === c.mba ? "" : c.mba)}
              className={cn(
                "interactive rounded-pill border border-border px-2.5 py-0.5 text-xs",
                mbaNumber === c.mba ? "border-primary bg-primary/20 font-semibold" : "bg-muted/30"
              )}
            >
              {c.mba} <span className="num text-muted-foreground">{c.count}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
