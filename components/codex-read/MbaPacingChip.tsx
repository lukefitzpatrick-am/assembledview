"use client"

/**
 * Live pacing for one MBA (Codex roadmap phase 1, P1-3), loaded only when
 * pressed: the campaign row from the existing pacing read
 * (`GET /api/pacing/campaign/[mba]`, `buildCampaignDetail`, pacing access
 * rules). Status, spend to date and budget come from that row; the percent is
 * `budgetUsedPct`. No money math here (S10).
 */
import { useState } from "react"
import { Gauge } from "lucide-react"

import { Button } from "@/components/ui/button"
import { budgetUsedPct } from "@/lib/money/rates"
import { formatWholeMoney } from "@/lib/pacing/channel/lineCardFormat"
import { campaignDisplayBand, campaignPaceLabel, displayBandTextClass } from "@/lib/pacing/portfolio/portfolioPresentation"
import type { CampaignPacingRow } from "@/lib/pacing/portfolio/types"

type State = { kind: "idle" } | { kind: "loading" } | { kind: "ready"; row: CampaignPacingRow } | { kind: "none"; message: string }

export function MbaPacingFigures({ row }: { row: CampaignPacingRow }) {
  const used = budgetUsedPct(row.spendToDate, row.budget)
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 text-xs">
      <span className={`font-medium ${displayBandTextClass(campaignDisplayBand(row))}`}>{campaignPaceLabel(row)}</span>
      <span className="num text-muted-foreground">
        {formatWholeMoney(row.spendToDate)} of {formatWholeMoney(row.budget)}
        {row.budget > 0 ? ` (${Math.round(used)}%)` : ""}
      </span>
    </span>
  )
}

export function MbaPacingChip({ mbaNumber }: { mbaNumber: string }) {
  const [state, setState] = useState<State>({ kind: "idle" })

  const load = async () => {
    setState({ kind: "loading" })
    try {
      const res = await fetch(`/api/pacing/campaign/${encodeURIComponent(mbaNumber)}`, { cache: "no-store" })
      if (!res.ok) {
        setState({ kind: "none", message: res.status === 404 ? "Not in pacing" : "Pacing unavailable" })
        return
      }
      const body = (await res.json()) as { row?: CampaignPacingRow }
      setState(body.row ? { kind: "ready", row: body.row } : { kind: "none", message: "Not in pacing" })
    } catch {
      setState({ kind: "none", message: "Pacing unavailable" })
    }
  }

  if (state.kind === "ready") return <MbaPacingFigures row={state.row} />
  if (state.kind === "none") return <span className="text-xs text-muted-foreground">{state.message}</span>
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="h-6 px-2 text-xs"
      disabled={state.kind === "loading"}
      aria-label={`Show pacing for ${mbaNumber}`}
      onClick={() => void load()}
    >
      <Gauge className="mr-1 h-3 w-3" aria-hidden />
      {state.kind === "loading" ? "Loading…" : "Pacing"}
    </Button>
  )
}
