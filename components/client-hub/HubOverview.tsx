"use client"

import Link from "next/link"
import { useEffect, useMemo, useState, type ReactNode } from "react"

import { WebSearchStatusChip } from "@/components/dashboard/WebSearchHubLink"
import { StatusPill } from "@/components/ui/status-pill"
import {
  behindSummary,
  paceByMba,
  rowMatchesCounter,
  type CampaignPace,
  type HubCampaignRow,
  type HubCounterId,
  type HubTab,
} from "@/lib/clients/hubTabs"
import { PACING_UI_STATUS } from "@/lib/design/status"
import { formatDateShort } from "@/lib/format/date"
import { formatMoneyCompact } from "@/lib/format/money"
import { budgetUsedPct } from "@/lib/money/rates"
import type { PacingLinesResponse } from "@/lib/pacing/lines/types"
import { cn } from "@/lib/utils"
import type { WebReportAdminStatus } from "@/lib/webReport/admin/status"

export type HubOverviewCampaign = HubCampaignRow & {
  name: string
  mediaTypes: string[]
  endDate?: string
  href: string
  totalBudget: number
}

type PaceLoad = { pace: Map<string, CampaignPace> } | "loading" | "none"

/**
 * Pace from Pacing's stored lines (`?stored=1`, the 8am build). A miss (204)
 * or a failed read shows no pace rather than a wrong one.
 */
/** Stored lines are one agency-wide read; reuse it for a few minutes so tab switches don't refetch. */
let storedLines: { at: number; read: Promise<PacingLinesResponse | null> } | null = null
function readStoredLines(): Promise<PacingLinesResponse | null> {
  if (!storedLines || Date.now() - storedLines.at > 5 * 60_000) {
    const read = fetch("/api/pacing/lines?stored=1", { credentials: "include" })
      .then(async (res) => (res.status === 200 ? ((await res.json()) as PacingLinesResponse) : null))
      .catch(() => null)
    storedLines = { at: Date.now(), read }
  }
  return storedLines.read
}

function usePace(mbas: ReadonlySet<string>): PaceLoad {
  const [state, setState] = useState<PaceLoad>("loading")
  const key = [...mbas].sort().join(",")
  useEffect(() => {
    let cancelled = false
    setState("loading")
    void readStoredLines().then((data) => {
      if (cancelled) return
      if (!data) return setState("none")
      setState({ pace: paceByMba(data.lines, data.countToDate, new Set(key ? key.split(",") : [])) })
    })
    return () => {
      cancelled = true
    }
  }, [key])
  return state
}

function Counter({
  label,
  count,
  detail,
  pressed,
  onClick,
}: {
  label: string
  count: number | null
  detail: string
  /** Undefined for a counter that opens a tab rather than filtering. */
  pressed?: boolean
  onClick: () => void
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
      <span className="block text-2xl font-semibold tabular-nums">{count ?? "—"}</span>
      <span className="block text-xs font-medium">
        {label}
        {pressed === undefined ? <span className="sr-only"> (opens the Invoices tab)</span> : null}
      </span>
      <span className="block text-xs tabular-nums text-muted-foreground">{detail}</span>
    </button>
  )
}

function PaceCell({ row, pace }: { row: HubOverviewCampaign; pace: PaceLoad }) {
  if (row.status === "paused") return <StatusPill tone="neutral" label="Paused" size="sm" />
  if (row.isDueToStart || row.status === "planned") {
    return <StatusPill tone="neutral" label={row.startDate ? `Starts ${formatDateShort(row.startDate)}` : "Not started"} size="sm" />
  }
  if (pace === "loading") return <span className="text-xs text-muted-foreground">Loading</span>
  const item = pace === "none" ? undefined : pace.pace.get(row.mbaNumber.trim().toLowerCase())
  if (!item) return <span className="text-xs text-muted-foreground">{row.status === "completed" ? "Finished" : "No pace yet"}</span>
  const ui = PACING_UI_STATUS[item.band]
  const pct = Number.isFinite(item.pct) ? ` ${Math.round(item.pct)}%` : ""
  return <StatusPill tone={ui.tone} label={`${ui.label}${pct}`} size="sm" />
}

/** Delivered against booked, with a tick at expected (the Pacing bullet). */
function MediaBar({ item }: { item: CampaignPace | undefined }) {
  if (!item || !(item.booked > 0)) return <span className="text-xs text-muted-foreground">—</span>
  const spent = Math.min(100, budgetUsedPct(item.spent, item.booked))
  const expected = Math.min(100, budgetUsedPct(item.expected, item.booked))
  return (
    <div className="flex items-center gap-2">
      <div
        className="relative h-2 w-32 rounded-full bg-surface-muted"
        role="img"
        aria-label={`${formatMoneyCompact(item.spent)} spent of ${formatMoneyCompact(item.booked)} booked, ${formatMoneyCompact(item.expected)} expected by now`}
      >
        <div className="absolute inset-y-0 left-0 rounded-full bg-primary" style={{ width: `${spent}%` }} />
        <div className="absolute -inset-y-1 w-0.5 bg-foreground" style={{ left: `${expected}%` }} />
      </div>
      <span className="text-xs tabular-nums text-muted-foreground">{formatMoneyCompact(item.spent)}</span>
    </div>
  )
}

function SummaryCard({ title, onOpen, children }: { title: string; onOpen: () => void; children: ReactNode }) {
  return (
    <div className="rounded-card border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        <button type="button" onClick={onOpen} className="text-sm text-primary underline-offset-4 hover:underline">
          Open tab
        </button>
      </div>
      <div className="mt-2 text-sm text-muted-foreground">{children}</div>
    </div>
  )
}

