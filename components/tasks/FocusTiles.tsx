"use client"

/**
 * Number tiles above the Tasks list (Codex redesign, Q622). Each count is the
 * task list read with one row, so it matches what the list shows when the
 * tile is pressed. Pressing a tile sets its filters; Inbox opens the Inbox tab.
 */
import { useEffect, useState } from "react"

import { buildTasksFetchParams, type TasksFilterState } from "@/lib/codex/queryHelpers"
import { FOCUS_TILES, tileFilters, type FocusTile } from "@/lib/codex/focusTiles"
import { cn } from "@/lib/utils"

function countParams(state: TasksFilterState): URLSearchParams {
  return buildTasksFetchParams({
    page: 1,
    perPage: 1,
    sort: "due_asc",
    statuses: state.statuses,
    mine: state.mine,
    myWeek: false,
    overdue: state.overdue,
    dueFrom: state.dueFrom,
    dueTo: state.dueTo,
    myWork: state.myWork,
    staleMeeting: "hide",
  })
}

function Tile({
  label,
  hint,
  value,
  pressed,
  alert,
  action,
  onClick,
}: {
  label: string
  hint: string
  value: number | null
  pressed: boolean
  alert?: boolean
  /** What pressing the tile does, in words. */
  action: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "interactive flex flex-col rounded-card border border-border bg-card px-4 py-3 text-left shadow-e1",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        pressed && "border-primary ring-2 ring-primary/20"
      )}
    >
      <span className="block text-sm font-semibold text-foreground">{label}</span>
      <span
        className={cn(
          "num block text-2xl font-extrabold leading-tight text-foreground",
          alert && value != null && value > 0 && "text-destructive"
        )}
      >
        {value == null ? "–" : value.toLocaleString("en-AU")}
      </span>
      <span className="block text-xs text-muted-foreground">{hint}</span>
      <span className="mt-auto block pt-2 text-xs font-medium text-foreground underline underline-offset-2">
        {pressed ? "Showing these below" : action}
      </span>
    </button>
  )
}

export function FocusTiles({
  todayYmd,
  reloadKey,
  active,
  inboxCount,
  onPick,
  onOpenInbox,
}: {
  todayYmd: string
  /** Bump to read the counts again (after a task changes). */
  reloadKey: number
  active: FocusTile | null
  inboxCount: number
  onPick: (tile: FocusTile) => void
  onOpenInbox: () => void
}) {
  const [counts, setCounts] = useState<Partial<Record<FocusTile, number>>>({})

  useEffect(() => {
    const controller = new AbortController()
    void Promise.all(
      FOCUS_TILES.map(async ({ key }) => {
        // One failed count shows a dash on that tile only.
        const res = await fetch(`/api/codex/tasks?${countParams(tileFilters(key, todayYmd)).toString()}`, {
          signal: controller.signal,
        }).catch(() => null)
        if (!res?.ok) return [key, undefined] as const
        const body = (await res.json().catch(() => null)) as { itemsTotal?: unknown } | null
        return [key, typeof body?.itemsTotal === "number" ? body.itemsTotal : undefined] as const
      })
    )
      .then((pairs) => {
        if (!controller.signal.aborted) setCounts(Object.fromEntries(pairs.filter(([, n]) => n != null)))
      })
      .catch(() => {
        // Aborted or offline: the tiles show a dash; the list still works.
      })
    return () => controller.abort()
  }, [todayYmd, reloadKey])

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" role="group" aria-label="Your tasks at a glance">
      {FOCUS_TILES.map((tile) => (
        <Tile
          key={tile.key}
          label={tile.label}
          hint={tile.hint}
          value={counts[tile.key] ?? null}
          pressed={active === tile.key}
          alert={tile.key === "overdue"}
          action="Show these"
          onClick={() => onPick(tile.key)}
        />
      ))}
      <Tile
        label="Inbox to sort"
        hint="Action items from meetings, waiting for you to accept or dismiss"
        action="Open the Inbox"
        value={inboxCount}
        pressed={false}
        onClick={onOpenInbox}
      />
    </div>
  )
}
