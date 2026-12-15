"use client"

import Link from "next/link"
import { Check } from "lucide-react"

import { StatTile } from "@/components/finance/sections/StatTile"
import { financeHref } from "@/lib/finance/sections/financeHref"
import { useFinanceScopeApplied } from "@/lib/finance/sections/useFinanceScope"
import type { MonthEndStep, MonthEndStepState, MonthEndTiles } from "@/lib/finance/monthEnd/steps"
import { cn } from "@/lib/utils"

const STATE_TEXT: Record<MonthEndStepState, string> = {
  done: "Done",
  due: "Due",
  upcoming: "Coming up",
  date_only_past: "Date passed",
  date_only: "Coming up",
}

const STATE_CLASS: Record<MonthEndStepState, string> = {
  done: "border-status-good-bg bg-status-good-bg text-status-good-fg",
  due: "border-status-attention-bg bg-status-attention-bg text-status-attention-fg",
  upcoming: "border-border bg-card text-foreground",
  date_only_past: "border-border bg-surface-panel text-muted-foreground",
  date_only: "border-border bg-card text-muted-foreground",
}

/** Q653: four numbers above the Month-end board. */
export function MonthEndTileRow({ tiles }: { tiles: MonthEndTiles }) {
  return (
    <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <StatTile
        label="Steps done"
        basisCaption="Steps the app can check this month"
        state={{ status: "ready", cents: 0 }}
        figure={`${tiles.stepsDone} of ${tiles.stepsChecked}`}
      />
      <StatTile
        label="Not yet approved"
        basisCaption="Invoices for the month not yet approved"
        state={{ status: "ready", cents: 0 }}
        figure={String(tiles.readyToApprove)}
      />
      <StatTile
        label="Gaps without a cause"
        basisCaption="Campaigns to fix or explain on True-up"
        state={{ status: "ready", cents: 0 }}
        figure={String(tiles.gapsWithoutCause)}
      />
      <StatTile
        label="Clients reconciled"
        basisCaption="Every campaign within $1 or explained"
        state={{ status: "ready", cents: 0 }}
        figure={`${tiles.clientsReconciled} of ${tiles.clients}`}
      />
    </div>
  )
}

/** Option 1 step rail: the month in order, each step linking to its page. */
export function MonthEndStepRail({ steps }: { steps: readonly MonthEndStep[] }) {
  const applied = useFinanceScopeApplied()
  return (
    <ol aria-label="Month-end steps" className="mb-4 grid gap-2 sm:grid-cols-3 xl:grid-cols-9">
      {steps.map((s, i) => (
        <li key={s.id}>
          <Link
            href={s.href.startsWith("/finance") ? financeHref(s.href, applied) : s.href}
            className={cn(
              "flex h-full flex-col gap-0.5 rounded-card border px-3 py-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              STATE_CLASS[s.state],
            )}
          >
            <span className="flex items-center gap-1 font-medium">
              {s.state === "done" ? <Check className="h-3 w-3" aria-hidden /> : <span aria-hidden>{i + 1}.</span>}
              {s.when}
            </span>
            <span className="text-sm text-foreground">{s.label}</span>
            <span>{s.who}</span>
            <span>
              {STATE_TEXT[s.state]}
              {s.detail ? `: ${s.detail}` : ""}
            </span>
          </Link>
        </li>
      ))}
    </ol>
  )
}