/**
 * Overview (Q370, Luke 14 Dec): counters that filter, then Campaigns, then
 * Media and results (`results` slot), then Web & search, Invoices and Work.
 */
export function HubOverview({
  campaigns,
  overdueCount,
  overdueCents,
  outstandingCount,
  webReportStatus,
  onOpenTab,
  results,
}: {
  campaigns: HubOverviewCampaign[]
  /** Null while invoices load or when they are hidden. */
  overdueCount: number | null
  overdueCents: number | null
  outstandingCount: number | null
  webReportStatus: WebReportAdminStatus | null
  onOpenTab: (tab: HubTab) => void
  results?: ReactNode
}) {
  const [counter, setCounter] = useState<HubCounterId>("all")
  const mbas = useMemo(() => new Set(campaigns.map((c) => c.mbaNumber.trim().toLowerCase())), [campaigns])
  const pace = usePace(mbas)
  const paceMap = pace === "loading" || pace === "none" ? new Map<string, CampaignPace>() : pace.pace
  const live = campaigns.filter((c) => c.status === "live")
  const starting = campaigns.filter((c) => c.isDueToStart)
  const behind = behindSummary(campaigns, paceMap)
  const plannedTotal = campaigns.reduce((sum, c) => sum + (c.totalBudget || 0), 0)
  const liveTotal = live.reduce((sum, c) => sum + (c.totalBudget || 0), 0)
  const nextStart = starting.map((c) => c.startDate).filter(Boolean).sort()[0]
  const rows = campaigns.filter((c) => rowMatchesCounter(c, counter, paceMap))
  const pick = (id: HubCounterId) => setCounter((current) => (current === id ? "all" : id))

  return (
    <div className="space-y-6">
      <div role="group" aria-label="Campaigns, press to filter" className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5">
        <Counter label="All campaigns" count={campaigns.length} detail={`${formatMoneyCompact(plannedTotal)} planned`} pressed={counter === "all"} onClick={() => setCounter("all")} />
        <Counter label="Live now" count={live.length} detail={`${formatMoneyCompact(liveTotal)} budget`} pressed={counter === "live"} onClick={() => pick("live")} />
        <Counter
          label="Behind"
          count={pace === "loading" || pace === "none" ? null : behind.count}
          detail={pace === "none" ? "Pacing not built yet" : behind.short > 0 ? `${formatMoneyCompact(behind.short)} at stake` : "none at stake"}
          pressed={counter === "behind"}
          onClick={() => pick("behind")}
        />
        <Counter label="Starting soon" count={starting.length} detail={nextStart ? formatDateShort(nextStart) : "nothing due"} pressed={counter === "starting"} onClick={() => pick("starting")} />
        <Counter
          label="Invoices overdue"
          count={overdueCount}
          detail={overdueCount == null ? "not available" : overdueCount > 0 && overdueCents != null ? formatMoneyCompact(overdueCents / 100) : "all paid"}
          onClick={() => onOpenTab("invoices")}
        />
      </div>

      <section className="rounded-card border border-border bg-card p-4" aria-labelledby="hub-campaigns">
        <div className="flex items-center justify-between gap-2">
          <h2 id="hub-campaigns" className="text-base font-semibold text-foreground">Campaigns</h2>
          <button type="button" onClick={() => onOpenTab("campaigns")} className="text-sm text-primary underline-offset-4 hover:underline">
            Campaigns tab ({campaigns.length})
          </button>
        </div>
        {rows.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            {campaigns.length === 0 ? "No campaigns in this date range." : "No campaigns match this counter."}
          </p>
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th scope="col" className="py-2 pr-3 font-semibold">Campaign</th>
                  <th scope="col" className="py-2 pr-3 font-semibold">Channels</th>
                  <th scope="col" className="py-2 pr-3 font-semibold">Pace</th>
                  <th scope="col" className="py-2 pr-3 font-semibold">Spent against booked</th>
                  <th scope="col" className="py-2 text-right font-semibold">Ends</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={`${row.mbaNumber}-${index}`} className="border-t border-border">
                    <td className="py-2.5 pr-3">
                      <Link href={row.href} className="font-semibold text-foreground hover:underline">
                        {row.name}
                      </Link>
                      <span className="block text-xs text-muted-foreground">{row.mbaNumber}</span>
                    </td>
                    <td className="py-2.5 pr-3 text-xs text-muted-foreground">{row.mediaTypes.join(", ") || "—"}</td>
                    <td className="py-2.5 pr-3"><PaceCell row={row} pace={pace} /></td>
                    <td className="py-2.5 pr-3"><MediaBar item={paceMap.get(row.mbaNumber.trim().toLowerCase())} /></td>
                    <td className="py-2.5 text-right tabular-nums">{row.endDate ? formatDateShort(row.endDate) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {results}

      <div className="grid gap-4 md:grid-cols-3">
        <SummaryCard title="Web & search" onOpen={() => onOpenTab("web")}>
          {webReportStatus ? (
            <span className="flex flex-wrap items-center gap-2">
              <WebSearchStatusChip status={webReportStatus} />
              {webReportStatus.clientCanSee ? "The client can see it." : "The client can't see it yet."}
            </span>
          ) : (
            "Status not available."
          )}
        </SummaryCard>
        <SummaryCard title="Invoices" onOpen={() => onOpenTab("invoices")}>
          {outstandingCount == null
            ? "Invoices not available."
            : overdueCount && overdueCount > 0
              ? `${overdueCount} overdue.`
              : outstandingCount > 0
                ? `${outstandingCount} outstanding, none overdue.`
                : "Nothing outstanding."}
        </SummaryCard>
        <SummaryCard title="Work" onOpen={() => onOpenTab("work")}>
          Tasks, meetings and insights for this client.
        </SummaryCard>
      </div>
    </div>
  )
}
